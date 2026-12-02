/**
 * NIAPOLOR Stage 2 — Final Owner Authentication & Security Architecture Verification Suite
 *
 * Tests all 15 Stage 2 requirements end-to-end against the real Express app:
 * - Locked sequence: Access Code -> gateToken -> Automatic WebAuthn -> PIN bypass OR PIN fallback
 * - Layer A: Post-login Risk Assessment (IP changes never trigger risk/compromise)
 * - Layer B: Strictly 1 Primary Device invariant, 7-day cooldown, Gmail blocked from device approval,
 *            Atomic Primary Device Transfer, strict WebAuthn UV/BE/BS/signCount/isDeviceBound checks
 * - Layer C: 10x 8-digit Argon2id recovery codes + atomic regeneration, 14+ char passphrase,
 *            Gmail notifications only + Pending Manual Review ticket workflow
 * - Layer D: WebAuthn-enforced Access Code & PIN updates, 7-day untrusted security export hold
 * - Layer E: 15-minute access token + 5-day rotating refresh + replay revocation + audit/dual notifications
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import crypto from 'crypto';
import argon2 from 'argon2';
import { registerTestEmailSink } from '../server/securityMailer';
import { resetOwnerProtectionMemoryCacheForTest } from '../server/ownerProtectionEngine';

const INITIAL_ACCESS_CODE = '#NiapolorStage2Secret!';
const INITIAL_PIN = '741852';

function assertTrue(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

function assertEq<T>(actual: T, expected: T, msg: string): void {
  if (actual !== expected) {
    throw new Error(`Assertion failed: ${msg} (expected=${String(expected)}, actual=${String(actual)})`);
  }
}

function b64u(buf: Buffer | Uint8Array): string {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function cborHead(major: number, val: number): Buffer {
  const m = (major & 0x07) << 5;
  if (val < 24) return Buffer.from([m | val]);
  if (val < 0x100) return Buffer.from([m | 24, val]);
  if (val < 0x10000) {
    const b = Buffer.alloc(3);
    b[0] = m | 25;
    b.writeUInt16BE(val, 1);
    return b;
  }
  const b = Buffer.alloc(5);
  b[0] = m | 26;
  b.writeUInt32BE(val, 1);
  return b;
}

function cborInt(n: number): Buffer {
  if (n >= 0) return cborHead(0, n);
  return cborHead(1, -1 - n);
}

function cborBytes(buf: Buffer): Buffer {
  return Buffer.concat([cborHead(2, buf.length), buf]);
}

function cborText(str: string): Buffer {
  const b = Buffer.from(str, 'utf8');
  return Buffer.concat([cborHead(3, b.length), b]);
}

function cborMap(entries: Array<[Buffer, Buffer]>): Buffer {
  return Buffer.concat([cborHead(5, entries.length), ...entries.flat()]);
}

interface SimDevice {
  credentialId: string;
  credentialIdBuf: Buffer;
  privateKey: crypto.KeyObject;
  publicKey: crypto.KeyObject;
  signCount: number;
  rpId: string;
  origin: string;
}

function createSimDevice(rpId: string, origin: string): SimDevice {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const credentialIdBuf = crypto.randomBytes(32);
  return {
    credentialId: b64u(credentialIdBuf),
    credentialIdBuf,
    privateKey,
    publicKey,
    signCount: 1,
    rpId,
    origin,
  };
}

function buildRegCredential(
  device: SimDevice,
  challengeB64u: string,
  opts?: { userVerified?: boolean; backupEligible?: boolean; backupState?: boolean }
) {
  const jwk = device.publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  const coseKey = cborMap([
    [cborInt(1), cborInt(2)],
    [cborInt(3), cborInt(-7)],
    [cborInt(-1), cborInt(1)],
    [cborInt(-2), cborBytes(Buffer.from(jwk.x, 'base64url'))],
    [cborInt(-3), cborBytes(Buffer.from(jwk.y, 'base64url'))],
  ]);

  const rpIdHash = crypto.createHash('sha256').update(device.rpId, 'utf8').digest();
  let flagsByte = 0x01 | 0x40; // UP | AT
  if (opts?.userVerified !== false) flagsByte |= 0x04; // UV
  if (opts?.backupEligible === true) flagsByte |= 0x08; // BE
  if (opts?.backupState === true) flagsByte |= 0x10; // BS
  const signCountBuf = Buffer.alloc(4);
  signCountBuf.writeUInt32BE(device.signCount, 0);
  const aaguid = Buffer.alloc(16, 0x2a);
  const credLenBuf = Buffer.alloc(2);
  credLenBuf.writeUInt16BE(device.credentialIdBuf.length, 0);

  const authData = Buffer.concat([
    rpIdHash,
    Buffer.from([flagsByte]),
    signCountBuf,
    aaguid,
    credLenBuf,
    device.credentialIdBuf,
    coseKey,
  ]);

  const attestationObject = cborMap([
    [cborText('fmt'), cborText('none')],
    [cborText('attStmt'), cborMap([])],
    [cborText('authData'), cborBytes(authData)],
  ]);

  const clientDataJSON = Buffer.from(
    JSON.stringify({
      type: 'webauthn.create',
      challenge: challengeB64u,
      origin: device.origin,
      crossOrigin: false,
    }),
    'utf8'
  );

  return {
    id: device.credentialId,
    rawId: device.credentialId,
    attestationObject: b64u(attestationObject),
    clientDataJSON: b64u(clientDataJSON),
    authenticatorAttachment: 'platform',
  };
}

function buildAssertion(
  device: SimDevice,
  challengeB64u: string,
  opts?: { userVerified?: boolean; nextSignCount?: number; backupEligible?: boolean; backupState?: boolean }
) {
  const nextCount = opts?.nextSignCount !== undefined ? opts.nextSignCount : device.signCount + 1;
  device.signCount = nextCount;
  const rpIdHash = crypto.createHash('sha256').update(device.rpId, 'utf8').digest();
  let flagsByte = 0x01; // UP
  if (opts?.userVerified !== false) flagsByte |= 0x04;
  if (opts?.backupEligible) flagsByte |= 0x08;
  if (opts?.backupState) flagsByte |= 0x10;
  const signCountBuf = Buffer.alloc(4);
  signCountBuf.writeUInt32BE(nextCount, 0);

  const authenticatorData = Buffer.concat([rpIdHash, Buffer.from([flagsByte]), signCountBuf]);
  const clientDataJSON = Buffer.from(
    JSON.stringify({
      type: 'webauthn.get',
      challenge: challengeB64u,
      origin: device.origin,
      crossOrigin: false,
    }),
    'utf8'
  );
  const clientDataHash = crypto.createHash('sha256').update(clientDataJSON).digest();
  const signature = crypto.sign('sha256', Buffer.concat([authenticatorData, clientDataHash]), device.privateKey);

  return {
    id: device.credentialId,
    rawId: device.credentialId,
    authenticatorData: b64u(authenticatorData),
    clientDataJSON: b64u(clientDataJSON),
    signature: b64u(signature),
  };
}

class ClientSession {
  cookies = new Map<string, string>();
  csrfToken = '';
  userAgent: string;
  ipHeader: string;

  constructor(userAgent: string, ipHeader = '10.30.1.10') {
    this.userAgent = userAgent;
    this.ipHeader = ipHeader;
  }

  private captureCookies(res: Response) {
    const rawList =
      typeof (res.headers as any).getSetCookie === 'function'
        ? ((res.headers as any).getSetCookie() as string[])
        : res.headers.get('set-cookie')
        ? [res.headers.get('set-cookie') as string]
        : [];
    for (const sc of rawList) {
      const firstPart = sc.split(';')[0] || '';
      const eqIdx = firstPart.indexOf('=');
      if (eqIdx <= 0) continue;
      const name = firstPart.slice(0, eqIdx).trim();
      const val = firstPart.slice(eqIdx + 1).trim();
      if (!val || /Max-Age=0/i.test(sc)) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, val);
        if (name === 'echox_csrf') {
          this.csrfToken = decodeURIComponent(val);
        }
      }
    }
  }

  cookieHeader(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  async req(
    baseUrl: string,
    method: string,
    pathname: string,
    body?: unknown
  ): Promise<{ status: number; data: any }> {
    const headers: Record<string, string> = {
      'User-Agent': this.userAgent,
      'X-Forwarded-For': this.ipHeader,
    };
    const ck = this.cookieHeader();
    if (ck) headers['Cookie'] = ck;
    if (this.csrfToken && !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) {
      headers['X-CSRF-Token'] = this.csrfToken;
    }
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(`${baseUrl}${pathname}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    this.captureCookies(res);
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  }
}

async function getStepUpProof(baseUrl: string, client: ClientSession, device: SimDevice, actionLabel: string): Promise<string> {
  const opt = await client.req(baseUrl, 'POST', '/api/owner-security/master-key/stepup/options', { actionLabel });
  assertEq(opt.status, 200, `Step-up options issued for ${actionLabel}`);
  const ver = await client.req(baseUrl, 'POST', '/api/owner-security/master-key/stepup/verify', {
    challengeId: opt.data.challengeId,
    assertion: buildAssertion(device, opt.data.publicKey.challenge),
  });
  assertEq(ver.status, 200, `Step-up verify succeeded for ${actionLabel}`);
  return ver.data.masterKeyProof;
}

async function run(): Promise<void> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'niapolor-stage2-'));
  let server: http.Server | null = null;
  const sentEmails: Array<{ to: string; subject: string; text: string }> = [];

  try {
    process.env.ECHOX_DISABLE_LISTEN = '1';
    process.env.DATA_DIR = tmpDir;
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '';
    process.env.UPSTASH_REDIS_REST_URL = '';
    process.env.UPSTASH_REDIS_REST_TOKEN = '';
    process.env.ECHOX_SECURITY_HMAC_SECRET = 'niapolor_stage2_owner_architecture_hmac_secret_2026';

    registerTestEmailSink((msg) => {
      sentEmails.push({ to: msg.to, subject: msg.subject, text: msg.text });
    });

    const pinHash = await argon2.hash(INITIAL_PIN, { type: argon2.argon2id });
    const accessHash = await argon2.hash(INITIAL_ACCESS_CODE, { type: argon2.argon2id });
    fs.writeFileSync(
      path.join(tmpDir, 'central_security_config.json'),
      JSON.stringify({
        access_code_argon2: accessHash,
        pin_argon2: pinHash,
        updated_at: new Date().toISOString(),
        history: [{ type: 'STAGE2_SEED', timestamp: new Date().toISOString() }],
      }),
      'utf-8'
    );

    const serverMod = await import('../server');
    await serverMod.ensureServerInitialized();

    server = await new Promise<http.Server>((resolve) => {
      const s = serverMod.app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind localhost port');
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    const rpId = '127.0.0.1';
    const origin = baseUrl;

    const ownerPhone = new ClientSession(
      'Mozilla/5.0 (Linux; Android 15; SM-A055F) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36',
      '10.30.1.15'
    );

    // 1. Access Code -> gateToken only (zero session cookies, zero admin access)
    console.log('[Stage2] 1. Step 1 Secret Access Code issues single-use gateToken only...');
    const step1 = await ownerPhone.req(baseUrl, 'POST', '/api/security/verifyAccessCode', { code: INITIAL_ACCESS_CODE });
    assertEq(step1.status, 200, 'Secret Access Code accepted');
    assertTrue(Boolean(step1.data.gateToken), 'gateToken issued');
    assertTrue(!ownerPhone.cookies.has('__session'), 'No __session after Access Code alone');
    assertTrue(!ownerPhone.cookies.has('niapolor_refresh'), 'No refresh cookie after Access Code alone');
    const noPinOverview = await ownerPhone.req(baseUrl, 'GET', '/api/owner-security/overview');
    assertEq(noPinOverview.status, 401, 'Overview remains 401 after Access Code alone');

    // Before registering Primary Device, webauthn-login/options reports available: false -> fallback to PIN
    const preWebAuthnOpts = await ownerPhone.req(baseUrl, 'POST', '/api/security/webauthn-login/options', {
      gateToken: step1.data.gateToken,
    });
    assertEq(preWebAuthnOpts.status, 200, 'WebAuthn login options reachable');
    assertEq(preWebAuthnOpts.data.available, false, 'WebAuthn unavailable before Primary Device registered');

    const bootPin = await ownerPhone.req(baseUrl, 'POST', '/api/security/verifyPin', {
      pin: INITIAL_PIN,
      gateToken: step1.data.gateToken,
    });
    assertEq(bootPin.status, 200, 'Bootstrap PIN login succeeds');

    // 2 & 8. WebAuthn validation (reject UV=false, reject !BE && BS, register device-bound BE=0/BS=0 Primary Device)
    console.log('[Stage2] 2 & 8. WebAuthn property enforcement (UV, !BE && BS, isDeviceBound, signCount) + Auto WebAuthn Login...');
    const regOpt = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/master-key/register/options', {
      label: 'Primary Samsung Galaxy A05',
      deviceModelLabel: 'Samsung Galaxy A05',
      osLabel: 'Android 15',
    });
    assertEq(regOpt.status, 200, 'Primary registration options issued');

    const badDevice = createSimDevice(rpId, origin);
    const badNoUv = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/master-key/register/verify', {
      challengeId: regOpt.data.challengeId,
      credential: buildRegCredential(badDevice, regOpt.data.publicKey.challenge, { userVerified: false }),
      deviceModelLabel: 'Bad Device',
    });
    assertEq(badNoUv.status, 403, 'Registration without UV=true rejected');

    const badFlags = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/master-key/register/verify', {
      challengeId: regOpt.data.challengeId,
      credential: buildRegCredential(badDevice, regOpt.data.publicKey.challenge, {
        userVerified: true,
        backupEligible: false,
        backupState: true,
      }),
      deviceModelLabel: 'Bad Flags Device',
    });
    assertEq(badFlags.status, 403, 'Registration with invalid (!BE && BS) flags rejected');

    const primaryKey1 = createSimDevice(rpId, origin);
    const goodReg = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/master-key/register/verify', {
      challengeId: regOpt.data.challengeId,
      credential: buildRegCredential(primaryKey1, regOpt.data.publicKey.challenge, {
        userVerified: true,
        backupEligible: false,
        backupState: false,
      }),
      label: 'Primary Samsung Galaxy A05',
      deviceModelLabel: 'Samsung Galaxy A05',
      osLabel: 'Android 15',
    });
    assertEq(goodReg.status, 200, 'Device-bound Primary Device registered cleanly');

    // 5. Strictly 1 Active Primary Device invariant
    console.log('[Stage2] 5. Strictly 1 Active Primary Device invariant...');
    const dupRegProof = await getStepUpProof(baseUrl, ownerPhone, primaryKey1, 'register_second_primary');
    const secondRegBlocked = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/master-key/register/options', {
      label: 'Second Key',
      isReplacement: false,
      masterKeyProof: dupRegProof,
    });
    assertEq(secondRegBlocked.status, 409, 'Registering second active Primary Device blocked with 409');

    const revokeProof = await getStepUpProof(baseUrl, ownerPhone, primaryKey1, 'revoke_sole_primary');
    const revokeSoleBlocked = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/master-key/revoke', {
      keyId: goodReg.data.masterKey.keyId,
      masterKeyProof: revokeProof,
    });
    assertEq(revokeSoleBlocked.status, 409, 'Revoking the sole active Primary Device blocked with 409');

    // Verify Automatic Step 2 WebAuthn login (NO PIN required!) + signCount regression guard
    const step1Auto = await ownerPhone.req(baseUrl, 'POST', '/api/security/verifyAccessCode', {
      code: INITIAL_ACCESS_CODE,
    });
    assertEq(step1Auto.status, 200, 'Access Code accepted for auto WebAuthn flow');
    assertEq(step1Auto.data.webauthnLoginAvailable, true, 'verifyAccessCode reports webauthnLoginAvailable=true');

    const autoOpts = await ownerPhone.req(baseUrl, 'POST', '/api/security/webauthn-login/options', {
      gateToken: step1Auto.data.gateToken,
    });
    assertEq(autoOpts.data.available, true, 'Auto WebAuthn options issued');

    // Test signCount regression rejection (signCount = 1 <= stored 1)
    const clonedTry = await ownerPhone.req(baseUrl, 'POST', '/api/security/webauthn-login/verify', {
      gateToken: step1Auto.data.gateToken,
      challengeId: autoOpts.data.challengeId,
      assertion: buildAssertion(primaryKey1, autoOpts.data.publicKey.challenge, { nextSignCount: 1 }),
    });
    assertEq(clonedTry.status, 403, 'Cloned/regressed signCount assertion rejected with 403');
    primaryKey1.signCount = 5;

    // Now fresh WebAuthn auto login challenge succeeds immediately without PIN
    const autoOpts2 = await ownerPhone.req(baseUrl, 'POST', '/api/security/webauthn-login/options', {
      gateToken: step1Auto.data.gateToken,
    });
    const autoVer = await ownerPhone.req(baseUrl, 'POST', '/api/security/webauthn-login/verify', {
      gateToken: step1Auto.data.gateToken,
      challengeId: autoOpts2.data.challengeId,
      assertion: buildAssertion(primaryKey1, autoOpts2.data.publicKey.challenge),
    });
    assertEq(autoVer.status, 200, 'Automatic WebAuthn login succeeds immediately without PIN prompt');
    assertEq(autoVer.data.skipPinRequired, true, 'skipPinRequired flag true');
    assertEq(autoVer.data.authMethod, 'webauthn', 'authMethod=webauthn');

    // Replay of consumed gateToken must fail
    const replayGateTry = await ownerPhone.req(baseUrl, 'POST', '/api/security/verifyPin', {
      pin: INITIAL_PIN,
      gateToken: step1Auto.data.gateToken,
    });
    assertEq(replayGateTry.status, 403, 'Single-use gateToken cannot be replayed after WebAuthn login');

    // 14. Verify 15-minute access token TTL
    const sessionCookieVal = decodeURIComponent(ownerPhone.cookies.get('__session') || '');
    assertTrue(sessionCookieVal.startsWith('v2.'), 'Signed session uses v2 payload with embedded expiry');
    const cookieParts = sessionCookieVal.split('.');
    assertEq(cookieParts.length, 6, 'Signed v2 session cookie has 6 parts');
    assertEq(Number(cookieParts[3]) - Number(cookieParts[2]), 15 * 60 * 1000, 'Access token TTL is exactly 15 minutes');

    // 3. Step 3B WebAuthn Fallback -> PIN logs PIN_FALLBACK_USED
    console.log('[Stage2] 3 & 4. Step 3B PIN fallback logs PIN_FALLBACK_USED + Layer A IP-agnostic Risk Assessment...');
    // First register current phone as trusted device after advancing 7 days? Wait: right now cooldown MUST block it!
    const cooldownProof = await getStepUpProof(baseUrl, ownerPhone, primaryKey1, 'register_trusted_device');
    const blockedTrustedEarly = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/devices/register', {
      confirmTrust: true,
      name: 'Owner Phone Trusted',
      masterKeyProof: cooldownProof,
    });
    assertEq(blockedTrustedEarly.status, 403, 'Layer B: 7-day Primary Device cooldown blocks registering trusted device early');

    // Advance primaryActivatedAt past 7 days to register trusted phone for Step 3B fallback & IP risk test
    const vaultPath = path.join(tmpDir, 'owner_protection_vault.json');
    const vaultData1 = JSON.parse(fs.readFileSync(vaultPath, 'utf-8'));
    for (const mk of vaultData1.masterKeys) {
      if (!mk.revokedAt) mk.primaryActivatedAt = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
    }
    fs.writeFileSync(vaultPath, JSON.stringify(vaultData1), 'utf-8');
    resetOwnerProtectionMemoryCacheForTest();

    const trustProof = await getStepUpProof(baseUrl, ownerPhone, primaryKey1, 'register_trusted_device');
    const trustPhoneOk = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/devices/register', {
      confirmTrust: true,
      name: 'Owner Galaxy A05',
      masterKeyProof: trustProof,
    });
    assertEq(trustPhoneOk.status, 200, 'Trusted device registered after 7-day Primary Device cooldown');

    // Fallback PIN login from DIFFERENT IP -> must succeed, log PIN_FALLBACK_USED, and IP change adds 0 risk!
    ownerPhone.ipHeader = '198.51.100.222';
    const step1Fb = await ownerPhone.req(baseUrl, 'POST', '/api/security/verifyAccessCode', { code: INITIAL_ACCESS_CODE });
    const pinFb = await ownerPhone.req(baseUrl, 'POST', '/api/security/verifyPin', {
      pin: INITIAL_PIN,
      gateToken: step1Fb.data.gateToken,
      webauthnFallbackUsed: true,
      webauthnFallbackReason: 'UserCancelled',
    });
    assertEq(pinFb.status, 200, 'PIN fallback succeeds cleanly');
    assertEq(pinFb.data.pinFallbackUsed, true, 'pinFallbackUsed reported');
    assertTrue(pinFb.data.riskAssessment.level === 'low', 'IP change + fallback on trusted device keeps risk low (IP never penalized)');
    assertTrue(!pinFb.data.riskAssessment.factors.some((f: string) => /IP/i.test(f)), 'Risk factors contain zero IP penalties');

    // 7. Atomic Primary Device Transfer
    console.log('[Stage2] 7. Atomic Primary Device Transfer (old revoked, new active, 7-day wait reset)...');
    const trProof = await getStepUpProof(baseUrl, ownerPhone, primaryKey1, 'transfer_primary_device');
    const trOpts = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/master-key/transfer/options', {
      label: 'New Primary Galaxy S25',
      deviceModelLabel: 'Galaxy S25',
      osLabel: 'Android 16',
      masterKeyProof: trProof,
    });
    assertEq(trOpts.status, 200, 'Atomic transfer options issued');
    const primaryKey2 = createSimDevice(rpId, origin);
    const trVer = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/master-key/transfer/verify', {
      challengeId: trOpts.data.challengeId,
      credential: buildRegCredential(primaryKey2, trOpts.data.publicKey.challenge, {
        userVerified: true,
        backupEligible: false,
        backupState: false,
      }),
      label: 'New Primary Galaxy S25',
      deviceModelLabel: 'Galaxy S25',
      osLabel: 'Android 16',
    });
    assertEq(trVer.status, 200, 'Atomic Primary Device Transfer succeeded');

    const overviewAfterTransfer = await ownerPhone.req(baseUrl, 'GET', '/api/owner-security/overview');
    assertEq(overviewAfterTransfer.data.overview.primaryDeviceCooldown.activePrimaryCount, 1, 'Strictly 1 active Primary Device after transfer');
    assertEq(overviewAfterTransfer.data.overview.primaryDeviceCooldown.cooldownActive, true, '7-day wait reset immediately upon transfer');
    const oldKeyEntry = overviewAfterTransfer.data.overview.masterKeys.find((k: any) => k.keyId === goodReg.data.masterKey.keyId);
    assertEq(oldKeyEntry.revokedReason, 'ATOMIC_PRIMARY_DEVICE_TRANSFER', 'Old Primary Device revoked atomically');
    const newKeyEntry = overviewAfterTransfer.data.overview.masterKeys.find((k: any) => !k.revokedAt);
    assertEq(newKeyEntry.isDeviceBound, true, 'Device-bound WebAuthn flag recorded');

    // 9 & 10. 10x 8-digit Recovery Codes + Atomic Regeneration + 14+ char Passphrase
    console.log('[Stage2] 9 & 10. 10x 8-digit Argon2id recovery codes + 14+ char passphrase...');
    const proofCodes1 = await getStepUpProof(baseUrl, ownerPhone, primaryKey2, 'regen_1');
    const codes1Res = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/recovery-codes/regenerate', {
      masterKeyProof: proofCodes1,
    });
    assertEq(codes1Res.status, 200, 'First batch of recovery codes generated');
    assertEq(codes1Res.data.recoveryCodes.length, 10, 'Exactly 10 recovery codes generated');
    assertTrue(codes1Res.data.recoveryCodes.every((c: string) => /^\d{8}$/.test(c)), 'All 10 codes are 8-digit numbers');
    const batch1: string[] = codes1Res.data.recoveryCodes;

    // Regenerate -> batch1 MUST be invalidated immediately
    const proofCodes2 = await getStepUpProof(baseUrl, ownerPhone, primaryKey2, 'regen_2');
    const codes2Res = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/recovery-codes/regenerate', {
      masterKeyProof: proofCodes2,
    });
    assertEq(codes2Res.status, 200, 'Second batch generated atomically');
    const batch2: string[] = codes2Res.data.recoveryCodes;

    // Check 14-char passphrase enforcement
    const proofShortPass = await getStepUpProof(baseUrl, ownerPhone, primaryKey2, 'short_pass');
    const shortPassRes = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/passphrase/set', {
      passphrase: 'TooShort12345', // 13 chars
      masterKeyProof: proofShortPass,
    });
    assertEq(shortPassRes.status, 400, 'Passphrase < 14 chars rejected with 400');

    const proofLongPass = await getStepUpProof(baseUrl, ownerPhone, primaryKey2, 'long_pass');
    const longPassRes = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/passphrase/set', {
      passphrase: 'ValidLongOwnerPassphrase#2026',
      masterKeyProof: proofLongPass,
    });
    assertEq(longPassRes.status, 200, 'Passphrase >= 14 chars accepted');

    // 11. Gmail notifications only + Pending Manual Review
    console.log('[Stage2] 11. Gmail notifications-only enforcement + Pending Manual Review...');
    const fbOtpSend = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/master-key/approval/fallback-otp/send', {});
    assertEq(fbOtpSend.status, 403, 'Gmail device-approval OTP permanently disabled (403)');
    const fbOtpVer = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/master-key/approval/fallback-otp/verify', {});
    assertEq(fbOtpVer.status, 403, 'Gmail device-approval OTP verify permanently disabled (403)');

    // Old batch1 recovery code rejected during recovery; batch2 succeeds
    const recClient = new ClientSession('EmergencyChrome/1.0', '10.99.0.1');
    const recInit = await recClient.req(baseUrl, 'POST', '/api/owner-security/recovery/initiate', {});
    const otpMail = sentEmails.filter((m) => /Recovery/i.test(m.subject)).pop();
    const emailOtp = otpMail!.text.match(/\b(\d{6})\b/)![1];

    const gmailOnlyExec = await recClient.req(baseUrl, 'POST', '/api/owner-security/recovery/execute', {
      challengeId: recInit.data.challengeId,
      emailOtp,
      newPin: '123987',
      newAccessCode: '#NoFactorShouldFail',
    });
    assertEq(gmailOnlyExec.status, 403, 'Gmail OTP alone blocked from executing recovery (403)');

    const oldBatchExec = await recClient.req(baseUrl, 'POST', '/api/owner-security/recovery/execute', {
      recoveryCode: batch1[0],
      newPin: '123987',
      newAccessCode: '#OldBatchShouldFail',
    });
    assertEq(oldBatchExec.status, 403, 'Invalidated old recovery code batch1 rejected after regeneration');

    const manualReq = await recClient.req(baseUrl, 'POST', '/api/owner-security/recovery/manual-review/request', {
      reason: 'Lost phone and printed 8-digit recovery codes in travel.',
      contactNote: 'Verified secondary owner channel',
    });
    assertEq(manualReq.status, 202, 'Manual review ticket created with 202');
    assertEq(manualReq.data.status, 'pending_manual_review', 'Manual review status is pending_manual_review');
    assertTrue(!recClient.cookies.has('__session'), 'Manual review NEVER auto-grants session');

    // Valid batch2 code is still usable! Test updatePin/updateAccessCode with primaryKey2 first:
    console.log('[Stage2] 12. WebAuthn-enforced Access Code & PIN updates...');
    const noBioAccess = await ownerPhone.req(baseUrl, 'POST', '/api/security/updateAccessCode', {
      currentPinOrCode: INITIAL_PIN,
      newCode: '#BiometricUpdatedCode!',
    });
    assertEq(noBioAccess.status, 403, 'updateAccessCode rejected without biometric WebAuthn proof');
    const bioAccessProof = await getStepUpProof(baseUrl, ownerPhone, primaryKey2, 'update_access_code');
    const bioAccessOk = await ownerPhone.req(baseUrl, 'POST', '/api/security/updateAccessCode', {
      currentPinOrCode: INITIAL_PIN,
      newCode: '#BiometricUpdatedCode!',
      masterKeyProof: bioAccessProof,
    });
    assertEq(bioAccessOk.status, 200, 'updateAccessCode succeeds with biometric proof');

    const noBioCode = await ownerPhone.req(baseUrl, 'POST', '/api/security/updateCode', {
      currentPin: INITIAL_PIN,
      newPin: '334455',
    });
    assertEq(noBioCode.status, 403, 'updateCode rejected without biometric WebAuthn proof');
    const bioPinProof = await getStepUpProof(baseUrl, ownerPhone, primaryKey2, 'update_pin');
    const bioPinOk = await ownerPhone.req(baseUrl, 'POST', '/api/security/updatePin', {
      currentPin: INITIAL_PIN,
      newPin: '334455',
      masterKeyProof: bioPinProof,
    });
    assertEq(bioPinOk.status, 200, 'updatePin succeeds with biometric proof');

    // 13. 7-Day Security Data Export Hold on Untrusted Device vs Trusted Device
    console.log('[Stage2] 13. 7-Day Security Data Export hold from untrusted device...');
    // Untrusted laptop logs in via WebAuthn primaryKey2 + PIN fallback
    const untrustedClient = new ClientSession('Mozilla/5.0 (Macintosh; Intel Mac OS X) Safari/537.36', '10.88.1.5');
    // Disable device enforcement temporarily or approve without trusting to get an untrusted admin session:
    const step1Untrusted = await untrustedClient.req(baseUrl, 'POST', '/api/security/verifyAccessCode', {
      code: '#BiometricUpdatedCode!',
    });
    const autoUntrustedOpts = await untrustedClient.req(baseUrl, 'POST', '/api/security/webauthn-login/options', {
      gateToken: step1Untrusted.data.gateToken,
    });
    const autoUntrustedVer = await untrustedClient.req(baseUrl, 'POST', '/api/security/webauthn-login/verify', {
      gateToken: step1Untrusted.data.gateToken,
      challengeId: autoUntrustedOpts.data.challengeId,
      assertion: buildAssertion(primaryKey2, autoUntrustedOpts.data.publicKey.challenge),
    });
    assertEq(autoUntrustedVer.status, 200, 'Untrusted browser authenticated via WebAuthn without trusted device cookie');

    const expReqUntrusted = await untrustedClient.req(baseUrl, 'POST', '/api/owner-security/export/request', {});
    assertEq(expReqUntrusted.status, 202, 'Untrusted device security export placed in 7-day hold (202)');
    assertEq(expReqUntrusted.data.delayed, true, 'delayed=true returned');

    const earlyDownload = await untrustedClient.req(
      baseUrl,
      'GET',
      `/api/owner-security/export/download/${encodeURIComponent(expReqUntrusted.data.exportId)}`
    );
    assertEq(earlyDownload.status, 403, 'Downloading delayed export before 7 days blocked with 403');

    // Advance unlockAt past 7 days -> download succeeds!
    const vaultExportAdvance = JSON.parse(fs.readFileSync(vaultPath, 'utf-8'));
    const expItem = vaultExportAdvance.pendingSecurityExports.find(
      (e: any) => e.exportId === expReqUntrusted.data.exportId
    );
    expItem.unlockAt = Date.now() - 1000;
    fs.writeFileSync(vaultPath, JSON.stringify(vaultExportAdvance), 'utf-8');
    resetOwnerProtectionMemoryCacheForTest();

    const matureDownload = await untrustedClient.req(
      baseUrl,
      'GET',
      `/api/owner-security/export/download/${encodeURIComponent(expReqUntrusted.data.exportId)}`
    );
    assertEq(matureDownload.status, 200, 'Export download succeeds after 7-day server-side hold expires');

    // Trusted device immediate export
    const trustedExportReq = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/export/request', {});
    assertEq(trustedExportReq.status, 200, 'Trusted device security export ready immediately');
    assertEq(trustedExportReq.data.delayed, false, 'delayed=false on trusted device');

    // 14 & 15. Refresh rotation + replay detection + Audit integrity & notifications
    console.log('[Stage2] 14 & 15. Refresh rotation + replay detection + Audit chain & dual notifications...');
    const oldRefresh = ownerPhone.cookies.get('niapolor_refresh')!;
    const rot1 = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/sessions/refresh', {});
    assertEq(rot1.status, 200, 'Refresh token rotated cleanly');
    const replayClient = new ClientSession('Attacker/1.0', '192.0.2.5');
    replayClient.cookies.set('niapolor_refresh', oldRefresh);
    const replayRes = await replayClient.req(baseUrl, 'POST', '/api/owner-security/sessions/refresh', {});
    assertEq(replayRes.status, 401, 'Refresh replay rejected (401)');
    assertEq(replayRes.data.replayDetected, true, 'Replay attack detected & session family revoked');
    const afterRevokeCheck = await ownerPhone.req(baseUrl, 'GET', '/api/owner-security/overview');
    assertEq(afterRevokeCheck.status, 401, 'Revoked session immediately loses access');

    // Verify audit chain & dual notifications on remaining active session
    const integrity = await untrustedClient.req(baseUrl, 'GET', '/api/admin/security/integrity');
    assertEq(integrity.status, 200, 'Integrity endpoint reachable');
    assertEq(integrity.data.report.auditChain.intact, true, 'Audit SHA-256 hash chain 100% intact');

    const audits = await untrustedClient.req(baseUrl, 'GET', '/api/admin/security/audit-logs?limit=150');
    const eventNames = new Set((audits.data.entries || []).map((e: any) => e.event));
    assertTrue(eventNames.has('WEBAUTHN_AUTH_SUCCESS'), 'Audit chain contains WEBAUTHN_AUTH_SUCCESS');
    assertTrue(eventNames.has('PIN_FALLBACK_USED'), 'Audit chain contains PIN_FALLBACK_USED');
    assertTrue(eventNames.has('PRIMARY_DEVICE_TRANSFERRED'), 'Audit chain contains PRIMARY_DEVICE_TRANSFERRED');
    assertTrue(
      sentEmails.some((e) => /PIN Fallback|WebAuthn|Primary Device/i.test(e.subject)),
      'Email notification sink captured lifecycle security alerts'
    );

    // Confirm valid 8-digit recovery code from batch2 works cleanly
    const finalRec = await recClient.req(baseUrl, 'POST', '/api/owner-security/recovery/execute', {
      recoveryCode: batch2[0],
      newPin: '887766',
      newAccessCode: '#FinalStage2Code2026!',
      revokeAllTrustedDevices: true,
      revokeLostMasterKeys: true,
    });
    assertEq(finalRec.status, 200, 'Current 8-digit Argon2id recovery code completes recovery cleanly');

    console.log('✅ ALL STAGE 2 ARCHITECTURE CHECKS PASSED (15/15)!');
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}

run().catch((err) => {
  console.error('❌ Stage 2 test suite failed:', err);
  process.exit(1);
});
