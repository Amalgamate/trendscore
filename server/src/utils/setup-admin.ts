import bcrypt from 'bcrypt';
import prisma from '../config/database';
import { invalidateAuthLookupCache } from '../services/auth-cache.service';
import {
    applyModulePackageToSchool,
    enableOptionalSchoolModules,
    initializeUnassignedSchoolModules,
} from '../services/moduleCatalog.service';

/**
 * Ensures initial users exist in the database for testing and administration.
 */
export async function ensureSuperAdmin() {
    const superAdminEmail = process.env.SUPER_ADMIN_EMAIL || 'admin@trendscore.app';
    const superAdminPassword = process.env.SUPER_ADMIN_PASSWORD || 'Admin@123!';
    const superAdminFirstName = process.env.SUPER_ADMIN_FIRST_NAME || 'System';
    const superAdminLastName = process.env.SUPER_ADMIN_LAST_NAME || 'Administrator';
    const superAdminPhone = process.env.SUPER_ADMIN_PHONE || '0713612141';
    const activationToken = process.env.SUPER_ADMIN_ACTIVATION_TOKEN || '';
    const applicationId = process.env.APPLICATION_ID?.trim() || '';
    const institutionType = process.env.SCHOOL_INSTITUTION_TYPE === 'SECONDARY' ? 'SECONDARY' : 'PRIMARY_CBC';
    const demoUserPassword = process.env.DEMO_USER_PASSWORD || 'Demo@123!';
    const createExtraDemoUsers = (process.env.CREATE_EXTRA_DEMO_USERS || 'false').toLowerCase() === 'true';

    const usersToCreate: Array<{
        email: string;
        password: string;
        firstName: string;
        lastName: string;
        role: 'SUPER_ADMIN' | 'TEACHER' | 'ACCOUNTANT' | 'PARENT';
        phone: string;
    }> = [
        {
            email: superAdminEmail,
            password: superAdminPassword,
            firstName: superAdminFirstName,
            lastName: superAdminLastName,
            role: 'SUPER_ADMIN' as const,
            phone: superAdminPhone
        }
    ];

    if (createExtraDemoUsers) {
        usersToCreate.push(
            {
                email: 'teacher@demo.com',
                password: demoUserPassword,
                firstName: 'Demo',
                lastName: 'Teacher',
                role: 'TEACHER',
                phone: '0700000001'
            },
            {
                email: 'accountant@demo.com',
                password: demoUserPassword,
                firstName: 'Demo',
                lastName: 'Accountant',
                role: 'ACCOUNTANT',
                phone: '0700000002'
            },
            {
                email: 'parent@demo.com',
                password: demoUserPassword,
                firstName: 'Demo',
                lastName: 'Parent',
                role: 'PARENT',
                phone: '0700000003'
            }
        );
    }

    try {
        console.log('[SETUP] Checking/Creating initial users...');

        const existingActiveSchool = await prisma.school.findFirst({
            where: {
                active: true,
                archived: false,
            },
            orderBy: [
                { updatedAt: 'desc' },
                { createdAt: 'desc' },
            ],
        });
        // A tenant is a whole database, so it only ever gets ONE school row.
        // Never derive "no school yet" from existingActiveSchool alone: a tenant
        // whose real row is inactive or archived would then have a second, empty
        // school created beside it on every boot. Two active rows make the
        // driver-app code resolver ambiguous (it requires exactly one) and split
        // the admin's "current school" from the row the data actually uses.
        const existingSchool = existingActiveSchool ?? await prisma.school.findFirst({
            where: { archived: false },
            orderBy: [
                { updatedAt: 'desc' },
                { createdAt: 'desc' },
            ],
        }) ?? await prisma.school.findFirst({
            orderBy: [
                { updatedAt: 'desc' },
                { createdAt: 'desc' },
            ],
        });
        if (applicationId && existingSchool?.provisioningApplicationId
            && existingSchool.provisioningApplicationId !== applicationId) {
            throw new Error('This tenant is already linked to a different application');
        }
        const issueApplicationActivation = Boolean(
            applicationId && activationToken
            && existingSchool?.provisioningApplicationId !== applicationId,
        );

        const hashRounds = process.env.NODE_ENV === 'production' ? 12 : 10;

        for (const userData of usersToCreate) {
            const existing = await prisma.user.findUnique({
                where: { email: userData.email },
                select: { id: true, role: true, status: true }
            });

            if (existing) {
                await prisma.user.update({
                    where: { id: existing.id },
                    data: {
                        status: 'ACTIVE',
                        role: userData.role,
                        ...((existing.role !== userData.role || existing.status !== 'ACTIVE' || issueApplicationActivation)
                            ? { authVersion: { increment: 1 } }
                            : {}),
                        firstName: userData.firstName,
                        lastName: userData.lastName,
                        phone: userData.phone,
                        ...(applicationId ? { institutionType } : {}),
                        ...(issueApplicationActivation ? {
                            emailVerified: false,
                            passwordResetToken: activationToken,
                            passwordResetExpiry: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
                        } : {}),
                    }
                });
                if (existing.role !== userData.role || existing.status !== 'ACTIVE' || issueApplicationActivation) {
                    await invalidateAuthLookupCache();
                }
            } else {
                const finalHashedPassword = await bcrypt.hash(userData.password, hashRounds);
                await prisma.user.create({
                    data: {
                        email: userData.email,
                        password: finalHashedPassword,
                        firstName: userData.firstName,
                        lastName: userData.lastName,
                        role: userData.role,
                        status: 'ACTIVE',
                        phone: userData.phone,
                        institutionType,
                        emailVerified: !activationToken,
                        ...(activationToken ? {
                            passwordResetToken: activationToken,
                            passwordResetExpiry: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
                        } : {}),
                    }
                });
            }
            console.log(`✅ User ready: ${userData.email} (${userData.role})`);
        }

        if (!createExtraDemoUsers) {
            console.log('ℹ️ Extra demo users are disabled (CREATE_EXTRA_DEMO_USERS=false).');
        }

        // Ensure every fresh tenant DB has a resolvable active school context
        // without overwriting an already-provisioned school.
        const configuredSchoolCode = (process.env.SCHOOL_CODE || '').trim().toLowerCase();
        const schoolCode = configuredSchoolCode || 'school';
        const validSchoolCode = Boolean(configuredSchoolCode)
            && /^[a-z0-9]([a-z0-9-]{1,30}[a-z0-9])$/.test(schoolCode)
            && !['www', 'api', 'mail', 'admin', 'support', 'blog', 'contact', 'help', 'docs', 'status'].includes(schoolCode);
        const schoolNameRaw = (process.env.SCHOOL_NAME || '').trim();
        const schoolName = schoolNameRaw || schoolCode
            .split(/[-_]+/)
            .filter(Boolean)
            .map(part => part.charAt(0).toUpperCase() + part.slice(1))
            .join(' ') || 'School';

        let activeSchool = existingActiveSchool;
        if (activeSchool) {
            // SCHOOL_CODE is the tenant subdomain and the one shared app code.
            // Fill only an empty value: never overwrite an assigned school code.
            if (validSchoolCode && !activeSchool.schoolCode) {
                await prisma.school.update({
                    where: { id: activeSchool.id },
                    data: { schoolCode },
                });
                console.log(`✅ Shared school code configured: ${schoolCode}`);
            }
            console.log(`✅ School context ready: ${activeSchool.id} (${activeSchool.name})`);
        } else if (existingSchool) {
            // This tenant already has a school row — it is just not active or is
            // archived. Revive THAT row rather than inserting a second one, and
            // never rename it: the row already carries the real school's identity
            // and every child table points at its id.
            await prisma.school.update({
                where: { id: existingSchool.id },
                data: {
                    active: true,
                    status: 'ACTIVE',
                    archived: false,
                    archivedAt: null,
                    archivedBy: null,
                    ...(validSchoolCode && !existingSchool.schoolCode ? { schoolCode } : {}),
                },
            });
            activeSchool = { ...existingSchool, active: true, status: 'ACTIVE', archived: false };
            console.log(`✅ School context revived: ${existingSchool.id} (${existingSchool.name})`);
        } else {
            // Truly empty tenant — every lookup above returned nothing. Create the
            // single row this database will ever have. Deliberately not an upsert
            // on id: the old one keyed on id === schoolCode and would insert a
            // second active row beside a school whose id happened to differ.
            activeSchool = await prisma.school.create({
                data: {
                    id: schoolCode,
                    name: schoolName,
                    ...(validSchoolCode ? { schoolCode } : {}),
                    active: true,
                    status: 'ACTIVE',
                    archived: false,
                },
            });
            console.log(`✅ School context created: ${schoolCode} (${schoolName})`);
        }

        if (applicationId) {
            const schoolType = process.env.SCHOOL_TYPE || '';
            const accommodationType = process.env.SCHOOL_ACCOMMODATION_TYPE || '';
            const packageId = process.env.APPLICATION_PACKAGE_ID || '';
            let optionalModuleSlugs: string[] = [];
            try {
                const parsed = JSON.parse(process.env.APPLICATION_MODULE_SLUGS || '[]');
                if (!Array.isArray(parsed) || parsed.some(slug => typeof slug !== 'string')) {
                    throw new Error('Invalid approved module list');
                }
                optionalModuleSlugs = parsed;
            } catch (error) {
                throw new Error(`Invalid application module configuration: ${error instanceof Error ? error.message : String(error)}`);
            }
            if (!['PUBLIC_PRIMARY', 'PRIVATE_PRIMARY', 'PUBLIC_SECONDARY', 'PRIVATE_SECONDARY'].includes(schoolType)) {
                throw new Error('Invalid school type in approved application');
            }
            if (!['DAY', 'BOARDING', 'DAY_AND_BOARDING'].includes(accommodationType)) {
                throw new Error('Invalid accommodation type in approved application');
            }
            if ((institutionType === 'PRIMARY_CBC' && !['starter', 'standard', 'professional'].includes(packageId))
                || (institutionType === 'SECONDARY' && packageId)) {
                throw new Error('Invalid package selection in approved application');
            }
            if (optionalModuleSlugs.some(slug => slug !== 'transport')
                || (optionalModuleSlugs.length && process.env.SCHOOL_TRANSPORT_NEEDED !== 'true')) {
                throw new Error('Invalid optional modules in approved application');
            }
            if (activeSchool.provisioningApplicationId !== applicationId) {
                await prisma.$transaction(async tx => {
                    await tx.school.update({
                        where: { id: activeSchool.id },
                        data: {
                            schoolType,
                            accommodationType,
                            institutionType,
                            institutionTypeLocked: true,
                            provisioningApplicationId: applicationId,
                            ...(process.env.SCHOOL_ADDRESS ? { address: process.env.SCHOOL_ADDRESS } : {}),
                            ...(process.env.SCHOOL_COUNTY ? { county: process.env.SCHOOL_COUNTY } : {}),
                            ...(process.env.SCHOOL_SUB_COUNTY ? { subCounty: process.env.SCHOOL_SUB_COUNTY } : {}),
                            ...(process.env.SCHOOL_WARD ? { ward: process.env.SCHOOL_WARD } : {}),
                            ...(process.env.SCHOOL_PHONE ? { phone: process.env.SCHOOL_PHONE } : {}),
                            ...(process.env.SCHOOL_EMAIL ? { email: process.env.SCHOOL_EMAIL } : {}),
                        },
                    });
                    if (institutionType === 'SECONDARY') {
                        await initializeUnassignedSchoolModules(activeSchool.id, tx);
                    } else {
                        await applyModulePackageToSchool(activeSchool.id, packageId as 'starter' | 'standard' | 'professional', tx);
                    }
                    await enableOptionalSchoolModules(activeSchool.id, optionalModuleSlugs, tx);
                });
            }
        }
    } catch (error: any) {
        console.error('❌ Error during user setup:', error.message);
        throw error;
    }
}
