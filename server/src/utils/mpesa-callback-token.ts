import crypto from 'crypto';

/**
 * Daraja does not sign its callbacks, so each callback URL we hand to Safaricom
 * ends in a secret token that only this deployment can produce.
 * Changing the secret means C2B URLs must be registered again.
 */
export function getCallbackToken(): string {
    const secret = process.env.MPESA_CALLBACK_SECRET || process.env.JWT_SECRET;
    if (!secret) throw new Error('Set MPESA_CALLBACK_SECRET or JWT_SECRET before using M-Pesa callbacks.');
    return crypto.createHmac('sha256', secret).update('mpesa-callback').digest('hex').slice(0, 32);
}

export function withCallbackToken(url: string): string {
    return `${url.replace(/\/+$/, '')}/${getCallbackToken()}`;
}

/** Keeps the token out of request logs. */
export function redactCallbackToken(url: string): string {
    return url.replace(/(\/mpesa\/(?:callback|c2b\/confirmation|c2b\/validation|b2c\/result|b2c\/timeout)\/)[^/?]+/, '$1[token]');
}
