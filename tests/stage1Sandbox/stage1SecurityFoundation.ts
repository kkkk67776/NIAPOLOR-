/**
 * NIAPOLOR — STAGE 1 ISOLATED SECURITY STORAGE FOUNDATION (REMEDIATED SANDBOX)
 *
 * Completely isolated from production Firestore, Render/Cloudflare settings,
 * and storefront/order/payment data, while directly reusing production
 * `server/cloudPersistence.ts` & `server/hmacKey.ts` helpers (read-only imports).
 *
 * Remediations applied per independent security review:
 *  1. Cold-start lockout prevention without unauthorized bootstrap or default hashes
 *     (requires explicit ECHOX_BOOTSTRAP_ACCESS_HASH + ECHOX_BOOTSTRAP_PIN_HASH + exists=false).
 *  2. Reuses `server/cloudPersistence.ts` (`getPersistenceStatus`, `isRenderRuntime`,
 *     `atomicWriteJsonSync`, `isCloudPersistenceEnabled`, etc.) ensuring full Render
 *     Service Account compatibility (`parseServiceAccountFromEnv`).
 *  3. Targets production collection `echox_system_state` & doc `echox:central_security_config`
 *     (pointed strictly at loopback mock origin during sandbox verification).
 *  4. Single-flight coalescing, TTL caching, negative backoff, and pre-Firestore
 *     rate limiting to prevent Firestore read quota exhaustion (DoS).
 *  5. Durable Firestore + atomic local (`0o600`) persistence for `usedGateNonces`
 *     matching `echox:security_used_gate_nonces` with restart hydration.
 *  6. Express adapter propagating exact 503/409/403/401/429 codes (fixing HTTP 500
 *     error-swallowing) with sanitized non-leaking error payloads.
 *  7. Preserves Master Key enforcement, `niapolor_refresh`, `echox_csrf`, `reauthToken`,
 *     `activeSessions`, and `min_session_valid_after`.
 *  8. Fixes OCC to catch HTTP 400 `FAILED_PRECONDITION`, 409 `ABORTED`, 412, and
 *     initial creation guard `?currentDocument.exists=false`.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import argon2 from 'argon2';
import express, { Request, Response, NextFunction } from 'express';
import {
  atomicWriteJsonSync,
  getPersistenceStatus,
  isCloudPersistenceEnabled,
  isRenderRuntime,
  PersistenceStatus,
} from '../../server/cloudPersistence';
import {
  getServerHmacStatus,
  getValidatedHmacSecret,
  HmacSecretNotConfiguredError,
  requireServerHmacSecret,
  ServerHmacStatus,
} from '../../server/hmacKey';

export interface Stage1EnvConfig {
  firebaseServiceAccountJson?: string;
  firebaseClientEmail?: string;
  firebasePrivateKey?: string;
  googleApplicationCredentials?: string;
  firebaseProjectId: string;
  firebaseDatabaseId: string;
  firestoreRestOrigin: string;
  googleOauthTokenUrl: string;
  hmacSecret?: string;
  bootstrapAccessHash?: string;
  bootstrapPinHash?: string;
  forbiddenDefaultHashes?: string[];
  isEphemeralRuntime?: boolean;
  upstashRedisRestUrl?: string;
  upstashRedisRestToken?: string;
  dataDir?: string;
  localMirrorDir?: string;
  requestTimeoutMs?: number;
  statusCacheTtlMs?: number;
  configCacheTtlMs?: number;
  multiDeviceProtectionEnforced?: boolean;
  ownerEmail?: string;
}

export interface Stage1ServiceAccountCreds {
  clientEmail: string;
  privateKey: string;
  projectId: string;
  tokenUri: string;
}

export type FirestoreReadStatusKind =
  | 'found'
  | 'not_found'
  | 'database_missing'
  | 'permission_or_auth_error'
  | 'server_error'
  | 'network_error'
  | 'unconfigured';

export interface Stage1FirestoreReadResult<T> {
  ok: boolean;
  kind: FirestoreReadStatusKind;
  httpStatus?: number;
  data: T | null;
  updateTime?: string;
  error?: string;
}

export interface Stage1FirestoreWriteResult {
  ok: boolean;
  kind:
    | 'committed'
    | 'conflict'
    | 'permission_or_auth_error'
    | 'server_error'
    | 'network_error'
    | 'rejected_ephemeral';
  httpStatus?: number;
  updateTime?: string;
  error?: string;
}

export interface Stage1CentralSecurityConfig {
  access_code_argon2: string;
  pin_argon2: string;
  updated_at: string;
  min_session_valid_after?: number;
  history: Array<{ type: string; timestamp: string }>;
}

export class Stage1SecurityError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly publicMessage: string;

  constructor(statusCode: number, code: string, message: string, publicMessage?: string) {
    super(message);
    this.name = 'Stage1SecurityError';
    this.statusCode = statusCode;
    this.code = code;
    this.publicMessage = publicMessage || message;
  }
}

export function sanitizeStage1Error(err: unknown, prefix: string): string {
  const raw = (err as Error)?.message || String(err || '');
  const cleaned = raw
    .replace(/-----BEGIN[\s\S]*?-----END[^-\n]*-----/g, '[REDACTED_PEM]')
    .replace(/ya29\.[A-Za-z0-9\-_]+/g, '[REDACTED_TOKEN]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]')
    .replace(/[A-Za-z0-9+/]{40,}={0,2}/g, '[REDACTED_B64]')
    .slice(0, 180);
  return `${prefix}: ${cleaned}`;
}

export function isValidArgon2idHash(hash: unknown, forbiddenDefaults: string[] = []): hash is string {
  if (typeof hash !== 'string') return false;
  const trimmed = hash.trim();
  if (!trimmed.startsWith('$argon2id$')) return false;
  // Standard PHC string format check: $argon2id$v=19$m=...,t=...,p=...$<salt>$<hash>
  if (!/^\$argon2id\$v=\d+\$m=\d+,t=\d+,p=\d+\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return false;
  }
  if (forbiddenDefaults.includes(trimmed)) {
    return false;
  }
  return true;
}

const SCOPED_ENV_KEYS = [
  'FIREBASE_SERVICE_ACCOUNT_JSON',
  'FIREBASE_CLIENT_EMAIL',
  'FIREBASE_PRIVATE_KEY',
  'GOOGLE_APPLICATION_CREDENTIALS',
  'FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_PROJECT_ID',
  'FIREBASE_FIRESTORE_DATABASE_ID',
  'VITE_FIREBASE_FIRESTORE_DATABASE_ID',
  'FIRESTORE_REST_ORIGIN',
  'GOOGLE_OAUTH_TOKEN_URL',
  'ECHOX_SECURITY_HMAC_SECRET',
  'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN',
  'DATA_DIR',
  'RENDER',
  'RENDER_SERVICE_ID',
  'RENDER_INSTANCE_ID',
  'VERCEL',
  'AWS_LAMBDA_FUNCTION_NAME',
] as const;

let envLockChain: Promise<void> = Promise.resolve();

async function withScopedEnv<T>(env: Stage1EnvConfig, fn: () => Promise<T>): Promise<T> {
  let releaseLock!: () => void;
  const prevLock = envLockChain;
  envLockChain = new Promise<void>((resolve) => {
    releaseLock = resolve;
  });
  await prevLock;

  const backup: Record<string, string | undefined> = {};
  for (const key of SCOPED_ENV_KEYS) {
    backup[key] = process.env[key];
    delete process.env[key];
  }

  try {
    if (env.firebaseServiceAccountJson !== undefined) {
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = env.firebaseServiceAccountJson;
    }
    if (env.firebaseClientEmail !== undefined) {
      process.env.FIREBASE_CLIENT_EMAIL = env.firebaseClientEmail;
    }
    if (env.firebasePrivateKey !== undefined) {
      process.env.FIREBASE_PRIVATE_KEY = env.firebasePrivateKey;
    }
    if (env.googleApplicationCredentials !== undefined) {
      process.env.GOOGLE_APPLICATION_CREDENTIALS = env.googleApplicationCredentials;
    }
    process.env.FIREBASE_PROJECT_ID = env.firebaseProjectId;
    process.env.FIREBASE_FIRESTORE_DATABASE_ID = env.firebaseDatabaseId;
    process.env.FIRESTORE_REST_ORIGIN = env.firestoreRestOrigin;
    process.env.GOOGLE_OAUTH_TOKEN_URL = env.googleOauthTokenUrl;
    if (env.hmacSecret !== undefined) {
      process.env.ECHOX_SECURITY_HMAC_SECRET = env.hmacSecret;
    }
    if (env.upstashRedisRestUrl !== undefined) {
      process.env.UPSTASH_REDIS_REST_URL = env.upstashRedisRestUrl;
    }
    if (env.upstashRedisRestToken !== undefined) {
      process.env.UPSTASH_REDIS_REST_TOKEN = env.upstashRedisRestToken;
    }
    if (env.dataDir !== undefined) {
      process.env.DATA_DIR = env.dataDir;
    }
    if (env.isEphemeralRuntime) {
      process.env.RENDER = 'true';
    }
    return await fn();
  } finally {
    for (const key of SCOPED_ENV_KEYS) {
      if (backup[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = backup[key];
      }
    }
    releaseLock();
  }
}

function stripBomAndZeroWidth(input: string): string {
  return input
    .replace(/^\uFEFF/, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .trim();
}

function unwrapOuterQuotes(input: string): string {
  let current = input.trim();
  for (let i = 0; i < 3; i++) {
    if (
      (current.startsWith("'") && current.endsWith("'") && current.length >= 2) ||
      (current.startsWith('"') && current.endsWith('"') && current.length >= 2) ||
      (current.startsWith('`') && current.endsWith('`') && current.length >= 2)
    ) {
      const inner = current.slice(1, -1).trim();
      if (current.startsWith('"') && inner.startsWith('{\\"')) {
        break;
      }
      current = inner;
    } else {
      break;
    }
  }
  return current;
}

function escapeLiteralNewlinesInsideJsonStrings(raw: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (escaped) {
      out += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      out += ch;
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      out += ch;
      continue;
    }
    if (inString && ch === '\n') {
      out += '\\n';
      continue;
    }
    if (inString && ch === '\r') {
      continue;
    }
    out += ch;
  }
  return out;
}

function tryParseJsonObjectParity(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const attempts: string[] = [trimmed];
  const normalizedQuotes = trimmed.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'");
  if (normalizedQuotes !== trimmed) attempts.push(normalizedQuotes);
  if (trimmed.includes('\\"')) attempts.push(trimmed.replace(/\\"/g, '"').replace(/\\\\n/g, '\\n'));
  if (trimmed.startsWith('{') && /[\r\n]/.test(trimmed)) {
    attempts.push(escapeLiteralNewlinesInsideJsonStrings(trimmed));
  }
  for (const candidate of attempts) {
    try {
      let parsed: unknown = JSON.parse(candidate);
      if (typeof parsed === 'string' && parsed.trim().startsWith('{')) {
        parsed = JSON.parse(parsed.trim());
      }
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // try next strategy
    }
  }
  return null;
}

function tryDecodeBase64JsonObjectParity(raw: string): Record<string, unknown> | null {
  const withoutDataUri = raw.replace(/^data:[^;]+;base64,/i, '').trim();
  const compact = withoutDataUri.replace(/\s+/g, '');
  if (!compact || compact.length < 24 || !/^[A-Za-z0-9+/_=-]+$/.test(compact)) return null;
  try {
    const decoded = Buffer.from(compact.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf-8');
    if (!decoded || decoded.includes('\uFFFD')) return null;
    const cleanDecoded = stripBomAndZeroWidth(decoded);
    if (!cleanDecoded.startsWith('{')) return null;
    return tryParseJsonObjectParity(cleanDecoded);
  } catch {
    return null;
  }
}

function normalizePrivateKeyPemParity(rawKey: string): string | null {
  let key = unwrapOuterQuotes(stripBomAndZeroWidth(rawKey));
  if (!key) return null;
  if (!key.includes('BEGIN ') && /^[A-Za-z0-9+/_=\s-]+$/.test(key) && key.length > 64) {
    try {
      const decoded = Buffer.from(
        key.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/'),
        'base64'
      ).toString('utf-8');
      if (decoded.includes('BEGIN ') && !decoded.includes('\uFFFD')) {
        key = decoded;
      }
    } catch {
      // ignore
    }
  }
  key = key
    .replace(/\\\\r\\\\n/g, '\n')
    .replace(/\\\\n/g, '\n')
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();

  const pemMatch = key.match(/^(-----BEGIN [A-Z0-9 ]+-----)([\s\S]+)(-----END [A-Z0-9 ]+-----)$/);
  if (pemMatch) {
    const wrappedBody = pemMatch[2].replace(/\s+/g, '').match(/.{1,64}/g)?.join('\n') || pemMatch[2];
    key = `${pemMatch[1]}\n${wrappedBody}\n${pemMatch[3]}\n`;
  }

  try {
    crypto.createPrivateKey({ key, format: 'pem' });
    return key;
  } catch {
    return null;
  }
}

/**
 * Resolves credentials using production `server/cloudPersistence.ts` (`getPersistenceStatus`
 * internally invokes production `parseServiceAccountFromEnv`) as the authoritative gatekeeper,
 * then extracts the normalized RSA credentials for granular REST classification & conditional OCC.
 */
