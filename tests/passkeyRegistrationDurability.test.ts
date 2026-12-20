/**
 * NIAPOLOR Step 1 — Primary Google Passkey Registration, Durable Persistence & Post-Restart Retrieval Suite
 *
 * Verifies the complete 6-step pipeline end-to-end:
 * 1. Fail-closed 503 BEFORE browser passkey creation when server storage is ephemeral (RENDER=true without DB/DISK).
 * 2. Real ES256 (alg=-7) & Ed25519 (alg=-8) Google Passkey registration (BE=1, BS=1, UP=1, UV=1, signCount=0)
 *    with proxied Cloudflare Pages headers (x-forwarded-host: niapolor.pages.dev).
 * 3. Server-side validation & Firestore OCC durable persistence confirmation (`persistenceConfirmed === true`).
 * 4. Rollback & no false activation when Firestore persistence fails during /register/verify,
 *    plus preserving single-use `recboard1` onboarding token across failed verification attempts.
 * 5. Complete simulated Render restart (RAM cache flush + local JSON file deletion so Firestore is sole source)
 *    followed by Secret Access Code -> WebAuthn login options retrieval -> cryptographic assertion login without PIN.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import crypto from 'crypto';
import argon2 from 'argon2';
import { registerTestEmailSink } from '../server/securityMailer';
import {
  hasActiveMasterKey,
  resetOwnerProtectionMemoryCacheForTest,
} from '../server/ownerProtectionEngine';

const ACCESS_CODE = '#NiapolorStep1PasskeySecret!';
const FALLBACK_PIN = '839201';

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

interface PasskeyDevice {
  alg: -7 | -8;
  credentialId: string;
  credentialIdBuf: Buffer;
  privateKey: crypto.KeyObject;
  publicKey: crypto.KeyObject;
  rpId: string;
  origin: string;
  signCount: number;
}

function createGooglePasskeyDevice(alg: -7 | -8, rpId: string, origin: string): PasskeyDevice {
  const pair =
    alg === -8
      ? crypto.generateKeyPairSync('ed25519')
      : crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const credentialIdBuf = crypto.randomBytes(32);
  return {
    alg,
    credentialId: b64u(credentialIdBuf),
    credentialIdBuf,
    privateKey: pair.privateKey,
    publicKey: pair.publicKey,
    rpId,
    origin,
    signCount: 0, // Synced Google Passkeys commonly report signCount = 0
  };
}

function buildGooglePasskeyRegCredential(device: PasskeyDevice, challengeB64u: string) {
  let coseKey: Buffer;
  if (device.alg === -8) {
    const jwk = device.publicKey.export({ format: 'jwk' }) as { x: string };
    coseKey = cborMap([
      [cborInt(1), cborInt(1)], // kty = OKP
      [cborInt(3), cborInt(-8)], // alg = EdDSA
      [cborInt(-1), cborInt(6)], // crv = Ed25519
      [cborInt(-2), cborBytes(Buffer.from(jwk.x, 'base64url'))],
    ]);
  } else {
    const jwk = device.publicKey.export({ format: 'jwk' }) as { x: string; y: string };
    coseKey = cborMap([
      [cborInt(1), cborInt(2)], // kty = EC2
      [cborInt(3), cborInt(-7)], // alg = ES256
      [cborInt(-1), cborInt(1)], // crv = P-256
      [cborInt(-2), cborBytes(Buffer.from(jwk.x, 'base64url'))],
      [cborInt(-3), cborBytes(Buffer.from(jwk.y, 'base64url'))],
    ]);
  }

  const rpIdHash = crypto.createHash('sha256').update(device.rpId, 'utf8').digest();
  // UP(0x01) | UV(0x04) | BE(0x08) | BS(0x10) | AT(0x40) => Synced Google Passkey flags
  const flagsByte = 0x01 | 0x04 | 0x08 | 0x10 | 0x40;
  const signCountBuf = Buffer.alloc(4);
  signCountBuf.writeUInt32BE(device.signCount, 0);
  const aaguid = Buffer.from('ea9b8d664d011d213ce4b6b48cb575d4', 'hex'); // Google Password Manager AAGUID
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

function buildGooglePasskeyAssertion(device: PasskeyDevice, challengeB64u: string) {
  const rpIdHash = crypto.createHash('sha256').update(device.rpId, 'utf8').digest();
  // UP(0x01) | UV(0x04) | BE(0x08) | BS(0x10)
  const flagsByte = 0x01 | 0x04 | 0x08 | 0x10;
  const signCountBuf = Buffer.alloc(4);
  signCountBuf.writeUInt32BE(device.signCount, 0);
  const authData = Buffer.concat([rpIdHash, Buffer.from([flagsByte]), signCountBuf]);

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
  const signedData = Buffer.concat([authData, clientDataHash]);
  const signature =
    device.alg === -8
      ? crypto.sign(null, signedData, device.privateKey)
      : (() => {
          const signer = crypto.createSign('SHA256');
          signer.update(signedData);
          signer.end();
          return signer.sign(device.privateKey);
        })();

  return {
    id: device.credentialId,
    rawId: device.credentialId,
    authenticatorData: b64u(authData),
    clientDataJSON: b64u(clientDataJSON),
    signature: b64u(signature),
  };
}

class ClientSession {
  cookies = new Map<string, string>();
  csrfToken = '';

  constructor(private userAgent: string, private ip = '197.10.20.30') {}

  async req(baseUrl: string, method: string, urlPath: string, body?: any, extraHeaders: Record<string, string> = {}) {
    const cookieHeader = Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
    const headers: Record<string, string> = {
      'User-Agent': this.userAgent,
      'X-Forwarded-For': this.ip,
      ...extraHeaders,
    };
    if (cookieHeader) headers['Cookie'] = cookieHeader;
    if (this.csrfToken) headers['X-CSRF-Token'] = this.csrfToken;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const setCookies: string[] = (res.headers as any).getSetCookie ? (res.headers as any).getSetCookie() : [];
    for (const sc of setCookies) {
      const [pair] = sc.split(';');
      const idx = pair.indexOf('=');
      if (idx > 0) {
        const k = pair.slice(0, idx).trim();
        const v = pair.slice(idx + 1).trim();
        this.cookies.set(k, v);
        if (k === 'echox_csrf') this.csrfToken = v;
      }
    }
    const text = await res.text();
    let data: any = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text };
    }
    if (typeof data?.csrfToken === 'string' && data.csrfToken) {
      this.csrfToken = data.csrfToken;
    }
    return { status: res.status, data, headers: res.headers };
  }
}

async function run(): Promise<void> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'niapolor-passkey-step1-'));
  process.env.ECHOX_DISABLE_LISTEN = '1';
  const sentEmails: Array<{ to: string; subject: string; text: string }> = [];
  registerTestEmailSink((mail) => sentEmails.push(mail));

  // Mock Firestore REST + OAuth server
  const mockFsDocs = new Map<string, { data: any; updateTime: string }>();
  let failFirestoreWrites = false;
  let fsPatchCount = 0;

  const { privateKey: saPrivKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const saPem = saPrivKey.export({ type: 'pkcs8', format: 'pem' }).toString();

  const mockFsServer = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(Buffer.from(c));
    const bodyText = Buffer.concat(chunks).toString('utf8');

    if (req.method === 'POST' && reqUrl.pathname === '/oauth/token') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ access_token: 'mock-fs-token', expires_in: 3600 }));
      return;
    }

    const docMatch = reqUrl.pathname.match(/\/documents\/echox_system_state\/([^/]+)$/);
    if (docMatch) {
      const docId = decodeURIComponent(docMatch[1]);
      if (req.method === 'GET') {
        const existing = mockFsDocs.get(docId);
        if (!existing) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 404, status: 'NOT_FOUND', message: 'Not found' } }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(existing.data));
        return;
      }
      if (req.method === 'PATCH') {
        if (failFirestoreWrites) {
          res.writeHead(503, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 503, status: 'UNAVAILABLE', message: 'Simulated Firestore outage' } }));
          return;
        }
        const expectedUpdate = reqUrl.searchParams.get('currentDocument.updateTime');
        const expectedExists = reqUrl.searchParams.get('currentDocument.exists');
        const current = mockFsDocs.get(docId);
        if (expectedUpdate && current && current.updateTime !== expectedUpdate) {
          res.writeHead(409, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 409, status: 'ALREADY_EXISTS', message: 'OCC conflict' } }));
          return;
        }
        if (expectedExists === 'false' && current) {
          res.writeHead(409, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 409, status: 'ALREADY_EXISTS', message: 'Already exists' } }));
          return;
        }
        fsPatchCount++;
        const parsed = JSON.parse(bodyText);
        const updateTime = new Date(Date.now() + fsPatchCount * 10).toISOString();
        const stored = {
          name: reqUrl.pathname,
          fields: parsed.fields || {},
          updateTime,
        };
        mockFsDocs.set(docId, { data: stored, updateTime });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(stored));
        return;
      }
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Mock endpoint not found' }));
  });

  await new Promise<void>((resolve) => mockFsServer.listen(0, '127.0.0.1', resolve));
  const mockFsOrigin = `http://127.0.0.1:${(mockFsServer.address() as any).port}`;

  const saJson = JSON.stringify({
    type: 'service_account',
    project_id: 'gen-lang-client-0499444627',
    private_key_id: 'step1-test-key',
    private_key: saPem,
    client_email: 'step1-sa@gen-lang-client-0499444627.iam.gserviceaccount.com',
    token_uri: `${mockFsOrigin}/oauth/token`,
  });

  // Seed initial central_security_config and boot app server with Firestore enabled
  process.env.ECHOX_DISABLE_LISTEN = '1';
  process.env.DATA_DIR = tmpDir;
  process.env.ECHOX_DISABLE_VITE = 'true';
  process.env.ECHOX_SECURITY_HMAC_SECRET = crypto.randomBytes(48).toString('hex');
  process.env.OWNER_EMAIL = 'owner@niapolor.tn';
  process.env.SITE_URL = 'https://niapolor.pages.dev';
  process.env.VITE_SITE_URL = 'https://niapolor.pages.dev';
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON = saJson;
  process.env.FIRESTORE_REST_ORIGIN = mockFsOrigin;
  process.env.GOOGLE_OAUTH_TOKEN_URL = `${mockFsOrigin}/oauth/token`;

  const pinHash = await argon2.hash(FALLBACK_PIN, { type: argon2.argon2id });
  const accessHash = await argon2.hash(ACCESS_CODE, { type: argon2.argon2id });
  const seedSecConfig = {
    access_code_argon2: accessHash,
    pin_argon2: pinHash,
    updated_at: new Date().toISOString(),
    history: [{ type: 'STEP1_PASSKEY_SEED', timestamp: new Date().toISOString() }],
  };
  fs.writeFileSync(path.join(tmpDir, 'central_security_config.json'), JSON.stringify(seedSecConfig), 'utf-8');
  mockFsDocs.set('echox_central_security_config', {
    updateTime: new Date().toISOString(),
    data: {
      fields: {
        key: { stringValue: 'echox:central_security_config' },
        payloadJson: { stringValue: JSON.stringify(seedSecConfig) },
      },
      updateTime: new Date().toISOString(),
    },
  });

  const serverMod = await import('../server');
  await serverMod.ensureServerInitialized();
  const server = await new Promise<http.Server>((resolve) => {
    const s = serverMod.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as any).port}`;

  try {
    const owner = new ClientSession('Mozilla/5.0 (Linux; Android 15; SM-A055F) Chrome/133.0 Mobile', '197.15.20.44');

    // Step A: Login initially via Access Code + fallback PIN (no Primary Passkey registered yet)
    console.log('[PasskeyStep1] 1. Initial login before passkey registration...');
    const ac1 = await owner.req(baseUrl, 'POST', '/api/security/verifyAccessCode', { code: ACCESS_CODE });
    assertEq(ac1.status, 200, 'Step 1 Access Code succeeds');
    assertEq(ac1.data.webauthnLoginAvailable, false, 'No passkey active before registration');

    const pin1 = await owner.req(baseUrl, 'POST', '/api/security/verifyPin', {
      pin: FALLBACK_PIN,
      gateToken: ac1.data.gateToken,
    });
    assertEq(pin1.status, 200, 'Initial PIN login succeeds');

    // Step B: Verify fail-closed 503 BEFORE device passkey creation when server storage is ephemeral
    console.log('[PasskeyStep1] 2. Ephemeral Render storage blocks /register/options (503) before browser passkey prompt...');
    const savedSa = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    const savedDataDir = process.env.DATA_DIR;
    const savedRender = process.env.RENDER;
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '';
    process.env.DATA_DIR = '';
    process.env.RENDER = 'true';

    const ephemOpts = await owner.req(
      baseUrl,
      'POST',
      '/api/owner-security/master-key/register/options',
      {
        label: 'Google Passkey (Should Block Ephemeral)',
        deviceModelLabel: 'Samsung Galaxy A05',
        osLabel: 'Android 15',
      },
      { 'X-Forwarded-Host': 'niapolor.pages.dev' }
    );
    assertEq(ephemOpts.status, 503, 'Ephemeral Render runtime rejects /register/options with 503 BEFORE creating device passkey');
    assertEq(hasActiveMasterKey(), false, 'No active master key after ephemeral rejection');

    // Restore durable Firestore + DATA_DIR
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = savedSa;
    process.env.DATA_DIR = savedDataDir;
    process.env.RENDER = savedRender || '';
    resetOwnerProtectionMemoryCacheForTest();

    // Step C: Request /register/options through proxied host (no Origin header, only X-Forwarded-Host: niapolor.pages.dev)
    console.log('[PasskeyStep1] 3. Proxy RP ID resolution + Google Passkey (BE=1,BS=1,signCount=0) registration...');
    const regOpts = await owner.req(
      baseUrl,
      'POST',
      '/api/owner-security/master-key/register/options',
      {
        label: 'Samsung Galaxy A05 Google Passkey',
        deviceModelLabel: 'Samsung Galaxy A05',
        osLabel: 'Android 15',
      },
      { 'X-Forwarded-Host': 'niapolor.pages.dev' }
    );
    assertEq(regOpts.status, 200, '/register/options returns 200 when durable Firestore is active');
    assertEq(regOpts.data.publicKey.rp.id, 'niapolor.pages.dev', 'RP ID resolves to trusted x-forwarded-host niapolor.pages.dev');
    assertTrue(
      regOpts.data.publicKey.pubKeyCredParams.some((p: any) => p.alg === -8),
      'pubKeyCredParams advertises Ed25519 (alg=-8) alongside ES256 (-7) and RS256 (-257)'
    );

    const googlePasskeyEs256 = createGooglePasskeyDevice(-7, 'niapolor.pages.dev', 'https://niapolor.pages.dev');
    const es256RegCred = buildGooglePasskeyRegCredential(googlePasskeyEs256, regOpts.data.publicKey.challenge);

    // Step D: Simulate Firestore write failure during /register/verify -> MUST fail closed (503) and NOT activate key!
    failFirestoreWrites = true;
    const failedVerify = await owner.req(
      baseUrl,
      'POST',
      '/api/owner-security/master-key/register/verify',
      {
        challengeId: regOpts.data.challengeId,
        credential: es256RegCred,
        label: 'Samsung Galaxy A05 Google Passkey',
        deviceModelLabel: 'Samsung Galaxy A05',
        osLabel: 'Android 15',
        authenticatorAttachment: 'platform',
      },
      { Origin: 'https://niapolor.pages.dev', 'X-Forwarded-Host': 'niapolor.pages.dev' }
    );
    assertEq(failedVerify.status, 503, 'Firestore write failure during /register/verify rejects with 503');
    assertTrue(!failedVerify.data.success, 'Failed persistence NEVER returns success=true');
    assertEq(hasActiveMasterKey(), false, 'Vault cache rolls back cleanly on Firestore failure (no phantom active key)');
    failFirestoreWrites = false;

    // Retry /register/verify with same valid challenge now that Firestore is healthy -> must persist & confirm!
    const okVerify = await owner.req(
      baseUrl,
      'POST',
      '/api/owner-security/master-key/register/verify',
      {
        challengeId: regOpts.data.challengeId,
        credential: es256RegCred,
        label: 'Samsung Galaxy A05 Google Passkey',
        deviceModelLabel: 'Samsung Galaxy A05',
        osLabel: 'Android 15',
        authenticatorAttachment: 'platform',
      },
      { Origin: 'https://niapolor.pages.dev', 'X-Forwarded-Host': 'niapolor.pages.dev' }
    );
    assertEq(okVerify.status, 200, '/register/verify succeeds when Firestore confirms durable write');
    assertEq(okVerify.data.persistenceConfirmed, true, 'Response confirms durable storage (persistenceConfirmed=true)');
    assertEq(okVerify.data.persistenceProvider, 'firestore', 'Response reports persistenceProvider=firestore');
    assertEq(okVerify.data.masterKey.backupEligible, true, 'Google Passkey BE=1 stored');
    assertEq(okVerify.data.masterKey.backupState, true, 'Google Passkey BS=1 stored');
    assertEq(okVerify.data.masterKey.isDeviceBound, false, 'Synced passkey flag recorded cleanly');
    assertEq(hasActiveMasterKey(), true, 'Primary Master Key is active after durable persistence');

    // Step E: Simulate full Render restart — wipe RAM cache AND delete local JSON disk files so ONLY Firestore holds state!
    console.log('[PasskeyStep1] 4. Simulating Render server restart (RAM + local disk wiped, Firestore-only retrieval)...');
    for (const fname of fs.readdirSync(tmpDir)) {
      fs.rmSync(path.join(tmpDir, fname), { force: true });
    }
    resetOwnerProtectionMemoryCacheForTest();
    assertEq(fs.readdirSync(tmpDir).length, 0, 'Local disk directory completely wiped to force Firestore hydration');

    const freshBrowser = new ClientSession('Mozilla/5.0 (Linux; Android 15; SM-A055F) Chrome/133.0 Mobile', '41.226.10.99');
    const postRestartAc = await freshBrowser.req(
      baseUrl,
      'POST',
      '/api/security/verifyAccessCode',
      { code: ACCESS_CODE },
      { 'X-Forwarded-Host': 'niapolor.pages.dev' }
    );
    assertEq(postRestartAc.status, 200, 'Post-restart Access Code verified');
    assertEq(postRestartAc.data.webauthnLoginAvailable, true, 'Post-restart verifyAccessCode sees saved Primary Passkey from Firestore');

    const loginOpts = await freshBrowser.req(
      baseUrl,
      'POST',
      '/api/security/webauthn-login/options',
      { gateToken: postRestartAc.data.gateToken },
      { 'X-Forwarded-Host': 'niapolor.pages.dev' }
    );
    assertEq(loginOpts.status, 200, 'Post-restart webauthn-login/options succeeds');
    assertEq(loginOpts.data.available, true, 'WebAuthn login available after restart');
    assertEq(loginOpts.data.publicKey.rpId, 'niapolor.pages.dev', 'Login options preserve registered rpId=niapolor.pages.dev');
    assertEq(
      loginOpts.data.publicKey.allowCredentials[0].id,
      googlePasskeyEs256.credentialId,
      'Saved Google Passkey credentialId retrieved from Firestore after restart'
    );

    const loginVer = await freshBrowser.req(
      baseUrl,
      'POST',
      '/api/security/webauthn-login/verify',
      {
        gateToken: postRestartAc.data.gateToken,
        challengeId: loginOpts.data.challengeId,
        assertion: buildGooglePasskeyAssertion(googlePasskeyEs256, loginOpts.data.publicKey.challenge),
      },
      { Origin: 'https://niapolor.pages.dev', 'X-Forwarded-Host': 'niapolor.pages.dev' }
    );
    assertEq(loginVer.status, 200, 'Post-restart ES256 Google Passkey assertion login succeeds');
    assertEq(loginVer.data.authMethod, 'webauthn', 'Auth method is webauthn');
    assertEq(loginVer.data.skipPinRequired, true, 'Direct Admin Panel access granted without PIN prompt');

    // Step F: Generate recovery codes + test recoveryOnboardingToken Ed25519 (-8) registration & post-restart login
    console.log('[PasskeyStep1] 5. Recovery onboarding token safety + Ed25519 (alg=-8) passkey registration & restart login...');
    const stepUpOpts = await freshBrowser.req(
      baseUrl,
      'POST',
      '/api/owner-security/master-key/stepup/options',
      { actionLabel: 'regen_codes' },
      { Origin: 'https://niapolor.pages.dev', 'X-Forwarded-Host': 'niapolor.pages.dev' }
    );
    assertEq(stepUpOpts.status, 200, 'Step-up options issued for ES256 Google Passkey');
    const stepUpVer = await freshBrowser.req(
      baseUrl,
      'POST',
      '/api/owner-security/master-key/stepup/verify',
      {
        challengeId: stepUpOpts.data.challengeId,
        assertion: buildGooglePasskeyAssertion(googlePasskeyEs256, stepUpOpts.data.publicKey.challenge),
      },
      { Origin: 'https://niapolor.pages.dev', 'X-Forwarded-Host': 'niapolor.pages.dev' }
    );
    assertEq(stepUpVer.status, 200, 'Step-up verification succeeded');

    const regenRes = await freshBrowser.req(
      baseUrl,
      'POST',
      '/api/owner-security/recovery-codes/regenerate',
      { masterKeyProof: stepUpVer.data.masterKeyProof },
      { Origin: 'https://niapolor.pages.dev' }
    );
    assertEq(regenRes.status, 200, 'Recovery codes generated');
    const recoveryCode = regenRes.data.recoveryCodes[0] as string;

    const recClient = new ClientSession('EmergencyBrowser/1.0', '197.15.88.1');
    const recInit = await recClient.req(baseUrl, 'POST', '/api/owner-security/recovery/initiate', {});
    assertEq(recInit.status, 200, 'Recovery initiated');
    const otpMail = sentEmails.filter((m) => /Recovery/i.test(m.subject)).pop();
    const emailOtp = otpMail!.text.match(/\b(\d{6})\b/)![1];

    const recExec = await recClient.req(baseUrl, 'POST', '/api/owner-security/recovery/execute', {
      challengeId: recInit.data.challengeId,
      emailOtp,
      recoveryCode,
      newPin: FALLBACK_PIN,
      newAccessCode: ACCESS_CODE,
    });
    assertEq(recExec.status, 200, 'Recovery executed');
    const onboardingToken = recExec.data.recoveryOnboardingToken as string;
    assertTrue(Boolean(onboardingToken), 'recoveryOnboardingToken issued');

    const edOpts = await recClient.req(
      baseUrl,
      'POST',
      '/api/owner-security/master-key/register/options',
      {
        recoveryOnboardingToken: onboardingToken,
        label: 'Google Passkey Ed25519 Replacement',
        deviceModelLabel: 'Samsung Galaxy A05',
        osLabel: 'Android 15',
      },
      { Origin: 'https://niapolor.pages.dev', 'X-Forwarded-Host': 'niapolor.pages.dev' }
    );
    assertEq(edOpts.status, 200, 'Ed25519 onboarding registration options issued');

    // First submit a bad attestation -> must fail (403) WITHOUT burning onboardingToken!
    const badOnboardingVer = await recClient.req(
      baseUrl,
      'POST',
      '/api/owner-security/master-key/register/verify',
      {
        recoveryOnboardingToken: onboardingToken,
        challengeId: edOpts.data.challengeId,
        credential: { attestationObject: 'bad', clientDataJSON: 'bad' },
      },
      { Origin: 'https://niapolor.pages.dev' }
    );
    assertEq(badOnboardingVer.status, 403, 'Invalid attestation rejected with 403');

    // Retry with valid Ed25519 (alg=-8) Google Passkey using the same recoveryOnboardingToken!
    const edOptsRetry = await recClient.req(
      baseUrl,
      'POST',
      '/api/owner-security/master-key/register/options',
      {
        recoveryOnboardingToken: onboardingToken,
        label: 'Google Passkey Ed25519 Replacement',
        deviceModelLabel: 'Samsung Galaxy A05',
        osLabel: 'Android 15',
      },
      { Origin: 'https://niapolor.pages.dev', 'X-Forwarded-Host': 'niapolor.pages.dev' }
    );
    assertEq(edOptsRetry.status, 200, 'Onboarding token NOT burned by previous failed attempt');

    const edPasskey = createGooglePasskeyDevice(-8, 'niapolor.pages.dev', 'https://niapolor.pages.dev');
    const edCred = buildGooglePasskeyRegCredential(edPasskey, edOptsRetry.data.publicKey.challenge);
    const edVerifyOk = await recClient.req(
      baseUrl,
      'POST',
      '/api/owner-security/master-key/register/verify',
      {
        recoveryOnboardingToken: onboardingToken,
        challengeId: edOptsRetry.data.challengeId,
        credential: edCred,
        label: 'Google Passkey Ed25519 Replacement',
        deviceModelLabel: 'Samsung Galaxy A05',
        osLabel: 'Android 15',
      },
      { Origin: 'https://niapolor.pages.dev', 'X-Forwarded-Host': 'niapolor.pages.dev' }
    );
    assertEq(edVerifyOk.status, 200, 'Ed25519 Google Passkey persisted & activated');
    assertEq(edVerifyOk.data.persistenceConfirmed, true, 'Ed25519 persistenceConfirmed=true');
    assertEq(edVerifyOk.data.masterKey.coseAlg, -8, 'coseAlg=-8 recorded cleanly');

    // Replay of onboardingToken MUST now be rejected (403)
    const replayOnboarding = await recClient.req(
      baseUrl,
      'POST',
      '/api/owner-security/master-key/register/options',
      { recoveryOnboardingToken: onboardingToken },
      { Origin: 'https://niapolor.pages.dev' }
    );
    assertEq(replayOnboarding.status, 403, 'recoveryOnboardingToken consumed only after successful registration');

    // Second simulated restart: clear cache + disk again and log in with Ed25519 passkey
    for (const fname of fs.readdirSync(tmpDir)) {
      fs.rmSync(path.join(tmpDir, fname), { force: true });
    }
    resetOwnerProtectionMemoryCacheForTest();

    const browser2 = new ClientSession('Mozilla/5.0 (Linux; Android 15; SM-A055F) Chrome/133.0 Mobile', '41.226.10.100');
    const ac2 = await browser2.req(
      baseUrl,
      'POST',
      '/api/security/verifyAccessCode',
      { code: ACCESS_CODE },
      { 'X-Forwarded-Host': 'niapolor.pages.dev' }
    );
    assertEq(ac2.data.webauthnLoginAvailable, true, 'Ed25519 Google Passkey visible after second restart');
    const opt2 = await browser2.req(
      baseUrl,
      'POST',
      '/api/security/webauthn-login/options',
      { gateToken: ac2.data.gateToken },
      { 'X-Forwarded-Host': 'niapolor.pages.dev' }
    );
    assertEq(opt2.data.publicKey.allowCredentials[0].id, edPasskey.credentialId, 'Ed25519 credentialId retrieved');
    const ver2 = await browser2.req(
      baseUrl,
      'POST',
      '/api/security/webauthn-login/verify',
      {
        gateToken: ac2.data.gateToken,
        challengeId: opt2.data.challengeId,
        assertion: buildGooglePasskeyAssertion(edPasskey, opt2.data.publicKey.challenge),
      },
      { Origin: 'https://niapolor.pages.dev', 'X-Forwarded-Host': 'niapolor.pages.dev' }
    );
    assertEq(ver2.status, 200, 'Post-restart Ed25519 Google Passkey login succeeds');
    assertEq(ver2.data.skipPinRequired, true, 'Ed25519 login bypasses PIN prompt directly into Admin Panel');

    // Test 7: /api/health reports durablePersistence accurately (Firestore vs Render ephemeral) without leaking dataDir
    const pubHealthOk = await fetch(`${baseUrl}/api/health`);
    assertEq(pubHealthOk.status, 200, 'Public /api/health returns 200');
    const pubHealthJson = (await pubHealthOk.json()) as any;
    assertEq(pubHealthJson.durablePersistence, true, 'Public /api/health reports durablePersistence=true when Firestore active');
    assertEq(pubHealthJson.persistenceProvider, 'firestore', 'Public /api/health reports persistenceProvider=firestore');
    assertEq(pubHealthJson.dataDir, undefined, 'Public /api/health still hides internal dataDir');

    // Quoted "FIREBASE_SERVICE_ACCOUNT_JSON={...}" wrapper, escaped structural \n, base64 var, file path, partial pair, missing file & diagnosticCode
    const { getPersistenceStatus, probeCloudPersistenceConnection, savePersistentJson, deletePersistentJson } = await import('../server/cloudPersistence');
    const prevSaJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    const prevFirebaseAdminSdk = process.env.Firebase_Admin_SDK;
    const prevLowerClientEmail = process.env.client_email;
    const prevLowerPrivateKey = process.env.private_key;
    const prevSaB64 = process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
    const prevDbId = process.env.FIREBASE_FIRESTORE_DATABASE_ID;
    const prevProjId = process.env.FIREBASE_PROJECT_ID;
    const prevEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const prevKey = process.env.FIREBASE_PRIVATE_KEY;
    const prevGac = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    const prevDataDir = process.env.DATA_DIR;
    const prevRender = process.env.RENDER;
    const prevFsOrigin = process.env.FIRESTORE_REST_ORIGIN;
    const saFilePath = path.join(tmpDir, 'sa-test.json');
    fs.writeFileSync(saFilePath, prevSaJson || '', 'utf-8');
    try {
      process.env.DATA_DIR = '';
      process.env.RENDER = 'true';
      delete process.env.FIREBASE_FIRESTORE_DATABASE_ID;
      process.env.FIREBASE_PROJECT_ID = '"gen-lang-client-0499444627"';
      process.env.FIRESTORE_DATABASE_ID = '"ai-studio-echoxstore-test-alias"';
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = `"FIREBASE_SERVICE_ACCOUNT_JSON=${prevSaJson}"`;
      const stQuoted = getPersistenceStatus();
      assertEq(stQuoted.provider, 'firestore', 'Quoted FIREBASE_SERVICE_ACCOUNT_JSON= wrapper parses cleanly');
      assertEq(stQuoted.durable, false, 'Firestore MUST NOT report durable=true before real probe completes');
      assertEq(stQuoted.cloudVerified, null, 'cloudVerified is null before probe');
      assertEq(stQuoted.diagnosticCode, 'UNVERIFIED', 'diagnosticCode is UNVERIFIED before real probe');
      assertEq(stQuoted.firestoreProjectId, 'gen-lang-client-0499444627', 'Quoted FIREBASE_PROJECT_ID unwrapped');
      assertEq(stQuoted.firestoreDatabaseId, 'ai-studio-echoxstore-test-alias', 'Quoted FIRESTORE_DATABASE_ID unwrapped');

      // Firebase Admin SDK settings created in Vercel use this legacy JSON variable name.
      delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
      process.env.Firebase_Admin_SDK = prevSaJson!;
      const stAdminSdk = getPersistenceStatus();
      assertEq(stAdminSdk.provider, 'firestore', 'Firebase_Admin_SDK JSON activates Firestore');
      assertEq(stAdminSdk.matchedEnvName, 'FIREBASE_ADMIN_SDK', 'Firebase_Admin_SDK is recognized case-insensitively');

      // Some Firebase settings expose the service-account JSON fields individually.
      delete process.env.Firebase_Admin_SDK;
      const originalServiceAccount = JSON.parse(prevSaJson!) as Record<string, string>;
      process.env.client_email = originalServiceAccount.client_email;
      process.env.private_key = originalServiceAccount.private_key;
      const stLegacyPair = getPersistenceStatus();
      assertEq(stLegacyPair.provider, 'firestore', 'client_email/private_key fields activate Firestore');
      assertEq(stLegacyPair.credentialSource, 'env-keypair', 'Split Firebase fields are parsed as a keypair');
      assertEq(stLegacyPair.matchedEnvName, 'CLIENT_EMAIL+PRIVATE_KEY', 'Lowercase Firebase fields are recognized');
      delete process.env.client_email;
      delete process.env.private_key;
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = `"FIREBASE_SERVICE_ACCOUNT_JSON=${prevSaJson}"`;

      // Structural literal \\n outside JSON strings (single-line UI paste)
      const prettySa = JSON.stringify(JSON.parse(prevSaJson!), null, 2);
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = prettySa.replace(/\r?\n/g, '\\n');
      assertEq(getPersistenceStatus().provider, 'firestore', 'Literal escaped \\n outside JSON strings parses cleanly');

      // Markdown code fence wrapper
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '```json\n' + prettySa + '\n```';
      assertEq(getPersistenceStatus().provider, 'firestore', 'Markdown fenced JSON parses cleanly');

      // FIREBASE_SERVICE_ACCOUNT_JSON pointing to a Secret File path
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = saFilePath;
      const stFile = getPersistenceStatus();
      assertEq(stFile.provider, 'firestore', 'File path inside FIREBASE_SERVICE_ACCOUNT_JSON loads cleanly');
      assertEq(stFile.credentialSource, 'file', 'credentialSource reports file');

      // FIREBASE_SERVICE_ACCOUNT_BASE64 support + FAILED probe gate + /api/health MUST report durablePersistence=false
      delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
      process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 = Buffer.from(prevSaJson!, 'utf-8').toString('base64');
      const stB64Before = getPersistenceStatus();
      assertEq(stB64Before.provider, 'firestore', 'FIREBASE_SERVICE_ACCOUNT_BASE64 activates Firestore');
      assertEq(stB64Before.credentialSource, 'env-base64', 'credentialSource reports env-base64');
      assertEq(stB64Before.cloudVerified, null, 'cloudVerified starts null before probe after cred change');
      assertEq(stB64Before.durable, false, 'durable is false before probe');

      // Point Firestore REST to a failing 403 server and confirm durable=false, cloudVerified=false, diagnosticCode=PROBE_FAILED
      const denyFsServer = http.createServer((_req, res) => {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 403, status: 'PERMISSION_DENIED', message: 'IAM denied' } }));
      });
      await new Promise<void>((resolve) => denyFsServer.listen(0, '127.0.0.1', resolve));
      const denyFsOrigin = `http://127.0.0.1:${(denyFsServer.address() as any).port}`;
      try {
        process.env.FIRESTORE_REST_ORIGIN = denyFsOrigin;
        const failedProbe = await probeCloudPersistenceConnection();
        assertEq(failedProbe.ok, false, '403 Firestore probe returns ok=false');
        const stFailed = getPersistenceStatus();
        assertEq(stFailed.provider, 'firestore', 'provider remains firestore on probe failure');
        assertEq(stFailed.durable, false, 'durable MUST be false when Firestore probe fails');
        assertEq(stFailed.cloudVerified, false, 'cloudVerified MUST be false when Firestore probe fails');
        assertEq(stFailed.diagnosticCode, 'PROBE_FAILED', 'diagnosticCode MUST be PROBE_FAILED');
        const failedHealth = (await (await fetch(`${baseUrl}/api/health`)).json()) as any;
        assertEq(failedHealth.durablePersistence, false, '/api/health MUST NEVER report durablePersistence=true when cloudVerified=false');
      } finally {
        process.env.FIRESTORE_REST_ORIGIN = prevFsOrigin;
        await new Promise<void>((resolve) => denyFsServer.close(() => resolve()));
      }

      // Recovery: savePersistentJson is NOT deadlocked after PROBE_FAILED and restores durable=true once Firestore succeeds
      const recWrite = await savePersistentJson(
        'echox:durability_gate_probe',
        path.join(tmpDir, 'durability_gate_probe.json'),
        { recovered: true }
      );
      assertEq(recWrite.ok, true, 'savePersistentJson recovers cleanly once Firestore is reachable');
      assertEq(recWrite.durable, true, 'savePersistentJson reports durable=true only after confirmed Firestore write');
      const stRecovered = getPersistenceStatus();
      assertEq(stRecovered.cloudVerified, true, 'cloudVerified becomes true after confirmed Firestore write');
      assertEq(stRecovered.durable, true, 'durable becomes true after confirmed Firestore write');
      assertEq(stRecovered.diagnosticCode, 'OK', 'diagnosticCode returns to OK');
      const okHealthAfter = (await (await fetch(`${baseUrl}/api/health`)).json()) as any;
      assertEq(okHealthAfter.durablePersistence, true, '/api/health reports durablePersistence=true after real verification');

      // Delete verification consistency tests:
      // (a) Idempotent delete when document itself is missing (HTTP 404 NOT_FOUND)
      const delTestMode: { status: number; body: Record<string, unknown> } = { status: 404, body: { error: { code: 404, status: 'NOT_FOUND', message: 'Document not found.' } } };
      const delFsServer = http.createServer((_req, res) => {
        res.writeHead(delTestMode.status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(delTestMode.body));
      });
      await new Promise<void>((resolve) => delFsServer.listen(0, '127.0.0.1', resolve));
      const delFsOrigin = `http://127.0.0.1:${(delFsServer.address() as any).port}`;
      try {
        process.env.FIRESTORE_REST_ORIGIN = delFsOrigin;
        const delMissingDoc = await deletePersistentJson(
          'echox:nonexistent_doc',
          path.join(tmpDir, 'nonexistent_doc.json')
        );
        assertEq(delMissingDoc.ok, true, 'Idempotent delete succeeds when document itself is missing (404)');
        assertEq(delMissingDoc.durable, true, 'Idempotent document-404 delete reports durable=true on verified DB');
        assertEq(getPersistenceStatus().cloudVerified, true, 'cloudVerified remains true on document-404 delete');

        // (b) Missing database on HTTP 404 MUST fail and set cloudVerified=false, durable=false, PROBE_FAILED
        delTestMode.status = 404;
        delTestMode.body = { error: { code: 404, status: 'NOT_FOUND', message: 'The database (missing-db) does not exist for project gen-lang-client-0499444627.' } };
        const delMissingDb = await deletePersistentJson(
          'echox:durability_gate_probe',
          path.join(tmpDir, 'durability_gate_probe.json')
        );
        assertEq(delMissingDb.ok, false, 'Delete rejects missing Firestore database 404');
        assertEq(delMissingDb.durable, false, 'Delete missing-database 404 reports durable=false');
        const stDelDb = getPersistenceStatus();
        assertEq(stDelDb.cloudVerified, false, 'cloudVerified flips to false on missing-database 404 delete');
        assertEq(stDelDb.durable, false, 'durable flips to false on missing-database 404 delete');
        assertEq(stDelDb.diagnosticCode, 'PROBE_FAILED', 'diagnosticCode becomes PROBE_FAILED on missing-database delete');
        const delDbHealth = (await (await fetch(`${baseUrl}/api/health`)).json()) as any;
        assertEq(delDbHealth.durablePersistence, false, '/api/health reports durablePersistence=false after missing-DB delete');

        // Restore verified state via successful 200 delete, then test HTTP 403 delete error
        delTestMode.status = 200;
        delTestMode.body = {};
        const delOk = await deletePersistentJson(
          'echox:durability_gate_probe_ok',
          path.join(tmpDir, 'durability_gate_probe_ok.json')
        );
        assertEq(delOk.ok, true, 'HTTP 200 delete succeeds');
        assertEq(getPersistenceStatus().cloudVerified, true, 'cloudVerified restored to true after 200 delete');

        // (c) Failed delete (HTTP 403) MUST flip cloudVerified=false and durable=false
        delTestMode.status = 403;
        delTestMode.body = { error: { code: 403, status: 'PERMISSION_DENIED', message: 'Delete denied' } };
        const delDenied = await deletePersistentJson(
          'echox:durability_gate_probe_ok',
          path.join(tmpDir, 'durability_gate_probe_ok.json')
        );
        assertEq(delDenied.ok, false, 'HTTP 403 delete fails closed');
        assertEq(delDenied.durable, false, 'HTTP 403 delete reports durable=false');
        assertEq(getPersistenceStatus().cloudVerified, false, 'cloudVerified flips to false on HTTP 403 delete');
        assertEq(getPersistenceStatus().durable, false, 'durable flips to false on HTTP 403 delete');
        assertEq(getPersistenceStatus().diagnosticCode, 'PROBE_FAILED', 'diagnosticCode becomes PROBE_FAILED on HTTP 403 delete');
        const delDeniedHealth = (await (await fetch(`${baseUrl}/api/health`)).json()) as any;
        assertEq(delDeniedHealth.durablePersistence, false, '/api/health reports durablePersistence=false after failed delete');
      } finally {
        process.env.FIRESTORE_REST_ORIGIN = prevFsOrigin;
        await new Promise<void>((resolve) => delFsServer.close(() => resolve()));
      }
      delete process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;

      // Partial key pair surfaces PARTIAL_KEY_PAIR instead of silent null
      process.env.FIREBASE_CLIENT_EMAIL = 'partial@gen-lang-client-0499444627.iam.gserviceaccount.com';
      delete process.env.FIREBASE_PRIVATE_KEY;
      const stPartial = getPersistenceStatus();
      assertEq(stPartial.durable, false, 'Partial key pair stays ephemeral on Render');
      assertEq(stPartial.diagnosticCode, 'PARTIAL_KEY_PAIR', 'Partial key pair reports PARTIAL_KEY_PAIR');
      assertTrue(Boolean(stPartial.lastCloudError), 'Partial key pair populates lastCloudError');
      delete process.env.FIREBASE_CLIENT_EMAIL;

      // Missing GOOGLE_APPLICATION_CREDENTIALS file reports CREDENTIALS_FILE_NOT_FOUND
      process.env.GOOGLE_APPLICATION_CREDENTIALS = '/nonexistent/path/sa.json';
      const stMissingFile = getPersistenceStatus();
      assertEq(stMissingFile.diagnosticCode, 'CREDENTIALS_FILE_NOT_FOUND', 'Missing GAC file reports CREDENTIALS_FILE_NOT_FOUND');
      delete process.env.GOOGLE_APPLICATION_CREDENTIALS;

      // Empty string reports EMPTY_CREDENTIALS on Render
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '';
      const ephemHealth = (await (await fetch(`${baseUrl}/api/health`)).json()) as any;
      assertEq(ephemHealth.durablePersistence, false, 'Public /api/health reports durablePersistence=false on ephemeral Render');
      assertEq(ephemHealth.persistenceProvider, 'ephemeral-render-disk', 'Public /api/health reports ephemeral-render-disk');
      assertEq(getPersistenceStatus().diagnosticCode, 'EMPTY_CREDENTIALS', 'Empty FIREBASE_SERVICE_ACCOUNT_JSON reports EMPTY_CREDENTIALS');

      // Completely unset reports MISSING_CREDENTIALS
      delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
      assertEq(getPersistenceStatus().diagnosticCode, 'MISSING_CREDENTIALS', 'Unset credentials report MISSING_CREDENTIALS');
    } finally {
      if (prevSaJson !== undefined) process.env.FIREBASE_SERVICE_ACCOUNT_JSON = prevSaJson;
      else delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
      if (prevFirebaseAdminSdk !== undefined) process.env.Firebase_Admin_SDK = prevFirebaseAdminSdk;
      else delete process.env.Firebase_Admin_SDK;
      if (prevLowerClientEmail !== undefined) process.env.client_email = prevLowerClientEmail;
      else delete process.env.client_email;
      if (prevLowerPrivateKey !== undefined) process.env.private_key = prevLowerPrivateKey;
      else delete process.env.private_key;
      if (prevSaB64 !== undefined) process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 = prevSaB64;
      else delete process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
      if (prevDbId !== undefined) process.env.FIREBASE_FIRESTORE_DATABASE_ID = prevDbId;
      else delete process.env.FIREBASE_FIRESTORE_DATABASE_ID;
      if (prevProjId !== undefined) process.env.FIREBASE_PROJECT_ID = prevProjId;
      else delete process.env.FIREBASE_PROJECT_ID;
      if (prevEmail !== undefined) process.env.FIREBASE_CLIENT_EMAIL = prevEmail;
      else delete process.env.FIREBASE_CLIENT_EMAIL;
      if (prevKey !== undefined) process.env.FIREBASE_PRIVATE_KEY = prevKey;
      else delete process.env.FIREBASE_PRIVATE_KEY;
      if (prevGac !== undefined) process.env.GOOGLE_APPLICATION_CREDENTIALS = prevGac;
      else delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
      delete process.env.FIRESTORE_DATABASE_ID;
      if (prevDataDir !== undefined) process.env.DATA_DIR = prevDataDir;
      else delete process.env.DATA_DIR;
      if (prevRender !== undefined) process.env.RENDER = prevRender;
      else delete process.env.RENDER;
    }

    console.log('✅ ALL STEP 1 PASSKEY REGISTRATION, FIRESTORE DURABILITY & POST-RESTART TESTS PASSED!');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await new Promise<void>((resolve) => mockFsServer.close(() => resolve()));
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}

run().catch((err) => {
  console.error('❌ Passkey registration durability suite failed:', err);
  process.exit(1);
});
