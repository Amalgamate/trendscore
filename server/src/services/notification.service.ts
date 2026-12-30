import prisma from '../config/database';
import { getIO } from './socket.service';
import webpush from 'web-push';
import { PRODUCT_SUPPORT_EMAIL } from '../config/productIdentity';
import { PushSubscription } from '@prisma/client';

// ---------------------------------------------------------------------------
// VAPID initialisation — runs once when the module is first imported
// ---------------------------------------------------------------------------
const VAPID_PUBLIC  = process.env.VAPID_PUBLIC_KEY  || '';
const VAPID_PRIVATE = process.env.VAPID_PRIVATE_KEY || '';
const VAPID_SUBJECT = process.env.VAPID_SUBJECT     || `mailto:${PRODUCT_SUPPORT_EMAIL}`;

if (VAPID_PUBLIC && VAPID_PRIVATE) {
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);
} else {
  console.warn('[NotificationService] VAPID keys not configured — push notifications will be skipped.');
}

export enum NotificationType {
  INFO = 'INFO',
  SUCCESS = 'SUCCESS',
  WARNING = 'WARNING',
  ERROR = 'ERROR',
  WAIVER = 'WAIVER',
  GIT_UPDATE = 'GIT_UPDATE',
  APPROVAL = 'APPROVAL'
}

interface CreateNotificationParams {
  userId: string;
  title: string;
  message: string;
  type?: NotificationType;
  link?: string;
  showAsPopup?: boolean;
  metadata?: Record<string, any>;
}

const APPROVAL_NOTIFICATION_LINK = (requestId: string) => `/app/settings-approvals?requestId=${requestId}`;

/**
 * Rewrite internal notification links to be role-aware.
 * Links like /app/learning/assignments/{id} are valid for students/teachers
 * but not for parents, who navigate through the parent portal shell.
 * This rewrites those links to their parent-portal equivalents so that
 * when a parent taps a notification, they land on a route that exists
 * in their navigation context.
 */
const PARENT_LINK_REWRITES: Array<{ pattern: RegExp; replacement: string }> = [
  { pattern: /^\/app\/learning\/assignments\/[^/]+$/, replacement: '/app/parent-portal-homework' },
  { pattern: /^\/app\/learning\/assignments\/[^/]+\/submission\/[^/]+$/, replacement: '/app/parent-portal-homework' },
  { pattern: /^\/app\/learning\/lessons\/[^/]+$/, replacement: '/app/parent-portal-homework' },
  { pattern: /^\/app\/learning\/marketplace/, replacement: '/app/parent-portal-support' },
];

async function rewriteLinkForUser(userId: string, link?: string): Promise<string | undefined> {
  if (!link) return link;

  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (!user || user.role !== 'PARENT') return link;

    for (const { pattern, replacement } of PARENT_LINK_REWRITES) {
      if (pattern.test(link)) return replacement;
    }
    return link;
  } catch {
    return link;
  }
}

const getRequesterName = (request: {
  requestedBy?: { firstName?: string | null; lastName?: string | null } | null;
}) => {
  const name = [request.requestedBy?.firstName, request.requestedBy?.lastName]
    .filter(Boolean)
    .join(' ')
    .trim();
  return name || 'A user';
};

export class NotificationService {
  /**
   * Hard ceiling on the serialised size of `metadata`.
   *
   * Notifications are persisted once per recipient and never pruned, so anything
   * large in metadata multiplies. This is not hypothetical: clock-in/out events
   * copied a base64 profile photo into metadata, and 537 rows grew the table to
   * 1.75 GB — ~528 KB per row for a 70-character message.
   *
   * Oversized metadata is dropped rather than truncated, because a half-written
   * JSON object is worse than none. Callers that genuinely need to ship a large
   * blob must store it as a file and pass a URL.
   */
  static readonly MAX_METADATA_BYTES = 16 * 1024;

  /**
   * Returns metadata unchanged if it fits the budget, otherwise undefined.
   * Logs loudly so a regression is visible rather than silently swallowed.
   */
  private static guardMetadata(
    metadata: Record<string, any> | undefined,
    title: string
  ): Record<string, any> | undefined {
    if (!metadata) return metadata;
    let size: number;
    try {
      size = Buffer.byteLength(JSON.stringify(metadata), 'utf8');
    } catch {
      console.warn(`[NotificationService] metadata for "${title}" is not serialisable — dropped`);
      return undefined;
    }
    if (size > NotificationService.MAX_METADATA_BYTES) {
      console.warn(
        `[NotificationService] metadata for "${title}" is ${(size / 1024).toFixed(0)} KB, ` +
        `over the ${NotificationService.MAX_METADATA_BYTES / 1024} KB limit — dropped. ` +
        `Store large payloads as a file and pass a URL instead.`
      );
      return undefined;
    }
    return metadata;
  }

