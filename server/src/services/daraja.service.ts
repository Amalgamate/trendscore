import axios from 'axios';
import crypto from 'crypto';
import prisma from '../config/database';
import { MpesaStatus, MpesaTransactionType, Prisma } from '@prisma/client';
import { PRODUCT_NAME } from '../config/productIdentity';
import logger from '../utils/logger';
import { decrypt } from '../utils/encryption.util';
import { withCallbackToken } from '../utils/mpesa-callback-token';

type DarajaConfig = {
    consumerKey: string;
    consumerSecret: string;
    shortCode: string;
    passKey: string;
    sandbox: boolean;
    callbackUrl: string;
};

class DarajaService {
    private sandboxUrl = 'https://sandbox.safaricom.co.ke';
    private liveUrl = 'https://api.safaricom.co.ke';

    // Legacy environment configuration remains only for B2C payouts, whose
    // school-specific credentials have not yet been added to the settings UI.
    private get environmentConfig(): DarajaConfig {
        return {
            consumerKey: process.env.MPESA_CONSUMER_KEY || '',
            consumerSecret: process.env.MPESA_CONSUMER_SECRET || '',
            shortCode: process.env.MPESA_SHORTCODE || '174379',
            passKey: process.env.MPESA_PASSKEY || 'bfb279f9aa9bdbcf158e97dd71a467cd2e0c893059b10f78e6b72ada1ed2c919',
            sandbox: process.env.NODE_ENV !== 'production',
            callbackUrl: process.env.MPESA_CALLBACK_URL || 'https://zawadi.trendscore.co.ke/api/mpesa/callback',
        };
    }

    private get shortCode() {
        return process.env.MPESA_SHORTCODE || '174379';
    }

    /**
     * Each school deployment has its own CommunicationConfig row. Resolve the
     * credentials from that database on every operation so sandbox credentials
     * and shortcodes never bleed between schools or fall back to a shared live
     * environment configuration.
     */
    async getSchoolConfig(): Promise<DarajaConfig> {
        const saved = await prisma.communicationConfig.findFirst();
        if (!saved || !saved.mpesaEnabled) {
            throw new Error('M-Pesa is not enabled for this school.');
        }

        const consumerKey = saved.mpesaPublicKey ? this.decryptStoredCredential(saved.mpesaPublicKey).trim() : '';
        const shortCode = String(saved.mpesaBusinessNo || '').trim();
        const consumerSecret = saved.mpesaSecretKey ? decrypt(saved.mpesaSecretKey).trim() : '';
        const passKey = saved.mpesaPasskey ? decrypt(saved.mpesaPasskey).trim() : '';
        if (!consumerKey || !consumerSecret || !shortCode || !passKey) {
            throw new Error('Complete the school Daraja shortcode, consumer key, consumer secret, and passkey before starting payments.');
        }

        return {
            consumerKey,
            consumerSecret,
            shortCode,
            passKey,
            sandbox: saved.mpesaSandbox,
            callbackUrl: process.env.MPESA_CALLBACK_URL || 'https://zawadi.trendscore.co.ke/api/mpesa/callback',
        };
    }

    private baseUrl(config: DarajaConfig) {
        return config.sandbox ? this.sandboxUrl : this.liveUrl;
    }

    private decryptStoredCredential(value: string): string {
        // Consumer keys were stored as plaintext in older deployments; new
        // values are encrypted. Support the legacy format during migration.
        return value.split(':').length === 3 ? decrypt(value) : value;
    }

    // B2C — organisation shortcode that initiates the payout (may differ from
    // the C2B collection shortcode). Falls back to the same shortcode.
    private get b2cShortCode() {
        return process.env.MPESA_B2C_SHORTCODE || this.shortCode;
    }

    private get b2cInitiatorName() {
        return process.env.MPESA_B2C_INITIATOR_NAME || '';
    }

    private get b2cSecurityCredential() {
        return process.env.MPESA_B2C_SECURITY_CREDENTIAL || '';
    }

    private get passKey() {
        return process.env.MPESA_PASSKEY || 'bfb279f9aa9bdbcf158e97dd71a467cd2e0c893059b10f78e6b72ada1ed2c919';
    }

    private get callbackUrl() {
        return process.env.MPESA_CALLBACK_URL || 'https://zawadi.trendscore.co.ke/api/mpesa/callback';
    }

    // B2C result + timeout URLs — these differ from the STK callback URL.
    // Daraja posts the B2C result to the ResultURL and a timeout notification
    // to the QueueTimeOutURL.
    private get b2cResultUrl() {
        return process.env.MPESA_B2C_RESULT_URL || 'https://zawadi.trendscore.co.ke/api/mpesa/b2c/result';
    }

