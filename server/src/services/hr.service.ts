import prisma from '../config/database';
import { Prisma } from '@prisma/client';
import { accountingService } from './accounting.service';
import { TaxCalculator } from '../utils/tax.calculator';
import { SmsService } from './sms.service';
import { whatsappService } from './whatsapp.service';
import { ApiError } from '../utils/error.util';
import logger from '../utils/logger';
import { presenceService } from '../domains/presence/presence.service';
import { getIO } from './socket.service';
import { NotificationService, NotificationType } from './notification.service';

type AttendanceLocationPayload = {
    latitude?: number;
    longitude?: number;
    accuracyMeters?: number;
    capturedAt?: string | Date;
    timestamp?: string | Date;
    source?: string;
    metadata?: Record<string, unknown> | null;
    /**
     * Why the staff member is clocking out. 'errand' keeps today's record open
     * for a later clock-in (e.g. an approved short trip); 'end_of_day' (the
     * default when omitted, matching prior behaviour) finalises the day.
     */
    reason?: 'errand' | 'end_of_day';
};

type AttendanceGeofenceMode = 'STRICT' | 'SOFT' | 'OFF';
type AttendanceGeofenceReasonCode =
    | 'NO_SCHOOL_PIN'
    | 'MISSING_LOCATION'
    | 'INVALID_LOCATION'
    | 'ACCURACY_TOO_LOW'
    | 'OUT_OF_RANGE'
    | 'GEOFENCE_DISABLED';

type AttendanceAction = 'clock-in' | 'clock-out';

type SchoolGeofenceContext = {
    id: string;
    latitude: number | null;
    longitude: number | null;
    geofenceRadiusMeters: number | null;
    geofenceEnforcementMode: AttendanceGeofenceMode | null;
    allowedClockInIps: string | null;
} | null;

type IpCheckResult = {
    allowed: boolean;
    message: string;
    reasonCode: 'IP_ALLOWED' | 'IP_DENIED' | 'IP_CHECK_DISABLED';
};

type AttendanceGeofenceDecision = {
    allowed: boolean;
    enforcementMode: AttendanceGeofenceMode;
    radiusMeters: number;
    distanceMeters: number | null;
    accuracyMeters: number | null;
    reasonCode: AttendanceGeofenceReasonCode | null;
    message: string;
    // Debug fields — always populated when a distance check is possible
    submittedLatitude: number | null;
    submittedLongitude: number | null;
    schoolLatitude: number | null;
    schoolLongitude: number | null;
};

type AttendanceRequestContext = {
    ipAddress?: string | null;
    userAgent?: string | null;
};

export class HRService {
    private readonly staffRoles = [
        'ADMIN', 'HEAD_TEACHER', 'HEAD_OF_CURRICULUM', 'TEACHER', 'ACCOUNTANT',
        'RECEPTIONIST', 'LIBRARIAN', 'NURSE', 'SECURITY', 'DRIVER', 'COOK',
        'CLEANER', 'GROUNDSKEEPER', 'IT_SUPPORT'
    ] as const;
    // 30m default: practical minimum for browser GPS (indoor accuracy is typically 5–50m).
    // Admin can tighten this per-school via geofenceRadiusMeters in school settings.
    private readonly defaultGeofenceRadiusMeters = 30;
    private readonly defaultGeofenceEnforcementMode: AttendanceGeofenceMode = 'OFF';
    private readonly strictAccuracyThresholdMeters = 30;

    private toDateOnly(dateValue: Date) {
        const date = new Date(dateValue);
        date.setHours(0, 0, 0, 0);
        return date;
    }

