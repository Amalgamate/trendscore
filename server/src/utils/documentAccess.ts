/**
 * Who may see and publish documents.
 *
 * - Leadership sees everything and can publish to shared categories.
 * - Other staff see staff notices, circulars and their own files.
 * - Parents and students see circulars and their own files.
 * "Own" means uploadedById is the user: leadership can file a document for a
 * person by uploading with that person's userId.
 */
import { getCanonicalRoles, hasAnyRole } from './roleNormalizer';

type User = { userId?: string; role?: unknown; roles?: unknown[] } | undefined;

const EVERYONE = ['circular', 'circulars'];
const STAFF = [...EVERYONE, 'staff-notice'];

export const isLeadership = (user: User) => hasAnyRole(user, ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER']);

const isStaff = (user: User) => getCanonicalRoles(user).some((role) => !['PARENT', 'STUDENT'].includes(role));

/** Prisma filter limiting documents to what this user may see. */
export const visibleDocuments = (user: User) => {
    if (isLeadership(user)) return {};
    return {
        OR: [
            { category: { in: isStaff(user) ? STAFF : EVERYONE } },
            // Never match "no owner" if the user id is somehow missing.
            { uploadedById: user?.userId || '__none__' },
        ],
    };
};

/** Owner and category actually stored for an upload, whatever the client sends. */
export const uploadTarget = (user: User, category: unknown, requestedOwner: unknown) => {
    const clean = String(category || 'general').toLowerCase().replace(/[^a-z0-9_-]/g, '-');
    const lead = isLeadership(user);
    return {
        category: !lead && STAFF.includes(clean) ? 'general' : clean,
        ownerId: (lead && typeof requestedOwner === 'string' && requestedOwner) || (user?.userId as string),
    };
};