    private get b2cTimeoutUrl() {
        return process.env.MPESA_B2C_TIMEOUT_URL || 'https://zawadi.trendscore.co.ke/api/mpesa/b2c/timeout';
    }

    // C2B confirmation + validation URLs. Daraja posts C2B (paybill/till)
    // transactions to the ConfirmationURL for completed payments and the
    // ValidationURL for real-time account reference validation.
    private get c2bConfirmationUrl() {
        return process.env.MPESA_C2B_CONFIRMATION_URL || 'https://zawadi.trendscore.co.ke/api/mpesa/c2b/confirmation';
    }

    private get c2bValidationUrl() {
        return process.env.MPESA_C2B_VALIDATION_URL || 'https://zawadi.trendscore.co.ke/api/mpesa/c2b/validation';
    }

    async getAccessToken(config: DarajaConfig = this.environmentConfig) {
        const auth = Buffer.from(`${config.consumerKey}:${config.consumerSecret}`).toString('base64');
        try {
            const response = await axios.get(`${this.baseUrl(config)}/oauth/v1/generate?grant_type=client_credentials`, {
                headers: {
                    Authorization: `Basic ${auth}`
                }
            });
            return response.data.access_token;
        } catch (error: any) {
            logger.error('[Daraja] Access Token Error:', error.response?.data || error.message);
            throw new Error('Failed to authenticate with M-Pesa Daraja API');
        }
    }

    /** Validate the saved school credentials against the selected Daraja
     * environment. This only requests an OAuth token; it never initiates a
     * payment or registers callback URLs.
     */
    async testSchoolConnection(sandbox: boolean): Promise<{ success: boolean; message: string }> {
        const saved = await prisma.communicationConfig.findFirst();
        if (!saved) return { success: false, message: 'Payment settings have not been saved for this school.' };

        const consumerKey = saved.mpesaPublicKey ? this.decryptStoredCredential(saved.mpesaPublicKey).trim() : '';
        const consumerSecret = saved.mpesaSecretKey ? decrypt(saved.mpesaSecretKey).trim() : '';
        const shortcode = String(saved.mpesaBusinessNo || '').trim();
        if (!consumerKey || !consumerSecret || !shortcode) {
            return { success: false, message: 'Save the consumer key, consumer secret, and business shortcode first.' };
        }

        const config: DarajaConfig = {
            consumerKey,
            consumerSecret,
            shortCode: shortcode,
            passKey: saved.mpesaPasskey ? decrypt(saved.mpesaPasskey).trim() : '',
            sandbox,
            callbackUrl: process.env.MPESA_CALLBACK_URL || 'https://zawadi.trendscore.co.ke/api/mpesa/callback',
        };

        try {
            await this.getAccessToken(config);
            const savedEnvironmentMatches = Boolean(saved.mpesaSandbox) === sandbox;
            return {
                success: true,
                message: savedEnvironmentMatches
                    ? `Daraja ${sandbox ? 'Sandbox' : 'Live'} credentials authenticated successfully.`
                    : `Daraja ${sandbox ? 'Sandbox' : 'Live'} credentials authenticated. The saved gateway mode is currently ${saved.mpesaSandbox ? 'Sandbox' : 'Live'}; save settings to switch it.`,
            };
        } catch {
            return {
                success: false,
                message: `Daraja ${sandbox ? 'Sandbox' : 'Live'} authentication failed. Check that the credentials belong to this environment.`,
            };
        }
    }

    async initiateStkPush(params: {
        phoneNumber: string;
        amount: number;
        studentId?: string;
        invoiceId?: string;
        metadata?: Prisma.InputJsonValue;
    }) {
        const config = await this.getSchoolConfig();
        const token = await this.getAccessToken(config);
        const timestamp = new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14);
        const password = Buffer.from(`${config.shortCode}${config.passKey}${timestamp}`).toString('base64');

        let phone = params.phoneNumber.replace('+', '');
        if (phone.startsWith('0')) phone = '254' + phone.slice(1);
        if (!phone.startsWith('254')) phone = '254' + phone;

