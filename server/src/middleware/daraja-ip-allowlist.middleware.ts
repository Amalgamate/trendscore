import { Request, Response, NextFunction } from 'express';
import logger from '../utils/logger';

/**
 * Safaricom Daraja IP allowlist, a second check beside the callback URL token.
 *
 * The client address comes from req.ip, which only honours X-Forwarded-For for
 * the number of proxies set in TRUST_PROXY_HOPS. Reading that header directly
 * would let any caller claim to be Safaricom.
 *
 * Override the ranges with MPESA_ALLOWED_IPS (comma-separated). The defaults
 * are the ranges commonly published by integrators; confirm with Safaricom.
 * Outside production nothing is blocked.
 */
const SAFARICOM_IP_RANGES: string[] = [
    '196.201.212.0/24',
    '196.201.213.0/24',
    '196.201.214.0/24',
];

function ipToInt(ip: string): number {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some(p => isNaN(p) || p < 0 || p > 255)) return -1;
    return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

function isIPInRanges(ip: string, ranges: string[]): boolean {
    return ranges.some((range) => {
        const [network, prefixStr] = range.split('/');
        if (prefixStr === undefined) return ip === network;
        const prefix = parseInt(prefixStr, 10);
        const ipInt = ipToInt(ip);
        const networkInt = ipToInt(network);
        if (ipInt < 0 || networkInt < 0) return false;
        const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
        return (ipInt & mask) >>> 0 === (networkInt & mask) >>> 0;
    });
}

export const verifyDarajaIP = (req: Request, res: Response, next: NextFunction): void => {
    const clientIP = String(req.ip || '').replace(/^::ffff:/, '');
    const configured = process.env.MPESA_ALLOWED_IPS;
    const allowed = configured
        ? configured.split(',').map(ip => ip.trim()).filter(Boolean)
        : SAFARICOM_IP_RANGES;

    if (isIPInRanges(clientIP, allowed)) {
        next();
        return;
    }

    if (process.env.NODE_ENV === 'production') {
        logger.warn(`[DarajaIP] Rejected callback from unrecognised IP: ${clientIP} (check TRUST_PROXY_HOPS)`);
        res.status(403).json({ error: 'Callback source IP not allowed' });
        return;
    }

    logger.warn(`[DarajaIP] Non-production: allowed callback from unrecognised IP: ${clientIP}`);
    next();
};
