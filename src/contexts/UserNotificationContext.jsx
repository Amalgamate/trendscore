/**
 * UserNotificationContext
 *
 * Single source of truth for in-app notification state AND for the
 * "attention" effects that accompany it: chime, unread reminder, browser-level
 * notification.
 *
 * ── Design principles ────────────────────────────────────────────────────────
 *
 * 1. SERVER RETURNS ALL RECORDS (not just unread).
 *    Returning all records means `isRead` from the DB is authoritative; the
 *    frontend never has to guess whether a row was already seen.
 *
 * 2. DERIVED STATE ONLY.
 *    `unreadNotifications` and `unreadCount` are always computed from
 *    `notifications` via useMemo. There is no separate counter that can drift.
 *
 * 3. OPTIMISTIC UPDATES WITH REVERT.
 *    markAsRead / markAllAsRead flip state immediately. On API failure the
 *    state is reverted and a re-fetch restores the server truth.
 *
 * 4. SOCKET DEDUPLICATION.
 *    Incoming real-time notifications are ignored if their ID is already known
 *    (prevents double-counting after a background re-fetch) — and, because the
 *    same guard gates the chime, a reconnect burst cannot replay sound.
 *
 * 5. NO MARK-ALL-ON-BELL-OPEN.
 *    Items are marked read individually, or via an explicit "Mark all read".
 *
 * 6. EFFECTS LIVE HERE, NOT IN THE HEADER.
 *    Chime + reminder + browser notification used to be split between
 *    UserNotificationContext (chime, browser popup) and Header.jsx (reminder
 *    toast). Header only renders for desktop shells, so the reminder silently
 *    did not exist on mobile or parent portals. Both now live in this provider
 *    so every authenticated surface behaves identically.
 *
 * 7. EVERY EFFECT IS GATED AND THROTTLED.
 *    Sound: throttle in `notification-sound.js`. Reminder: one per
 *    notification, repeat floor + session cap in `notificationReminder.js`.
 *    Browser: single instance per notification id, only when permission is
 *    granted, optionally only when the tab is hidden. All three respect user
 *    preferences persisted by `notificationPreferences.js`.
 */

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
} from 'react';
import { io } from 'socket.io-client';
import { useAuth } from '../hooks/useAuth';
import api from '../services/api';
import { getAuthItem } from '../utils/authStorage';
import {
  playNotificationChime,
  unlockAudio,
  vibrateNotification,
} from '../services/notification-sound';
import {
  loadPreferences,
  savePreferences,
  normalizePreferences,
  shouldSuppressFeedback,
  getBrowserPermission,
  minutesToMs,
  DEFAULT_NOTIFICATION_PREFERENCES,
} from '../utils/notificationPreferences';
import {
  getNextReminder,
  describeReminder,
  DEFAULT_REMINDER_DELAY_MS,
  DEFAULT_REPEAT_REMINDER_MS,
  DEFAULT_MAX_REMINDERS_PER_SESSION,
} from '../components/CBCGrading/layout/notificationReminder';
import UnreadReminderToast from '../components/CBCGrading/layout/UnreadReminderToast';

const UserNotificationContext = createContext(null);

const URGENT_TYPES = new Set(['ERROR', 'WARNING']);

/** Minimum gap between two OS-level browser notifications in this tab. */
const BROWSER_NOTIFICATION_COOLDOWN_MS = 2500;

const messagePreview = (message, limit = 180) => {
  const text = String(message || '').replace(/\s+/g, ' ').trim();
  if (text.length <= limit) return text;
  return `${text.slice(0, limit - 1)}…`;
};

