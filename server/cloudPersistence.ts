import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export type PersistenceProvider =
  | 'firestore'
  | 'upstash-redis'
  | 'persistent-disk'
  | 'local-atomic-disk'
  | 'ephemeral-vercel-disk'
  | 'ephemeral-railway-disk'
  | 'ephemeral-render-disk';

export type PersistenceDiagnosticCode =
  | 'OK'
  | 'UNVERIFIED'
  | 'MISSING_CREDENTIALS'
  | 'EMPTY_CREDENTIALS'
  | 'INVALID_JSON'
  | 'MISSING_SERVICE_ACCOUNT_FIELDS'
  | 'INVALID_PRIVATE_KEY'
  | 'PARTIAL_KEY_PAIR'
  | 'CREDENTIALS_FILE_NOT_FOUND'
  | 'CREDENTIALS_FILE_INVALID'
  | 'PROBE_FAILED'
  | 'UPSTASH_CONFIGURED'
  | 'DISK_CONFIGURED';

export interface PersistenceEnvFlags {
  saJsonSet: boolean;
  saBase64Set: boolean;
  clientEmailSet: boolean;
  privateKeySet: boolean;
  gacSet: boolean;
  projectIdSet: boolean;
  databaseIdSet: boolean;
  upstashSet: boolean;
  dataDirSet: boolean;
  detectedCredentialAliases?: string[];
  vitePrefixedSecretDetected?: boolean;
}

export interface PersistenceStatus {
  provider: PersistenceProvider;
  storageMode: string;
  cloudEnabled: boolean;
  cloudVerified: boolean | null;
  durable: boolean;
  isRender: boolean;
  isVercel?: boolean;
  isRailway?: boolean;
  isEphemeral?: boolean;
  dataDir: string;
  firestoreProjectId?: string;
  firestoreDatabaseId?: string;
  projectIdMismatch?: boolean;
  credentialSource?: 'env-json' | 'env-base64' | 'env-keypair' | 'file' | 'none';
  matchedEnvName?: string | null;
  diagnosticCode: PersistenceDiagnosticCode;
  envFlags: PersistenceEnvFlags;
  lastCloudWriteAt: string | null;
  lastCloudRoundtripVerifiedAt?: string | null;
  lastCloudError: string | null;
}

export interface FirestoreRoundtripResult {
  ok: boolean;
  writeOk: boolean;
  readOk: boolean;
  deleteOk: boolean;
  latencyMs: number;
  projectId?: string;
  databaseId?: string;
  verifiedAt?: string;
  error?: string;
}

export interface PersistResult {
  ok: boolean;
  durable: boolean;
  provider: PersistenceProvider;
  error?: string;
  conflict?: boolean;
  updateTime?: string;
}

interface ServiceAccountCreds {
  clientEmail: string;
  privateKey: string;
  projectId: string;
  tokenUri: string;
}

const DEFAULT_FIREBASE_PROJECT_ID = 'gen-lang-client-0499444627';
const DEFAULT_FIRESTORE_DATABASE_ID = 'ai-studio-echoxstore-9e1d54e8-7960-44b2-951a-524166c61a13';

const inflightSyncs = new Set<Promise<unknown>>();
let lastCloudWriteAt: string | null = null;
let lastCloudRoundtripVerifiedAt: string | null = null;
let lastCloudError: string | null = null;
let lastCloudVerified: boolean | null = null;

let cachedAccessToken: { token: string; expiresAtMs: number; cacheKey: string } | null = null;

function cleanEnvIdentifier(raw: string | undefined): string {
  if (!raw) return '';
  return unwrapOuterQuotes(stripBomAndZeroWidth(raw)).trim();
}

function readAppletFirebaseConfig(): {
  projectId: string;
  databaseId: string;
  explicitProjectId: string;
} {
  const explicitProjectId = cleanEnvIdentifier(
    process.env.FIREBASE_PROJECT_ID ||
      process.env.GOOGLE_CLOUD_PROJECT ||
      process.env.GCLOUD_PROJECT ||
      process.env.VITE_FIREBASE_PROJECT_ID ||
      process.env.project_id
  );
  let projectId = explicitProjectId;
  let databaseId = cleanEnvIdentifier(
    process.env.FIREBASE_FIRESTORE_DATABASE_ID ||
      process.env.FIRESTORE_DATABASE_ID ||
      process.env.FIREBASE_DATABASE_ID ||
      process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID
  );

  if (databaseId === 'G-LLXC1GEL75') {
    databaseId = DEFAULT_FIRESTORE_DATABASE_ID;
  }

  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      if (!projectId && typeof parsed.projectId === 'string') {
        projectId = cleanEnvIdentifier(parsed.projectId);
      }
      if (!databaseId && typeof parsed.firestoreDatabaseId === 'string') {
        databaseId = cleanEnvIdentifier(parsed.firestoreDatabaseId);
      }
    }
  } catch {
    // ignore invalid applet config file
  }

  if (databaseId === 'G-LLXC1GEL75') {
    databaseId = DEFAULT_FIRESTORE_DATABASE_ID;
  }

  return {
    projectId: projectId || DEFAULT_FIREBASE_PROJECT_ID,
    databaseId: databaseId || DEFAULT_FIRESTORE_DATABASE_ID,
    explicitProjectId,
  };
}

let cachedEnvCredsSignature = '';
let cachedEnvCredsResult: ServiceAccountCreds | null = null;
let cachedEnvCredsError: string | null = null;
let cachedEnvDiagnosticCode: PersistenceDiagnosticCode = 'MISSING_CREDENTIALS';
let cachedEnvCredentialSource: PersistenceStatus['credentialSource'] = 'none';
let cachedEnvMatchedName: string | null = null;
let cachedEnvProjectIdMismatch = false;

const SA_JSON_ENV_NAMES = [
  'FIREBASE_SERVICE_ACCOUNT_JSON',
  'FIREBASE_ADMIN_SDK',
  'FIREBASE_SERVICE_ACCOUNT',
  'FIREBASE_SERVICE_ACCOUNT_KEY',
  'FIREBASE_ADMIN_CREDENTIALS',
  'GOOGLE_SERVICE_ACCOUNT_JSON',
  'GCP_SERVICE_ACCOUNT_JSON',
  'FIREBASE_CREDENTIALS',
  'FIREBASE_CREDENTIALS_JSON',
  'FIREBASE_SA_JSON',
  'SERVICE_ACCOUNT_JSON',
] as const;

const SA_BASE64_ENV_NAMES = [
  'FIREBASE_SERVICE_ACCOUNT_BASE64',
  'FIREBASE_SERVICE_ACCOUNT_KEY_BASE64',
  'FIREBASE_SERVICE_ACCOUNT_B64',
  'GOOGLE_SERVICE_ACCOUNT_BASE64',
  'GCP_SERVICE_ACCOUNT_BASE64',
  'FIREBASE_ADMIN_CREDENTIALS_BASE64',
] as const;

const SA_CLIENT_EMAIL_ENV_NAMES = [
  'FIREBASE_CLIENT_EMAIL',
  'GOOGLE_CLIENT_EMAIL',
  'FIREBASE_ADMIN_CLIENT_EMAIL',
  'client_email',
] as const;

const SA_PRIVATE_KEY_ENV_NAMES = [
  'FIREBASE_PRIVATE_KEY',
  'GOOGLE_PRIVATE_KEY',
  'FIREBASE_ADMIN_PRIVATE_KEY',
  'private_key',
] as const;

const SA_TOKEN_URI_ENV_NAMES = ['FIREBASE_TOKEN_URI', 'GOOGLE_TOKEN_URI', 'token_uri'] as const;

const FORBIDDEN_PUBLIC_SECRET_ENV_NAMES = [
  'VITE_FIREBASE_SERVICE_ACCOUNT_JSON',
  'VITE_FIREBASE_SERVICE_ACCOUNT',
  'VITE_FIREBASE_SERVICE_ACCOUNT_BASE64',
  'VITE_FIREBASE_PRIVATE_KEY',
  'NEXT_PUBLIC_FIREBASE_SERVICE_ACCOUNT_JSON',
  'NEXT_PUBLIC_FIREBASE_PRIVATE_KEY',
] as const;

function findEnvKeyMatch(targetName: string): { key: string | null; value: string | undefined } {
  if (Object.prototype.hasOwnProperty.call(process.env, targetName)) {
    return { key: targetName, value: process.env[targetName] };
  }
  const targetUpper = targetName.toUpperCase();
  for (const actualKey of Object.keys(process.env)) {
    if (actualKey.trim().toUpperCase() === targetUpper) {
      return { key: actualKey, value: process.env[actualKey] };
    }
  }
  return { key: null, value: undefined };
}

function pickFirstEnvValue(names: readonly string[]): { name: string | null; value: string; anyDefined: boolean } {
  let anyDefined = false;
  for (const name of names) {
    const match = findEnvKeyMatch(name);
    if (match.key !== null && match.value !== undefined) {
      anyDefined = true;
      if (match.value.trim().length > 0) {
        return { name, value: match.value, anyDefined: true };
      }
    }
  }
  return { name: null, value: '', anyDefined };
}

