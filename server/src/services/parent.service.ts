import prisma from '../config/database';
import bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { SmsService } from './sms.service';
import { EmailService } from './email.service';
import { UserStatus } from '@prisma/client';
import { PRODUCT_EMAIL_DOMAIN, PRODUCT_PARENT_PORTAL_URL } from '../config/productIdentity';
import { invalidateAuthLookupCache } from './auth-cache.service';
import type { PasswordDeliveryResult } from './studentPasswordIssuance.service';

export const normalizeParentPhoneForLogin = (phone?: string | null): string | null => {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits || null;
};

export const normalizeParentPhoneForFamily = (phone?: string | null): string | null => {
  const digits = normalizeParentPhoneForLogin(phone);
  if (!digits) return null;

  if (digits.length === 10 && digits.startsWith('0')) {
    return `254${digits.slice(1)}`;
  }

  if (digits.length === 9 && /^[17]/.test(digits)) {
    return `254${digits}`;
  }

  return digits;
};

export const getParentPhoneLookupCandidates = (phone?: string | null): string[] => {
  const rawDigits = normalizeParentPhoneForLogin(phone);
  const canonical = normalizeParentPhoneForFamily(phone);
  const candidates = new Set<string>();

  if (rawDigits) candidates.add(rawDigits);
  if (canonical) {
    candidates.add(canonical);
    if (canonical.startsWith('254') && canonical.length === 12) {
      candidates.add(`0${canonical.slice(3)}`);
    }
  }

  const raw = String(phone || '').trim();
  if (raw) candidates.add(raw);

  return Array.from(candidates).filter(Boolean);
};

export const buildParentLoginEmail = (phone?: string | null): string | null => {
  const normalizedPhone = normalizeParentPhoneForLogin(phone);
  return normalizedPhone ? `${normalizedPhone}@${PRODUCT_EMAIL_DOMAIN}` : null;
};

/**
 * Mask a phone/email for display so the registrar can confirm *where* the
 * credentials were sent without echoing the full contact detail back.
 *   `0712345678` → `071•••678`   ·   `brian@x.com` → `b•••@x.com`
 */
export const maskDeliveryDestination = (value?: string | null): string | null => {
  const raw = String(value || '').trim();
  if (!raw) return null;
  if (raw.includes('@')) {
    const [local, domain] = raw.split('@');
    return `${local.slice(0, 1) || ''}•••@${domain}`;
  }
  if (raw.length <= 4) return raw;
  return `${raw.slice(0, 3)}•••${raw.slice(-3)}`;
};

const buildParentCodeEmail = (parentCode: string): string =>
  `${parentCode.toLowerCase()}@${PRODUCT_EMAIL_DOMAIN}`;

export const getParentLoginEmailCandidates = (phone?: string | null): string[] => {
  return getParentPhoneLookupCandidates(phone)
    .map((candidate) => buildParentLoginEmail(candidate))
    .filter((email): email is string => Boolean(email));
};

const isMissingFamilyTableError = (error: unknown): boolean => {
  const maybeError = error as { code?: string; meta?: { table?: string } };
  return maybeError?.code === 'P2021' &&
    typeof maybeError.meta?.table === 'string' &&
    maybeError.meta.table.includes('family_');
};

export interface CreateOrGetParentArgs {
  phone?: string;
  name?: string;
  email?: string;
  status?: UserStatus;
  skipNotifications?: boolean;
}

/**
 * Credential metadata for a parent account, produced only when this call
 * actually created the account. Callers surface this to the registrar so a
 * failed SMS doesn't silently lock a parent out of a portal that exists.
 */
export interface ParentAccountCredentials {
  loginId: string;
  tempPassword: string;
  delivery: PasswordDeliveryResult;
}

/** Symbol-keyed so it never leaks into a JSON response by accident. */
export const PARENT_CREDENTIALS = Symbol('parentCredentials');

export type ParentWithCredentials = {
  id: string;
  [PARENT_CREDENTIALS]?: ParentAccountCredentials | null;
} & Record<string, any>;

export interface SyncPrimaryParentArgs {
  learnerId: string;
  admissionNumber: string;
  phone: string;
  name: string;
  email?: string | null;
  relationship?: string | null;
}

