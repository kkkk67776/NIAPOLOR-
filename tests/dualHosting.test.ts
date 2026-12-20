import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
  buildApiUrl,
  clearBackendHealthCache,
  fetchWithVerifiedBackend,
  probeBackendHealth,
  PRODUCTION_API_ORIGIN,
  resolveApiBaseUrl,
  SECONDARY_RAILWAY_API_ORIGIN,
  selectHealthyApiBaseUrl,
} from '../src/lib/apiClient';
import {
  getHostingRuntimeInfo,
  loadCloudJsonWithMeta,
  saveCloudJson,
} from '../server/cloudPersistence';

async function run(): Promise<void> {
  const repoRoot = process.cwd();

  // 1. Railway config preservation check
  const railway = JSON.parse(fs.readFileSync(path.join(repoRoot, 'railway.json'), 'utf8'));
  assert.equal(railway.build.builder, 'RAILPACK');
  assert.equal(railway.build.buildCommand, 'npm run build');
  assert.equal(railway.deploy.startCommand, 'NODE_ENV=production npx tsx server.ts');
  assert.equal(railway.deploy.healthcheckPath, '/api/health');
  assert.equal(railway.deploy.numReplicas, 1);

  // 2. Vercel config verification
  const vercel = JSON.parse(fs.readFileSync(path.join(repoRoot, 'vercel.json'), 'utf8'));
  assert.equal(vercel.buildCommand, 'npm run build && npm run build:vercel-api');
  assert.equal(vercel.rewrites[0].source, '/api/(.*)');
  assert.equal(vercel.rewrites[0].destination, '/api/index.ts');
  assert.ok(
    vercel.rewrites.some((r: { destination: string }) => r.destination === '/index.html'),
    'vercel.json includes SPA fallback rewrite'
  );
  assert.equal(vercel.functions['api/index.ts'].maxDuration, 30);
  assert.ok(vercel.functions['api/index.ts'].includeFiles.includes('api/_server.mjs'));
  assert.ok(vercel.functions['api/index.ts'].includeFiles.includes('firebase-applet-config.json'));

  // 3. Same-origin API resolution across Vercel, Railway, Cloudflare Pages, Render, and external preview
  assert.equal(SECONDARY_RAILWAY_API_ORIGIN, PRODUCTION_API_ORIGIN);
  const origWindow = (globalThis as any).window;
  try {
    for (const host of [
      'niapolor.vercel.app',
      'niapolor-ghzj.vercel.app',
      'echoxstore-production.up.railway.app',
      'niapolor.pages.dev',
      'echox-store-final.onrender.com',
      'localhost',
    ]) {
      (globalThis as any).window = { location: { hostname: host, origin: `https://${host}` } };
      assert.equal(resolveApiBaseUrl(), '', `${host} resolves to same-origin /api/*`);
      assert.equal(buildApiUrl('/api/health'), '/api/health');
    }

    (globalThis as any).window = { location: { hostname: 'preview.example.com', origin: 'https://preview.example.com' } };
    assert.equal(resolveApiBaseUrl(), PRODUCTION_API_ORIGIN);
  } finally {
    (globalThis as any).window = origWindow;
  }

  // 4. Runtime identity detection (Vercel primary vs Railway secondary vs local standalone)
  const savedEnv = {
    VERCEL: process.env.VERCEL,
    VERCEL_ENV: process.env.VERCEL_ENV,
    VERCEL_URL: process.env.VERCEL_URL,
    RAILWAY_ENVIRONMENT: process.env.RAILWAY_ENVIRONMENT,
  };
  try {
    delete process.env.RAILWAY_ENVIRONMENT;
    process.env.VERCEL = '1';
    const vercelInfo = getHostingRuntimeInfo();
    assert.equal(vercelInfo.platform, 'vercel');
    assert.equal(vercelInfo.role, 'primary');

    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
    delete process.env.VERCEL_URL;
    process.env.RAILWAY_ENVIRONMENT = 'production';
    const railwayInfo = getHostingRuntimeInfo();
    assert.equal(railwayInfo.platform, 'railway');
    assert.equal(railwayInfo.role, 'secondary');
  } finally {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }

  // 5. Health probe & safe failover tests (never route to unhealthy backend, never replay mutations)
  let primaryMode: 'healthy' | 'html_500' | 'down' = 'healthy';
  let secondaryMode: 'healthy' | 'down' = 'healthy';
  let postHitsPrimary = 0;
  let postHitsSecondary = 0;
  let getHitsSecondary = 0;

  const primaryServer = http.createServer((req, res) => {
    if (req.url === '/api/health') {
      if (primaryMode === 'html_500') {
        res.writeHead(500, { 'Content-Type': 'text/html' });
        res.end('<html>FUNCTION_INVOCATION_FAILED</html>');
        return;
      }
      if (primaryMode === 'down') {
        req.socket.destroy();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ok',
          service: 'echox-store-api',
          securityReady: true,
          durablePersistence: true,
          hostingPlatform: 'vercel',
          hostingRole: 'primary',
        })
      );
      return;
    }
    if (req.method === 'POST') {
      postHitsPrimary += 1;
      req.socket.destroy();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, from: 'primary' }));
  });

  const secondaryServer = http.createServer((req, res) => {
    if (req.url === '/api/health') {
      if (secondaryMode === 'down') {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'down' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ok',
          service: 'echox-store-api',
          securityReady: true,
          durablePersistence: true,
          hostingPlatform: 'railway',
          hostingRole: 'secondary',
        })
      );
      return;
    }
    if (req.method === 'POST') {
      postHitsSecondary += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, from: 'secondary' }));
      return;
    }
    getHitsSecondary += 1;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, from: 'secondary' }));
  });

  await new Promise<void>((resolve) => primaryServer.listen(0, '127.0.0.1', resolve));
  await new Promise<void>((resolve) => secondaryServer.listen(0, '127.0.0.1', resolve));
  const primaryPort = (primaryServer.address() as { port: number }).port;
  const secondaryPort = (secondaryServer.address() as { port: number }).port;
  const primaryUrl = `http://127.0.0.1:${primaryPort}`;
  const secondaryUrl = `http://127.0.0.1:${secondaryPort}`;

  const origFetch = globalThis.fetch;
  try {
    (globalThis as any).window = { location: { hostname: 'external.test', origin: 'https://external.test' } };

    clearBackendHealthCache();
    const okPrimary = await selectHealthyApiBaseUrl({
      force: true,
      requireDurable: true,
      primaryOrigin: primaryUrl,
      secondaryOrigin: secondaryUrl,
    });
    assert.equal(okPrimary.ok, true);
    assert.equal(okPrimary.role, 'primary');
    assert.equal(okPrimary.baseUrl, primaryUrl);

    // Primary returns Vercel HTML 500 -> rejected as unhealthy, safely fails over to verified Railway secondary
    primaryMode = 'html_500';
    clearBackendHealthCache();
    const htmlProbe = await probeBackendHealth(primaryUrl, { force: true });
    assert.equal(htmlProbe.healthy, false, 'HTML 500 is never treated as healthy');

    const failover = await selectHealthyApiBaseUrl({
      force: true,
      requireDurable: true,
      primaryOrigin: primaryUrl,
      secondaryOrigin: secondaryUrl,
    });
    assert.equal(failover.ok, true);
    assert.equal(failover.role, 'secondary');
    assert.equal(failover.baseUrl, secondaryUrl);

    const readRes = await fetchWithVerifiedBackend(
      '/api/store/state',
      { method: 'GET' },
      { forceHealth: true, primaryOrigin: primaryUrl, secondaryOrigin: secondaryUrl }
    );
    assert.equal(readRes.status, 200);
    assert.equal(getHitsSecondary, 1);

    // Both unhealthy -> fails closed without sending blind requests
    secondaryMode = 'down';
    clearBackendHealthCache();
    const noneHealthy = await selectHealthyApiBaseUrl({
      force: true,
      requireDurable: true,
      primaryOrigin: primaryUrl,
      secondaryOrigin: secondaryUrl,
    });
    assert.equal(noneHealthy.ok, false);
    assert.equal(noneHealthy.baseUrl, null);
    assert.equal(noneHealthy.reason, 'NO_HEALTHY_BACKEND');
    await assert.rejects(() =>
      fetchWithVerifiedBackend(
        '/api/store/state',
        { method: 'GET' },
        { forceHealth: true, primaryOrigin: primaryUrl, secondaryOrigin: secondaryUrl }
      )
    );

    // Mutating POST must NOT replay onto secondary after primary drops mid-flight
    primaryMode = 'healthy';
    secondaryMode = 'healthy';
    clearBackendHealthCache();
    await assert.rejects(() =>
      fetchWithVerifiedBackend(
        '/api/payments/checkout',
        { method: 'POST' },
        { forceHealth: true, primaryOrigin: primaryUrl, secondaryOrigin: secondaryUrl }
      )
    );
    assert.equal(postHitsPrimary, 1);
    assert.equal(postHitsSecondary, 0, 'POST mutation never replays onto secondary');
  } finally {
    globalThis.fetch = origFetch;
    (globalThis as any).window = origWindow;
    await new Promise<void>((resolve) => primaryServer.close(() => resolve()));
    await new Promise<void>((resolve) => secondaryServer.close(() => resolve()));
  }

  // 6. Optimistic concurrency test against simulated Firestore REST API (prevents Vercel + Railway overwrites)
  let currentUpdateTime = '2026-12-19T21:00:00.000000Z';
  let currentPayload = JSON.stringify({ version: 1 });
  const mockFirestore = http.createServer((req, res) => {
    if (req.url === '/token') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ access_token: 'mock-token', expires_in: 3600 }));
      return;
    }
    const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          updateTime: currentUpdateTime,
          fields: {
            key: { stringValue: 'echox:store_state' },
            payloadJson: { stringValue: currentPayload },
            updatedAt: { stringValue: currentUpdateTime },
          },
        })
      );
      return;
    }
    if (req.method === 'PATCH') {
      const expected = urlObj.searchParams.get('currentDocument.updateTime');
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        if (expected && expected !== currentUpdateTime) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { status: 'FAILED_PRECONDITION', message: 'updateTime mismatch' } }));
          return;
        }
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        currentPayload = parsed.fields.payloadJson.stringValue;
        currentUpdateTime = '2026-12-19T21:00:05.000000Z';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ updateTime: currentUpdateTime }));
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) => mockFirestore.listen(0, '127.0.0.1', resolve));
  const fsPort = (mockFirestore.address() as { port: number }).port;
  const crypto = await import('node:crypto');
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString('utf8');

  const prevFsEnv = {
    FIREBASE_SERVICE_ACCOUNT_JSON: process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
    GOOGLE_OAUTH_TOKEN_URL: process.env.GOOGLE_OAUTH_TOKEN_URL,
    FIRESTORE_REST_ORIGIN: process.env.FIRESTORE_REST_ORIGIN,
  };
  try {
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
      type: 'service_account',
      project_id: 'gen-lang-client-0499444627',
      client_email: 'test@gen-lang-client-0499444627.iam.gserviceaccount.com',
      private_key: pem,
      token_uri: `http://127.0.0.1:${fsPort}/token`,
    });
    process.env.GOOGLE_OAUTH_TOKEN_URL = `http://127.0.0.1:${fsPort}/token`;
    process.env.FIRESTORE_REST_ORIGIN = `http://127.0.0.1:${fsPort}`;

    // Both Vercel & Railway read updateTime v1
    const snapA = await loadCloudJsonWithMeta<{ version: number }>('echox:store_state');
    const snapB = await loadCloudJsonWithMeta<{ version: number }>('echox:store_state');
    assert.equal(snapA.updateTime, snapB.updateTime);

    // Vercel writes first -> succeeds and advances updateTime
    const writeA = await saveCloudJson('echox:store_state', { version: 2, writer: 'vercel' }, {
      expectedUpdateTime: snapA.updateTime,
    });
    assert.equal(writeA.ok, true);
    assert.equal(writeA.updateTime, '2026-12-19T21:00:05.000000Z');

    // Railway writes with stale updateTime -> rejected with conflict: true!
    const writeB = await saveCloudJson('echox:store_state', { version: 2, writer: 'railway' }, {
      expectedUpdateTime: snapB.updateTime,
    });
    assert.equal(writeB.ok, false);
    assert.equal(writeB.conflict, true, 'Stale concurrent write from secondary instance is rejected');

    // State in Firestore still belongs to Vercel winner
    const finalSnap = await loadCloudJsonWithMeta<{ version: number; writer?: string }>('echox:store_state');
    assert.equal(finalSnap.data?.writer, 'vercel');
  } finally {
    for (const [k, v] of Object.entries(prevFsEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await new Promise<void>((resolve) => mockFirestore.close(() => resolve()));
  }

  console.log('ALL DUAL-HOSTING TESTS PASSED');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