        // ── AccountReference: admission number when a learner is linked ───────
        // Parents paying via STK push should see the child's admission number
        // on the M-Pesa prompt. When organic paybill payments come in, the
        // same admission number is used as the AccountReference — so this
        // ensures STK-initiated and organic payments use the same identifier
        // and can both be auto-matched.
        let accountReference = PRODUCT_NAME;
        if (params.studentId) {
            try {
                const learner = await prisma.learner.findUnique({
                    where: { id: params.studentId },
                    select: { admissionNumber: true },
                });
                if (learner?.admissionNumber) {
                    // Daraja AccountReference max 12 chars — trim if needed
                    accountReference = learner.admissionNumber.slice(0, 12);
                }
            } catch {
                // Fall back to product name if learner lookup fails
            }
        }

        const payload = {
            BusinessShortCode: config.shortCode,
            Password: password,
            Timestamp: timestamp,
            TransactionType: 'CustomerPayBillOnline',
            Amount: Math.round(params.amount),
            PartyA: phone,
            PartyB: config.shortCode,
            PhoneNumber: phone,
            CallBackURL: withCallbackToken(config.callbackUrl),
            AccountReference: accountReference,
            TransactionDesc: 'Fee Payment'
        };

        try {
            const response = await axios.post(`${this.baseUrl(config)}/mpesa/stkpush/v1/processrequest`, payload, {
                headers: {
                    Authorization: `Bearer ${token}`
                }
            });

            await prisma.mpesaTransaction.create({
                data: {
                    type: MpesaTransactionType.COLLECTION,
                    merchantRequestId: response.data.MerchantRequestID,
                    checkoutRequestId: response.data.CheckoutRequestID,
                    amount: params.amount,
                    phoneNumber: phone,
                    status: 'PENDING',
                    studentId: params.studentId,
                    invoiceId: params.invoiceId,
                    metadata: params.metadata,
                }
            });

            return {
                success: true,
                message: response.data.CustomerMessage,
                checkoutRequestId: response.data.CheckoutRequestID
            };
        } catch (error: any) {
            logger.error('[Daraja] STK Push Error:', error.response?.data || error.message);
            return {
                success: false,
                message: error.response?.data?.errorMessage || 'Failed to initiate STK Push',
                error: error.response?.data
            };
        }
    }

    async queryStkStatus(checkoutRequestId: string) {
        const config = await this.getSchoolConfig();
        const token = await this.getAccessToken(config);
        const timestamp = new Date().toISOString().replace(/[-:T.]/g, '').slice(0, 14);
        const password = Buffer.from(`${config.shortCode}${config.passKey}${timestamp}`).toString('base64');

        const payload = {
            BusinessShortCode: config.shortCode,
            Password: password,
            Timestamp: timestamp,
            CheckoutRequestID: checkoutRequestId
        };

        try {
            const response = await axios.post(`${this.baseUrl(config)}/mpesa/stkpush/v1/query`, payload, {
                headers: {
                    Authorization: `Bearer ${token}`
                }
            });
            return response.data;
        } catch (error: any) {
            const data = error.response?.data;
            // While the customer has not yet acted on the prompt, Daraja answers the
            // status query with an HTTP error saying the request is still being
            // processed. That is a pending state, not a failed query.
            if (data?.errorCode === '500.001.1001' && /being processed/i.test(String(data?.errorMessage || ''))) {
                return { ResultCode: 'PENDING', ResultDesc: String(data.errorMessage) };
            }
            logger.error('[Daraja] Query Error:', data || error.message);
            throw new Error('Failed to query M-Pesa transaction status');
        }
    }

    // ─── B2C Payout ──────────────────────────────────────────────────────────
    /**
     * Initiate a Business-to-Customer (B2C) disbursement via Daraja.
     *
     * Used for:
     *  - Salary payouts (payroll disbursement)
     *  - Refund returns (when a refund is approved, the money is sent back to
     *    the parent's M-Pesa account via B2C)
     *
     * Requires the following env vars:
     *  - MPESA_B2C_INITIATOR_NAME: the organisation's Daraja B2C initiator name
     *  - MPESA_B2C_SECURITY_CREDENTIAL: encrypted security credential from Daraja portal
     *  - MPESA_B2C_SHORTCODE: the B2C organisation shortcode (falls back to MPESA_SHORTCODE)
     *
     * CommandID determines the transaction type:
     *  - 'SalaryPayment' for payroll
     *  - 'BusinessPayment' for general B2C
     *  - 'PromotionPayment' for promotional disbursements
     *
     * The result arrives asynchronously at the B2C ResultURL. The caller should
     * store the ConversationID to match the result to the originating request.
     */
    async initiateB2cPayout(params: {
        phoneNumber: string;
        amount: number;
        occasion?: string;          // Short description (e.g. "Salary Jan 2027" or "Refund INV-001")
        commandId?: string;         // 'SalaryPayment' | 'BusinessPayment' | 'PromotionPayment'
        originatorConversationId?: string; // Caller's tracking ID (stored in metadata)
    }): Promise<{
        success: boolean;
        conversationId?: string;
        originatorConversationId?: string;
        message?: string;
        error?: any;
    }> {
        const initiatorName = this.b2cInitiatorName;
        const securityCredential = this.b2cSecurityCredential;

        if (!initiatorName || !securityCredential) {
            const msg = 'Daraja B2C is not configured. Set MPESA_B2C_INITIATOR_NAME and MPESA_B2C_SECURITY_CREDENTIAL.';
            logger.warn(`[DarajaB2C] ${msg}`);
            // Nothing was sent, so report it as a definite rejection.
            return { success: false, message: msg, error: 'B2C_NOT_CONFIGURED' };
        }

        const token = await this.getAccessToken();

        let phone = params.phoneNumber.replace('+', '');
        if (phone.startsWith('0')) phone = '254' + phone.slice(1);
        if (!phone.startsWith('254')) phone = '254' + phone;

        const originatorConvId = params.originatorConversationId || crypto.randomUUID();

        const payload = {
            InitiatorName: initiatorName,
            SecurityCredential: securityCredential,
            CommandID: params.commandId || 'BusinessPayment',
            Amount: Math.round(params.amount),
            PartyA: this.b2cShortCode,
            PartyB: phone,
            Remarks: params.occasion || 'B2C Disbursement',
            AccountReference: originatorConvId.slice(0, 12),
            QueueTimeOutURL: withCallbackToken(this.b2cTimeoutUrl),
            ResultURL: withCallbackToken(this.b2cResultUrl),
            Occasion: params.occasion || 'B2C Disbursement',
            OriginatorConversationID: originatorConvId,
        };

        try {
            const response = await axios.post(`${this.baseUrl(this.environmentConfig)}/mpesa/b2c/v1/paymentrequest`, payload, {
                headers: {
                    Authorization: `Bearer ${token}`
                },
                timeout: 30_000
            });

            const data = response.data;

            // Daraja returns ConversationID and OriginatorConversationID
            // The actual result arrives at the ResultURL asynchronously
            return {
                success: true,
                conversationId: data.ConversationID,
                originatorConversationId: data.OriginatorConversationID || originatorConvId,
                message: data.ResponseDescription || 'B2C request accepted',
            };
        } catch (error: any) {
            logger.error('[DarajaB2C] Error:', error.response?.data || error.message);
            return {
                success: false,
                message: error.response?.data?.errorMessage || 'Failed to initiate B2C payout',
                // Only a 4xx is a definite rejection. A timeout or 5xx leaves the
                // outcome unknown, so `error` stays empty and the payout is held.
                error: error.response?.status >= 400 && error.response?.status < 500
                    ? error.response.data || error.response.status
                    : undefined,
            };
        }
    }

    // ─── C2B URL Registration ────────────────────────────────────────────────
    /**
     * Register C2B confirmation and validation URLs with Daraja.
     *
     * This is a one-time setup call (per shortcode) that tells Daraja where to
     * post organic paybill/till payments. After registration, Daraja sends:
     *  - ValidationURL: real-time validation of the AccountReference (can accept
     *    or reject the payment based on whether the admission number exists)
     *  - ConfirmationURL: the completed payment notification (contains amount,
     *    receipt, MSISDN, and the AccountReference used)
     *
     * This should be called once during deployment or when the callback URLs change.
     */
    async registerC2bUrls(): Promise<{ success: boolean; message: string }> {
        const config = await this.getSchoolConfig();
        const token = await this.getAccessToken(config);

        const payload = {
            ShortCode: config.shortCode,
            ResponseType: 'Completed', // Accept all payments — validation can still reject
            ConfirmationURL: withCallbackToken(this.c2bConfirmationUrl),
            ValidationURL: withCallbackToken(this.c2bValidationUrl),
        };

        try {
            const response = await axios.post(`${this.baseUrl(config)}/mpesa/c2b/v1/registerurl`, payload, {
                headers: {
                    Authorization: `Bearer ${token}`
                }
            });

            logger.info('[DarajaC2B] URLs registered:', response.data?.ResponseDescription);
            return {
                success: true,
                message: response.data?.ResponseDescription || 'C2B URLs registered',
            };
        } catch (error: any) {
            logger.error('[DarajaC2B] Registration Error:', error.response?.data || error.message);
            return {
                success: false,
                message: error.response?.data?.errorMessage || 'Failed to register C2B URLs',
            };
        }
    }
}

export const darajaService = new DarajaService();