export class ParentService {
  /** Create an immutable, non-guessable parent login ID. */
  private async generateParentCode(): Promise<string> {
    for (;;) {
      const candidate = `PAR-${randomBytes(4).toString('hex').toUpperCase()}`;
      const existing = await prisma.user.findUnique({ where: { parentCode: candidate }, select: { id: true } });
      if (!existing) return candidate;
    }
  }
  /**
   * Generates a secure random 8-character password.
   * Format: 3 uppercase + 3 digits + 2 lowercase.
   */
  public generateTemporaryPassword(): string {
    const upper  = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const digits = '23456789';
    const lower  = 'abcdefghjkmnpqrstuvwxyz';
    const rand   = (charset: string) => charset[randomBytes(1)[0] % charset.length];
    return [rand(upper), rand(upper), rand(upper), rand(digits), rand(digits), rand(digits), rand(lower), rand(lower)].join('');
  }

  /**
   * Safe helper to find an existing parent by phone, or completely onboard
   * a brand new parent securely with generated passwords and credentials.
   */
  public async getOrCreateParent(args: CreateOrGetParentArgs) {
    const normalizedPhone = normalizeParentPhoneForFamily(args.phone);
    const legacyPhoneEmail = buildParentLoginEmail(normalizedPhone || args.phone);
    if (!args.phone || !legacyPhoneEmail) return null;
    const phoneCandidates = getParentPhoneLookupCandidates(args.phone);
    const emailCandidates = Array.from(new Set([legacyPhoneEmail, ...getParentLoginEmailCandidates(args.phone)]));

    const existingParent = await prisma.user.findFirst({
      where: {
        role: 'PARENT',
        OR: [
          { phone: { in: phoneCandidates } },
          { email: { in: emailCandidates } },
          { username: { in: emailCandidates } }
        ]
      }
    });
    if (existingParent) {
      await this.ensureFamilyMembership(existingParent, {
        name: args.name,
        phone: args.phone,
        normalizedPhone
      });
      return existingParent;
    }

    const existingParentByLogin = await prisma.user.findUnique({
      where: { email: legacyPhoneEmail }
    });
    if (existingParentByLogin) {
      if (existingParentByLogin.role === 'PARENT') return existingParentByLogin;
      throw new Error(`Login email ${legacyPhoneEmail} is already assigned to a non-parent user`);
    }

    // Prepare default values
    const phone = args.phone || null;
    const pName = args.name || 'Parent';
    const nameParts = pName.split(' ');
    const firstName = nameParts[0] || 'Parent';
    const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : 'Guardian';

    // Force secure temporary credentials
    const parentPassword = this.generateTemporaryPassword();
    const parentCode = await this.generateParentCode();
    const finalEmail = buildParentCodeEmail(parentCode);
    const forceResetToken = randomBytes(32).toString('hex');
    const forceResetExpiry = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000); // 90 days

    const parent = await prisma.user.create({
      data: {
        username: parentCode,
        parentCode,
        email: finalEmail,
        firstName,
        lastName,
        phone: normalizedPhone || phone,
        password: await bcrypt.hash(parentPassword, 11),
        role: 'PARENT',
        status: args.status || 'ACTIVE',
        passwordResetToken: forceResetToken,
        passwordResetExpiry: forceResetExpiry,
      }
    });

    await this.ensureFamilyMembership(parent, {
      name: pName,
      phone: normalizedPhone || phone,
      normalizedPhone
    });

    const skipNotifications = args.skipNotifications || process.env.SKIP_PARENT_PORTAL_NOTIFICATIONS === 'true' || process.env.NODE_ENV === 'test';

    // Track where the credentials actually landed. Both channels are attempted
    // independently here (unlike the student flow, which stops at the first
    // success) so a parent can receive the SMS *and* the email copy.
    const delivery: PasswordDeliveryResult = {
      delivered: false,
      channel: null,
      destination: null,
    };