  /**
   * Create a notification and emit real-time event
   */
  static async createNotification(params: CreateNotificationParams) {
    const { userId, title, message, type = NotificationType.INFO, showAsPopup = false, metadata } = params;
    const safeMetadata = NotificationService.guardMetadata(metadata, title);

    // Rewrite the link to be role-aware (e.g., parent portal routes for PARENT users)
    const link = await rewriteLinkForUser(userId, params.link);

    try {
      // 1. Save to database
      const notification = await prisma.userNotification.create({
        data: {
          userId,
          title,
          message,
          type,
          link,
          showAsPopup,
          metadata: safeMetadata ?? undefined,
        }
      });

      // 2. Emit via socket.io to the specific user's room
      try {
        const io = getIO();
        io.to(userId).emit('notification:new', notification);
        console.log(`[NotificationService] Emitted real-time alert to user ${userId}`);
      } catch (socketError: any) {
        console.warn(`[NotificationService] Real-time emission failed (Socket not ready):`, socketError.message);
      }

      // 3. Fire a background Web Push so the user is notified even if the tab is closed
      NotificationService.sendPushToUser(userId, {
        title,
        body: message,
        url: link || '/',
        tag: `trendscore-${notification.id}`,
      }).catch((err) =>
        console.warn('[NotificationService] Push delivery error:', err?.message)
      );

      return notification;
    } catch (error) {
      console.error('[NotificationService] Failed to create notification:', error);
      throw error;
    }
  }

  /**
   * Notify multiple users (e.g., all admins).
   *
   * `excludeUserIds` removes specific users from the audience regardless of
   * their role — used by maker-checker flows so the person who submitted a
   * request is never prompted to approve it themselves.
   */
  static async notifyRoles(
    roles: string[],
    params: Omit<CreateNotificationParams, 'userId'>,
    options: { excludeUserIds?: string[] } = {}
  ) {
    const excluded = new Set((options.excludeUserIds || []).filter(Boolean));
    const users = await prisma.user.findMany({
      where: {
        OR: [
          { role: { in: roles as any } },
          { roles: { hasSome: roles as any } },
        ],
        status: 'ACTIVE',
        archived: false,
        ...(excluded.size > 0 ? { id: { notIn: [...excluded] } } : {}),
      },
      select: { id: true }
    });

    const notifications = await Promise.all(
      users.map(user => this.createNotification({ ...params, userId: user.id }))
    );

    return notifications;
  }

