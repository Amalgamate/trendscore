import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import logger from '../utils/logger';
import { getCallbackToken } from '../utils/mpesa-callback-token';

/**
 * Daraja callback verification.
 *
 * Safaricom posts callbacks as unsigned JSON, so authenticity rests on the
 * secret token at the end of the callback URL (see utils/mpesa-callback-token),
 * together with the IP allowlist. Fails closed in every environment.
 */
export const verifyDarajaCallback = (req: Request, res: Response, next: NextFunction): void => {
    let expected: Buffer;
    try {
        expected = Buffer.from(getCallbackToken());
    } catch (error: any) {
        logger.error('[DarajaVerify] Callback token is not configured:', error?.message);
        res.status(401).json({ error: 'Callback verification not configured' });
        return;
    }

    const provided = Buffer.from(String(req.params?.token || ''));
    if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
        logger.warn('[DarajaVerify] Missing or wrong callback token — rejecting callback');
        res.status(401).json({ error: 'Invalid callback token' });
        return;
    }

    next();
};