    // Ship welcome notifications
    if (!skipNotifications) {
      const portalUrl = PRODUCT_PARENT_PORTAL_URL;
      const credentialsMessage = `Hello ${firstName}, your Parent Portal account is ready. Login at ${portalUrl} with Parent ID: ${parentCode} and temporary password: ${parentPassword}. You will be prompted to set a new password on first login.`;

      if (phone) {
        try {
          const smsResult = await SmsService.sendSms(phone, credentialsMessage);
          if (smsResult?.success !== false) {
            delivery.delivered = true;
            delivery.channel = 'SMS';
            delivery.destination = maskDeliveryDestination(phone);
          } else {
            console.warn('[ParentService] Parent portal SMS not delivered:', smsResult?.error);
          }
        } catch (smsError: any) {
          console.warn('[ParentService] Parent portal SMS setup failed:', smsError?.message || smsError);
        }
      }

      if (finalEmail.includes('@') && !finalEmail.endsWith(`@${PRODUCT_EMAIL_DOMAIN}`)) {
        try {
          await EmailService.sendNotificationEmail({
            to: finalEmail,
            subject: 'Your Parent Portal Login Credentials',
            text: credentialsMessage,
            html: `<p>${credentialsMessage}</p>`
          });
          if (!delivery.delivered) {
            delivery.delivered = true;
            delivery.channel = 'EMAIL';
            delivery.destination = maskDeliveryDestination(finalEmail);
          }
        } catch (emailError: any) {
          console.warn('[ParentService] Parent portal email setup failed:', emailError?.message || emailError);
        }
      }
    }

    // Attach the one-time credentials under a Symbol so they cannot be
    // serialised into a response by accident. Only explicit readers
    // (createLearner) pick them up.
    (parent as ParentWithCredentials)[PARENT_CREDENTIALS] = {
      loginId: parentCode,
      tempPassword: parentPassword,
      delivery,
    };

