/**
 * NIAPOLOR Stage 2 — Browser E2E Vault Login Sequence Verification (Headless Chromium + CDP WebAuthn)
 *
 * Verifies against the real compiled React bundle + Express backend:
 * 1. Opening Vault never shows PIN boxes first; Step 1 is Secret Access Code only.
 * 2. Wrong Secret Access Code stays on Step 1; valid Secret Access Code automatically triggers WebAuthn.
 * 3. When WebAuthn succeeds with a genuine platform authenticator (UV required), Admin Panel opens directly
 *    and PIN UI / /api/security/verifyPin are NEVER rendered or requested.
 * 4. PIN fallback renders ONLY after WebAuthn unavailable, cancelled (NotAllowedError), or verification failure,
 *    records PIN_FALLBACK_USED in audit logs, and NEVER displays Primary Device Approval or Emergency Recovery buttons.
 * 5. Dedicated protected routes (?owner_recovery=1 & ?master_key_approve=1) remain intact without PIN-screen shortcuts.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import express from 'express';
import argon2 from 'argon2';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const playwright = require('/usr/local/share/bun-global/node_modules/playwright');

const TEST_ACCESS_CODE = '#NiapolorBrowserStage2!';
const TEST_PIN = '852963';
const CHROMIUM_EXEC = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';

function assertTrue(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

function assertEq<T>(actual: T, expected: T, msg: string): void {
  if (actual !== expected) {
    throw new Error(`Assertion failed: ${msg} (expected=${String(expected)}, actual=${String(actual)})`);
  }
}

async function enterSixDigitPin(page: any, pin: string): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await page.fill(`#pin-${i}`, pin[i]);
  }
}

async function run(): Promise<void> {
  const distDir = path.resolve(process.cwd(), 'dist');
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    throw new Error('dist/index.html not found — run `npm run build` before running browser E2E test.');
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'niapolor-vault-ui-e2e-'));
  let server: http.Server | null = null;
  let browser: any = null;

  try {
    process.env.ECHOX_DISABLE_LISTEN = '1';
    process.env.DATA_DIR = tmpDir;
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '';
    process.env.UPSTASH_REDIS_REST_URL = '';
    process.env.UPSTASH_REDIS_REST_TOKEN = '';
    process.env.ECHOX_SECURITY_HMAC_SECRET = 'niapolor_browser_e2e_hmac_secret_stage2_2026_verified';

    const pinHash = await argon2.hash(TEST_PIN, { type: argon2.argon2id });
    const accessHash = await argon2.hash(TEST_ACCESS_CODE, { type: argon2.argon2id });
    fs.writeFileSync(
      path.join(tmpDir, 'central_security_config.json'),
      JSON.stringify({
        access_code_argon2: accessHash,
        pin_argon2: pinHash,
        updated_at: new Date().toISOString(),
        history: [{ type: 'E2E_SEED', timestamp: new Date().toISOString() }],
      }),
      'utf-8'
    );

    const serverMod = await import('../server');
    await serverMod.ensureServerInitialized();

    // Serve the compiled frontend dist bundle on the same Express app origin for real full-stack browser E2E
    serverMod.app.use(express.static(distDir));
    serverMod.app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ success: false, error: 'Not found' });
      }
      return res.sendFile(path.join(distDir, 'index.html'));
    });

    server = await new Promise<http.Server>((resolve) => {
      const s = serverMod.app.listen(0, 'localhost', () => resolve(s));
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind localhost port');
    const baseUrl = `http://localhost:${addr.port}`;

    browser = await playwright.chromium.launch({
      executablePath: CHROMIUM_EXEC,
      headless: true,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });

    const context = await browser.newContext({
      viewport: { width: 1280, height: 860 },
      locale: 'ar-TN',
    });
    const page = await context.newPage();

    // Enable CDP Virtual Authenticator (Platform Authenticator supporting UV)
    const cdp = await context.newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });

    // Instrument DOM watcher in every page load to catch ANY unauthorized PIN rendering
    await page.addInitScript(`
      window.__pinRenderCount = 0;
      window.addEventListener('DOMContentLoaded', function () {
        function checkPinDom() {
          if (document.getElementById('pin-0') || document.querySelector('[data-testid="vault-pin-fallback-banner"]')) {
            window.__pinRenderCount += 1;
          }
        }
        checkPinDom();
        new MutationObserver(checkPinDom).observe(document.documentElement, { childList: true, subtree: true });
      });
    `);

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('header, main', { timeout: 10000 });
    await page.waitForTimeout(300);

    // ---------------------------------------------------------
    // 1. Opening Vault MUST render Step 1 Secret Access Code (never PIN-first or bypass buttons)
    // ---------------------------------------------------------
    console.log('[E2E] 1. Verify Vault opens at Step 1 Secret Access Code (never PIN-first)...');
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('open_echox_vault')));
    await page.waitForSelector('#vault-access-code-input', { state: 'visible', timeout: 5000 });

    assertEq(await page.locator('#pin-0').count(), 0, 'Step 1 renders ZERO PIN boxes');
    assertEq(
      await page.locator('text=وضع الهاتف الرئيسي: الموافقة على جهاز معلق').count(),
      0,
      'Step 1 renders ZERO Primary Device approval buttons'
    );
    assertEq(
      await page.locator('text=استعادة ملكية المالك الطارئة').count(),
      0,
      'Step 1 renders ZERO Emergency Recovery buttons'
    );

    // Wrong access code stays on Step 1
    await page.fill('#vault-access-code-input', '#WrongSecretCode999');
    await page.click('button:has-text("تحقق من الشيفرة والمتابعة بـ Passkey")');
    await page.waitForSelector('text=رمز الوصول غير صحيح', { timeout: 5000 });
    assertEq(await page.locator('#vault-access-code-input').count(), 1, 'Wrong code keeps Step 1 open');
    assertEq(await page.locator('#pin-0').count(), 0, 'Wrong code never exposes PIN screen');

    // ---------------------------------------------------------
    // 2. Fresh vault (no Primary Device registered yet): Step 1 -> auto WebAuthn check (NO_ACTIVE_PRIMARY_DEVICE) -> clean PIN fallback (no bypass buttons) + PIN_FALLBACK_USED
    // ---------------------------------------------------------
    console.log('[E2E] 2. Fresh vault without Master Key transitions Step 1 -> WebAuthn check -> PIN fallback...');
    await page.fill('#vault-access-code-input', TEST_ACCESS_CODE);
    const verifyAccessPromise1 = page.waitForResponse(
      (r: any) => r.url().includes('/api/security/verifyAccessCode') && r.request().method() === 'POST'
    );
    const waOptsPromise1 = page.waitForResponse(
      (r: any) => r.url().includes('/api/security/webauthn-login/options') && r.request().method() === 'POST'
    );
    await page.click('button:has-text("تحقق من الشيفرة والمتابعة بـ Passkey")');
    await verifyAccessPromise1;
    await waOptsPromise1;

    await page.waitForSelector('[data-testid="vault-pin-fallback-banner"]', { state: 'visible', timeout: 5000 });
    assertEq(await page.locator('#pin-0').count(), 1, 'Fallback PIN screen renders 6 PIN boxes after WebAuthn check');
    assertEq(
      await page.locator('text=وضع الهاتف الرئيسي: الموافقة على جهاز معلق').count(),
      0,
      'Fallback PIN screen removes Primary Device approval bypass button'
    );
    assertEq(
      await page.locator('text=استعادة ملكية المالك الطارئة').count(),
      0,
      'Fallback PIN screen removes Emergency Recovery bypass button'
    );

    await enterSixDigitPin(page, TEST_PIN);
    const verifyPinPromise1 = page.waitForResponse(
      (r: any) => r.url().includes('/api/security/verifyPin') && r.request().method() === 'POST',
      { timeout: 8000 }
    );
    await page.click('button:has-text("تأكيد الدخول بالـ PIN البديل")');
    const verifyPinRes1 = await verifyPinPromise1;
    assertEq(verifyPinRes1.status(), 200, 'PIN fallback verified on backend (200)');
    const verifyPinPayload1 = JSON.parse(verifyPinRes1.request().postData() || '{}');
    assertEq(verifyPinPayload1.webauthnFallbackUsed, true, 'verifyPin sends webauthnFallbackUsed: true');

    // Admin panel opens after unlock
    await page.waitForFunction(() => window.location.pathname.includes('/owner/dashboard'), { timeout: 8000 });

    // Confirm PIN_FALLBACK_USED event recorded
    const auditLogs1 = await page.evaluate(async () => {
      const res = await fetch('/api/admin/security/audit-logs', { credentials: 'same-origin' });
      return res.json();
    });
    assertTrue(
      Array.isArray(auditLogs1.entries) && auditLogs1.entries.some((l: any) => l.event === 'PIN_FALLBACK_USED'),
      'PIN_FALLBACK_USED audit event recorded'
    );

    // ---------------------------------------------------------
    // 3. Enroll a genuine WebAuthn Primary Device via Security Center using Virtual Platform Authenticator
    // ---------------------------------------------------------
    console.log('[E2E] 3. Enroll genuine WebAuthn Passkey via Navigator Credential API...');
    const enrollRes = await page.evaluate(`(async function () {
      function readCookie(name) {
        var part = document.cookie
          .split(';')
          .map(function (x) { return x.trim(); })
          .find(function (x) { return x.indexOf(name + '=') === 0; });
        return part ? decodeURIComponent(part.slice(name.length + 1)) : '';
      }
      function b64ToBuf(b64u) {
        var p = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4);
        var s = atob(p);
        var a = new Uint8Array(s.length);
        for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
        return a.buffer;
      }
      function bufToB64(buf) {
        var bytes = new Uint8Array(buf);
        var str = '';
        for (var i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
        return btoa(str).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/g, '');
      }
      var csrf = readCookie('echox_csrf');

      var optR = await fetch('/api/owner-security/master-key/register/options', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: JSON.stringify({ label: 'Virtual Galaxy A05 Passkey' }),
      });
      var optJson = await optR.json();
      if (!optR.ok) return { ok: false, step: 'options', optJson: optJson };

      var pk = optJson.publicKey;
      var cred = await navigator.credentials.create({
        publicKey: {
          challenge: b64ToBuf(pk.challenge),
          rp: pk.rp,
          user: Object.assign({}, pk.user, { id: b64ToBuf(pk.user.id) }),
          pubKeyCredParams: pk.pubKeyCredParams,
          timeout: pk.timeout || 60000,
          attestation: pk.attestation || 'none',
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            residentKey: 'preferred',
            userVerification: 'required',
          },
        },
      });

      var att = cred.response;
      var verR = await fetch('/api/owner-security/master-key/register/verify', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: JSON.stringify({
          challengeId: optJson.challengeId,
          label: 'Virtual Galaxy A05 Passkey',
          deviceModelLabel: 'Samsung Galaxy A05',
          osLabel: 'Android 15',
          credential: {
            id: cred.id,
            rawId: bufToB64(cred.rawId),
            attestationObject: bufToB64(att.attestationObject),
            clientDataJSON: bufToB64(att.clientDataJSON),
            authenticatorAttachment: cred.authenticatorAttachment || 'platform',
          },
        }),
      });
      return verR.json();
    })()`);
    assertEq(enrollRes.success, true, `Primary Device Passkey enrolled successfully (${JSON.stringify(enrollRes)})`);

    // Lock & hide vault cleanly
    await page.click('button:has-text("قفل وإخفاء")');
    await page.waitForFunction(() => window.location.pathname === '/', { timeout: 5000 });

    // ---------------------------------------------------------
    // 4. REQUIRED SEQUENCE TEST: Step 1 Access Code -> Auto WebAuthn Succeeds -> Direct Admin Panel (PIN NEVER SHOWN OR CALLED)
    // ---------------------------------------------------------
    console.log('[E2E] 4. Verify WebAuthn success grants Admin Panel directly with ZERO PIN display or call...');
    let verifyPinRequestsDuringWebAuthn = 0;
    const pinSpy = (req: any) => {
      if (req.url().includes('/api/security/verifyPin')) {
        verifyPinRequestsDuringWebAuthn += 1;
      }
    };
    page.on('request', pinSpy);
    await page.evaluate(() => {
      (window as any).__pinRenderCount = 0;
    });

    await page.evaluate(() => window.dispatchEvent(new CustomEvent('open_echox_vault')));
    await page.waitForSelector('#vault-access-code-input', { state: 'visible', timeout: 5000 });
    await page.fill('#vault-access-code-input', TEST_ACCESS_CODE);

    const waVerifyPromise = page.waitForResponse(
      (r: any) => r.url().includes('/api/security/webauthn-login/verify') && r.request().method() === 'POST'
    );
    await page.click('button:has-text("تحقق من الشيفرة والمتابعة بـ Passkey")');
    const waVerifyRes = await waVerifyPromise;
    assertEq(waVerifyRes.status(), 200, 'WebAuthn login assertion verified server-side (200)');

    await page.waitForFunction(() => window.location.pathname.includes('/owner/dashboard'), { timeout: 8000 });
    const pinRenderCountDuringWebAuthn = await page.evaluate(() => (window as any).__pinRenderCount);
    page.off('request', pinSpy);

    assertEq(pinRenderCountDuringWebAuthn, 0, 'PIN UI was NEVER rendered during successful WebAuthn login');
    assertEq(verifyPinRequestsDuringWebAuthn, 0, '/api/security/verifyPin was NEVER called during successful WebAuthn login');

    // Lock & hide vault before fallback tests
    await page.click('button:has-text("قفل وإخفاء")');
    await page.waitForFunction(() => window.location.pathname === '/', { timeout: 5000 });

    // ---------------------------------------------------------
    // 5. CANCELLED WebAuthn (NotAllowedError) -> Transitions ONLY after cancellation to PIN fallback + PIN_FALLBACK_USED
    // ---------------------------------------------------------
    console.log('[E2E] 5. Verify WebAuthn cancellation triggers PIN fallback and logs PIN_FALLBACK_USED...');
    await page.evaluate(() => {
      const origGet = navigator.credentials.get.bind(navigator.credentials);
      (window as any).__origCredGet = origGet;
      (navigator.credentials as any).get = async () => {
        throw new DOMException('User cancelled Passkey prompt', 'NotAllowedError');
      };
      (window as any).__pinRenderCount = 0;
    });

    await page.evaluate(() => window.dispatchEvent(new CustomEvent('open_echox_vault')));
    await page.waitForSelector('#vault-access-code-input', { state: 'visible', timeout: 5000 });
    assertEq(await page.locator('#pin-0').count(), 0, 'Before Access Code, PIN is still hidden');

    await page.fill('#vault-access-code-input', TEST_ACCESS_CODE);
    await page.click('button:has-text("تحقق من الشيفرة والمتابعة بـ Passkey")');

    await page.waitForSelector('[data-testid="vault-pin-fallback-banner"]', { state: 'visible', timeout: 5000 });
    assertEq(await page.locator('#pin-0').count(), 1, 'After WebAuthn cancellation, PIN fallback appears');
    assertTrue(
      (await page.locator('button:has-text("إعادة محاولة التحقق عبر Passkey")').count()) === 1,
      'Retry Passkey option shown on recoverable cancellation'
    );
    assertEq(
      await page.locator('text=وضع الهاتف الرئيسي: الموافقة على جهاز معلق').count(),
      0,
      'Cancelled WebAuthn fallback PIN screen has NO Primary Device bypass button'
    );
    assertEq(
      await page.locator('text=استعادة ملكية المالك الطارئة').count(),
      0,
      'Cancelled WebAuthn fallback PIN screen has NO Emergency Recovery bypass button'
    );

    await enterSixDigitPin(page, TEST_PIN);
    const verifyPinPromise2 = page.waitForResponse(
      (r: any) => r.url().includes('/api/security/verifyPin') && r.request().method() === 'POST'
    );
    await page.click('button:has-text("تأكيد الدخول بالـ PIN البديل")');
    const verifyPinRes2 = await verifyPinPromise2;
    const verifyPinStatus2 = verifyPinRes2.status();
    assertTrue(
      verifyPinStatus2 === 200 || verifyPinStatus2 === 202,
      `PIN fallback accepted on backend after cancellation (got ${verifyPinStatus2})`
    );
    const verifyPinPayload2 = JSON.parse(verifyPinRes2.request().postData() || '{}');
    assertEq(verifyPinPayload2.webauthnFallbackUsed, true, 'Cancelled fallback sends webauthnFallbackUsed: true');
    assertEq(
      verifyPinPayload2.webauthnFallbackReason,
      'WEBAUTHN_CANCELLED_OR_TIMEOUT',
      'Sends WEBAUTHN_CANCELLED_OR_TIMEOUT reason'
    );

    // Restore original navigator.credentials.get so Primary Device sign-off or retry can proceed
    await page.evaluate(() => {
      if ((window as any).__origCredGet) {
        (navigator.credentials as any).get = (window as any).__origCredGet;
      }
    });

    if (verifyPinStatus2 === 202) {
      // Stage 2 untrusted-device protection triggers awaiting_approval; 7-day Primary Device cooldown blocks approving new devices
      await page.waitForSelector('button:has-text("التوقيع مباشرة بهذا الجهاز الرئيسي")', { state: 'visible', timeout: 5000 });
      assertEq(await page.locator('text=العودة لشاشة PIN').count(), 0, 'Awaiting approval has ZERO Return-to-PIN shortcut');
      const decidePromise = page.waitForResponse(
        (r: any) => r.url().includes('/api/owner-security/master-key/approval/decide') && r.request().method() === 'POST',
        { timeout: 8000 }
      );
      await page.click('button:has-text("التوقيع مباشرة بهذا الجهاز الرئيسي")');
      const decideRes = await decidePromise;
      const decideJson = await decideRes.json().catch(() => ({}));
      assertEq(decideRes.status(), 403, `7-day Primary Device cooldown blocks approving untrusted device (${JSON.stringify(decideJson)})`);
      assertEq(Boolean(decideJson.cooldownActive), true, '7-day cooldown flag returned truthfully');
      await page.click('button:has-text("العودة لبداية الدخول")');
      await page.waitForSelector('#vault-access-code-input', { state: 'visible', timeout: 5000 });
      await page.click('button:has-text("إلغاء وإخفاء")');
    } else {
      await page.waitForFunction(() => window.location.pathname.includes('/owner/dashboard'), { timeout: 8000 });
      await page.click('button:has-text("قفل وإخفاء")');
      await page.waitForFunction(() => window.location.pathname === '/', { timeout: 5000 });
    }

    // ---------------------------------------------------------
    // 6. FAILED WebAuthn Server Verification -> Server 403 rejects bad signature -> PIN fallback -> Retry Passkey succeeds
    // ---------------------------------------------------------
    console.log('[E2E] 6. Verify invalid WebAuthn signature fails server check (403) -> PIN fallback -> Retry succeeds...');
    await page.route('**/api/security/webauthn-login/verify', async (route: any) => {
      const req = route.request();
      const body = JSON.parse(req.postData() || '{}');
      if (body?.assertion?.signature) {
        body.assertion.signature = 'AAAA' + body.assertion.signature.slice(4);
      }
      await route.continue({ postData: JSON.stringify(body) });
    });

    await page.evaluate(() => window.dispatchEvent(new CustomEvent('open_echox_vault')));
    await page.waitForSelector('#vault-access-code-input', { state: 'visible', timeout: 5000 });
    await page.fill('#vault-access-code-input', TEST_ACCESS_CODE);

    const waVerifyFailPromise = page.waitForResponse(
      (r: any) => r.url().includes('/api/security/webauthn-login/verify') && r.request().method() === 'POST'
    );
    await page.click('button:has-text("تحقق من الشيفرة والمتابعة بـ Passkey")');
    const waVerifyFailRes = await waVerifyFailPromise;
    assertEq(waVerifyFailRes.status(), 403, 'Server rejects tampered WebAuthn signature with 403');
    await page.waitForSelector('[data-testid="vault-pin-fallback-banner"]', { state: 'visible', timeout: 5000 });

    // Remove route tamper and verify "Retry Passkey" succeeds directly without PIN
    await page.unroute('**/api/security/webauthn-login/verify');
    const waRetryPromise = page.waitForResponse(
      (r: any) => r.url().includes('/api/security/webauthn-login/verify') && r.request().method() === 'POST'
    );
    await page.click('button:has-text("إعادة محاولة التحقق عبر Passkey")');
    const waRetryRes = await waRetryPromise;
    assertEq(waRetryRes.status(), 200, 'Retry Passkey with genuine signature succeeds directly (200)');
    await page.waitForFunction(() => window.location.pathname.includes('/owner/dashboard'), { timeout: 8000 });

    await page.click('button:has-text("قفل وإخفاء")');
    await page.waitForFunction(() => window.location.pathname === '/', { timeout: 5000 });

    // ---------------------------------------------------------
    // 7. Protected dedicated flows (?owner_recovery=1 & ?master_key_approve=1) work & lack PIN shortcut
    // ---------------------------------------------------------
    console.log('[E2E] 7. Verify dedicated protected flows remain isolated without PIN shortcuts...');
    await page.goto(`${baseUrl}/?owner_recovery=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=استعادة الملكية الطارئة المستقلة', { timeout: 8000 });
    assertEq(await page.locator('text=العودة لشاشة PIN').count(), 0, 'Recovery modal has ZERO Return-to-PIN shortcut');

    await page.goto(`${baseUrl}/?master_key_approve=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('text=وضع الهاتف الرئيسي: الموافقة التشفيرية على الأجهزة', { timeout: 8000 });
    assertEq(await page.locator('text=العودة لشاشة PIN').count(), 0, 'Phone Queue modal has ZERO Return-to-PIN shortcut');

    console.log('✅ ALL BROWSER E2E VAULT LOGIN SEQUENCE TESTS PASSED!');
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}

run().catch((err) => {
  console.error('❌ vaultLoginUiFlow.test.ts failed:', err);
  process.exit(1);
});
