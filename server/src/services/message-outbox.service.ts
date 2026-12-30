/**
 * Durable WhatsApp queue.
 *
 * Baileys is an unofficial client, so one process owns the socket and queued
 * messages go out slowly: random gaps, a daily cap and quiet hours. This lowers
 * the risk of the school's number being banned; it does not remove it.
 */
import { randomUUID } from 'crypto';
import prisma from '../config/database';
import logger from '../utils/logger';

/** Only the first API instance may hold the WhatsApp session. */
export const whatsappOwner = process.env.WHATSAPP_OWNER
    ? process.env.WHATSAPP_OWNER === 'true'
    : !/cron-worker/.test(process.argv[1] || '') && (process.env.NODE_APP_INSTANCE || '0') === '0';

const DAILY_CAP = Number(process.env.WHATSAPP_DAILY_CAP || 200);
const EAT_MS = 3 * 60 * 60 * 1000;
const MAX_ATTEMPTS = 3;

/** Adds a message to the queue. Returns false for a duplicate dedupeKey. */
export async function enqueueWhatsApp(recipient: string, body: string, dedupeKey?: string): Promise<boolean> {
    const rows = await prisma.$executeRaw`
        INSERT INTO "message_outbox" ("id", "channel", "recipient", "body", "dedupeKey")
        VALUES (${randomUUID()}, 'WHATSAPP', ${recipient}, ${body}, ${dedupeKey ?? null})
        ON CONFLICT ("dedupeKey") DO NOTHING`;
    return rows > 0;
}

type Send = (to: string, message: string) => Promise<{ success: boolean; error?: string; message?: string }>;

async function sendNext(send: Send): Promise<void> {
    const local = new Date(Date.now() + EAT_MS);
    const hour = local.getUTCHours();
    if (hour < 7 || hour >= 20) return; // quiet hours, East Africa Time

    const dayStart = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - EAT_MS);
    const [{ count }] = await prisma.$queryRaw<Array<{ count: number }>>`
        SELECT COUNT(*)::int AS count FROM "message_outbox" WHERE "status" = 'SENT' AND "sentAt" >= ${dayStart}`;
    if (count >= DAILY_CAP) return;

    const [next] = await prisma.$queryRaw<Array<{ id: string; recipient: string; body: string; attempts: number }>>`
        UPDATE "message_outbox" SET "status" = 'SENDING', "attempts" = "attempts" + 1
        WHERE "id" = (
            SELECT "id" FROM "message_outbox"
            WHERE "status" = 'PENDING' AND "channel" = 'WHATSAPP' AND "sendAfter" <= ${new Date()}
            ORDER BY "createdAt" LIMIT 1 FOR UPDATE SKIP LOCKED
        )
        RETURNING "id", "recipient", "body", "attempts"`;
    if (!next) return;

    const result = await send(next.recipient, next.body);
    if (result.success) {
        await prisma.$executeRaw`UPDATE "message_outbox" SET "status" = 'SENT', "sentAt" = ${new Date()} WHERE "id" = ${next.id}`;
    } else {
        const status = next.attempts >= MAX_ATTEMPTS ? 'FAILED' : 'PENDING';
        const retryAt = new Date(Date.now() + next.attempts * 5 * 60 * 1000);
        await prisma.$executeRaw`
            UPDATE "message_outbox" SET "status" = ${status}, "sendAfter" = ${retryAt},
                "lastError" = ${result.error || result.message || 'send failed'}
            WHERE "id" = ${next.id}`;
    }
}

let running = false;

/** Call once the socket is open. Safe to call again after a reconnect. */
export function startOutboxDispatcher(send: Send, isReady: () => boolean): void {
    if (running || !whatsappOwner) return;
    running = true;
    const tick = async () => {
        try {
            if (isReady()) await sendNext(send);
        } catch (error: any) {
            logger.warn('[Outbox] dispatch failed', { error: error?.message });
        }
        setTimeout(tick, 8000 + Math.random() * 12000).unref();
    };
    void tick();
}