async function resolveCredsViaCloudPersistence(env: Stage1EnvConfig): Promise<{
  ok: boolean;
  persistence: PersistenceStatus;
  creds?: Stage1ServiceAccountCreds;
  error?: string;
}> {
  const persistence = await withScopedEnv(env, async () => getPersistenceStatus());
  if (persistence.provider !== 'firestore') {
    return {
      ok: false,
      persistence,
      error: persistence.lastCloudError || 'FIREBASE_SERVICE_ACCOUNT_JSON is not configured or invalid.',
    };
  }

  const fallbackProject = persistence.firestoreProjectId || env.firebaseProjectId;
  let rawJsonEnv = stripBomAndZeroWidth(env.firebaseServiceAccountJson || '');
  if (rawJsonEnv) {
    rawJsonEnv = rawJsonEnv.replace(/^(?:export\s+)?FIREBASE_SERVICE_ACCOUNT_JSON\s*=\s*/i, '').trim();
    rawJsonEnv = unwrapOuterQuotes(rawJsonEnv);
    const parsed =
      rawJsonEnv.startsWith('{') || rawJsonEnv.startsWith('"{\\"')
        ? tryParseJsonObjectParity(rawJsonEnv)
        : tryDecodeBase64JsonObjectParity(rawJsonEnv) || tryParseJsonObjectParity(rawJsonEnv);
    if (parsed) {
      const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
      const pem = normalizePrivateKeyPemParity(typeof parsed.private_key === 'string' ? parsed.private_key : '');
      if (clientEmail && pem) {
        return {
          ok: true,
          persistence,
          creds: {
            clientEmail,
            privateKey: pem,
            projectId:
              (typeof parsed.project_id === 'string' && parsed.project_id.trim()) || fallbackProject,
            tokenUri:
              (typeof parsed.token_uri === 'string' && parsed.token_uri.trim()) ||
              'https://oauth2.googleapis.com/token',
          },
        };
      }
    }
  }

  const splitEmail = unwrapOuterQuotes(stripBomAndZeroWidth(env.firebaseClientEmail || ''));
  const splitKey = normalizePrivateKeyPemParity(env.firebasePrivateKey || '');
  if (splitEmail && splitKey) {
    return {
      ok: true,
      persistence,
      creds: {
        clientEmail: splitEmail,
        privateKey: splitKey,
        projectId: fallbackProject,
        tokenUri: 'https://oauth2.googleapis.com/token',
      },
    };
  }

  const credPath = (env.googleApplicationCredentials || '').trim();
  if (credPath && fs.existsSync(credPath)) {
    const parsed = JSON.parse(fs.readFileSync(credPath, 'utf-8')) as Record<string, string>;
    const pem = normalizePrivateKeyPemParity(parsed.private_key || '');
    if (parsed.client_email && pem) {
      return {
        ok: true,
        persistence,
        creds: {
          clientEmail: parsed.client_email.trim(),
          privateKey: pem,
          projectId: (parsed.project_id || fallbackProject).trim(),
          tokenUri: (parsed.token_uri || 'https://oauth2.googleapis.com/token').trim(),
        },
      };
    }
  }

  return {
    ok: false,
    persistence,
    error: 'Unable to extract normalized Service Account credentials.',
  };
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf-8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function toFirestoreDocId(key: string): string {
  return key.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function computeSessionHint(sessionId: string): string {
  return crypto.createHash('sha256').update(sessionId || 'anon').digest('hex').slice(0, 12);
}

function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  }
  return out;
}

