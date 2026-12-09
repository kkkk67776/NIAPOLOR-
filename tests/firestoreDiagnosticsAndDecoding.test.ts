import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import argon2 from 'argon2';

function assertEq<T>(actual: T, expected: T, message: string): void {
  assert.strictEqual(actual, expected, `${message} (expected=${String(expected)}, actual=${String(actual)})`);
}

function assertTrue(cond: boolean, message: string): void {
  assert.strictEqual(Boolean(cond), true, message);
}

async function run(): Promise<void> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'niapolor-fs-diag-'));
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });

  const serviceAccount = {
    type: 'service_account',
    project_id: 'gen-lang-client-0499444627',
    private_key_id: 'diag-test-key',
    private_key: privateKey,
    client_email: 'diag-test@gen-lang-client-0499444627.iam.gserviceaccount.com',
    client_id: '1234567890',
    token_uri: '',
  };

  let fsMode:
    | 'healthy'
    | 'db_missing_404'
    | 'html_404'
    | 'empty_404'
    | 'route_json_404'
    | 'permission_denied_403'
    | 'server_503'
    | 'oauth_401' = 'healthy';
  const fsDocs = new Map<string, Record<string, unknown>>();
  let securityOrStoreWriteAttempts = 0;

  const oauthServer = http.createServer((req, res) => {
    if ((req.url === '/token' || req.url === '/token-fail') && req.method === 'POST') {
      if (req.url === '/token-fail' || fsMode === 'oauth_401') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'invalid_grant', error_description: 'Token failure test' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ access_token: 'mock-oauth-token', expires_in: 3600 }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => oauthServer.listen(0, '127.0.0.1', resolve));
  const oauthPort = (oauthServer.address() as any).port;
  serviceAccount.token_uri = `http://127.0.0.1:${oauthPort}/token`;

  const fsServer = http.createServer((req, res) => {
    const matchWrite = (req.url || '').match(/\/documents\/echox_system_state\/([^/?]+)/);
    const writeDocId = matchWrite ? decodeURIComponent(matchWrite[1]) : '';
    if (req.method !== 'GET') {
      if (writeDocId === 'echox_central_security_config' || writeDocId === 'echox_storefront_state') {
        securityOrStoreWriteAttempts++;
      }
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 403, status: 'PERMISSION_DENIED', message: 'Writes forbidden in test' } }));
      return;
    }
    if (fsMode === 'db_missing_404') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 404, status: 'NOT_FOUND', message: 'The database missing-db does not exist for project gen-lang-client-0499444627.' } }));
      return;
    }
    if (fsMode === 'html_404') {
      res.writeHead(404, { 'Content-Type': 'text/html' });
      res.end('<html><body>404 Not Found</body></html>');
      return;
    }
    if (fsMode === 'empty_404') {
      res.writeHead(404);
      res.end();
      return;
    }
    if (fsMode === 'route_json_404') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 404, status: 'NOT_FOUND', message: 'Route not found' } }));
      return;
    }
    if (fsMode === 'permission_denied_403') {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 403, status: 'PERMISSION_DENIED', message: 'IAM denied' } }));
      return;
    }
    if (fsMode === 'server_503') {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 503, status: 'UNAVAILABLE', message: 'Backend down' } }));
      return;
    }

    const match = (req.url || '').match(/\/documents\/echox_system_state\/([^/?]+)/);
    const docId = match ? decodeURIComponent(match[1]) : '';
    const existing = fsDocs.get(docId);
    if (!existing) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          error: {
            code: 404,
            status: 'NOT_FOUND',
            message: `Document "projects/gen-lang-client-0499444627/databases/test/documents/echox_system_state/${docId}" not found.`,
          },
        })
      );
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(existing));
  });
  await new Promise<void>((resolve) => fsServer.listen(0, '127.0.0.1', resolve));
  const fsPort = (fsServer.address() as any).port;

  process.env.NODE_ENV = 'production';
  process.env.ECHOX_DISABLE_LISTEN = '1';
  process.env.DATA_DIR = tmpDir;
  process.env.RENDER = 'true';
  process.env.RENDER_SERVICE_ID = 'srv-diag-test';
  process.env.ECHOX_SECURITY_HMAC_SECRET = crypto.randomBytes(32).toString('hex');
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify(serviceAccount);
  process.env.GOOGLE_OAUTH_TOKEN_URL = `http://127.0.0.1:${oauthPort}/token`;
  process.env.FIRESTORE_REST_ORIGIN = `http://127.0.0.1:${fsPort}`;
  delete process.env.ECHOX_BOOTSTRAP_ACCESS_HASH;
  delete process.env.ECHOX_BOOTSTRAP_PIN_HASH;

  const validAccessHash = await argon2.hash('ORIG_CODE_998877', { type: argon2.argon2id });
  const validPinHash = await argon2.hash('998877', { type: argon2.argon2id });

  const { loadCloudJsonWithMeta } = await import('../server/cloudPersistence');

  try {
    // 1. Confirmed missing document (404 on healthy DB)
    fsMode = 'healthy';
    const rMissing = await loadCloudJsonWithMeta('echox:central_security_config');
    assertEq(rMissing.ok, true, 'Missing doc read returns ok=true');
    assertEq(rMissing.exists, false, 'Missing doc read returns exists=false');
    assertEq(rMissing.docStatus, 'confirmed_missing', 'Missing doc reports confirmed_missing');

    // 2. Database missing (404) MUST be uncheckable, never confirmed_missing
    fsMode = 'db_missing_404';
    const rDbMissing = await loadCloudJsonWithMeta('echox:central_security_config');
    assertEq(rDbMissing.ok, false, 'Missing DB 404 returns ok=false');
    assertEq(rDbMissing.docStatus, 'uncheckable', 'Missing DB 404 reports uncheckable (never confirmed_missing)');

    // 3. HTML 404, empty 404, and non-document JSON 404 MUST be uncheckable, never confirmed_missing
    fsMode = 'html_404';
    const rHtml404 = await loadCloudJsonWithMeta('echox:central_security_config');
    assertEq(rHtml404.ok, false, 'HTML 404 returns ok=false');
    assertEq(rHtml404.docStatus, 'uncheckable', 'HTML 404 reports uncheckable (never confirmed_missing)');

    fsMode = 'empty_404';
    const rEmpty404 = await loadCloudJsonWithMeta('echox:central_security_config');
    assertEq(rEmpty404.ok, false, 'Empty 404 returns ok=false');
    assertEq(rEmpty404.docStatus, 'uncheckable', 'Empty 404 reports uncheckable (never confirmed_missing)');

    fsMode = 'route_json_404';
    const rRoute404 = await loadCloudJsonWithMeta('echox:central_security_config');
    assertEq(rRoute404.ok, false, 'Generic JSON Route 404 returns ok=false');
    assertEq(rRoute404.docStatus, 'uncheckable', 'Generic JSON Route 404 reports uncheckable (never confirmed_missing)');

    // 4. Permission denied (403) MUST be uncheckable
    fsMode = 'permission_denied_403';
    const rPerm = await loadCloudJsonWithMeta('echox:central_security_config');
    assertEq(rPerm.ok, false, '403 PERMISSION_DENIED returns ok=false');
    assertEq(rPerm.docStatus, 'uncheckable', '403 reports uncheckable');

    // 5. Server error (503) MUST be uncheckable
    fsMode = 'server_503';
    const r503 = await loadCloudJsonWithMeta('echox:central_security_config');
    assertEq(r503.ok, false, '503 returns ok=false');
    assertEq(r503.docStatus, 'uncheckable', '503 reports uncheckable');

    // 6. OAuth failure (401) MUST be uncheckable
    fsMode = 'oauth_401';
    process.env.GOOGLE_OAUTH_TOKEN_URL = `http://127.0.0.1:${oauthPort}/token-fail`;
    const rOauth = await loadCloudJsonWithMeta('echox:central_security_config');
    process.env.GOOGLE_OAUTH_TOKEN_URL = `http://127.0.0.1:${oauthPort}/token`;
    assertEq(rOauth.ok, false, 'OAuth 401 returns ok=false');
    assertEq(rOauth.docStatus, 'uncheckable', 'OAuth 401 reports uncheckable');

    // 7. Malformed payloadJson string on HTTP 200 does NOT crash and reports exists_unreadable
    fsMode = 'healthy';
    fsDocs.set('echox_central_security_config', {
      fields: {
        key: { stringValue: 'echox:central_security_config' },
        payloadJson: { stringValue: '{broken_json' },
      },
    });
    const rCorrupt = await loadCloudJsonWithMeta('echox:central_security_config');
    assertEq(rCorrupt.ok, true, 'Malformed payloadJson still recognizes Firestore HTTP 200 ok=true');
    assertEq(rCorrupt.exists, true, 'Malformed payloadJson sets exists=true');
    assertEq(rCorrupt.docStatus, 'exists_unreadable', 'Malformed payloadJson sets exists_unreadable');

    // 8. Empty document `{}` on HTTP 200 reports exists_unreadable
    fsDocs.set('echox_central_security_config', { fields: {} });
    const rEmptyDoc = await loadCloudJsonWithMeta('echox:central_security_config');
    assertEq(rEmptyDoc.docStatus, 'exists_unreadable', 'Empty doc sets exists_unreadable');

    // 9. Double-encoded JSON in payloadJson decodes cleanly
    fsDocs.set('echox_central_security_config', {
      fields: {
        payloadJson: {
          stringValue: JSON.stringify(JSON.stringify({ access_code_argon2: validAccessHash, pin_argon2: validPinHash })),
        },
      },
    });
    const rDouble = await loadCloudJsonWithMeta<any>('echox:central_security_config');
    assertEq(rDouble.docStatus, 'readable', 'Double-encoded payloadJson reports readable');
    assertEq(rDouble.data?.access_code_argon2, validAccessHash, 'Double-encoded hash preserved intact');

    // 10. Verified wrapper mapValue (`data.mapValue`) decodes cleanly
    fsDocs.set('echox_central_security_config', {
      fields: {
        data: {
          mapValue: {
            fields: {
              centralSecurityConfig: {
                mapValue: {
                  fields: {
                    accessCodeArgon2: { stringValue: validAccessHash },
                    pinArgon2: { stringValue: validPinHash },
                  },
                },
              },
            },
          },
        },
      },
    });
    const rWrapperMap = await loadCloudJsonWithMeta<any>('echox:central_security_config');
    assertEq(rWrapperMap.docStatus, 'readable', 'Verified data.mapValue wrapper reports readable');

    // 11. Express /api/health & fail-closed checks on live server instance
    fsDocs.clear();
    const { app, ensureServerInitialized } = await import('../server');
    await ensureServerInitialized();

    const appServer = http.createServer(app);
    await new Promise<void>((resolve) => appServer.listen(0, '127.0.0.1', resolve));
    const appBase = `http://127.0.0.1:${(appServer.address() as any).port}`;

    try {
      // (a) Missing doc -> confirmed_missing + Fail-Closed 503
      fsMode = 'healthy';
      const hMissingRes = await fetch(`${appBase}/api/health`);
      const hMissing = (await hMissingRes.json()) as any;
      assertEq(hMissing.securityReady, false, 'Missing security doc keeps securityReady=false');
      assertEq(hMissing.ownerConfigState, 'confirmed_missing', 'Public /api/health reports ownerConfigState=confirmed_missing');
      assertEq(hMissing.catalogState, 'confirmed_missing', 'Public /api/health reports catalogState=confirmed_missing');
      const rawHealthStr = JSON.stringify(hMissing);
      assertTrue(!rawHealthStr.includes('echox_system_state'), 'Public /api/health leaks zero Firestore collection paths');
      assertTrue(!rawHealthStr.includes('echox_central_security_config'), 'Public /api/health leaks zero security doc IDs');
      assertTrue(!rawHealthStr.includes(tmpDir), 'Public /api/health leaks zero filesystem paths');
      assertTrue(!rawHealthStr.includes('$argon2id$'), 'Public /api/health leaks zero hashes');

      const failClosedRes = await fetch(`${appBase}/api/security/verifyAccessCode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'ORIG_CODE_998877' }),
      });
      assertEq(failClosedRes.status, 503, 'verifyAccessCode fails closed with 503 when doc missing');

      // (b) Existing doc with non-$argon2id$ hashes -> rejected & ownerConfigState=exists_unreadable (never confirmed_missing)
      fsDocs.set('echox_central_security_config', {
        fields: {
          payloadJson: {
            stringValue: JSON.stringify({ access_code_argon2: '$2b$10$legacyinvalidhash', pin_argon2: '123456' }),
          },
        },
      });
      await new Promise((r) => setTimeout(r, 50));
      const hBadHash = (await (await fetch(`${appBase}/api/health`)).json()) as any;
      assertEq(hBadHash.securityReady, false, 'Non-Argon2id hashes keep securityReady=false');
      assertEq(hBadHash.ownerConfigState, 'exists_unreadable', 'Invalid security record reports exists_unreadable');

      // (c) Permission denied 403 -> ownerConfigState=uncheckable (never confirmed_missing)
      const { syncStoreStateIfStale } = await import('../server/storeEngine');
      fsMode = 'permission_denied_403';
      await syncStoreStateIfStale(true);
      const hPermDenied = (await (await fetch(`${appBase}/api/health`)).json()) as any;
      assertEq(hPermDenied.ownerConfigState, 'uncheckable', '403 reports ownerConfigState=uncheckable');
      assertEq(hPermDenied.catalogState, 'uncheckable', '403 reports catalogState=uncheckable');

      // (d) Valid Firestore doc with nested centralSecurityConfig + store catalog -> readable + securityReady=true + owner login succeeds
      fsMode = 'healthy';
      fsDocs.set('echox_central_security_config', {
        fields: {
          data: {
            mapValue: {
              fields: {
                centralSecurityConfig: {
                  mapValue: {
                    fields: {
                      accessCodeArgon2: { stringValue: validAccessHash },
                      pinArgon2: { stringValue: validPinHash },
                    },
                  },
                },
              },
            },
          },
        },
      });
      fsDocs.set('echox_storefront_state', {
        fields: {
          payloadJson: {
            stringValue: JSON.stringify({ products: [], categories: [], updatedAt: '2026-12-09T00:00:00.000Z' }),
          },
        },
      });
      await syncStoreStateIfStale(true);
      const hReadable = (await (await fetch(`${appBase}/api/health`)).json()) as any;
      assertEq(hReadable.securityReady, true, 'Valid security doc yields securityReady=true');
      assertEq(hReadable.ownerConfigState, 'readable', 'Valid security doc yields ownerConfigState=readable');
      assertEq(hReadable.catalogState, 'readable', 'Valid catalog doc yields catalogState=readable');

      const acOkRes = await fetch(`${appBase}/api/security/verifyAccessCode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'ORIG_CODE_998877' }),
      });
      assertEq(acOkRes.status, 200, 'Original owner access code unlocks stage 1 once valid Firestore record is readable');
      assertEq(
        securityOrStoreWriteAttempts,
        0,
        'Zero Firestore writes attempted on echox_central_security_config or echox_storefront_state'
      );
    } finally {
      await new Promise<void>((resolve) => appServer.close(() => resolve()));
    }

    console.log('✅ ALL FIRESTORE DIAGNOSTICS & DEFENSIVE DECODING TESTS PASSED!');
  } finally {
    await new Promise<void>((resolve) => fsServer.close(() => resolve()));
    await new Promise<void>((resolve) => oauthServer.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('❌ firestoreDiagnosticsAndDecoding test failed:', err);
  process.exit(1);
});
