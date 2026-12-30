import { Request, Response } from 'express';
import { AuthRequest } from '../middleware/permissions.middleware';
import prisma from '../config/database';
import { PRODUCT_BRAND_EMAIL, PRODUCT_DISPLAY_NAME } from '../config/productIdentity';
import { ApiError } from '../utils/error.util';
import { generateAdmissionNumber, getCurrentSequenceValue, resetSequence, getNextAdmissionNumberPreview } from '../services/admissionNumber.service';
import { provisionNewSchool } from '../services/school-provisioning.service';
import { deleteSchoolSafely } from '../services/school-deletion.service';
import { clearSchoolCache } from '../middleware/schoolContext.middleware';
import { applyModulePackageToSchool, normalizePackageId } from '../services/moduleCatalog.service';
import { buildInstalledAppName } from '../utils/pwa.util';
import { resolveCurrentSchool } from '../services/school-resolver.service';
import { invalidateAuthLookupCache } from '../services/auth-cache.service';
import { DEPLOYMENT_DOMAIN, normalizeSchoolCode, isReservedSubdomain } from '../config/schoolDomains';

import logger from '../utils/logger';
const VALID_INSTITUTION_TYPES = new Set(['PRIMARY_CBC', 'SECONDARY', 'TERTIARY']);
const validInstitutionTypeOrThrow = (raw: string) => {
  const normalized = String(raw || '').toUpperCase();
  if (!VALID_INSTITUTION_TYPES.has(normalized)) {
    throw new ApiError(400, 'Invalid institutionType. Use PRIMARY_CBC, SECONDARY, or TERTIARY.');
  }
  return normalized as 'PRIMARY_CBC' | 'SECONDARY' | 'TERTIARY';
};

// TRENDSCORE_EREPORT_ENGINE_CHECKLIST.md — Phase 7 (School-Level Engine Selection)
const VALID_REPORT_ENGINES = new Set(['LEGACY', 'NEW']);

// resolveCurrentSchool() now comes from school-resolver.service.ts (shared
// with reportEngine.service.ts and school-provisioning.service.ts) instead
// of a copy defined here — see that file's header comment for why the three
// copies existing independently was a real, if latent, bug.

const isDataUri = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith('data:');

const getConfiguredSchoolCode = (): string | null => {
  const code = normalizeSchoolCode(process.env.SCHOOL_CODE);
  return code && !isReservedSubdomain(code) ? code : null;
};

const getSchoolCodeFromHostname = (hostname: string): string | null => {
  const host = String(hostname || '').trim().toLowerCase().replace(/:\\d+$/, '');
  const suffix = `.${DEPLOYMENT_DOMAIN}`;
  if (!host.endsWith(suffix)) return null;
  const code = normalizeSchoolCode(host.slice(0, -suffix.length));
  return code && !isReservedSubdomain(code) ? code : null;
};

const resolveBrandingAssetUrl = (assetType: 'logo' | 'favicon' | 'stamp' | 'pwa-logo', value: string | null | undefined, updatedAt?: Date) => {
  if (!value) return value;
  if (!isDataUri(value)) return value;
  const version = updatedAt ? updatedAt.getTime() : Date.now();
  return `/api/schools/public/assets/${assetType}?v=${version}`;
};

const optimizeSchoolPayload = <T extends { logoUrl?: string | null; faviconUrl?: string | null; pwaLogoUrl?: string | null; stampUrl?: string | null; updatedAt?: Date }>(school: T) => ({
  ...school,
  logoUrl: resolveBrandingAssetUrl('logo', school.logoUrl, school.updatedAt),
  faviconUrl: resolveBrandingAssetUrl('favicon', school.faviconUrl, school.updatedAt),
  pwaLogoUrl: resolveBrandingAssetUrl('pwa-logo', school.pwaLogoUrl, school.updatedAt),
  stampUrl: resolveBrandingAssetUrl('stamp', school.stampUrl, school.updatedAt),
});

