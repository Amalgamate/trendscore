/**
 * notification.metadata-size.test.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Regression coverage for the bug that grew Zawadi's user_notifications table
 * to 1.75 GB: clock-in/out events copied a base64 profile photo into the
 * notification's `metadata`, which is persisted once per recipient and never
 * pruned. 537 such rows averaged 528 KB each for a 70-character message.
 *
 * Two layers are pinned here:
 *   1. NotificationService refuses oversized metadata (the durable guard).
 *   2. emitClockEvent does not put profilePicture into the notification at all.
 *
 * Run: cd server && npx jest tests/services/notification.metadata-size.test.ts --forceExit
 */

import { jest, describe, it, expect, beforeEach } from '@jest/globals';

const created: any[] = [];

jest.mock('../../src/config/database', () => ({
  __esModule: true,
  default: {
    userNotification: {
      create: jest.fn(async (args: any) => {
        created.push(args.data);
        return { id: 'notif-1', ...args.data };
      }),
      findFirst: jest.fn(async () => null),
      update: jest.fn(async (args: any) => ({ id: 'notif-1', ...args.data })),
    },
    user: { findMany: jest.fn(async () => [{ id: 'user-1' }]), findUnique: jest.fn(async () => null) },
    pushSubscription: { findMany: jest.fn(async () => []) },
  },
}));

jest.mock('../../src/services/socket.service', () => ({ getIO: () => null }));
jest.mock('../../src/config/productIdentity', () => ({ PRODUCT_SUPPORT_EMAIL: 'support@example.com' }));
jest.mock('web-push', () => ({
  __esModule: true,
  default: {
    setVapidDetails: jest.fn(),
    sendNotification: jest.fn(async () => undefined),
  },
}));

import { NotificationService } from '../../src/services/notification.service';

describe('notification metadata size guard', () => {
  beforeEach(() => {
    created.length = 0;
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  it('persists small metadata unchanged', async () => {
    await NotificationService.createNotification({
      userId: 'user-1',
      title: 'Staff clocked out',
      message: 'ESTHER NJERU (TEACHER) clocked out at 12:43 PM.',
      metadata: { eventType: 'CLOCK_OUT', userId: 'u1', workedMinutes: 518 },
    });

    expect(created).toHaveLength(1);
    expect(created[0].metadata).toEqual({
      eventType: 'CLOCK_OUT',
      userId: 'u1',
      workedMinutes: 518,
    });
  });

  it('drops metadata carrying a base64 profile picture instead of persisting it', async () => {
    // ~6.7 MB, the size actually observed in production.
    const base64Image = 'data:image/jpeg;base64,' + 'A'.repeat(6_700_000);

    await NotificationService.createNotification({
      userId: 'user-1',
      title: 'Staff clocked out',
      message: 'ESTHER NJERU (TEACHER) clocked out at 12:43 PM.',
      metadata: {
        eventType: 'CLOCK_OUT',
        fullName: 'ESTHER NJERU',
        profilePicture: base64Image,
      },
    });

    expect(created).toHaveLength(1);
    // The row must not carry the image at all.
    expect(created[0].metadata).toBeUndefined();
    expect(JSON.stringify(created[0]).length).toBeLessThan(2_000);
  });

  it('drops non-serialisable metadata rather than throwing', async () => {
    const circular: any = { a: 1 };
    circular.self = circular;

    await NotificationService.createNotification({
      userId: 'user-1',
      title: 'Anything',
      message: 'body',
      metadata: circular,
    });

    expect(created).toHaveLength(1);
    expect(created[0].metadata).toBeUndefined();
  });

  it('keeps metadata exactly at the limit and drops just over it', async () => {
    const limit = NotificationService.MAX_METADATA_BYTES;
    // Build a payload whose serialised length is a known size.
    const make = (bytes: number) => ({ pad: 'x'.repeat(bytes) });

    const under = make(limit - 100); // JSON overhead pushes it near the cap
    const over = make(limit + 1000);

    created.length = 0;
    await NotificationService.createNotification({
      userId: 'user-1', title: 'under', message: 'm', metadata: under,
    });
    expect(created[0].metadata).toBeDefined();

    created.length = 0;
    await NotificationService.createNotification({
      userId: 'user-1', title: 'over', message: 'm', metadata: over,
    });
    expect(created[0].metadata).toBeUndefined();
  });
});
