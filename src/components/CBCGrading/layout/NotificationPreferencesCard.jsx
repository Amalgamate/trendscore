import React from 'react';
import { Bell, BellRing, Volume2, Moon, MonitorSmartphone, ShieldCheck, RotateCcw } from 'lucide-react';
import { Switch } from '../../ui/switch';
import { Button } from '../../ui/button';
import { useUserNotifications } from '../../../contexts/UserNotificationContext';

/**
 * NotificationPreferencesCard
 *
 * Exposes the three behaviours the notification pipeline implements:
 *   1. Sound on every new notification.
 *   2. Unread reminder after N minutes (default 10).
 *   3. Browser-level notifications for all types, opt-in via permission.
 *
 * Every control writes through `updatePreferences`, which clamps and persists
 * per user, so a half-broken slider or a stale localStorage value can never
 * produce a nonsense schedule.
 */

const Row = ({ icon: Icon, title, description, children, disabled }) => (
  <div className={`flex items-start gap-3 py-3 ${disabled ? 'opacity-60' : ''}`}>
    <div className="mt-0.5 rounded-lg bg-violet-50 p-2 text-violet-700">
      <Icon size={16} />
    </div>
    <div className="flex-1 min-w-0">
      <p className="text-sm font-semibold text-gray-900">{title}</p>
      <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{description}</p>
    </div>
    <div className="shrink-0">{children}</div>
  </div>
);