const decodeDataUri = (value: string): { mimeType: string; buffer: Buffer } | null => {
  const match = value.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  const [, mimeType, base64Payload] = match;
  try {
    return { mimeType, buffer: Buffer.from(base64Payload, 'base64') };
  } catch {
    return null;
  }
};

const normalizeSchoolUpdatePayload = (raw: Record<string, any> = {}) => {
  const data = { ...raw };

  if (Object.prototype.hasOwnProperty.call(data, 'name')) {
    const name = typeof data.name === 'string' ? data.name.trim() : '';
    if (name) {
      data.name = name;
    } else {
      delete data.name;
    }
  }

  // Registration fee: the label is free text, the amount is money. Keep both
  // normalised here so the settings UI can send a blank label and a string
  // amount without Prisma rejecting the write.
  if (Object.prototype.hasOwnProperty.call(data, 'registrationFeeAmount')) {
    const amount = Number(data.registrationFeeAmount);
    data.registrationFeeAmount = Number.isFinite(amount) ? Math.max(0, Math.round(amount * 100) / 100) : 0;
  }
  if (Object.prototype.hasOwnProperty.call(data, 'registrationFeeLabel')) {
    const label = String(data.registrationFeeLabel || '').trim();
    data.registrationFeeLabel = label || 'Registration Fee';
  }

  return data;
};
// ============================================
// SCHOOL MANAGEMENT ENDPOINTS (Single-Tenant)
// ============================================

export const getPublicBranding = async (req: Request, res: Response) => {
  try {
    const school = await prisma.school.findFirst({
      where: { archived: false },
      orderBy: [{ active: 'desc' }, { updatedAt: 'desc' }, { createdAt: 'desc' }],
      select: {
        id: true,
        name: true,
        logoUrl: true,
        faviconUrl: true,
        pwaLogoUrl: true,
        brandColor: true,
        primaryColor: true,
        secondaryColor: true,
        accentColor1: true,
        accentColor2: true,
        welcomeTitle: true,
        welcomeMessage: true,
        onboardingTitle: true,
        onboardingMessage: true,
        phone: true,
        email: true,
        motto: true,
        address: true,
        vision: true,
        mission: true,
        latitude: true,
        longitude: true,
        stampUrl: true,
        updatedAt: true,
      },
    });

    // Return defaults when no school record exists yet (single-tenant, not yet provisioned)
    const branding = school ? {
      ...optimizeSchoolPayload(school),
      schoolName: school.name,
    } : {
      id: null,
      name: PRODUCT_DISPLAY_NAME,
      schoolName: '',
      logoUrl: '/branding/logo.png',
      faviconUrl: '/branding/favicon.png',
      pwaLogoUrl: '/logo512.png',
      brandColor: '#030b82',
      primaryColor: '#030b82',
      secondaryColor: '#0D9488',
      accentColor1: '#3b82f6',
      accentColor2: '#e11d48',
      welcomeTitle: 'Welcome back!',
      welcomeMessage: 'Sign in to access your dashboard.',
      onboardingTitle: 'Join Our Community',
      onboardingMessage: 'Create an account to start managing your school today.',
      motto: 'School Management System',
      address: 'Nairobi, Kenya',
      phone: '+254700000000',
      email: PRODUCT_BRAND_EMAIL,
      vision: 'To be a leading center of excellence in education.',
      mission: 'To provide quality education through modern technology.',
      latitude: -1.2921,
      longitude: 36.8219,
      stampUrl: '/branding/stamp.svg'
    };

    res.status(200).json({ success: true, data: branding });
  } catch (error) {
    logger.error('Error fetching public branding:', error);
    throw error;
  }
};