    private toCalendarDateKey(dateValue: Date) {
        const date = new Date(dateValue);
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    private toWorkedMinutes(clockInAt: Date, clockOutAt: Date) {
        const ms = new Date(clockOutAt).getTime() - new Date(clockInAt).getTime();
        return Math.max(0, Math.floor(ms / 60000));
    }

    /**
     * Sum worked minutes across all logged sessions for a day (multiple
     * clock-in/out cycles, e.g. an approved mid-day errand). Falls back to a
     * simple clockInAt→clockOutAt diff for legacy single-session rows that
     * have no `metadata.sessions` array, so existing records keep working.
     */
    private resolveWorkedMinutesForLog(log: { clockInAt: Date | null; clockOutAt: Date | null; metadata?: unknown }): number {
        const sessions = (log.metadata as any)?.sessions;
        if (Array.isArray(sessions) && sessions.length > 0) {
            return sessions.reduce((sum: number, session: any) => {
                if (!session?.clockInAt || !session?.clockOutAt) return sum;
                return sum + this.toWorkedMinutes(new Date(session.clockInAt), new Date(session.clockOutAt));
            }, 0);
        }
        if (log.clockInAt && log.clockOutAt) {
            return this.toWorkedMinutes(log.clockInAt, log.clockOutAt);
        }
        return 0;
    }

    private resolveAttendanceTimestamp(payload: AttendanceLocationPayload = {}) {
        const rawTimestamp = payload.timestamp || payload.capturedAt;
        return rawTimestamp ? new Date(rawTimestamp) : new Date();
    }

    private async resolveCurrentSchoolGeofenceContext(): Promise<SchoolGeofenceContext> {
        return prisma.school.findFirst({
            where: { archived: false },
            orderBy: [{ active: 'desc' }, { updatedAt: 'desc' }, { createdAt: 'desc' }],
            select: {
                id: true,
                latitude: true,
                longitude: true,
                geofenceRadiusMeters: true,
                geofenceEnforcementMode: true,
                allowedClockInIps: true
            }
        });
    }

    private normalizeGeofenceMode(mode?: AttendanceGeofenceMode | null): AttendanceGeofenceMode {
        return mode || this.defaultGeofenceEnforcementMode;
    }

    private isFiniteCoordinate(value: number | undefined | null, min: number, max: number) {
        return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
    }

    private toRadians(value: number) {
        return (value * Math.PI) / 180;
    }

    private haversineDistanceMeters(latitudeA: number, longitudeA: number, latitudeB: number, longitudeB: number) {
        const earthRadiusMeters = 6_371_000;
        const latitudeDelta = this.toRadians(latitudeB - latitudeA);
        const longitudeDelta = this.toRadians(longitudeB - longitudeA);
        const latitudeARadians = this.toRadians(latitudeA);
        const latitudeBRadians = this.toRadians(latitudeB);

        const haversine =
            Math.sin(latitudeDelta / 2) ** 2 +
            Math.cos(latitudeARadians) * Math.cos(latitudeBRadians) * Math.sin(longitudeDelta / 2) ** 2;

        return 2 * earthRadiusMeters * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
    }

    /**
     * Off-site presence monitoring only — deliberately independent of the
     * school's clock-in geofenceEnforcementMode (a school may leave clock-in
     * enforcement OFF/SOFT but still want to know when a clocked-in staff
     * member's phone reports outside the radius). Returns null distance/
     * `withinGeofence: true` when there's no school pin or no usable
     * coordinates — i.e. "can't tell, so don't alarm anyone".
     */
    private computePresenceDistance(
        school: SchoolGeofenceContext,
        payload: AttendanceLocationPayload = {}
    ): { distanceMeters: number | null; withinGeofence: boolean; reasonCode: AttendanceGeofenceReasonCode | null } {
        const hasSchoolPin = this.isFiniteCoordinate(school?.latitude, -90, 90) && this.isFiniteCoordinate(school?.longitude, -180, 180);
        if (!hasSchoolPin) {
            return { distanceMeters: null, withinGeofence: true, reasonCode: 'NO_SCHOOL_PIN' };
        }
        if (!this.isFiniteCoordinate(payload.latitude, -90, 90) || !this.isFiniteCoordinate(payload.longitude, -180, 180)) {
            return { distanceMeters: null, withinGeofence: true, reasonCode: 'MISSING_LOCATION' };
        }
        const radiusMeters = school?.geofenceRadiusMeters ?? this.defaultGeofenceRadiusMeters;
        const distanceMeters = this.haversineDistanceMeters(payload.latitude!, payload.longitude!, school!.latitude!, school!.longitude!);
        return { distanceMeters, withinGeofence: distanceMeters <= radiusMeters, reasonCode: null };
    }

    private buildGeofenceDecision(params: {
        allowed: boolean;
        enforcementMode: AttendanceGeofenceMode;
        radiusMeters: number;
        distanceMeters?: number | null;
        accuracyMeters?: number | null;
        reasonCode?: AttendanceGeofenceReasonCode | null;
        message: string;
        submittedLatitude?: number | null;
        submittedLongitude?: number | null;
        schoolLatitude?: number | null;
        schoolLongitude?: number | null;
    }): AttendanceGeofenceDecision {
        return {
            allowed: params.allowed,
            enforcementMode: params.enforcementMode,
            radiusMeters: params.radiusMeters,
            distanceMeters: params.distanceMeters == null ? null : Math.round(params.distanceMeters * 100) / 100,
            accuracyMeters: params.accuracyMeters == null ? null : params.accuracyMeters,
            reasonCode: params.reasonCode ?? null,
            message: params.message,
            submittedLatitude: params.submittedLatitude ?? null,
            submittedLongitude: params.submittedLongitude ?? null,
            schoolLatitude: params.schoolLatitude ?? null,
            schoolLongitude: params.schoolLongitude ?? null,
        };
    }

    // ─── IP-based clock-in enforcement ─────────────────────────────────────────

    /**
     * Parse the allowedClockInIps field from the school record.
     * Accepts a comma-separated list of IPv4/IPv6 addresses or CIDR ranges (basic string match).
     * Returns an empty array if none configured (IP check disabled).
     */
    private parseAllowedIps(raw: string | null | undefined): string[] {
        if (!raw || !raw.trim()) return [];
        // Split on both commas and newlines to support "one per line or comma-separated"
        return raw
            .split(/[,\n\r]+/)
            .map(ip => ip.trim())
            .filter(Boolean);
    }

    /**
     * Normalise a client IP — strip IPv6-mapped IPv4 prefix so that
     * "::ffff:192.168.1.5" matches the stored "192.168.1.5".
     */
    private normaliseIp(ip: string | null | undefined): string {
        if (!ip) return '';
        return ip.replace(/^::ffff:/, '');
    }

    /**
     * Check whether the request IP is in the school's allowed list.
     * If no IPs are configured, the check is disabled (all allowed).
     */
    private evaluateIpCheck(requestIp: string | null | undefined, school: SchoolGeofenceContext): IpCheckResult {
        const allowed = this.parseAllowedIps(school?.allowedClockInIps);
        if (allowed.length === 0) {
            return { allowed: true, message: 'IP check disabled — no allowed IPs configured.', reasonCode: 'IP_CHECK_DISABLED' };
        }
        const normalised = this.normaliseIp(requestIp);
        const isAllowed = allowed.some(entry => normalised === entry || normalised.startsWith(entry));
        if (isAllowed) {
            return { allowed: true, message: `IP ${normalised} is on the allowed list.`, reasonCode: 'IP_ALLOWED' };
        }
        return {
            allowed: false,
            message: `Clock-in blocked: your device's network (${normalised || 'unknown'}) is not on the approved list (${allowed.join(', ')}). Please connect to the school Wi-Fi network and try again.`,
            reasonCode: 'IP_DENIED'
        };
    }

    private buildIpDeniedError(ipResult: IpCheckResult) {
        const error = new ApiError(403, ipResult.message).withCode(ipResult.reasonCode) as ApiError & {
            reasonCode?: string;
            ipCheckResult?: IpCheckResult;
        };
        error.reasonCode = ipResult.reasonCode;
        error.ipCheckResult = ipResult;
        return error;
    }

    private buildGeofenceError(decision: AttendanceGeofenceDecision) {
        const error = new ApiError(403, decision.message).withCode(decision.reasonCode || 'GEOFENCE_DENIED') as ApiError & {
            reasonCode?: string;
            geofenceDecision?: AttendanceGeofenceDecision;
        };
        error.reasonCode = decision.reasonCode || undefined;
        error.geofenceDecision = decision;
        return error;
    }

    private enforceGeofenceDecision(decision: AttendanceGeofenceDecision) {
        if (!decision.allowed) {
            throw this.buildGeofenceError(decision);
        }
    }

    private evaluateAttendanceGeofence(
        action: AttendanceAction,
        school: SchoolGeofenceContext,
        payload: AttendanceLocationPayload = {}
    ): AttendanceGeofenceDecision {
        const enforcementMode = this.normalizeGeofenceMode(school?.geofenceEnforcementMode);
        const radiusMeters = school?.geofenceRadiusMeters ?? this.defaultGeofenceRadiusMeters;
        const accuracyMeters = typeof payload.accuracyMeters === 'number' && Number.isFinite(payload.accuracyMeters)
            ? payload.accuracyMeters
            : null;
        const actionLabel = action === 'clock-in' ? 'Clock-in' : 'Clock-out';

        // Debug coords — resolved once and threaded through all decision branches
        const submittedLatitude = typeof payload.latitude === 'number' && Number.isFinite(payload.latitude)
            ? payload.latitude
            : null;
        const submittedLongitude = typeof payload.longitude === 'number' && Number.isFinite(payload.longitude)
            ? payload.longitude
            : null;
        const schoolLatitude = school?.latitude ?? null;
        const schoolLongitude = school?.longitude ?? null;

        if (enforcementMode === 'OFF') {
            return this.buildGeofenceDecision({
                allowed: true,
                enforcementMode,
                radiusMeters,
                accuracyMeters,
                reasonCode: 'GEOFENCE_DISABLED',
                message: 'Geofence enforcement is disabled for this school.',
                submittedLatitude,
                submittedLongitude,
                schoolLatitude,
                schoolLongitude,
            });
        }

        const hasSchoolPin = this.isFiniteCoordinate(schoolLatitude, -90, 90) && this.isFiniteCoordinate(schoolLongitude, -180, 180);

        if (!hasSchoolPin) {
            const decision = this.buildGeofenceDecision({
                allowed: enforcementMode === 'SOFT',
                enforcementMode,
                radiusMeters,
                accuracyMeters,
                reasonCode: 'NO_SCHOOL_PIN',
                message: `${actionLabel} blocked because the school geofence pin is not configured. Ask an administrator to set the school GPS pin in School Settings.`,
                submittedLatitude,
                submittedLongitude,
                schoolLatitude,
                schoolLongitude,
            });
            return decision;
        }

        if (payload.latitude === undefined || payload.longitude === undefined) {
            return this.buildGeofenceDecision({
                allowed: enforcementMode === 'SOFT',
                enforcementMode,
                radiusMeters,
                accuracyMeters,
                reasonCode: 'MISSING_LOCATION',
                message: `${actionLabel} blocked: location is required for geofence verification. Enable location access and try again.`,
                submittedLatitude,
                submittedLongitude,
                schoolLatitude,
                schoolLongitude,
            });
        }

        if (
            !this.isFiniteCoordinate(payload.latitude, -90, 90) ||
            !this.isFiniteCoordinate(payload.longitude, -180, 180)
        ) {
            return this.buildGeofenceDecision({
                allowed: enforcementMode === 'SOFT',
                enforcementMode,
                radiusMeters,
                accuracyMeters,
                reasonCode: 'INVALID_LOCATION',
                message: `${actionLabel} blocked: the submitted location coordinates are invalid (lat=${payload.latitude}, lng=${payload.longitude}).`,
                submittedLatitude,
                submittedLongitude,
                schoolLatitude,
                schoolLongitude,
            });
        }

        if (accuracyMeters === null || accuracyMeters > this.strictAccuracyThresholdMeters) {
            const accuracyDetail = accuracyMeters === null
                ? 'accuracy not reported by device'
                : `reported accuracy: ${Math.round(accuracyMeters)}m, required: ≤${this.strictAccuracyThresholdMeters}m`;
            return this.buildGeofenceDecision({
                allowed: enforcementMode === 'SOFT',
                enforcementMode,
                radiusMeters,
                accuracyMeters,
                reasonCode: 'ACCURACY_TOO_LOW',
                message: `GPS accuracy is too low. Move outdoors and try again (${accuracyDetail}).`,
                submittedLatitude,
                submittedLongitude,
                schoolLatitude,
                schoolLongitude,
            });
        }

        const distanceMeters = this.haversineDistanceMeters(
            payload.latitude,
            payload.longitude,
            schoolLatitude!,
            schoolLongitude!
        );

        if (distanceMeters > radiusMeters) {
            return this.buildGeofenceDecision({
                allowed: enforcementMode === 'SOFT',
                enforcementMode,
                radiusMeters,
                distanceMeters,
                accuracyMeters,
                reasonCode: 'OUT_OF_RANGE',
                message: `${actionLabel} rejected: you are ${Math.round(distanceMeters)}m from the school (allowed radius: ${radiusMeters}m).`,
                submittedLatitude,
                submittedLongitude,
                schoolLatitude,
                schoolLongitude,
            });
        }

        return this.buildGeofenceDecision({
            allowed: true,
            enforcementMode,
            radiusMeters,
            distanceMeters,
            accuracyMeters,
            message: `${actionLabel} allowed within the school geofence (${Math.round(distanceMeters)}m from school, radius: ${radiusMeters}m).`,
            submittedLatitude,
            submittedLongitude,
            schoolLatitude,
            schoolLongitude,
        });
    }

    private buildAttendanceMetadata(
        payload: AttendanceLocationPayload = {},
        geofenceDecision?: AttendanceGeofenceDecision
    ) {
        const metadataObject = payload.metadata && typeof payload.metadata === 'object'
            ? payload.metadata
            : {};

        const metadata: Record<string, unknown> = { ...metadataObject };

        if (payload.latitude !== undefined && payload.longitude !== undefined) {
            metadata.location = {
                latitude: payload.latitude,
                longitude: payload.longitude,
                accuracyMeters: payload.accuracyMeters ?? null,
                capturedAt: payload.capturedAt || payload.timestamp || null
            };
        }

        if (geofenceDecision) {
            metadata.geofence = geofenceDecision;
        }

        if (!Object.keys(metadata).length) {
            return payload.metadata === null ? Prisma.DbNull : undefined;
        }

        return metadata as Prisma.InputJsonValue;
    }

    private async recordAttendanceAttempt(params: {
        userId: string;
        schoolId: string | null;
        action: 'CLOCK_IN' | 'CLOCK_OUT';
        payload: AttendanceLocationPayload;
        geofenceDecision: AttendanceGeofenceDecision;
        context?: AttendanceRequestContext;
    }) {
        const { userId, schoolId, action, payload, geofenceDecision, context } = params;
        const latitude = typeof payload.latitude === 'number' && Number.isFinite(payload.latitude) ? payload.latitude : undefined;
        const longitude = typeof payload.longitude === 'number' && Number.isFinite(payload.longitude) ? payload.longitude : undefined;
        const accuracyMeters = typeof payload.accuracyMeters === 'number' && Number.isFinite(payload.accuracyMeters) ? payload.accuracyMeters : undefined;
        try {
            await prisma.staffAttendanceAttemptLog.create({
                data: {
                    userId,
                    schoolId: schoolId || undefined,
                    action,
                    result: geofenceDecision.allowed ? 'ALLOWED' : 'DENIED',
                    reasonCode: geofenceDecision.reasonCode || undefined,
                    latitude,
                    longitude,
                    accuracyMeters,
                    distanceMeters: geofenceDecision.distanceMeters ?? undefined,
                    radiusMeters: geofenceDecision.radiusMeters,
                    enforcementMode: geofenceDecision.enforcementMode,
                    ipAddress: context?.ipAddress || undefined,
                    userAgent: context?.userAgent || undefined
                }
            });
        } catch {
            return;
        }
    }

    /**
     * Calculate the number of working days (Mon–Fri) between two dates, inclusive.
     */
    private calcBusinessDays(startDate: Date, endDate: Date): number {
        let count = 0;
        const cur = new Date(startDate);
        cur.setHours(0, 0, 0, 0);
        const end = new Date(endDate);
        end.setHours(0, 0, 0, 0);
        while (cur <= end) {
            const day = cur.getDay();
            if (day !== 0 && day !== 6) count++;
            cur.setDate(cur.getDate() + 1);
        }
        return count;
    }

    // ─── Staff Directory ──────────────────────────────────────────────────────

    async getStaffDirectory() {
        const selectFields = {
            id: true,
            firstName: true,
            middleName: true,
            lastName: true,
            email: true,
            phone: true,
            role: true,
            status: true,
            staffId: true,
            kraPin: true,
            nhifNumber: true,
            nssfNumber: true,
            bankName: true,
            bankAccountNumber: true,
            bankAccountName: true,
            basicSalary: true,
            employmentType: true,
            joinedAt: true,
            profilePicture: true,
            subject: true,
            gender: true,
            housingLevyExempt: true,
        };

        const whereClause = {
            role: { in: [...this.staffRoles] as any },
            archived: false
        };

        try {
            return await prisma.user.findMany({
                where: whereClause,
                select: {
                    ...selectFields,
                    staffAllowances: {
                        where: { isActive: true },
                        select: { id: true, type: true, label: true, amount: true }
                    },
                    staffDeductions: {
                        where: { isActive: true },
                        select: { id: true, type: true, label: true, amount: true, isRecurring: true, totalMonths: true, monthsApplied: true }
                    }
                },
                orderBy: { lastName: 'asc' }
            });
        } catch (err: any) {
            logger.warn({ err }, '[HR] Failed with allowances/deductions relation; falling back to base user fields');
            const users = await prisma.user.findMany({
                where: whereClause,
                select: selectFields,
                orderBy: { lastName: 'asc' }
            });
            return users.map((u: any) => ({ ...u, staffAllowances: [], staffDeductions: [] }));
        }
    }

    async updateStaffHRDetails(userId: string, details: any) {
        if (details.phone) {
            const phoneStr = String(details.phone).trim();
            const isValidPhone = /^(\+?254|0)[17]\d{8}$/.test(phoneStr.replace(/\s/g, ''));
            if (!isValidPhone && phoneStr.length > 0) {
                console.warn(`[HR] Non-standard phone for userId ${userId}: ${phoneStr}`);
            }
        }

        return prisma.user.update({
            where: { id: userId },
            data: {
                staffId: details.staffId !== undefined ? (details.staffId ? String(details.staffId).trim() : null) : undefined,
                kraPin: details.kraPin ?? undefined,
                nhifNumber: details.nhifNumber ?? details.shifNumber ?? undefined,
                nssfNumber: details.nssfNumber ?? undefined,
                bankName: details.bankName ?? undefined,
                bankAccountName: details.bankAccountName ?? undefined,
                bankAccountNumber: details.bankAccountNumber ?? undefined,
                basicSalary: details.basicSalary !== undefined ? Number(details.basicSalary) : undefined,
                employmentType: details.employmentType ?? undefined,
                housingLevyExempt: details.housingLevyExempt !== undefined ? Boolean(details.housingLevyExempt) : undefined,
                phone: details.phone !== undefined ? String(details.phone) : undefined,
                joinedAt: details.joinedAt ? new Date(details.joinedAt) : undefined
            }
        });
    }

    // ─── Allowances ───────────────────────────────────────────────────────────

    async getStaffAllowances(userId: string) {
        try {
            return await prisma.staffAllowance.findMany({
                where: { userId },
                orderBy: { createdAt: 'asc' }
            });
        } catch (err) {
            logger.warn({ err }, '[HR] getStaffAllowances fallback to empty');
            return [];
        }
    }

    async upsertAllowance(userId: string, data: {
        id?: string;
        type: string;
        label: string;
        amount: number;
        isActive?: boolean;
    }) {
        if (data.id) {
            return prisma.staffAllowance.update({
                where: { id: data.id },
                data: { type: data.type, label: data.label, amount: data.amount, isActive: data.isActive ?? true }
            });
        }
        return prisma.staffAllowance.create({
            data: { userId, type: data.type, label: data.label, amount: data.amount, isActive: data.isActive ?? true }
        });
    }

    async deleteAllowance(id: string) {
        return prisma.staffAllowance.delete({ where: { id } });
    }

    // ─── Custom Deductions ────────────────────────────────────────────────────

    async getStaffDeductions(userId: string) {
        try {
            return await prisma.staffDeduction.findMany({
                where: { userId },
                orderBy: { createdAt: 'asc' }
            });
        } catch (err) {
            logger.warn({ err }, '[HR] getStaffDeductions fallback to empty');
            return [];
        }
    }

    async upsertDeduction(userId: string, data: {
        id?: string;
        type: string;
        label: string;
        amount: number;
        isRecurring?: boolean;
        totalMonths?: number;
        isActive?: boolean;
    }) {
        if (data.id) {
            return prisma.staffDeduction.update({
                where: { id: data.id },
                data: {
                    type: data.type,
                    label: data.label,
                    amount: data.amount,
                    isRecurring: data.isRecurring ?? true,
                    totalMonths: data.totalMonths ?? 0,
                    isActive: data.isActive ?? true
                }
            });
        }
        return prisma.staffDeduction.create({
            data: {
                userId,
                type: data.type,
                label: data.label,
                amount: data.amount,
                isRecurring: data.isRecurring ?? true,
                totalMonths: data.totalMonths ?? 0,
                monthsApplied: 0,
                isActive: data.isActive ?? true
            }
        });
    }

    async deleteDeduction(id: string) {
        return prisma.staffDeduction.delete({ where: { id } });
    }

    // ─── Leave Management ─────────────────────────────────────────────────────

    async getLeaveTypes() {
        return prisma.leaveType.findMany({ where: { isActive: true } });
    }

    async submitLeaveRequest(userId: string, data: any) {
        const startDate = new Date(data.startDate);
        const endDate = new Date(data.endDate);

        // Validate the leave type exists
        const leaveType = await prisma.leaveType.findUnique({ where: { id: data.leaveTypeId } });
        if (!leaveType) throw new Error('Invalid leave type');

        // Calculate business days requested
        const daysRequested = this.calcBusinessDays(startDate, endDate);

        // Check annual balance: sum approved + pending leave days this year for this type
        const yearStart = new Date(startDate.getFullYear(), 0, 1);
        const yearEnd = new Date(startDate.getFullYear(), 11, 31, 23, 59, 59);
        const existingLeaves = await prisma.leaveRequest.findMany({
            where: {
                userId,
                leaveTypeId: data.leaveTypeId,
                status: { in: ['APPROVED', 'PENDING'] },
                startDate: { gte: yearStart, lte: yearEnd }
            }
        });
        const usedDays = existingLeaves.reduce(
            (sum, lr) => sum + this.calcBusinessDays(new Date(lr.startDate), new Date(lr.endDate)),
            0
        );
        const remainingDays = leaveType.maxDays - usedDays;

        if (daysRequested > remainingDays) {
            throw new Error(
                `Insufficient leave balance. Requested ${daysRequested} day(s) but only ${remainingDays} remaining for ${leaveType.name} this year.`
            );
        }

        return prisma.leaveRequest.create({
            data: {
                userId,
                leaveTypeId: data.leaveTypeId,
                startDate,
                endDate,
                reason: data.reason,
                status: 'PENDING'
            }
        });
    }

    /**
     * Get leave requests.
     * Supports filtering by status and/or userId.
     */
    async getLeaveRequests(filters: any = {}) {
        return prisma.leaveRequest.findMany({
            where: {
                status: filters.status || undefined,
                userId: filters.userId || undefined
            },
            include: {
                user: { select: { firstName: true, lastName: true, role: true } },
                leaveType: true
            },
            orderBy: { createdAt: 'desc' }
        });
    }

    async approveLeaveRequest(
        requestId: string,
        approvedById: string,
        approved: boolean,
        rejectionReason?: string
    ) {
        const updated = await prisma.leaveRequest.update({
            where: { id: requestId },
            data: {
                status: approved ? 'APPROVED' : 'REJECTED',
                approvedById: approved ? approvedById : null,
                approvedAt: approved ? new Date() : null,
                rejectionReason: approved ? null : rejectionReason
            },
            include: {
                user: { select: { firstName: true, phone: true } },
                leaveType: true
            }
        });

        // ── SMS notification to the staff member ──────────────────────────────
        if (updated.user?.phone) {
            const start = new Date(updated.startDate).toLocaleDateString('en-KE', { day: '2-digit', month: 'short', year: 'numeric' });
            const end   = new Date(updated.endDate).toLocaleDateString('en-KE',   { day: '2-digit', month: 'short', year: 'numeric' });
            const days  = this.calcBusinessDays(new Date(updated.startDate), new Date(updated.endDate));
            let message: string;
            if (approved) {
                message = `Dear ${updated.user.firstName}, your ${updated.leaveType.name} leave request (${start} – ${end}, ${days} day(s)) has been APPROVED. Enjoy your time off!`;
            } else {
                const reasonNote = rejectionReason ? ` Reason: ${rejectionReason}.` : '';
                message = `Dear ${updated.user.firstName}, your ${updated.leaveType.name} leave request (${start} – ${end}) has been REJECTED.${reasonNote} Please contact HR for clarification.`;
            }
            SmsService.sendSms(updated.user.phone, message).catch(err =>
                console.error('[HR] Leave approval SMS failed:', err)
            );

            // Add WhatsApp Alerting (redundant delivery)
            whatsappService.sendMessage({ to: updated.user.phone, message }).catch(err =>
                console.error('[HR] Leave approval WhatsApp failed:', err)
            );
        }

        return updated;
    }

    // ─── Payroll: core generation logic ──────────────────────────────────────

    private async buildPayBreakdown(userId: string, basicSalary: number, housingLevyExempt: boolean) {
        const allowances = await prisma.staffAllowance.findMany({ where: { userId, isActive: true } });
        const allowanceTotal = allowances.reduce((sum, a) => sum + Number(a.amount), 0);
        const grossSalary = basicSalary + allowanceTotal;

        const statutory = TaxCalculator.getBreakdown(grossSalary, { exemptLevy: housingLevyExempt });

        const customDeductions = await prisma.staffDeduction.findMany({ where: { userId, isActive: true } });
        const eligibleCustom = customDeductions.filter(d => d.totalMonths === 0 || d.monthsApplied < d.totalMonths);
        const customDeductionTotal = eligibleCustom.reduce((sum, d) => sum + Number(d.amount), 0);

        const totalDeductions = statutory.totalDeductions + customDeductionTotal;
        const netSalary = grossSalary - totalDeductions;

        return {
            basicSalary,
            grossSalary,
            allowancesSnapshot: allowances.map(a => ({ id: a.id, type: a.type, label: a.label, amount: Number(a.amount) })),
            allowanceTotal,
            statutory,
            customDeductions: eligibleCustom.map(d => ({ id: d.id, type: d.type, label: d.label, amount: Number(d.amount) })),
            customDeductionTotal,
            totalDeductions,
            netSalary
        };
    }

    async generateMonthlyPayroll(month: number, year: number, generatedBy: string) {
        const staff = await prisma.user.findMany({
            where: {
                role: { notIn: ['PARENT', 'SUPER_ADMIN'] },
                archived: false,
                status: 'ACTIVE',
                basicSalary: { gt: 0 }
            },
            select: {
                id: true,
                basicSalary: true,
                housingLevyExempt: true
            }
        });

        const existingRecords = await prisma.payrollRecord.findMany({
            where: {
                month,
                year,
                userId: { in: staff.map(s => s.id) }
            }
        });
        const existingMap = new Map(existingRecords.map(r => [r.userId, r]));
        const monthStart = new Date(year, month - 1, 1);
        const monthEnd = new Date(year, month, 0, 23, 59, 59, 999);
        const attendanceLogs = await prisma.staffAttendanceLog.findMany({
            where: {
                userId: { in: staff.map(s => s.id) },
                date: { gte: monthStart, lte: monthEnd },
                status: { in: ['PRESENT', 'LATE', 'PARTIAL'] }
            },
            select: { userId: true, date: true, clockInAt: true, clockOutAt: true, metadata: true }
        });
        const attendanceTotals = new Map<string, { workedDays: number; workedMinutes: number }>();
        for (const log of attendanceLogs) {
            const totals = attendanceTotals.get(log.userId) || { workedDays: 0, workedMinutes: 0 };
            totals.workedDays += 1;
            // Session-aware: sums each logged clock-in/out segment so a mid-day
            // errand gap isn't counted as worked time (falls back to a plain
            // clockInAt→clockOutAt diff for legacy single-session rows).
            totals.workedMinutes += this.resolveWorkedMinutesForLog(log);
            attendanceTotals.set(log.userId, totals);
        }

        const payrollRecords = [];

        for (const member of staff) {
            const existing = existingMap.get(member.id);
            const totals = attendanceTotals.get(member.id) || { workedDays: 0, workedMinutes: 0 };
            if (existing) {
                const refreshed = existing.status === 'DRAFT'
                    ? await prisma.payrollRecord.update({
                        where: { id: existing.id },
                        data: totals
                    })
                    : existing;
                payrollRecords.push(refreshed);
                continue;
            }

            const basicSalary = Number(member.basicSalary);
            const pay = await this.buildPayBreakdown(member.id, basicSalary, !!member.housingLevyExempt);

            const record = await prisma.payrollRecord.create({
                data: {
                    userId: member.id,
                    month,
                    year,
                    basicSalary,
                    grossSalary: pay.grossSalary,
                    netSalary: pay.netSalary,
                    allowances: { items: pay.allowancesSnapshot, total: pay.allowanceTotal } as any,
                    deductions: {
                        paye: pay.statutory.paye,
                        nssf: pay.statutory.nssf,
                        shif: pay.statutory.shif,
                        housingLevy: pay.statutory.housingLevy,
                        statutoryTotal: pay.statutory.totalDeductions,
                        customItems: pay.customDeductions,
                        customTotal: pay.customDeductionTotal,
                        totalDeductions: pay.totalDeductions
                    } as any,
                    workedDays: totals.workedDays,
                    workedMinutes: totals.workedMinutes,
                    status: 'DRAFT',
                    generatedBy
                }
            });

            // Increment monthsApplied for bounded custom deductions
            for (const cd of pay.customDeductions) {
                const ded = await prisma.staffDeduction.findUnique({ where: { id: cd.id } });
                if (ded && ded.totalMonths > 0) {
                    const newApplied = ded.monthsApplied + 1;
                    await prisma.staffDeduction.update({
                        where: { id: cd.id },
                        data: { monthsApplied: newApplied, isActive: newApplied < ded.totalMonths }
                    });
                }
            }

            payrollRecords.push(record);
        }

        return { count: payrollRecords.length, records: payrollRecords };
    }

    async confirmPayrollRecord(recordId: string) {
        const record = await prisma.payrollRecord.findUnique({
            where: { id: recordId },
            include: { user: { select: { id: true, firstName: true, lastName: true, phone: true } } }
        });
        if (!record) throw new Error('Payroll record not found');
        if (record.status !== 'DRAFT') throw new Error('Record is not in DRAFT status');

        const updated = await prisma.payrollRecord.update({
            where: { id: recordId },
            data: { status: 'GENERATED' }
        });

        await accountingService.postPayrollToLedger(updated);
        return updated;
    }

    async bulkConfirmPayroll(month: number, year: number) {
        const drafts = await prisma.payrollRecord.findMany({ where: { month, year, status: 'DRAFT' } });
        let confirmed = 0;
        const errors: string[] = [];

        for (const record of drafts) {
            try {
                const updated = await prisma.payrollRecord.update({
                    where: { id: record.id },
                    data: { status: 'GENERATED' }
                });
                await accountingService.postPayrollToLedger(updated);
                confirmed++;
            } catch (err: any) {
                errors.push(`Record ${record.id}: ${err.message}`);
            }
        }

        return { total: drafts.length, confirmed, errors };
    }

    async markPayrollPaid(recordId: string, paymentReference?: string) {
        const record = await prisma.payrollRecord.findUnique({
            where: { id: recordId },
            include: { user: { select: { firstName: true, phone: true, bankName: true } } }
        });
        if (!record) throw new Error('Payroll record not found');
        if (record.status === 'PAID') throw new Error('Record is already marked as PAID');
        if (record.status === 'VOID') throw new Error('Cannot mark a VOID record as paid');

        const updated = await prisma.payrollRecord.update({
            where: { id: recordId },
            data: {
                status: 'PAID',
                paidAt: new Date(),
                paymentReference: paymentReference || null
            }
        });

        // ── SMS notification to the staff member ──────────────────────────────
        if (record.user?.phone) {
            const monthName = new Date(record.year, record.month - 1)
                .toLocaleString('en-KE', { month: 'long', year: 'numeric' });
            const net = Number(record.netSalary).toLocaleString('en-KE', { minimumFractionDigits: 2 });
            const bankNote = record.user.bankName ? ` to ${record.user.bankName}` : '';
            const refNote  = paymentReference ? ` Ref: ${paymentReference}.` : '';
            const message  = `Dear ${record.user.firstName}, your salary for ${monthName} of KES ${net} has been disbursed${bankNote}.${refNote} Contact HR for any queries.`;
            SmsService.sendSms(record.user.phone, message).catch(err =>
                console.error('[HR] Payroll paid SMS failed:', err)
            );

            // Add WhatsApp Alerting (redundant delivery)
            whatsappService.sendMessage({ to: record.user.phone, message }).catch(err =>
                console.error('[HR] Payroll paid WhatsApp failed:', err)
            );
        }

        return updated;
    }

    async bulkMarkPaid(month: number, year: number, paymentReference?: string) {
        const generated = await prisma.payrollRecord.findMany({
            where: { month, year, status: 'GENERATED' },
            include: { user: { select: { firstName: true, phone: true, bankName: true } } }
        });

        const updated = await prisma.payrollRecord.updateMany({
            where: { month, year, status: 'GENERATED' },
            data: {
                status: 'PAID',
                paidAt: new Date(),
                paymentReference: paymentReference || null
            }
        });

        // ── Bulk SMS notifications ────────────────────────────────────────────
        const monthName = new Date(year, month - 1).toLocaleString('en-KE', { month: 'long', year: 'numeric' });
        for (const rec of generated) {
            if (!rec.user?.phone) continue;
            const net      = Number(rec.netSalary).toLocaleString('en-KE', { minimumFractionDigits: 2 });
            const bankNote = rec.user.bankName ? ` to ${rec.user.bankName}` : '';
            const refNote  = paymentReference ? ` Ref: ${paymentReference}.` : '';
            const message  = `Dear ${rec.user.firstName}, your salary for ${monthName} of KES ${net} has been disbursed${bankNote}.${refNote} Contact HR for any queries.`;
            SmsService.sendSms(rec.user.phone, message).catch(err =>
                console.error('[HR] Bulk payroll paid SMS failed:', err)
            );

            // Add WhatsApp Alerting (redundant delivery)
            whatsappService.sendMessage({ to: rec.user.phone, message }).catch(err =>
                console.error('[HR] Bulk payroll paid WhatsApp failed:', err)
            );
        }

        return { total: generated.length, paid: updated.count };
    }

    /**
     * Void a payroll record (DRAFT or GENERATED only).
     * A PAID record cannot be voided — it must be reversed manually via the accounting module.
     */
    async voidPayrollRecord(recordId: string, voidedBy: string, reason: string) {
        if (!reason?.trim()) throw new Error('A reason is required to void a payroll record');
        const record = await prisma.payrollRecord.findUnique({ where: { id: recordId } });
        if (!record) throw new Error('Payroll record not found');
        if (record.status === 'PAID') {
            throw new Error('A PAID payroll record cannot be voided. Please create a correcting journal entry in the accounting module.');
        }
        if (record.status === 'VOID') throw new Error('Record is already VOID');

        return prisma.payrollRecord.update({
            where: { id: recordId },
            data: {
                status: 'VOID',
                notes: `VOIDED by userId:${voidedBy} on ${new Date().toISOString()}. Reason: ${reason}`
            }
        });
    }

    async getPayrollRecords(month: number, year: number) {
        return prisma.payrollRecord.findMany({
            where: { month, year },
            include: {
                user: {
                    select: {
                        firstName: true,
                        lastName: true,
                        staffId: true,
                        bankName: true,
                        bankAccountNumber: true,
                        bankAccountName: true,
                        kraPin: true,
                        nssfNumber: true,
                        role: true
                    }
                }
            },
            orderBy: [{ status: 'asc' }, { user: { lastName: 'asc' } }]
        });
    }

    /**
     * Fetch a single payroll record with full staff details for payslip rendering.
     */
    async getPayrollRecordById(recordId: string) {
        const record = await prisma.payrollRecord.findUnique({
            where: { id: recordId },
            include: {
                user: {
                    select: {
                        firstName: true,
                        middleName: true,
                        lastName: true,
                        staffId: true,
                        role: true,
                        email: true,
                        phone: true,
                        bankName: true,
                        bankAccountNumber: true,
                        bankAccountName: true,
                        kraPin: true,
                        nssfNumber: true,
                        employmentType: true,
                        joinedAt: true,
                        profilePicture: true
                    }
                }
            }
        });
        if (!record) throw new Error('Payroll record not found');
        return record;
    }

    // ─── Attendance / Dashboard ───────────────────────────────────────────────

    async getDashboardStats(month: number, year: number) {
        const [staffCount, pendingLeaveCount, payrollDraftsCount, payrollGeneratedCount, recentRequests] = await Promise.all([
            prisma.user.count({
                where: {
                    role: { in: [...this.staffRoles] as any },
                    archived: false,
                    status: 'ACTIVE'
                }
            }),
            prisma.leaveRequest.count({ where: { status: 'PENDING' } }),
            prisma.payrollRecord.count({ where: { month, year, status: 'DRAFT' } }),
            prisma.payrollRecord.count({ where: { month, year, status: 'GENERATED' } }),
            prisma.leaveRequest.findMany({
                where: { status: 'PENDING' },
                include: {
                    user: { select: { firstName: true, lastName: true, role: true } },
                    leaveType: true
                },
                orderBy: { createdAt: 'desc' },
                take: 5
            })
        ]);

        return { staffCount, pendingLeaveCount, payrollDraftsCount, payrollGeneratedCount, recentRequests };
    }

    async getTodayClockIn(userId: string, date = new Date()) {
        const dateOnly = this.toDateOnly(date);
        return prisma.staffAttendanceLog.findUnique({
            where: { userId_date: { userId, date: dateOnly } }
        });
    }

    async clockInStaff(userId: string, payload: AttendanceLocationPayload = {}, context: AttendanceRequestContext = {}) {
        const timestamp = this.resolveAttendanceTimestamp(payload);
        const dateOnly = this.toDateOnly(timestamp);
        const school = await this.resolveCurrentSchoolGeofenceContext();
        const schoolId = school?.id || null;

        // ── IP-based enforcement (primary check) ─────────────────────────────
        const ipResult = this.evaluateIpCheck(context.ipAddress, school);
        if (!ipResult.allowed) {
            logger.warn({
                userId,
                ipAddress: context.ipAddress,
                allowedClockInIps: school?.allowedClockInIps,
                reason: ipResult.reasonCode,
                endpoint: 'clock-in'
            }, 'HR clock-in blocked by IP restriction');
            throw this.buildIpDeniedError(ipResult);
        }

        // ── Geofence enforcement ────────────────────────────────────────────
        const geofenceDecision = this.evaluateAttendanceGeofence('clock-in', school, payload);
        await this.recordAttendanceAttempt({
            userId,
            schoolId,
            action: 'CLOCK_IN',
            payload,
            geofenceDecision,
            context
        });
        if (!geofenceDecision.allowed) {
            throw this.buildGeofenceError(geofenceDecision);
        }
        const metadata = this.buildAttendanceMetadata(payload, geofenceDecision);

        const existingAttendance = await prisma.staffAttendanceLog.findUnique({
            where: { userId_date: { userId, date: dateOnly } }
        });

        // A completed cycle (clockInAt + clockOutAt both set) only reopens for a
        // new session if the prior clock-out was explicitly logged as an
        // approved errand. Anything else — including a normal end-of-day
        // clock-out, or no reason at all (legacy clients) — stays locked, exactly
        // as before: the first accepted arrival is authoritative, and repeated
        // clicks, browser retries, or a second device must never replace it.
        const previousMetadata = (existingAttendance?.metadata as Record<string, unknown> | undefined) || {};
        const isErrandReturn = !!(existingAttendance?.clockInAt && existingAttendance?.clockOutAt)
            && (previousMetadata as any).lastClockOutReason === 'errand';

        if (existingAttendance?.clockInAt && !isErrandReturn) {
            return {
                attendance: existingAttendance,
                payroll: null,
                payrollCreated: false,
                geofenceDecision,
                alreadyClockedIn: true,
                // Distinguishes "still clocked in" from "already completed a full
                // in/out cycle today" so the client can show an accurate message
                // instead of a generic (and misleading) success banner.
                alreadyCompleted: !!existingAttendance.clockOutAt
            };
        }

        // On an errand-return reopen we keep the day's original clockInAt (the
        // first arrival, used for lateness) and instead mark a new session start
        // in metadata; the closing segment gets appended to `sessions` on the
        // next clock-out. `lastClockOutReason` is dropped since the day is open again.
        const { lastClockOutReason: _droppedReason, ...previousMetadataRest } = previousMetadata as any;
        const reopenMetadata = isErrandReturn
            ? {
                ...previousMetadataRest,
                ...(metadata as Record<string, unknown> | undefined),
                sessions: (previousMetadataRest as any).sessions || [],
                currentSessionStart: timestamp.toISOString(),
            }
            : metadata;

        const attendance = existingAttendance
            ? await prisma.staffAttendanceLog.update({
                where: { id: existingAttendance.id },
                data: {
                    schoolId: existingAttendance.schoolId || schoolId || undefined,
                    status: 'PRESENT',
                    clockInAt: isErrandReturn ? existingAttendance.clockInAt : timestamp,
                    clockOutAt: null,
                    source: payload?.source || 'web',
                    metadata: reopenMetadata,
                    markedBy: null,
                    markingReason: null,
                    correctedAt: existingAttendance.status === 'ABSENT' ? new Date() : undefined
                }
            })
            : await prisma.staffAttendanceLog.create({
                data: {
                    userId,
                    schoolId,
                    date: dateOnly,
                    status: 'PRESENT',
                    clockInAt: timestamp,
                    source: payload?.source || 'web',
                    metadata
                }
            });

        if (existingAttendance && existingAttendance.status !== 'PRESENT') {
            await prisma.staffAttendanceCorrection.create({
                data: {
                    attendanceId: attendance.id,
                    userId,
                    date: dateOnly,
                    previousStatus: existingAttendance.status,
                    newStatus: 'PRESENT',
                    previousClockInAt: existingAttendance.clockInAt,
                    previousClockOutAt: existingAttendance.clockOutAt,
                    newClockInAt: attendance.clockInAt,
                    newClockOutAt: attendance.clockOutAt,
                    reason: 'Reconciled automatically from an accepted staff clock-in',
                    correctedBy: userId
                }
            });
        }

        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: { id: true, basicSalary: true, housingLevyExempt: true }
        });

