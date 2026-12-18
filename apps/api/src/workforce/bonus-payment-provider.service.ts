import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import * as crypto from 'crypto';

export type PaymentProviderKind = 'stripe' | 'razorpay' | 'unconfigured';

export interface PaymentProviderStatus {
  configured: boolean;
  provider: PaymentProviderKind;
  mode: 'live' | 'test' | 'unconfigured';
  webhookConfigured: boolean;
  details: string;
}

export interface CreateBatchCheckoutInput {
  batchId: string;
  organizationId: string;
  currency: string;
  categoryLabel: string;
  reason?: string | null;
  idempotencyKey: string;
  successUrl: string;
  cancelUrl: string;
  items: Array<{
    transactionId: string;
    transactionCode: string;
    employeeName: string;
    employeeEmail: string;
    amountCents: number;
  }>;
}

export interface CreatedProviderCheckout {
  provider: 'stripe' | 'razorpay';
  providerSessionId: string;
  providerPaymentIntentId: string | null;
  checkoutUrl: string;
  providerStatus: string;
  raw: Record<string, unknown>;
}

export interface VerifiedProviderCheckout {
  provider: 'stripe' | 'razorpay';
  providerSessionId: string;
  paid: boolean;
  failed: boolean;
  providerTransactionId: string | null;
  providerStatus: string;
  failureReason: string | null;
  raw: Record<string, unknown>;
}

@Injectable()
export class BonusPaymentProviderService {
  private readonly logger = new Logger(BonusPaymentProviderService.name);

  getStatus(): PaymentProviderStatus {
    const preferred = (process.env.PAYMENT_PROVIDER ?? '').trim().toLowerCase();
    const stripeKey = (process.env.STRIPE_SECRET_KEY ?? '').trim();
    const stripeWebhook = (process.env.STRIPE_WEBHOOK_SECRET ?? '').trim();
    const rzpKey = (process.env.RAZORPAY_KEY_ID ?? '').trim();
    const rzpSecret = (process.env.RAZORPAY_KEY_SECRET ?? '').trim();
    const rzpWebhook = (process.env.RAZORPAY_WEBHOOK_SECRET ?? '').trim();

    if ((preferred === 'stripe' || (!preferred && stripeKey)) && stripeKey) {
      const mode = stripeKey.startsWith('sk_live_') ? 'live' : 'test';
      return {
        configured: true,
        provider: 'stripe',
        mode,
        webhookConfigured: Boolean(stripeWebhook),
        details: `Stripe Checkout (${mode.toUpperCase()}) connected`,
      };
    }

    if ((preferred === 'razorpay' || (!preferred && rzpKey && rzpSecret)) && rzpKey && rzpSecret) {
      const mode = rzpKey.startsWith('rzp_live_') ? 'live' : 'test';
      return {
        configured: true,
        provider: 'razorpay',
        mode,
        webhookConfigured: Boolean(rzpWebhook),
        details: `Razorpay Payment Links (${mode.toUpperCase()}) connected`,
      };
    }

    return {
      configured: false,
      provider: 'unconfigured',
      mode: 'unconfigured',
      webhookConfigured: false,
      details:
        'No payment provider configured. Set STRIPE_SECRET_KEY (and STRIPE_WEBHOOK_SECRET) or RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET in .env to authorize bonus payouts.',
    };
  }

  async createBatchCheckout(input: CreateBatchCheckoutInput): Promise<CreatedProviderCheckout> {
    const status = this.getStatus();
    if (!status.configured || status.provider === 'unconfigured') {
      throw new ServiceUnavailableException(status.details);
    }

    if (status.provider === 'stripe') {
      return this.createStripeCheckoutSession(input);
    }

    return this.createRazorpayPaymentLink(input);
  }

  async verifyBatchCheckout(
    provider: 'stripe' | 'razorpay',
    providerSessionId: string,
  ): Promise<VerifiedProviderCheckout> {
    if (provider === 'stripe') {
      return this.verifyStripeCheckoutSession(providerSessionId);
    }
    return this.verifyRazorpayPaymentLink(providerSessionId);
  }

