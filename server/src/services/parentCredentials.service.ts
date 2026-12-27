import bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import prisma from '../config/database';
import { redisCacheService } from './redis-cache.service';
import { SmsService } from './sms.service';
import { whatsappService } from './whatsapp.service';
import { NotificationService, NotificationType } from './notification.service';
import { PRODUCT_APP_URL, PRODUCT_DISPLAY_NAME } from '../config/productIdentity';

export interface CredentialChannels {
  inApp?: boolean;
  whatsapp?: boolean;
  sms?: boolean;
}

export interface BulkParentCredentialsOptions {
  parentIds?: string[];
  onlyNeverLoggedIn?: boolean;
  channels?: CredentialChannels;
}

export interface BulkParentCredentialsResult {
  totalMatched: number;
  sent: number;
  inAppSent: number;
  whatsappSent: number;
  smsSent: number;
  skippedAlreadySignedIn: number;
  skippedNoPhone: number;
  failed: number;
  failures: Array<{ userId: string; name: string; reason: string }>;
}

/**
 * Generates a fresh 24h temporary password for a user, saves it with
 * INITIAL_SETUP_REQUIRED, and dispatches login details via In-App Notification,
 * WhatsApp, and SMS.
 */
export async function dispatchCredentialsToUser(
  targetUser: {
    id: string;
    role: string;
    firstName: string | null;
    lastName: string | null;
    phone: string | null;
    email: string | null;
    username: string | null;
    parentCode: string | null;
  },
  context: {
    schoolName: string;
    frontendUrl: string;
    channels?: CredentialChannels;
    invalidateCache?: boolean;
  }
) {
  const channels = {
    inApp: context.channels?.inApp ?? true,
    whatsapp: context.channels?.whatsapp ?? true,
    sms: context.channels?.sms ?? true,
  };

  const tempPassword = randomBytes(9).toString('base64url');
  const hashedPassword = await bcrypt.hash(tempPassword, 12);
  const expiry = new Date(Date.now() + 24 * 60 * 60 * 1000);

  await prisma.user.update({
    where: { id: targetUser.id },
    data: {
      password: hashedPassword,
      passwordResetToken: 'INITIAL_SETUP_REQUIRED',
      passwordResetExpiry: expiry,
      loginAttempts: 0,
      lockedUntil: null,
      authVersion: { increment: 1 },
    },
  });

  if (context.invalidateCache !== false) {
    await redisCacheService.deleteByPrefix('auth:v2:user:');
  }

  const loginId =
    targetUser.role === 'PARENT'
      ? targetUser.parentCode || targetUser.username || targetUser.email || targetUser.phone
      : targetUser.username || targetUser.email;

  const message =
    `Welcome to ${context.schoolName}! Your account is ready.\n\n` +
    `Login URL: ${context.frontendUrl}\n` +
    `Username: ${loginId}\n` +
    `Temp Password: ${tempPassword}\n\n` +
    `Please change your password immediately after logging in.`;

  const results: { inApp: boolean; sms: any; whatsapp: any } = {
    inApp: false,
    sms: null,
    whatsapp: null,
  };

  if (channels.inApp) {
    try {
      await NotificationService.createNotification({
        userId: targetUser.id,
        title: `${context.schoolName} Portal Login Details`,
        message,
        type: NotificationType.INFO,
        link: targetUser.role === 'PARENT' ? '/app/parent-portal' : '/app/dashboard',
        showAsPopup: true,
      });
      results.inApp = true;
    } catch {
      results.inApp = false;
    }
  }

  if (targetUser.phone) {
    if (channels.sms) {
      results.sms = await SmsService.sendSms(targetUser.phone, message).catch((err: any) => ({
        success: false,
        error: err?.message || 'SMS failed',
      }));
    }
    if (channels.whatsapp) {
      results.whatsapp = await whatsappService
        .sendMessage({ to: targetUser.phone, message })
        .catch((err: any) => ({
          success: false,
          error: err?.message || 'WhatsApp failed',
        }));
    }
  }

  return results;
}

/**
 * Sends login details to all (or selected) active registered parents at once
 * via In-App Notification, WhatsApp, and SMS.
 */
export async function sendBulkParentCredentials(
  options: BulkParentCredentialsOptions = {}
): Promise<BulkParentCredentialsResult> {
  const {
    parentIds,
    onlyNeverLoggedIn = true,
    channels = { inApp: true, whatsapp: true, sms: true },
  } = options;

  const whereClause: any = {
    role: 'PARENT',
    archived: false,
    status: 'ACTIVE',
  };
  if (Array.isArray(parentIds) && parentIds.length > 0) {
    whereClause.id = { in: parentIds.map(String) };
  }

  const parents = await prisma.user.findMany({
    where: whereClause,
    select: {
      id: true,
      role: true,
      firstName: true,
      lastName: true,
      phone: true,
      email: true,
      username: true,
      parentCode: true,
      lastLogin: true,
    },
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
  });

  const school = await prisma.school.findFirst({ select: { name: true } });
  const schoolName = school?.name || PRODUCT_DISPLAY_NAME;
  const frontendUrl = process.env.FRONTEND_URL || PRODUCT_APP_URL;

  const summary: BulkParentCredentialsResult = {
    totalMatched: parents.length,
    sent: 0,
    inAppSent: 0,
    whatsappSent: 0,
    smsSent: 0,
    skippedAlreadySignedIn: 0,
    skippedNoPhone: 0,
    failed: 0,
    failures: [],
  };

  for (const parent of parents) {
    if (onlyNeverLoggedIn && parent.lastLogin) {
      summary.skippedAlreadySignedIn += 1;
      continue;
    }

    if (!parent.phone && !channels.inApp) {
      summary.skippedNoPhone += 1;
      continue;
    }

    try {
      const res = await dispatchCredentialsToUser(parent, {
        schoolName,
        frontendUrl,
        channels,
        invalidateCache: false,
      });

      const anyDelivered = Boolean(res.inApp || res.whatsapp?.success || res.sms?.success);
      if (res.inApp) summary.inAppSent += 1;
      if (res.whatsapp?.success) summary.whatsappSent += 1;
      if (res.sms?.success) summary.smsSent += 1;

      if (anyDelivered) {
        summary.sent += 1;
      } else {
        summary.failed += 1;
        summary.failures.push({
          userId: parent.id,
          name: `${parent.firstName || ''} ${parent.lastName || ''}`.trim() || parent.id,
          reason: parent.phone
            ? 'In-app, WhatsApp, and SMS delivery all failed'
            : 'No phone number on record',
        });
      }
    } catch (err: any) {
      summary.failed += 1;
      summary.failures.push({
        userId: parent.id,
        name: `${parent.firstName || ''} ${parent.lastName || ''}`.trim() || parent.id,
        reason: err?.message || 'Unexpected error',
      });
    }
  }

  if (summary.sent > 0) {
    await redisCacheService.deleteByPrefix('auth:v2:user:');
  }

  return summary;
}
