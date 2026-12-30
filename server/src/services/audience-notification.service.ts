/**
 * In-app + push notifications for notices and shared documents.
 *
 * Deliberately sends no SMS or WhatsApp: publishing should never spend credits
 * by surprise. All functions are fire-and-forget and never throw.
 */
import prisma from '../config/database';
import { NotificationService, NotificationType } from './notification.service';
import logger from '../utils/logger';

const active = { status: 'ACTIVE' as const, archived: false };
const FAMILY = ['PARENT', 'STUDENT'];

async function send(userIds: Array<string | null | undefined>, authorId: string | undefined, title: string, message: string, module: string) {
    const ids = [...new Set(userIds.filter((id): id is string => Boolean(id) && id !== authorId))];
    if (!ids.length) return;
    const users = await prisma.user.findMany({ where: { id: { in: ids }, ...active }, select: { id: true } });
    // Small batches so a whole-school notice does not exhaust the database pool.
    for (let i = 0; i < users.length; i += 20) {
        await Promise.allSettled(users.slice(i, i + 20).map((user) => NotificationService.createNotification({
            userId: user.id, title, message, type: NotificationType.INFO, metadata: { module },
        })));
    }
}

const staffIds = async () =>
    (await prisma.user.findMany({ where: { ...active, role: { notIn: FAMILY as any } }, select: { id: true } })).map((u) => u.id);

const roleIds = async (roles: string[]) =>
    (await prisma.user.findMany({ where: { ...active, role: { in: roles as any } }, select: { id: true } })).map((u) => u.id);

export async function notifyNoticePublished(notice: {
    title: string; content: string; status: string; targetAudience: string | null;
    targetClassId: string | null; publishedAt: Date | null; createdById: string | null;
}) {
    try {
        // Drafts and future-dated notices stay silent.
        if (String(notice.status).toUpperCase() !== 'PUBLISHED') return;
        if (notice.publishedAt && notice.publishedAt > new Date()) return;

        const tokens = String(notice.targetAudience || '').toUpperCase().split(',').map((t) => t.trim()).filter(Boolean);
        const all = !tokens.length || tokens.includes('ALL');
        const ids: Array<string | null> = [];

        if (notice.targetClassId) {
            const learners = await prisma.learner.findMany({
                where: { archived: false, enrollments: { some: { classId: notice.targetClassId, active: true } } },
                select: { parentId: true, studentUserId: true },
            });
            if (all || tokens.includes('PARENTS')) ids.push(...learners.map((l) => l.parentId));
            if (all || tokens.includes('STUDENTS')) ids.push(...learners.map((l) => l.studentUserId));
        } else {
            if (all || tokens.includes('PARENTS')) ids.push(...await roleIds(['PARENT']));
            if (all || tokens.includes('STUDENTS')) ids.push(...await roleIds(['STUDENT']));
        }
        if (tokens.includes('TEACHERS')) ids.push(...await roleIds(['TEACHER']));
        if (tokens.includes('STAFF') || (all && !notice.targetClassId)) ids.push(...await staffIds());

        const body = notice.content.length > 160 ? `${notice.content.slice(0, 160)}...` : notice.content;
        await send(ids, notice.createdById || undefined, notice.title, body, 'NOTICES');
    } catch (error: any) {
        logger.warn('[AudienceNotification] notice failed', { error: error?.message });
    }
}

/** Bell and push to the parents of these learners. Never throws. */
export async function notifyParentsOfLearners(learnerIds: string[], title: string, message: string, module: string) {
    try {
        const learners = await prisma.learner.findMany({ where: { id: { in: learnerIds } }, select: { parentId: true } });
        await send(learners.map((l) => l.parentId), undefined, title, message, module);
    } catch (error: any) {
        logger.warn('[AudienceNotification] parent alert failed', { error: error?.message });
    }
}

/** Bell and push to specific users. Never throws. */
export async function notifyUsers(userIds: string[], title: string, message: string, module: string) {
    try {
        await send(userIds, undefined, title, message, module);
    } catch (error: any) {
        logger.warn('[AudienceNotification] user alert failed', { error: error?.message });
    }
}

export async function notifyDocumentShared(params: { label: string; category: string; ownerId: string; uploaderId?: string }) {
    try {
        const { label, category, ownerId, uploaderId } = params;
        let ids: string[] = [];
        if (category === 'circular') ids = [...await staffIds(), ...await roleIds(FAMILY)];
        else if (category === 'staff-notice') ids = await staffIds();
        else if (ownerId !== uploaderId) ids = [ownerId];
        await send(ids, uploaderId, 'New document', `${label} is now in your documents.`, 'DOCUMENTS');
    } catch (error: any) {
        logger.warn('[AudienceNotification] document failed', { error: error?.message });
    }
}
