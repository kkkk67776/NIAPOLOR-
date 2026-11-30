/**
 * NIAPOLOR — ISOLATED IN-MEMORY FIRESTORE REST v1 + OAUTH2 EMULATOR (TEST ONLY)
 *
 * Runs strictly on 127.0.0.1:0 in memory.
 * Uses the exact production Firestore collection path (`echox_system_state`)
 * against synthetic project/database IDs only.
 *
 * Verifies RS256 OAuth2 JWT assertions (iss, aud, scope, iat, exp, signature)
 * and supports controllable fault injection modes + deterministic network delay:
 *   - healthy
 *   - database_missing (404 "database ... does not exist")
 *   - permission_denied (403 PERMISSION_DENIED)
 *   - unauthenticated (401 UNAUTHENTICATED)
 *   - oauth_failure (401 invalid_grant)
 *   - server_error (503 UNAVAILABLE)
 *   - malformed_json (200 invalid JSON body)
 *   - patch_conflict_400 (400 FAILED_PRECONDITION)
 *   - patch_conflict_409 (409 ABORTED)
 */

import crypto from 'crypto';
import http from 'http';

export type MockFirestoreFaultMode =
  | 'healthy'
  | 'database_missing'
  | 'permission_denied'
  | 'unauthenticated'
  | 'oauth_failure'
  | 'server_error'
  | 'malformed_json'
  | 'patch_conflict_400'
  | 'patch_conflict_409';

export interface StoredFirestoreDoc {
  fields: {
    key: { stringValue: string };
    payloadJson: { stringValue: string };
    updatedAt: { stringValue: string };
  };
  updateTime: string;
}

export interface MockFirestoreStats {
  oauthRequests: number;
  firestoreReads: number;
  firestoreWrites: number;
}

export interface MockFirestoreServerHandle {
  origin: string;
  oauthTokenUrl: string;
  close: () => Promise<void>;
  setFaultMode: (mode: MockFirestoreFaultMode) => void;
  setDelayMs: (ms: number) => void;
  setValidPublicKey: (publicKeyPem: string) => void;
  seedDocument: (docId: string, key: string, data: unknown) => string;
  getDocument: (docId: string) => StoredFirestoreDoc | undefined;
  clearDocuments: () => void;
  getStats: () => MockFirestoreStats;
  resetStats: () => void;
}

function base64UrlToBuffer(b64u: string): Buffer {
  const std = b64u.replace(/-/g, '+').replace(/_/g, '/');
  const pad = std.length % 4 === 0 ? '' : '='.repeat(4 - (std.length % 4));
  return Buffer.from(std + pad, 'base64');
}