function getPresentCredentialAliasNames(): string[] {
  const present: string[] = [];
  for (const name of [
    ...SA_JSON_ENV_NAMES,
    ...SA_BASE64_ENV_NAMES,
    ...SA_CLIENT_EMAIL_ENV_NAMES,
    ...SA_PRIVATE_KEY_ENV_NAMES,
    ...SA_TOKEN_URI_ENV_NAMES,
    'GOOGLE_APPLICATION_CREDENTIALS',
  ]) {
    const match = findEnvKeyMatch(name);
    if (typeof match.value === 'string' && match.value.trim().length > 0) {
      present.push(name);
    }
  }
  return present;
}

function hasForbiddenPublicSecretEnv(): boolean {
  return FORBIDDEN_PUBLIC_SECRET_ENV_NAMES.some((name) => {
    const match = findEnvKeyMatch(name);
    return typeof match.value === 'string' && match.value.trim().length > 0;
  });
}

function stripBomAndZeroWidth(input: string): string {
  return input
    .replace(/^\uFEFF/, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u2028\u2029]/g, '\n')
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
      // Only unwrap outer quotes if inner looks like JSON, key=val, or base64 (or double-encoded JSON string)
      const inner = current.slice(1, -1).trim();
      if (current.startsWith('"') && inner.startsWith('{\\"')) {
        // Double-encoded JSON string will be parsed cleanly by JSON.parse directly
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

function stripMarkdownCodeFence(raw: string): string {
  const m = raw.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return m ? m[1].trim() : raw.trim();
}

function unescapeNewlinesOutsideJsonStrings(raw: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next === 'n' || next === 'r' || next === 't') {
        out += next === 'n' ? '\n' : next === 'r' ? '' : '\t';
        i++;
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function tryParseJsonObject(raw: string): Record<string, unknown> | null {
  const attempts: string[] = [];
  const trimmed = stripMarkdownCodeFence(raw);
  if (!trimmed) return null;

  attempts.push(trimmed);

  // Repair smart curly quotes pasted from mobile / rich-text notes
  const normalizedQuotes = trimmed
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'");
  if (normalizedQuotes !== trimmed) {
    attempts.push(normalizedQuotes);
  }

  // Handle escaped JSON snippet (e.g. {\"type\":\"service_account\",...})
  if (trimmed.includes('\\"')) {
    const unescaped = trimmed
      .replace(/\\"/g, '"')
      .replace(/\\\\n/g, '\\n');
    attempts.push(unescaped);
    if (unescaped.includes('\\n')) {
      attempts.push(unescapeNewlinesOutsideJsonStrings(unescaped));
    }
  }

  // Handle single-line paste where structural newlines outside JSON strings were escaped as \n
  if (trimmed.startsWith('{') && (trimmed.includes('\\n') || trimmed.includes('\\r') || trimmed.includes('\\t'))) {
    attempts.push(unescapeNewlinesOutsideJsonStrings(trimmed));
  }

  // Handle multi-line JSON pasted with literal raw newlines inside string values
  if (trimmed.startsWith('{') && /[\r\n]/.test(trimmed)) {
    attempts.push(escapeLiteralNewlinesInsideJsonStrings(trimmed));
  }

  for (const candidate of attempts) {
    try {
      let parsed: unknown = JSON.parse(candidate);
      // Handle double-encoded JSON string: "\"{\\\"type\\\":...}\""
      if (typeof parsed === 'string') {
        const inner = parsed.trim();
        if (inner.startsWith('{')) {
          parsed = JSON.parse(inner);
        }
      }
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // try next repair strategy
    }
  }
  return null;
}

function tryDecodeBase64JsonObject(raw: string): Record<string, unknown> | null {
  const withoutDataUri = raw.replace(/^data:[^;]+;base64,/i, '').trim();
  const compact = withoutDataUri.replace(/\s+/g, '');
  // Must strictly look like Base64 / Base64URL and never plain JSON starting with quotes/braces
  if (!compact || compact.length < 24 || !/^[A-Za-z0-9+/_=-]+$/.test(compact)) {
    return null;
  }
  try {
    const standardB64 = compact.replace(/-/g, '+').replace(/_/g, '/');
    const decoded = Buffer.from(standardB64, 'base64').toString('utf-8');
    // Reject binary corruption (replacement characters \uFFFD)
    if (!decoded || decoded.includes('\uFFFD')) {
      return null;
    }
    const cleanDecoded = stripBomAndZeroWidth(decoded);
    if (!cleanDecoded.startsWith('{')) {
      return null;
    }
    return tryParseJsonObject(cleanDecoded);
  } catch {
    return null;
  }
}

function normalizePrivateKeyPem(rawKey: string): string | null {
  let key = stripBomAndZeroWidth(rawKey);
  key = unwrapOuterQuotes(key);
  if (!key) return null;

  // Support Base64-encoded PEM if user encoded only FIREBASE_PRIVATE_KEY
  if (!key.includes('BEGIN ') && /^[A-Za-z0-9+/_=\s-]+$/.test(key) && key.length > 64) {
    try {
      const decoded = Buffer.from(key.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf-8');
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

  // Re-wrap flattened PEM headers if spaces replaced newlines
  const pemMatch = key.match(
    /^(-----BEGIN [A-Z0-9 ]+-----)([\s\S]+)(-----END [A-Z0-9 ]+-----)$/
  );
  if (pemMatch) {
    const header = pemMatch[1];
    const body = pemMatch[2].replace(/\s+/g, '');
    const footer = pemMatch[3];
    const wrappedBody = body.match(/.{1,64}/g)?.join('\n') || body;
    key = `${header}\n${wrappedBody}\n${footer}\n`;
  }

  try {
    crypto.createPrivateKey({ key, format: 'pem' });
    return key;
  } catch {
    return null;
  }
}

function sanitizeSafeErrorMessage(err: unknown, prefix: string): string {
  const raw = (err as Error)?.message || String(err || '');
  // Never leak private keys, bearer tokens, or email fragments into UI/logs
  const cleaned = raw
    .replace(/-----BEGIN[\s\S]*?-----END[^-\n]*-----/g, '[REDACTED_PEM]')
    .replace(/ya29\.[A-Za-z0-9\-_]+/g, '[REDACTED_TOKEN]')
    .replace(/[A-Za-z0-9+/]{40,}={0,2}/g, '[REDACTED_B64]')
    .slice(0, 180);
  return `${prefix}: ${cleaned}`;
}

function readEnvFlags(): PersistenceEnvFlags {
  const hasRaw = (v: string | undefined) => typeof v === 'string' && v.trim().length > 0;
  const jsonHit = pickFirstEnvValue(SA_JSON_ENV_NAMES);
  const b64Hit = pickFirstEnvValue(SA_BASE64_ENV_NAMES);
  const emailHit = pickFirstEnvValue(SA_CLIENT_EMAIL_ENV_NAMES);
  const keyHit = pickFirstEnvValue(SA_PRIVATE_KEY_ENV_NAMES);
  const detectedCredentialAliases = getPresentCredentialAliasNames();
  const vitePrefixedSecretDetected = hasForbiddenPublicSecretEnv();
  return {
    saJsonSet: Boolean(jsonHit.name),
    saBase64Set: Boolean(b64Hit.name),
    clientEmailSet: Boolean(emailHit.name),
    privateKeySet: Boolean(keyHit.name),
    gacSet: Boolean((findEnvKeyMatch('GOOGLE_APPLICATION_CREDENTIALS').value ?? '').trim()),
    projectIdSet: hasRaw(
      process.env.FIREBASE_PROJECT_ID ||
        process.env.GOOGLE_CLOUD_PROJECT ||
        process.env.GCLOUD_PROJECT ||
        process.env.VITE_FIREBASE_PROJECT_ID
    ),
    databaseIdSet: hasRaw(
      process.env.FIREBASE_FIRESTORE_DATABASE_ID ||
        process.env.FIRESTORE_DATABASE_ID ||
        process.env.FIREBASE_DATABASE_ID ||
        process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID
    ),
    upstashSet: isUpstashEnabled(),
    dataDirSet: hasRaw(process.env.DATA_DIR),
    ...(detectedCredentialAliases.length > 0 ? { detectedCredentialAliases } : {}),
    ...(vitePrefixedSecretDetected ? { vitePrefixedSecretDetected: true } : {}),
  };
}

function resolveCandidateCredentialFile(rawPath: string): string | null {
  const cleaned = unwrapOuterQuotes(stripBomAndZeroWidth(rawPath)).trim();
  if (!cleaned) return null;
  // Direct absolute or relative path
  if (fs.existsSync(cleaned) && fs.statSync(cleaned).isFile()) {
    return cleaned;
  }
  // Render Secret Files are mounted under /etc/secrets/<filename>
  if (!cleaned.includes('/') && !cleaned.includes('\\')) {
    const renderSecretPath = path.join('/etc/secrets', cleaned);
    if (fs.existsSync(renderSecretPath) && fs.statSync(renderSecretPath).isFile()) {
      return renderSecretPath;
    }
  }
  return null;
}

function validateParsedServiceAccountObject(
  parsed: Record<string, unknown>,
  fallbackProject: string,
  explicitProjectId: string,
  sourceLabel: string
):
  | { ok: true; creds: ServiceAccountCreds; projectMismatch: boolean }
  | { ok: false; code: PersistenceDiagnosticCode; message: string } {
  const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
  const rawPrivateKey = typeof parsed.private_key === 'string' ? parsed.private_key : '';
  if (!clientEmail || !clientEmail.includes('@') || !rawPrivateKey) {
    return {
      ok: false,
      code: 'MISSING_SERVICE_ACCOUNT_FIELDS',
      message: `${sourceLabel} يفتقد حقول الخدمة المطلوبة (client_email أو private_key). تأكد أنه ملف Service Account وليس إعدادات Web App.`,
    };
  }
  const normalizedKey = normalizePrivateKeyPem(rawPrivateKey);
  if (!normalizedKey) {
    return {
      ok: false,
      code: 'INVALID_PRIVATE_KEY',
      message: `حقل private_key داخل ${sourceLabel} غير صالح أو مبتور. أعد نسخ ملف JSON الأصلي كاملاً من Firebase Console.`,
    };
  }
  const saProjectId = typeof parsed.project_id === 'string' ? parsed.project_id.trim() : '';
  const projectMismatch = Boolean(explicitProjectId && saProjectId && saProjectId !== explicitProjectId);
  return {
    ok: true,
    projectMismatch,
    creds: {
      clientEmail,
      privateKey: normalizedKey,
      // Prefer explicit FIREBASE_PROJECT_ID when set so cross-project IAM service accounts target the configured database
      projectId: explicitProjectId || saProjectId || fallbackProject,
      tokenUri:
        (typeof parsed.token_uri === 'string' && parsed.token_uri.trim()) ||
        'https://oauth2.googleapis.com/token',
    },
  };
}

function parseServiceAccountFromEnv(): ServiceAccountCreds | null {
  const { projectId: fallbackProject, databaseId, explicitProjectId } = readAppletFirebaseConfig();
  const jsonHit = pickFirstEnvValue(SA_JSON_ENV_NAMES);
  const b64Hit = pickFirstEnvValue(SA_BASE64_ENV_NAMES);
  const emailHit = pickFirstEnvValue(SA_CLIENT_EMAIL_ENV_NAMES);
  const keyHit = pickFirstEnvValue(SA_PRIVATE_KEY_ENV_NAMES);
  const tokenUriHit = pickFirstEnvValue(SA_TOKEN_URI_ENV_NAMES);
  const rawJsonEnvInput = jsonHit.value;
  const rawB64EnvInput = b64Hit.value;
  const rawEmailInput = emailHit.value;
  const rawKeyInput = keyHit.value;
  const rawTokenUriInput = tokenUriHit.value;
  const rawCredPath = findEnvKeyMatch('GOOGLE_APPLICATION_CREDENTIALS').value ?? '';
  const hasAnyJsonVarDefined = jsonHit.anyDefined || b64Hit.anyDefined;

  const signature = `${fallbackProject}|${explicitProjectId}|${databaseId}|${jsonHit.name ?? ''}:${rawJsonEnvInput}|${b64Hit.name ?? ''}:${rawB64EnvInput}|${emailHit.name ?? ''}:${rawEmailInput}|${keyHit.name ?? ''}:${rawKeyInput}|${tokenUriHit.name ?? ''}:${rawTokenUriInput}|${rawCredPath}|${hasAnyJsonVarDefined}|${process.env.ECHOX_SECRETS_DIR ?? ''}`;
  if (signature === cachedEnvCredsSignature) {
    if (cachedEnvCredsError && !lastCloudError) {
      lastCloudError = cachedEnvCredsError;
    }
    return cachedEnvCredsResult;
  }

  cachedEnvCredsSignature = signature;
  cachedEnvCredsResult = null;
  cachedEnvCredsError = null;
  cachedEnvDiagnosticCode = 'MISSING_CREDENTIALS';
  cachedEnvCredentialSource = 'none';
  cachedEnvMatchedName = null;
  cachedEnvProjectIdMismatch = false;
  lastCloudVerified = null;

  const setParseFailure = (code: PersistenceDiagnosticCode, safeMsg: string) => {
    cachedEnvDiagnosticCode = code;
    cachedEnvCredsError = safeMsg;
    lastCloudError = safeMsg;
  };

  // 1. Primary: FIREBASE_SERVICE_ACCOUNT_JSON (and compatible server-only aliases)
  const jsonVarLabel = jsonHit.name || 'FIREBASE_SERVICE_ACCOUNT_JSON';
  const rawJsonStripped = stripMarkdownCodeFence(stripBomAndZeroWidth(rawJsonEnvInput));
  let rawJsonEnv = unwrapOuterQuotes(rawJsonStripped);
  if (rawJsonEnv) {
    // Strip accidental "VAR_NAME=" prefix if copied from .env (even when wrapped in quotes)
    rawJsonEnv = rawJsonEnv.replace(new RegExp(`^(?:export\\s+)?${jsonVarLabel}\\s*=\\s*`, 'i'), '').trim();
    rawJsonEnv = rawJsonEnv.replace(/^(?:export\s+)?FIREBASE_SERVICE_ACCOUNT_JSON\s*=\s*/i, '').trim();
    rawJsonEnv = unwrapOuterQuotes(stripMarkdownCodeFence(rawJsonEnv));

    // Support passing a Secret File path (e.g. /etc/secrets/firebase-service-account.json)
    const looksLikeJsonFilePath =
      !rawJsonEnv.startsWith('{') &&
      !rawJsonEnv.startsWith('"{\\"') &&
      !rawJsonEnv.startsWith('```') &&
      !rawJsonEnv.includes('\n') &&
      /\.json$/i.test(rawJsonEnv);
    const fileCandidate =
      !rawJsonEnv.startsWith('{') && (rawJsonEnv.includes('/') || /\.json$/i.test(rawJsonEnv))
        ? resolveCandidateCredentialFile(rawJsonEnv)
        : null;

    let parsed: Record<string, unknown> | null = null;
    let source: PersistenceStatus['credentialSource'] = 'env-json';
    if (fileCandidate) {
      source = 'file';
      try {
        parsed = tryParseJsonObject(fs.readFileSync(fileCandidate, 'utf-8'));
      } catch {
        parsed = null;
      }
    } else if (looksLikeJsonFilePath) {
      setParseFailure(
        'CREDENTIALS_FILE_NOT_FOUND',
        `${jsonVarLabel} يحتوي على اسم أو مسار ملف JSON غير موجود على الخادم. في Vercel/Railway الصق محتوى ملف Service Account JSON كاملاً (وليس اسم الملف) أو استخدم FIREBASE_SERVICE_ACCOUNT_BASE64.`
      );
    } else if (rawJsonEnv.startsWith('{') || rawJsonEnv.startsWith('"{\\"') || rawJsonEnv.startsWith('```')) {
      parsed = tryParseJsonObject(rawJsonEnv);
    } else {
      parsed = tryDecodeBase64JsonObject(rawJsonEnv) || tryParseJsonObject(rawJsonEnv);
      if (parsed && !rawJsonEnv.trimStart().startsWith('{')) {
        source = 'env-base64';
      }
    }

    if (!parsed && !looksLikeJsonFilePath) {
      setParseFailure(
        fileCandidate ? 'CREDENTIALS_FILE_INVALID' : 'INVALID_JSON',
        `${jsonVarLabel} غير صالح: تأكد من لصق محتوى ملف Service Account JSON كاملاً في Vercel/Railway/Render (وليس اسم الملف أو سطراً مبتوراً) أو استخدم FIREBASE_SERVICE_ACCOUNT_BASE64.`
      );
    } else if (parsed) {
      const validated = validateParsedServiceAccountObject(
        parsed,
        fallbackProject,
        explicitProjectId,
        jsonVarLabel
      );
      if (!validated.ok) {
        setParseFailure(validated.code, validated.message);
      } else {
        cachedEnvCredsResult = validated.creds;
        cachedEnvDiagnosticCode = 'OK';
        cachedEnvCredentialSource = source;
        cachedEnvMatchedName = jsonVarLabel;
        cachedEnvProjectIdMismatch = validated.projectMismatch;
        if (lastCloudError && /FIREBASE_SERVICE_ACCOUNT|GOOGLE_SERVICE_ACCOUNT|GCP_SERVICE_ACCOUNT|FIREBASE_PRIVATE_KEY|GOOGLE_APPLICATION_CREDENTIALS/.test(lastCloudError)) {
          lastCloudError = null;
        }
        return validated.creds;
      }
    }
  } else if (rawJsonStripped.length > 0) {
    // Contained only quotes (e.g. "" or '')
    setParseFailure(
      'EMPTY_CREDENTIALS',
      `${jsonVarLabel} يحتوي على قيمة فارغة أو علامات اقتباس فقط.`
    );
  }

  // 2. Base64 companion var: FIREBASE_SERVICE_ACCOUNT_BASE64 (and compatible server-only aliases)
  const b64VarLabel = b64Hit.name || 'FIREBASE_SERVICE_ACCOUNT_BASE64';
  let rawB64Env = unwrapOuterQuotes(stripMarkdownCodeFence(stripBomAndZeroWidth(rawB64EnvInput)));
  if (rawB64Env) {
    rawB64Env = rawB64Env.replace(new RegExp(`^(?:export\\s+)?${b64VarLabel}\\s*=\\s*`, 'i'), '').trim();
    rawB64Env = rawB64Env.replace(/^(?:export\\s+)?FIREBASE_SERVICE_ACCOUNT_BASE64\s*=\s*/i, '').trim();
    rawB64Env = unwrapOuterQuotes(stripMarkdownCodeFence(rawB64Env));
    const parsed = tryDecodeBase64JsonObject(rawB64Env) || tryParseJsonObject(rawB64Env);
    if (!parsed) {
      setParseFailure(
        'INVALID_JSON',
        `${b64VarLabel} غير صالح: تعذر فك ترميز Base64 إلى ملف Service Account JSON.`
      );
    } else {
      const validated = validateParsedServiceAccountObject(
        parsed,
        fallbackProject,
        explicitProjectId,
        b64VarLabel
      );
      if (!validated.ok) {
        setParseFailure(validated.code, validated.message);
      } else {
        cachedEnvCredsResult = validated.creds;
        cachedEnvDiagnosticCode = 'OK';
        cachedEnvCredentialSource = 'env-base64';
        cachedEnvMatchedName = b64VarLabel;
        cachedEnvProjectIdMismatch = validated.projectMismatch;
        lastCloudError = null;
        return validated.creds;
      }
    }
  }

  // 3. Split pair: FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY (and compatible server-only aliases)
  const clientEmail = unwrapOuterQuotes(stripBomAndZeroWidth(rawEmailInput));
  const rawPrivateKey = stripBomAndZeroWidth(rawKeyInput);
  if (clientEmail && rawPrivateKey) {
    const normalizedKey = normalizePrivateKeyPem(rawPrivateKey);
    if (!normalizedKey) {
      setParseFailure(
        'INVALID_PRIVATE_KEY',
        `${keyHit.name || 'FIREBASE_PRIVATE_KEY'} غير صالح أو مبتور (تأكد من تضمين BEGIN/END PRIVATE KEY كاملاً).`
      );
    } else {
      const candidateTokenUri = unwrapOuterQuotes(stripBomAndZeroWidth(rawTokenUriInput)).trim();
      const safeTokenUri =
        candidateTokenUri && /^https:\/\//i.test(candidateTokenUri)
          ? candidateTokenUri
          : 'https://oauth2.googleapis.com/token';
      const creds: ServiceAccountCreds = {
        clientEmail,
        privateKey: normalizedKey,
        projectId: fallbackProject,
        tokenUri: safeTokenUri,
      };
      cachedEnvCredsResult = creds;
      cachedEnvDiagnosticCode = 'OK';
      cachedEnvCredentialSource = 'env-keypair';
      cachedEnvMatchedName = `${emailHit.name || 'FIREBASE_CLIENT_EMAIL'}+${keyHit.name || 'FIREBASE_PRIVATE_KEY'}`;
      lastCloudError = null;
      return creds;
    }
  } else if ((clientEmail && !rawPrivateKey) || (!clientEmail && rawPrivateKey)) {
    setParseFailure(
      'PARTIAL_KEY_PAIR',
      'إعداد غير مكتمل: تم ضبط أحد المتغيرين (FIREBASE_CLIENT_EMAIL أو FIREBASE_PRIVATE_KEY) فقط بدون الآخر.'
    );
  }

  // 4. Credentials file path OR inline JSON/Base64: GOOGLE_APPLICATION_CREDENTIALS
  const gacMatch = findEnvKeyMatch('GOOGLE_APPLICATION_CREDENTIALS');
  const credPathRaw = unwrapOuterQuotes(stripBomAndZeroWidth(gacMatch.value ?? '')).trim();
  if (credPathRaw) {
    const resolvedPath = resolveCandidateCredentialFile(credPathRaw);
    const inlineParsed = !resolvedPath
      ? (credPathRaw.startsWith('{') || credPathRaw.startsWith('"{\\"') || credPathRaw.startsWith('```')
          ? tryParseJsonObject(credPathRaw)
          : !/\.json$/i.test(credPathRaw) && !credPathRaw.includes('/')
          ? tryDecodeBase64JsonObject(credPathRaw)
          : null)
      : null;

    if (inlineParsed) {
      const validated = validateParsedServiceAccountObject(
        inlineParsed,
        fallbackProject,
        explicitProjectId,
        'GOOGLE_APPLICATION_CREDENTIALS'
      );
      if (!validated.ok) {
        setParseFailure(validated.code, validated.message);
      } else {
        cachedEnvCredsResult = validated.creds;
        cachedEnvDiagnosticCode = 'OK';
        cachedEnvCredentialSource = credPathRaw.startsWith('{') ? 'env-json' : 'env-base64';
        cachedEnvMatchedName = 'GOOGLE_APPLICATION_CREDENTIALS';
        cachedEnvProjectIdMismatch = validated.projectMismatch;
        lastCloudError = null;
        return validated.creds;
      }
    } else if (!resolvedPath) {
      setParseFailure(
        'CREDENTIALS_FILE_NOT_FOUND',
        'ملف GOOGLE_APPLICATION_CREDENTIALS غير موجود على الخادم. في Vercel الصق محتوى ملف Service Account JSON كاملاً داخل FIREBASE_SERVICE_ACCOUNT_JSON أو استخدم FIREBASE_SERVICE_ACCOUNT_BASE64.'
      );
    } else {
      try {
        const parsed = tryParseJsonObject(fs.readFileSync(resolvedPath, 'utf-8'));
        if (!parsed) {
          setParseFailure(
            'CREDENTIALS_FILE_INVALID',
            'ملف GOOGLE_APPLICATION_CREDENTIALS لا يحتوي على JSON صالح.'
          );
        } else {
          const validated = validateParsedServiceAccountObject(
            parsed,
            fallbackProject,
            explicitProjectId,
            'GOOGLE_APPLICATION_CREDENTIALS'
          );
          if (!validated.ok) {
            setParseFailure(validated.code, validated.message);
          } else {
            cachedEnvCredsResult = validated.creds;
            cachedEnvDiagnosticCode = 'OK';
            cachedEnvCredentialSource = 'file';
            cachedEnvMatchedName = 'GOOGLE_APPLICATION_CREDENTIALS';
            cachedEnvProjectIdMismatch = validated.projectMismatch;
            lastCloudError = null;
            return validated.creds;
          }
        }
      } catch {
        setParseFailure(
          'CREDENTIALS_FILE_INVALID',
          'تعذر قراءة ملف GOOGLE_APPLICATION_CREDENTIALS على الخادم.'
        );
      }
    }
  }

  // 5. Dedicated platform Secret Files mount fallback (e.g. Render /etc/secrets/<service-account>.json)
  if (!rawJsonEnv && !rawB64Env && !clientEmail && !rawPrivateKey && !credPathRaw) {
    const secretsDir = (process.env.ECHOX_SECRETS_DIR || '/etc/secrets').trim();
    const targetProject = explicitProjectId || fallbackProject;
    try {
      if (secretsDir && fs.existsSync(secretsDir) && fs.statSync(secretsDir).isDirectory()) {
        const entries = fs
          .readdirSync(secretsDir)
          .filter((name) => !name.startsWith('.'))
          .sort((a, b) => {
            const aJson = a.toLowerCase().endsWith('.json') ? 0 : 1;
            const bJson = b.toLowerCase().endsWith('.json') ? 0 : 1;
            return aJson !== bJson ? aJson - bJson : a.localeCompare(b);
          });
        let firstFallback: { creds: ServiceAccountCreds; projectMismatch: boolean } | null = null;
        for (const filename of entries) {
          const candidatePath = path.join(secretsDir, filename);
          const stat = fs.statSync(candidatePath);
          if (!stat.isFile() || stat.size === 0 || stat.size > 65536) continue;
          const rawContent = fs.readFileSync(candidatePath, 'utf-8');
          if (!filename.toLowerCase().endsWith('.json') && !rawContent.trimStart().startsWith('{')) {
            continue;
          }
          const parsed = tryParseJsonObject(rawContent);
          if (!parsed || parsed.type !== 'service_account') continue;
          const validated = validateParsedServiceAccountObject(
            parsed,
            fallbackProject,
            explicitProjectId,
            'Render Secret File'
          );
          if (!validated.ok) continue;
          const saProj = typeof parsed.project_id === 'string' ? parsed.project_id.trim() : '';
          if (saProj && targetProject && saProj === targetProject) {
            cachedEnvCredsResult = validated.creds;
            cachedEnvDiagnosticCode = 'OK';
            cachedEnvCredentialSource = 'file';
            cachedEnvProjectIdMismatch = validated.projectMismatch;
            lastCloudError = null;
            return validated.creds;
          }
          if (!firstFallback) {
            firstFallback = { creds: validated.creds, projectMismatch: validated.projectMismatch };
          }
        }
        if (firstFallback) {
          cachedEnvCredsResult = firstFallback.creds;
          cachedEnvDiagnosticCode = 'OK';
          cachedEnvCredentialSource = 'file';
          cachedEnvProjectIdMismatch = firstFallback.projectMismatch;
          lastCloudError = null;
          return firstFallback.creds;
        }
      }
    } catch {
      // Ignore unreadable secrets directory and keep Fail-Closed status
    }
  }

  if (cachedEnvDiagnosticCode === 'MISSING_CREDENTIALS' && hasAnyJsonVarDefined && !rawJsonStripped && !rawB64Env) {
    cachedEnvDiagnosticCode = 'EMPTY_CREDENTIALS';
  }

  return null;
}

function resolveConfiguredPersistentDataDir(): string {
  const explicit = (process.env.DATA_DIR || '').trim();
  if (explicit) return explicit;
  const railwayVol = (process.env.RAILWAY_VOLUME_MOUNT_PATH || '').trim();
  if (railwayVol) return railwayVol;
  return '';
}

export function getDataDir(): string {
  const configured = resolveConfiguredPersistentDataDir();
  const isServerlessEphemeral = Boolean(
    process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME
  );
  const preferredDir = configured
    ? path.resolve(configured)
    : isServerlessEphemeral
    ? '/tmp/echox_data'
    : process.cwd();
  try {
    if (!fs.existsSync(preferredDir)) {
      fs.mkdirSync(preferredDir, { recursive: true });
    }
    return preferredDir;
  } catch {
    const fallbackDir = '/tmp/echox_data';
    try {
      if (!fs.existsSync(fallbackDir)) {
        fs.mkdirSync(fallbackDir, { recursive: true });
      }
    } catch {
      // Ignore if even /tmp cannot be created in a restricted environment
    }
    return fallbackDir;
  }
}

export function getDataFilePath(filename: string): string {
  return path.join(getDataDir(), filename);
}

export function atomicWriteJsonSync(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf-8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

function isUpstashEnabled(): boolean {
  const url = (process.env.UPSTASH_REDIS_REST_URL || '').trim();
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  return Boolean(/^https?:\/\//i.test(url) && token.length > 0);
}

function isFirestoreServiceAccountEnabled(): boolean {
  return parseServiceAccountFromEnv() !== null;
}

export function isCloudPersistenceEnabled(): boolean {
  return isFirestoreServiceAccountEnabled() || isUpstashEnabled();
}

export function isRailwayRuntime(): boolean {
  return Boolean(
    process.env.RAILWAY_ENVIRONMENT ||
      process.env.RAILWAY_ENVIRONMENT_NAME ||
      process.env.RAILWAY_PROJECT_ID ||
      process.env.RAILWAY_SERVICE_ID ||
      process.env.RAILWAY_DEPLOYMENT_ID ||
      process.env.RAILWAY_REPLICA_ID ||
      process.env.RAILWAY_STATIC_URL
  );
}

export function isVercelRuntime(): boolean {
  return Boolean(
    process.env.VERCEL || process.env.VERCEL_ENV || process.env.VERCEL_URL
  );
}

export interface HostingRuntimeInfo {
  platform: 'vercel' | 'railway' | 'render' | 'local';
  role: 'primary' | 'secondary' | 'standalone';
  instanceId: string;
  region?: string;
}

export function getHostingRuntimeInfo(): HostingRuntimeInfo {
  if (isVercelRuntime()) {
    return {
      platform: 'vercel',
      role: 'primary',
      instanceId: (process.env.VERCEL_DEPLOYMENT_ID || process.env.VERCEL_URL || `vercel-${process.pid}`).slice(0, 64),
      ...(process.env.VERCEL_REGION ? { region: process.env.VERCEL_REGION } : {}),
    };
  }
  if (isRailwayRuntime()) {
    return {
      platform: 'railway',
      role: 'secondary',
      instanceId: (process.env.RAILWAY_REPLICA_ID || process.env.RAILWAY_DEPLOYMENT_ID || `railway-${process.pid}`).slice(0, 64),
      ...(process.env.RAILWAY_REGION ? { region: process.env.RAILWAY_REGION } : {}),
    };
  }
  if (process.env.RENDER === 'true' || process.env.RENDER_SERVICE_ID || process.env.RENDER_INSTANCE_ID) {
    return {
      platform: 'render',
      role: 'secondary',
      instanceId: (process.env.RENDER_INSTANCE_ID || process.env.RENDER_SERVICE_ID || `render-${process.pid}`).slice(0, 64),
    };
  }
  return {
    platform: 'local',
    role: 'standalone',
    instanceId: `local-${process.pid}`,
  };
}

export function isRenderRuntime(): boolean {
  return Boolean(
    process.env.RENDER === 'true' ||
      process.env.RENDER_SERVICE_ID ||
      process.env.RENDER_INSTANCE_ID
  );
}

export function isEphemeralCloudRuntime(): boolean {
  return Boolean(
    isRenderRuntime() ||
      isRailwayRuntime() ||
      isVercelRuntime() ||
      process.env.FLY_APP_NAME ||
      process.env.AWS_LAMBDA_FUNCTION_NAME
  );
}

export function getPersistenceStatus(): PersistenceStatus {
  const hasDataDir = Boolean(resolveConfiguredPersistentDataDir());
  const isRender = isRenderRuntime();
  const isVercel = isVercelRuntime();
  const isRailway = isRailwayRuntime();
  const isEphemeral = isEphemeralCloudRuntime();
  const { projectId, databaseId } = readAppletFirebaseConfig();
  const serviceAccount = parseServiceAccountFromEnv();
  const envFlags = readEnvFlags();

  if (serviceAccount) {
    const verified = lastCloudVerified === true;
    const diag: PersistenceDiagnosticCode =
      lastCloudVerified === true
        ? 'OK'
        : lastCloudVerified === false
        ? 'PROBE_FAILED'
        : 'UNVERIFIED';
    return {
      provider: 'firestore',
      storageMode: 'firestore+local-atomic',
      cloudEnabled: true,
      cloudVerified: lastCloudVerified,
      durable: verified,
      isRender,
      isVercel,
      isRailway,
      isEphemeral,
      dataDir: getDataDir(),
      firestoreProjectId: serviceAccount.projectId || projectId,
      firestoreDatabaseId: databaseId,
      ...(cachedEnvProjectIdMismatch ? { projectIdMismatch: true } : {}),
      credentialSource: cachedEnvCredentialSource,
      matchedEnvName: cachedEnvMatchedName,
      diagnosticCode: diag,
      envFlags,
      lastCloudWriteAt,
      lastCloudRoundtripVerifiedAt,
      lastCloudError,
    };
  }

  if (isUpstashEnabled()) {
    return {
      provider: 'upstash-redis',
      storageMode: 'upstash-redis+local-atomic',
      cloudEnabled: true,
      cloudVerified: lastCloudVerified,
      durable: true,
      isRender,
      isVercel,
      isRailway,
      isEphemeral,
      dataDir: getDataDir(),
      firestoreProjectId: projectId,
      firestoreDatabaseId: databaseId,
      credentialSource: 'none',
      matchedEnvName: null,
      diagnosticCode: 'UPSTASH_CONFIGURED',
      envFlags,
      lastCloudWriteAt,
      lastCloudRoundtripVerifiedAt,
      lastCloudError,
    };
  }

  if (hasDataDir) {
    return {
      provider: 'persistent-disk',
      storageMode: 'persistent-disk',
      cloudEnabled: false,
      cloudVerified: null,
      durable: true,
      isRender,
      isVercel,
      isRailway,
      isEphemeral,
      dataDir: getDataDir(),
      firestoreProjectId: projectId,
      firestoreDatabaseId: databaseId,
      credentialSource: 'none',
      matchedEnvName: null,
      diagnosticCode: 'DISK_CONFIGURED',
      envFlags,
      lastCloudWriteAt,
      lastCloudRoundtripVerifiedAt,
      lastCloudError,
    };
  }

  if (isEphemeral) {
    const ephemeralProvider: PersistenceProvider = isVercel
      ? 'ephemeral-vercel-disk'
      : isRailway
      ? 'ephemeral-railway-disk'
      : 'ephemeral-render-disk';
    return {
      provider: ephemeralProvider,
      storageMode: ephemeralProvider,
      cloudEnabled: false,
      cloudVerified: false,
      durable: false,
      isRender,
      isVercel,
      isRailway,
      isEphemeral: true,
      dataDir: getDataDir(),
      firestoreProjectId: projectId,
      firestoreDatabaseId: databaseId,
      credentialSource: 'none',
      matchedEnvName: null,
      diagnosticCode: cachedEnvDiagnosticCode,
      envFlags,
      lastCloudWriteAt,
      lastCloudRoundtripVerifiedAt,
      lastCloudError,
    };
  }

  return {
    provider: 'local-atomic-disk',
    storageMode: 'local-atomic-disk',
    cloudEnabled: false,
    cloudVerified: null,
    durable: true,
    isRender: false,
    isVercel: false,
    isRailway: false,
    isEphemeral: false,
    dataDir: getDataDir(),
    firestoreProjectId: projectId,
    firestoreDatabaseId: databaseId,
    credentialSource: 'none',
    matchedEnvName: null,
    diagnosticCode: cachedEnvDiagnosticCode,
    envFlags,
    lastCloudWriteAt,
    lastCloudRoundtripVerifiedAt,
    lastCloudError,
  };
}

function toFirestoreDocId(key: string): string {
  return key.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf-8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function getFirestoreAccessToken(creds: ServiceAccountCreds): Promise<string> {
  const tokenUrl = (process.env.GOOGLE_OAUTH_TOKEN_URL || creds.tokenUri || 'https://oauth2.googleapis.com/token').trim();
  const cacheKey = `${creds.projectId}:${creds.clientEmail}:${tokenUrl}`;
  const nowMs = Date.now();
  if (cachedAccessToken && cachedAccessToken.cacheKey === cacheKey && nowMs < cachedAccessToken.expiresAtMs - 60_000) {
    return cachedAccessToken.token;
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
  const timer = setTimeout(() => controller.abort(), 7000);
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
      error_description?: string;
      error?: string;
    };
    if (!res.ok || !body.access_token) {
      throw new Error(body.error_description || body.error || `OAuth2 HTTP ${res.status}`);
    }
    cachedAccessToken = {
      token: body.access_token,
      expiresAtMs: nowMs + (body.expires_in || 3600) * 1000,
      cacheKey,
    };
    return body.access_token;
  } finally {
    clearTimeout(timer);
  }
}

function buildFirestoreDocUrl(creds: ServiceAccountCreds, key: string): string {
  const origin = (process.env.FIRESTORE_REST_ORIGIN || 'https://firestore.googleapis.com')
    .trim()
    .replace(/\/$/, '');
  const { databaseId } = readAppletFirebaseConfig();
  const docId = toFirestoreDocId(key);
  return `${origin}/v1/projects/${encodeURIComponent(creds.projectId)}/databases/${encodeURIComponent(databaseId)}/documents/echox_system_state/${encodeURIComponent(docId)}`;
}

export type CloudDocumentStatus =
  | 'readable'
  | 'exists_unreadable'
  | 'confirmed_missing'
  | 'uncheckable';

export interface LoadCloudMetaResult<T> {
  data: T | null;
  updateTime?: string;
  exists?: boolean;
  ok?: boolean;
  docStatus?: CloudDocumentStatus;
  error?: string;
}

export interface SaveCloudOptions {
  expectedUpdateTime?: string;
  expectedExists?: boolean;
}

function classifyFirestoreNotFoundBody(bodyText: string): 'database_missing' | 'doc_missing' | 'unknown_404' {
  const trimmed = bodyText.trim();
  if (!trimmed || trimmed.startsWith('<')) {
    return 'unknown_404';
  }
  if (/(database|project) .* does not exist|does not exist for project|api .* has not been used|disabled/i.test(trimmed)) {
    return 'database_missing';
  }
  try {
    const parsed = JSON.parse(trimmed) as { error?: { status?: string; message?: string } };
    if (!parsed || typeof parsed !== 'object' || !parsed.error || typeof parsed.error !== 'object') {
      return 'unknown_404';
    }
    const code = (parsed.error as { code?: unknown }).code;
    const status = String(parsed.error.status || '').trim();
    const msg = String(parsed.error.message || '').trim();
    if (/(database|project) .* does not exist|does not exist for project/i.test(msg)) {
      return 'database_missing';
    }
    if (/\b(route|endpoint|url)\b/i.test(msg)) {
      return 'unknown_404';
    }
    if (
      status === 'NOT_FOUND' &&
      ((/\bdocument\b/i.test(msg) && /\bnot found\b/i.test(msg)) ||
        (code === 404 && /^not found\.?$/i.test(msg)))
    ) {
      return 'doc_missing';
    }
    return 'unknown_404';
  } catch {
    return 'unknown_404';
  }
}

async function loadFromFirestoreWithMeta<T>(key: string): Promise<LoadCloudMetaResult<T>> {
  const creds = parseServiceAccountFromEnv();
  if (!creds) {
    return {
      data: null,
      ok: false,
      docStatus: 'uncheckable',
      error: lastCloudError || 'Firestore service account credentials not configured.',
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const token = await getFirestoreAccessToken(creds);
    const url = buildFirestoreDocUrl(creds, key);
    const res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (res.status === 404) {
      // Distinguish "document not created yet" from "Firestore database/endpoint error"
      const bodyText = await res.text().catch(() => '');
      const kind = classifyFirestoreNotFoundBody(bodyText);
      if (kind === 'database_missing') {
        lastCloudVerified = false;
        lastCloudError = 'قاعدة بيانات Firestore المحددة غير موجودة أو المعرّف (firestoreDatabaseId) غير مطابق.';
        console.error(`[CloudPersistence][Firestore] Database mismatch for ${key}`);
        return { data: null, ok: false, docStatus: 'uncheckable', error: lastCloudError };
      }
      if (kind === 'unknown_404') {
        lastCloudVerified = false;
        lastCloudError = 'تعذر التحقق من مستند Firestore بسبب استجابة 404 غير متوقعة من الخادم.';
        return { data: null, ok: false, docStatus: 'uncheckable', error: lastCloudError };
      }
      lastCloudVerified = true;
      lastCloudError = null;
      return { data: null, exists: false, ok: true, docStatus: 'confirmed_missing' };
    }
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Firestore read HTTP ${res.status}: ${errText.slice(0, 160)}`);
    }
    lastCloudVerified = true;
    lastCloudError = null;
    const doc = (await res.json()) as {
      updateTime?: string;
      fields?: Record<string, FirestoreRestValue>;
    };
    const decoded = extractPayloadFromFirestoreDoc<T>(doc?.fields);
    if (decoded === null) {
      return { data: null, updateTime: doc?.updateTime, exists: true, ok: true, docStatus: 'exists_unreadable' };
    }
    return { data: decoded, updateTime: doc?.updateTime, exists: true, ok: true, docStatus: 'readable' };
  } catch (err) {
    lastCloudVerified = false;
    lastCloudError = sanitizeSafeErrorMessage(err, 'فشل الاتصال أو صلاحيات القراءة في Firestore');
    console.warn(`[CloudPersistence][Firestore] Notice loading ${key}:`, lastCloudError);
    return { data: null, ok: false, docStatus: 'uncheckable', error: lastCloudError };
  } finally {
    clearTimeout(timer);
  }
}

interface FirestoreRestValue {
  nullValue?: null;
  booleanValue?: boolean;
  integerValue?: string | number;
  doubleValue?: number;
  timestampValue?: string;
  stringValue?: string;
  bytesValue?: string;
  referenceValue?: string;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
}

function decodeFirestoreRestValue(val: FirestoreRestValue | undefined): unknown {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val && typeof val.stringValue === 'string') return val.stringValue;
  if ('booleanValue' in val && typeof val.booleanValue === 'boolean') return val.booleanValue;
  if ('integerValue' in val && val.integerValue !== undefined) {
    const num = Number(val.integerValue);
    return Number.isSafeInteger(num) ? num : String(val.integerValue);
  }
  if ('doubleValue' in val && typeof val.doubleValue === 'number') return val.doubleValue;
  if ('timestampValue' in val && typeof val.timestampValue === 'string') return val.timestampValue;
  if ('nullValue' in val) return null;
  if (val.arrayValue && Array.isArray(val.arrayValue.values)) {
    return val.arrayValue.values.map((item) => decodeFirestoreRestValue(item));
  }
  if (val.mapValue) {
    return decodeFirestoreRestFields(val.mapValue.fields);
  }
  return undefined;
}

function decodeFirestoreRestFields(
  fields: Record<string, FirestoreRestValue> | undefined
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields || typeof fields !== 'object') return out;
  for (const [k, v] of Object.entries(fields)) {
    const decoded = decodeFirestoreRestValue(v);
    if (decoded !== undefined) {
      out[k] = decoded;
    }
  }
  return out;
}

function parseJsonObjectSafe<T>(raw: string): T | null {
  try {
    let parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'string') {
      const inner = parsed.trim();
      if (inner.startsWith('{')) {
        parsed = JSON.parse(inner);
      }
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as T;
  } catch {
    return null;
  }
}

function extractPayloadFromFirestoreDoc<T>(
  fields: Record<string, FirestoreRestValue> | undefined
): T | null {
  if (!fields || typeof fields !== 'object') return null;

  // 1. Primary format written by saveToFirestore(): fields.payloadJson.stringValue
  const rawPayloadJson = fields.payloadJson?.stringValue;
  if (typeof rawPayloadJson === 'string' && rawPayloadJson.trim().length > 0) {
    const parsedPrimary = parseJsonObjectSafe<T>(rawPayloadJson);
    if (parsedPrimary !== null) return parsedPrimary;
  }

  // 2. Verified fallback: payloadJson / payload / data / config stored as mapValue or JSON stringValue
  for (const wrapperKey of ['payloadJson', 'payload', 'data', 'config']) {
    const wrapperVal = fields[wrapperKey];
    if (!wrapperVal) continue;
    if (typeof wrapperVal.stringValue === 'string' && wrapperVal.stringValue.trim().startsWith('{')) {
      const parsedWrapper = parseJsonObjectSafe<T>(wrapperVal.stringValue);
      if (parsedWrapper !== null) return parsedWrapper;
    }
    if (wrapperVal.mapValue?.fields) {
      const decodedMap = decodeFirestoreRestFields(wrapperVal.mapValue.fields);
      if (Object.keys(decodedMap).length > 0) {
        return decodedMap as T;
      }
    }
  }

  // 3. Verified fallback: direct top-level Firestore document fields (excluding metadata/empty-wrapper docs)
  const nonMetaKeys = Object.keys(fields).filter(
    (k) => k !== 'key' && k !== 'updatedAt' && k !== 'payloadJson' && k !== 'payload' && k !== 'data' && k !== 'config'
  );
  if (nonMetaKeys.length === 0) return null;
  const decodedTop = decodeFirestoreRestFields(fields);
  if (Object.keys(decodedTop).length === 0) return null;
  return decodedTop as T;
}

async function loadFromFirestore<T>(key: string): Promise<T | null> {
  const res = await loadFromFirestoreWithMeta<T>(key);
  return res.data;
}

export async function probeCloudPersistenceConnection(): Promise<{
  ok: boolean;
  provider: PersistenceProvider;
  error?: string;
}> {
  const status = getPersistenceStatus();
  if (status.provider === 'firestore') {
    const creds = parseServiceAccountFromEnv();
    if (!creds) {
      return { ok: false, provider: status.provider, error: lastCloudError || 'Invalid service account.' };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const token = await getFirestoreAccessToken(creds);
      const url = buildFirestoreDocUrl(creds, 'echox:central_security_config');
      const res = await fetch(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });
      if (res.ok) {
        lastCloudVerified = true;
        lastCloudError = null;
        return { ok: true, provider: 'firestore' };
      }
      const errText = await res.text().catch(() => '');
      if (res.status === 404 && classifyFirestoreNotFoundBody(errText) === 'doc_missing') {
        lastCloudVerified = true;
        lastCloudError = null;
        return { ok: true, provider: 'firestore' };
      }
      throw new Error(`HTTP ${res.status}: ${errText.slice(0, 140)}`);
    } catch (err) {
      lastCloudVerified = false;
      const msg = sanitizeSafeErrorMessage(err, 'فشل فحص اتصال Firestore أو صلاحيات حساب الخدمة');
      lastCloudError = msg;
      return { ok: false, provider: 'firestore', error: msg };
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: status.durable, provider: status.provider, error: lastCloudError || undefined };
}

/**
 * Performs a real, non-destructive Firestore write -> read-back -> delete roundtrip
 * inside the existing server-only collection (echox_system_state) using a unique probe key.
 * Never touches real store/order/owner documents or collections.
 */
export async function verifyFirestoreReadWriteRoundtrip(): Promise<FirestoreRoundtripResult> {
  const startedAt = Date.now();
  const status = getPersistenceStatus();
  const creds = parseServiceAccountFromEnv();
  if (!creds) {
    return {
      ok: false,
      writeOk: false,
      readOk: false,
      deleteOk: false,
      latencyMs: Date.now() - startedAt,
      projectId: status.firestoreProjectId,
      databaseId: status.firestoreDatabaseId,
      error: lastCloudError || 'بيانات اعتماد Firebase Service Account غير مضبوطة أو غير صالحة.',
    };
  }

  const probeNonce = crypto.randomBytes(16).toString('hex');
  const probeKey = `echox:health_probe_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  let writeOk = false;
  let readOk = false;
  let deleteOk = false;

  try {
    const writeRes = await saveToFirestore(
      probeKey,
      { probe: true, nonce: probeNonce, createdAt: new Date().toISOString() },
      { expectedExists: false }
    );
    if (!writeRes.ok) {
      return {
        ok: false,
        writeOk: false,
        readOk: false,
        deleteOk: false,
        latencyMs: Date.now() - startedAt,
        projectId: creds.projectId,
        databaseId: status.firestoreDatabaseId,
        error: writeRes.error || 'فشل اختبار الكتابة في Firestore.',
      };
    }
    writeOk = true;

    const readRes = await loadFromFirestoreWithMeta<{ probe?: boolean; nonce?: string }>(probeKey);
    if (!readRes.ok || readRes.data?.nonce !== probeNonce) {
      lastCloudVerified = false;
      return {
        ok: false,
        writeOk,
        readOk: false,
        deleteOk: false,
        latencyMs: Date.now() - startedAt,
        projectId: creds.projectId,
        databaseId: status.firestoreDatabaseId,
        error: readRes.error || 'فشل اختبار التحقق من القراءة العكسية في Firestore.',
      };
    }
    readOk = true;
  } finally {
    if (writeOk) {
      const delRes = await deleteFromFirestore(probeKey);
      deleteOk = delRes.ok;
    }
  }

  const ok = writeOk && readOk && deleteOk;
  if (ok) {
    lastCloudVerified = true;
    lastCloudRoundtripVerifiedAt = new Date().toISOString();
    lastCloudError = null;
  } else {
    lastCloudVerified = false;
  }

  return {
    ok,
    writeOk,
    readOk,
    deleteOk,
    latencyMs: Date.now() - startedAt,
    projectId: creds.projectId,
    databaseId: status.firestoreDatabaseId,
    ...(ok ? { verifiedAt: lastCloudRoundtripVerifiedAt! } : { error: 'فشل حذف مستند الفحص المؤقت من Firestore.' }),
  };
}

async function saveToFirestore(
  key: string,
  data: unknown,
  options?: SaveCloudOptions
): Promise<{ ok: boolean; error?: string; conflict?: boolean; updateTime?: string }> {
  const creds = parseServiceAccountFromEnv();
  if (!creds) return { ok: false, error: lastCloudError || 'Firestore service account credentials not configured.' };

  const serialized = JSON.stringify(data);
  if (Buffer.byteLength(serialized, 'utf8') > 950_000) {
    return {
      ok: false,
      error: 'حجم البيانات يتجاوز الحد المسموح لمستند Firestore (950KB). يرجى تقليل حجم الصور المضمنة.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const token = await getFirestoreAccessToken(creds);
    let url = buildFirestoreDocUrl(creds, key);
    if (options?.expectedUpdateTime) {
      url += `?currentDocument.updateTime=${encodeURIComponent(options.expectedUpdateTime)}`;
    } else if (typeof options?.expectedExists === 'boolean') {
      url += `?currentDocument.exists=${options.expectedExists ? 'true' : 'false'}`;
    }
    const nowIso = new Date().toISOString();
    const res = await fetch(url, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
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
        (res.status === 400 && /FAILED_PRECONDITION|ABORTED|updateTime|ALREADY_EXISTS/i.test(errText));
      if (isConflict) {
        return { ok: false, conflict: true, error: 'Firestore concurrent write conflict detected.' };
      }
      throw new Error(`Firestore HTTP ${res.status}: ${errText.slice(0, 180)}`);
    }
    const savedDoc = (await res.json().catch(() => ({}))) as { updateTime?: string };
    lastCloudWriteAt = nowIso;
    lastCloudVerified = true;
    lastCloudError = null;
    return { ok: true, updateTime: savedDoc?.updateTime };
  } catch (err) {
    lastCloudVerified = false;
    const msg = sanitizeSafeErrorMessage(err, 'فشل الحفظ في قاعدة بيانات Firestore');
    lastCloudError = msg;
    console.error(`[CloudPersistence][Firestore] Write error for ${key}:`, msg);
    return { ok: false, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

async function deleteFromFirestore(key: string): Promise<{ ok: boolean; error?: string }> {
  const creds = parseServiceAccountFromEnv();
  if (!creds) {
    return { ok: false, error: lastCloudError || 'Firestore service account credentials not configured.' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const token = await getFirestoreAccessToken(creds);
    const url = buildFirestoreDocUrl(creds, key);
    const res = await fetch(url, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (res.status === 404) {
      const bodyText = await res.text().catch(() => '');
      if (/database .* does not exist|project .* does not exist/i.test(bodyText)) {
        lastCloudVerified = false;
        lastCloudError = 'قاعدة بيانات Firestore المحددة غير موجودة أو المعرّف (firestoreDatabaseId) غير مطابق.';
        console.error(`[CloudPersistence][Firestore] Database mismatch deleting ${key}`);
        return { ok: false, error: lastCloudError };
      }
      // Document itself is already absent — idempotent delete succeeds on verified database
      lastCloudVerified = true;
      lastCloudError = null;
      return { ok: true };
    }
    if (res.ok) {
      lastCloudVerified = true;
      lastCloudError = null;
      return { ok: true };
    }
    const errText = await res.text().catch(() => '');
    throw new Error(`Firestore delete HTTP ${res.status}: ${errText.slice(0, 160)}`);
  } catch (err) {
    lastCloudVerified = false;
    const msg = sanitizeSafeErrorMessage(err, 'فشل الحذف في قاعدة بيانات Firestore');
    lastCloudError = msg;
    return { ok: false, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

async function loadFromUpstashWithMeta<T>(key: string): Promise<LoadCloudMetaResult<T>> {
  if (!isUpstashEnabled()) return { data: null, ok: false, docStatus: 'uncheckable' };
  const url = process.env.UPSTASH_REDIS_REST_URL!.trim().replace(/\/$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN!.trim();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(`${url}/get/${encodeURIComponent(key)}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (!res.ok) {
      return { data: null, ok: false, docStatus: 'uncheckable', error: `Upstash HTTP ${res.status}` };
    }
    const payload = (await res.json()) as { result?: string | null };
    if (!payload || payload.result === null || payload.result === undefined || payload.result === '') {
      return { data: null, exists: false, ok: true, docStatus: 'confirmed_missing' };
    }
    if (typeof payload.result !== 'string') {
      return { data: null, exists: true, ok: true, docStatus: 'exists_unreadable' };
    }
    const parsed = parseJsonObjectSafe<T>(payload.result);
    if (parsed === null) {
      return { data: null, exists: true, ok: true, docStatus: 'exists_unreadable' };
    }
    return { data: parsed, exists: true, ok: true, docStatus: 'readable' };
  } catch (err) {
    const msg = (err as Error)?.message || String(err);
    console.warn(`[CloudPersistence][Upstash] Notice loading ${key}:`, msg);
    return { data: null, ok: false, docStatus: 'uncheckable', error: msg };
  } finally {
    clearTimeout(timer);
  }
}

async function saveToUpstash(key: string, data: unknown): Promise<{ ok: boolean; error?: string }> {
  if (!isUpstashEnabled()) {
    return { ok: false, error: 'Upstash Redis REST credentials not configured.' };
  }
  const url = process.env.UPSTASH_REDIS_REST_URL!.trim().replace(/\/$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN!.trim();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(`${url}/set/${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'text/plain; charset=utf-8',
      },
      body: JSON.stringify(data),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Upstash HTTP ${res.status}: ${errText.slice(0, 160)}`);
    }
    lastCloudWriteAt = new Date().toISOString();
    lastCloudError = null;
    return { ok: true };
  } catch (err) {
    const msg = `فشل الحفظ في قاعدة بيانات Upstash Redis: ${(err as Error)?.message || String(err)}`;
    lastCloudError = msg;
    console.error(`[CloudPersistence][Upstash] Write error for ${key}:`, msg);
    return { ok: false, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

async function deleteFromUpstash(key: string): Promise<{ ok: boolean; error?: string }> {
  if (!isUpstashEnabled()) return { ok: true };
  const url = process.env.UPSTASH_REDIS_REST_URL!.trim().replace(/\/$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN!.trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(`${url}/del/${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Upstash delete HTTP ${res.status}`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error)?.message || String(err) };
  } finally {
    clearTimeout(timer);
  }
}

export async function loadCloudJsonWithMeta<T>(key: string): Promise<LoadCloudMetaResult<T>> {
  if (isFirestoreServiceAccountEnabled()) {
    return loadFromFirestoreWithMeta<T>(key);
  }
  if (isUpstashEnabled()) {
    return loadFromUpstashWithMeta<T>(key);
  }
  return { data: null, ok: false, docStatus: 'uncheckable' };
}

export async function loadCloudJson<T>(key: string): Promise<T | null> {
  const res = await loadCloudJsonWithMeta<T>(key);
  return res.data;
}

export async function saveCloudJson(
  key: string,
  data: unknown,
  options?: SaveCloudOptions
): Promise<{ ok: boolean; error?: string; conflict?: boolean; updateTime?: string }> {
  if (isFirestoreServiceAccountEnabled()) {
    return saveToFirestore(key, data, options);
  }
  if (isUpstashEnabled()) {
    return saveToUpstash(key, data);
  }
  return { ok: false, error: 'No cloud persistence backend configured.' };
}

export async function savePersistentJson(
  cloudKey: string,
  localFilePath: string,
  data: unknown,
  options: { allowEphemeral?: boolean; expectedUpdateTime?: string; expectedExists?: boolean } = {}
): Promise<PersistResult> {
  const status = getPersistenceStatus();

  if (!status.cloudEnabled && !status.durable && !options.allowEphemeral) {
    const errorMsg =
      status.provider === 'ephemeral-vercel-disk'
        ? 'تعذر تأكيد الحفظ الدائم: خادم Vercel يعمل حالياً بدون قاعدة بيانات سحابية مربوطة (ولا يدعم Volume محلي). أضف FIREBASE_SERVICE_ACCOUNT_JSON (أو FIREBASE_SERVICE_ACCOUNT_BASE64) أو UPSTASH_REDIS_REST_URL في إعدادات Vercel ضمن نطاق Production ثم نفّذ Redeploy.'
        : status.provider === 'ephemeral-railway-disk'
        ? 'تعذر تأكيد الحفظ الدائم: خادم Railway يعمل حالياً بقرص مؤقت بدون قاعدة بيانات سحابية مربوطة. أضف FIREBASE_SERVICE_ACCOUNT_JSON أو UPSTASH_REDIS_REST_URL أو DATA_DIR (مع Railway Volume) في إعدادات Railway.'
        : 'تعذر تأكيد الحفظ الدائم: الخادم السحابي يعمل حالياً بقرص مؤقت بدون قاعدة بيانات سحابية مربوطة. أضف FIREBASE_SERVICE_ACCOUNT_JSON أو UPSTASH_REDIS_REST_URL أو قرصاً دائماً (DATA_DIR) في إعدادات الخادم.';
    return {
      ok: false,
      durable: false,
      provider: status.provider,
      error: errorMsg,
    };
  }

  let savedUpdateTime: string | undefined;
  let cloudWriteConfirmed = false;
  if (status.cloudEnabled) {
    const cloudTask = saveCloudJson(cloudKey, data, {
      expectedUpdateTime: options.expectedUpdateTime,
      expectedExists: options.expectedExists,
    });
    inflightSyncs.add(cloudTask);
    try {
      const cloudRes = await cloudTask;
      if (!cloudRes.ok) {
        return {
          ok: false,
          durable: false,
          provider: status.provider,
          conflict: cloudRes.conflict,
          error: cloudRes.error || 'فشل تأكيد الحفظ في قاعدة البيانات السحابية.',
        };
      }
      cloudWriteConfirmed = true;
      savedUpdateTime = cloudRes.updateTime;
    } finally {
      inflightSyncs.delete(cloudTask);
    }
  }

  try {
    atomicWriteJsonSync(localFilePath, data);
  } catch (err) {
    const errMsg = `فشل الكتابة على قرص الخادم: ${(err as Error)?.message || String(err)}`;
    console.error(`[CloudPersistence] Local disk error (${localFilePath}):`, err);
    if (!status.cloudEnabled) {
      return {
        ok: false,
        durable: false,
        provider: status.provider,
        error: errMsg,
      };
    }
  }

  const effectiveDurable = status.cloudEnabled ? cloudWriteConfirmed : status.durable;
  return {
    ok: true,
    durable: effectiveDurable,
    provider: status.provider,
    ...(savedUpdateTime ? { updateTime: savedUpdateTime } : {}),
  };
}

export async function deletePersistentJson(
  cloudKey: string,
  localFilePath: string
): Promise<PersistResult> {
  const status = getPersistenceStatus();
  if (!status.cloudEnabled && !status.durable) {
    const platformLabel =
      status.provider === 'ephemeral-vercel-disk'
        ? 'Vercel'
        : status.provider === 'ephemeral-railway-disk'
        ? 'Railway'
        : 'الخادم السحابي';
    return {
      ok: false,
      durable: false,
      provider: status.provider,
      error: `تعذر تأكيد الحذف الدائم لأن ${platformLabel} يعمل حالياً بدون قاعدة بيانات سحابية مربوطة.`,
    };
  }

  let cloudDeleteConfirmed = false;
  if (isFirestoreServiceAccountEnabled()) {
    const delRes = await deleteFromFirestore(cloudKey);
    if (!delRes.ok) {
      return { ok: false, durable: false, provider: status.provider, error: delRes.error };
    }
    lastCloudVerified = true;
    cloudDeleteConfirmed = true;
  } else if (isUpstashEnabled()) {
    const delRes = await deleteFromUpstash(cloudKey);
    if (!delRes.ok) {
      return { ok: false, durable: false, provider: status.provider, error: delRes.error };
    }
    cloudDeleteConfirmed = true;
  }

  try {
    if (fs.existsSync(localFilePath)) {
      fs.unlinkSync(localFilePath);
    }
  } catch (err) {
    if (!status.cloudEnabled) {
      return { ok: false, durable: false, provider: status.provider, error: (err as Error)?.message };
    }
  }

  const effectiveDurable = status.cloudEnabled ? cloudDeleteConfirmed : status.durable;
  return { ok: true, durable: effectiveDurable, provider: status.provider };
}

export function pushCloudJson(key: string, data: unknown): void {
  if (!isCloudPersistenceEnabled()) return;
  const task = saveCloudJson(key, data).catch((err) => {
    console.warn(`[CloudPersistence] Notice syncing ${key}:`, (err as Error)?.message || err);
  });
  inflightSyncs.add(task);
  task.finally(() => {
    inflightSyncs.delete(task);
  });
}

export async function flushCloudWrites(): Promise<void> {
  if (inflightSyncs.size === 0) return;
  await Promise.allSettled(Array.from(inflightSyncs));
}
