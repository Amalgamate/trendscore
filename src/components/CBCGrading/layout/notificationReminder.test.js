import {
  getReminderDelay,
  getNextReminder,
  describeReminder,
  shouldScheduleReminder,
  DEFAULT_REMINDER_DELAY_MS,
  DEFAULT_REPEAT_REMINDER_MS,
  MIN_UNREAD_FOR_REMINDER,
} from './notificationReminder';

const MIN = 60 * 1000;
const iso = (ts) => new Date(ts).toISOString();

const unread = (id, arrivedAt, extra = {}) => ({
  id,
  isRead: false,
  createdAt: iso(arrivedAt),
  ...extra,
});

describe('notification reminder timing', () => {
  describe('legacy count-based signature', () => {
    it('does not schedule when unread is below threshold', () => {
      expect(shouldScheduleReminder({ unreadCount: MIN_UNREAD_FOR_REMINDER - 1 })).toBe(false);
      expect(
        getReminderDelay({
          unreadCount: 0,
          sessionStartedAt: 0,
          lastReminderAt: null,
          now: 60 * MIN,
        })
      ).toBeNull();
    });

    it('anchors the first reminder delay at session start', () => {
      expect(
        getReminderDelay({
          unreadCount: 1,
          sessionStartedAt: 0,
          lastReminderAt: null,
          now: 1 * MIN,
        })
      ).toBe(DEFAULT_REMINDER_DELAY_MS - 1 * MIN);
    });

    it('is due immediately once the delay has elapsed', () => {
      expect(
        getReminderDelay({
          unreadCount: 3,
          sessionStartedAt: 0,
          lastReminderAt: null,
          now: DEFAULT_REMINDER_DELAY_MS + 1000,
        })
      ).toBe(0);
    });
  });

  describe('per-notification eligibility (10 minutes)', () => {
    it('defaults to a 10 minute delay', () => {
      expect(DEFAULT_REMINDER_DELAY_MS).toBe(10 * MIN);
    });

    it('schedules a single important notification, not only batches', () => {
      const now = 3 * MIN;
      const result = getNextReminder({ notifications: [unread('a', 0)], now });
      expect(result).not.toBeNull();
      expect(result.key).toBe('a');
      expect(result.dueAt).toBe(DEFAULT_REMINDER_DELAY_MS);
    });

    it('reports the remaining delay for a notification that just arrived', () => {
      const now = 4 * MIN;
      const delay = getReminderDelay({
        notifications: [unread('a', now)],
        now,
      });
      expect(delay).toBe(DEFAULT_REMINDER_DELAY_MS);
    });

    it('picks the earliest-arriving notification', () => {
      const now = 0;
      const result = getNextReminder({
        notifications: [unread('new', 5 * MIN), unread('old', 0)],
        now,
      });
      expect(result.key).toBe('old');
    });

    it('ignores notifications that are already read', () => {
      const now = 20 * MIN;
      const delay = getReminderDelay({
        notifications: [{ id: 'r', isRead: true, createdAt: iso(0) }],
        now,
      });
      expect(delay).toBeNull();
    });

    it('does not remind the same notification twice inside the repeat window', () => {
      const now = 15 * MIN;
      const lastRemindedAt = { a: 12 * MIN };

      const result = getNextReminder({ notifications: [unread('a', 0)], lastRemindedAt, now });
      expect(result.dueAt).toBe(12 * MIN + DEFAULT_REPEAT_REMINDER_MS);
    });

    it('respects a snooze by pushing the reminder later', () => {
      const now = 20 * MIN;
      const snoozeUntil = now + 30 * MIN;
      const result = getNextReminder({
        notifications: [unread('a', 0)],
        snoozeUntil,
        now,
      });
      expect(result.dueAt).toBe(snoozeUntil);
    });
  });

  describe('anti-nagging', () => {
    it('stops after the session budget is exhausted', () => {
      const delay = getReminderDelay({
        notifications: [unread('a', 0)],
        remindersThisSession: 6,
        maxPerSession: 6,
        now: 60 * MIN,
      });
      expect(delay).toBeNull();
    });

    it('reports that nothing should be scheduled once budget is spent', () => {
      expect(
        shouldScheduleReminder({
          notifications: [unread('a', 0)],
          remindersThisSession: 6,
          maxPerSession: 6,
        })
      ).toBe(false);
    });

    it('treats notifications with no timestamp as freshly arrived', () => {
      const now = 5 * MIN;
      const result = getNextReminder({
        notifications: [{ id: 'x', isRead: false }],
        now,
      });
      expect(result.dueAt).toBe(now + DEFAULT_REMINDER_DELAY_MS);
    });
  });

  it('describes the unread backlog for the reminder toast', () => {
    const now = 25 * MIN;
    const summary = describeReminder([unread('a', 0), unread('b', 10 * MIN)], now);
    expect(summary.count).toBe(2);
    expect(summary.single).toBe(false);
    expect(summary.oldestWaitingMinutes).toBe(25);
  });
});