export async function startMockFirestoreServer(params: {
  projectId: string;
  databaseId: string;
  serviceAccountPublicKeyPem: string;
  serviceAccountEmail: string;
}): Promise<MockFirestoreServerHandle> {
  let faultMode: MockFirestoreFaultMode = 'healthy';
  let delayMs = 0;
  let publicKeyPem = params.serviceAccountPublicKeyPem;
  const docs = new Map<string, StoredFirestoreDoc>();
  const issuedTokens = new Set<string>();
  let clockCounter = 1;
  const stats: MockFirestoreStats = {
    oauthRequests: 0,
    firestoreReads: 0,
    firestoreWrites: 0,
  };

  const nextUpdateTime = (): string => {
    clockCounter += 1;
    const sec = String(clockCounter % 60).padStart(2, '0');
    const micro = String(clockCounter).padStart(6, '0');
    return `2026-11-30T05:00:${sec}.${micro}Z`;
  };

  let origin = '';

  const server = http.createServer(async (req, res) => {
    if (delayMs > 0) {
      await new Promise((r) => setTimeout(r, delayMs));
      if (res.destroyed || req.destroyed) return;
    }

    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const bodyText = Buffer.concat(chunks).toString('utf8');

    // 1. OAuth2 JWT Bearer Token Endpoint
    if (req.method === 'POST' && reqUrl.pathname === '/oauth2/token') {
      stats.oauthRequests += 1;
      if (faultMode === 'oauth_failure') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'invalid_grant', error_description: 'Mock OAuth2 failure' }));
        return;
      }

      const form = new URLSearchParams(bodyText);
      const assertion = form.get('assertion') || '';
      const parts = assertion.split('.');
      if (parts.length !== 3) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'invalid_request', error_description: 'Invalid JWT structure' }));
        return;
      }

      try {
        const claims = JSON.parse(base64UrlToBuffer(parts[1]).toString('utf8')) as {
          iss?: string;
          scope?: string;
          aud?: string;
          iat?: number;
          exp?: number;
        };
        const nowSec = Math.floor(Date.now() / 1000);
        if (claims.iss !== params.serviceAccountEmail) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'invalid_client', error_description: 'Unknown service account' }));
          return;
        }
        if (!claims.scope || !claims.scope.includes('https://www.googleapis.com/auth/datastore')) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'invalid_scope', error_description: 'Missing datastore scope' }));
          return;
        }
        if (!claims.aud || (!claims.aud.endsWith('/oauth2/token') && claims.aud !== `${origin}/oauth2/token`)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid JWT audience' }));
          return;
        }
        if (typeof claims.exp !== 'number' || typeof claims.iat !== 'number' || claims.exp <= nowSec || claims.iat > nowSec + 60) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'invalid_grant', error_description: 'JWT expired or invalid iat/exp' }));
          return;
        }

        const verifier = crypto.createVerify('RSA-SHA256');
        verifier.update(`${parts[0]}.${parts[1]}`);
        verifier.end();
        const sigValid = verifier.verify(publicKeyPem, base64UrlToBuffer(parts[2]));
        if (!sigValid) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'invalid_grant', error_description: 'Invalid RS256 signature' }));
          return;
        }
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'invalid_grant' }));
        return;
      }

      const accessToken = `ya29.mock_sandbox_${crypto.randomBytes(12).toString('hex')}`;
      issuedTokens.add(accessToken);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ access_token: accessToken, expires_in: 3600, token_type: 'Bearer' }));
      return;
    }

    // 2. Firestore REST v1 Document Routes (Production Collection: echox_system_state)
    const docPrefix = `/v1/projects/${encodeURIComponent(params.projectId)}/databases/${encodeURIComponent(params.databaseId)}/documents/echox_system_state/`;
    if (reqUrl.pathname.startsWith('/v1/projects/')) {
      if (req.method === 'GET') stats.firestoreReads += 1;
      if (req.method === 'PATCH') stats.firestoreWrites += 1;

      const authHeader = req.headers.authorization || '';
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!bearer || !issuedTokens.has(bearer)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 401, message: 'UNAUTHENTICATED' } }));
        return;
      }

      if (faultMode === 'database_missing') {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            error: {
              code: 404,
              message: `The database ${params.databaseId} does not exist.`,
              status: 'NOT_FOUND',
            },
          })
        );
        return;
      }

      if (!reqUrl.pathname.startsWith(docPrefix)) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            error: {
              code: 404,
              message: `The database or project in path does not exist.`,
              status: 'NOT_FOUND',
            },
          })
        );
        return;
      }

      if (faultMode === 'permission_denied') {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            error: { code: 403, message: 'Missing or insufficient permissions.', status: 'PERMISSION_DENIED' },
          })
        );
        return;
      }
      if (faultMode === 'unauthenticated') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            error: {
              code: 401,
              message: 'Request had invalid authentication credentials.',
              status: 'UNAUTHENTICATED',
            },
          })
        );
        return;
      }
      if (faultMode === 'server_error') {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            error: { code: 503, message: 'Firestore backend temporarily unavailable.', status: 'UNAVAILABLE' },
          })
        );
        return;
      }
      if (faultMode === 'malformed_json') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{corrupted-not-json');
        return;
      }

      const docId = decodeURIComponent(reqUrl.pathname.slice(docPrefix.length));

      if (req.method === 'GET') {
        const existing = docs.get(docId);
        if (!existing) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              error: { code: 404, message: `Document "${docId}" not found.`, status: 'NOT_FOUND' },
            })
          );
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(existing));
        return;
      }

      if (req.method === 'PATCH') {
        if (faultMode === 'patch_conflict_400') {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              error: {
                code: 400,
                message: 'FAILED_PRECONDITION: stored version does not match required updateTime.',
                status: 'FAILED_PRECONDITION',
              },
            })
          );
          return;
        }
        if (faultMode === 'patch_conflict_409') {
          res.writeHead(409, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              error: {
                code: 409,
                message: 'ABORTED: stored version does not match required updateTime.',
                status: 'ABORTED',
              },
            })
          );
          return;
        }

        const expectedExists = reqUrl.searchParams.get('currentDocument.exists');
        const expectedUpdateTime = reqUrl.searchParams.get('currentDocument.updateTime');
        const existing = docs.get(docId);

        if (expectedExists === 'false' && existing) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              error: {
                code: 400,
                message: 'FAILED_PRECONDITION: Document already exists (currentDocument.exists=false).',
                status: 'FAILED_PRECONDITION',
              },
            })
          );
          return;
        }

        if (expectedUpdateTime && (!existing || existing.updateTime !== expectedUpdateTime)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              error: {
                code: 400,
                message: 'FAILED_PRECONDITION: stored updateTime does not match expected updateTime.',
                status: 'FAILED_PRECONDITION',
              },
            })
          );
          return;
        }

        let incoming: { fields?: StoredFirestoreDoc['fields'] };
        try {
          incoming = JSON.parse(bodyText) as { fields?: StoredFirestoreDoc['fields'] };
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              error: { code: 400, message: 'Invalid JSON request payload.', status: 'INVALID_ARGUMENT' },
            })
          );
          return;
        }

        if (!incoming?.fields?.key || !incoming?.fields?.payloadJson) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              error: { code: 400, message: 'Missing required fields.', status: 'INVALID_ARGUMENT' },
            })
          );
          return;
        }

        const ut = nextUpdateTime();
        const nextDoc: StoredFirestoreDoc = {
          fields: incoming.fields,
          updateTime: ut,
        };
        docs.set(docId, nextDoc);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(nextDoc));
        return;
      }
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    throw new Error('Failed to start mock Firestore server');
  }
  origin = `http://127.0.0.1:${addr.port}`;

  return {
    origin,
    oauthTokenUrl: `${origin}/oauth2/token`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
    setFaultMode: (mode) => {
      faultMode = mode;
    },
    setDelayMs: (ms) => {
      delayMs = Math.max(0, ms);
    },
    setValidPublicKey: (pem) => {
      publicKeyPem = pem;
    },
    seedDocument: (docId, key, data) => {
      const ut = nextUpdateTime();
      docs.set(docId, {
        fields: {
          key: { stringValue: key },
          payloadJson: { stringValue: JSON.stringify(data) },
          updatedAt: { stringValue: new Date().toISOString() },
        },
        updateTime: ut,
      });
      return ut;
    },
    getDocument: (docId) => docs.get(docId),
    clearDocuments: () => {
      docs.clear();
    },
    getStats: () => ({ ...stats }),
    resetStats: () => {
      stats.oauthRequests = 0;
      stats.firestoreReads = 0;
      stats.firestoreWrites = 0;
    },
  };
}