    return parent;
  }

  /**
   * Makes the learner's selected primary contact the authoritative parent.
   * The parent owns the shared login phone; the student account is identified
   * by admission number and must not retain the same phone.
   */
  public async syncPrimaryParentForLearner(args: SyncPrimaryParentArgs) {
    const normalizedPhone = normalizeParentPhoneForFamily(args.phone);
    if (!normalizedPhone) throw new Error('Primary parent phone is required');

    const phoneCandidates = getParentPhoneLookupCandidates(args.phone);
    const admissionLogin = String(args.admissionNumber).trim().toLowerCase();
    const studentLoginEmail = `${admissionLogin}@${PRODUCT_EMAIL_DOMAIN}`;

    // Release the shared parent phone only from this learner's student login.
    await prisma.user.updateMany({
      where: {
        role: 'STUDENT',
        OR: [
          { email: { equals: studentLoginEmail, mode: 'insensitive' } },
          { username: { equals: studentLoginEmail, mode: 'insensitive' } },
          { email: { startsWith: `${admissionLogin}@`, mode: 'insensitive' } },
          { username: { startsWith: `${admissionLogin}@`, mode: 'insensitive' } },
          { username: { equals: admissionLogin, mode: 'insensitive' } },
        ],
        phone: { in: phoneCandidates },
      },
      data: { phone: null },
    });

    const parent = await this.getOrCreateParent({
      phone: normalizedPhone,
      name: args.name,
      email: args.email || undefined,
    });
    if (!parent) throw new Error('Could not create or resolve the primary parent account');

    const nameParts = String(args.name || 'Parent').trim().split(/\s+/).filter(Boolean);
    const firstName = nameParts[0] || 'Parent';
    const lastName = nameParts.slice(1).join(' ') || 'Guardian';
    const member = await prisma.familyMember.findUnique({
      where: { userId: parent.id },
      select: { id: true, familyAccountId: true },
    });
    const authStateChanged = parent.role !== 'PARENT' ||
      parent.roles.some(role => role !== 'PARENT') || parent.status !== 'ACTIVE' || parent.archived;

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: parent.id },
        data: {
          firstName,
          lastName,
          phone: normalizedPhone,
          role: 'PARENT',
          roles: ['PARENT'],
          status: 'ACTIVE',
          archived: false,
          ...((parent.role !== 'PARENT' || parent.roles.some(role => role !== 'PARENT') || parent.status !== 'ACTIVE' || parent.archived)
            ? { authVersion: { increment: 1 } }
            : {}),
        },
      });

      await tx.learner.update({
        where: { id: args.learnerId },
        data: { parentId: parent.id },
      });

      if (member) {
        // A learner has one authoritative primary family. Replacing the
        // primary contact removes stale family access from the old parent.
        await tx.learnerFamilyLink.deleteMany({
          where: {
            learnerId: args.learnerId,
            familyAccountId: { not: member.familyAccountId },
          },
        });
        await tx.learnerFamilyLink.upsert({
          where: {
            familyAccountId_learnerId: {
              familyAccountId: member.familyAccountId,
              learnerId: args.learnerId,
            },
          },
          update: {
            relationship: args.relationship || 'Parent',
            isPrimary: true,
          },
          create: {
            familyAccountId: member.familyAccountId,
            learnerId: args.learnerId,
            relationship: args.relationship || 'Parent',
            isPrimary: true,
          },
        });
        await tx.familyMember.update({
          where: { id: member.id },
          data: {
            name: args.name,
            phone: normalizedPhone,
            normalizedPhone,
            relationship: args.relationship || 'Parent',
            role: 'PRIMARY_GUARDIAN',
            status: 'ACTIVE',
            isPrimary: true,
            canLogin: true,
          },
        });
        await tx.familyAccount.update({
          where: { id: member.familyAccountId },
          data: {
            displayName: `${args.name} Family`,
            primaryPhone: normalizedPhone,
            status: 'ACTIVE',
            archived: false,
          },
        });
      }
    });

    if (authStateChanged) await invalidateAuthLookupCache();

    return parent;
  }

  public async linkLearnerToParentFamily(args: {
    parentId: string;
    learnerId: string;
    relationship?: string | null;
    isPrimary?: boolean;
  }): Promise<void> {
    let member: { familyAccountId: string } | null = null;
    try {
      member = await prisma.familyMember.findUnique({
        where: { userId: args.parentId },
        select: { familyAccountId: true }
      });
    } catch (error) {
      if (isMissingFamilyTableError(error)) return;
      throw error;
    }

    if (!member?.familyAccountId) return;

    try {
      await prisma.learnerFamilyLink.upsert({
        where: {
          familyAccountId_learnerId: {
            familyAccountId: member.familyAccountId,
            learnerId: args.learnerId
          }
        },
        update: {
          relationship: args.relationship || undefined,
          isPrimary: args.isPrimary ?? true
        },
        create: {
          familyAccountId: member.familyAccountId,
          learnerId: args.learnerId,
          relationship: args.relationship || undefined,
          isPrimary: args.isPrimary ?? true
        }
      });
    } catch (error) {
      if (isMissingFamilyTableError(error)) return;
      throw error;
    }
  }

  private async ensureFamilyMembership(parent: any, args: {
    name?: string | null;
    phone?: string | null;
    normalizedPhone?: string | null;
  }): Promise<void> {
    try {
      const normalizedPhone = args.normalizedPhone || normalizeParentPhoneForFamily(args.phone || parent.phone);
      if (!normalizedPhone) return;

      const existingByUser = await prisma.familyMember.findUnique({
        where: { userId: parent.id }
      });
      if (existingByUser) return;

      const existingByPhone = await prisma.familyMember.findFirst({
        where: { normalizedPhone },
        include: { familyAccount: true }
      });

      if (existingByPhone) {
        if (!existingByPhone.userId) {
          await prisma.familyMember.update({
            where: { id: existingByPhone.id },
            data: {
              userId: parent.id,
              name: args.name || `${parent.firstName} ${parent.lastName}`.trim() || existingByPhone.name,
              phone: args.phone || parent.phone || existingByPhone.phone,
              status: 'ACTIVE',
              verifiedAt: parent.emailVerified ? new Date() : existingByPhone.verifiedAt
            }
          });
        }
        return;
      }

      const familyAccount = await prisma.familyAccount.create({
        data: {
          displayName: `${args.name || `${parent.firstName} ${parent.lastName}` || 'Family'} Family`,
          primaryPhone: normalizedPhone
        }
      });

      await prisma.familyMember.create({
        data: {
          familyAccountId: familyAccount.id,
          userId: parent.id,
          name: args.name || `${parent.firstName} ${parent.lastName}`.trim() || 'Parent',
          phone: args.phone || parent.phone || normalizedPhone,
          normalizedPhone,
          relationship: 'Guardian',
          role: 'PRIMARY_GUARDIAN',
          status: 'ACTIVE',
          isPrimary: true,
          verifiedAt: parent.emailVerified ? new Date() : null
        }
      });
    } catch (error) {
      if (isMissingFamilyTableError(error)) {
        return;
      }
      throw error;
    }
  }
}

export const parentService = new ParentService();
