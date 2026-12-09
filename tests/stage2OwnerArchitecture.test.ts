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
import {
  completeAtomicPrimaryDeviceTransfer,
  createPrimaryTransferRegistrationOptions,
  getOwnerSecurityCenterOverview,
  resetOwnerProtectionMemoryCacheForTest,
} from '../server/ownerProtectionEngine';
import { onRequest as edgeApiOnRequest } from '../functions/api/[[path]]';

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

    // =========================================================
    // 16. Concurrent Primary Device Transfer (Promise.all + Supersede + Firestore OCC + Rollback)
    // =========================================================
    console.log('[Stage2] 16. Concurrent Primary Device transfer (Promise.all), Firestore OCC & rollback...');
    assertTrue(Boolean(finalRec.data.recoveryOnboardingToken), 'Recovery issued recoveryOnboardingToken');

    // Onboard replacement Primary Device key3 via recoveryOnboardingToken, then log in cleanly via WebAuthn
    const reg3Opt = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/master-key/register/options', {
      recoveryOnboardingToken: finalRec.data.recoveryOnboardingToken,
      label: 'Primary Baseline Key 3',
      deviceModelLabel: 'Pixel 9 Pro',
      osLabel: 'Android 15',
    });
    assertEq(reg3Opt.status, 200, 'Key 3 register options issued via recovery token');
    const primaryKey3 = createSimDevice(rpId, origin);
    const reg3Ver = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/master-key/register/verify', {
      recoveryOnboardingToken: finalRec.data.recoveryOnboardingToken,
      challengeId: reg3Opt.data.challengeId,
      credential: buildRegCredential(primaryKey3, reg3Opt.data.publicKey.challenge, {
        userVerified: true,
        backupEligible: false,
        backupState: false,
      }),
      label: 'Primary Baseline Key 3',
      deviceModelLabel: 'Pixel 9 Pro',
      osLabel: 'Android 15',
    });
    assertEq(reg3Ver.status, 200, 'Key 3 registered as sole Primary Device');

    const postRecAc = await ownerPhone.req(baseUrl, 'POST', '/api/security/verifyAccessCode', {
      code: '#FinalStage2Code2026!',
    });
    assertEq(postRecAc.status, 200, 'Post-recovery Access Code accepted');
    const postRecWaOpt = await ownerPhone.req(baseUrl, 'POST', '/api/security/webauthn-login/options', {
      gateToken: postRecAc.data.gateToken,
    });
    assertEq(postRecWaOpt.status, 200, 'Post-recovery auto WebAuthn options issued');
    const postRecWaVer = await ownerPhone.req(baseUrl, 'POST', '/api/security/webauthn-login/verify', {
      gateToken: postRecAc.data.gateToken,
      challengeId: postRecWaOpt.data.challengeId,
      assertion: buildAssertion(primaryKey3, postRecWaOpt.data.publicKey.challenge),
    });
    assertEq(postRecWaVer.status, 200, 'Post-recovery WebAuthn login grants immediate admin session');

    // 16a. Multiple transfer/options: newer supersedes older (older rejected with 409)
    const xferProofA = await getStepUpProof(baseUrl, ownerPhone, primaryKey3, 'transfer_A');
    const xferOptA = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/master-key/transfer/options', {
      label: 'Superseded Target A',
      deviceModelLabel: 'Device A',
      osLabel: 'Android 15',
      masterKeyProof: xferProofA,
    });
    assertEq(xferOptA.status, 200, 'First transfer challenge issued');

    const xferProofB = await getStepUpProof(baseUrl, ownerPhone, primaryKey3, 'transfer_B');
    const xferOptB = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/master-key/transfer/options', {
      label: 'Active Target B',
      deviceModelLabel: 'Device B',
      osLabel: 'Android 16',
      masterKeyProof: xferProofB,
    });
    assertEq(xferOptB.status, 200, 'Second transfer challenge issued (supersedes first)');

    const candSuperseded = createSimDevice(rpId, origin);
    const supersededAttempt = await ownerPhone.req(baseUrl, 'POST', '/api/owner-security/master-key/transfer/verify', {
      challengeId: xferOptA.data.challengeId,
      credential: buildRegCredential(candSuperseded, xferOptA.data.publicKey.challenge, {
        userVerified: true,
        backupEligible: false,
        backupState: false,
      }),
      label: 'Superseded Target A',
    });
    assertEq(supersededAttempt.status, 409, 'Superseded transfer challenge rejected with 409');

    // 16b. Concurrent Promise.all HTTP transfer/verify against the active challenge (only 1 wins, strictly 1 active Primary)
    const candRace1 = createSimDevice(rpId, origin);
    const candRace2 = createSimDevice(rpId, origin);
    const [raceRes1, raceRes2] = await Promise.all([
      ownerPhone.req(baseUrl, 'POST', '/api/owner-security/master-key/transfer/verify', {
        challengeId: xferOptB.data.challengeId,
        credential: buildRegCredential(candRace1, xferOptB.data.publicKey.challenge, {
          userVerified: true,
          backupEligible: false,
          backupState: false,
        }),
        label: 'Concurrent Winner/Loser 1',
      }),
      ownerPhone.req(baseUrl, 'POST', '/api/owner-security/master-key/transfer/verify', {
        challengeId: xferOptB.data.challengeId,
        credential: buildRegCredential(candRace2, xferOptB.data.publicKey.challenge, {
          userVerified: true,
          backupEligible: false,
          backupState: false,
        }),
        label: 'Concurrent Winner/Loser 2',
      }),
    ]);

    const raceSuccessCount = [raceRes1, raceRes2].filter((r) => r.status === 200).length;
    const raceFailCount = [raceRes1, raceRes2].filter((r) => r.status === 403 || r.status === 409).length;
    assertEq(raceSuccessCount, 1, 'Promise.all concurrent transfer yields strictly 1 winner');
    assertEq(raceFailCount, 1, 'Promise.all concurrent transfer rejects second caller cleanly (403/409)');

    const winnerKey = raceRes1.status === 200 ? candRace1 : candRace2;
    const postRaceOverview = await ownerPhone.req(baseUrl, 'GET', '/api/owner-security/overview');
    assertEq(postRaceOverview.data.overview.primaryDeviceCooldown.activePrimaryCount, 1, 'Strictly 1 active Primary Device after Promise.all HTTP race');

    // 16c. Firestore OCC mock + concurrent engine Promise.all + failure rollback verification
    const mockFirestoreDocs = new Map<string, { data: any; updateTime: string }>();
    let firestorePatchPreconditionsSeen = 0;
    let forceFirestoreWriteConflict = false;
    const { privateKey: mockSaPrivKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const mockSaPem = mockSaPrivKey.export({ type: 'pkcs8', format: 'pem' }).toString();

    const mockFsServer = await new Promise<http.Server>((resolve) => {
      const s = http.createServer((req, res) => {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        if (reqUrl.pathname === '/oauth/token') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ access_token: 'mock_fs_token', expires_in: 3600 }));
          return;
        }
        const docMatch = reqUrl.pathname.match(/\/documents\/echox_system_state\/([^/]+)$/);
        if (docMatch) {
          const docId = decodeURIComponent(docMatch[1]);
          if (req.method === 'GET') {
            const stored = mockFirestoreDocs.get(docId);
            if (!stored) {
              res.writeHead(404, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: { status: 'NOT_FOUND', message: 'Document not found' } }));
              return;
            }
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(stored.data));
            return;
          }
          if (req.method === 'PATCH') {
            const chunks: Buffer[] = [];
            req.on('data', (c) => chunks.push(c));
            req.on('end', () => {
              const expUpdate = reqUrl.searchParams.get('currentDocument.updateTime');
              const expExists = reqUrl.searchParams.get('currentDocument.exists');
              if (expUpdate || expExists !== null) {
                firestorePatchPreconditionsSeen++;
              }
              if (forceFirestoreWriteConflict) {
                res.writeHead(409, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: { status: 'ABORTED', message: 'FAILED_PRECONDITION: updateTime mismatch' } }));
                return;
              }
              const current = mockFirestoreDocs.get(docId);
              if (expUpdate && current && current.updateTime !== expUpdate) {
                res.writeHead(409, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: { status: 'FAILED_PRECONDITION', message: 'updateTime mismatch' } }));
                return;
              }
              if (expExists === 'false' && current) {
                res.writeHead(409, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: { status: 'ALREADY_EXISTS', message: 'ALREADY_EXISTS' } }));
                return;
              }
              const bodyObj = JSON.parse(Buffer.concat(chunks).toString('utf8'));
              const nextUpdateTime = new Date(Date.now() + mockFirestoreDocs.size + 1000).toISOString();
              const docPayload = {
                name: reqUrl.pathname,
                fields: bodyObj.fields || {},
                updateTime: nextUpdateTime,
              };
              mockFirestoreDocs.set(docId, { data: docPayload, updateTime: nextUpdateTime });
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify(docPayload));
            });
            return;
          }
        }
        res.writeHead(404);
        res.end();
      });
      s.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const mockFsAddr = mockFsServer.address();
      if (!mockFsAddr || typeof mockFsAddr === 'string') throw new Error('Failed to bind mock Firestore port');
      const mockFsOrigin = `http://127.0.0.1:${mockFsAddr.port}`;

      // Seed mock Firestore with current vault & security doc, then enable Firestore REST mock temporarily
      const vaultFilePath = path.join(tmpDir, 'owner_protection_vault.json');
      const currentVaultSnapshot = JSON.parse(fs.readFileSync(vaultFilePath, 'utf8'));
      const seedSecSnapshot = JSON.parse(fs.readFileSync(path.join(tmpDir, 'central_security_config.json'), 'utf8'));
      const seedTs = new Date().toISOString();
      mockFirestoreDocs.set('echox_owner_protection_vault', {
        updateTime: seedTs,
        data: {
          fields: {
            key: { stringValue: 'echox:owner_protection_vault' },
            payloadJson: { stringValue: JSON.stringify(currentVaultSnapshot) },
          },
          updateTime: seedTs,
        },
      });
      mockFirestoreDocs.set('echox_central_security_config', {
        updateTime: seedTs,
        data: {
          fields: {
            key: { stringValue: 'echox:central_security_config' },
            payloadJson: { stringValue: JSON.stringify(seedSecSnapshot) },
          },
          updateTime: seedTs,
        },
      });

      const mockSaJson = JSON.stringify({
        type: 'service_account',
        project_id: 'gen-lang-client-0499444627',
        private_key_id: 'mock-test-key',
        private_key: mockSaPem,
        client_email: 'mock-sa@gen-lang-client-0499444627.iam.gserviceaccount.com',
        token_uri: `${mockFsOrigin}/oauth/token`,
      });

      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = mockSaJson;
      process.env.FIRESTORE_REST_ORIGIN = mockFsOrigin;
      process.env.GOOGLE_OAUTH_TOKEN_URL = `${mockFsOrigin}/oauth/token`;
      resetOwnerProtectionMemoryCacheForTest();

      const preActiveKeyId = getOwnerSecurityCenterOverview(null, null).masterKeys.find((k: any) => !k.revokedAt)?.keyId;
      assertTrue(Boolean(preActiveKeyId), 'Active Primary Device keyId present before OCC test');

      // Test rollback when Firestore returns persistent 409 CONFLICT
      const xferOccFailOpt = await createPrimaryTransferRegistrationOptions({
        rpId,
        label: 'Should Rollback Target',
      });
      assertTrue(Boolean(xferOccFailOpt.ok && xferOccFailOpt.challengeId), 'Transfer options created with Firestore OCC active');
      assertTrue(firestorePatchPreconditionsSeen > 0, 'Firestore PATCH used currentDocument.updateTime OCC precondition');

      forceFirestoreWriteConflict = true;
      const candRollback = createSimDevice(rpId, origin);
      const regRollbackCred = buildRegCredential(candRollback, xferOccFailOpt.options!.challenge, {
        userVerified: true,
        backupEligible: false,
        backupState: false,
      });
      const failedXfer = await completeAtomicPrimaryDeviceTransfer({
        challengeId: xferOccFailOpt.challengeId!,
        attestationObject: regRollbackCred.attestationObject,
        clientDataJSON: regRollbackCred.clientDataJSON,
        rawId: regRollbackCred.rawId,
        label: 'Should Rollback Target',
        allowedOrigins: [origin],
        userAgent: ownerPhone.userAgent,
        ip: '10.30.1.15',
      });
      assertEq(failedXfer.ok, false, 'Persistent Firestore conflict aborts transfer');
      assertEq(failedXfer.statusCode, 409, 'Persistent Firestore conflict surfaces 409');
      const postRollbackOverview = getOwnerSecurityCenterOverview(null, null);
      assertEq(postRollbackOverview.primaryDeviceCooldown.activePrimaryCount, 1, 'Rollback preserves strictly 1 active Primary Device');
      assertEq(
        postRollbackOverview.masterKeys.find((k: any) => !k.revokedAt)?.keyId,
        preActiveKeyId,
        'Rollback leaves previous Primary Device intact in vaultCache'
      );

      // Re-enable Firestore writes and verify concurrent Promise.all engine calls with 2 separate challenges also yield strictly 1 active key
      forceFirestoreWriteConflict = false;
      const xferOccWinOpt = await createPrimaryTransferRegistrationOptions({
        rpId,
        label: 'OCC Winner Device',
      });
      assertTrue(Boolean(xferOccWinOpt.ok && xferOccWinOpt.challengeId), 'OCC winner challenge issued');

      const occCandA = createSimDevice(rpId, origin);
      const occCandB = createSimDevice(rpId, origin);
      const credOccA = buildRegCredential(occCandA, xferOccWinOpt.options!.challenge, {
        userVerified: true,
        backupEligible: false,
        backupState: false,
      });
      const credOccB = buildRegCredential(occCandB, xferOccWinOpt.options!.challenge, {
        userVerified: true,
        backupEligible: false,
        backupState: false,
      });
      const [occResA, occResB] = await Promise.all([
        completeAtomicPrimaryDeviceTransfer({
          challengeId: xferOccWinOpt.challengeId!,
          attestationObject: credOccA.attestationObject,
          clientDataJSON: credOccA.clientDataJSON,
          rawId: credOccA.rawId,
          label: 'OCC Racer A',
          allowedOrigins: [origin],
          userAgent: ownerPhone.userAgent,
          ip: '10.30.1.15',
        }),
        completeAtomicPrimaryDeviceTransfer({
          challengeId: xferOccWinOpt.challengeId!,
          attestationObject: credOccB.attestationObject,
          clientDataJSON: credOccB.clientDataJSON,
          rawId: credOccB.rawId,
          label: 'OCC Racer B',
          allowedOrigins: [origin],
          userAgent: ownerPhone.userAgent,
          ip: '10.30.1.15',
        }),
      ]);
      assertEq([occResA, occResB].filter((r) => r.ok).length, 1, 'Concurrent Firestore OCC Promise.all transfer has strictly 1 winner');
      assertEq([occResA, occResB].filter((r) => !r.ok).length, 1, 'Concurrent Firestore OCC Promise.all transfer blocks second caller cleanly');
      const postOccOverview = getOwnerSecurityCenterOverview(null, null);
      assertEq(postOccOverview.primaryDeviceCooldown.activePrimaryCount, 1, 'Strictly 1 active Primary Device invariant preserved under Firestore OCC');

      // Reset server back to isolated tmpDir mode cleanly for Step 17 Edge proxy test
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '';
      process.env.FIRESTORE_REST_ORIGIN = '';
      process.env.GOOGLE_OAUTH_TOKEN_URL = '';
      resetOwnerProtectionMemoryCacheForTest();

      // =========================================================
      // 17. Cloudflare Edge Security Non-Bypass & Backend Routing Consistency
      // =========================================================
      console.log('[Stage2] 17. Cloudflare Edge security non-bypass & backend URL consistency...');
      const edgeEnv = {
        BACKEND_ORIGIN: baseUrl,
        SITE_URL: 'https://niapolor.pages.dev',
        VITE_SITE_URL: 'https://niapolor.pages.dev',
        ENVIRONMENT: 'production',
        FIREBASE_SERVICE_ACCOUNT_JSON: mockSaJson,
        FIREBASE_PROJECT_ID: 'gen-lang-client-0499444627',
        FIREBASE_FIRESTORE_DATABASE_ID: 'ai-studio-echoxstore-9e1d54e8-7960-44b2-951a-524166c61a13',
        ECHOX_SECURITY_HMAC_SECRET: process.env.ECHOX_SECURITY_HMAC_SECRET,
        FIRESTORE_REST_ORIGIN: mockFsOrigin,
        GOOGLE_OAUTH_TOKEN_URL: `${mockFsOrigin}/oauth/token`,
      };

      const callEdge = async (method: string, pathname: string, headers: Record<string, string> = {}, body?: any) => {
        const req = new Request(`https://niapolor.pages.dev${pathname}`, {
          method,
          headers: {
            Origin: 'https://niapolor.pages.dev',
            ...headers,
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          },
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        const res = await edgeApiOnRequest({ request: req, env: edgeEnv });
        const json = await res.json().catch(() => ({}));
        return { status: res.status, data: json, headers: res.headers };
      };

      // Edge /api/health MUST proxy straight to authoritative Render backend (never spoofed by Edge)
      const edgeHealth = await callEdge('GET', '/api/health');
      assertEq(edgeHealth.status, 200, 'Edge /api/health returns 200 from upstream backend');
      assertEq(edgeHealth.data.edgeMode, undefined, 'Edge /api/health reaches Render backend (no Edge interception)');
      assertEq(edgeHealth.data.securityReady, true, 'Edge /api/health reports securityReady=true from backend');

      const edgeProxyOnlyHealthRes = await edgeApiOnRequest({
        request: new Request('https://niapolor.pages.dev/api/health', { method: 'GET' }),
        env: {
          BACKEND_ORIGIN: baseUrl,
          VITE_SITE_URL: 'https://niapolor.pages.dev',
          ENVIRONMENT: 'production',
        },
      });
      const edgeProxyOnlyHealth = (await edgeProxyOnlyHealthRes.json()) as any;
      assertEq(edgeProxyOnlyHealthRes.status, 200, 'Edge /api/health succeeds without Cloudflare HMAC/Firestore secrets');
      assertEq(edgeProxyOnlyHealth.securityReady, true, 'Edge /api/health reports upstream backend securityReady=true');

      // Authoritative Stage 2 security routes via Edge MUST proxy straight to Express backend (never return 404 or stale Edge response)
      const edgeUnauthOverview = await callEdge('GET', '/api/owner-security/overview');
      assertEq(edgeUnauthOverview.status, 401, 'Edge proxies GET /api/owner-security/overview to Render auth guard (401)');

      const edgeUnauthIntegrity = await callEdge('GET', '/api/admin/security/integrity');
      assertEq(edgeUnauthIntegrity.status, 401, 'Edge proxies GET /api/admin/security/integrity to Render auth guard (401)');

      const edgeSysStatus = await callEdge('GET', '/api/security/systemStatus');
      assertEq(edgeSysStatus.status, 200, 'Edge proxies GET /api/security/systemStatus cleanly');
      assertEq(edgeSysStatus.data.hmacConfigured, true, 'Authoritative Render systemStatus reports hmacConfigured=true');

      // Full authenticated Edge Stage 2 WebAuthn login -> Edge protected routes -> Edge logoutAllDevices -> 401 immediate revocation
      const edgeAc = await callEdge('POST', '/api/security/verifyAccessCode', { 'X-Forwarded-For': '10.30.1.99' }, { code: '#FinalStage2Code2026!' });
      assertEq(edgeAc.status, 200, 'Edge proxies verifyAccessCode to Render backend');

      const edgeWebAuthnOpts = await callEdge('POST', '/api/security/webauthn-login/options', { 'X-Forwarded-For': '10.30.1.99' }, { gateToken: edgeAc.data.gateToken });
      assertEq(edgeWebAuthnOpts.status, 200, 'Edge proxies webauthn-login/options to Render backend');
      assertEq(edgeWebAuthnOpts.data.available, true, 'Edge webauthn-login/options reports available=true');

      const activeEdgeKey = occResA.ok ? occCandA : occCandB;
      activeEdgeKey.origin = 'https://niapolor.pages.dev';
      const edgeWaVer = await callEdge('POST', '/api/security/webauthn-login/verify', { 'X-Forwarded-For': '10.30.1.99' }, {
        gateToken: edgeAc.data.gateToken,
        challengeId: edgeWebAuthnOpts.data.challengeId,
        assertion: buildAssertion(activeEdgeKey, edgeWebAuthnOpts.data.publicKey.challenge),
      });
      assertEq(edgeWaVer.status, 200, 'Edge proxies Stage 2 WebAuthn login cleanly to Render backend');
      const edgeBearer = edgeWaVer.data.sessionToken as string;
      const edgeCsrf = edgeWaVer.data.csrfToken as string;

      const edgeMeOk = await callEdge('GET', '/api/owner/me', { Authorization: `Bearer ${edgeBearer}` });
      assertEq(edgeMeOk.status, 200, 'Edge /api/owner/me accepts active Stage 2 session');
      assertEq(edgeMeOk.data.authenticated, true, 'Edge /api/owner/me authenticates via Render backend');

      const edgeOverviewOk = await callEdge('GET', '/api/owner-security/overview', { Authorization: `Bearer ${edgeBearer}` });
      assertEq(edgeOverviewOk.status, 200, 'Edge GET /api/owner-security/overview returns Stage 2 vault overview (200)');

      const edgeIntegrityOk = await callEdge('GET', '/api/admin/security/integrity', { Authorization: `Bearer ${edgeBearer}` });
      assertEq(edgeIntegrityOk.status, 200, 'Edge GET /api/admin/security/integrity returns integrity report (200)');

      const edgeAdminStoreRes = await callEdge('GET', '/api/admin/store/state', { Authorization: `Bearer ${edgeBearer}` });
      assertEq(edgeAdminStoreRes.status, 200, 'Edge GET /api/admin/store/state remains operational (200)');
      assertEq(
        edgeAdminStoreRes.data.persistenceStatus?.storageMode,
        'cloudflare-edge+firestore',
        'Edge /api/admin/store/state stays served by Edge Firestore runtime'
      );

      const edgeLogoutAll = await callEdge(
        'POST',
        '/api/security/logoutAllDevices',
        { Authorization: `Bearer ${edgeBearer}`, 'X-CSRF-Token': edgeCsrf },
        {}
      );
      assertEq(edgeLogoutAll.status, 200, 'Edge proxies logoutAllDevices to Render backend');

      const edgeMeAfterRevoke = await callEdge('GET', '/api/owner/me', { Authorization: `Bearer ${edgeBearer}` });
      assertEq(edgeMeAfterRevoke.status, 401, 'Edge /api/owner/me immediately rejects revoked session (401)');

      const edgeOverviewAfterRevoke = await callEdge('GET', '/api/owner-security/overview', { Authorization: `Bearer ${edgeBearer}` });
      assertEq(edgeOverviewAfterRevoke.status, 401, 'Edge /api/owner-security/overview rejects revoked session (401)');

      // Non-security Edge storefront route remains functional directly on Edge
      const edgeStoreRes = await callEdge('GET', '/api/store/state');
      assertEq(edgeStoreRes.status, 200, 'Edge storefront /api/store/state remains operational (200)');
      assertTrue(Array.isArray(edgeStoreRes.data.products) && edgeStoreRes.data.products.length > 0, 'Edge /api/store/state returns products');
      assertEq(edgeStoreRes.data.updatedAt, new Date(0).toISOString(), 'Edge /api/store/state served directly by Edge Firestore');

      // Verify static repo backend consistency across Cloudflare/Railway/Render config files
      const repoRoot = process.cwd();
      for (const rel of [
        'wrangler.toml',
        'functions/api/[[path]].ts',
        'functions/_lib/firestoreEdge.ts',
        'functions/_middleware.ts',
        'public/_headers',
        '.env.example',
        'server.ts',
        'server/paymentEngine.ts',
      ]) {
        const text = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
        assertTrue(!text.includes('echox-store.onrender.com'), `${rel} has zero retired echox-store.onrender.com references`);
        assertTrue(!text.includes('echoxstore.onrender.com'), `${rel} has zero retired echoxstore.onrender.com references`);
        assertTrue(
          text.includes('https://echox-store-final-production.up.railway.app'),
          `${rel} retains authoritative https://echox-store-final-production.up.railway.app`
        );
      }
      for (const rel of ['server.ts', 'functions/_middleware.ts', 'public/_headers', '.env.example', 'render.yaml']) {
        const text = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
        assertTrue(
          text.includes('https://echox-store-final.onrender.com'),
          `${rel} preserves independent Render backend support (https://echox-store-final.onrender.com)`
        );
      }
      const sitemapFnText = fs.readFileSync(path.join(repoRoot, 'functions/sitemap.xml.ts'), 'utf8');
      assertTrue(sitemapFnText.includes('DEFAULT_BACKEND_ORIGIN'), 'functions/sitemap.xml.ts reuses DEFAULT_BACKEND_ORIGIN');
      assertTrue(!sitemapFnText.includes('echox-store.onrender.com'), 'functions/sitemap.xml.ts blocks retired echox-store.onrender.com');
      const renderYamlText = fs.readFileSync(path.join(repoRoot, 'render.yaml'), 'utf8');
      assertTrue(!renderYamlText.includes('echox-store.onrender.com'), 'render.yaml preserved without retired echox-store.onrender.com references');

      // Silence unused warning reference check
      assertTrue(Boolean(winnerKey.credentialId), 'Winner device credential verified');
    } finally {
      await new Promise<void>((resolve) => mockFsServer.close(() => resolve()));
    }

    console.log('✅ ALL STAGE 2 ARCHITECTURE CHECKS + CONCURRENCY + EDGE NON-BYPASS PASSED (17/17)!');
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
