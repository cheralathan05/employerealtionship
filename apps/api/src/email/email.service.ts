import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import * as nodemailer from 'nodemailer';

export interface SendEmailPayload {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailProviderStatus {
  configured: boolean;
  provider: 'resend' | 'brevo' | 'smtp' | 'unconfigured';
  from: string;
  details: string;
}

function parseFromHeader(raw: string): { name?: string; email: string } {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(.+?)\s*<([^>]+)>$/);
  if (match) {
    return {
      name: match[1].trim().replace(/^["']|["']$/g, ''),
      email: match[2].trim(),
    };
  }
  return { email: trimmed };
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private pooledTransporterKey = '';
  private pooledTransporter: nodemailer.Transporter | null = null;

  getStatus(): EmailProviderStatus {
    const provider = (process.env.EMAIL_PROVIDER ?? 'resend').toLowerCase();
    const from = process.env.EMAIL_FROM ?? 'Tekzow Workforce <no-reply@tekzow.com>';
    const resendKey = (process.env.RESEND_API_KEY ?? '').trim();
    const brevoKey = (process.env.BREVO_API_KEY ?? '').trim();
    const smtpHost = (process.env.SMTP_HOST ?? '').trim();

    if (provider === 'brevo' && brevoKey) {
      return {
        configured: true,
        provider: 'brevo',
        from,
        details: 'Brevo HTTPS API configured',
      };
    }

    if (provider === 'smtp' && smtpHost) {
      return {
        configured: true,
        provider: 'smtp',
        from,
        details: `SMTP configured (${smtpHost}:${process.env.SMTP_PORT ?? '587'})`,
      };
    }

    if (provider === 'resend' && resendKey) {
      return {
        configured: true,
        provider: 'resend',
        from,
        details: 'Resend API key configured',
      };
    }

    if (brevoKey) {
      return {
        configured: true,
        provider: 'brevo',
        from,
        details: 'Brevo HTTPS API configured',
      };
    }

    if (resendKey) {
      return {
        configured: true,
        provider: 'resend',
        from,
        details: 'Resend API key configured',
      };
    }

    if (smtpHost) {
      return {
        configured: true,
        provider: 'smtp',
        from,
        details: `SMTP configured (${smtpHost}:${process.env.SMTP_PORT ?? '587'})`,
      };
    }

    return {
      configured: false,
      provider: 'unconfigured',
      from,
      details:
        'Missing email provider credentials. Set BREVO_API_KEY, RESEND_API_KEY, or SMTP_HOST/SMTP_USER/SMTP_PASS in environment variables.',
    };
  }

  async sendEmail(payload: SendEmailPayload): Promise<{
    messageId: string;
    provider: string;
    acceptedByProvider: true;
    deliveryStatus: 'SENT';
  }> {
    const status = this.getStatus();
    if (!status.configured) {
      this.logger.warn(`Email delivery blocked — provider unconfigured for recipient ${payload.to}`);
      throw new ServiceUnavailableException(
        'Email provider is not configured. Add RESEND_API_KEY or SMTP credentials in .env before sending invitations or password resets.',
      );
    }

    if (status.provider === 'brevo') {
      const apiKey = (process.env.BREVO_API_KEY ?? '').trim();
      const sender = parseFromHeader(status.from);
      let response: Response;
      try {
        response = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            'api-key': apiKey,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            sender,
            to: [{ email: payload.to }],
            subject: payload.subject,
            htmlContent: payload.html,
            textContent: payload.text,
          }),
          signal: AbortSignal.timeout(10000),
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Brevo API request failed';
        this.logger.error(`Brevo API network error: ${message}`);
        throw new ServiceUnavailableException(`Brevo email delivery failed: ${message}`);
      }

      if (!response.ok) {
        const body = await response.text();
        let detail = '';
        try {
          const parsed = JSON.parse(body) as { message?: string };
          if (parsed?.message) detail = ` ${parsed.message}`;
        } catch {
          // keep empty detail if non-JSON
        }
        this.logger.error(`Brevo API error (${response.status}): ${body}`);
        throw new ServiceUnavailableException(
          `Brevo rejected delivery (${response.status}).${detail || ' Check BREVO_API_KEY and verify EMAIL_FROM in Brevo.'}`,
        );
      }

      const data = (await response.json()) as { messageId?: string };
      return {
        messageId: data.messageId ?? 'brevo-accepted',
        provider: 'brevo',
        acceptedByProvider: true,
        deliveryStatus: 'SENT',
      };
    }

    if (status.provider === 'resend') {
      const apiKey = (process.env.RESEND_API_KEY ?? '').trim();
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: status.from,
          to: [payload.to],
          subject: payload.subject,
          html: payload.html,
          text: payload.text,
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        const body = await response.text();
        let detail = '';
        try {
          const parsed = JSON.parse(body) as { message?: string };
          if (parsed?.message) detail = ` ${parsed.message}`;
        } catch {
          // keep empty detail if non-JSON
        }
        this.logger.error(`Resend API error (${response.status}): ${body}`);
        throw new ServiceUnavailableException(
          `Email provider rejected delivery (${response.status}).${detail || ' Check RESEND_API_KEY and EMAIL_FROM.'}`,
        );
      }

      const data = (await response.json()) as { id?: string };
      if (!data.id) {
        this.logger.warn('Resend returned 2xx without message id');
      }
      return {
        messageId: data.id ?? 'resend-accepted',
        provider: 'resend',
        acceptedByProvider: true,
        deliveryStatus: 'SENT',
      };
    }

    const host = process.env.SMTP_HOST ?? '';
    const port = Number(process.env.SMTP_PORT ?? 587);
    const secure = process.env.SMTP_SECURE === 'true';
    const user = process.env.SMTP_USER ?? '';
    const pass = process.env.SMTP_PASS ?? '';
    const isLocalTest = host === '127.0.0.1' || host === 'localhost';
    const key = `${host}:${port}:${secure}:${user}:${pass}`;

    let transporter: nodemailer.Transporter;
    if (isLocalTest) {
      transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        connectionTimeout: 5000,
        greetingTimeout: 5000,
        socketTimeout: 8000,
        auth: user && pass ? { user, pass } : undefined,
      });
    } else if (this.pooledTransporter && this.pooledTransporterKey === key) {
      transporter = this.pooledTransporter;
    } else {
      transporter = nodemailer.createTransport({
        pool: true,
        host,
        port,
        secure,
        connectionTimeout: 5000,
        greetingTimeout: 5000,
        socketTimeout: 8000,
        auth: user && pass ? { user, pass } : undefined,
      });
      this.pooledTransporterKey = key;
      this.pooledTransporter = transporter;
    }

    try {
      const info = await transporter.sendMail({
        from: status.from,
        to: payload.to,
        subject: payload.subject,
        html: payload.html,
        text: payload.text,
      });
      return {
        messageId: info.messageId,
        provider: 'smtp',
        acceptedByProvider: true,
        deliveryStatus: 'SENT',
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'SMTP delivery failed';
      this.logger.error(`SMTP delivery failed: ${message}`);
      const isTimeout = /timeout|ETIMEDOUT|ECONNREFUSED|ENETUNREACH/i.test(message);
      const hint = isTimeout
        ? ' Outbound SMTP is blocked on Render Free Tier (ports 25/465/587). Use Resend HTTPS API instead: set EMAIL_PROVIDER=resend and RESEND_API_KEY in Render Environment.'
        : '';
      throw new ServiceUnavailableException(`SMTP email delivery failed: ${message}${hint}`);
    }
  }
}