export const getSchool = async (req: AuthRequest, res: Response) => {
  const school = await resolveCurrentSchool();
  if (!school) throw new ApiError(404, 'School not found');
  const configuredCode = getConfiguredSchoolCode();
  const sharedSchoolCode = school.schoolCode || configuredCode || getSchoolCodeFromHostname(req.hostname);
  if (!school.schoolCode && sharedSchoolCode) {
    // Safe one-time backfill: only populate a blank code; never replace one
    // already associated with the school's app connections. A conflict must
    // not prevent school settings from being read; the hostname-derived code
    // is still returned to this tenant's portal.
    try {
      await prisma.school.updateMany({
        where: { id: school.id, schoolCode: null },
        data: { schoolCode: sharedSchoolCode },
      });
    } catch (error) {
      logger.warn({ err: error, schoolId: school.id }, '[SchoolSettings] Could not persist shared school code');
    }
  }
  res.status(200).json({
    success: true,
    data: optimizeSchoolPayload({ ...school, schoolCode: sharedSchoolCode }),
  });
};

export const getPublicBrandingAsset = async (req: Request, res: Response) => {
  const school = await prisma.school.findFirst({
    where: { archived: false },
    orderBy: [{ active: 'desc' }, { updatedAt: 'desc' }, { createdAt: 'desc' }],
    select: { logoUrl: true, faviconUrl: true, pwaLogoUrl: true, stampUrl: true }
  });

  const assetType = String(req.params.assetType || '').toLowerCase();
  const fallbackMap: Record<string, string> = {
    logo: '/branding/logo.png',
    favicon: '/branding/favicon.png',
    'pwa-logo': '/logo512.png',
    stamp: '/branding/stamp.svg'
  };

  const fieldMap: Record<string, 'logoUrl' | 'faviconUrl' | 'pwaLogoUrl' | 'stampUrl'> = {
    logo: 'logoUrl',
    favicon: 'faviconUrl',
    'pwa-logo': 'pwaLogoUrl',
    stamp: 'stampUrl'
  };

  const field = fieldMap[assetType];
  if (!field) throw new ApiError(400, 'Invalid asset type');

  const value = school?.[field] || fallbackMap[assetType];
  if (!value) throw new ApiError(404, 'Asset not found');

  if (!isDataUri(value)) {
    return res.redirect(302, value);
  }

  const decoded = decodeDataUri(value);
  if (!decoded) throw new ApiError(400, 'Invalid embedded branding asset');

  res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
  res.type(decoded.mimeType).status(200).send(decoded.buffer);
};

