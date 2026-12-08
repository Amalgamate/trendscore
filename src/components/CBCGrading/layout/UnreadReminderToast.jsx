import React from 'react';
import { Bell, Clock, X } from 'lucide-react';
import { useUserNotifications } from '../../../contexts/UserNotificationContext';
import usePageNavigation from '../../../hooks/usePageNavigation';

/**
 * UnreadReminderToast
 *
 * Rendered by the provider itself (not by a shell layout) so the reminder shows
 * up on desktop, mobile and the parent portal. Mounting it once app-wide also
 * means a single instance, so the toast cannot stack.
 *
 * Navigation uses `usePageNavigation` (the Zustand UI store) rather than
 * react-router: the app shell inside `/app/*` is store-driven, so a router
 * navigation here would not change the rendered page.
 */
const UnreadReminderToast = () => {
  const { reminder, unreadCount, dismissReminder, snoozeReminder, markAsRead } =
    useUserNotifications();
  const navigateTo = usePageNavigation();

  if (!reminder) return null;

  const summary = reminder.summary || {};
  const count = summary.count ?? unreadCount;
  const waiting = summary.oldestWaitingMinutes;
  const title = summary.firstTitle
    ? String(summary.firstTitle).slice(0, 80)
    : 'You have unread notifications';

  const goToCenter = () => {
    if (reminder.notification?.id) markAsRead(reminder.notification.id);
    dismissReminder();
    try {
      navigateTo('notification-center');
    } catch {
      // Store unavailable (storybook/test) — dismissing is enough.
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 right-4 z-[150] w-[min(20rem,calc(100vw-2rem))] rounded-2xl border border-gray-200 bg-white/95 p-4 shadow-2xl backdrop-blur-xl animate-in slide-in-from-bottom-4 duration-300 sm:bottom-6 sm:right-6"
    >
      <div className="flex items-start gap-3">
        <div className="rounded-full bg-brand-purple/10 p-2 text-brand-purple">
          <Bell size={18} className="animate-wiggle" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-gray-900">Still unread</p>
          <p className="mt-1 truncate text-xs text-gray-700">{title}</p>
          <p className="mt-1 text-[11px] text-gray-500 flex items-center gap-1">
            <Clock size={11} />
            {waiting && waiting >= 1
              ? `${count} unread · oldest waiting ${waiting} min`
              : `${count} unread notification${count === 1 ? '' : 's'}`}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={goToCenter}
              className="rounded-md bg-brand-purple px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-white"
            >
              Review
            </button>
            <button
              type="button"
              onClick={() => snoozeReminder(30)}
              className="rounded-md border border-gray-200 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-gray-700"
            >
              Snooze 30m
            </button>
            <button
              type="button"
              onClick={dismissReminder}
              className="rounded-md px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-gray-500"
            >
              Later
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={dismissReminder}
          aria-label="Dismiss reminder"
          className="rounded p-1 text-gray-400 hover:text-gray-700"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
};

export default UnreadReminderToast;
