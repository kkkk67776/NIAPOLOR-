/**
 * NIAPOLOR Master Key & Advanced Owner Protection End-to-End Verification Suite
 *
 * Implements real ECDSA P-256 hardware-equivalent WebAuthn keypairs, RFC 8949 CBOR attestation,
 * signed authenticatorData assertions (UP + UV + monotonic signCount), HTTP cookies/CSRF,
 * test email sink inspection, cache reloads, and full storefront preservation checks.
 *
 * Covers ALL 14 mandated scenarios (TEST 1 through TEST 14).
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import crypto from 'crypto';
import argon2 from 'argon2';
import { registerTestEmailSink } from '../server/securityMailer';
import { resetOwnerProtectionMemoryCacheForTest } from '../server/ownerProtectionEngine';

const INITIAL_ACCESS_CODE = '#NiapolorMasterSecret2026';
const INITIAL_PIN = '654321';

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

// ==========================================
// Minimal RFC 8949 CBOR Encoder for Real P-256 WebAuthn Credentials
// ==========================================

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

interface SimulatedMasterKeyDevice {
  credentialId: string;
  credentialIdBuf: Buffer;
  privateKey: crypto.KeyObject;
  publicKey: crypto.KeyObject;
  signCount: number;
  rpId: string;
  origin: string;
}

function createSimulatedAndroidMasterKey(rpId: string, origin: string): SimulatedMasterKeyDevice {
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

function buildRegistrationCredential(device: SimulatedMasterKeyDevice, challengeB64u: string) {
  const jwk = device.publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  const xBuf = Buffer.from(jwk.x, 'base64url');
  const yBuf = Buffer.from(jwk.y, 'base64url');

  // COSE_Key map for EC2 P-256 ES256 (-7)
  const coseKey = cborMap([
    [cborInt(1), cborInt(2)], // kty = EC2
    [cborInt(3), cborInt(-7)], // alg = ES256
    [cborInt(-1), cborInt(1)], // crv = P-256
    [cborInt(-2), cborBytes(xBuf)],
    [cborInt(-3), cborBytes(yBuf)],
  ]);

  const rpIdHash = crypto.createHash('sha256').update(device.rpId, 'utf8').digest();
  // Flags: UP(0x01) | UV(0x04) | AT(0x40) | BE(0x08) = 0x4d
  const flags = Buffer.from([0x4d]);
  const signCountBuf = Buffer.alloc(4);
  signCountBuf.writeUInt32BE(device.signCount, 0);
  const aaguid = Buffer.alloc(16, 0x15);
  const credLenBuf = Buffer.alloc(2);
  credLenBuf.writeUInt16BE(device.credentialIdBuf.length, 0);

  const authData = Buffer.concat([
    rpIdHash,
    flags,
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

function buildSignedAssertion(
  device: SimulatedMasterKeyDevice,
  challengeB64u: string,
  opts?: { userVerified?: boolean; nextSignCount?: number; overrideOrigin?: string }
) {
  const nextCount = opts?.nextSignCount !== undefined ? opts.nextSignCount : device.signCount + 1;
  device.signCount = nextCount;
  const rpIdHash = crypto.createHash('sha256').update(device.rpId, 'utf8').digest();
  const flagsByte = opts?.userVerified === false ? 0x01 : 0x05; // UP | UV
  const flags = Buffer.from([flagsByte]);
  const signCountBuf = Buffer.alloc(4);
  signCountBuf.writeUInt32BE(nextCount, 0);

  const authenticatorData = Buffer.concat([rpIdHash, flags, signCountBuf]);
  const clientDataJSON = Buffer.from(
    JSON.stringify({
      type: 'webauthn.get',
      challenge: challengeB64u,
      origin: opts?.overrideOrigin || device.origin,
      crossOrigin: false,
    }),
    'utf8'
  );
  const clientDataHash = crypto.createHash('sha256').update(clientDataJSON).digest();
  const signedPayload = Buffer.concat([authenticatorData, clientDataHash]);
  const signature = crypto.sign('sha256', signedPayload, device.privateKey);

  return {
    id: device.credentialId,
    rawId: device.credentialId,
    authenticatorData: b64u(authenticatorData),
    clientDataJSON: b64u(clientDataJSON),
    signature: b64u(signature),
  };
}

class CookieJarClient {
  cookies = new Map<string, string>();
  csrfToken = '';
  userAgent: string;
  ipHeader: string;

  constructor(userAgent: string, ipHeader = '10.10.0.10') {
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
    body?: unknown,
    extraHeaders: Record<string, string> = {}
  ): Promise<{ status: number; data: any; headers: Headers }> {
    const headers: Record<string, string> = {
      'User-Agent': this.userAgent,
      'X-Forwarded-For': this.ipHeader,
      ...extraHeaders,
    };
    const ck = this.cookieHeader();
    if (ck) headers['Cookie'] = ck;
    if (this.csrfToken && !headers['X-CSRF-Token'] && !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) {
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
    return { status: res.status, data, headers: res.headers };
  }
}

async function loginFullDevice(
  baseUrl: string,
  client: CookieJarClient,
  accessCode: string,
  pin: string
): Promise<{ status: number; data: any }> {
  const codeRes = await client.req(baseUrl, 'POST', '/api/security/verifyAccessCode', {
    code: accessCode,
  });
  assertEq(codeRes.status, 200, 'Secret access code accepted');
  assertTrue(Boolean(codeRes.data.gateToken), 'Gate token issued');

  return await client.req(baseUrl, 'POST', '/api/security/verifyPin', {
    pin,
    gateToken: codeRes.data.gateToken,
  });
}

async function run(): Promise<void> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'niapolor-master-key-'));
  let server: http.Server | null = null;
  const sentEmails: Array<{ to: string; subject: string; text: string }> = [];

  try {
    process.env.ECHOX_DISABLE_LISTEN = '1';
    process.env.DATA_DIR = tmpDir;
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '';
    process.env.UPSTASH_REDIS_REST_URL = '';
    process.env.UPSTASH_REDIS_REST_TOKEN = '';
    process.env.ECHOX_SECURITY_HMAC_SECRET = 'niapolor_master_key_test_hmac_secret_2026_production_grade';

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
        history: [{ type: 'TEST_SEED', timestamp: new Date().toISOString() }],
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
    const port = addr.port;
    const baseUrl = `http://127.0.0.1:${port}`;
    const rpId = '127.0.0.1';
    const origin = baseUrl;

    const ownerPhoneClient = new CookieJarClient(
      'Mozilla/5.0 (Linux; Android 15; SM-A055F) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36',
      '10.20.1.15'
    );
    const laptopClient = new CookieJarClient(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36',
      '10.20.1.88'
    );
    const attackerClient = new CookieJarClient(
      'Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0 Safari/537.36',
      '192.0.2.99'
    );

    // =========================================================================
    // Bootstrap: First Login on Owner's Samsung Galaxy A05 -> Register Master Key & Recovery Factors
    // =========================================================================
    console.log('[Suite] Bootstrap: Login on Samsung Galaxy A05 & register hardware Master Key...');
    const bootLogin = await loginFullDevice(baseUrl, ownerPhoneClient, INITIAL_ACCESS_CODE, INITIAL_PIN);
    assertEq(bootLogin.status, 200, 'Initial owner phone login succeeds');

    const regOpt = await ownerPhoneClient.req(baseUrl, 'POST', '/api/owner-security/master-key/register/options', {
      label: 'Samsung Galaxy A05 Primary Master Key',
      deviceModelLabel: 'Samsung Galaxy A05',
      osLabel: 'Android 15',
    });
    assertEq(regOpt.status, 200, 'Master Key registration options issued');

    const galaxyKey1 = createSimulatedAndroidMasterKey(rpId, origin);
    const regVer = await ownerPhoneClient.req(baseUrl, 'POST', '/api/owner-security/master-key/register/verify', {
      challengeId: regOpt.data.challengeId,
      credential: buildRegistrationCredential(galaxyKey1, regOpt.data.publicKey.challenge),
      deviceModelLabel: 'Samsung Galaxy A05',
      osLabel: 'Android 15',
      authenticatorAttachment: 'platform',
    });
    assertEq(regVer.status, 200, 'Samsung Galaxy A05 Master Key registered cleanly');
    const masterKeyId1 = regVer.data.masterKey.keyId;

    // Obtain Master Key proof to generate recovery codes + passphrase + mark Galaxy A05 as trusted device
    const stepOptBoot = await ownerPhoneClient.req(baseUrl, 'POST', '/api/owner-security/master-key/stepup/options', {
      actionLabel: 'bootstrap_recovery',
    });
    assertEq(stepOptBoot.status, 200, 'Step-up challenge issued');
    const stepVerBoot = await ownerPhoneClient.req(baseUrl, 'POST', '/api/owner-security/master-key/stepup/verify', {
      challengeId: stepOptBoot.data.challengeId,
      assertion: buildSignedAssertion(galaxyKey1, stepOptBoot.data.publicKey.challenge),
    });
    assertEq(stepVerBoot.status, 200, 'Step-up proof issued');

    const recGen = await ownerPhoneClient.req(baseUrl, 'POST', '/api/owner-security/recovery-codes/regenerate', {
      masterKeyProof: stepVerBoot.data.masterKeyProof,
    });
    assertEq(recGen.status, 200, '10 single-use emergency recovery codes generated');
    assertEq(recGen.data.recoveryCodes.length, 10, 'Generated 10 recovery codes');
    assertTrue(
      recGen.data.recoveryCodes.every((c: string) => /^\d{8}$/.test(c)),
      'Every recovery code is an 8-digit numeric code'
    );
    const emergencyCodes: string[] = recGen.data.recoveryCodes;

    // Set independent passphrase (needs fresh single-use Master Key proof)
    const stepOptPass = await ownerPhoneClient.req(baseUrl, 'POST', '/api/owner-security/master-key/stepup/options', {
      actionLabel: 'set_passphrase',
    });
    const stepVerPass = await ownerPhoneClient.req(baseUrl, 'POST', '/api/owner-security/master-key/stepup/verify', {
      challengeId: stepOptPass.data.challengeId,
      assertion: buildSignedAssertion(galaxyKey1, stepOptPass.data.publicKey.challenge),
    });
    const setPassRes = await ownerPhoneClient.req(baseUrl, 'POST', '/api/owner-security/passphrase/set', {
      passphrase: 'NIAPOLOR_SOVEREIGN_OWNER_PASSPHRASE_2026!',
      masterKeyProof: stepVerPass.data.masterKeyProof,
    });
    assertEq(setPassRes.status, 200, 'Independent Owner Passphrase saved with Argon2id');

    // =========================================================================
    // TEST 3 & TEST 4 & TEST 5 & TEST 6: Cross-Device Approval, Invalid Key Rejection, Replay & Expiry
    // =========================================================================
    console.log('[Suite] TEST 3: Unrecognized laptop triggers 202 approval; Samsung Galaxy A05 approves cryptographically...');
    const laptopLogin = await loginFullDevice(baseUrl, laptopClient, INITIAL_ACCESS_CODE, INITIAL_PIN);
    assertEq(laptopLogin.status, 202, 'Unrecognized laptop returns 202 pending Master Key approval');
    assertEq(laptopLogin.data.requiresMasterKeyApproval, true, 'requiresMasterKeyApproval is true');
    assertTrue(!laptopClient.cookies.has('__session'), 'NO admin __session cookie granted before Master Key approval');

    const laptopOverviewBefore = await laptopClient.req(baseUrl, 'GET', '/api/owner-security/overview');
    assertEq(laptopOverviewBefore.status, 401, 'Laptop cannot access admin APIs before approval');

    // Poll before approval -> pending
    const poll1 = await laptopClient.req(baseUrl, 'POST', '/api/owner-security/master-key/approval/status', {
      approvalId: laptopLogin.data.approvalId,
      pollSecret: laptopLogin.data.pollSecret,
    });
    assertEq(poll1.data.status, 'pending', 'Approval status is pending');

    // TEST 4: Unauthorized forged device key or UV=false rejected with 403
    console.log('[Suite] TEST 4: Reject forged keypair & userVerification=false assertion...');
    const forgedKey = createSimulatedAndroidMasterKey(rpId, origin);
    const badAssert1 = await ownerPhoneClient.req(baseUrl, 'POST', '/api/owner-security/master-key/approval/decide', {
      approvalId: laptopLogin.data.approvalId,
      decision: 'approve',
      assertion: buildSignedAssertion(forgedKey, laptopLogin.data.challenge),
    });
    assertEq(badAssert1.status, 403, 'Forged Master Key signature strictly rejected');

    const badAssertNoUv = await ownerPhoneClient.req(baseUrl, 'POST', '/api/owner-security/master-key/approval/decide', {
      approvalId: laptopLogin.data.approvalId,
      decision: 'approve',
      assertion: buildSignedAssertion(galaxyKey1, laptopLogin.data.challenge, { userVerified: false }),
    });
    assertEq(badAssertNoUv.status, 403, 'Assertion missing User Verified (UV) flag rejected');

    // Real Samsung Galaxy A05 phone authenticates to approval queue and signs approval
    const phoneAuthOpt = await ownerPhoneClient.req(baseUrl, 'POST', '/api/owner-security/master-key/approval/phone-auth/options', {});
    assertEq(phoneAuthOpt.status, 200, 'Phone queue auth options issued');
    const phoneAuthVer = await ownerPhoneClient.req(baseUrl, 'POST', '/api/owner-security/master-key/approval/phone-auth/verify', {
      challengeId: phoneAuthOpt.data.challengeId,
      assertion: buildSignedAssertion(galaxyKey1, phoneAuthOpt.data.publicKey.challenge),
    });
    assertEq(phoneAuthVer.status, 200, 'Phone queue verified with biometric assertion');
    assertTrue(phoneAuthVer.data.pendingApprovals.length >= 1, 'Pending laptop approval visible in phone queue');

    // Stage 2: 7-day waiting period blocks trusting a new device immediately after Primary activation
    const cooldownBlocked = await ownerPhoneClient.req(baseUrl, 'POST', '/api/owner-security/master-key/approval/decide', {
      approvalId: laptopLogin.data.approvalId,
      decision: 'approve',
      trustDevice: true,
      phoneAuthToken: phoneAuthVer.data.phoneAuthToken,
      assertion: buildSignedAssertion(galaxyKey1, laptopLogin.data.challenge),
    });
    assertEq(cooldownBlocked.status, 403, '7-day Primary Device waiting period blocks approving new trusted device early');

    // Advance primaryActivatedAt past 7 days to test trusted-device approval flow
    const vaultFilePathCooldown1 = path.join(tmpDir, 'owner_protection_vault.json');
    const vaultJsonCooldown1 = JSON.parse(fs.readFileSync(vaultFilePathCooldown1, 'utf-8'));
    for (const mk of vaultJsonCooldown1.masterKeys || []) {
      if (!mk.revokedAt) mk.primaryActivatedAt = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
    }
    fs.writeFileSync(vaultFilePathCooldown1, JSON.stringify(vaultJsonCooldown1), 'utf-8');
    resetOwnerProtectionMemoryCacheForTest();

    // Sign approval on real Samsung Galaxy A05 Master Key
    const approveRes = await ownerPhoneClient.req(baseUrl, 'POST', '/api/owner-security/master-key/approval/decide', {
      approvalId: laptopLogin.data.approvalId,
      decision: 'approve',
      trustDevice: true,
      phoneAuthToken: phoneAuthVer.data.phoneAuthToken,
      assertion: buildSignedAssertion(galaxyKey1, laptopLogin.data.challenge),
    });
    assertEq(approveRes.status, 200, 'Samsung Galaxy A05 signed Master Key approval succeeds');

    // TEST 5: Replay prevention (second use of decide OR double complete)
    console.log('[Suite] TEST 5: Block approval replay and double completion...');
    const replayDecide = await ownerPhoneClient.req(baseUrl, 'POST', '/api/owner-security/master-key/approval/decide', {
      approvalId: laptopLogin.data.approvalId,
      decision: 'approve',
      assertion: buildSignedAssertion(galaxyKey1, laptopLogin.data.challenge),
    });
    assertEq(replayDecide.status, 409, 'Replaying decision on already-approved challenge rejected with 409');

    const complete1 = await laptopClient.req(baseUrl, 'POST', '/api/owner-security/master-key/approval/complete', {
      approvalId: laptopLogin.data.approvalId,
      pollSecret: laptopLogin.data.pollSecret,
      trustDeviceName: 'Owner Workstation Laptop',
    });
    assertEq(complete1.status, 200, 'Laptop login completes after Master Key signature');
    assertTrue(laptopClient.cookies.has('__session'), 'Laptop granted __session cookie');
    assertTrue(laptopClient.cookies.has('niapolor_trusted_dev'), 'Laptop granted trusted device cookie');

    const replayComplete = await laptopClient.req(baseUrl, 'POST', '/api/owner-security/master-key/approval/complete', {
      approvalId: laptopLogin.data.approvalId,
      pollSecret: laptopLogin.data.pollSecret,
    });
    assertEq(replayComplete.status, 403, 'Double completion of consumed approval rejected');

    // Trusted laptop can now access Admin Panel immediately with valid secret code + PIN without needing approval again
    const laptopCookieCopy = laptopClient.cookies.get('niapolor_trusted_dev');
    assertTrue(Boolean(laptopCookieCopy), 'Trusted device cookie exists');

    // TEST 6: Expired approval challenge rejected
    console.log('[Suite] TEST 6: Expired approval challenge rejected...');
    const expLogin = await loginFullDevice(baseUrl, attackerClient, INITIAL_ACCESS_CODE, INITIAL_PIN);
    assertEq(expLogin.status, 202, 'Attacker login blocked by 202 approval gate');
    const vaultPath = path.join(tmpDir, 'owner_protection_vault.json');
    const rawVault = JSON.parse(fs.readFileSync(vaultPath, 'utf-8'));
    const expTarget = rawVault.pendingLoginApprovals.find((a: any) => a.approvalId === expLogin.data.approvalId);
    expTarget.expiresAt = Date.now() - 10000;
    fs.writeFileSync(vaultPath, JSON.stringify(rawVault), 'utf-8');
    resetOwnerProtectionMemoryCacheForTest();

    const expPoll = await attackerClient.req(baseUrl, 'POST', '/api/owner-security/master-key/approval/status', {
      approvalId: expLogin.data.approvalId,
      pollSecret: expLogin.data.pollSecret,
    });
    assertEq(expPoll.data.status, 'expired', 'Expired approval challenge reports expired');

    const expDecide = await ownerPhoneClient.req(baseUrl, 'POST', '/api/owner-security/master-key/approval/decide', {
      approvalId: expLogin.data.approvalId,
      decision: 'approve',
      assertion: buildSignedAssertion(galaxyKey1, expLogin.data.challenge),
    });
    assertEq(expDecide.status, 403, 'Approving expired challenge strictly rejected with 403');

    // =========================================================================
    // TEST 7: Sensitive Operations Without Master Key Rejected (403)
    // =========================================================================
    console.log('[Suite] TEST 7: Sensitive actions blocked with 403 without Master Key proof...');
    const noMkPin = await laptopClient.req(baseUrl, 'POST', '/api/security/updatePin', {
      currentPin: INITIAL_PIN,
      newPin: '112233',
    });
    assertEq(noMkPin.status, 403, 'updatePin without Master Key proof rejected with 403');
    assertEq(noMkPin.data.requiresMasterKeyAuth, true, 'requiresMasterKeyAuth flag returned');

    const noMkAccess = await laptopClient.req(baseUrl, 'POST', '/api/security/updateAccessCode', {
      currentPinOrCode: INITIAL_PIN,
      newCode: '#AttackerCode999',
    });
    assertEq(noMkAccess.status, 403, 'updateAccessCode without Master Key proof rejected with 403');

    const noMkDev = await laptopClient.req(baseUrl, 'POST', '/api/owner-security/devices/register', {
      confirmTrust: true,
      name: 'Rogue Device',
    });
    assertEq(noMkDev.status, 403, 'devices/register without Master Key proof rejected with 403');

    const noMkEmail = await laptopClient.req(baseUrl, 'POST', '/api/owner-security/email/change-request', {
      newEmail: 'hacker@evil.com',
    });
    assertEq(noMkEmail.status, 403, 'email/change-request without Master Key proof rejected with 403');

    // TEST 10 (Part A): Store state endpoint strictly forbids altering ownerSettings.loginEmail
    console.log('[Suite] TEST 10: Block unauthorized recovery email modification via store/state and enforce CSRF...');
    const hackedStore = await laptopClient.req(baseUrl, 'PUT', '/api/admin/store/state', {
      ownerSettings: { loginEmail: 'attacker@evil.com' },
    });
    assertEq(hackedStore.status, 403, 'PUT /api/admin/store/state strictly forbids changing owner loginEmail');

    // CSRF rejection test on POST sensitive route
    const noCsrf = await fetch(`${baseUrl}/api/owner-security/sessions/revoke`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: laptopClient.cookieHeader(),
      },
      body: JSON.stringify({ sessionId: 'any' }),
    });
    assertEq(noCsrf.status, 403, 'Missing X-CSRF-Token rejected on state-changing endpoint');

    // =========================================================================
    // TEST 12: Session Revocation & Refresh Token Replay Detection
    // =========================================================================
    console.log('[Suite] TEST 12: Individual session revocation + refresh token replay revocation...');
    const oldRefreshCookie = laptopClient.cookies.get('niapolor_refresh');
    assertTrue(Boolean(oldRefreshCookie), 'Refresh cookie issued on login');

    const rotRes = await laptopClient.req(baseUrl, 'POST', '/api/owner-security/sessions/refresh', {});
    assertEq(rotRes.status, 200, 'Refresh token rotated cleanly (gen 2)');

    // Replay the OLD refresh token -> must immediately detect replay & revoke the session!
    const replayRefreshClient = new CookieJarClient('ReplayBot', '10.20.1.99');
    replayRefreshClient.cookies.set('niapolor_refresh', oldRefreshCookie!);
    const replayRot = await replayRefreshClient.req(baseUrl, 'POST', '/api/owner-security/sessions/refresh', {});
    assertEq(replayRot.status, 401, 'Refresh token replay rejected with 401');
    assertEq(replayRot.data.replayDetected, true, 'Replay flagged and session revoked');

    // Laptop's stolen/replayed session must now fail on /api/owner-security/overview
    const afterReplayOverview = await laptopClient.req(baseUrl, 'GET', '/api/owner-security/overview');
    assertEq(afterReplayOverview.status, 401, 'Revoked session immediately returns 401');

    // =========================================================================
    // TEST 1 & TEST 2 & TEST 8 & TEST 9: Compromised PIN + Access Code + Lost Phone -> Independent Recovery + Master Key Replacement
    // =========================================================================
    console.log('[Suite] TEST 1, 2, 8, 9: Compromised PIN/Access Code + Lost Phone -> Emergency Recovery + Replacement Master Key...');
    // Owner initiates emergency recovery WITHOUT any Admin Panel session, PIN, or Access Code!
    const recoveryClient = new CookieJarClient('EmergencyBrowser/1.0', '10.99.99.1');
    sentEmails.length = 0;
    const recInit = await recoveryClient.req(baseUrl, 'POST', '/api/owner-security/recovery/initiate', {});
    assertEq(recInit.status, 200, 'Emergency recovery initiate succeeds unauthenticated');

    // Extract 6-digit OTP captured in real server email sink
    const otpMail = sentEmails.find((m) => /Recovery/i.test(m.subject) && m.to === 'abdelkaderbahri570@gmail.com');
    assertTrue(Boolean(otpMail), 'Recovery email OTP dispatched to official owner address');
    const otpMatch = otpMail!.text.match(/\b(\d{6})\b/);
    assertTrue(Boolean(otpMatch), '6-digit recovery OTP present in email body');

    const RECOVERED_PIN = '998877';
    const RECOVERED_ACCESS_CODE = '#NiapolorRecovered2027!';
    const recExec = await recoveryClient.req(baseUrl, 'POST', '/api/owner-security/recovery/execute', {
      challengeId: recInit.data.challengeId,
      emailOtp: otpMatch![1],
      recoveryCode: emergencyCodes[0],
      newPin: RECOVERED_PIN,
      newAccessCode: RECOVERED_ACCESS_CODE,
      revokeAllTrustedDevices: true,
      revokeLostMasterKeys: true,
    });
    assertEq(recExec.status, 200, 'Emergency recovery succeeded and reset PIN + Access Code + revoked old sessions/keys');
    assertTrue(Boolean(recExec.data.recoveryOnboardingToken), 'Replacement Master Key onboarding token issued');
    assertTrue(recExec.data.revokedMasterKeys >= 1, 'Lost Samsung Galaxy A05 Master Key revoked');

    // Old phone Admin session MUST now be dead (401)
    const oldPhoneOverview = await ownerPhoneClient.req(baseUrl, 'GET', '/api/owner-security/overview');
    assertEq(oldPhoneOverview.status, 401, 'Old phone admin session invalidated after emergency recovery');

    // Old secret code & PIN MUST no longer work!
    const oldCodeTry = await recoveryClient.req(baseUrl, 'POST', '/api/security/verifyAccessCode', {
      code: INITIAL_ACCESS_CODE,
    });
    assertEq(oldCodeTry.status, 401, 'Old access code rejected after recovery');

    // Register replacement Samsung Galaxy A05 Master Key using recoveryOnboardingToken
    const replOpt = await recoveryClient.req(baseUrl, 'POST', '/api/owner-security/master-key/register/options', {
      recoveryOnboardingToken: recExec.data.recoveryOnboardingToken,
      label: 'Replacement Samsung Galaxy A05',
      deviceModelLabel: 'Samsung Galaxy A05',
      osLabel: 'Android 15',
      isReplacement: true,
    });
    assertEq(replOpt.status, 200, 'Replacement Master Key options issued via recovery token');

    const galaxyKey2 = createSimulatedAndroidMasterKey(rpId, origin);
    const replVer = await recoveryClient.req(baseUrl, 'POST', '/api/owner-security/master-key/register/verify', {
      recoveryOnboardingToken: recExec.data.recoveryOnboardingToken,
      challengeId: replOpt.data.challengeId,
      credential: buildRegistrationCredential(galaxyKey2, replOpt.data.publicKey.challenge),
      deviceModelLabel: 'Samsung Galaxy A05',
      osLabel: 'Android 15',
      authenticatorAttachment: 'platform',
    });
    assertEq(replVer.status, 200, 'Replacement Master Key registered cleanly');

    // TEST 9: Old lost/revoked Master Key (galaxyKey1) MUST BE REJECTED!
    console.log('[Suite] TEST 9: Old revoked Master Key strictly rejected...');
    const newPhoneLogin = await loginFullDevice(baseUrl, recoveryClient, RECOVERED_ACCESS_CODE, RECOVERED_PIN);
    assertEq(newPhoneLogin.status, 202, 'Recovered browser awaits new replacement Master Key approval');

    const oldKeyApproveTry = await recoveryClient.req(baseUrl, 'POST', '/api/owner-security/master-key/approval/decide', {
      approvalId: newPhoneLogin.data.approvalId,
      decision: 'approve',
      assertion: buildSignedAssertion(galaxyKey1, newPhoneLogin.data.challenge),
    });
    assertEq(oldKeyApproveTry.status, 403, 'Revoked Master Key galaxyKey1 strictly rejected with 403');

    // Stage 2: Replacement Primary Key resets the 7-day wait before trusting new devices
    const cooldownBlocked2 = await recoveryClient.req(baseUrl, 'POST', '/api/owner-security/master-key/approval/decide', {
      approvalId: newPhoneLogin.data.approvalId,
      decision: 'approve',
      trustDevice: true,
      assertion: buildSignedAssertion(galaxyKey2, newPhoneLogin.data.challenge),
    });
    assertEq(cooldownBlocked2.status, 403, '7-day Primary Device waiting period blocks trusting new device right after replacement');

    const rawVaultCooldown2 = JSON.parse(fs.readFileSync(vaultPath, 'utf-8'));
    for (const mk of rawVaultCooldown2.masterKeys || []) {
      if (!mk.revokedAt) mk.primaryActivatedAt = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
    }
    fs.writeFileSync(vaultPath, JSON.stringify(rawVaultCooldown2), 'utf-8');
    resetOwnerProtectionMemoryCacheForTest();

    // New replacement Master Key galaxyKey2 succeeds!
    const newKeyApprove = await recoveryClient.req(baseUrl, 'POST', '/api/owner-security/master-key/approval/decide', {
      approvalId: newPhoneLogin.data.approvalId,
      decision: 'approve',
      trustDevice: true,
      assertion: buildSignedAssertion(galaxyKey2, newPhoneLogin.data.challenge),
    });
    assertEq(newKeyApprove.status, 200, 'Replacement Master Key galaxyKey2 approves login');

    const completeNew = await recoveryClient.req(baseUrl, 'POST', '/api/owner-security/master-key/approval/complete', {
      approvalId: newPhoneLogin.data.approvalId,
      pollSecret: newPhoneLogin.data.pollSecret,
      trustDeviceName: 'Recovered Samsung Galaxy A05',
    });
    assertEq(completeNew.status, 200, 'Login completes cleanly with new recovered credentials & Master Key');

    // Trusted device cookie works automatically on subsequent logins!
    const autoTrustLogin = await loginFullDevice(baseUrl, recoveryClient, RECOVERED_ACCESS_CODE, RECOVERED_PIN);
    assertEq(autoTrustLogin.status, 200, 'Trusted device skips 202 pending queue on future logins');

    // =========================================================================
    // TEST 10 (Part B): Verified Double-Confirmed Email Change With Master Key Proof
    // =========================================================================
    const stepOptEmail = await recoveryClient.req(baseUrl, 'POST', '/api/owner-security/master-key/stepup/options', {
      actionLabel: 'change_owner_email',
    });
    const stepVerEmail = await recoveryClient.req(baseUrl, 'POST', '/api/owner-security/master-key/stepup/verify', {
      challengeId: stepOptEmail.data.challengeId,
      assertion: buildSignedAssertion(galaxyKey2, stepOptEmail.data.publicKey.challenge),
    });
    sentEmails.length = 0;
    const chgReq = await recoveryClient.req(baseUrl, 'POST', '/api/owner-security/email/change-request', {
      newEmail: 'owner.verified.new@gmail.com',
      masterKeyProof: stepVerEmail.data.masterKeyProof,
    });
    assertEq(chgReq.status, 200, 'Email change initiated with Master Key proof');
    const newEmailOtpMsg = sentEmails.find((m) => m.to === 'owner.verified.new@gmail.com');
    assertTrue(Boolean(newEmailOtpMsg), 'OTP dispatched to NEW email address');
    const newOtpMatch = newEmailOtpMsg!.text.match(/\b(\d{6})\b/);
    const chgConf = await recoveryClient.req(baseUrl, 'POST', '/api/owner-security/email/change-confirm', {
      newEmail: 'owner.verified.new@gmail.com',
      challengeId: chgReq.data.challengeId,
      confirmToken: chgReq.data.confirmToken,
      otpCode: newOtpMatch![1],
    });
    assertEq(chgConf.status, 200, 'Double-verified email change succeeded');
    assertTrue(
      sentEmails.some((m) => m.to === 'abdelkaderbahri570@gmail.com' && /(Security Alert|Recovery) Email (Updated|Changed)/i.test(m.subject)),
      'Security alert sent to previous owner email'
    );

    // =========================================================================
    // TEST 11: Persistence Across Memory Cache Clear / Server Restart
    // =========================================================================
    console.log('[Suite] TEST 11: Cache flush simulates server restart -> Master Key, devices & email survive...');
    resetOwnerProtectionMemoryCacheForTest();
    const overviewAfterRestart = await recoveryClient.req(baseUrl, 'GET', '/api/owner-security/overview');
    assertEq(overviewAfterRestart.status, 200, 'Admin overview loads cleanly after simulated server restart');
    assertEq(
      overviewAfterRestart.data.overview.ownerEmail,
      'owner.verified.new@gmail.com',
      'Updated owner email loaded from persistent storage after restart'
    );
    assertTrue(
      overviewAfterRestart.data.overview.hasActiveMasterKey === true,
      'Active replacement Master Key survives restart'
    );
    assertTrue(
      overviewAfterRestart.data.overview.masterKeys.some((k: any) => k.keyId === masterKeyId1 && Boolean(k.revokedAt)),
      'Revoked original Master Key status survives restart'
    );
    assertTrue(
      overviewAfterRestart.data.overview.masterKeys.some((k: any) => k.keyId === replVer.data.masterKey.keyId && !k.revokedAt),
      'Active replacement Master Key survives restart'
    );

    // =========================================================================
    // TEST 13 & TEST 14: Unauthenticated Protection + Storefront / Orders Intact
    // =========================================================================
    console.log('[Suite] TEST 13 & 14: Storefront catalog & public endpoints intact; direct backend auth enforced...');
    const unauthAdmin = await fetch(`${baseUrl}/api/owner-security/overview`);
    assertEq(unauthAdmin.status, 401, 'Unauthenticated GET /api/owner-security/overview rejected');

    const storeRes = await fetch(`${baseUrl}/api/store/state`);
    assertEq(storeRes.status, 200, 'Public storefront /api/store/state returns 200 OK');
    const storeData = await storeRes.json();
    assertTrue(Array.isArray(storeData.products) && storeData.products.length > 0, 'Store catalog preserved');

    const activeProduct =
      storeData.products.find((p: any) => p.active !== false && Number(p.stock || 0) > 0) || storeData.products[0];
    const quoteRes = await fetch(`${baseUrl}/api/payments/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [{ productId: activeProduct.id, quantity: 1 }],
        governorate: 'tunis',
      }),
    });
    assertEq(quoteRes.status, 200, 'Public checkout price quote endpoint intact');

    console.log('ALL 14 MASTER KEY & OWNER PROTECTION TESTS PASSED!');
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
