/**
 * NIAPOLOR — STAGE 1 REMEDIATED ISOLATED TEST SUITE (NON-PRODUCTION)
 *
 * Covers every Critical, High, Medium, and Low remediation item from the
 * independent code review using strictly synthetic keys, synthetic Argon2id
 * credentials (m=65536, t=3, p=4), an in-memory loopback mock Firestore server
 * (`echox_system_state`), and temporary OS directories.
 *
 * Never mutates any production file, production Firestore, or live secrets.
 */

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import argon2 from 'argon2';
import {
  createStage1ExpressApp,
  Stage1CentralSecurityConfig,
  Stage1SecurityError,
  Stage1SecurityService,
} from './stage1SecurityFoundation';
import { startMockFirestoreServer } from './mockFirestoreServer';

const ARGON2_OPTS = {
  type: argon2.argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 4,
} as const;

function assertTrue(cond: boolean, message: string): void {
  if (!cond) throw new Error(`ASSERTION FAILED: ${message}`);
}

function assertEq<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`ASSERTION FAILED: ${message} (expected=${String(expected)}, actual=${String(actual)})`);
  }
}

interface TestCaseResult {
  name: string;
  passed: boolean;
  detail: string;
}

async function runStage1Suite(): Promise<void> {
  const results: TestCaseResult[] = [];
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'niapolor-stage1-remediated-'));

  const TEST_PROJECT_ID = 'test-niapolor-sandbox-project';
  const TEST_DB_ID = 'test-sandbox-db';
  const TEST_CLIENT_EMAIL = 'sandbox-runner@test-niapolor-sandbox-project.iam.gserviceaccount.com';
  const TEST_HMAC_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'; // 64 hex = 32B
  const TEST_ACCESS_CODE = '#SandboxAccess2026';
  const TEST_PIN = '948271';
  const FORBIDDEN_DEFAULT_ACCESS =
    '$argon2id$v=19$m=65536,t=3,p=4$c2FuZGJveGRlZmF1bHQx$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
  const FORBIDDEN_DEFAULT_PIN =
    '$argon2id$v=19$m=65536,t=3,p=4$c2FuZGJveGRlZmF1bHQy$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const mockFirestore = await startMockFirestoreServer({
    projectId: TEST_PROJECT_ID,
    databaseId: TEST_DB_ID,
    serviceAccountPublicKeyPem: publicKey,
    serviceAccountEmail: TEST_CLIENT_EMAIL,
  });

  const saPayloadObj = {
    type: 'service_account',
    project_id: TEST_PROJECT_ID,
    client_email: TEST_CLIENT_EMAIL,
    private_key: privateKey,
    token_uri: mockFirestore.oauthTokenUrl,
  };
  const validServiceAccountJson = JSON.stringify(saPayloadObj);

  const runCase = async (name: string, fn: () => Promise<string>) => {
    try {
      const detail = await fn();
      results.push({ name, passed: true, detail });
      console.log(`PASS | ${name} -> ${detail}`);
    } catch (err: unknown) {
      const msg = (err as Error)?.message || String(err);
      results.push({ name, passed: false, detail: msg });
      console.error(`FAIL | ${name} -> ${msg}`);
    }
  };

  try {
    // TEST 1: Reuse production cloudPersistence Service Account parser across ALL Render formats
    await runCase('1. Render Service Account compatibility via cloudPersistence.ts', async () => {
      const formats: Array<{ label: string; extraEnv: Partial<Record<'firebaseServiceAccountJson' | 'firebaseClientEmail' | 'firebasePrivateKey' | 'googleApplicationCredentials' | 'firebaseDatabaseId', string>> }> = [
        { label: 'raw JSON', extraEnv: { firebaseServiceAccountJson: validServiceAccountJson } },
        {
          label: 'Base64 JSON',
          extraEnv: { firebaseServiceAccountJson: Buffer.from(validServiceAccountJson, 'utf-8').toString('base64') },
        },
        {
          label: 'single-quoted JSON',
          extraEnv: { firebaseServiceAccountJson: `'${validServiceAccountJson}'` },
        },
        {
          label: 'ENV prefix + BOM + smart quotes',
          extraEnv: {
            firebaseServiceAccountJson: `\uFEFFFIREBASE_SERVICE_ACCOUNT_JSON=${validServiceAccountJson.replace(/"/g, '\u201C')}`,
          },
        },
        {
          label: 'double-encoded JSON',
          extraEnv: { firebaseServiceAccountJson: JSON.stringify(validServiceAccountJson) },
        },
        {
          label: 'split FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY',
          extraEnv: {
            firebaseServiceAccountJson: '',
            firebaseClientEmail: TEST_CLIENT_EMAIL,
            firebasePrivateKey: privateKey.replace(/\n/g, '\\n'),
          },
        },
      ];

      const credFile = path.join(tmpDir, 'sa_cred_file.json');
      fs.writeFileSync(credFile, validServiceAccountJson, { encoding: 'utf-8', mode: 0o600 });
      formats.push({
        label: 'GOOGLE_APPLICATION_CREDENTIALS file',
        extraEnv: { firebaseServiceAccountJson: '', googleApplicationCredentials: credFile },
      });

      for (const fmt of formats) {
        const svc = new Stage1SecurityService({
          firebaseProjectId: TEST_PROJECT_ID,
          firebaseDatabaseId: fmt.extraEnv.firebaseDatabaseId || TEST_DB_ID,
          firestoreRestOrigin: mockFirestore.origin,
          googleOauthTokenUrl: mockFirestore.oauthTokenUrl,
          hmacSecret: TEST_HMAC_SECRET,
          ...fmt.extraEnv,
        });
        const check = await svc.getFirestoreClient().validateCredentials();
        assertTrue(check.ok && Boolean(check.creds), `Format "${fmt.label}" failed to validate`);
        assertEq(check.persistence.provider, 'firestore', `Provider firestore for "${fmt.label}"`);
      }

      // Check G-LLXC1GEL75 fallback guard inside cloudPersistence.ts
      const gaBugSvc = new Stage1SecurityService({
        firebaseServiceAccountJson: validServiceAccountJson,
        firebaseProjectId: TEST_PROJECT_ID,
        firebaseDatabaseId: 'G-LLXC1GEL75',
        firestoreRestOrigin: mockFirestore.origin,
        googleOauthTokenUrl: mockFirestore.oauthTokenUrl,
      });
      const gaCheck = await gaBugSvc.getFirestoreClient().validateCredentials();
      assertTrue(
        gaCheck.ok && gaCheck.persistence.firestoreDatabaseId !== 'G-LLXC1GEL75',
        'GA Measurement ID G-LLXC1GEL75 remapped away safely by cloudPersistence.ts'
      );

      // Whitespace-only SA rejected cleanly
      const wsSvc = new Stage1SecurityService({
        firebaseServiceAccountJson: '   \n\t  ',
        firebaseProjectId: TEST_PROJECT_ID,
        firebaseDatabaseId: TEST_DB_ID,
        firestoreRestOrigin: mockFirestore.origin,
        googleOauthTokenUrl: mockFirestore.oauthTokenUrl,
        isEphemeralRuntime: true,
      });
      const wsCheck = await wsSvc.getFirestoreClient().validateCredentials();
      assertTrue(!wsCheck.ok && !wsCheck.persistence.durable, 'Whitespace-only SA rejected as ephemeral/invalid');

      return `Verified ${formats.length} Render SA formats + G-LLXC1GEL75 guard + whitespace rejection`;
    });

    // TEST 2: Access Code -> WRONG PIN (401) -> VALID PIN (200) -> Replay (403) -> Restart Replay (403) -> Session Preservation
    await runCase('2. Auth flow + wrong PIN 401 + durable gateToken restart replay + Master Key/CSRF/Refresh/min_session_valid_after', async () => {
      mockFirestore.setFaultMode('healthy');
      mockFirestore.setDelayMs(0);
      mockFirestore.clearDocuments();

      const accessHash = await argon2.hash(TEST_ACCESS_CODE, ARGON2_OPTS);
      const pinHash = await argon2.hash(TEST_PIN, ARGON2_OPTS);
      const minValid = Date.now() - 2000;
      const seededConfig: Stage1CentralSecurityConfig = {
        access_code_argon2: accessHash,
        pin_argon2: pinHash,
        updated_at: new Date().toISOString(),
        min_session_valid_after: minValid,
        history: [{ type: 'SANDBOX_SEED', timestamp: new Date().toISOString() }],
      };

      const mirrorDir = fs.mkdtempSync(path.join(tmpDir, 'mirror-atomic-'));
      const makeSvc = (enforced = false) =>
        new Stage1SecurityService({
          firebaseServiceAccountJson: validServiceAccountJson,
          firebaseProjectId: TEST_PROJECT_ID,
          firebaseDatabaseId: TEST_DB_ID,
          firestoreRestOrigin: mockFirestore.origin,
          googleOauthTokenUrl: mockFirestore.oauthTokenUrl,
          hmacSecret: TEST_HMAC_SECRET,
          forbiddenDefaultHashes: [FORBIDDEN_DEFAULT_ACCESS, FORBIDDEN_DEFAULT_PIN],
          isEphemeralRuntime: true,
          localMirrorDir: mirrorDir,
          multiDeviceProtectionEnforced: enforced,
        });

      const svc1 = makeSvc(false);
      const writeRes = await svc1.saveSecurityConfigStrict(seededConfig, { createOnly: true });
      assertTrue(writeRes.ok && writeRes.kind === 'committed', 'Config committed to echox_system_state');

      // Verify atomic local mirror permissions 0o600 and zero leftover .tmp files
      const mirrorPath = path.join(mirrorDir, 'central_security_config.mirror.json');
      assertEq(fs.statSync(mirrorPath).mode & 0o777, 0o600, 'Atomic mirror written with strict 0o600 permissions');
      assertEq(
        fs.readdirSync(mirrorDir).filter((f) => f.endsWith('.tmp')).length,
        0,
        'Zero leftover atomic temp files'
      );

      // Verify exact Firestore collection path echox_system_state
      assertTrue(
        Boolean(mockFirestore.getDocument('echox_central_security_config')),
        'Document stored in echox_system_state/echox_central_security_config'
      );

      // 2a. Fresh gateToken + WRONG PIN -> strictly 401 INVALID_PIN (not 403!)
      const gateWrong = await svc1.verifyAccessCode(TEST_ACCESS_CODE);
      let wrongPinCode = '';
      let wrongPinStatus = 0;
      try {
        await svc1.verifyPin({ pin: '000000', gateToken: gateWrong.gateToken });
      } catch (e: unknown) {
        if (e instanceof Stage1SecurityError) {
          wrongPinCode = e.code;
          wrongPinStatus = e.statusCode;
        }
      }
      assertEq(wrongPinStatus, 401, 'Wrong PIN with fresh gateToken returns 401');
      assertEq(wrongPinCode, 'INVALID_PIN', 'Wrong PIN returns INVALID_PIN');

      // 2b. Fresh gateToken + CORRECT PIN -> mints v2 session + echox_csrf + niapolor_refresh
      const gateOk = await svc1.verifyAccessCode(TEST_ACCESS_CODE);
      const sessionRes = await svc1.verifyPin({ pin: TEST_PIN, gateToken: gateOk.gateToken });
      assertTrue(!sessionRes.requiresMasterKeyApproval, 'Session minted when Master Key not enforced/device trusted');
      if (sessionRes.requiresMasterKeyApproval) throw new Error('Unexpected 202');
      assertTrue(sessionRes.sessionToken.startsWith('v2.'), 'v2 session minted');
      assertTrue(sessionRes.csrfToken.startsWith('csrf1.'), 'echox_csrf minted');
      assertTrue(sessionRes.refreshToken.startsWith('refresh1.'), 'niapolor_refresh minted');
      assertTrue(
        svc1.verifyCsrfToken(sessionRes.csrfToken, sessionRes.sessionId, TEST_HMAC_SECRET),
        'CSRF token bound to sessionId verifies cleanly'
      );

      // Verify persistent nonces stored in mock Firestore echox_system_state
      assertTrue(
        Boolean(mockFirestore.getDocument('echox_security_used_gate_nonces')),
        'Consumed gate nonce persisted in Firestore echox_system_state'
      );

      // 2c. Immediate replay of consumed gateToken -> 403 REPLAYED_GATE_TOKEN
      let replayStatus = 0;
      try {
        await svc1.verifyPin({ pin: TEST_PIN, gateToken: gateOk.gateToken });
      } catch (e: unknown) {
        if (e instanceof Stage1SecurityError) replayStatus = e.statusCode;
      }
      assertEq(replayStatus, 403, 'Consumed gateToken replay rejected in-process (403)');

      // 2d. Cold-restart simulation: brand new service instance with empty RAM hydrates nonces from Firestore
      const svcRestarted = makeSvc(false);
      let restartReplayStatus = 0;
      try {
        await svcRestarted.verifyPin({ pin: TEST_PIN, gateToken: gateOk.gateToken });
      } catch (e: unknown) {
        if (e instanceof Stage1SecurityError) restartReplayStatus = e.statusCode;
      }
      assertEq(restartReplayStatus, 403, 'Consumed gateToken replay rejected AFTER cold restart (403)');

      // 2e. min_session_valid_after enforcement rejects older valid HMAC session tokens
      const olderIat = minValid - 5000;
      const oldSessionToken = svcRestarted.createSignedSessionToken(
        'admin_old_before_cutoff',
        olderIat,
        Date.now() + 3600_000,
        TEST_HMAC_SECRET
      );
      const oldSessionCheck = await svcRestarted.verifySessionToken(oldSessionToken);
      assertTrue(!oldSessionCheck.valid, 'Session with issuedAt < min_session_valid_after rejected');

      // 2f. reauthToken preserves re-unlock and revokes superseded session
      const reauthRes = await svcRestarted.verifyPin({ pin: TEST_PIN, reauthToken: sessionRes.sessionToken });
      assertTrue(!reauthRes.requiresMasterKeyApproval, 'reauthToken unlock succeeded');
      const oldRevokedCheck = await svcRestarted.verifySessionToken(sessionRes.sessionToken);
      assertTrue(!oldRevokedCheck.valid, 'Superseded session revoked after reauthToken use');

      // 2g. Master Key enforcement: untrusted device without proof returns 202 approval requirement, trusted device passes
      const svcEnforced = makeSvc(true);
      const gateMk = await svcEnforced.verifyAccessCode(TEST_ACCESS_CODE);
      const pendingMk = await svcEnforced.verifyPin({ pin: TEST_PIN, gateToken: gateMk.gateToken });
      assertTrue(pendingMk.requiresMasterKeyApproval === true, 'Untrusted device requires Master Key approval when enforced');

      const gateTrusted = await svcEnforced.verifyAccessCode(TEST_ACCESS_CODE);
      const trustedToken = svcEnforced.createTrustedDeviceToken('dev_primary_phone', TEST_HMAC_SECRET);
      const trustedSession = await svcEnforced.verifyPin({
        pin: TEST_PIN,
        gateToken: gateTrusted.gateToken,
        trustedDeviceToken: trustedToken,
      });
      assertTrue(!trustedSession.requiresMasterKeyApproval && trustedSession.trustedDeviceId === 'dev_primary_phone', 'Trusted device unlocks directly');

      return 'Wrong PIN 401, replay across restart 403, min_session_valid_after, CSRF/Refresh/reauth/MasterKey all verified';
    });

    // TEST 3: Complete Firestore Error Classification + 401 UNAUTHENTICATED + AbortController Timeout
    await runCase('3. Complete Firestore error classification (including 401 & AbortController timeout)', async () => {
      mockFirestore.setFaultMode('healthy');
      mockFirestore.setDelayMs(0);
      mockFirestore.clearDocuments();

      const client = new Stage1SecurityService({
        firebaseServiceAccountJson: validServiceAccountJson,
        firebaseProjectId: TEST_PROJECT_ID,
        firebaseDatabaseId: TEST_DB_ID,
        firestoreRestOrigin: mockFirestore.origin,
        googleOauthTokenUrl: mockFirestore.oauthTokenUrl,
        hmacSecret: TEST_HMAC_SECRET,
        requestTimeoutMs: 250,
      }).getFirestoreClient();

      // 404 not_found
      const missingDoc = await client.readDocument('echox:central_security_config');
      assertEq(missingDoc.kind, 'not_found', 'Missing doc -> not_found');

      // 404 database_missing
      mockFirestore.setFaultMode('database_missing');
      assertEq((await client.readDocument('echox:central_security_config')).kind, 'database_missing', '404 database_missing');

      // 401 UNAUTHENTICATED
      mockFirestore.setFaultMode('unauthenticated');
      const unauthRes = await client.readDocument('echox:central_security_config');
      assertEq(unauthRes.kind, 'permission_or_auth_error', '401 -> permission_or_auth_error');
      assertEq(unauthRes.httpStatus, 401, 'HTTP 401 captured');

      // 403 PERMISSION_DENIED
      mockFirestore.setFaultMode('permission_denied');
      assertEq((await client.readDocument('echox:central_security_config')).kind, 'permission_or_auth_error', '403 -> permission_or_auth_error');

      // OAuth failure
      client.clearTokenCache();
      mockFirestore.setFaultMode('oauth_failure');
      assertEq((await client.readDocument('echox:central_security_config')).kind, 'permission_or_auth_error', 'OAuth failure -> permission_or_auth_error');

      // 503 server_error & 200 malformed JSON
      mockFirestore.setFaultMode('healthy');
      mockFirestore.seedDocument('echox_central_security_config', 'echox:central_security_config', { ok: true });
      mockFirestore.setFaultMode('server_error');
      assertEq((await client.readDocument('echox:central_security_config')).kind, 'server_error', '503 -> server_error');

      mockFirestore.setFaultMode('malformed_json');
      assertEq((await client.readDocument('echox:central_security_config')).kind, 'server_error', 'Malformed JSON -> server_error');

      // Real AbortController timeout (mock delays 600ms > 250ms requestTimeoutMs)
      mockFirestore.setFaultMode('healthy');
      mockFirestore.setDelayMs(600);
      const timeoutRes = await client.readDocument('echox:central_security_config');
      assertEq(timeoutRes.kind, 'network_error', 'AbortController timeout classified as network_error');
      mockFirestore.setDelayMs(0);

      return '404 not_found, 404 database_missing, 401, 403, OAuth, 503, malformed JSON, and AbortController timeout verified';
    });

    // TEST 4: Cold-Start Fail-Closed vs Authorized Bootstrap + SECURITY_CONFIG_CORRUPT + verifyPin Fail-Closed
    await runCase('4. Cold-start Fail-Closed, authorized-only bootstrap (exists=false), corrupt config 503', async () => {
      mockFirestore.setFaultMode('healthy');
      mockFirestore.setDelayMs(0);
      mockFirestore.clearDocuments();

      // 4a. Empty DB WITHOUT bootstrap -> 503 SECURITY_CONFIG_NOT_PROVISIONED
      const noBootSvc = new Stage1SecurityService({
        firebaseServiceAccountJson: validServiceAccountJson,
        firebaseProjectId: TEST_PROJECT_ID,
        firebaseDatabaseId: TEST_DB_ID,
        firestoreRestOrigin: mockFirestore.origin,
        googleOauthTokenUrl: mockFirestore.oauthTokenUrl,
        hmacSecret: TEST_HMAC_SECRET,
        forbiddenDefaultHashes: [FORBIDDEN_DEFAULT_ACCESS, FORBIDDEN_DEFAULT_PIN],
        isEphemeralRuntime: true,
      });
      let errCode = '';
      try {
        await noBootSvc.initializeFailClosed();
      } catch (e: unknown) {
        if (e instanceof Stage1SecurityError) errCode = e.code;
      }
      assertEq(errCode, 'SECURITY_CONFIG_NOT_PROVISIONED', 'Empty DB fails closed with 503 without bootstrap');

      // 4b. Empty DB WITH forbidden default hash -> rejected!
      const badBootSvc = new Stage1SecurityService({
        firebaseServiceAccountJson: validServiceAccountJson,
        firebaseProjectId: TEST_PROJECT_ID,
        firebaseDatabaseId: TEST_DB_ID,
        firestoreRestOrigin: mockFirestore.origin,
        googleOauthTokenUrl: mockFirestore.oauthTokenUrl,
        hmacSecret: TEST_HMAC_SECRET,
        bootstrapAccessHash: FORBIDDEN_DEFAULT_ACCESS,
        bootstrapPinHash: await argon2.hash(TEST_PIN, ARGON2_OPTS),
        forbiddenDefaultHashes: [FORBIDDEN_DEFAULT_ACCESS, FORBIDDEN_DEFAULT_PIN],
      });
      let badBootCode = '';
      try {
        await badBootSvc.initializeFailClosed();
      } catch (e: unknown) {
        if (e instanceof Stage1SecurityError) badBootCode = e.code;
      }
      assertEq(badBootCode, 'UNAUTHORIZED_OR_INVALID_BOOTSTRAP', 'Forbidden default bootstrap hash rejected');
      assertEq(mockFirestore.getDocument('echox_central_security_config'), undefined, 'Zero default doc created');

      // 4c. Empty DB WITH authorized non-default bootstrap hashes -> created once with exists=false
      const authAccessHash = await argon2.hash(TEST_ACCESS_CODE, ARGON2_OPTS);
      const authPinHash = await argon2.hash(TEST_PIN, ARGON2_OPTS);
      const authBootSvc = new Stage1SecurityService({
        firebaseServiceAccountJson: validServiceAccountJson,
        firebaseProjectId: TEST_PROJECT_ID,
        firebaseDatabaseId: TEST_DB_ID,
        firestoreRestOrigin: mockFirestore.origin,
        googleOauthTokenUrl: mockFirestore.oauthTokenUrl,
        hmacSecret: TEST_HMAC_SECRET,
        bootstrapAccessHash: authAccessHash,
        bootstrapPinHash: authPinHash,
        forbiddenDefaultHashes: [FORBIDDEN_DEFAULT_ACCESS, FORBIDDEN_DEFAULT_PIN],
      });
      const seeded = await authBootSvc.initializeFailClosed();
      assertEq(seeded.access_code_argon2, authAccessHash, 'Authorized bootstrap seeded config once');

      // Issue a valid gateToken while healthy, then drop Firestore to verify verifyPin ALSO fails closed (503)
      const gate = await authBootSvc.verifyAccessCode(TEST_ACCESS_CODE);
      authBootSvc.invalidateCaches();
      mockFirestore.setFaultMode('server_error');
      let verifyPinStatus = 0;
      try {
        await authBootSvc.verifyPin({ pin: TEST_PIN, gateToken: gate.gateToken });
      } catch (e: unknown) {
        if (e instanceof Stage1SecurityError) verifyPinStatus = e.statusCode;
      }
      assertEq(verifyPinStatus, 503, 'verifyPin fails closed with 503 when Firestore goes down');

      // 4d. Corrupt security config (missing pin_argon2) -> 503 SECURITY_CONFIG_CORRUPT
      mockFirestore.setFaultMode('healthy');
      mockFirestore.seedDocument('echox_central_security_config', 'echox:central_security_config', {
        access_code_argon2: authAccessHash,
        pin_argon2: 'not_an_argon2_hash',
        updated_at: new Date().toISOString(),
        history: [],
      });
      authBootSvc.invalidateCaches();
      let corruptCode = '';
      try {
        await authBootSvc.initializeFailClosed({ forceRefresh: true });
      } catch (e: unknown) {
        if (e instanceof Stage1SecurityError) corruptCode = e.code;
      }
      assertEq(corruptCode, 'SECURITY_CONFIG_CORRUPT', 'Corrupt/non-Argon2id doc rejected with SECURITY_CONFIG_CORRUPT');

      return 'Cold-start fail-closed, authorized bootstrap exists=false, verifyPin 503, and SECURITY_CONFIG_CORRUPT verified';
    });

    // TEST 5: OCC Conflicts (400 FAILED_PRECONDITION + 409 ABORTED + exists=false)
    await runCase('5. OCC conflict detection (400 FAILED_PRECONDITION, 409 ABORTED, exists=false race)', async () => {
      mockFirestore.setFaultMode('healthy');
      mockFirestore.clearDocuments();

      const accessHash = await argon2.hash(TEST_ACCESS_CODE, ARGON2_OPTS);
      const pinHash = await argon2.hash(TEST_PIN, ARGON2_OPTS);
      const cfg1: Stage1CentralSecurityConfig = {
        access_code_argon2: accessHash,
        pin_argon2: pinHash,
        updated_at: new Date().toISOString(),
        history: [],
      };

      const svc = new Stage1SecurityService({
        firebaseServiceAccountJson: validServiceAccountJson,
        firebaseProjectId: TEST_PROJECT_ID,
        firebaseDatabaseId: TEST_DB_ID,
        firestoreRestOrigin: mockFirestore.origin,
        googleOauthTokenUrl: mockFirestore.oauthTokenUrl,
        hmacSecret: TEST_HMAC_SECRET,
      });

      // Initial write without expectedUpdateTime uses exists=false; second concurrent initial write must conflict!
      await svc.saveSecurityConfigStrict(cfg1, { createOnly: true });
      const client = svc.getFirestoreClient();
      const raceRes = await client.writeDocument('echox:central_security_config', cfg1, { createOnly: true });
      assertEq(raceRes.kind, 'conflict', 'Second createOnly (exists=false) write classified as conflict');

      // Explicit HTTP 400 FAILED_PRECONDITION from Firestore REST
      mockFirestore.setFaultMode('patch_conflict_400');
      let conflict400Status = 0;
      try {
        await svc.saveSecurityConfigStrict({ ...cfg1, updated_at: new Date().toISOString() });
      } catch (e: unknown) {
        if (e instanceof Stage1SecurityError) conflict400Status = e.statusCode;
      }
      assertEq(conflict400Status, 409, 'Firestore HTTP 400 FAILED_PRECONDITION mapped to 409 conflict');

      // Explicit HTTP 409 ABORTED
      mockFirestore.setFaultMode('patch_conflict_409');
      let conflict409Status = 0;
      try {
        await svc.saveSecurityConfigStrict({ ...cfg1, updated_at: new Date().toISOString() });
      } catch (e: unknown) {
        if (e instanceof Stage1SecurityError) conflict409Status = e.statusCode;
      }
      assertEq(conflict409Status, 409, 'Firestore HTTP 409 ABORTED mapped to 409 conflict');
      mockFirestore.setFaultMode('healthy');

      return 'exists=false initial write race, HTTP 400 FAILED_PRECONDITION, and HTTP 409 ABORTED all handled as 409 conflict';
    });

    // TEST 6: Single-Flight Coalescing + Cache TTL + Pre-Firestore Rate Limiting (Quota DoS Protection)
    await runCase('6. Single-flight coalescing, Cache TTL, and pre-Firestore rate limiting', async () => {
      mockFirestore.setFaultMode('healthy');
      mockFirestore.clearDocuments();

      const accessHash = await argon2.hash(TEST_ACCESS_CODE, ARGON2_OPTS);
      const pinHash = await argon2.hash(TEST_PIN, ARGON2_OPTS);
      mockFirestore.seedDocument('echox_central_security_config', 'echox:central_security_config', {
        access_code_argon2: accessHash,
        pin_argon2: pinHash,
        updated_at: new Date().toISOString(),
        history: [],
      });

      const svc = new Stage1SecurityService({
        firebaseServiceAccountJson: validServiceAccountJson,
        firebaseProjectId: TEST_PROJECT_ID,
        firebaseDatabaseId: TEST_DB_ID,
        firestoreRestOrigin: mockFirestore.origin,
        googleOauthTokenUrl: mockFirestore.oauthTokenUrl,
        hmacSecret: TEST_HMAC_SECRET,
        statusCacheTtlMs: 10_000,
        configCacheTtlMs: 5_000,
      });

      mockFirestore.resetStats();
      // Fire 10 concurrent getSystemStatus() calls -> must coalesce into 1 Firestore read
      const burst = await Promise.all(Array.from({ length: 10 }, () => svc.getSystemStatus()));
      assertTrue(burst.every((b) => b.securityReady), 'All concurrent status calls succeeded');
      const afterBurstReads = mockFirestore.getStats().firestoreReads;
      assertEq(afterBurstReads, 1, '10 concurrent getSystemStatus calls coalesced to exactly 1 Firestore read');

      // Fire 10 more sequential calls within TTL -> 0 extra Firestore reads
      for (let i = 0; i < 10; i++) {
        const st = await svc.getSystemStatus();
        assertTrue(st.cached && st.securityReady, 'Cached status returned');
      }
      assertEq(mockFirestore.getStats().firestoreReads, 1, 'Sequential status calls served from Cache TTL with 0 extra reads');

      // Brute-force verifyAccessCode triggers 429 lockout and stops hitting Firestore / Argon2
      for (let i = 0; i < 5; i++) {
        try {
          await svc.verifyAccessCode('wrong-code-attempt', '10.99.99.99');
        } catch {
          // expected 401/429
        }
      }
      const readsBeforeLocked = mockFirestore.getStats().firestoreReads;
      let rateLockedStatus = 0;
      try {
        await svc.verifyAccessCode(TEST_ACCESS_CODE, '10.99.99.99');
      } catch (e: unknown) {
        if (e instanceof Stage1SecurityError) rateLockedStatus = e.statusCode;
      }
      assertEq(rateLockedStatus, 429, 'Blocked IP receives 429 RATE_LIMITED');
      assertEq(mockFirestore.getStats().firestoreReads, readsBeforeLocked, 'Rate-limited request executes 0 Firestore reads');

      return '20 status polls = 1 Firestore read (single-flight + TTL); locked IP triggers 429 before touching Firestore';
    });

    // TEST 7: Express End-to-End Integration (503 vs 500 propagation, safe sanitized errors, cookies)
    await runCase('7. Express E2E adapter (503 propagation, no secret leak, __session/echox_csrf/niapolor_refresh cookies)', async () => {
      mockFirestore.setFaultMode('healthy');
      mockFirestore.clearDocuments();

      const accessHash = await argon2.hash(TEST_ACCESS_CODE, ARGON2_OPTS);
      const pinHash = await argon2.hash(TEST_PIN, ARGON2_OPTS);
      mockFirestore.seedDocument('echox_central_security_config', 'echox:central_security_config', {
        access_code_argon2: accessHash,
        pin_argon2: pinHash,
        updated_at: new Date().toISOString(),
        history: [],
      });

      const svc = new Stage1SecurityService({
        firebaseServiceAccountJson: validServiceAccountJson,
        firebaseProjectId: TEST_PROJECT_ID,
        firebaseDatabaseId: TEST_DB_ID,
        firestoreRestOrigin: mockFirestore.origin,
        googleOauthTokenUrl: mockFirestore.oauthTokenUrl,
        hmacSecret: TEST_HMAC_SECRET,
        isEphemeralRuntime: true,
      });

      const app = createStage1ExpressApp(svc);
      const server = await new Promise<import('http').Server>((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
      });

      try {
        const addr = server.address();
        if (!addr || typeof addr === 'string') throw new Error('Express failed to bind');
        const baseUrl = `http://127.0.0.1:${addr.port}`;

        // 7a. Full Express login Access Code -> PIN -> cookies + adminCheck
        const acRes = await fetch(`${baseUrl}/api/security/verifyAccessCode`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: TEST_ACCESS_CODE }),
        });
        assertEq(acRes.status, 200, 'Express verifyAccessCode 200');
        const acBody = (await acRes.json()) as { gateToken: string };

        const pinRes = await fetch(`${baseUrl}/api/security/verifyPin`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin: TEST_PIN, gateToken: acBody.gateToken }),
        });
        assertEq(pinRes.status, 200, 'Express verifyPin 200');
        const setCookieHeader = pinRes.headers.getSetCookie().join('; ');
        assertTrue(setCookieHeader.includes('__session=v2.'), '__session v2 cookie set');
        assertTrue(setCookieHeader.includes('echox_csrf=csrf1.'), 'echox_csrf cookie set');
        assertTrue(setCookieHeader.includes('niapolor_refresh=refresh1.'), 'niapolor_refresh cookie set');
        const pinBody = (await pinRes.json()) as { sessionToken: string };

        const adminCheckRes = await fetch(`${baseUrl}/api/security/adminCheck`, {
          headers: { Authorization: `Bearer ${pinBody.sessionToken}` },
        });
        assertEq(adminCheckRes.status, 200, 'Admin check authorized with minted v2 session');

        // 7b. Missing/short HMAC over Express returns 503 HMAC_SECRET_NOT_CONFIGURED (NEVER 500!)
        const noHmacApp = createStage1ExpressApp(
          new Stage1SecurityService({
            firebaseServiceAccountJson: validServiceAccountJson,
            firebaseProjectId: TEST_PROJECT_ID,
            firebaseDatabaseId: TEST_DB_ID,
            firestoreRestOrigin: mockFirestore.origin,
            googleOauthTokenUrl: mockFirestore.oauthTokenUrl,
            hmacSecret: 'too_short',
          })
        );
        const noHmacSrv = await new Promise<import('http').Server>((resolve) => {
          const s = noHmacApp.listen(0, '127.0.0.1', () => resolve(s));
        });
        try {
          const a2 = noHmacSrv.address() as import('net').AddressInfo;
          const r503 = await fetch(`http://127.0.0.1:${a2.port}/api/security/verifyAccessCode`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code: TEST_ACCESS_CODE }),
          });
          assertEq(r503.status, 503, 'Short HMAC returns HTTP 503 instead of 500');
          const b503 = (await r503.json()) as { code?: string; error?: string };
          assertEq(b503.code, 'HMAC_SECRET_NOT_CONFIGURED', 'Returns HMAC_SECRET_NOT_CONFIGURED');
        } finally {
          await new Promise<void>((r) => noHmacSrv.close(() => r()));
        }

        // 7c. Firestore down over Express returns 503 SECURITY_STORAGE_UNAVAILABLE and zero secret leakage
        svc.invalidateCaches();
        mockFirestore.setFaultMode('permission_denied');
        const downRes = await fetch(`${baseUrl}/api/security/verifyAccessCode`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: TEST_ACCESS_CODE }),
        });
        assertEq(downRes.status, 503, 'Firestore error returns HTTP 503 instead of 500');
        const downBodyText = await downRes.text();
        assertTrue(!downBodyText.includes('BEGIN PRIVATE KEY') && !downBodyText.includes('ya29.'), 'No PEM or OAuth token leaked in HTTP 503 body');
      } finally {
        await new Promise<void>((r) => server.close(() => r()));
      }

      return 'Express E2E auth cookies, 503 propagation, HMAC error handling, and zero secret leak verified';
    });

    // TEST 8: Zero Ephemeral Storage & Zero Local Disk Fallback on Firestore Failure
    await runCase('8. Ephemeral storage rejection + zero local files written on Firestore failure', async () => {
      const ephDir = fs.mkdtempSync(path.join(os.tmpdir(), 'niapolor-eph-check-'));
      try {
        const ephSvc = new Stage1SecurityService({
          firebaseServiceAccountJson: '',
          firebaseProjectId: TEST_PROJECT_ID,
          firebaseDatabaseId: TEST_DB_ID,
          firestoreRestOrigin: mockFirestore.origin,
          googleOauthTokenUrl: mockFirestore.oauthTokenUrl,
          hmacSecret: TEST_HMAC_SECRET,
          isEphemeralRuntime: true,
          localMirrorDir: ephDir,
        });

        const st = await ephSvc.getSystemStatus({ forceRefresh: true });
        assertTrue(st.ephemeralRejected && !st.securityReady, 'Ephemeral status rejected cleanly');

        let initCode = '';
        try {
          await ephSvc.initializeFailClosed({ forceRefresh: true });
        } catch (e: unknown) {
          if (e instanceof Stage1SecurityError) initCode = e.code;
        }
        assertEq(initCode, 'EPHEMERAL_STORAGE_REJECTED', 'initializeFailClosed rejects ephemeral runtime with 503');

        mockFirestore.setFaultMode('server_error');
        const failWriteSvc = new Stage1SecurityService({
          firebaseServiceAccountJson: validServiceAccountJson,
          firebaseProjectId: TEST_PROJECT_ID,
          firebaseDatabaseId: TEST_DB_ID,
          firestoreRestOrigin: mockFirestore.origin,
          googleOauthTokenUrl: mockFirestore.oauthTokenUrl,
          hmacSecret: TEST_HMAC_SECRET,
          isEphemeralRuntime: true,
          localMirrorDir: ephDir,
        });
        let writeErr = false;
        try {
          await failWriteSvc.saveSecurityConfigStrict({
            access_code_argon2: await argon2.hash(TEST_ACCESS_CODE, ARGON2_OPTS),
            pin_argon2: await argon2.hash(TEST_PIN, ARGON2_OPTS),
            updated_at: new Date().toISOString(),
            history: [],
          });
        } catch (e: unknown) {
          writeErr = e instanceof Stage1SecurityError && e.statusCode === 503;
        }
        assertTrue(writeErr, 'Firestore write failure throws 503');
        assertEq(fs.readdirSync(ephDir).length, 0, 'Zero local fallback files written when Firestore fails');
      } finally {
        fs.rmSync(ephDir, { recursive: true, force: true });
      }

      return 'Ephemeral storage rejected (503) and zero fallback files written when Firestore unavailable';
    });

    const failed = results.filter((r) => !r.passed);
    console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} Stage 1 Remediated Sandbox Tests Passed`);
    if (failed.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    await mockFirestore.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

void runStage1Suite();