const permissionCopy = {
  granted: { label: 'Granted', tone: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  denied: { label: 'Blocked', tone: 'text-red-700 bg-red-50 border-red-200' },
  default: { label: 'Not requested', tone: 'text-gray-600 bg-gray-50 border-gray-200' },
  unsupported: { label: 'Unsupported', tone: 'text-gray-500 bg-gray-50 border-gray-200' },
};

const NotificationPreferencesCard = () => {
  const {
    preferences,
    updatePreferences,
    resetPreferences,
    browserPermission,
    requestBrowserPermission,
    previewSound,
  } = useUserNotifications();

  const permission = permissionCopy[browserPermission] || permissionCopy.default;
  const browserSupported = browserPermission !== 'unsupported';

  const handleAskPermission = async () => {
    const result = await requestBrowserPermission();
    if (result === 'granted') {
      updatePreferences({ browserEnabled: true });
    }
  };

  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
            <BellRing size={16} className="text-violet-700" />
            Notification alerts
          </h3>
          <p className="text-xs text-gray-500 mt-1">
            How the app gets your attention for new notifications.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={resetPreferences} className="h-8 gap-1.5 text-xs">
          <RotateCcw size={13} />
          Reset
        </Button>
      </div>

      <div className="mt-2 divide-y divide-gray-100">
        {/* ── Sound ─────────────────────────────────────────────────────── */}
        <Row
          icon={Volume2}
          title="Play a sound"
          description="A short chime plays once for each new notification. Rapid bursts are batched so it never repeats back-to-back."
        >
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={previewSound}
              disabled={!preferences.soundEnabled}
            >
              Test
            </Button>
            <Switch
              checked={preferences.soundEnabled}
              onCheckedChange={(checked) => updatePreferences({ soundEnabled: checked })}
              aria-label="Play a sound for new notifications"
            />
          </div>
        </Row>

        <div className="pl-11 pb-3">
          <div className="flex items-center gap-3">
            <span className="text-xs text-gray-600 w-16">Volume</span>
            <input
              type="range"
              min="0"
              max="100"
              step="5"
              value={Math.round(preferences.soundVolume * 100)}
              onChange={(e) => updatePreferences({ soundVolume: Number(e.target.value) / 100 })}
              disabled={!preferences.soundEnabled}
              className="flex-1 accent-violet-700 disabled:opacity-50"
              aria-label="Notification sound volume"
            />
            <span className="text-xs tabular-nums text-gray-500 w-10 text-right">
              {Math.round(preferences.soundVolume * 100)}%
            </span>
          </div>
          <label className="mt-2 flex items-center gap-2 text-xs text-gray-600">
            <input
              type="checkbox"
              checked={preferences.vibrateEnabled}
              onChange={(e) => updatePreferences({ vibrateEnabled: e.target.checked })}
              className="accent-violet-700"
            />
            Vibrate on supported devices
          </label>
        </div>

        {/* ── Reminder ──────────────────────────────────────────────────── */}
        <Row
          icon={Bell}
          title="Remind me about unread notifications"
          description="If a notification is still unread after the delay, one reminder appears. Each notification is reminded at most once per repeat window."
        >
          <Switch
            checked={preferences.reminderEnabled}
            onCheckedChange={(checked) => updatePreferences({ reminderEnabled: checked })}
            aria-label="Remind me about unread notifications"
          />
        </Row>

        <div className="pl-11 pb-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="text-xs text-gray-600">
            <span className="block mb-1">After (minutes)</span>
            <input
              type="number"
              min="1"
              max="240"
              value={preferences.reminderDelayMinutes}
              onChange={(e) => updatePreferences({ reminderDelayMinutes: e.target.value })}
              disabled={!preferences.reminderEnabled}
              className="w-full rounded-md border border-gray-200 px-2 py-1.5 text-sm disabled:opacity-50"
            />
          </label>
          <label className="text-xs text-gray-600">
            <span className="block mb-1">Repeat no sooner than</span>
            <select
              value={preferences.reminderRepeatMinutes}
              onChange={(e) => updatePreferences({ reminderRepeatMinutes: Number(e.target.value) })}
              disabled={!preferences.reminderEnabled}
              className="w-full rounded-md border border-gray-200 px-2 py-1.5 text-sm disabled:opacity-50"
            >
              {[15, 30, 60, 120, 240].map((m) => (
                <option key={m} value={m}>
                  {m < 60 ? `${m} min` : `${m / 60} hr`}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-gray-600">
            <span className="block mb-1">Max per session</span>
            <input
              type="number"
              min="1"
              max="50"
              value={preferences.reminderMaxPerSession}
              onChange={(e) => updatePreferences({ reminderMaxPerSession: e.target.value })}
              disabled={!preferences.reminderEnabled}
              className="w-full rounded-md border border-gray-200 px-2 py-1.5 text-sm disabled:opacity-50"
            />
          </label>
        </div>

        {/* ── Browser notifications ─────────────────────────────────────── */}
        <Row
          icon={MonitorSmartphone}
          title="Browser notifications"
          description="Desktop notifications for every notification type, including when this tab is in the background. Requires permission from your browser."
          disabled={!browserSupported}
        >
          <div className="flex items-center gap-2">
            <span className={`hidden sm:inline-flex rounded-full border px-2 py-1 text-[10px] font-semibold uppercase tracking-wide ${permission.tone}`}>
              {permission.label}
            </span>
            {browserSupported && browserPermission !== 'granted' && (
              <Button
                size="sm"
                className="h-8 text-xs bg-violet-700 hover:bg-violet-800"
                onClick={handleAskPermission}
                disabled={browserPermission === 'denied'}
              >
                <ShieldCheck size={13} className="mr-1.5" />
                Allow
              </Button>
            )}
            <Switch
              checked={preferences.browserEnabled && browserPermission === 'granted'}
              onCheckedChange={(checked) => {
                if (!checked) {
                  updatePreferences({ browserEnabled: false });
                  return;
                }
                if (browserPermission === 'granted') {
                  updatePreferences({ browserEnabled: true });
                  return;
                }
                handleAskPermission();
              }}
              disabled={!browserSupported || browserPermission === 'denied'}
              aria-label="Enable browser notifications"
            />
          </div>
        </Row>

        {browserPermission === 'denied' && (
          <p className="pl-11 pb-3 text-xs text-amber-700">
            Notifications are blocked for this site. Re-enable them in your browser's site
            settings (the padlock icon in the address bar), then reload.
          </p>
        )}

        <label className="flex items-center gap-2 pl-11 py-3 text-xs text-gray-600">
          <input
            type="checkbox"
            checked={preferences.browserOnlyWhenHidden}
            onChange={(e) => updatePreferences({ browserOnlyWhenHidden: e.target.checked })}
            disabled={!browserSupported || browserPermission !== 'granted'}
            className="accent-violet-700"
          />
          Only when the app is in the background
        </label>

        {/* ── Quiet hours ───────────────────────────────────────────────── */}
        <Row
          icon={Moon}
          title="Quiet hours"
          description="Mute sounds and vibrations during these hours. Browser notifications still appear silently."
        >
          <Switch
            checked={preferences.quietHoursEnabled}
            onCheckedChange={(checked) => updatePreferences({ quietHoursEnabled: checked })}
            aria-label="Enable quiet hours"
          />
        </Row>

        <div className="pl-11 pb-3 flex items-center gap-2 text-xs text-gray-600">
          <label className="flex items-center gap-1.5">
            From
            <input
              type="number"
              min="0"
              max="23"
              value={preferences.quietHoursStart}
              onChange={(e) => updatePreferences({ quietHoursStart: e.target.value })}
              disabled={!preferences.quietHoursEnabled}
              className="w-16 rounded-md border border-gray-200 px-2 py-1 text-sm disabled:opacity-50"
            />
            :00
          </label>
          <label className="flex items-center gap-1.5">
            to
            <input
              type="number"
              min="0"
              max="23"
              value={preferences.quietHoursEnd}
              onChange={(e) => updatePreferences({ quietHoursEnd: e.target.value })}
              disabled={!preferences.quietHoursEnabled}
              className="w-16 rounded-md border border-gray-200 px-2 py-1 text-sm disabled:opacity-50"
            />
            :00
          </label>
          <span className="text-gray-400">(overnight ranges are supported)</span>
        </div>
      </div>
    </div>
  );
};

export default NotificationPreferencesCard;
