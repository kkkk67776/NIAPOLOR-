import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import argon2 from 'argon2';

const TEST_ACCESS_CODE = 'NIAPOLOR_OTP_TEST_CODE_2026!';
const TEST_PIN = '618293';

class CookieClient {
  cookies = new Map<string, string>();
  csrf = '';

  captureCookies(res: Response) {
    const rawList: string[] =
      typeof (res.headers as any).getSetCookie === 'function'
        ? (res.headers as any).getSetCookie()
        : res.headers.get('set-cookie')
        ? [res.headers.get('set-cookie')!]
        : [];
    for (const raw of rawList) {
      const pair = raw.split(';')[0];
      const eq = pair.indexOf('=');
      if (eq > 0) {
        const k = pair.slice(0, eq).trim();
        const v = pair.slice(eq + 1).trim();
        if (!v) this.cookies.delete(k);
        else this.cookies.set(k, v);
        if (k === 'echox_csrf') this.csrf = v;
      }
    }
  }

  async req(
    baseUrl: string,
    method: string,
    pathname: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {}
  ): Promise<{ status: number; raw: string; data: any }> {
    const headers: Record<string, string> = {
      'x-forwarded-for': '198.51.100.77',
      ...extraHeaders,
    };
    if (this.cookies.size > 0) {
      headers.Cookie = Array.from(this.cookies.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join('; ');
    }
    if (method !== 'GET' && method !== 'HEAD') {
      headers['Content-Type'] = 'application/json';
      if (this.csrf) headers['X-CSRF-Token'] = this.csrf;
    }
    const res = await fetch(`${baseUrl}${pathname}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    this.captureCookies(res);
    const raw = await res.text();
    let data: any = null;
    try {
      data = JSON.parse(raw);
    } catch {}
    return { status: res.status, raw, data };
  }
}

async function run() {
  console.log('Running Official Owner Email OTP Delivery Regression Tests...');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'niapolor-email-otp-'));
  const origFetch = globalThis.fetch;

  const savedEnv = {
    DATA_DIR: process.env.DATA_DIR,
    ECHOX_DISABLE_LISTEN: process.env.ECHOX_DISABLE_LISTEN,
    NIAPOLOR_TEST_MODE: process.env.NIAPOLOR_TEST_MODE,
    ECHOX_SECURITY_HMAC_SECRET: process.env.ECHOX_SECURITY_HMAC_SECRET,
    ECHOX_BOOTSTRAP_ACCESS_HASH: process.env.ECHOX_BOOTSTRAP_ACCESS_HASH,
    ECHOX_BOOTSTRAP_PIN_HASH: process.env.ECHOX_BOOTSTRAP_PIN_HASH,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    BREVO_API_KEY: process.env.BREVO_API_KEY,
    SECURITY_MAIL_WEBHOOK_URL: process.env.SECURITY_MAIL_WEBHOOK_URL,
    SECURITY_MAIL_WEBHOOK_SECRET: process.env.SECURITY_MAIL_WEBHOOK_SECRET,
    SECURITY_EMAIL_FROM: process.env.SECURITY_EMAIL_FROM,
  };

  process.env.DATA_DIR = tmpDir;
  process.env.ECHOX_DISABLE_LISTEN = '1';
  process.env.NIAPOLOR_TEST_MODE = '1';
  process.env.ECHOX_SECURITY_HMAC_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.ECHOX_BOOTSTRAP_ACCESS_HASH = await argon2.hash(TEST_ACCESS_CODE, { type: argon2.argon2id });
  process.env.ECHOX_BOOTSTRAP_PIN_HASH = await argon2.hash(TEST_PIN, { type: argon2.argon2id });
  delete process.env.RESEND_API_KEY;
  delete process.env.BREVO_API_KEY;
  delete process.env.SECURITY_MAIL_WEBHOOK_URL;
  delete process.env.SECURITY_MAIL_WEBHOOK_SECRET;
  delete process.env.SECURITY_EMAIL_FROM;

  const { app } = await import('../server');
  const { registerTestEmailSink, sendOwnerSecurityEmail } = await import('../server/securityMailer');
  const {
    verifyAndConsumeEmailChallenge,
    createEmailVerificationChallenge,
    resetOwnerProtectionMemoryCacheForTest,
  } = await import('../server/ownerProtectionEngine');

  registerTestEmailSink(null);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Unauthorized requests must be rejected with 401
    {
      const anon = new CookieClient();
      for (const ep of [
        '/api/owner-security/email/send-verify',
        '/api/owner-security/email/verify-otp',
        '/api/owner-security/email/change-request',
        '/api/owner-security/email/change-confirm',
      ]) {
        const r = await anon.req(baseUrl, 'POST', ep, {});
        assert.equal(r.status, 401, `Anonymous POST ${ep} must return 401`);
        assert.notEqual(r.data?.success, true);
      }
      console.log('✓ 1. Unauthorized email OTP requests rejected with 401');
    }

    // Authenticate as owner (Access Code + PIN bootstrap)
    const owner = new CookieClient();
    const ac = await owner.req(baseUrl, 'POST', '/api/security/verifyAccessCode', {
      code: TEST_ACCESS_CODE,
    });
    assert.equal(ac.status, 200, `verifyAccessCode failed: ${ac.raw}`);
    const pin = await owner.req(baseUrl, 'POST', '/api/security/verifyPin', {
      pin: TEST_PIN,
      gateToken: ac.data.gateToken,
    });
    assert.equal(pin.status, 200, `verifyPin failed: ${pin.raw}`);

    // 2. Missing provider credentials -> HTTP 503, success: false, sent: false, delivered: false
    {
      const r = await owner.req(baseUrl, 'POST', '/api/owner-security/email/send-verify', {});
      assert.equal(r.status, 503, `Expected 503 when unconfigured, got ${r.status}: ${r.raw}`);
      assert.equal(r.data.success, false);
      assert.equal(r.data.code, 'EMAIL_PROVIDER_NOT_CONFIGURED');
      assert.equal(r.data.delivery?.sent, false);
      assert.equal(r.data.delivery?.delivered, false);
      assert.equal(r.data.delivery?.status, 'not_configured');
      assert.equal(r.data.challengeId, undefined, 'Must not return a usable challengeId when unconfigured');
      console.log('✓ 2. Missing provider credentials return 503 EMAIL_PROVIDER_NOT_CONFIGURED (no false success)');
    }

    // 3. Provider delivery failure -> HTTP 502, sanitized error redacts API key & OTP
    {
      const fakeResendKey = 're_live_secret_token_987654321';
      process.env.RESEND_API_KEY = `"${fakeResendKey}"`; // also exercises quote stripping
      let capturedAuth = '';
      let capturedOtp = '';

      globalThis.fetch = (async (input: any, init?: any) => {
        const url = String(input);
        if (url === 'https://api.resend.com/emails') {
          capturedAuth = String(init?.headers?.Authorization || '');
          const body = JSON.parse(String(init?.body || '{}'));
          const m = String(body.text || '').match(/\b(\d{6})\b/);
          capturedOtp = m?.[1] || '';
          return new Response(
            JSON.stringify({
              message: `Forbidden for Bearer ${fakeResendKey} echoing ${capturedOtp}`,
            }),
            { status: 403, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return origFetch(input, init);
      }) as typeof fetch;

      const r = await owner.req(baseUrl, 'POST', '/api/owner-security/email/send-verify', {});
      globalThis.fetch = origFetch;

      assert.equal(capturedAuth, `Bearer ${fakeResendKey}`, 'Outer quotes must be stripped from RESEND_API_KEY');
      assert.equal(r.status, 502, `Expected 502 on Resend failure, got ${r.status}: ${r.raw}`);
      assert.equal(r.data.success, false);
      assert.equal(r.data.code, 'EMAIL_DELIVERY_FAILED');
      assert.equal(r.data.delivery?.sent, false);
      assert.equal(r.data.delivery?.delivered, false);
      assert.ok(!r.raw.includes(fakeResendKey), 'API key must NEVER leak in HTTP response');
      assert.ok(capturedOtp && !r.raw.includes(capturedOtp), 'OTP code must NEVER leak in HTTP response');
      console.log('✓ 3. Provider failure returns 502 with API key and OTP redacted');
    }

    // 4. Brevo fallback acceptance when Resend fails (and rejection of empty 200 without messageId)
    {
      process.env.RESEND_API_KEY = 're_fail_key_111';
      process.env.BREVO_API_KEY = 'xkeysib-valid-test-key-222';
      let brevoStatus = 200;
      let brevoBody: Record<string, unknown> = {};

      globalThis.fetch = (async (input: any, init?: any) => {
        const url = String(input);
        if (url === 'https://api.resend.com/emails') {
          return new Response(JSON.stringify({ message: 'Resend down' }), { status: 500 });
        }
        if (url === 'https://api.brevo.com/v3/smtp/email') {
          return new Response(JSON.stringify(brevoBody), {
            status: brevoStatus,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return origFetch(input, init);
      }) as typeof fetch;

      const empty200 = await sendOwnerSecurityEmail({
        to: 'owner@example.com',
        subject: 'Test',
        text: 'Code 123456',
        eventType: 'OTP_EMAIL_VERIFY',
      });
      assert.equal(empty200.sent, false, 'Empty Brevo HTTP 200 without messageId must not be accepted');

      brevoStatus = 201;
      brevoBody = { messageId: '<brevo-msg-1@example.com>' };
      const accepted = await sendOwnerSecurityEmail({
        to: 'owner@example.com',
        subject: 'Test',
        text: 'Code 123456',
        eventType: 'OTP_EMAIL_VERIFY',
      });
      globalThis.fetch = origFetch;
      assert.equal(accepted.sent, true);
      assert.equal(accepted.delivered, true);
      assert.equal(accepted.provider, 'brevo');
      assert.equal(accepted.messageId, '<brevo-msg-1@example.com>');
      delete process.env.BREVO_API_KEY;
      console.log('✓ 4. Resend->Brevo fallback & strict Brevo acceptance verified');
    }

    // 5. Successful Resend acceptance -> invalid OTP -> valid OTP -> reuse blocked
    {
      process.env.RESEND_API_KEY = 're_live_ok_key_333';
      let sentOtp = '';

      globalThis.fetch = (async (input: any, init?: any) => {
        const url = String(input);
        if (url === 'https://api.resend.com/emails') {
          const body = JSON.parse(String(init?.body || '{}'));
          const m = String(body.text || '').match(/\b(\d{6})\b/);
          sentOtp = m?.[1] || '';
          return new Response(JSON.stringify({ id: 're_msg_ok_001' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return origFetch(input, init);
      }) as typeof fetch;

      const sendRes = await owner.req(baseUrl, 'POST', '/api/owner-security/email/send-verify', {});
      globalThis.fetch = origFetch;

      assert.equal(sendRes.status, 200, `Expected 200 on Resend acceptance: ${sendRes.raw}`);
      assert.equal(sendRes.data.success, true);
      assert.equal(sendRes.data.delivery?.sent, true);
      assert.equal(sendRes.data.delivery?.delivered, true);
      assert.equal(sendRes.data.delivery?.provider, 'resend');
      assert.equal(sendRes.data.delivery?.messageId, 're_msg_ok_001');
      assert.match(sentOtp, /^\d{6}$/, 'OTP must be a 6-digit code');
      assert.ok(!sendRes.raw.includes(sentOtp), 'API response must NEVER contain plaintext OTP');

      const challengeId = sendRes.data.challengeId;
      assert.ok(challengeId);

      // Invalid OTP rejected with 401
      const badOtp = sentOtp === '000000' ? '999999' : '000000';
      const invalidRes = await owner.req(baseUrl, 'POST', '/api/owner-security/email/verify-otp', {
        challengeId,
        otpCode: badOtp,
      });
      assert.equal(invalidRes.status, 401, 'Wrong OTP must return 401');
      assert.equal(invalidRes.data.success, false);

      // Valid OTP accepted once
      const okRes = await owner.req(baseUrl, 'POST', '/api/owner-security/email/verify-otp', {
        challengeId,
        otpCode: sentOtp,
      });
      assert.equal(okRes.status, 200, `Valid OTP failed: ${okRes.raw}`);
      assert.equal(okRes.data.success, true);
      assert.equal(okRes.data.emailVerified, true);

      // Reuse attempt rejected with 403
      const reuseRes = await owner.req(baseUrl, 'POST', '/api/owner-security/email/verify-otp', {
        challengeId,
        otpCode: sentOtp,
      });
      assert.equal(reuseRes.status, 403, 'Reused OTP must return 403');
      assert.equal(reuseRes.data.success, false);
      console.log('✓ 5. Resend acceptance, invalid OTP (401), valid OTP (200), and single-use reuse block (403) passed');
    }

    // 6. Expired OTP rejected with 403 (and owner email preserved unchanged)
    {
      let sinkOtp = '';
      registerTestEmailSink((env) => {
        sinkOtp = env.otpCode || '';
      });
      const ch = await createEmailVerificationChallenge({
        purpose: 'email_verify',
        hmacSecret: process.env.ECHOX_SECURITY_HMAC_SECRET!,
        ip: '198.51.100.77',
      });
      registerTestEmailSink(null);
      assert.equal(ch.delivery.sent, true);

      // Backdate expiresAt in persisted vault file & flush memory cache
      const vaultFile = path.join(tmpDir, 'owner_protection_vault.json');
      const vaultJson = JSON.parse(fs.readFileSync(vaultFile, 'utf8'));
      const target = vaultJson.pendingChallenges.find((c: any) => c.challengeId === ch.challengeId);
      assert.ok(target, 'Challenge must exist in vault');
      target.expiresAt = Date.now() - 5000;
      fs.writeFileSync(vaultFile, JSON.stringify(vaultJson), 'utf8');
      resetOwnerProtectionMemoryCacheForTest();

      const expRes = await verifyAndConsumeEmailChallenge({
        challengeId: ch.challengeId,
        otpCode: sinkOtp,
        expectedPurpose: 'email_verify',
        hmacSecret: process.env.ECHOX_SECURITY_HMAC_SECRET!,
        ip: '198.51.100.77',
      });
      assert.equal(expRes.ok, false);
      assert.equal(expRes.statusCode, 403);
      assert.equal(vaultJson.ownerEmail, 'abdelkaderbahri570@gmail.com', 'Owner email preserved unchanged');
      console.log('✓ 6. Expired OTP rejected with 403 & owner email preserved');
    }

    // 7. Rate limiting blocks excessive OTP send attempts (HTTP 429)
    {
      delete process.env.RESEND_API_KEY;
      let hit429 = false;
      for (let i = 0; i < 12; i++) {
        const r = await owner.req(baseUrl, 'POST', '/api/owner-security/email/send-verify', {});
        if (r.status === 429) {
          assert.equal(r.data.code, 'OTP_RATE_LIMITED');
          hit429 = true;
          break;
        }
      }
      assert.equal(hit429, true, 'Repeated OTP send requests must trigger 429 OTP_RATE_LIMITED');
      console.log('✓ 7. OTP send rate limiting (HTTP 429) verified');
    }

    console.log('✅ ALL OFFICIAL OWNER EMAIL OTP DELIVERY TESTS PASSED (7/7)!');
  } finally {
    globalThis.fetch = origFetch;
    registerTestEmailSink(null);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('❌ Owner Email OTP Delivery test failed:', err);
  process.exit(1);
});
