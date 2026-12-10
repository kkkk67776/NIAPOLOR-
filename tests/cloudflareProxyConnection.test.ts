import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { onRequest as edgeApiOnRequest } from '../functions/api/[[path]]';
import { DEFAULT_BACKEND_ORIGIN, EdgeEnv } from '../functions/_lib/firestoreEdge';
import { buildApiUrl, PRODUCTION_API_ORIGIN, resolveApiBaseUrl } from '../src/lib/apiClient';

const TARGET_RAILWAY_ORIGIN = 'https://echoxstore-production.up.railway.app';
const INDEPENDENT_RENDER_ORIGIN = 'https://echox-store-final.onrender.com';

async function run(): Promise<void> {
  const repoRoot = process.cwd();

  // 1. Static configuration checks across Cloudflare, Frontend API client, CSP, and Render preservation
  const wranglerText = fs.readFileSync(path.join(repoRoot, 'wrangler.toml'), 'utf8');
  assert.match(
    wranglerText,
    /^BACKEND_ORIGIN\s*=\s*"https:\/\/echoxstore-production\.up\.railway\.app"/m,
    'wrangler.toml sets BACKEND_ORIGIN to https://echoxstore-production.up.railway.app'
  );
  assert.match(wranglerText, /^EDGE_MODE_DISABLED\s*=\s*"true"/m, 'wrangler.toml keeps EDGE_MODE_DISABLED = "true"');
  assert.ok(
    !wranglerText.includes('echox-store-final-production.up.railway.app'),
    'wrangler.toml no longer points to retired Railway domain'
  );
  assert.equal(
    DEFAULT_BACKEND_ORIGIN,
    TARGET_RAILWAY_ORIGIN,
    'DEFAULT_BACKEND_ORIGIN matches https://echoxstore-production.up.railway.app'
  );
  assert.equal(
    PRODUCTION_API_ORIGIN,
    TARGET_RAILWAY_ORIGIN,
    'PRODUCTION_API_ORIGIN matches https://echoxstore-production.up.railway.app'
  );

  for (const rel of ['functions/_middleware.ts', 'public/_headers', 'server.ts', '.env.example', 'render.yaml']) {
    const txt = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    assert.ok(txt.includes(INDEPENDENT_RENDER_ORIGIN), `${rel} preserves independent Render backend`);
    if (rel !== 'render.yaml') {
      assert.ok(txt.includes(TARGET_RAILWAY_ORIGIN), `${rel} includes new Railway origin`);
      assert.ok(
        !txt.includes('echox-store-final-production.up.railway.app'),
        `${rel} has no stale Railway origin`
      );
    }
  }

  // Verify frontend API client routing behavior for niapolor.pages.dev, Railway, Render, and external preview
  const origWindow = (globalThis as any).window;
  try {
    (globalThis as any).window = { location: { hostname: 'niapolor.pages.dev' } };
    assert.equal(resolveApiBaseUrl(), '', 'niapolor.pages.dev uses same-origin /api/* proxy');
    assert.equal(buildApiUrl('/api/health'), '/api/health');

    (globalThis as any).window = { location: { hostname: 'echoxstore-production.up.railway.app' } };
    assert.equal(resolveApiBaseUrl(), '', 'Railway host uses same-origin /api/*');

    (globalThis as any).window = { location: { hostname: 'echox-store-final.onrender.com' } };
    assert.equal(resolveApiBaseUrl(), '', 'Render host uses same-origin /api/*');

    (globalThis as any).window = { location: { hostname: 'external-preview.example' } };
    assert.equal(
      resolveApiBaseUrl(),
      TARGET_RAILWAY_ORIGIN,
      'External host falls back to PRODUCTION_API_ORIGIN'
    );
  } finally {
    (globalThis as any).window = origWindow;
  }

  // 2. Live local HTTP upstream proxy verification via functions/api/[[path]].ts
  interface CapturedRequest {
    method: string;
    url: string;
    headers: http.IncomingHttpHeaders;
    body: Buffer;
  }
  const captured: CapturedRequest[] = [];

  const upstream = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      captured.push({
        method: req.method || 'GET',
        url: req.url || '/',
        headers: req.headers,
        body,
      });

      if (req.url === '/api/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok', securityReady: true, provider: 'firestore' }));
        return;
      }

      if (req.url === '/api/store/state') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, products: [], source: 'upstream-railway' }));
        return;
      }

      if (req.url === '/api/security/verifyAccessCode' && req.method === 'POST') {
        res.setHeader('Set-Cookie', [
          '__session=mock_signed_session; Path=/; Max-Age=3600; SameSite=Lax; HttpOnly; Secure',
          '__csrf=mock_csrf_val; Path=/; Max-Age=3600; SameSite=Lax; Secure',
        ]);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            success: true,
            echoedBody: body.toString('utf8'),
            forwardedHost: req.headers['x-forwarded-host'] || '',
            forwardedProto: req.headers['x-forwarded-proto'] || '',
            upstreamHost: req.headers.host || '',
            receivedCookie: req.headers.cookie || '',
          })
        );
        return;
      }

      if (req.url === '/api/owner/me') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            authenticated: true,
            receivedCookie: req.headers.cookie || '',
          })
        );
        return;
      }

      if (req.url === '/api/redirect-check') {
        res.writeHead(302, { Location: 'https://niapolor.pages.dev/owner_dashboard' });
        res.end();
        return;
      }

      if (req.url === '/api/upload-binary' && req.method === 'POST') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            bytes: body.length,
            contentType: req.headers['content-type'] || '',
            hex: body.toString('hex'),
          })
        );
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
    });
  });

  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', () => resolve()));
  const addr = upstream.address() as { port: number };
  const upstreamOrigin = `http://127.0.0.1:${addr.port}`;

  const env: EdgeEnv = {
    ENVIRONMENT: 'production',
    VITE_SITE_URL: 'https://niapolor.pages.dev',
    BACKEND_ORIGIN: upstreamOrigin,
    EDGE_MODE_DISABLED: 'true',
  };

  try {
    // 2a. Preflight CORS OPTIONS
    const optRes = await edgeApiOnRequest({
      request: new Request('https://niapolor.pages.dev/api/security/verifyAccessCode', {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://niapolor.pages.dev',
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'Content-Type, X-CSRF-Token',
        },
      }),
      env,
    });
    assert.equal(optRes.status, 204, 'CORS preflight returns 204');
    assert.equal(optRes.headers.get('access-control-allow-origin'), 'https://niapolor.pages.dev');
    assert.equal(optRes.headers.get('access-control-allow-credentials'), 'true');

    // Disallowed CORS origin rejected on preflight & non-GET
    const badOpt = await edgeApiOnRequest({
      request: new Request('https://niapolor.pages.dev/api/security/verifyAccessCode', {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil-attacker.example' },
      }),
      env,
    });
    assert.equal(badOpt.status, 403, 'Disallowed CORS origin rejected on OPTIONS');

    // 2b. /api/health & /api/store/state proxied to upstream
    const healthRes = await edgeApiOnRequest({
      request: new Request('https://niapolor.pages.dev/api/health', {
        method: 'GET',
        headers: { Origin: 'https://niapolor.pages.dev' },
      }),
      env,
    });
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-backend-origin-host'), '127.0.0.1');
    const healthJson = (await healthRes.json()) as any;
    assert.equal(healthJson.securityReady, true);

    const storeRes = await edgeApiOnRequest({
      request: new Request('https://niapolor.pages.dev/api/store/state', {
        method: 'GET',
        headers: { Origin: 'https://niapolor.pages.dev' },
      }),
      env,
    });
    assert.equal(storeRes.status, 200);
    const storeJson = (await storeRes.json()) as any;
    assert.equal(storeJson.source, 'upstream-railway', 'EDGE_MODE_DISABLED proxies /api/store/state cleanly');

    // 2c. POST body + Host header + X-Forwarded-Host + Cookie + multi Set-Cookie forwarding
    const postPayload = JSON.stringify({ code: 'sample-check-123' });
    const acRes = await edgeApiOnRequest({
      request: new Request('https://niapolor.pages.dev/api/security/verifyAccessCode', {
        method: 'POST',
        headers: {
          Origin: 'https://niapolor.pages.dev',
          'Content-Type': 'application/json',
          Cookie: 'pref=ar',
        },
        body: postPayload,
      }),
      env,
    });
    assert.equal(acRes.status, 200);
    assert.equal(acRes.headers.get('access-control-allow-origin'), 'https://niapolor.pages.dev');
    assert.equal(acRes.headers.get('access-control-allow-credentials'), 'true');
    const setCookies =
      typeof (acRes.headers as any).getSetCookie === 'function'
        ? ((acRes.headers as any).getSetCookie() as string[])
        : [acRes.headers.get('set-cookie') || ''];
    const joinedSetCookies = setCookies.join(' | ');
    assert.ok(joinedSetCookies.includes('__session=mock_signed_session'), 'Preserves __session Set-Cookie');
    assert.ok(joinedSetCookies.includes('__csrf=mock_csrf_val'), 'Preserves __csrf Set-Cookie');

    const acJson = (await acRes.json()) as any;
    assert.equal(acJson.echoedBody, postPayload, 'POST JSON body forwarded verbatim');
    assert.equal(acJson.forwardedHost, 'niapolor.pages.dev', 'x-forwarded-host set to Cloudflare Pages host');
    assert.equal(acJson.forwardedProto, 'https', 'x-forwarded-proto set to https');
    assert.equal(acJson.upstreamHost, `127.0.0.1:${addr.port}`, 'Upstream Host header matches backend target');
    assert.equal(acJson.receivedCookie, 'pref=ar', 'Request Cookie header forwarded upstream');

    // 2d. Subsequent authenticated GET /api/owner/me carries Cookie upstream
    const ownerRes = await edgeApiOnRequest({
      request: new Request('https://niapolor.pages.dev/api/owner/me', {
        method: 'GET',
        headers: {
          Origin: 'https://niapolor.pages.dev',
          Cookie: '__session=mock_signed_session',
        },
      }),
      env,
    });
    assert.equal(ownerRes.status, 200);
    const ownerJson = (await ownerRes.json()) as any;
    assert.equal(ownerJson.authenticated, true);
    assert.equal(ownerJson.receivedCookie, '__session=mock_signed_session');

    // 2e. 302 redirect preserved via redirect: 'manual'
    const redirRes = await edgeApiOnRequest({
      request: new Request('https://niapolor.pages.dev/api/redirect-check', {
        method: 'GET',
      }),
      env,
    });
    assert.equal(redirRes.status, 302, '302 redirect status preserved without auto-following');
    assert.equal(redirRes.headers.get('location'), 'https://niapolor.pages.dev/owner_dashboard');

    // 2f. Binary / multipart body forwarding
    const binBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff]);
    const binRes = await edgeApiOnRequest({
      request: new Request('https://niapolor.pages.dev/api/upload-binary', {
        method: 'POST',
        headers: {
          Origin: 'https://niapolor.pages.dev',
          'Content-Type': 'application/octet-stream',
          'Content-Length': '999', // deliberate mismatch to ensure proxy strips stale content-length
        },
        body: binBytes,
      }),
      env,
    });
    assert.equal(binRes.status, 200);
    const binJson = (await binRes.json()) as any;
    assert.equal(binJson.bytes, binBytes.length);
    assert.equal(binJson.hex, binBytes.toString('hex'), 'Binary request body forwarded intact');

    console.log('✅ ALL CLOUDFLARE PAGES -> RAILWAY PROXY CONNECTION TESTS PASSED!');
  } finally {
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  }
}

run().catch((err) => {
  console.error('❌ CLOUDFLARE PROXY CONNECTION TEST FAILED:', err);
  process.exit(1);
});