        const month = timestamp.getMonth() + 1;
        const year = timestamp.getFullYear();

        let payrollRecord = await prisma.payrollRecord.findUnique({
            where: { userId_month_year: { userId, month, year } }
        });

        let payrollCreated = false;
        if (!payrollRecord && user?.basicSalary && Number(user.basicSalary) > 0) {
            const basicSalary = Number(user.basicSalary);
            const pay = await this.buildPayBreakdown(userId, basicSalary, !!user.housingLevyExempt);
            payrollRecord = await prisma.payrollRecord.create({
                data: {
                    userId, month, year,
                    basicSalary,
                    grossSalary: pay.grossSalary,
                    netSalary: pay.netSalary,
                    allowances: { items: pay.allowancesSnapshot, total: pay.allowanceTotal } as any,
                    deductions: {
                        paye: pay.statutory.paye,
                        nssf: pay.statutory.nssf,
                        shif: pay.statutory.shif,
                        housingLevy: pay.statutory.housingLevy,
                        statutoryTotal: pay.statutory.totalDeductions,
                        customItems: pay.customDeductions,
                        customTotal: pay.customDeductionTotal,
                        totalDeductions: pay.totalDeductions
                    } as any,
                    workedMinutes: 0,
                    workedDays: 0,
                    status: 'DRAFT',
                    generatedBy: userId,
                    notes: 'Auto-created from first staff clock-in for the month'
                }
            });
            payrollCreated = true;
        }