export const updateSchool = async (req: AuthRequest, res: Response) => {
  const school = await resolveCurrentSchool();
  const updatePayload = normalizeSchoolUpdatePayload(req.body);
  const configuredCode = getConfiguredSchoolCode();

  // TRENDSCORE_EREPORT_ENGINE_CHECKLIST.md — Phase 7 (School-Level Engine Selection)
  // Validate reportEngine/reportTemplateId the same way institutionType is
  // validated above — this is still the existing pass-through PUT /schools
  // endpoint (ER-009), just with these two fields no longer accepted blind.
  if (Object.prototype.hasOwnProperty.call(updatePayload, 'reportEngine')) {
    const normalizedEngine = String(updatePayload.reportEngine || '').toUpperCase();
    if (!VALID_REPORT_ENGINES.has(normalizedEngine)) {
      throw new ApiError(400, 'Invalid reportEngine. Use LEGACY or NEW.');
    }
    updatePayload.reportEngine = normalizedEngine;
  }

  if (Object.prototype.hasOwnProperty.call(updatePayload, 'reportTemplateId') && updatePayload.reportTemplateId) {
    const template = await prisma.template.findUnique({
      where: { id: updatePayload.reportTemplateId },
      select: { id: true },
    });
    if (!template) {
      throw new ApiError(400, 'Unknown reportTemplateId — select a template from the report template catalogue.');
    }
  }

  if (!school) {
    // If no school exists, create it (handles first-time setup/branding)
    const created = await prisma.school.create({
      data: {
        ...updatePayload,
        ...(configuredCode ? { schoolCode: configuredCode } : {}),
        name: updatePayload.name || PRODUCT_DISPLAY_NAME, // Ensure a name exists
        motto: updatePayload.motto || 'School Management System',
        logoUrl: updatePayload.logoUrl || '/branding/logo.png',
        faviconUrl: updatePayload.faviconUrl || '/branding/favicon.png',
        pwaLogoUrl: updatePayload.pwaLogoUrl || '/logo512.png',
        stampUrl: updatePayload.stampUrl || '/branding/stamp.svg',
      },
    });
    await applyModulePackageToSchool(created.id, normalizePackageId(updatePayload.packageId || 'starter'), undefined, req.user?.userId);
    return res.status(201).json({ success: true, message: 'School settings initialized', data: created });
  }

  // TRENDSCORE_EREPORT_ENGINE_CHECKLIST.md — Phase 7, §2.5 (Audit trail for
  // engine/template changes). Diffed against the pre-update row so the trail
  // only ever records a *change*, never a no-op resave of the same value —
  // same philosophy as AppAuditLog only recording actual activation flips.
  const reportEngineChanged =
    Object.prototype.hasOwnProperty.call(updatePayload, 'reportEngine') &&
    updatePayload.reportEngine !== school.reportEngine;
  const reportTemplateChanged =
    Object.prototype.hasOwnProperty.call(updatePayload, 'reportTemplateId') &&
    (updatePayload.reportTemplateId || null) !== (school.reportTemplateId || null);

  const updated = await prisma.school.update({
    where: { id: school.id },
    data: updatePayload,
  });
  clearSchoolCache();

  if ((reportEngineChanged || reportTemplateChanged) && req.user?.userId) {
    const auditEntries: Array<{ action: 'ENGINE_SWITCHED_TO_NEW' | 'ENGINE_ROLLED_BACK_TO_LEGACY' | 'TEMPLATE_CHANGED'; fromValue: string | null; toValue: string | null }> = [];

    if (reportEngineChanged) {
      auditEntries.push({
        action: updatePayload.reportEngine === 'NEW' ? 'ENGINE_SWITCHED_TO_NEW' : 'ENGINE_ROLLED_BACK_TO_LEGACY',
        fromValue: school.reportEngine,
        toValue: updatePayload.reportEngine,
      });
    }
    if (reportTemplateChanged) {
      auditEntries.push({
        action: 'TEMPLATE_CHANGED',
        fromValue: school.reportTemplateId || null,
        toValue: updatePayload.reportTemplateId || null,
      });
    }

    // Best-effort: a failed audit write must never block the settings save
    // that already succeeded above (the school row is already updated).
    try {
      await Promise.all(
        auditEntries.map((entry) =>
          prisma.reportEngineAuditLog.create({
            data: {
              schoolId: school.id,
              action: entry.action as any,
              fromValue: entry.fromValue,
              toValue: entry.toValue,
              performedBy: req.user!.userId,
              roleAtTime: req.user!.role,
              ipAddress: req.ip || null,
              userAgent: req.headers['user-agent'] || null,
            },
          })
        )
      );
    } catch (auditError) {
      logger.error('Failed to write ReportEngineAuditLog:', auditError);
    }
  }

  res.status(200).json({ success: true, message: 'School updated', data: updated });
};