  verifyStripeWebhookSignature(
    rawBody: Buffer | string,
    signatureHeader: string | undefined,
  ): Record<string, any> {
    const secret = (process.env.STRIPE_WEBHOOK_SECRET ?? '').trim();
    if (!secret) {
      throw new ServiceUnavailableException('STRIPE_WEBHOOK_SECRET is not configured');
    }
    if (!signatureHeader) {
      throw new Error('Missing Stripe-Signature header');
    }

    const parts = Object.fromEntries(
      signatureHeader.split(',').map((kv) => {
        const [k, v] = kv.split('=');
        return [k?.trim(), v?.trim()];
      }),
    );
    const timestamp = parts['t'];
    const v1 = parts['v1'];
    if (!timestamp || !v1) {
      throw new Error('Invalid Stripe-Signature format');
    }

    const payloadString = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
    const signedPayload = `${timestamp}.${payloadString}`;
    const expected = crypto.createHmac('sha256', secret).update(signedPayload, 'utf8').digest('hex');

    const expectedBuf = Buffer.from(expected, 'hex');
    const actualBuf = Buffer.from(v1, 'hex');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      throw new Error('Stripe webhook signature verification failed');
    }

    return JSON.parse(payloadString) as Record<string, any>;
  }

  verifyRazorpayWebhookSignature(
    rawBody: Buffer | string,
    signatureHeader: string | undefined,
  ): Record<string, any> {
    const secret = (process.env.RAZORPAY_WEBHOOK_SECRET ?? '').trim();
    if (!secret) {
      throw new ServiceUnavailableException('RAZORPAY_WEBHOOK_SECRET is not configured');
    }
    if (!signatureHeader) {
      throw new Error('Missing X-Razorpay-Signature header');
    }

    const payloadString = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
    const expected = crypto.createHmac('sha256', secret).update(payloadString, 'utf8').digest('hex');

    const expectedBuf = Buffer.from(expected, 'hex');
    const actualBuf = Buffer.from(signatureHeader.trim(), 'hex');
    if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
      throw new Error('Razorpay webhook signature verification failed');
    }

    return JSON.parse(payloadString) as Record<string, any>;
  }

  private async createStripeCheckoutSession(
    input: CreateBatchCheckoutInput,
  ): Promise<CreatedProviderCheckout> {
    const secretKey = (process.env.STRIPE_SECRET_KEY ?? '').trim();
    const apiBase = (process.env.STRIPE_API_BASE ?? 'https://api.stripe.com').replace(/\/$/, '');

    const form = new URLSearchParams();
    form.set('mode', 'payment');
    form.set('success_url', input.successUrl);
    form.set('cancel_url', input.cancelUrl);
    form.set('client_reference_id', input.batchId);
    form.set('metadata[batchId]', input.batchId);
    form.set('metadata[organizationId]', input.organizationId);
    form.set('metadata[category]', input.categoryLabel);
    form.set('payment_intent_data[metadata][batchId]', input.batchId);
    form.set('payment_intent_data[metadata][organizationId]', input.organizationId);

    input.items.forEach((item, idx) => {
      form.set(`line_items[${idx}][quantity]`, '1');
      form.set(`line_items[${idx}][price_data][currency]`, input.currency.toLowerCase());
      form.set(`line_items[${idx}][price_data][unit_amount]`, String(item.amountCents));
      form.set(
        `line_items[${idx}][price_data][product_data][name]`,
        `${input.categoryLabel} — ${item.employeeName}`,
      );
      form.set(
        `line_items[${idx}][price_data][product_data][description]`,
        `${item.transactionCode}${input.reason ? ` · ${input.reason}` : ''}`.slice(0, 400),
      );
    });

    const response = await fetch(`${apiBase}/v1/checkout/sessions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': input.idempotencyKey,
      },
      body: form.toString(),
    });

    const bodyText = await response.text();
    let parsed: Record<string, any> = {};
    try {
      parsed = JSON.parse(bodyText) as Record<string, any>;
    } catch {
      parsed = { rawText: bodyText };
    }

    if (!response.ok || !parsed.id || !parsed.url) {
      const msg =
        parsed?.error?.message || `Stripe Checkout API rejected request (${response.status})`;
      this.logger.error(`Stripe session creation failed: ${msg}`);
      throw new ServiceUnavailableException(msg);
    }

    return {
      provider: 'stripe',
      providerSessionId: String(parsed.id),
      providerPaymentIntentId: parsed.payment_intent ? String(parsed.payment_intent) : null,
      checkoutUrl: String(parsed.url),
      providerStatus: String(parsed.payment_status ?? parsed.status ?? 'open'),
      raw: parsed,
    };
  }

  private async verifyStripeCheckoutSession(
    providerSessionId: string,
  ): Promise<VerifiedProviderCheckout> {
    const secretKey = (process.env.STRIPE_SECRET_KEY ?? '').trim();
    if (!secretKey) {
      throw new ServiceUnavailableException('STRIPE_SECRET_KEY is not configured');
    }
    const apiBase = (process.env.STRIPE_API_BASE ?? 'https://api.stripe.com').replace(/\/$/, '');

    const response = await fetch(
      `${apiBase}/v1/checkout/sessions/${encodeURIComponent(providerSessionId)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${secretKey}`,
        },
      },
    );

    const parsed = (await response.json()) as Record<string, any>;
    if (!response.ok) {
      const msg =
        parsed?.error?.message || `Stripe Checkout verification failed (${response.status})`;
      throw new ServiceUnavailableException(msg);
    }

    const paymentStatus = String(parsed.payment_status ?? '');
    const sessionStatus = String(parsed.status ?? '');
    const paid = paymentStatus === 'paid';
    const failed = !paid && (sessionStatus === 'expired' || paymentStatus === 'unpaid' && sessionStatus === 'complete');

    return {
      provider: 'stripe',
      providerSessionId,
      paid,
      failed,
      providerTransactionId: parsed.payment_intent
        ? String(parsed.payment_intent)
        : String(parsed.id),
      providerStatus: paymentStatus || sessionStatus || 'open',
      failureReason: failed ? `Stripe session status: ${sessionStatus} (${paymentStatus})` : null,
      raw: parsed,
    };
  }

  private async createRazorpayPaymentLink(
    input: CreateBatchCheckoutInput,
  ): Promise<CreatedProviderCheckout> {
    const keyId = (process.env.RAZORPAY_KEY_ID ?? '').trim();
    const keySecret = (process.env.RAZORPAY_KEY_SECRET ?? '').trim();
    const apiBase = (process.env.RAZORPAY_API_BASE ?? 'https://api.razorpay.com').replace(
      /\/$/,
      '',
    );

    const totalCents = input.items.reduce((sum, item) => sum + item.amountCents, 0);
    const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;

    const response = await fetch(`${apiBase}/v1/payment_links`, {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: totalCents,
        currency: input.currency.toUpperCase(),
        description: `${input.categoryLabel} (${input.items.length} employee${input.items.length > 1 ? 's' : ''})`,
        reference_id: input.batchId,
        callback_url: input.successUrl,
        callback_method: 'get',
        notes: {
          batchId: input.batchId,
          organizationId: input.organizationId,
          idempotencyKey: input.idempotencyKey,
        },
      }),
    });

    const parsed = (await response.json()) as Record<string, any>;
    if (!response.ok || !parsed.id || !parsed.short_url) {
      const msg =
        parsed?.error?.description ||
        `Razorpay Payment Link API rejected request (${response.status})`;
      this.logger.error(`Razorpay creation failed: ${msg}`);
      throw new ServiceUnavailableException(msg);
    }

    return {
      provider: 'razorpay',
      providerSessionId: String(parsed.id),
      providerPaymentIntentId: parsed.order_id ? String(parsed.order_id) : null,
      checkoutUrl: String(parsed.short_url),
      providerStatus: String(parsed.status ?? 'created'),
      raw: parsed,
    };
  }

  private async verifyRazorpayPaymentLink(
    providerSessionId: string,
  ): Promise<VerifiedProviderCheckout> {
    const keyId = (process.env.RAZORPAY_KEY_ID ?? '').trim();
    const keySecret = (process.env.RAZORPAY_KEY_SECRET ?? '').trim();
    if (!keyId || !keySecret) {
      throw new ServiceUnavailableException('Razorpay credentials are not configured');
    }
    const apiBase = (process.env.RAZORPAY_API_BASE ?? 'https://api.razorpay.com').replace(
      /\/$/,
      '',
    );
    const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;

    const response = await fetch(
      `${apiBase}/v1/payment_links/${encodeURIComponent(providerSessionId)}`,
      {
        method: 'GET',
        headers: { Authorization: authHeader },
      },
    );

    const parsed = (await response.json()) as Record<string, any>;
    if (!response.ok) {
      const msg =
        parsed?.error?.description || `Razorpay verification failed (${response.status})`;
      throw new ServiceUnavailableException(msg);
    }

    const rzpStatus = String(parsed.status ?? '');
    const paid = rzpStatus === 'paid';
    const failed = rzpStatus === 'cancelled' || rzpStatus === 'expired';
    const firstPayment = Array.isArray(parsed.payments) ? parsed.payments[0] : null;

    return {
      provider: 'razorpay',
      providerSessionId,
      paid,
      failed,
      providerTransactionId: firstPayment?.payment_id
        ? String(firstPayment.payment_id)
        : String(parsed.id),
      providerStatus: rzpStatus,
      failureReason: failed ? `Razorpay payment link status: ${rzpStatus}` : null,
      raw: parsed,
    };
  }
}