        // Emit CLOCK_IN presence event (fire-and-forget, non-blocking)
        // NOTE: uses `timestamp` (the actual moment of this clock-in) rather than
        // `attendance.clockInAt`, which stays frozen at the day's first arrival on
        // an errand-return reopen — the live feed should sort/display by when this
        // event actually happened, not by the original morning arrival.
        presenceService.emit({
            schoolId:       schoolId || '',
            personId:       userId,
            personType:     'STAFF',
            eventType:      'CLOCK_IN',
            context:        'SCHOOL',
            timestamp:      timestamp,
            status:         'CONFIRMED',
            sourceModule:   'HR_STAFF',
            sourceRecordId: attendance.id,
            metadata: {
                source:          payload?.source || 'web',
                geofenceResult:  geofenceDecision?.message,
            },
        }).catch(() => {/* failure recorded internally by PresenceService */});

        // Emit real-time clock-in event to admin live feed + push notification
        const school2 = await this.resolveCurrentSchoolGeofenceContext();
        const workStart = await prisma.school.findFirst({
            where: { archived: false },
            orderBy: [{ active: 'desc' }, { updatedAt: 'desc' }],
            select: { staffWorkStartTime: true, attendanceLockTime: true }
        });
        const workStartTime = workStart?.staffWorkStartTime || workStart?.attendanceLockTime || '07:30';
        const [wsHour, wsMin] = workStartTime.split(':').map(Number);
        const getNM = (v: Date | null | undefined) => {
            if (!v) return null;
            const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(v));
            return Number(p.find(x => x.type === 'hour')?.value || 0) * 60 + Number(p.find(x => x.type === 'minute')?.value || 0);
        };
        const arrivalMinutes = getNM(attendance.clockInAt);
        const lateMinutes = arrivalMinutes === null ? 0 : Math.max(0, arrivalMinutes - (wsHour * 60 + wsMin));
        this.emitClockEvent({
            eventType:    'CLOCK_IN',
            userId,
            schoolId:     schoolId || null,
            clockInAt:    attendance.clockInAt || null,
            clockOutAt:   null,
            isLate:       lateMinutes > 0,
            lateMinutes,
            workedMinutes: 0,
            // The actual moment of this clock-in — used only for what's shown in
            // the notification/live feed, so a reopen after an errand displays the
            // real return time instead of the frozen first-arrival `clockInAt`.
            eventTimestamp: timestamp,
        }).catch(() => {});

        return { attendance, payroll: payrollRecord, payrollCreated, geofenceDecision };
    }

    async clockOutStaff(userId: string, payload: AttendanceLocationPayload = {}, context: AttendanceRequestContext = {}) {
        const timestamp = this.resolveAttendanceTimestamp(payload);
        const dateOnly = this.toDateOnly(timestamp);

        const attendance = await prisma.staffAttendanceLog.findUnique({
            where: { userId_date: { userId, date: dateOnly } }
        });
        if (!attendance?.clockInAt) throw new Error('No clock-in record found for today');

        // The first accepted departure is authoritative — mirrors the clock-in
        // guard above. Without this, a repeat click, browser retry, or a second
        // device would silently push the clock-out time later on every call and
        // re-increment worked minutes/payroll each time.
        if (attendance.clockOutAt) {
            const existingMonth = timestamp.getMonth() + 1;
            const existingYear = timestamp.getFullYear();
            const existingPayroll = await prisma.payrollRecord.findUnique({
                where: { userId_month_year: { userId, month: existingMonth, year: existingYear } }
            });
            return {
                attendance,
                payroll: existingPayroll,
                workedMinutesDelta: 0,
                workedDaysIncremented: false,
                geofenceDecision: null,
                alreadyClockedOut: true
            };
        }

        if (timestamp.getTime() < new Date(attendance.clockInAt).getTime()) {
            throw new Error('Clock-out time cannot be earlier than clock-in time');
        }

        const school = await this.resolveCurrentSchoolGeofenceContext();
        const schoolId = school?.id || null;

        // ── IP-based enforcement (primary check) ─────────────────────────────
        const ipResult = this.evaluateIpCheck(context.ipAddress, school);
        if (!ipResult.allowed) {
            throw this.buildIpDeniedError(ipResult);
        }

        // ── Geofence (disabled — kept for future use, always OFF) ────────────
        const geofenceDecision = this.evaluateAttendanceGeofence('clock-out', school, payload);
        await this.recordAttendanceAttempt({
            userId,
            schoolId: attendance.schoolId || schoolId,
            action: 'CLOCK_OUT',
            payload,
            geofenceDecision,
            context
        });
        if (!geofenceDecision.allowed) {
            throw this.buildGeofenceError(geofenceDecision);
        }
        const baseMetadata = this.buildAttendanceMetadata(payload, geofenceDecision);

        // Reason defaults to 'end_of_day' for legacy clients that don't send one,
        // matching the original single-session behaviour (record locks for the day).
        const reason: 'errand' | 'end_of_day' = payload.reason === 'errand' ? 'errand' : 'end_of_day';

        // The session being closed starts either at a reopened session's start
        // time (set on the errand-return clock-in) or at the day's original
        // clockInAt for a first/only session.
        const previousMetadata = (attendance.metadata as Record<string, unknown> | undefined) || {};
        const sessionStartRaw = (previousMetadata as any).currentSessionStart;
        const sessionStart = sessionStartRaw ? new Date(sessionStartRaw) : new Date(attendance.clockInAt);
        const sessionWorkedMinutes = this.toWorkedMinutes(sessionStart, timestamp);

        const existingSessions = Array.isArray((previousMetadata as any).sessions)
            ? (previousMetadata as any).sessions
            : [];
        const sessions = [
            ...existingSessions,
            { clockInAt: sessionStart.toISOString(), clockOutAt: timestamp.toISOString(), reason }
        ];

        const { currentSessionStart: _droppedSessionStart, ...previousMetadataRest } = previousMetadata as any;
        const metadata = {
            ...previousMetadataRest,
            ...(baseMetadata as Record<string, unknown> | undefined),
            sessions,
            lastClockOutReason: reason,
        };

        // Worked-day credit is only given once per calendar day, on the first
        // session that's actually closed — a later errand-return clock-out must
        // not double-count the day.
        const workedMinutesDelta = sessionWorkedMinutes;
        const shouldIncrementWorkedDays = existingSessions.length === 0 && sessionWorkedMinutes > 0;

        const updatedAttendance = await prisma.staffAttendanceLog.update({
            where: { id: attendance.id },
            data: {
                schoolId: attendance.schoolId || schoolId || undefined,
                clockOutAt: timestamp,
                source: payload?.source || attendance.source || 'web',
                metadata
            }
        });

        const month = timestamp.getMonth() + 1;
        const year = timestamp.getFullYear();
        let payrollRecord = await prisma.payrollRecord.findUnique({
            where: { userId_month_year: { userId, month, year } }
        });
        if (payrollRecord) {
            payrollRecord = await prisma.payrollRecord.update({
                where: { id: payrollRecord.id },
                data: {
                    workedMinutes: { increment: workedMinutesDelta },
                    workedDays: shouldIncrementWorkedDays ? { increment: 1 } : undefined
                }
            });
        }

        // Emit CLOCK_OUT presence event (fire-and-forget, non-blocking)
        presenceService.emit({
            schoolId:       updatedAttendance.schoolId || schoolId || '',
            personId:       userId,
            personType:     'STAFF',
            eventType:      'CLOCK_OUT',
            context:        'SCHOOL',
            timestamp:      timestamp,
            status:         'CONFIRMED',
            sourceModule:   'HR_STAFF',
            sourceRecordId: updatedAttendance.id,
            metadata: {
                source:              payload?.source || 'web',
                workedMinutesDelta,
                workedDaysIncremented: shouldIncrementWorkedDays,
            },
        }).catch(() => {/* failure recorded internally by PresenceService */});

        // Emit real-time clock-out event to admin live feed + push notification
        this.emitClockEvent({
            eventType:    'CLOCK_OUT',
            userId,
            schoolId:     updatedAttendance.schoolId || schoolId || null,
            clockInAt:    updatedAttendance.clockInAt || null,
            clockOutAt:   timestamp,
            isLate:       false,
            lateMinutes:  0,
            workedMinutes: this.resolveWorkedMinutesForLog(updatedAttendance),
        }).catch(() => {});

        return {
            attendance: updatedAttendance,
            payroll: payrollRecord,
            workedMinutesDelta,
            workedDaysIncremented: shouldIncrementWorkedDays,
            geofenceDecision
        };
    }

    // ─── Off-site presence monitoring ──────────────────────────────────────────

    /**
     * Records one foreground location heartbeat from a staff member's device
     * while they're clocked in. A no-op (recorded: false) when the person
     * isn't currently clocked in, or the school hasn't opted in to
     * presenceMonitoringEnabled — pings are never stored or alerted on
     * outside those conditions.
     */
    async recordPresencePing(userId: string, payload: AttendanceLocationPayload = {}, _context: AttendanceRequestContext = {}) {
        const timestamp = this.resolveAttendanceTimestamp(payload);
        const dateOnly = this.toDateOnly(timestamp);

        const attendance = await prisma.staffAttendanceLog.findUnique({
            where: { userId_date: { userId, date: dateOnly } }
        });
        if (!attendance?.clockInAt || attendance.clockOutAt) {
            return { recorded: false as const, reason: 'NOT_CLOCKED_IN' as const };
        }

        const schoolSettings = await prisma.school.findFirst({
            where: { archived: false },
            orderBy: [{ active: 'desc' }, { updatedAt: 'desc' }],
            select: {
                id: true, latitude: true, longitude: true,
                geofenceRadiusMeters: true, geofenceEnforcementMode: true, allowedClockInIps: true,
                presenceMonitoringEnabled: true
            }
        });
        if (!schoolSettings?.presenceMonitoringEnabled) {
            return { recorded: false as const, reason: 'MONITORING_DISABLED' as const };
        }

        const schoolId = attendance.schoolId || schoolSettings.id || null;
        const { distanceMeters, withinGeofence, reasonCode } = this.computePresenceDistance(schoolSettings, payload);
        const accuracyMeters = typeof payload.accuracyMeters === 'number' && Number.isFinite(payload.accuracyMeters) ? payload.accuracyMeters : undefined;
        const latitude = typeof payload.latitude === 'number' && Number.isFinite(payload.latitude) ? payload.latitude : undefined;
        const longitude = typeof payload.longitude === 'number' && Number.isFinite(payload.longitude) ? payload.longitude : undefined;

        const ping = await prisma.staffPresencePing.create({
            data: {
                userId,
                schoolId: schoolId || undefined,
                timestamp,
                latitude,
                longitude,
                accuracyMeters,
                distanceMeters: distanceMeters ?? undefined,
                withinGeofence,
                reasonCode: reasonCode || undefined
            }
        });

        // Immediate admin alert the moment a ping lands outside the geofence.
        // A null distance means we couldn't evaluate it (no school pin / no
        // coordinates) — never alert on an unknown, only on a confirmed exit.
        if (!withinGeofence && distanceMeters !== null) {
            this.emitPresenceExitEvent({ userId, schoolId, distanceMeters, timestamp }).catch(() => {});
        }

        return { recorded: true as const, withinGeofence, distanceMeters, pingId: ping.id };
    }

    // ─── Leave Type CRUD ──────────────────────────────────────────────────────

    async createLeaveType(data: { name: string; maxDays: number; description?: string }) {
        return prisma.leaveType.create({
            data: { name: data.name, maxDays: Number(data.maxDays), description: data.description, isActive: true }
        });
    }

    async updateLeaveType(id: string, data: { name?: string; maxDays?: number; description?: string; isActive?: boolean }) {
        return prisma.leaveType.update({
            where: { id },
            data: {
                name: data.name ?? undefined,
                maxDays: data.maxDays !== undefined ? Number(data.maxDays) : undefined,
                description: data.description ?? undefined,
                isActive: data.isActive !== undefined ? Boolean(data.isActive) : undefined,
            }
        });
    }

    async deleteLeaveType(id: string) {
        return prisma.leaveType.update({ where: { id }, data: { isActive: false } });
    }

    // ─── Leave Balance ────────────────────────────────────────────────────────

    async getLeaveBalance(userId: string, year: number) {
        const types = await prisma.leaveType.findMany({ where: { isActive: true } });
        const yearStart = new Date(year, 0, 1);
        const yearEnd   = new Date(year, 11, 31, 23, 59, 59);
        return Promise.all(types.map(async (type) => {
            const requests = await prisma.leaveRequest.findMany({
                where: {
                    userId, leaveTypeId: type.id,
                    status: { in: ['APPROVED', 'PENDING'] },
                    startDate: { gte: yearStart, lte: yearEnd }
                }
            });
            const usedDays = requests.reduce(
                (sum, lr) => sum + this.calcBusinessDays(new Date(lr.startDate), new Date(lr.endDate)), 0
            );
            return { typeId: type.id, typeName: type.name, maxDays: type.maxDays, usedDays, remainingDays: Math.max(0, type.maxDays - usedDays) };
        }));
    }

    // ─── Attendance Report ────────────────────────────────────────────────────

    async getAttendanceReport(params: { userId?: string; startDate: string; endDate: string }) {
        const start = this.toDateOnly(new Date(params.startDate));
        const end = this.toDateOnly(new Date(params.endDate));
        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
            throw new ApiError(400, 'Invalid attendance report date range');
        }
        const rangeDays = Math.floor((end.getTime() - start.getTime()) / 86_400_000) + 1;
        if (rangeDays > 366) throw new ApiError(400, 'Attendance reports are limited to 366 days');

        const userSelect = { id: true, firstName: true, lastName: true, email: true, staffId: true, role: true, status: true, joinedAt: true } as const;
        const [staff, logs, approvedLeaves, school] = await Promise.all([
            prisma.user.findMany({
                where: {
                    role: { in: [...this.staffRoles] as any },
                    archived: false,
                    status: 'ACTIVE',
                    ...(params.userId ? { id: params.userId } : {})
                },
                select: userSelect,
                orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }]
            }),
            prisma.staffAttendanceLog.findMany({
                where: {
                    date: { gte: start, lte: end },
                    ...(params.userId ? { userId: params.userId } : {})
                },
                include: {
                    user: { select: userSelect },
                    corrections: { orderBy: { createdAt: 'desc' }, take: 20 }
                }
            }),
            prisma.leaveRequest.findMany({
                where: {
                    status: 'APPROVED',
                    startDate: { lte: end },
                    endDate: { gte: start },
                    ...(params.userId ? { userId: params.userId } : {})
                },
                include: { leaveType: { select: { name: true } } }
            }),
            prisma.school.findFirst({
                where: { archived: false },
                orderBy: [{ active: 'desc' }, { updatedAt: 'desc' }],
                select: {
                    id: true, attendanceLockTime: true, staffWorkStartTime: true, staffWorkEndTime: true,
                    staffRequiredMinutes: true, staffPartialDayMinutes: true, staffWorkingDays: true
                }
            })
        ]);

        const requiredMinutes = school?.staffRequiredMinutes || 480;
        const partialDayMinutes = school?.staffPartialDayMinutes || 240;
        const workStartTime = school?.staffWorkStartTime || school?.attendanceLockTime || '07:30';
        const workEndTime = school?.staffWorkEndTime || '16:30';
        const workingDays = Array.isArray(school?.staffWorkingDays)
            ? (school.staffWorkingDays as number[]).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
            : [1, 2, 3, 4, 5];
        const [workStartHour, workStartMinute] = workStartTime.split(':').map(Number);
        const nairobiNowParts = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', hour12: false
        }).formatToParts(new Date());
        const nowPart = (type: string) => nairobiNowParts.find((part) => part.type === type)?.value || '';
        const todayKey = `${nowPart('year')}-${nowPart('month')}-${nowPart('day')}`;
        const currentNairobiMinutes = Number(nowPart('hour')) * 60 + Number(nowPart('minute'));
        const logByUserDate = new Map(logs.map((log) => [`${log.userId}:${this.toCalendarDateKey(log.date)}`, log]));
        const leaveByUserDate = new Map<string, any>();
        for (const leave of approvedLeaves) {
            const cursor = this.toDateOnly(leave.startDate);
            const leaveEnd = this.toDateOnly(leave.endDate);
            while (cursor <= leaveEnd) {
                leaveByUserDate.set(`${leave.userId}:${this.toCalendarDateKey(cursor)}`, leave);
                cursor.setDate(cursor.getDate() + 1);
            }
        }

        const getNairobiMinutes = (value?: Date | null) => {
            if (!value) return null;
            const parts = new Intl.DateTimeFormat('en-GB', {
                timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit', hour12: false
            }).formatToParts(new Date(value));
            const hour = Number(parts.find((part) => part.type === 'hour')?.value || 0);
            const minute = Number(parts.find((part) => part.type === 'minute')?.value || 0);
            return hour * 60 + minute;
        };

        const rows: any[] = [];
        for (const person of staff) {
            const cursor = new Date(start);
            while (cursor <= end) {
                const dateKey = this.toCalendarDateKey(cursor);
                const joinedDateKey = person.joinedAt ? this.toCalendarDateKey(person.joinedAt) : null;
                if (joinedDateKey && dateKey < joinedDateKey) {
                    cursor.setDate(cursor.getDate() + 1);
                    continue;
                }
                const key = `${person.id}:${dateKey}`;
                const log: any = logByUserDate.get(key);
                const leave: any = leaveByUserDate.get(key);
                const isWorkday = workingDays.includes(cursor.getDay());
                // Session-aware total — correctly excludes a mid-day errand gap when
                // the log has more than one clock-in/out segment.
                const workedMinutes = log ? this.resolveWorkedMinutesForLog(log) : 0;
                const arrivalMinutes = getNairobiMinutes(log?.clockInAt);
                const lateMinutes = arrivalMinutes === null ? 0 : Math.max(0, arrivalMinutes - (workStartHour * 60 + workStartMinute));
                const overtimeMinutes = Math.max(0, workedMinutes - requiredMinutes);
                const notDue = dateKey > todayKey
                    || (dateKey === todayKey && !log && !leave && currentNairobiMinutes < workStartHour * 60 + workStartMinute);

                let status = log?.status;
                if (!status) status = notDue ? 'NOT_DUE' : (leave ? 'ON_LEAVE' : (isWorkday ? 'ABSENT' : 'OFF_DUTY'));
                if (log?.status === 'PRESENT' && workedMinutes > 0 && workedMinutes < partialDayMinutes) status = 'PARTIAL';
                else if (log?.status === 'PRESENT' && lateMinutes > 0) status = 'LATE';

                rows.push({
                    ...(log || {}),
                    id: log?.id || `derived:${person.id}:${dateKey}`,
                    userId: person.id,
                    user: person,
                    date: new Date(cursor),
                    status,
                    workedMinutes,
                    lateMinutes,
                    overtimeMinutes,
                    missingClockOut: !!log?.clockInAt && !log?.clockOutAt,
                    expectedWorkday: isWorkday && !leave && !['HOLIDAY', 'OFF_DUTY', 'NOT_DUE'].includes(status),
                    leaveType: leave?.leaveType?.name || null,
                    derived: !log
                });
                cursor.setDate(cursor.getDate() + 1);
            }
        }

        rows.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
            || String(a.user?.lastName || '').localeCompare(String(b.user?.lastName || '')));
        const summaryByUser = staff.map((person) => {
            const userRows = rows.filter((row) => row.userId === person.id);
            const count = (statuses: string[]) => userRows.filter((row) => statuses.includes(row.status)).length;
            const expectedDays = userRows.filter((row) => row.expectedWorkday).length;
            const attendedDays = count(['PRESENT', 'LATE', 'PARTIAL']);
            return {
                user: person,
                expectedDays,
                attendedDays,
                absentDays: count(['ABSENT']),
                lateDays: count(['LATE']),
                partialDays: count(['PARTIAL']),
                leaveDays: count(['ON_LEAVE']),
                holidayDays: count(['HOLIDAY']),
                missingClockOuts: userRows.filter((row) => row.missingClockOut).length,
                workedMinutes: userRows.reduce((sum, row) => sum + row.workedMinutes, 0),
                lateMinutes: userRows.reduce((sum, row) => sum + row.lateMinutes, 0),
                overtimeMinutes: userRows.reduce((sum, row) => sum + row.overtimeMinutes, 0),
                attendanceRate: expectedDays ? Number(((attendedDays / expectedDays) * 100).toFixed(1)) : 100
            };
        });

        return {
            rows,
            summary: summaryByUser,
            totals: {
                staff: staff.length,
                expectedDays: summaryByUser.reduce((sum, item) => sum + item.expectedDays, 0),
                attendedDays: summaryByUser.reduce((sum, item) => sum + item.attendedDays, 0),
                absentDays: summaryByUser.reduce((sum, item) => sum + item.absentDays, 0),
                lateDays: summaryByUser.reduce((sum, item) => sum + item.lateDays, 0),
                leaveDays: summaryByUser.reduce((sum, item) => sum + item.leaveDays, 0),
                missingClockOuts: summaryByUser.reduce((sum, item) => sum + item.missingClockOuts, 0)
            },
            policy: { workStartTime, workEndTime, requiredMinutes, partialDayMinutes, workingDays }
        };
    }

    async markStaffAttendance(params: { userId: string; status: 'PRESENT' | 'ABSENT' | 'LATE' | 'ON_LEAVE' | 'OFF_DUTY' | 'HOLIDAY' | 'PARTIAL'; date?: string; markedBy: string; reason: string }) {
        const dateOnly = this.toDateOnly(params.date ? new Date(params.date) : new Date());
        const target = await prisma.user.findUnique({
            where: { id: params.userId },
            select: { id: true, role: true, archived: true, firstName: true, lastName: true, staffId: true }
        });
        if (!target || target.archived) throw new Error('Staff member not found');
        if (!(this.staffRoles as readonly string[]).includes(String(target.role))) {
            throw new Error('Attendance can only be marked for staff members');
        }

        const reason = params.reason.trim();
        const previous = await prisma.staffAttendanceLog.findUnique({
            where: { userId_date: { userId: params.userId, date: dateOnly } }
        });
        const schoolId = previous?.schoolId || (await this.resolveCurrentSchoolGeofenceContext())?.id || undefined;

        // Times (and therefore any errand `sessions` history) are only meaningless
        // once the day has no clock-in/out at all — the same statuses that already
        // null out clockInAt/clockOutAt below. For every other correction, the
        // existing metadata (sessions, lastClockOutReason, etc.) is preserved and
        // just has the correction info merged in, instead of being replaced.
        const clearsTimes = ['ABSENT', 'ON_LEAVE', 'OFF_DUTY', 'HOLIDAY'].includes(params.status);
        const previousMetadata = (previous?.metadata as Record<string, unknown> | null | undefined) || {};
        const correctionMetadata = { markedBy: params.markedBy, markedVia: 'dashboard-register', reason };
        const updateMetadata = clearsTimes ? correctionMetadata : { ...previousMetadata, ...correctionMetadata };

        return prisma.$transaction(async (tx) => {
            const attendance = await tx.staffAttendanceLog.upsert({
                where: { userId_date: { userId: params.userId, date: dateOnly } },
                update: {
                    status: params.status,
                    schoolId,
                    clockInAt: clearsTimes ? null : previous?.clockInAt,
                    clockOutAt: clearsTimes ? null : previous?.clockOutAt,
                    source: 'admin-register',
                    markedBy: params.markedBy,
                    markingReason: reason,
                    correctedAt: new Date(),
                    metadata: updateMetadata as any
                },
                create: {
                    userId: params.userId,
                    schoolId,
                    date: dateOnly,
                    status: params.status,
                    clockInAt: null,
                    clockOutAt: null,
                    source: 'admin-register',
                    markedBy: params.markedBy,
                    markingReason: reason,
                    correctedAt: new Date(),
                    metadata: { markedBy: params.markedBy, markedVia: 'dashboard-register', reason } as any
                }
            });

            await tx.staffAttendanceCorrection.create({
                data: {
                    attendanceId: attendance.id,
                    userId: params.userId,
                    date: dateOnly,
                    previousStatus: previous?.status,
                    newStatus: params.status,
                    previousClockInAt: previous?.clockInAt,
                    previousClockOutAt: previous?.clockOutAt,
                    newClockInAt: attendance.clockInAt,
                    newClockOutAt: attendance.clockOutAt,
                    reason,
                    correctedBy: params.markedBy
                }
            });

            return attendance;
        });
    }

    // ─── Real-time clock-in/out event emission ────────────────────────────────

    /**
     * Emits a Socket.io event to the school's attendance room and sends push
     * notifications to all admin/head-teacher users so they see the activity
     * in real time — both on the live feed and as a floating toast on desktop.
     */
    private async emitClockEvent(params: {
        eventType: 'CLOCK_IN' | 'CLOCK_OUT';
        userId: string;
        schoolId: string | null;
        clockInAt: Date | null;
        clockOutAt: Date | null;
        isLate: boolean;
        lateMinutes: number;
        workedMinutes: number;
        // Display-only override for CLOCK_IN: the actual moment this event
        // happened. Falls back to clockInAt when omitted. Lateness (isLate /
        // lateMinutes) is computed by the caller from the frozen clockInAt and is
        // untouched by this — only the displayed time/sort position move.
        eventTimestamp?: Date;
    }) {
        try {
            // 1. Fetch the staff member's display info
            const person = await prisma.user.findUnique({
                where: { id: params.userId },
                select: { id: true, firstName: true, lastName: true, role: true, profilePicture: true }
            });
            if (!person) return;

            const fullName   = [person.firstName, person.lastName].filter(Boolean).join(' ') || 'Staff';
            const role       = String(person.role || '').replace(/_/g, ' ');
            const displayClockInAt = params.eventTimestamp || params.clockInAt;
            const timeStr    = params.eventType === 'CLOCK_IN'
                ? (displayClockInAt ? new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Africa/Nairobi' }).format(new Date(displayClockInAt)) : '')
                : (params.clockOutAt ? new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Africa/Nairobi' }).format(new Date(params.clockOutAt)) : '');

            const payload = {
                eventType:    params.eventType,
                userId:       params.userId,
                fullName,
                role,
                profilePicture: person.profilePicture || null,
                clockInAt:    params.eventType === 'CLOCK_IN' ? displayClockInAt : params.clockInAt,
                clockOutAt:   params.clockOutAt,
                isLate:       params.isLate,
                lateMinutes:  params.lateMinutes,
                workedMinutes: params.workedMinutes,
                timestamp:    new Date(),
            };

            // Broadcast inside this school's isolated Socket.IO deployment.
            try {
                const io = getIO();
                io.to('attendance:school').emit('hr:clock_event', payload);
            } catch {
                // Socket not ready — non-fatal
            }

            // 3. Push notification to admins / head teachers
            const isClockin = params.eventType === 'CLOCK_IN';
            const statusTag  = isClockin
                ? (params.isLate ? `⚠️ Late — ${params.lateMinutes} min` : '✅ On time')
                : `🏁 Out — ${Math.floor(params.workedMinutes / 60)}h ${params.workedMinutes % 60}m worked`;

            const notifTitle   = isClockin ? '🏫 Staff clocked in' : '🏫 Staff clocked out';
            const notifMessage = `${fullName} (${role}) clocked ${isClockin ? 'in' : 'out'} at ${timeStr}. ${statusTag}`;

            // The notification row is PERSISTED, one per recipient, forever. The
            // socket payload above carries the staff member's profile picture as
            // a base64 data URI (multi-MB for a phone photo) and must NOT be
            // copied into metadata: 537 such rows grew user_notifications to
            // 1.75 GB, ~528 KB per row, for 70-character messages. The bell UI
            // never reads profilePicture from metadata — only the live socket
            // toast does — so drop it here and keep the write small.
            const { profilePicture: _pic, ...notificationMeta } = payload;

            NotificationService.notifyRoles(
                ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'],
                {
                    title:       notifTitle,
                    message:     notifMessage,
                    type:        params.isLate ? NotificationType.WARNING : NotificationType.INFO,
                    showAsPopup: true,
                    link:        '/app#/app#hr-attendance',
                    metadata:    { ...notificationMeta, source: 'clock_event' }
                }
            ).catch(() => { /* non-critical */ });

        } catch (err: any) {
            logger.warn({ err }, '[HR] emitClockEvent failed (non-fatal)');
        }
    }

    /**
     * Emits an immediate admin alert when a presence ping lands outside the
     * school geofence for a staff member who is currently clocked in.
     * Mirrors emitClockEvent's delivery shape (socket room + push
     * notification) but is a distinct event type since it isn't a clock
     * action at all.
     */
    private async emitPresenceExitEvent(params: {
        userId: string;
        schoolId: string | null;
        distanceMeters: number;
        timestamp: Date;
    }) {
        try {
            const person = await prisma.user.findUnique({
                where: { id: params.userId },
                select: { id: true, firstName: true, lastName: true, role: true, profilePicture: true }
            });
            if (!person) return;

            const fullName = [person.firstName, person.lastName].filter(Boolean).join(' ') || 'Staff';
            const role     = String(person.role || '').replace(/_/g, ' ');
            const roundedDistance = Math.round(params.distanceMeters);
            const timeStr  = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Africa/Nairobi' }).format(new Date(params.timestamp));

            const payload = {
                eventType:      'PRESENCE_EXIT',
                userId:         params.userId,
                fullName,
                role,
                profilePicture: person.profilePicture || null,
                distanceMeters: roundedDistance,
                timestamp:      params.timestamp,
            };

            try {
                const io = getIO();
                io.to('attendance:school').emit('hr:presence_exit', payload);
            } catch {
                // Socket not ready — non-fatal
            }

            // Same reasoning as emitClockEvent: never persist the base64 profile
            // picture into a notification row. See the comment there.
            const { profilePicture: _pic, ...notificationMeta } = payload;

            NotificationService.notifyRoles(
                ['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER'],
                {
                    title:       '📍 Staff left school area',
                    message:     `${fullName} (${role}) is clocked in but is now ${roundedDistance}m from the school (last seen ${timeStr}).`,
                    type:        NotificationType.WARNING,
                    showAsPopup: true,
                    link:        '/app#/app#hr-attendance',
                    metadata:    { ...notificationMeta, source: 'presence_exit' }
                }
            ).catch(() => { /* non-critical */ });

        } catch (err: any) {
            logger.warn({ err }, '[HR] emitPresenceExitEvent failed (non-fatal)');
        }
    }

    // ─── Live attendance feed ─────────────────────────────────────────────────

    /**
     * Returns today's clock-in/out activity ordered by most-recent first,
     * enriched with isLate and lateMinutes so the live feed can render status.
     */
    async getLiveFeed() {
        const school = await prisma.school.findFirst({
            where: { archived: false },
            orderBy: [{ active: 'desc' }, { updatedAt: 'desc' }],
            select: { staffWorkStartTime: true, attendanceLockTime: true }
        });

        const workStartTime = school?.staffWorkStartTime || school?.attendanceLockTime || '07:30';
        const [workStartHour, workStartMinute] = workStartTime.split(':').map(Number);

        const today = this.toDateOnly(new Date());

        const logs = await prisma.staffAttendanceLog.findMany({
            where: {
                date: today,
                clockInAt: { not: null }
            },
            include: {
                user: {
                    select: {
                        id: true, firstName: true, lastName: true,
                        role: true, profilePicture: true, staffId: true
                    }
                }
            },
            orderBy: { clockInAt: 'desc' }
        });

        const getNairobiMinutes = (value: Date | null | undefined): number | null => {
            if (!value) return null;
            const parts = new Intl.DateTimeFormat('en-GB', {
                timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit', hour12: false
            }).formatToParts(new Date(value));
            const hour   = Number(parts.find(p => p.type === 'hour')?.value   || 0);
            const minute = Number(parts.find(p => p.type === 'minute')?.value || 0);
            return hour * 60 + minute;
        };

        return logs.map(log => {
            const arrivalMinutes = getNairobiMinutes(log.clockInAt);
            const lateMinutes = arrivalMinutes === null
                ? 0
                : Math.max(0, arrivalMinutes - (workStartHour * 60 + workStartMinute));
            const workedMinutes = this.resolveWorkedMinutesForLog(log);
            return {
                id:           log.id,
                userId:       log.userId,
                fullName:     [log.user.firstName, log.user.lastName].filter(Boolean).join(' ') || 'Staff',
                role:         String(log.user.role || '').replace(/_/g, ' '),
                profilePicture: (log.user as any).profilePicture || null,
                staffId:      (log.user as any).staffId || null,
                clockInAt:    log.clockInAt,
                clockOutAt:   log.clockOutAt,
                status:       log.status,
                isLate:       lateMinutes > 0,
                lateMinutes,
                workedMinutes,
            };
        });
    }

    // ─── Business days in a calendar month ───────────────────────────────────

    calcBusinessDaysInMonth(month: number, year: number): number {
        return this.calcBusinessDays(
            new Date(year, month - 1, 1),
            new Date(year, month, 0)   // last day of month
        );
    }

    // ─── Performance ──────────────────────────────────────────────────────────

    async getPerformanceReviews(userId?: string) {
        return prisma.performanceReview.findMany({
            where: { userId: userId || undefined },
            include: {
                user: { select: { firstName: true, lastName: true, role: true, staffId: true } },
                reviewer: { select: { firstName: true, lastName: true } }
            },
            orderBy: { reviewDate: 'desc' }
        });
    }

    async createPerformanceReview(data: any) {
        return prisma.performanceReview.create({
            data: {
                userId: data.userId,
                reviewerId: data.reviewerId,
                reviewDate: new Date(data.reviewDate || new Date()),
                periodStart: new Date(data.periodStart),
                periodEnd: new Date(data.periodEnd),
                technicalRating: data.technicalRating,
                behavioralRating: data.behavioralRating,
                collaborationRating: data.collaborationRating,
                overallRating: data.overallRating,
                comments: data.comments,
                goals: data.goals || [],
                status: data.status || 'COMPLETED'
            },
            include: {
                user: { select: { firstName: true, lastName: true, phone: true, email: true } },
                reviewer: { select: { firstName: true, lastName: true } }
            }
        });
    }

    async updatePerformanceReview(id: string, data: any) {
        return prisma.performanceReview.update({
            where: { id },
            data: {
                technicalRating: data.technicalRating,
                behavioralRating: data.behavioralRating,
                collaborationRating: data.collaborationRating,
                overallRating: data.overallRating,
                comments: data.comments,
                goals: data.goals,
                status: data.status
            },
            include: {
                user: { select: { firstName: true, lastName: true, phone: true, email: true } },
                reviewer: { select: { firstName: true, lastName: true } }
            }
        });
    }
}

export const hrService = new HRService();