export const getPublicManifest = async (_req: Request, res: Response) => {
  const school = await prisma.school.findFirst({
    where: { archived: false },
    orderBy: [{ active: 'desc' }, { updatedAt: 'desc' }, { createdAt: 'desc' }],
    select: {
      name: true,
      primaryColor: true,
      brandColor: true,
      faviconUrl: true,
      pwaLogoUrl: true,
      updatedAt: true,
    },
  });

  // Before the linked favicon flow was introduced, schools were seeded with
  // the product's static /logo512.png. Treat that value as legacy fallback so
  // a customised favicon also becomes the installed app icon. A genuinely
  // custom pwaLogoUrl remains respected.
  const hasCustomPwaIcon = Boolean(school?.pwaLogoUrl && school.pwaLogoUrl !== '/logo512.png');
  const pwaAssetType = hasCustomPwaIcon ? 'pwa-logo' : 'favicon';
  const pwaSource = hasCustomPwaIcon
    ? school?.pwaLogoUrl
    : (school?.faviconUrl || '/branding/favicon.png');
  const pwaIcon = resolveBrandingAssetUrl(pwaAssetType, pwaSource, school?.updatedAt) || '/logo512.png';
  const themeColor = school?.primaryColor || school?.brandColor || '#520050';
  const appName = buildInstalledAppName(school?.name);

  res.setHeader('Content-Type', 'application/manifest+json');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.status(200).json({
    short_name: appName,
    name: appName,
    description: 'Complete CBC School Management & Grading System for Kenyan schools',
    id: '/',
    scope: '/',
    start_url: '/',
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui', 'browser'],
    orientation: 'portrait',
    theme_color: themeColor,
    background_color: '#ffffff',
    categories: ['education', 'productivity'],
    shortcuts: [
      { name: 'Take Attendance', short_name: 'Attendance', description: 'Open daily attendance', url: '/app?shortcut=attendance' },
      { name: 'Open Fees', short_name: 'Fees', description: 'Open fee collection and balances', url: '/app?shortcut=fees' },
      { name: 'Open Messages', short_name: 'Messages', description: 'Read school messages', url: '/app?shortcut=messages' },
      { name: 'Open Learners', short_name: 'Learners', description: 'Open learner records', url: '/app?shortcut=learners' },
    ],
    screenshots: [
      { src: '/screenshots/dashboard-wide.png', sizes: '1600x900', type: 'image/png', form_factor: 'wide', label: 'Secure school portal sign-in' },
      { src: '/screenshots/dashboard-mobile.png', sizes: '720x1280', type: 'image/png', form_factor: 'narrow', label: 'Secure school portal on mobile' },
    ],
    icons: [
      // Small favicons — always served from static files (fast, no DB dependency)
      { src: '/favicon-16x16.png', sizes: '16x16',  type: 'image/png' },
      { src: '/favicon-32x32.png', sizes: '32x32',  type: 'image/png' },
      { src: '/favicon-48x48.png', sizes: '48x48',  type: 'image/png' },
      // Mid-size brand icons from static assets
      { src: pwaIcon, sizes: '44x44', type: 'image/png', purpose: 'any' },
      { src: pwaIcon, sizes: '71x71', type: 'image/png', purpose: 'any' },
      { src: pwaIcon, sizes: '150x150', type: 'image/png', purpose: 'any' },
      // Use the school-linked icon for installable sizes. Keeping one source
      // avoids Chrome/Android selecting a static product icon over the school
      // favicon. The white-card generator leaves safe space for maskable use.
      { src: pwaIcon, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: pwaIcon, sizes: '310x310', type: 'image/png', purpose: 'any' },
      { src: pwaIcon, sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
    ],
  });
};

export const configureInstitutionTypeLock = async (req: AuthRequest, res: Response) => {
  const requestedType = validInstitutionTypeOrThrow(req.body?.institutionType);

  let school = await resolveCurrentSchool();
  if (!school) {
    school = await prisma.school.create({
      data: {
        name: PRODUCT_DISPLAY_NAME,
        institutionType: requestedType as any,
        institutionTypeLocked: true,
      },
    });
  } else {
    if (school.institutionTypeLocked && school.institutionType !== requestedType) {
      throw new ApiError(409, `Institution type is already locked to ${school.institutionType}`);
    }

    school = await prisma.school.update({
      where: { id: school.id },
      data: {
        institutionType: requestedType as any,
        institutionTypeLocked: true,
      },
    });
    clearSchoolCache();
  }

  res.status(school ? 200 : 201).json({
    success: true,
    message: 'Institution type configured and locked',
    data: school,
  });
};

export const getInstitutionSetupProgress = async (req: AuthRequest, res: Response) => {
  const institutionType = validInstitutionTypeOrThrow(req.params?.institutionType);

  // Fresh PRIMARY_CBC and SECONDARY databases may predate the tertiary schema.
  // Do not query those optional tables unless the requested setup flow is tertiary.
  const tertiaryCounts = institutionType === 'TERTIARY'
    ? Promise.all([
      prisma.tertiaryDepartment.count(),
      prisma.tertiaryProgram.count(),
      prisma.tertiaryUnit.count(),
    ])
    : Promise.resolve([0, 0, 0] as const);

  const [
    school,
    activeTermCount,
    feeStructureCount,
    usersCount,
    streamCount,
    classCount,
    learningAreaCount,
    gradingRangeCount,
    [departmentCount, programCount, unitCount],
  ] = await Promise.all([
    prisma.school.findFirst({
      where: { archived: false },
      orderBy: [{ active: 'desc' }, { updatedAt: 'desc' }, { createdAt: 'desc' }],
      select: { name: true, motto: true, phone: true, email: true, address: true, logoUrl: true }
    }),
    prisma.termConfig.count({ where: { isActive: true } }),
    prisma.feeStructure.count({ where: { archived: false } as any }),
    prisma.user.count({ where: { role: { not: 'SUPER_ADMIN' }, archived: false } as any }),
    prisma.stream.count({ where: { archived: false } }),
    prisma.class.count({ where: { archived: false, institutionType: institutionType as any } }),
    prisma.learningArea.count({ where: { institutionType: institutionType as any } }),
    prisma.gradingRange.count({ where: { archived: false } as any }),
    tertiaryCounts,
  ]);

  const commonItems = [
    {
      key: 'school_profile',
      label: 'School profile configured',
      current: school?.name ? 1 : 0,
      target: 1,
      note: 'School name is required.'
    },
    {
      key: 'active_term',
      label: 'Active term configured',
      current: activeTermCount,
      target: 1,
      note: 'At least one active academic term.'
    },
    {
      key: 'fee_structure',
      label: 'Fee structure available',
      current: feeStructureCount,
      target: 1,
      note: 'At least one fee structure is recommended before admissions.'
    },
    {
      key: 'users',
      label: 'Operational users added',
      current: usersCount,
      target: 1,
      note: 'At least one non-super-admin user.'
    },
  ];

  const institutionItems = institutionType === 'TERTIARY'
    ? [
      { key: 'departments', label: 'Departments configured', current: departmentCount, target: 1, note: 'Add at least one department.' },
      { key: 'programs', label: 'Programs configured', current: programCount, target: 1, note: 'Add at least one program.' },
      { key: 'units', label: 'Units configured', current: unitCount, target: 1, note: 'Add at least one unit.' },
    ]
    : [
      { key: 'streams', label: 'Streams configured', current: streamCount, target: 1, note: 'Add at least one stream.' },
      { key: 'classes', label: 'Classes configured', current: classCount, target: 1, note: 'Add at least one class.' },
      { key: 'learning_areas', label: 'Learning areas configured', current: learningAreaCount, target: 1, note: 'Add at least one learning area.' },
      { key: 'grading', label: 'Grading ranges configured', current: gradingRangeCount, target: 1, note: 'Add at least one grading range.' },
    ];

  const items = [...commonItems, ...institutionItems].map(item => ({
    ...item,
    completed: item.current >= item.target
  }));

  const completedItems = items.filter(i => i.completed).length;
  const totalItems = items.length;
  const percent = Math.round((completedItems / totalItems) * 100);

  res.json({
    success: true,
    data: {
      institutionType,
      summary: {
        completed: completedItems,
        total: totalItems,
        percent,
      },
      items,
      nextSteps: items.filter(i => !i.completed).map(i => i.label),
    }
  });
};

export const resetWholeInstitution = async (req: AuthRequest, res: Response) => {
  const { confirmToken } = req.body || {};
  if (confirmToken !== 'RESET_WHOLE_INSTITUTION') {
    throw new ApiError(400, 'Invalid confirmation token for institution reset');
  }

  const school = await prisma.school.findFirst({
    where: { archived: false },
    orderBy: [{ active: 'desc' }, { updatedAt: 'desc' }, { createdAt: 'desc' }],
    select: { id: true, name: true }
  });
  if (!school) throw new ApiError(404, 'School not found');

  const superAdmins = await prisma.user.findMany({
    where: { role: 'SUPER_ADMIN' },
    select: { id: true }
  });
  if (superAdmins.length === 0) {
    throw new ApiError(400, 'At least one SUPER_ADMIN is required before reset');
  }

  const keepTables = new Set(['_prisma_migrations', 'users', 'schools', 'apps']);
  const superAdminIds = superAdmins.map(u => u.id);

  await prisma.$transaction(async (tx) => {
    // Truncate all business/operational tables first while preserving core bootstrap tables.
    // This avoids FK RESTRICT failures (e.g. attendances.markedBy -> users.id).
    const tables = await tx.$queryRaw<Array<{ table_name: string }>>`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    `;

    const toTruncate = tables
      .map(t => t.table_name)
      .filter(tableName => !keepTables.has(tableName));

    if (toTruncate.length > 0) {
      const quoted = toTruncate.map(tableName => `"${tableName}"`).join(', ');
      await tx.$executeRawUnsafe(`TRUNCATE TABLE ${quoted} RESTART IDENTITY CASCADE`);
    }

    // Remove all non-super-admin accounts after dependent tables are cleared.
    await tx.user.deleteMany({
      where: { id: { notIn: superAdminIds } }
    });

    // Keep super-admins usable immediately after reset.
    await tx.user.updateMany({
      where: { id: { in: superAdminIds } },
      data: { status: 'ACTIVE', authVersion: { increment: 1 }, loginAttempts: 0, lockedUntil: null }
    });

    // Return school context to fresh-setup mode so super-admin can choose institution type again.
    await tx.school.update({
      where: { id: school.id },
      data: {
        active: true,
        status: 'ACTIVE',
        institutionType: 'PRIMARY_CBC' as any,
        institutionTypeLocked: false
      }
    });
  });
  await invalidateAuthLookupCache();

  res.json({
    success: true,
    message: 'Institution reset complete. Super admin retained. Please log in again to configure institution type.',
    data: {
      schoolId: school.id,
      schoolName: school.name,
      preservedSuperAdmins: superAdminIds.length
    }
  });
};

export const createSchoolWithProvisioning = async (req: AuthRequest, res: Response) => {
  const existing = await resolveCurrentSchool();
  if (existing) throw new ApiError(400, 'School already provisioned');

  const result = await provisionNewSchool(req.body);
  res.status(201).json({ success: true, message: 'Provisioned', data: result });
};

export const deleteSchool = async (req: AuthRequest, res: Response) => {
  const school = await resolveCurrentSchool();
  if (!school) throw new ApiError(404, 'School not found');

  const result = await deleteSchoolSafely(school.id, {
    hardDelete: req.query.permanent === 'true',
    deletedBy: req.user!.userId,
    reason: req.body.reason || 'Requested through API',
  });
  res.json({ success: true, data: result, message: 'School deletion processed' });
};

export const deactivateSchool = async (req: AuthRequest, res: Response) => {
  const school = await resolveCurrentSchool();
  if (!school) throw new ApiError(404, 'School not found');

  const updated = await prisma.school.update({
    where: { id: school.id },
    data: { active: false, status: 'DEACTIVATED' },
  });
  clearSchoolCache();
  res.json({ success: true, message: 'School deactivated', data: updated });
};

// ============================================
// ADMISSION SEQUENCE (Simplified)
// ============================================

export const getAdmissionSequence = async (req: AuthRequest, res: Response) => {
  const year = parseInt(req.params.academicYear);
  const value = await getCurrentSequenceValue(year);
  res.json({ success: true, data: { academicYear: year, currentValue: value || 0 } });
};

export const getAdmissionNumberPreview = async (req: AuthRequest, res: Response) => {
  const year = parseInt(req.params.academicYear);
  const preview = await getNextAdmissionNumberPreview('ADM', year);
  res.json({ success: true, data: { preview } });
};

export const resetAdmissionSequence = async (req: AuthRequest, res: Response) => {
  const year = parseInt(req.body.academicYear);
  await resetSequence(year, 0);
  res.json({ success: true, message: 'Sequence reset' });
};