export const UserNotificationProvider = ({ children }) => {
  const { user, isAuthenticated } = useAuth();
  const userId = user?.id ? String(user.id) : null;

  const [notifications, setNotifications] = useState([]);
  const [preferences, setPreferencesState] = useState(() => {
    const initial = { ...DEFAULT_NOTIFICATION_PREFERENCES };
    return userId ? loadPreferences(userId) : initial;
  });
  const [browserPermission, setBrowserPermissionState] = useState(getBrowserPermission);

  // Reminder state ───────────────────────────────────────────────────────────
  const [reminder, setReminder] = useState(null); // { id, notification, summary } | null
  const [reminderCycle, setReminderCycle] = useState(0);
  const [lastBuzzAt, setLastBuzzAt] = useState(0);
  const [lastBuzzType, setLastBuzzType] = useState('');

  const notificationIdsRef = useRef(new Set());
  const lastRemindedAtRef = useRef({}); // notificationKey → timestamp
  const remindersThisSessionRef = useRef(0);
  const snoozeUntilRef = useRef(0);

  // Refs so socket callbacks always read the latest values without
  // re-subscribing the socket on every preference change.
  const preferencesRef = useRef(preferences);
  useEffect(() => {
    preferencesRef.current = preferences;
  }, [preferences]);

  // ── Preference persistence ────────────────────────────────────────────────
  useEffect(() => {
    if (!userId) return;
    setPreferencesState(loadPreferences(userId));
  }, [userId]);

  // ── Account-scoped state reset ────────────────────────────────────────────
  // The provider is mounted above the router and survives account switching
  // (AccountSwitcherMenu). Without this, user B inherits user A's session
  // reminder budget, snooze window and per-notification reminder marks — so a
  // fresh login could silently stop reminding.
  const previousUserIdRef = useRef(userId);
  useEffect(() => {
    if (previousUserIdRef.current === userId) return;
    previousUserIdRef.current = userId;

    lastRemindedAtRef.current = {};
    remindersThisSessionRef.current = 0;
    snoozeUntilRef.current = 0;
    browserNotifiedRef.current = new Set();
    notificationIdsRef.current = new Set();
    isFirstFetchRef.current = true;

    setReminder(null);
    setReminderCycle(0);
    setNotifications([]);
  }, [userId]);

  const updatePreferences = useCallback(
    (patch) => {
      setPreferencesState((prev) => {
        const next = normalizePreferences({ ...prev, ...patch });
        if (userId) savePreferences(userId, next);
        return next;
      });
    },
    [userId]
  );

  const resetPreferences = useCallback(() => {
    if (userId) savePreferences(userId, DEFAULT_NOTIFICATION_PREFERENCES);
    setPreferencesState({ ...DEFAULT_NOTIFICATION_PREFERENCES });
  }, [userId]);

  // ── Audio unlock ──────────────────────────────────────────────────────────
  useEffect(() => {
    unlockAudio();
  }, []);

  // ── Sound + vibration ─────────────────────────────────────────────────────
  const playBeep = useCallback(({ urgent = false, force = false } = {}) => {
    const prefs = preferencesRef.current;
    if (shouldSuppressFeedback(prefs)) return false;

    if (prefs.vibrateEnabled) vibrateNotification({ enabled: true, urgent });
    if (!prefs.soundEnabled) return false;

    return playNotificationChime({ volume: prefs.soundVolume, urgent, force });
  }, []);

  /** Explicit "test sound" button in settings. Ignores quiet hours. */
  const previewSound = useCallback(() => {
    const prefs = preferencesRef.current;
    vibrateNotification({ enabled: prefs.vibrateEnabled, urgent: false });
    return playNotificationChime({ volume: prefs.soundVolume, force: true });
  }, []);

  // ── Browser notifications ─────────────────────────────────────────────────
  // Rate limiting rather than a "currently open" count. `showNotification()`
  // gives no handle on the popup, so there is no reliable close event to
  // decrement a live counter — an earlier version leaked and permanently
  // stopped browser notifications after 3. A short cooldown achieves the same
  // goal (a burst must not bury the desktop) and cannot leak.
  const lastBrowserNotificationAt = useRef(0);

  // Ids we have already raised a browser notification for. Prevents the
  // initial fetch (which may contain freshly-arrived unread rows) from
  // flooding the desktop on every page load, and stops socket replays from
  // re-raising a popup for the same id. Declared before the callback that
  // reads it to avoid a temporal-dead-zone hazard.
  const browserNotifiedRef = useRef(new Set());
  const isFirstFetchRef = useRef(true);

  const requestBrowserPermission = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setBrowserPermissionState('unsupported');
      return 'unsupported';
    }
    if (window.Notification.permission !== 'default') {
      setBrowserPermissionState(window.Notification.permission);
      return window.Notification.permission;
    }
    try {
      const permission = await window.Notification.requestPermission();
      setBrowserPermissionState(permission);
      if (permission === 'granted') registerPushSubscriptionRef.current?.();
      return permission;
    } catch {
      return 'denied';
    }
  }, []);

  /**
   * Show a browser-level notification. Returns true when one was created.
   * Prefer the Service Worker registration when available — those survive tab
   * backgrounding on mobile Chrome, unlike `new Notification()`.
   */
  const showBrowserNotification = useCallback(async (notification) => {
    const prefs = preferencesRef.current;
    if (!prefs.browserEnabled) return false;
    if (typeof window === 'undefined' || !('Notification' in window)) return false;
    if (window.Notification.permission !== 'granted') return false;

    // Dedupe: exactly one OS popup per notification id, ever, per tab.
    const id = notification?.id;
    if (!id || browserNotifiedRef.current.has(id)) return false;

    // Optional: only raise popups while the app is in the background. When the
    // user disabled this, respect it but still suppress a duplicate-id popup.
    if (prefs.browserOnlyWhenHidden && document.visibilityState === 'visible') {
      return false;
    }

    const now = Date.now();
    if (now - lastBrowserNotificationAt.current < BROWSER_NOTIFICATION_COOLDOWN_MS) {
      // Record the id anyway — otherwise it would pop up later out of context.
      browserNotifiedRef.current.add(id);
      return false;
    }

    const body = messagePreview(notification.message || notification.body || '');
    const title = notification.title || 'Trends Core';
    const tag = `trendscore-${id}`;
    const icon = '/branding/logo.png';
    const badge = '/branding/favicon.png';
    const suppressSound = shouldSuppressFeedback(prefs) || !prefs.soundEnabled;

    try {
      browserNotifiedRef.current.add(id);
      lastBrowserNotificationAt.current = now;

      if ('serviceWorker' in navigator) {
        const registration = await navigator.serviceWorker.getRegistration();
        if (registration?.showNotification) {
          await registration.showNotification(title, {
            body,
            icon,
            badge,
            tag,
            data: { url: notification.link || '/', notificationId: id },
            silent: suppressSound,
            renotify: false,
          });
          return true;
        }
      }

      const handle = new window.Notification(title, {
        body,
        icon,
        tag,
        silent: suppressSound,
      });
      handle.onclick = () => {
        try {
          window.focus();
        } catch {
          // ignore
        }
        handle.close();
      };
      return true;
    } catch {
      // Permission revoked mid-flight or the constructor is unsupported
      // (iOS Safari). Drop the id so a later attempt can retry.
      browserNotifiedRef.current.delete(id);
      return false;
    }
  }, []);

  // ── Fetch ─────────────────────────────────────────────────────────────────
  const fetchNotifications = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const resp = await api.userNotifications.getAll();
      if (resp.success && Array.isArray(resp.data)) {
        notificationIdsRef.current = new Set(resp.data.map((n) => n.id).filter(Boolean));
        setNotifications(resp.data);
      }
    } catch (err) {
      console.error('[Notifications] fetch failed:', err);
    }
  }, [isAuthenticated]);

  // ── Push subscription ─────────────────────────────────────────────────────
  const registerPushSubscription = useCallback(async () => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    try {
      const registration = await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      if (existing) return;

      let vapid;
      try {
        vapid = await api.userNotifications.getVapidPublicKey?.();
      } catch {
        console.warn('[Notifications] VAPID key unavailable — push skipped');
        return;
      }
      if (!vapid?.data?.publicKey) return;

      const urlBase64ToUint8Array = (base64String) => {
        const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
        const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
        const rawData = atob(base64);
        return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)));
      };

      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapid.data.publicKey),
      });

      await api.userNotifications.savePushSubscription?.(subscription);
    } catch (err) {
      console.warn('[Notifications] Push subscription failed:', err);
    }
  }, []);

  // Stable indirection so requestBrowserPermission (defined earlier) can reach
  // registerPushSubscription without a circular useCallback dependency.
  const registerPushSubscriptionRef = useRef(null);
  useEffect(() => {
    registerPushSubscriptionRef.current = registerPushSubscription;
  }, [registerPushSubscription]);

  // ── Socket + initial fetch ────────────────────────────────────────────────
  useEffect(() => {
    if (!isAuthenticated || !userId) return undefined;

    const socket = io(window.location.origin, {
      withCredentials: true,
      auth: { token: getAuthItem('token') },
    });

    socket.on('notification:new', (notification) => {
      if (!notification?.id || notificationIdsRef.current.has(notification.id)) return;
      notificationIdsRef.current.add(notification.id);
      browserNotifiedRef.current.add(notification.id);

      setNotifications((prev) => [{ ...notification, isRead: false }, ...prev]);
      setLastBuzzAt(Date.now());
      setLastBuzzType(notification.type || '');

      // 1. Chime — every new notification, throttled inside the sound service.
      playBeep({ urgent: URGENT_TYPES.has(String(notification.type || '').toUpperCase()) });

      // 2. Browser notification — all types, requires granted permission.
      showBrowserNotification(notification);
    });

    fetchNotifications();
    isFirstFetchRef.current = true;

    const handleSwMessage = (event) => {
      if (event.data?.type !== 'PLAY_CHIME') return;
      // A background push already produced an OS notification; the chime here
      // is the page-side audio bridge. Suppress it if the SW popup was silent.
      if (event.data.silent) return;
      playBeep({ urgent: String(event.data.soundType || '').includes('URGENT') });
    };
    navigator.serviceWorker?.addEventListener?.('message', handleSwMessage);

    return () => {
      socket.disconnect();
      navigator.serviceWorker?.removeEventListener?.('message', handleSwMessage);
    };
  }, [isAuthenticated, userId, fetchNotifications, playBeep, showBrowserNotification]);

  // ── Web Push registration (only with granted permission) ──────────────────
  useEffect(() => {
    if (!isAuthenticated || !userId) return;
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (window.Notification.permission === 'granted') {
      registerPushSubscription();
      return;
    }
    // Never auto-prompt. The prompt is raised from the settings UI so the user
    // sees an explanation first and the browser's "block" decision is informed.
  }, [isAuthenticated, userId, registerPushSubscription]);

  // Track permission changes (e.g. user flips it in the browser chrome).
  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return undefined;
    const interval = setInterval(() => {
      const current = getBrowserPermission();
      setBrowserPermissionState((prev) => (prev === current ? prev : current));
    }, 5000);
    return () => clearInterval(interval);
  }, []);

  // ── Mark single as read ───────────────────────────────────────────────────
  const markAsRead = useCallback(
    async (id) => {
      let snapshot = [];
      setNotifications((prev) => {
        snapshot = prev;
        return prev.map((n) => (n.id === id ? { ...n, isRead: true, readAt: new Date().toISOString() } : n));
      });
      setReminder((prev) => (prev && prev.id === id ? null : prev));
      try {
        await api.userNotifications.markAsRead(id);
      } catch (err) {
        console.error('[Notifications] markAsRead failed — reverting:', err);
        setNotifications(snapshot);
        fetchNotifications();
      }
    },
    [fetchNotifications]
  );

  // ── Mark all as read ──────────────────────────────────────────────────────
  const markAllAsRead = useCallback(async () => {
    const now = new Date().toISOString();
    let snapshot = [];
    setNotifications((prev) => {
      snapshot = prev;
      return prev.map((n) => (n.isRead ? n : { ...n, isRead: true, readAt: now }));
    });
    setReminder(null);
    try {
      await api.userNotifications.markAllAsRead();
    } catch (err) {
      console.error('[Notifications] markAllAsRead failed — reverting:', err);
      setNotifications(snapshot);
      fetchNotifications();
    }
  }, [fetchNotifications]);

  // ── Reminder scheduling ───────────────────────────────────────────────────
  // One timer for the single next-due notification, recomputed whenever the
  // unread set or preferences change. No polling interval: the timer is exact.
  const unreadNotifications = useMemo(() => {
    const list = notifications.filter((n) => !n.isRead);
    // Browsers keep the most recent first; the reminder wants oldest first.
    return list.slice().sort((a, b) => {
      const ta = Date.parse(a.createdAt || '') || 0;
      const tb = Date.parse(b.createdAt || '') || 0;
      return ta - tb;
    });
  }, [notifications]);

  // Rows that already existed on the server when this tab loaded were already
  // delivered (push / another tab). Record them so a later socket replay of the
  // same id cannot re-raise a chime or a browser popup.
  useEffect(() => {
    if (!isFirstFetchRef.current || notifications.length === 0) return;
    isFirstFetchRef.current = false;
    notifications.forEach((n) => {
      if (n?.id) browserNotifiedRef.current.add(n.id);
    });
  }, [notifications]);

  const reminderDelayMs = minutesToMs(preferences.reminderDelayMinutes) || DEFAULT_REMINDER_DELAY_MS;
  const reminderRepeatMs = minutesToMs(preferences.reminderRepeatMinutes) || DEFAULT_REPEAT_REMINDER_MS;

  useEffect(() => {
    if (!preferences.reminderEnabled || !isAuthenticated) {
      setReminder(null);
      return undefined;
    }
    if (unreadNotifications.length === 0) {
      setReminder(null);
      return undefined;
    }

    const computeDelay = () => {
      const next = getNextReminder({
        notifications: unreadNotifications,
        lastRemindedAt: lastRemindedAtRef.current,
        delayMs: reminderDelayMs,
        repeatMs: reminderRepeatMs,
        snoozeUntil: snoozeUntilRef.current,
        maxPerSession: preferences.reminderMaxPerSession ?? DEFAULT_MAX_REMINDERS_PER_SESSION,
        remindersThisSession: remindersThisSessionRef.current,
        now: Date.now(),
      });
      return next ? Math.max(0, next.dueAt - Date.now()) : null;
    };

    const delay = computeDelay();
    if (delay === null) return undefined;

    // A background tab throttles setTimeout to roughly once per minute (and
    // can freeze it entirely when the tab is discarded), so a 10-minute delay
    // may fire late or not at all before the user returns. We therefore:
    //   1. run a short watchdog that recomputes from wall-clock time, and
    //   2. validate `next` again inside the callback instead of trusting that
    //      the timer meant the window had elapsed.
    const fire = () => {
      const next = getNextReminder({
        notifications: unreadNotifications,
        lastRemindedAt: lastRemindedAtRef.current,
        delayMs: reminderDelayMs,
        repeatMs: reminderRepeatMs,
        snoozeUntil: snoozeUntilRef.current,
        maxPerSession: preferences.reminderMaxPerSession ?? DEFAULT_MAX_REMINDERS_PER_SESSION,
        remindersThisSession: remindersThisSessionRef.current,
        now: Date.now(),
      });
      if (!next || next.dueAt > Date.now()) return false;

      lastRemindedAtRef.current[next.key] = Date.now();
      remindersThisSessionRef.current += 1;

      const summary = describeReminder(unreadNotifications);
      setReminder({ id: next.key, notification: next.notification, summary });

      // The reminder is itself a notification event: one soft chime, throttled
      // by the same limiter so it cannot overlap the arrival chime.
      playBeep({ urgent: false });
      return true;
    };

    const timer = setTimeout(fire, delay);

    // Watchdog: cheap, and only does work when a reminder has actually come
    // due while the tab was throttled or hidden.
    const watchdog = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      if (fire()) clearInterval(watchdog);
    }, 30 * 1000);

    return () => {
      clearTimeout(timer);
      clearInterval(watchdog);
    };
  }, [
    unreadNotifications,
    preferences.reminderEnabled,
    preferences.reminderMaxPerSession,
    reminderDelayMs,
    reminderRepeatMs,
    reminderCycle,
    isAuthenticated,
    playBeep,
  ]);

  const dismissReminder = useCallback(() => setReminder(null), []);

  const snoozeReminder = useCallback((minutes = 30) => {
    // Bumping the cycle re-runs the scheduler effect with the new window; the
    // effect itself reads `snoozeUntilRef`, so we avoid mutating the list.
    snoozeUntilRef.current = Date.now() + minutes * 60 * 1000;
    setReminder(null);
    setReminderCycle((n) => n + 1);
  }, []);

  /** Jump straight to the bell from the reminder. */
  const openReminderTarget = useCallback((id) => {
    setReminder(null);
    if (id) markAsRead(id);
  }, [markAsRead]);

  const value = useMemo(
    () => ({
      // state
      notifications,
      unreadNotifications,
      unreadCount: unreadNotifications.length,
      lastBuzzAt,
      lastBuzzType,
      reminder,
      // preferences
      preferences,
      updatePreferences,
      resetPreferences,
      browserPermission,
      requestBrowserPermission,
      // actions
      markAsRead,
      markAllAsRead,
      fetchNotifications,
      dismissReminder,
      snoozeReminder,
      openReminderTarget,
      previewSound,
    }),
    [
      notifications,
      unreadNotifications,
      lastBuzzAt,
      lastBuzzType,
      reminder,
      preferences,
      updatePreferences,
      resetPreferences,
      browserPermission,
      requestBrowserPermission,
      markAsRead,
      markAllAsRead,
      fetchNotifications,
      dismissReminder,
      snoozeReminder,
      openReminderTarget,
      previewSound,
    ]
  );

  return (
    <UserNotificationContext.Provider value={value}>
      {children}
      <UnreadReminderToast />
    </UserNotificationContext.Provider>
  );
};

export const useUserNotifications = () => {
  const context = useContext(UserNotificationContext);
  if (!context) {
    throw new Error('useUserNotifications must be used within UserNotificationProvider');
  }
  return context;
};

/**
 * Safe variant for components that may render outside the provider (e.g. the
 * parent portal test harness). Returns the full API when available, otherwise
 * inert defaults.
 */
export const useOptionalUserNotifications = () =>
  useContext(UserNotificationContext) || {
    notifications: [],
    unreadNotifications: [],
    unreadCount: 0,
    lastBuzzAt: 0,
    lastBuzzType: '',
    reminder: null,
    preferences: DEFAULT_NOTIFICATION_PREFERENCES,
    updatePreferences: () => {},
    resetPreferences: () => {},
    browserPermission: 'default',
    requestBrowserPermission: async () => 'default',
    markAsRead: () => {},
    markAllAsRead: () => {},
    fetchNotifications: () => {},
    dismissReminder: () => {},
    snoozeReminder: () => {},
    openReminderTarget: () => {},
    previewSound: () => false,
  };