export class Stage1FirestoreClient {
  private cachedToken: { token: string; expiresAtMs: number; cacheKey: string } | null = null;

  constructor(private readonly env: Stage1EnvConfig) {}

  public clearTokenCache(): void {
    this.cachedToken = null;
  }

  public async validateCredentials(): Promise<{
    ok: boolean;
    persistence: PersistenceStatus;
    creds?: Stage1ServiceAccountCreds;
    error?: string;
  }> {
    return resolveCredsViaCloudPersistence(this.env);
  }

  public buildDocUrl(creds: Stage1ServiceAccountCreds, key: string, resolvedDbId: string): string {
    const origin = this.env.firestoreRestOrigin.trim().replace(/\/$/, '');
    const docId = toFirestoreDocId(key);
    return `${origin}/v1/projects/${encodeURIComponent(creds.projectId)}/databases/${encodeURIComponent(resolvedDbId)}/documents/echox_system_state/${encodeURIComponent(docId)}`;
  }

  private async getOAuthAccessToken(
    creds: Stage1ServiceAccountCreds
  ): Promise<{ ok: true; token: string } | { ok: false; httpStatus?: number; error: string }> {
    const tokenUrl = this.env.googleOauthTokenUrl.trim() || creds.tokenUri;
    const cacheKey = `${creds.projectId}:${creds.clientEmail}:${tokenUrl}`;
    const nowMs = Date.now();
    if (this.cachedToken && this.cachedToken.cacheKey === cacheKey && nowMs < this.cachedToken.expiresAtMs - 60_000) {
      return { ok: true, token: this.cachedToken.token };
    }

    const iat = Math.floor(nowMs / 1000);
    const exp = iat + 3600;
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claim = base64UrlEncode(
      JSON.stringify({
        iss: creds.clientEmail,
        scope: 'https://www.googleapis.com/auth/datastore',
        aud: tokenUrl,
        iat,
        exp,
      })
    );
    const signingInput = `${header}.${claim}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(signingInput);
    signer.end();
    const signature = base64UrlEncode(signer.sign(creds.privateKey));
    const assertion = `${signingInput}.${signature}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.env.requestTimeoutMs ?? 3000);
    try {
      const res = await fetch(tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion,
        }).toString(),
        signal: controller.signal,
      });
      const body = (await res.json().catch(() => ({}))) as {
        access_token?: string;
        expires_in?: number;
        error?: string;
        error_description?: string;
      };
      if (!res.ok || !body.access_token) {
        return {
          ok: false,
          httpStatus: res.status,
          error: sanitizeStage1Error(body.error_description || body.error || `HTTP ${res.status}`, 'OAuth2'),
        };
      }
      this.cachedToken = {
        token: body.access_token,
        expiresAtMs: nowMs + (body.expires_in || 3600) * 1000,
        cacheKey,
      };
      return { ok: true, token: body.access_token };
    } catch (err) {
      return {
        ok: false,
        error: sanitizeStage1Error(err, 'OAuth2 network/timeout error'),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  public async readDocument<T>(key: string): Promise<Stage1FirestoreReadResult<T>> {
    const resolved = await this.validateCredentials();
    if (!resolved.ok || !resolved.creds) {
      return {
        ok: false,
        kind: 'unconfigured',
        data: null,
        error: resolved.error || 'Service Account invalid or unconfigured.',
      };
    }

    const tokenRes = await this.getOAuthAccessToken(resolved.creds);
    if (!tokenRes.ok) {
      return {
        ok: false,
        kind: tokenRes.httpStatus && tokenRes.httpStatus >= 500 ? 'server_error' : 'permission_or_auth_error',
        httpStatus: tokenRes.httpStatus,
        data: null,
        error: tokenRes.error,
      };
    }

    const dbId = resolved.persistence.firestoreDatabaseId || this.env.firebaseDatabaseId;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.env.requestTimeoutMs ?? 3000);
    try {
      const url = this.buildDocUrl(resolved.creds, key, dbId);
      const res = await fetch(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${tokenRes.token}` },
        signal: controller.signal,
      });

      if (res.status === 404) {
        const text = await res.text().catch(() => '');
        if (/database .* does not exist/i.test(text)) {
          return {
            ok: false,
            kind: 'database_missing',
            httpStatus: 404,
            data: null,
            error: 'Configured Firestore database does not exist.',
          };
        }
        return {
          ok: true,
          kind: 'not_found',
          httpStatus: 404,
          data: null,
        };
      }

      if (res.status === 401 || res.status === 403) {
        const text = await res.text().catch(() => '');
        return {
          ok: false,
          kind: 'permission_or_auth_error',
          httpStatus: res.status,
          data: null,
          error: sanitizeStage1Error(text, `Firestore auth/permission denied (HTTP ${res.status})`),
        };
      }

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        return {
          ok: false,
          kind: 'server_error',
          httpStatus: res.status,
          data: null,
          error: sanitizeStage1Error(text, `Firestore server error (HTTP ${res.status})`),
        };
      }

      let doc: { updateTime?: string; fields?: { payloadJson?: { stringValue?: string } } };
      try {
        doc = (await res.json()) as {
          updateTime?: string;
          fields?: { payloadJson?: { stringValue?: string } };
        };
      } catch {
        return {
          ok: false,
          kind: 'server_error',
          httpStatus: res.status,
          data: null,
          error: 'Firestore returned invalid JSON response.',
        };
      }

      const raw = doc?.fields?.payloadJson?.stringValue;
      if (!raw || typeof raw !== 'string') {
        return {
          ok: false,
          kind: 'server_error',
          httpStatus: res.status,
          data: null,
          error: 'Firestore document payloadJson field missing or invalid.',
        };
      }

      try {
        return {
          ok: true,
          kind: 'found',
          httpStatus: 200,
          data: JSON.parse(raw) as T,
          updateTime: doc.updateTime,
        };
      } catch {
        return {
          ok: false,
          kind: 'server_error',
          httpStatus: 200,
          data: null,
          error: 'Stored payloadJson is corrupted JSON.',
        };
      }
    } catch (err) {
      return {
        ok: false,
        kind: 'network_error',
        data: null,
        error: sanitizeStage1Error(err, 'Firestore connection failed'),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  public async writeDocument(
    key: string,
    data: unknown,
    options?: { expectedUpdateTime?: string; createOnly?: boolean }
  ): Promise<Stage1FirestoreWriteResult> {
    const resolved = await this.validateCredentials();
    if (!resolved.persistence.cloudEnabled && !resolved.persistence.durable) {
      return {
        ok: false,
        kind: 'rejected_ephemeral',
        error: 'Security write rejected: ephemeral storage cannot persist security state.',
      };
    }
    if (!resolved.ok || !resolved.creds) {
      return {
        ok: false,
        kind: 'permission_or_auth_error',
        error: resolved.error || 'Firestore credentials invalid.',
      };
    }

    const serialized = JSON.stringify(data);
    if (Buffer.byteLength(serialized, 'utf8') > 950_000) {
      return {
        ok: false,
        kind: 'server_error',
        error: 'Document exceeds 950KB Firestore safety cap.',
      };
    }

    const tokenRes = await this.getOAuthAccessToken(resolved.creds);
    if (!tokenRes.ok) {
      return {
        ok: false,
        kind: tokenRes.httpStatus && tokenRes.httpStatus >= 500 ? 'server_error' : 'permission_or_auth_error',
        httpStatus: tokenRes.httpStatus,
        error: tokenRes.error,
      };
    }

    const dbId = resolved.persistence.firestoreDatabaseId || this.env.firebaseDatabaseId;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.env.requestTimeoutMs ?? 3000);
    try {
      let url = this.buildDocUrl(resolved.creds, key, dbId);
      if (options?.createOnly) {
        url += '?currentDocument.exists=false';
      } else if (options?.expectedUpdateTime) {
        url += `?currentDocument.updateTime=${encodeURIComponent(options.expectedUpdateTime)}`;
      }
      const nowIso = new Date().toISOString();
      const res = await fetch(url, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${tokenRes.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fields: {
            key: { stringValue: key },
            payloadJson: { stringValue: serialized },
            updatedAt: { stringValue: nowIso },
          },
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        const isConflict =
          res.status === 409 ||
          res.status === 412 ||
          (res.status === 400 && /FAILED_PRECONDITION|ABORTED|ALREADY_EXISTS|updateTime|exists/i.test(errText));
        if (isConflict) {
          return {
            ok: false,
            kind: 'conflict',
            httpStatus: res.status,
            error: 'Firestore concurrent write conflict or precondition failed.',
          };
        }
        if (res.status === 401 || res.status === 403) {
          return {
            ok: false,
            kind: 'permission_or_auth_error',
            httpStatus: res.status,
            error: sanitizeStage1Error(errText, `Firestore write denied (HTTP ${res.status})`),
          };
        }
        return {
          ok: false,
          kind: 'server_error',
          httpStatus: res.status,
          error: sanitizeStage1Error(errText, `Firestore write server error (HTTP ${res.status})`),
        };
      }

      const saved = (await res.json().catch(() => ({}))) as { updateTime?: string };
      return {
        ok: true,
        kind: 'committed',
        httpStatus: res.status,
        updateTime: saved.updateTime,
      };
    } catch (err) {
      return {
        ok: false,
        kind: 'network_error',
        error: sanitizeStage1Error(err, 'Firestore write connection failed'),
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

export interface Stage1RateBucket {
  attempts: number;
  windowStart: number;
  lockoutUntil: number;
}

export interface Stage1SessionRecord {
  sessionId: string;
  email: string;
  owner: boolean;
  codeVerified: boolean;
  issuedAt: number;
  expiresAt: number;
  ip: string;
  refreshToken: string;
  trustedDeviceId?: string;
}

export interface Stage1SystemStatusResponse {
  hmacConfigured: boolean;
  hmacError: string | null;
  storageHealthy: boolean;
  storageKind: FirestoreReadStatusKind;
  securityReady: boolean;
  ephemeralRejected: boolean;
  persistence: PersistenceStatus;
  cached: boolean;
}

export class Stage1SecurityService {
  private readonly firestore: Stage1FirestoreClient;
  private readonly securityDocKey = 'echox:central_security_config';
  private readonly usedNoncesDocKey = 'echox:security_used_gate_nonces';
  private centralConfig: Stage1CentralSecurityConfig | null = null;
  private centralConfigUpdateTime: string | undefined;
  private lastConfigLoadedAtMs = 0;

  private readonly usedGateNonces = new Map<string, number>();
  private usedNoncesUpdateTime: string | undefined;
  private readonly revokedSessions = new Map<string, number>();
  private readonly activeSessions = new Map<string, Stage1SessionRecord>();
  private readonly rateBuckets = new Map<string, Stage1RateBucket>();

  private inflightConfigLoad: Promise<Stage1CentralSecurityConfig> | null = null;
  private inflightStatusProbe: Promise<Omit<Stage1SystemStatusResponse, 'hmacConfigured' | 'hmacError' | 'securityReady' | 'cached'>> | null = null;
  private cachedStatusStorage: {
    expiresAtMs: number;
    value: Omit<Stage1SystemStatusResponse, 'hmacConfigured' | 'hmacError' | 'securityReady' | 'cached'>;
  } | null = null;

  constructor(private readonly env: Stage1EnvConfig) {
    this.firestore = new Stage1FirestoreClient(env);
  }

  public getFirestoreClient(): Stage1FirestoreClient {
    return this.firestore;
  }

  public invalidateCaches(): void {
    this.centralConfig = null;
    this.lastConfigLoadedAtMs = 0;
    this.cachedStatusStorage = null;
  }

  public async getHmacStatus(): Promise<ServerHmacStatus> {
    return withScopedEnv(this.env, async () => getServerHmacStatus());
  }

  private async requireHmacSecret(): Promise<string> {
    return withScopedEnv(this.env, async () => requireServerHmacSecret());
  }

  private async getOptionalHmacSecret(): Promise<string | null> {
    return withScopedEnv(this.env, async () => getValidatedHmacSecret());
  }

  private checkRateLimit(namespace: string, ip: string): void {
    const key = `${namespace}:${ip}`;
    const now = Date.now();
    const bucket = this.rateBuckets.get(key);
    if (bucket && bucket.lockoutUntil > now) {
      const remainingSeconds = Math.max(1, Math.ceil((bucket.lockoutUntil - now) / 1000));
      throw new Stage1SecurityError(
        429,
        'RATE_LIMITED',
        `Rate limited (${namespace}) for ${remainingSeconds}s`,
        `تم تجميد المحاولات مؤقتاً لحماية النظام، يرجى الانتظار ${remainingSeconds} ثانية.`
      );
    }
  }

  private recordAuthFailure(namespace: string, ip: string, maxAttempts = 5, lockoutMs = 30_000): { locked: boolean; remainingSeconds: number; attemptsLeft: number } {
    const key = `${namespace}:${ip}`;
    const now = Date.now();
    let bucket = this.rateBuckets.get(key);
    if (!bucket || now - bucket.windowStart > 10 * 60_000) {
      bucket = { attempts: 0, windowStart: now, lockoutUntil: 0 };
      this.rateBuckets.set(key, bucket);
    }
    bucket.attempts += 1;
    if (bucket.attempts >= maxAttempts) {
      bucket.lockoutUntil = now + lockoutMs;
      bucket.attempts = 0;
      return { locked: true, remainingSeconds: Math.ceil(lockoutMs / 1000), attemptsLeft: 0 };
    }
    return { locked: false, remainingSeconds: 0, attemptsLeft: maxAttempts - bucket.attempts };
  }

  private resetRateBucket(namespace: string, ip: string): void {
    this.rateBuckets.delete(`${namespace}:${ip}`);
  }

  private pruneExpiredNonces(): void {
    const now = Date.now();
    this.usedGateNonces.forEach((exp, nonce) => {
      if (!Number.isFinite(exp) || exp <= now) {
        this.usedGateNonces.delete(nonce);
      }
    });
  }

  private async hydrateUsedGateNonces(): Promise<void> {
    const readRes = await this.firestore.readDocument<Record<string, number>>(this.usedNoncesDocKey);
    if (readRes.ok && readRes.kind === 'found' && readRes.data) {
      this.usedNoncesUpdateTime = readRes.updateTime;
      const now = Date.now();
      for (const [nonce, exp] of Object.entries(readRes.data)) {
        if (typeof exp === 'number' && Number.isFinite(exp) && exp > now) {
          this.usedGateNonces.set(nonce, exp);
        }
      }
    } else if (readRes.ok && readRes.kind === 'not_found') {
      this.usedNoncesUpdateTime = undefined;
    }

    if (this.env.localMirrorDir) {
      const localPath = path.join(this.env.localMirrorDir, 'used_gate_nonces.json');
      if (fs.existsSync(localPath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(localPath, 'utf-8')) as Record<string, number>;
          const now = Date.now();
          for (const [nonce, exp] of Object.entries(parsed || {})) {
            if (typeof exp === 'number' && Number.isFinite(exp) && exp > now) {
              this.usedGateNonces.set(nonce, exp);
            }
          }
        } catch {
          // ignore unreadable local cache
        }
      }
    }
  }

  private async persistUsedGateNonce(nonce: string, exp: number): Promise<void> {
    this.pruneExpiredNonces();
    this.usedGateNonces.set(nonce, exp);

    for (let attempt = 0; attempt < 3; attempt++) {
      this.pruneExpiredNonces();
      const obj: Record<string, number> = {};
      this.usedGateNonces.forEach((val, key) => {
        obj[key] = val;
      });

      const writeRes = await this.firestore.writeDocument(
        this.usedNoncesDocKey,
        obj,
        this.usedNoncesUpdateTime ? { expectedUpdateTime: this.usedNoncesUpdateTime } : { createOnly: true }
      );

      if (writeRes.ok) {
        this.usedNoncesUpdateTime = writeRes.updateTime;
        if (this.env.localMirrorDir) {
          const localPath = path.join(this.env.localMirrorDir, 'used_gate_nonces.json');
          atomicWriteJsonSync(localPath, obj);
        }
        return;
      }

      if (writeRes.kind === 'conflict') {
        await this.hydrateUsedGateNonces();
        this.usedGateNonces.set(nonce, exp);
        continue;
      }

      throw new Stage1SecurityError(
        503,
        'SECURITY_STORAGE_UNAVAILABLE',
        writeRes.error || 'Failed to persist gate token consumption.',
        'تعذر تأكيد استهلاك رمز البوابة في التخزين الدائم.'
      );
    }

    throw new Stage1SecurityError(
      409,
      'CONCURRENT_SECURITY_WRITE',
      'Concurrent conflict persisting used gate nonce.',
      'تعارض كتابة متزامن أثناء حفظ رمز البوابة.'
    );
  }

  /**
   * Fail-closed initialization with single-flight coalescing & Cache TTL:
   * - Never falls back to DEFAULT_ACCESS_ARGON2 / DEFAULT_PIN_ARGON2.
   * - Rejects ephemeral storage for security credentials.
   * - Supports authorized one-time bootstrap ONLY when explicit valid non-default
   *   bootstrap Argon2id hashes are provided and document does not exist (`exists=false`).
   */
  public async initializeFailClosed(options?: { forceRefresh?: boolean }): Promise<Stage1CentralSecurityConfig> {
    const ttlMs = this.env.configCacheTtlMs ?? 3000;
    if (
      !options?.forceRefresh &&
      this.centralConfig &&
      Date.now() - this.lastConfigLoadedAtMs < ttlMs
    ) {
      return this.centralConfig;
    }

    if (this.inflightConfigLoad) {
      return this.inflightConfigLoad;
    }

    const loadTask = (async (): Promise<Stage1CentralSecurityConfig> => {
      const credCheck = await this.firestore.validateCredentials();
      if (!credCheck.persistence.cloudEnabled && !credCheck.persistence.durable) {
        throw new Stage1SecurityError(
          503,
          'EPHEMERAL_STORAGE_REJECTED',
          'Ephemeral storage rejected for security persistence.',
          'رفض التشغيل على التخزين المؤقت (ephemeral storage): يجب ربط قاعدة بيانات Firestore لحفظ بيانات الأمان.'
        );
      }

      const readRes = await this.firestore.readDocument<Stage1CentralSecurityConfig>(this.securityDocKey);
      if (!readRes.ok) {
        throw new Stage1SecurityError(
          503,
          'SECURITY_STORAGE_UNAVAILABLE',
          `Firestore read unavailable (${readRes.kind}): ${readRes.error || 'unknown'}`,
          'تعذر التحقق من إعدادات الأمان المركزية في Firestore.'
        );
      }

      if (readRes.kind === 'not_found' || !readRes.data) {
        const forbidden = this.env.forbiddenDefaultHashes || [];
        const bAccess = (this.env.bootstrapAccessHash || '').trim();
        const bPin = (this.env.bootstrapPinHash || '').trim();

        if (bAccess || bPin) {
          if (
            !isValidArgon2idHash(bAccess, forbidden) ||
            !isValidArgon2idHash(bPin, forbidden) ||
            bAccess === bPin
          ) {
            throw new Stage1SecurityError(
              503,
              'UNAUTHORIZED_OR_INVALID_BOOTSTRAP',
              'Bootstrap hashes rejected (must both be valid non-default Argon2id PHC hashes).',
              'مرفوض: قيم التهيئة الأولية (Bootstrap) غير صالحة أو تطابق قيماً افتراضية ممنوعة.'
            );
          }

          const initialCfg: Stage1CentralSecurityConfig = {
            access_code_argon2: bAccess,
            pin_argon2: bPin,
            updated_at: new Date().toISOString(),
            min_session_valid_after: Date.now() - 1000,
            history: [{ type: 'AUTHORIZED_BOOTSTRAP', timestamp: new Date().toISOString() }],
          };

          const createRes = await this.firestore.writeDocument(this.securityDocKey, initialCfg, {
            createOnly: true,
          });
          if (createRes.ok) {
            this.centralConfig = initialCfg;
            this.centralConfigUpdateTime = createRes.updateTime;
            this.lastConfigLoadedAtMs = Date.now();
            await this.hydrateUsedGateNonces();
            return initialCfg;
          }

          if (createRes.kind === 'conflict') {
            const reRead = await this.firestore.readDocument<Stage1CentralSecurityConfig>(this.securityDocKey);
            if (reRead.ok && reRead.kind === 'found' && reRead.data) {
              const cfg = reRead.data;
              if (
                !isValidArgon2idHash(cfg.access_code_argon2, forbidden) ||
                !isValidArgon2idHash(cfg.pin_argon2, forbidden)
              ) {
                throw new Stage1SecurityError(503, 'SECURITY_CONFIG_CORRUPT', 'Stored security config invalid.');
              }
              this.centralConfig = cfg;
              this.centralConfigUpdateTime = reRead.updateTime;
              this.lastConfigLoadedAtMs = Date.now();
              await this.hydrateUsedGateNonces();
              return cfg;
            }
          }

          throw new Stage1SecurityError(
            503,
            'SECURITY_STORAGE_UNAVAILABLE',
            createRes.error || 'Failed conditional bootstrap write.'
          );
        }

        throw new Stage1SecurityError(
          503,
          'SECURITY_CONFIG_NOT_PROVISIONED',
          'Central security config missing in Firestore (404) without authorized bootstrap.',
          'مستند إعدادات الأمان غير موجود في قاعدة البيانات (404)؛ يمنع النظام إنشاء Access Code أو PIN افتراضيين تلقائياً.'
        );
      }

      const forbidden = this.env.forbiddenDefaultHashes || [];
      if (
        !isValidArgon2idHash(readRes.data.access_code_argon2, forbidden) ||
        !isValidArgon2idHash(readRes.data.pin_argon2, forbidden)
      ) {
        throw new Stage1SecurityError(
          503,
          'SECURITY_CONFIG_CORRUPT',
          'Central security document missing valid Argon2id hashes.',
          'مستند إعدادات الأمان غير مكتمل أو تالف؛ تم الرفض وفق مبدأ Fail-Closed.'
        );
      }

      this.centralConfig = readRes.data;
      this.centralConfigUpdateTime = readRes.updateTime;
      this.lastConfigLoadedAtMs = Date.now();
      await this.hydrateUsedGateNonces();
      return readRes.data;
    })();

    this.inflightConfigLoad = loadTask;
    try {
      return await loadTask;
    } finally {
      this.inflightConfigLoad = null;
    }
  }

  /**
   * Strict durable save with conditional OCC (`createOnly: true` when no updateTime yet,
   * otherwise `expectedUpdateTime`) and atomic `0o600` local mirror strictly AFTER cloud commit.
   */
  public async saveSecurityConfigStrict(
    nextConfig: Stage1CentralSecurityConfig,
    options?: { createOnly?: boolean }
  ): Promise<Stage1FirestoreWriteResult> {
    const credCheck = await this.firestore.validateCredentials();
    if (!credCheck.persistence.cloudEnabled && !credCheck.persistence.durable) {
      throw new Stage1SecurityError(
        503,
        'EPHEMERAL_STORAGE_REJECTED',
        'Cannot write security config on ephemeral runtime.',
        'ممنوع حفظ بيانات الأمان في التخزين المؤقت.'
      );
    }

    const useCreateOnly = options?.createOnly ?? !this.centralConfigUpdateTime;
    const writeRes = await this.firestore.writeDocument(
      this.securityDocKey,
      nextConfig,
      useCreateOnly ? { createOnly: true } : { expectedUpdateTime: this.centralConfigUpdateTime }
    );

    if (!writeRes.ok) {
      if (writeRes.kind === 'conflict') {
        throw new Stage1SecurityError(
          409,
          'CONCURRENT_SECURITY_WRITE',
          writeRes.error || 'Concurrent security config conflict.'
        );
      }
      throw new Stage1SecurityError(
        503,
        'SECURITY_WRITE_FAILED',
        writeRes.error || 'Failed to persist security configuration to Firestore.'
      );
    }

    if (this.env.localMirrorDir) {
      const mirrorPath = path.join(this.env.localMirrorDir, 'central_security_config.mirror.json');
      atomicWriteJsonSync(mirrorPath, nextConfig);
    }

    this.centralConfig = nextConfig;
    this.centralConfigUpdateTime = writeRes.updateTime;
    this.lastConfigLoadedAtMs = Date.now();
    this.cachedStatusStorage = null;
    return writeRes;
  }

  public async getSystemStatus(options?: { forceRefresh?: boolean }): Promise<Stage1SystemStatusResponse> {
    const hmac = await this.getHmacStatus();
    const now = Date.now();

    if (!options?.forceRefresh && this.cachedStatusStorage && now < this.cachedStatusStorage.expiresAtMs) {
      const cached = this.cachedStatusStorage.value;
      return {
        hmacConfigured: hmac.valid,
        hmacError: hmac.error,
        ...cached,
        securityReady: hmac.valid && cached.storageHealthy,
        cached: true,
      };
    }

    if (!this.inflightStatusProbe) {
      this.inflightStatusProbe = (async () => {
        const credCheck = await this.firestore.validateCredentials();
        if (!credCheck.persistence.cloudEnabled && !credCheck.persistence.durable) {
          return {
            storageHealthy: false,
            storageKind: 'unconfigured' as FirestoreReadStatusKind,
            ephemeralRejected: true,
            persistence: credCheck.persistence,
          };
        }

        const readRes = await this.firestore.readDocument<Stage1CentralSecurityConfig>(this.securityDocKey);
        const forbidden = this.env.forbiddenDefaultHashes || [];
        const storageHealthy = Boolean(
          readRes.ok &&
            readRes.kind === 'found' &&
            isValidArgon2idHash(readRes.data?.access_code_argon2, forbidden) &&
            isValidArgon2idHash(readRes.data?.pin_argon2, forbidden)
        );
        return {
          storageHealthy,
          storageKind: readRes.kind,
          ephemeralRejected: false,
          persistence: credCheck.persistence,
        };
      })();
    }

    try {
      const probed = await this.inflightStatusProbe;
      const ttl = probed.storageHealthy
        ? this.env.statusCacheTtlMs ?? 15_000
        : Math.min(this.env.statusCacheTtlMs ?? 15_000, 3000);
      this.cachedStatusStorage = {
        expiresAtMs: Date.now() + ttl,
        value: probed,
      };
      return {
        hmacConfigured: hmac.valid,
        hmacError: hmac.error,
        ...probed,
        securityReady: hmac.valid && probed.storageHealthy,
        cached: false,
      };
    } finally {
      this.inflightStatusProbe = null;
    }
  }

  public createSignedSessionToken(sessionId: string, issuedAt: number, expiresAt: number, secret: string): string {
    const payload = `v2.${sessionId}.${issuedAt}.${expiresAt}.1`;
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    return `${payload}.${sig}`;
  }

  public createCsrfToken(sessionId: string, secret: string): string {
    const nonce = crypto.randomBytes(12).toString('hex');
    const exp = Date.now() + 5 * 24 * 60 * 60 * 1000;
    const sidHint = computeSessionHint(sessionId);
    const payload = `csrf1.${nonce}.${exp}.${sidHint}`;
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    return `${payload}.${sig}`;
  }

  public createRefreshToken(sessionId: string, exp: number, secret: string): string {
    const nonce = crypto.randomBytes(16).toString('hex');
    const payload = `refresh1.${sessionId}.${exp}.${nonce}`;
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    return `${payload}.${sig}`;
  }

  public createTrustedDeviceToken(deviceId: string, secret: string): string {
    const exp = Date.now() + 30 * 24 * 60 * 60 * 1000;
    const payload = `dev1.${deviceId}.${exp}`;
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    return `${payload}.${sig}`;
  }

  public createInlineMasterKeyProof(challengeId: string, secret: string): string {
    const exp = Date.now() + 2 * 60 * 1000;
    const nonce = crypto.randomBytes(12).toString('hex');
    const payload = `mkproof1.${challengeId}.${exp}.${nonce}`;
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    return `${payload}.${sig}`;
  }

  public verifyCsrfToken(token: string, expectedSessionId: string, secret: string): boolean {
    if (!token || typeof token !== 'string') return false;
    const parts = token.trim().split('.');
    if (parts.length !== 5 || parts[0] !== 'csrf1') return false;
    const [ver, nonce, expStr, sidHint, sig] = parts;
    const exp = Number(expStr);
    if (!Number.isFinite(exp) || exp < Date.now() || !nonce) return false;
    if (sidHint !== computeSessionHint(expectedSessionId)) return false;
    const payload = `${ver}.${nonce}.${expStr}.${sidHint}`;
    const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  }

  private verifyTrustedDeviceToken(token: string | undefined, secret: string): { valid: boolean; deviceId?: string } {
    if (!token || typeof token !== 'string') return { valid: false };
    const parts = token.trim().split('.');
    if (parts.length !== 4 || parts[0] !== 'dev1') return { valid: false };
    const [ver, deviceId, expStr, sig] = parts;
    const exp = Number(expStr);
    if (!deviceId || !Number.isFinite(exp) || exp <= Date.now()) return { valid: false };
    const payload = `${ver}.${deviceId}.${expStr}`;
    const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
      return { valid: false };
    }
    return { valid: true, deviceId };
  }

  private verifyInlineMasterKeyProof(proof: string | undefined, secret: string): boolean {
    if (!proof || typeof proof !== 'string') return false;
    const parts = proof.trim().split('.');
    if (parts.length !== 5 || parts[0] !== 'mkproof1') return false;
    const [ver, challengeId, expStr, nonce, sig] = parts;
    const exp = Number(expStr);
    if (!challengeId || !nonce || !Number.isFinite(exp) || exp <= Date.now()) return false;
    const payload = `${ver}.${challengeId}.${expStr}.${nonce}`;
    const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
      return false;
    }
    if (this.usedGateNonces.has(`mk:${nonce}`)) return false;
    this.usedGateNonces.set(`mk:${nonce}`, exp);
    return true;
  }

  public verifyReauthToken(token: unknown, secret: string): { valid: boolean; sessionId?: string; expiresAt?: number } {
    if (!token || typeof token !== 'string') return { valid: false };
    const parts = token.trim().split('.');
    if (parts.length !== 6 || parts[0] !== 'v2') return { valid: false };
    const [ver, sessionId, iatStr, expStr, cvStr, sig] = parts;
    if (cvStr !== '1') return { valid: false };
    const payload = `${ver}.${sessionId}.${iatStr}.${expStr}.${cvStr}`;
    const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
      return { valid: false };
    }
    const issuedAt = Number(iatStr);
    const expiresAt = Number(expStr);
    if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt) || Date.now() > expiresAt + 2 * 60 * 60 * 1000) {
      return { valid: false };
    }
    const minValidAfter = this.centralConfig?.min_session_valid_after || 0;
    if (issuedAt < minValidAfter || this.revokedSessions.has(sessionId)) {
      return { valid: false };
    }
    return { valid: true, sessionId, expiresAt };
  }

  public async verifySessionToken(
    sessionToken: string
  ): Promise<{ valid: boolean; sessionId?: string; issuedAt?: number; expiresAt?: number; email?: string }> {
    const secret = await this.getOptionalHmacSecret();
    if (!secret || !sessionToken) return { valid: false };
    const parts = sessionToken.trim().split('.');
    if (parts.length !== 6 || parts[0] !== 'v2') return { valid: false };
    const [ver, sessionId, iatStr, expStr, cvStr, sig] = parts;
    if (cvStr !== '1') return { valid: false };
    const payload = `${ver}.${sessionId}.${iatStr}.${expStr}.${cvStr}`;
    const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
      return { valid: false };
    }
    const issuedAt = Number(iatStr);
    const expiresAt = Number(expStr);
    if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt) || expiresAt < Date.now()) {
      return { valid: false };
    }
    if (this.revokedSessions.has(sessionId)) {
      this.activeSessions.delete(sessionId);
      return { valid: false };
    }
    const cfg = await this.initializeFailClosed().catch(() => this.centralConfig);
    const minValidAfter = cfg?.min_session_valid_after || 0;
    if (issuedAt < minValidAfter) {
      this.activeSessions.delete(sessionId);
      return { valid: false };
    }
    const existing = this.activeSessions.get(sessionId);
    return {
      valid: true,
      sessionId,
      issuedAt,
      expiresAt,
      email: existing?.email || this.env.ownerEmail || 'owner@sandbox.local',
    };
  }

  public revokeSession(sessionId: string, expiresAt = Date.now() + 5 * 24 * 3600_000): void {
    this.activeSessions.delete(sessionId);
    this.revokedSessions.set(sessionId, expiresAt);
  }

  /**
   * Step 1: Verify Access Code -> issues short-lived HMAC gate1 token.
   */
  public async verifyAccessCode(code: string, ip = '127.0.0.1'): Promise<{ gateToken: string }> {
    this.checkRateLimit('accessCode', ip);
    const secret = await this.requireHmacSecret();
    const cfg = await this.initializeFailClosed();

    const clean = String(code || '').trim();
    if (clean.length < 3) {
      throw new Stage1SecurityError(400, 'INVALID_ACCESS_CODE_FORMAT', 'رمز الوصول قصير جداً.');
    }

    const ok = await argon2.verify(cfg.access_code_argon2, clean);
    if (!ok) {
      const fail = this.recordAuthFailure('accessCode', ip, 5, 30_000);
      if (fail.locked) {
        throw new Stage1SecurityError(
          429,
          'ACCESS_CODE_LOCKED',
          `Locked for ${fail.remainingSeconds}s`,
          `تجاوزت عدد المحاولات المسموح به. تم تجميد البوابة لمدة ${fail.remainingSeconds} ثانية.`
        );
      }
      throw new Stage1SecurityError(401, 'INVALID_ACCESS_CODE', 'رمز الوصول غير صحيح.');
    }

    this.resetRateBucket('accessCode', ip);
    const exp = Date.now() + 3 * 60 * 1000;
    const nonce = crypto.randomBytes(16).toString('hex');
    const payload = `gate1.${exp}.${nonce}`;
    const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    return { gateToken: `${payload}.${sig}` };
  }

  /**
   * Step 2: Verify PIN + single-use gate1 (or reauthToken) -> preserves Master Key check,
   * niapolor_refresh, echox_csrf, activeSessions, and min_session_valid_after.
   */
  public async verifyPin(params: {
    pin: string;
    gateToken?: string;
    reauthToken?: string;
    trustedDeviceToken?: string;
    inlineMasterKeyProof?: string;
    ip?: string;
  }): Promise<
    | {
        requiresMasterKeyApproval: true;
        approvalId: string;
        hasActiveMasterKey: true;
        message: string;
      }
    | {
        requiresMasterKeyApproval: false;
        sessionId: string;
        sessionToken: string;
        csrfToken: string;
        refreshToken: string;
        trustedDeviceId?: string;
      }
  > {
    const ip = params.ip || '127.0.0.1';
    this.checkRateLimit('pin', ip);
    const secret = await this.requireHmacSecret();
    const cfg = await this.initializeFailClosed();

    // Check gateToken OR reauthToken
    let gateNonce: string | undefined;
    let gateExp: number | undefined;
    let reauthSid: string | undefined;
    let reauthExp: number | undefined;

    if (params.gateToken) {
      const parts = String(params.gateToken).trim().split('.');
      if (parts.length !== 4 || parts[0] !== 'gate1') {
        throw new Stage1SecurityError(403, 'INVALID_GATE_TOKEN', 'Valid gateToken is required.');
      }
      const [ver, expStr, nonce, sig] = parts;
      const exp = Number(expStr);
      if (!Number.isFinite(exp) || exp <= Date.now() || !/^[a-f0-9]{16,64}$/i.test(nonce)) {
        throw new Stage1SecurityError(403, 'EXPIRED_GATE_TOKEN', 'Gate token expired or malformed.');
      }
      const payload = `${ver}.${expStr}.${nonce}`;
      const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
      if (sig.length !== expectedSig.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
        throw new Stage1SecurityError(403, 'INVALID_GATE_TOKEN', 'Gate token signature invalid.');
      }
      this.pruneExpiredNonces();
      if (this.usedGateNonces.has(nonce)) {
        throw new Stage1SecurityError(403, 'REPLAYED_GATE_TOKEN', 'Gate token already used.');
      }
      gateNonce = nonce;
      gateExp = exp;
    } else if (params.reauthToken) {
      const reauth = this.verifyReauthToken(params.reauthToken, secret);
      if (!reauth.valid || !reauth.sessionId) {
        throw new Stage1SecurityError(403, 'INVALID_REAUTH_TOKEN', 'Reauth token invalid or expired.');
      }
      reauthSid = reauth.sessionId;
      reauthExp = reauth.expiresAt;
    } else {
      throw new Stage1SecurityError(403, 'MISSING_GATE_TOKEN', 'Valid gateToken or reauthToken is required.');
    }

    const cleanPin = String(params.pin || '').trim();
    if (!cleanPin) {
      throw new Stage1SecurityError(400, 'PIN_REQUIRED', 'رمز PIN مطلوب.');
    }

    const pinOk = await argon2.verify(cfg.pin_argon2, cleanPin);
    if (!pinOk) {
      const fail = this.recordAuthFailure('pin', ip, 5, 30_000);
      if (fail.locked) {
        throw new Stage1SecurityError(
          429,
          'PIN_LOCKED',
          `Locked for ${fail.remainingSeconds}s`,
          `تجاوزت عدد محاولات PIN المسموحة. تم قفل البوابة مؤقتاً لمدة ${fail.remainingSeconds} ثانية.`
        );
      }
      throw new Stage1SecurityError(401, 'INVALID_PIN', 'رمز PIN غير صحيح.');
    }

    this.resetRateBucket('pin', ip);

    // Consume gateToken persistently across restarts OR revoke superseded reauth session
    if (gateNonce && gateExp) {
      await this.persistUsedGateNonce(gateNonce, gateExp);
    } else if (reauthSid) {
      this.revokeSession(reauthSid, (reauthExp || Date.now()) + 3600_000);
    }

    // Preserve Master Key enforcement check for untrusted devices when protection enabled
    const deviceCheck = this.verifyTrustedDeviceToken(params.trustedDeviceToken, secret);
    const inlineVerified = this.verifyInlineMasterKeyProof(params.inlineMasterKeyProof, secret);

    if (this.env.multiDeviceProtectionEnforced && !deviceCheck.valid && !inlineVerified) {
      return {
        requiresMasterKeyApproval: true,
        approvalId: `apr_${crypto.randomBytes(12).toString('hex')}`,
        hasActiveMasterKey: true,
        message: 'تم التحقق من رمز PIN. بانتظار موافقة المفتاح الرئيسي للجهاز الأساسي.',
      };
    }

    const sessionId = `admin_${crypto.randomBytes(32).toString('hex')}`;
    const issuedAt = Date.now();
    const expiresAt = issuedAt + 5 * 24 * 60 * 60 * 1000;
    const sessionToken = this.createSignedSessionToken(sessionId, issuedAt, expiresAt, secret);
    const csrfToken = this.createCsrfToken(sessionId, secret);
    const refreshToken = this.createRefreshToken(sessionId, expiresAt, secret);

    this.activeSessions.set(sessionId, {
      sessionId,
      email: this.env.ownerEmail || 'owner@sandbox.local',
      owner: true,
      codeVerified: true,
      issuedAt,
      expiresAt,
      ip,
      refreshToken,
      trustedDeviceId: deviceCheck.deviceId,
    });

    return {
      requiresMasterKeyApproval: false,
      sessionId,
      sessionToken,
      csrfToken,
      refreshToken,
      trustedDeviceId: deviceCheck.deviceId,
    };
  }
}

/**
 * Isolated Express test adapter matching NIAPOLOR endpoints while explicitly fixing
 * the HTTP 500 error-swallowing bug so 503/409/403/401/429 codes propagate cleanly
 * with non-leaking public error payloads.
 */
export function createStage1ExpressApp(service: Stage1SecurityService): express.Express {
  const app = express();
  app.use(express.json());

  const handleRouteError = (err: unknown, res: Response, fallbackMessage: string) => {
    if (err instanceof HmacSecretNotConfiguredError || (err as { code?: string })?.code === 'HMAC_SECRET_NOT_CONFIGURED') {
      return res.status(503).json({
        success: false,
        code: 'HMAC_SECRET_NOT_CONFIGURED',
        error: 'تعذر تشغيل الوظائف الأمنية الحساسة: متغير البيئة ECHOX_SECURITY_HMAC_SECRET غير مضبوط أو أقصر من 32 بايت.',
      });
    }
    if (err instanceof Stage1SecurityError) {
      return res.status(err.statusCode).json({
        success: false,
        code: err.code,
        error: err.publicMessage,
      });
    }
    console.error('[Stage1Sandbox][ExpressError]', sanitizeStage1Error(err, 'Unexpected security route error'));
    return res.status(500).json({
      success: false,
      code: 'INTERNAL_SECURITY_ERROR',
      error: fallbackMessage,
    });
  };

  app.get('/api/security/systemStatus', async (req: Request, res: Response, next: NextFunction) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const cookies = parseCookieHeader(req.headers.cookie);
      const token = cookies.__session || (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7).trim() : '');
      const sessionCheck = await service.verifySessionToken(token);
      const st = await service.getSystemStatus();

      if (!sessionCheck.valid) {
        return res.json({
          argon2idEnabled: true,
          hashingAlgorithm: 'Argon2id (m=65536, t=3, p=4)',
          serverSideEnforced: true,
          hmacConfigured: st.hmacConfigured,
          securityReady: st.securityReady,
          accessCodeConfigured: st.storageHealthy,
          pinConfigured: st.storageHealthy,
        });
      }

      return res.json({
        argon2idEnabled: true,
        hashingAlgorithm: 'Argon2id (m=65536, t=3, p=4)',
        serverSideEnforced: true,
        hmacConfigured: st.hmacConfigured,
        securityReady: st.securityReady,
        storageHealthy: st.storageHealthy,
        storageKind: st.storageKind,
        ephemeralRejected: st.ephemeralRejected,
        durablePersistence: st.persistence.durable,
        provider: st.persistence.provider,
        cached: st.cached,
      });
    } catch (err) {
      return next(err);
    }
  });

  app.post('/api/security/verifyAccessCode', async (req: Request, res: Response) => {
    try {
      const ip = req.ip || '127.0.0.1';
      const { code } = req.body || {};
      const out = await service.verifyAccessCode(code, ip);
      return res.json({ success: true, gateToken: out.gateToken });
    } catch (err) {
      return handleRouteError(err, res, 'خطأ في معالجة فحص رمز الوصول.');
    }
  });

  app.post('/api/security/verifyPin', async (req: Request, res: Response) => {
    try {
      const ip = req.ip || '127.0.0.1';
      const cookies = parseCookieHeader(req.headers.cookie);
      const { pin, gateToken, reauthToken, trustedDeviceToken, inlineMasterKeyProof } = req.body || {};
      const out = await service.verifyPin({
        pin,
        gateToken,
        reauthToken,
        trustedDeviceToken: cookies.echox_trusted_device || trustedDeviceToken,
        inlineMasterKeyProof,
        ip,
      });

      if (out.requiresMasterKeyApproval) {
        return res.status(202).json({
          success: false,
          requiresMasterKeyApproval: true,
          approvalId: out.approvalId,
          hasActiveMasterKey: out.hasActiveMasterKey,
          message: out.message,
        });
      }

      const maxAgeSec = 5 * 24 * 3600;
      res.setHeader('Set-Cookie', [
        `__session=${out.sessionToken}; Path=/; HttpOnly; Max-Age=${maxAgeSec}; SameSite=Lax`,
        `echox_csrf=${out.csrfToken}; Path=/; Max-Age=${maxAgeSec}; SameSite=Lax`,
        `niapolor_refresh=${out.refreshToken}; Path=/; HttpOnly; Max-Age=${maxAgeSec}; SameSite=Lax`,
      ]);

      return res.json({
        success: true,
        sessionId: out.sessionId,
        sessionToken: out.sessionToken,
        csrfToken: out.csrfToken,
        trustedDeviceId: out.trustedDeviceId,
      });
    } catch (err) {
      return handleRouteError(err, res, 'خطأ أثناء التحقق من PIN.');
    }
  });

  app.get('/api/security/adminCheck', async (req: Request, res: Response) => {
    try {
      const cookies = parseCookieHeader(req.headers.cookie);
      const token = cookies.__session || (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7).trim() : '');
      const check = await service.verifySessionToken(token);
      if (!check.valid) {
        return res.status(401).json({ success: false, error: 'Unauthorized' });
      }
      return res.json({ success: true, sessionId: check.sessionId, email: check.email });
    } catch (err) {
      return handleRouteError(err, res, 'خطأ في التحقق من الجلسة.');
    }
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    return handleRouteError(err, res, 'Internal security error.');
  });

  return app;
}

export { getPersistenceStatus, isCloudPersistenceEnabled, isRenderRuntime, atomicWriteJsonSync };
