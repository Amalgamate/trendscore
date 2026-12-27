import { jest, describe, it, expect } from '@jest/globals';

jest.mock('../../src/utils/logger', () => ({
    __esModule: true,
    default: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

process.env.MPESA_CALLBACK_SECRET = 'test-callback-secret';

import { verifyDarajaCallback } from '../../src/middleware/daraja-verify.middleware';
import { verifyDarajaIP } from '../../src/middleware/daraja-ip-allowlist.middleware';
import { getCallbackToken, redactCallbackToken } from '../../src/utils/mpesa-callback-token';

const run = (middleware: any, req: any) => {
    const res: any = { json: jest.fn(), status: jest.fn().mockReturnThis() };
    const next = jest.fn();
    middleware(req, res, next);
    return { res, next };
};

describe('Daraja callback protection (finance checklist 1.1)', () => {
    it('accepts the right URL token', () => {
        expect(run(verifyDarajaCallback, { params: { token: getCallbackToken() } }).next).toHaveBeenCalled();
    });

    it.each([undefined, '', 'forged', 'f'.repeat(32)])('refuses token %p', (token) => {
        const { res, next } = run(verifyDarajaCallback, { params: { token } });
        expect(next).not.toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(401);
    });

    it('ignores a forged X-Forwarded-For in production', () => {
        const previous = process.env.NODE_ENV;
        process.env.NODE_ENV = 'production';
        try {
            const forged = run(verifyDarajaIP, { ip: '41.90.1.1', headers: { 'x-forwarded-for': '196.201.214.200' } });
            expect(forged.res.status).toHaveBeenCalledWith(403);
            expect(run(verifyDarajaIP, { ip: '::ffff:196.201.214.200', headers: {} }).next).toHaveBeenCalled();
        } finally {
            process.env.NODE_ENV = previous;
        }
    });

    it('keeps the token out of logged URLs', () => {
        expect(redactCallbackToken(`/api/mpesa/c2b/confirmation/${getCallbackToken()}`))
            .toBe('/api/mpesa/c2b/confirmation/[token]');
    });
});
