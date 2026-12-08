/**
 * Unread notification reminder timing.
 *
 * Previously the Header shipped a coarse session-level rule: "if two or more
 * notifications are unread after five minutes, nag; repeat every two hours."
 * That has two problems — a single important notification never triggered a
 * reminder, and a burst of old notifications triggered one immediately on
 * every page load (because `sessionStartedAt` resets).
 *
 * The rule is now per notification:
 *   • a notification becomes eligible `reminderDelayMinutes` after it arrived
 *     (default 10 minutes, the product requirement);
 *   • at most one reminder is raised per notification, and the same
 *     notification cannot be reminded twice inside `reminderRepeatMinutes`;
 *   • snoozing pushes every pending reminder back;
 *   • a session-wide cap stops the reminder from nagging indefinitely.
 *
 * All functions here are pure so the timing can be tested without timers.
 */

export const DEFAULT_REMINDER_DELAY_MS = 10 * 60 * 1000;
export const DEFAULT_REPEAT_REMINDER_MS = 30 * 60 * 1000;
export const DEFAULT_SNOOZE_MS = 30 * 60 * 1000;
export const DEFAULT_MAX_REMINDERS_PER_SESSION = 6;

/**
 * Backwards-compatible constants. Kept because older call sites and tests
 * reference them; they now describe the default (10 minute) behaviour.
 */
export const INITIAL_REMINDER_DELAY_MS = DEFAULT_REMINDER_DELAY_MS;
export const REPEAT_REMINDER_DELAY_MS = DEFAULT_REPEAT_REMINDER_MS;

/** Minimum number of eligible notifications before a reminder is raised. */
export const MIN_UNREAD_FOR_REMINDER = 1;

export const getNotificationTimestamp = (notification) => {
  if (!notification) return null;
  const raw = notification.createdAt || notification.receivedAt || notification.timestamp;
  if (!raw) return null;
  const ts = typeof raw === 'number' ? raw : Date.parse(raw);
  return Number.isFinite(ts) ? ts : null;
};

export const getNotificationKey = (notification, index = 0) =>
  String(notification?.id ?? notification?.key ?? `idx-${index}`);

/**
 * Compute when the next reminder should fire.
 *
 * @param {object} params
 * @param {Array} params.notifications       unread notifications
 * @param {object} [params.lastRemindedAt]   map of notificationKey → timestamp
 * @param {number} [params.delayMs]          eligibility delay (default 10 min)
 * @param {number} [params.repeatMs]         minimum gap per notification
 * @param {number} [params.snoozeUntil]      absolute timestamp; pushes reminders later
 * @param {number} [params.maxPerSession]    reminder budget; 0 disables
 * @param {number} [params.remindersThisSession]
 * @param {number} [params.now]
 * @returns {{ key: string, notification: object, dueAt: number } | null}
 */
export const getNextReminder = ({
  notifications = [],
  lastRemindedAt = {},
  delayMs = DEFAULT_REMINDER_DELAY_MS,
  repeatMs = DEFAULT_REPEAT_REMINDER_MS,
  snoozeUntil = 0,
  maxPerSession = DEFAULT_MAX_REMINDERS_PER_SESSION,
  remindersThisSession = 0,
  now = Date.now(),
} = {}) => {
  if (!Array.isArray(notifications) || notifications.length < MIN_UNREAD_FOR_REMINDER) return null;
  if (maxPerSession > 0 && remindersThisSession >= maxPerSession) return null;

  let best = null;

  notifications.forEach((notification, index) => {
    if (!notification || notification.isRead) return;
    const key = getNotificationKey(notification, index);

    // Fall back to "now" for notifications with no usable timestamp: treating
    // them as freshly arrived avoids reminding a user about something the UI
    // just rendered.
    const arrivedAt = getNotificationTimestamp(notification) ?? now;
    let dueAt = arrivedAt + delayMs;

    const previous = lastRemindedAt[key];
    if (previous) dueAt = Math.max(dueAt, previous + repeatMs);

    if (snoozeUntil > 0) dueAt = Math.max(dueAt, snoozeUntil);

    if (!best || dueAt < best.dueAt) {
      best = { key, notification, dueAt };
    }
  });

  return best;
};

/**
 * Delay in milliseconds until the next reminder, or null when nothing is
 * scheduled. Returns 0 when a reminder is already due.
 */
export const getReminderDelay = ({
  notifications = [],
  unreadCount,
  lastRemindedAt = {},
  delayMs = DEFAULT_REMINDER_DELAY_MS,
  repeatMs = DEFAULT_REPEAT_REMINDER_MS,
  snoozeUntil = 0,
  maxPerSession = DEFAULT_MAX_REMINDERS_PER_SESSION,
  remindersThisSession = 0,
  now = Date.now(),
  // Legacy count-based signature (kept for older call sites / tests).
  sessionStartedAt,
  lastReminderAt,
  threshold = MIN_UNREAD_FOR_REMINDER,
} = {}) => {
  const hasList = Array.isArray(notifications) && notifications.length > 0;

  if (!hasList) {
    // Count-only mode: no per-notification timestamps exist, so anchor the
    // countdown at session start and re-anchor at the last reminder.
    const count = Number.isFinite(unreadCount) ? unreadCount : 0;
    if (count < threshold) return null;
    if (maxPerSession > 0 && remindersThisSession >= maxPerSession) return null;

    const anchor = Number.isFinite(lastReminderAt) && lastReminderAt
      ? lastReminderAt + repeatMs
      : (Number.isFinite(sessionStartedAt) ? sessionStartedAt : now) + delayMs;

    return Math.max(0, Math.max(anchor, snoozeUntil || 0) - now);
  }

  const next = getNextReminder({
    notifications,
    lastRemindedAt,
    delayMs,
    repeatMs,
    snoozeUntil,
    maxPerSession,
    remindersThisSession,
    now,
  });

  if (!next) return null;
  return Math.max(0, next.dueAt - now);
};

export const shouldScheduleReminder = ({
  unreadCount = 0,
  notifications,
  maxPerSession = DEFAULT_MAX_REMINDERS_PER_SESSION,
  remindersThisSession = 0,
} = {}) => {
  if (maxPerSession > 0 && remindersThisSession >= maxPerSession) return false;
  if (Array.isArray(notifications)) {
    return notifications.some((n) => n && !n.isRead);
  }
  return unreadCount >= MIN_UNREAD_FOR_REMINDER;
};

/** Human readable summary used by the reminder toast. */
export const describeReminder = (notifications = [], now = Date.now()) => {
  const list = notifications.filter((n) => n && !n.isRead);
  if (list.length === 0) return null;

  // Oldest unread notification drives the wording — "waiting for 12 minutes".
  let oldest = null;
  list.forEach((n) => {
    const ts = getNotificationTimestamp(n);
    if (ts !== null && (oldest === null || ts < oldest)) oldest = ts;
  });

  const waitingMinutes = oldest === null ? null : Math.max(0, Math.floor((now - oldest) / 60000));

  return {
    count: list.length,
    oldestWaitingMinutes: waitingMinutes,
    firstTitle: list[0]?.title || '',
    single: list.length === 1,
  };
};
