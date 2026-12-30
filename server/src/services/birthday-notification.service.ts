/**
 * Daily birthday notices.
 *
 * Bell and push for everyone concerned. WhatsApp only when
 * BIRTHDAY_WHATSAPP=true. Safe to run twice: each greeting has a dedupe key.
 */
import prisma from '../config/database';
import logger from '../utils/logger';
import { NotificationService, NotificationType } from './notification.service';
import { enqueueWhatsApp } from './message-outbox.service';

type Person = { id: string; firstName: string; lastName: string; parentId?: string | null; studentUserId?: string | null; phone?: string | null };

const today = () => {
    const d = new Date(Date.now() + 3 * 60 * 60 * 1000); // East Africa Time
    const iso = d.toISOString().slice(0, 10);
    const days = [iso.slice(5)];
    const leap = new Date(Date.UTC(d.getUTCFullYear(), 1, 29)).getUTCMonth() === 1;
    if (!leap && days[0] === '02-28') days.push('02-29');
    return { iso, days };
};

/** True only the first time a key is used. */
async function claim(key: string): Promise<boolean> {
    const rows = await prisma.$executeRaw`
        INSERT INTO "message_outbox" ("id", "channel", "recipient", "body", "status", "dedupeKey")
        VALUES (${key}, 'GUARD', '-', '-', 'SENT_GUARD', ${key}) ON CONFLICT DO NOTHING`;
    return rows > 0;
}

async function greet(userId: string | null | undefined, title: string, message: string) {
    if (!userId) return;
    await NotificationService.createNotification({ userId, title, message, type: NotificationType.INFO, metadata: { module: 'BIRTHDAYS' } });
}

export async function runBirthdayNotifications(): Promise<void> {
    const { iso, days } = today();
    const school = await prisma.school.findFirst({ where: { archived: false, active: true }, select: { name: true } });
    const from = school?.name || 'your school';
    const names: string[] = [];

    // to_jsonb(...) returns NULL, not an error, if a table has no dateOfBirth column.
    const load = async (label: string, query: () => Promise<Person[]>) => {
        try {
            return await query();
        } catch (error: any) {
            logger.warn(`[Birthdays] could not read ${label}`, { error: error?.message });
            return [];
        }
    };
    const learners = await load('learners', () => prisma.$queryRaw<Person[]>`
        SELECT l."id", l."firstName", l."lastName", l."parentId", l."studentUserId" FROM "learners" l
        WHERE l."archived" = false AND l."status"::text = 'ACTIVE'
          AND substr(to_jsonb(l)->>'dateOfBirth', 6, 5) = ANY(${days})`);
    const users = await load('users', () => prisma.$queryRaw<Person[]>`
        SELECT u."id", u."firstName", u."lastName", u."phone" FROM "users" u
        WHERE u."archived" = false AND u."status"::text = 'ACTIVE' AND u."role"::text NOT IN ('PARENT', 'STUDENT')
          AND substr(to_jsonb(u)->>'dateOfBirth', 6, 5) = ANY(${days})`);

    const whatsapp = process.env.BIRTHDAY_WHATSAPP === 'true';

    for (const person of [...learners, ...users]) {
        const key = `birthday:${person.id}:${iso}`;
        if (!(await claim(key))) continue;
        const isLearner = 'parentId' in person;
        names.push(`${person.firstName} ${person.lastName}${isLearner ? '' : ' (staff)'}`);
        const wish = `Happy birthday, ${person.firstName}! Best wishes from ${from}.`;
        if (isLearner) {
            await greet(person.studentUserId, 'Happy birthday!', wish);
            await greet(person.parentId, `${person.firstName}'s birthday`, `${from} wishes ${person.firstName} a happy birthday.`);
        } else {
            await greet(person.id, 'Happy birthday!', wish);
        }
        if (!whatsapp) continue;
        const phone = isLearner
            ? (person.parentId ? (await prisma.user.findUnique({ where: { id: person.parentId }, select: { phone: true } }))?.phone : null)
            : person.phone;
        if (phone) await enqueueWhatsApp(phone, wish, `${key}:wa`);
    }

    if (names.length) {
        const leaders = await prisma.user.findMany({
            where: { status: 'ACTIVE', archived: false, role: { in: ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'] as any } },
            select: { id: true },
        });
        const list = names.slice(0, 15).join(', ') + (names.length > 15 ? ` and ${names.length - 15} more` : '');
        for (const leader of leaders) await greet(leader.id, "Today's birthdays", list);
    }
    logger.info(`[Birthdays] ${names.length} birthday(s) processed`);
}
