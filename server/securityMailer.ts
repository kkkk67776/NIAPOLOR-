import crypto from 'crypto';

export type SecurityEmailProvider = 'resend' | 'brevo' | 'webhook' | 'test-sink' | 'none';

export interface EmailDeliveryStatus {
  configured: boolean;
  provider: SecurityEmailProvider;
  availableProviders: SecurityEmailProvider[];
  fromAddress: string | null;
  fromAddressConfigured: boolean;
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

const MAILER_FETCH_TIMEOUT_MS = 8000;
type TestEmailSinkFn = (envelope: TestEmailEnvelope) => void;
let activeTestEmailSink: TestEmailSinkFn | null = null;

function sanitizeMailError(raw: unknown, fallback: string): string {
  const str = String(raw || fallback || 'Email delivery failed')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/(re_|xkeysib-)[A-Za-z0-9._-]+/gi, '[REDACTED_KEY]')
    .trim();
  return (str || fallback).slice(0, 220);
}

function getConfiguredProviders(): SecurityEmailProvider[] {
  const out: SecurityEmailProvider[] = [];
  if ((process.env.RESEND_API_KEY || '').trim()) out.push('resend');
  if ((process.env.BREVO_API_KEY || '').trim()) out.push('brevo');
  const webhookUrl = (process.env.SECURITY_MAIL_WEBHOOK_URL || '').trim();
  if (webhookUrl && /^https:\/\//i.test(webhookUrl)) out.push('webhook');
  return out;
}

async function fetchWithMailTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MAILER_FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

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
  const configuredFrom = (process.env.SECURITY_EMAIL_FROM || '').trim();
  if (activeTestEmailSink) {
    return {
      configured: true,
      provider: 'test-sink',
      availableProviders: ['test-sink'],
      fromAddress: configuredFrom || 'security@niapolor.com',
      fromAddressConfigured: Boolean(configuredFrom),
    };
  }
  const availableProviders = getConfiguredProviders();
  const primary = availableProviders[0] || 'none';
  if (primary === 'resend') {
    return {
      configured: true,
      provider: 'resend',
      availableProviders,
      fromAddress: configuredFrom || 'onboarding@resend.dev',
      fromAddressConfigured: Boolean(configuredFrom),
    };
  }
  if (primary === 'brevo' || primary === 'webhook') {
    return {
      configured: true,
      provider: primary,
      availableProviders,
      fromAddress: configuredFrom || 'security@niapolor.com',
      fromAddressConfigured: Boolean(configuredFrom),
    };
  }
  return {
    configured: false,
    provider: 'none',
    availableProviders: [],
    fromAddress: configuredFrom || null,
    fromAddressConfigured: Boolean(configuredFrom),
  };
}

export async function sendOwnerSecurityEmail(
  input: SendSecurityEmailInput,
  internalOtpForTestSinkOnly?: string
): Promise<SendSecurityEmailResult> {
  const recipient = String(input.to || '').trim().toLowerCase();
  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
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

  const providers = getConfiguredProviders();
  if (providers.length === 0) {
    return {
      sent: false,
      configured: false,
      provider: 'none',
      status: 'not_configured',
      error: 'لم يتم تهيئة مزود البريد الأمني على الخادم (RESEND_API_KEY / BREVO_API_KEY / SECURITY_MAIL_WEBHOOK_URL).',
    };
  }

  const configuredFrom = (process.env.SECURITY_EMAIL_FROM || '').trim();
  const failures: Array<{ provider: SecurityEmailProvider; error: string }> = [];

  for (const provider of providers) {
    if (provider === 'resend') {
      const resendKey = (process.env.RESEND_API_KEY || '').trim();
      const from = configuredFrom || 'NIAPOLOR Security <onboarding@resend.dev>';
      try {
        const res = await fetchWithMailTimeout('https://api.resend.com/emails', {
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
        failures.push({
          provider: 'resend',
          error: sanitizeMailError(json?.message || json?.error, `HTTP ${res.status}`),
        });
      } catch (err: any) {
        failures.push({
          provider: 'resend',
          error: sanitizeMailError(err?.name === 'AbortError' ? 'Resend request timed out' : err?.message, 'Resend request failed'),
        });
      }
      continue;
    }

    if (provider === 'brevo') {
      const brevoKey = (process.env.BREVO_API_KEY || '').trim();
      const fromEmail = (configuredFrom || 'security@niapolor.com')
        .replace(/^.*<([^>]+)>.*$/, '$1')
        .trim();
      try {
        const res = await fetchWithMailTimeout('https://api.brevo.com/v3/smtp/email', {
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
        failures.push({
          provider: 'brevo',
          error: sanitizeMailError(json?.message, `HTTP ${res.status}`),
        });
      } catch (err: any) {
        failures.push({
          provider: 'brevo',
          error: sanitizeMailError(err?.name === 'AbortError' ? 'Brevo request timed out' : err?.message, 'Brevo request failed'),
        });
      }
      continue;
    }

    if (provider === 'webhook') {
      const webhookUrl = (process.env.SECURITY_MAIL_WEBHOOK_URL || '').trim();
      const webhookSecret = (process.env.SECURITY_MAIL_WEBHOOK_SECRET || '').trim();
      try {
        const payload = JSON.stringify({
          to: recipient,
          from: configuredFrom || 'security@niapolor.com',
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
        const res = await fetchWithMailTimeout(webhookUrl, { method: 'POST', headers, body: payload });
        if (res.ok) {
          return {
            sent: true,
            configured: true,
            provider: 'webhook',
            status: 'sent',
            messageId: `wh_${Date.now()}`,
          };
        }
        failures.push({
          provider: 'webhook',
          error: sanitizeMailError(`Webhook HTTP ${res.status}`, `Webhook HTTP ${res.status}`),
        });
      } catch (err: any) {
        failures.push({
          provider: 'webhook',
          error: sanitizeMailError(err?.name === 'AbortError' ? 'Webhook timed out' : err?.message, 'Webhook delivery failed'),
        });
      }
    }
  }

  const lastFailure = failures[failures.length - 1];
  return {
    sent: false,
    configured: true,
    provider: lastFailure?.provider || providers[0],
    status: 'failed',
    error: failures.map((f) => `${f.provider}: ${f.error}`).join(' | ') || 'Email delivery failed',
  };
}