  /**
   * Create an approval notification once for a user/request/event.
   *
   * Approval records are operational tasks, so they must always land in the
   * central bell table. The metadata tuple lets submit-time, step-advance, and
   * fetch-time sync paths share one dedupe rule without adding a schema change.
   */
  static async createApprovalNotification(params: {
    userId: string;
    requestId: string;
    event: 'PENDING_APPROVAL' | 'REQUEST_APPROVED' | 'REQUEST_REJECTED' | 'REQUEST_EXPIRED' | 'REQUEST_OVERRIDDEN';
    title: string;
    message: string;
    link?: string;
    showAsPopup?: boolean;
    metadata?: Record<string, any>;
  }) {
    const existing = await prisma.userNotification.findMany({
      where: {
        userId: params.userId,
        type: NotificationType.APPROVAL,
      },
      select: { id: true, isRead: true, metadata: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const existingNotification = existing.find((notification) => {
      const metadata = notification.metadata as Record<string, any> | null;
      return metadata?.requestId === params.requestId && metadata?.event === params.event;
    });

    if (existingNotification) {
      if (params.event === 'PENDING_APPROVAL' && existingNotification.isRead) {
        return prisma.userNotification.update({
          where: { id: existingNotification.id },
          data: { isRead: false, readAt: null },
        });
      }
      return null;
    }

    return this.createNotification({
      userId: params.userId,
      title: params.title,
      message: params.message,
      type: NotificationType.APPROVAL,
      link: params.link || APPROVAL_NOTIFICATION_LINK(params.requestId),
      showAsPopup: params.showAsPopup ?? false,
      metadata: {
        ...(params.metadata || {}),
        kind: 'APPROVAL_ENGINE',
        requestId: params.requestId,
        event: params.event,
      },
    });
  }

  /**
   * Force-sync pending approval assignments into the central bell table.
   *
   * This covers approvals that were created before real-time notification
   * wiring, missed a non-blocking notification write, or advanced while the
   * user's browser/socket was offline. Fetching the bell becomes the safety net.
   */
  static async syncApprovalNotificationsForUser(userId: string) {
    // Close tasks that are no longer waiting on this user (decided, expired or
    // moved to another step), so they stop showing as pending.
    const [open, unread] = await Promise.all([
      prisma.approvalRequest.findMany({
        where: { status: 'PENDING', resolvedApproverIds: { has: userId } },
        select: { id: true },
      }),
      prisma.userNotification.findMany({
        where: { userId, type: NotificationType.APPROVAL, isRead: false },
        select: { id: true, metadata: true },
      }),
    ]);
    const openIds = new Set(open.map((r) => r.id));
    const stale = unread
      .filter((n) => {
        const meta = n.metadata as Record<string, any> | null;
        return meta?.kind === 'APPROVAL_ENGINE' && meta.event === 'PENDING_APPROVAL' && !openIds.has(meta.requestId);
      })
      .map((n) => n.id);
    if (stale.length) {
      await prisma.userNotification.updateMany({ where: { id: { in: stale }, userId }, data: { isRead: true, readAt: new Date() } });
    }

    const requests = await prisma.approvalRequest.findMany({
      where: {
        status: 'PENDING',
        resolvedApproverIds: { has: userId },
      },
      include: {
        requestedBy: {
          select: { firstName: true, lastName: true },
        },
      },
      orderBy: { updatedAt: 'desc' },
      take: 50,
    });

    await Promise.all(
      requests.map((request) =>
        this.createApprovalNotification({
          userId,
          requestId: request.id,
          event: 'PENDING_APPROVAL',
          title: 'Approval Needed',
          message: `${getRequesterName(request)} submitted a ${request.requestType.replace(/_/g, ' ').toLowerCase()} request.`,
          showAsPopup: true,
          metadata: {
            module: request.module,
            requestType: request.requestType,
            status: request.status,
            currentStepNumber: request.currentStepNumber,
          },
        }).catch((err) =>
          console.warn(`[NotificationService] Approval sync failed for user ${userId}, request ${request.id}:`, err?.message)
        )
      )
    );
  }

  /**
   * Get ALL recent notifications for a user (both read and unread).
   *
   * Supports optional cursor-based pagination (cursor = ISO timestamp,
   * returns rows older than the cursor), type filtering, and unread-only mode.
   */
  static async getUserNotifications(
    userId: string,
    limit = 30,
    cursor?: string,
    typeFilter?: string[],
    unreadOnly = false,
  ) {
    await this.syncApprovalNotificationsForUser(userId);

    const where: any = { userId };

    if (cursor) {
      where.createdAt = { lt: new Date(cursor) };
    }
    if (typeFilter && typeFilter.length > 0) {
      where.type = { in: typeFilter };
    }
    if (unreadOnly) {
      where.isRead = false;
    }

    return prisma.userNotification.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  /**
   * Mark a single notification as read.
   * Scoped to userId so a user cannot mark another user's notification.
   */
  static async markAsRead(notificationId: string, userId: string) {
    return prisma.userNotification.updateMany({
      where: { id: notificationId, userId, isRead: false },
      data: { isRead: true, readAt: new Date() }
    });
  }

  /**
   * Mark all unread notifications as read for a user — EXCEPT live fee
   * configuration approval tasks. Those are actionable work items: they must
   * stay unread (bell + reminder + Approvals list) until the approver actually
   * approves/rejects or marks them handled, so a "Mark all read" sweep can
   * never silently dismiss a pending scholarship.
   */
  static async markAllAsRead(userId: string) {
    const unread = await prisma.userNotification.findMany({
      where: { userId, isRead: false },
      select: { id: true, metadata: true, type: true },
    });
    const keep = new Set<string>();
    for (const n of unread) {
      const meta = (n.metadata || {}) as Record<string, any>;
      if (meta.kind === 'FEE_CONFIGURATION_APPROVAL') keep.add(n.id);
    }
    const ids = unread.filter((n) => !keep.has(n.id)).map((n) => n.id);
    if (ids.length === 0) return { count: 0 };
    return prisma.userNotification.updateMany({
      where: { id: { in: ids }, userId, isRead: false },
      data: { isRead: true, readAt: new Date() }
    });
  }

  // -------------------------------------------------------------------------
  // Web Push
  // -------------------------------------------------------------------------

  /** Return the VAPID public key for the client to subscribe with */
  static getVapidPublicKey(): string {
    return VAPID_PUBLIC;
  }

  /** Persist a new push subscription (upsert by endpoint) */
  static async savePushSubscription(params: {
    userId: string;
    endpoint: string;
    p256dh: string;
    auth: string;
    userAgent?: string;
  }) {
    return prisma.pushSubscription.upsert({
      where: { endpoint: params.endpoint },
      update: {
        userId: params.userId,
        p256dh: params.p256dh,
        auth: params.auth,
        userAgent: params.userAgent,
      },
      create: {
        userId: params.userId,
        endpoint: params.endpoint,
        p256dh: params.p256dh,
        auth: params.auth,
        userAgent: params.userAgent,
      },
    });
  }

  /** Send a push notification to every registered device of a user */
  static async sendPushToUser(
    userId: string,
    payload: { title: string; body: string; url?: string; tag?: string }
  ) {
    if (!VAPID_PUBLIC || !VAPID_PRIVATE) return;

    const subscriptions = await prisma.pushSubscription.findMany({
      where: { userId },
    });

    const results = await Promise.allSettled(
      subscriptions.map(async (sub: PushSubscription) => {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            JSON.stringify(payload)
          );
        } catch (err: any) {
          // 410 Gone = subscription expired — clean it up
          if (err.statusCode === 410 || err.statusCode === 404) {
            await prisma.pushSubscription.delete({ where: { id: sub.id } }).catch(() => {});
            console.log(`[Push] Removed stale subscription ${sub.id} for user ${userId}`);
          } else {
            console.warn(`[Push] Failed to send to subscription ${sub.id}:`, err.message);
          }
        }
      })
    );

    return results;
  }
}
