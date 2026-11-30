import crypto from 'crypto';

export type SecurityEmailProvider = 'resend' | 'brevo' | 'webhook' | 'test-sink' | 'none';

export interface EmailDeliveryStatus {
  configured: boolean;
  provider: SecurityEmailProvider;
  fromAddress: string | null;
}

export interface SendSecurityEmailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
  eventType: string;
  meta?: Record<string, string | number | boolean>;
}

export interface SendSecurityEmailResult {
  sent: boolean;
  configured: boolean;
  provider: SecurityEmailProvider;
  status: 'sent' | 'not_configured' | 'failed';
  messageId?: string;
  error?: string;
}

export interface TestEmailEnvelope {
  to: string;
  subject: string;
  text: string;
  html?: string;
  eventType: string;
  otpCode?: string;
  sentAt: string;
}

type TestEmailSinkFn = (envelope: TestEmailEnvelope) => void;
let activeTestEmailSink: TestEmailSinkFn | null = null;

/**
 * Strictly scoped test sink — ONLY active in non-production Node test runners
 * so automated suites can inspect real server-generated OTPs and alerts without
 * ever exposing tokens in HTTP responses or client code.
 */
export function registerTestEmailSink(sink: TestEmailSinkFn | null): void {
  const isTestEnv =
    process.env.NODE_ENV === 'test' ||
    process.env.ECHOX_DISABLE_LISTEN === '1' ||
    process.env.NIAPOLOR_TEST_MODE === '1';
  if (!isTestEnv && sink !== null) {
    throw new Error('Test email sink cannot be enabled in production runtime.');
  }
  activeTestEmailSink = sink;
}

export function getEmailDeliveryStatus(): EmailDeliveryStatus {
  if (activeTestEmailSink) {
    return {
      configured: true,
      provider: 'test-sink',
      fromAddress: (process.env.SECURITY_EMAIL_FROM || 'security@niapolor.com').trim(),
    };
  }
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const brevoKey = (process.env.BREVO_API_KEY || '').trim();
  const webhookUrl = (process.env.SECURITY_MAIL_WEBHOOK_URL || '').trim();
  const fromAddress = (process.env.SECURITY_EMAIL_FROM || '').trim() || null;

  if (resendKey) {
    return {
      configured: true,
      provider: 'resend',
      fromAddress: fromAddress || 'onboarding@resend.dev',
    };
  }
  if (brevoKey) {
    return {
      configured: true,
      provider: 'brevo',
      fromAddress: fromAddress || 'security@niapolor.com',
    };
  }
  if (webhookUrl && /^https:\/\//i.test(webhookUrl)) {
    return {
      configured: true,
      provider: 'webhook',
      fromAddress: fromAddress || 'security@niapolor.com',
    };
  }
  return {
    configured: false,
    provider: 'none',
    fromAddress,
  };
}

export async function sendOwnerSecurityEmail(
  input: SendSecurityEmailInput,
  internalOtpForTestSinkOnly?: string
): Promise<SendSecurityEmailResult> {
  const recipient = String(input.to || '').trim().toLowerCase();
  if (!recipient || !recipient.includes('@')) {
    return {
      sent: false,
      configured: false,
      provider: 'none',
      status: 'failed',
      error: 'Invalid recipient email address.',
    };
  }

  if (activeTestEmailSink) {
    activeTestEmailSink({
      to: recipient,
      subject: input.subject,
      text: input.text,
      html: input.html,
      eventType: input.eventType,
      ...(internalOtpForTestSinkOnly ? { otpCode: internalOtpForTestSinkOnly } : {}),
      sentAt: new Date().toISOString(),
    });
    return {
      sent: true,
      configured: true,
      provider: 'test-sink',
      status: 'sent',
      messageId: `test_${crypto.randomBytes(6).toString('hex')}`,
    };
  }

  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  if (resendKey) {
    const from = (process.env.SECURITY_EMAIL_FROM || 'NIAPOLOR Security <onboarding@resend.dev>').trim();
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [recipient],
          subject: input.subject,
          text: input.text,
          ...(input.html ? { html: input.html } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { id?: string; message?: string; error?: string };
      if (res.ok && json?.id) {
        return {
          sent: true,
          configured: true,
          provider: 'resend',
          status: 'sent',
          messageId: json.id,
        };
      }
      return {
        sent: false,
        configured: true,
        provider: 'resend',
        status: 'failed',
        error: json?.message || json?.error || `HTTP ${res.status}`,
      };
    } catch (err: any) {
      return {
        sent: false,
        configured: true,
        provider: 'resend',
        status: 'failed',
        error: err?.message || 'Resend request failed',
      };
    }
  }

  const brevoKey = (process.env.BREVO_API_KEY || '').trim();
  if (brevoKey) {
    const fromEmail = (process.env.SECURITY_EMAIL_FROM || 'security@niapolor.com')
      .replace(/^.*<([^>]+)>.*$/, '$1')
      .trim();
    try {
      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': brevoKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender: { name: 'NIAPOLOR Security', email: fromEmail },
          to: [{ email: recipient }],
          subject: input.subject,
          textContent: input.text,
          ...(input.html ? { htmlContent: input.html } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { messageId?: string; message?: string };
      if (res.ok) {
        return {
          sent: true,
          configured: true,
          provider: 'brevo',
          status: 'sent',
          messageId: json?.messageId || `brevo_${Date.now()}`,
        };
      }
      return {
        sent: false,
        configured: true,
        provider: 'brevo',
        status: 'failed',
        error: json?.message || `HTTP ${res.status}`,
      };
    } catch (err: any) {
      return {
        sent: false,
        configured: true,
        provider: 'brevo',
        status: 'failed',
        error: err?.message || 'Brevo request failed',
      };
    }
  }

  const webhookUrl = (process.env.SECURITY_MAIL_WEBHOOK_URL || '').trim();
  if (webhookUrl && /^https:\/\//i.test(webhookUrl)) {
    const webhookSecret = (process.env.SECURITY_MAIL_WEBHOOK_SECRET || '').trim();
    try {
      const payload = JSON.stringify({
        to: recipient,
        from: (process.env.SECURITY_EMAIL_FROM || 'security@niapolor.com').trim(),
        subject: input.subject,
        text: input.text,
        html: input.html,
        eventType: input.eventType,
        sentAt: new Date().toISOString(),
      });
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (webhookSecret) {
        headers['X-NIAPOLOR-Mail-Signature'] = crypto
          .createHmac('sha256', webhookSecret)
          .update(payload)
          .digest('hex');
      }
      const res = await fetch(webhookUrl, { method: 'POST', headers, body: payload });
      if (res.ok) {
        return {
          sent: true,
          configured: true,
          provider: 'webhook',
          status: 'sent',
          messageId: `wh_${Date.now()}`,
        };
      }
      return {
        sent: false,
        configured: true,
        provider: 'webhook',
        status: 'failed',
        error: `Webhook HTTP ${res.status}`,
      };
    } catch (err: any) {
      return {
        sent: false,
        configured: true,
        provider: 'webhook',
        status: 'failed',
        error: err?.message || 'Webhook delivery failed',
      };
    }
  }

  return {
    sent: false,
    configured: false,
    provider: 'none',
    status: 'not_configured',
    error: 'لم يتم تهيئة مزود البريد الأمني على الخادم (RESEND_API_KEY / BREVO_API_KEY / SECURITY_MAIL_WEBHOOK_URL).',
  };
}
