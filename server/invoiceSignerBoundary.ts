import crypto from 'crypto';
import type {
  InvoiceSignaturePublicInfo,
  InvoiceTrustLevel,
  SignedInvoicePayload,
} from '../src/types';

export const NIAPOLOR_INVOICE_DOMAIN_PREFIX = 'NIAPOLOR-INV-V1\n';

function normalizePemFromEnv(raw?: string): string {
  if (!raw) return '';
  let cleaned = raw.trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n')
    .trim();
}

export function canonicalStringify(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? JSON.stringify(value) : 'null';
  }
  if (typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? 'null' : canonicalStringify(item))).join(',')}]`;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort();
    const parts = keys.map((k) => `${JSON.stringify(k)}:${canonicalStringify(obj[k])}`);
    return `{${parts.join(',')}}`;
  }
  return 'null';
}

export function buildInvoiceSigningMessage(payload: SignedInvoicePayload): Buffer {
  const canonical = canonicalStringify(payload);
  return Buffer.from(`${NIAPOLOR_INVOICE_DOMAIN_PREFIX}${canonical}`, 'utf8');
}

export function computeCanonicalPayloadHash(payload: SignedInvoicePayload): string {
  return crypto
    .createHash('sha256')
    .update(buildInvoiceSigningMessage(payload))
    .digest('hex');
}

export function computePublicKeyFingerprint(publicKeyPem: string): string {
  const pubKey = crypto.createPublicKey({ key: publicKeyPem, format: 'pem' });
  const spki = pubKey.export({ format: 'der', type: 'spki' });
  return crypto.createHash('sha256').update(spki).digest('hex').slice(0, 16).toUpperCase();
}

interface ActiveSignerState {
  trustLevel: InvoiceTrustLevel;
  keyId: string;
  publicKeyPem: string;
  publicKeyFingerprint: string;
  privateKeyObj: crypto.KeyObject | null;
  externalSignerUrl?: string;
  externalSignerToken?: string;
  externalVerifierUrl?: string;
  trustedKeysById: Map<string, { publicKeyPem: string; fingerprint: string; trustLevel: InvoiceTrustLevel }>;
  signerModeLabel: string;
}

let ephemeralMemoryPair: {
  keyId: string;
  privateKeyObj: crypto.KeyObject;
  publicKeyPem: string;
  fingerprint: string;
} | null = null;

function getOrCreateEphemeralMemoryPair() {
  if (ephemeralMemoryPair) return ephemeralMemoryPair;
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ format: 'pem', type: 'spki' }).toString('utf8');
  const fingerprint = computePublicKeyFingerprint(publicKeyPem);
  ephemeralMemoryPair = {
    keyId: `niapolor-ephemeral-${fingerprint.slice(0, 8).toLowerCase()}`,
    privateKeyObj: privateKey,
    publicKeyPem,
    fingerprint,
  };
  return ephemeralMemoryPair;
}

let cachedEnvSignature = '';
let cachedSignerState: ActiveSignerState | null = null;

function parseAdditionalTrustedKeys(): Map<
  string,
  { publicKeyPem: string; fingerprint: string; trustLevel: InvoiceTrustLevel }
> {
  const map = new Map<string, { publicKeyPem: string; fingerprint: string; trustLevel: InvoiceTrustLevel }>();
  const raw = (process.env.INVOICE_TRUSTED_PUBLIC_KEYS_JSON || '').trim();
  if (!raw) return map;
  try {
    const parsed = JSON.parse(raw) as unknown;
    const entries: Array<[string, string]> = Array.isArray(parsed)
      ? parsed
          .filter((x): x is { keyId: string; publicKeyPem: string } => Boolean(x?.keyId && x?.publicKeyPem))
          .map((x) => [String(x.keyId), String(x.publicKeyPem)])
      : parsed && typeof parsed === 'object'
      ? Object.entries(parsed as Record<string, string>)
      : [];

    for (const [kid, pemRaw] of entries) {
      const pem = normalizePemFromEnv(pemRaw);
      if (!kid || !pem) continue;
      const pubObj = crypto.createPublicKey({ key: pem, format: 'pem' });
      if (pubObj.asymmetricKeyType !== 'ed25519') continue;
      const canonicalPem = pubObj.export({ format: 'pem', type: 'spki' }).toString('utf8');
      map.set(kid, {
        publicKeyPem: canonicalPem,
        fingerprint: computePublicKeyFingerprint(canonicalPem),
        trustLevel: 'server_env_ed25519',
      });
    }
  } catch {
    // ignore invalid optional trusted keyring JSON
  }
  return map;
}

export function resolveSignerState(): ActiveSignerState {
  const kmsUrl = (process.env.INVOICE_SIGNER_URL || '').trim();
  const kmsToken = (process.env.INVOICE_SIGNER_TOKEN || '').trim();
  const verifierUrl = (process.env.INVOICE_VERIFIER_URL || '').trim();
  const privPem = normalizePemFromEnv(process.env.INVOICE_ED25519_PRIVATE_KEY_PEM);
  const pubPem = normalizePemFromEnv(process.env.INVOICE_ED25519_PUBLIC_KEY_PEM);
  const explicitKeyId = (process.env.INVOICE_SIGNER_KEY_ID || '').trim();
  const extraTrusted = (process.env.INVOICE_TRUSTED_PUBLIC_KEYS_JSON || '').trim();

  const sig = `${kmsUrl}|${kmsToken ? '1' : '0'}|${verifierUrl}|${privPem}|${pubPem}|${explicitKeyId}|${extraTrusted}`;
  if (cachedSignerState && sig === cachedEnvSignature) {
    return cachedSignerState;
  }

  const trustedKeysById = parseAdditionalTrustedKeys();

  // Mode 1: Detached External Signer / Cloud KMS Service
  if (kmsUrl && /^https?:\/\//i.test(kmsUrl) && pubPem) {
    try {
      const pubObj = crypto.createPublicKey({ key: pubPem, format: 'pem' });
      if (pubObj.asymmetricKeyType === 'ed25519') {
        const canonicalPub = pubObj.export({ format: 'pem', type: 'spki' }).toString('utf8');
        const fp = computePublicKeyFingerprint(canonicalPub);
        const keyId = explicitKeyId || `niapolor-kms-${fp.slice(0, 8).toLowerCase()}`;
        trustedKeysById.set(keyId, {
          publicKeyPem: canonicalPub,
          fingerprint: fp,
          trustLevel: 'external_kms',
        });
        cachedSignerState = {
          trustLevel: 'external_kms',
          keyId,
          publicKeyPem: canonicalPub,
          publicKeyFingerprint: fp,
          privateKeyObj: null,
          externalSignerUrl: kmsUrl,
          externalSignerToken: kmsToken || undefined,
          externalVerifierUrl: verifierUrl && /^https?:\/\//i.test(verifierUrl) ? verifierUrl : undefined,
          trustedKeysById,
          signerModeLabel: 'Detached External KMS (Ed25519)',
        };
        cachedEnvSignature = sig;
        return cachedSignerState;
      }
    } catch (err) {
      console.error('[InvoiceSigner] Invalid public key PEM configured with INVOICE_SIGNER_URL:', err);
    }
  }

  // Mode 2: Server Host Environment Ed25519 Keypair (never stored in repo)
  if (privPem) {
    try {
      const privObj = crypto.createPrivateKey({ key: privPem, format: 'pem' });
      if (privObj.asymmetricKeyType !== 'ed25519') {
        throw new Error('INVOICE_ED25519_PRIVATE_KEY_PEM must be an Ed25519 private key.');
      }
      const derivedPub = crypto.createPublicKey(privObj);
      const derivedPubDer = derivedPub.export({ format: 'der', type: 'spki' });

      let canonicalPub = derivedPub.export({ format: 'pem', type: 'spki' }).toString('utf8');
      if (pubPem) {
        const envPubObj = crypto.createPublicKey({ key: pubPem, format: 'pem' });
        if (envPubObj.asymmetricKeyType !== 'ed25519') {
          throw new Error('INVOICE_ED25519_PUBLIC_KEY_PEM must be an Ed25519 public key.');
        }
        const envPubDer = envPubObj.export({ format: 'der', type: 'spki' });
        if (!derivedPubDer.equals(envPubDer)) {
          throw new Error('Configured INVOICE_ED25519_PUBLIC_KEY_PEM does not match private key.');
        }
        canonicalPub = envPubObj.export({ format: 'pem', type: 'spki' }).toString('utf8');
      }

      const fp = computePublicKeyFingerprint(canonicalPub);
      const keyId = explicitKeyId || `niapolor-env-${fp.slice(0, 8).toLowerCase()}`;
      trustedKeysById.set(keyId, {
        publicKeyPem: canonicalPub,
        fingerprint: fp,
        trustLevel: 'server_env_ed25519',
      });

      cachedSignerState = {
        trustLevel: 'server_env_ed25519',
        keyId,
        publicKeyPem: canonicalPub,
        publicKeyFingerprint: fp,
        privateKeyObj: privObj,
        externalVerifierUrl: verifierUrl && /^https?:\/\//i.test(verifierUrl) ? verifierUrl : undefined,
        trustedKeysById,
        signerModeLabel: 'Host Environment Ed25519 Hardware-Separated Key',
      };
      cachedEnvSignature = sig;
      return cachedSignerState;
    } catch (err) {
      console.error('[InvoiceSigner] Invalid INVOICE_ED25519_* configuration:', err);
    }
  }

  // Mode 3: Ephemeral In-Memory Preview Key (NEVER persisted in repo, DB, or frontend)
  const eph = getOrCreateEphemeralMemoryPair();
  trustedKeysById.set(eph.keyId, {
    publicKeyPem: eph.publicKeyPem,
    fingerprint: eph.fingerprint,
    trustLevel: 'ephemeral_preview',
  });

  // Also register explicit public key if supplied alone (verifier-only env check)
  if (pubPem) {
    try {
      const pubObj = crypto.createPublicKey({ key: pubPem, format: 'pem' });
      if (pubObj.asymmetricKeyType === 'ed25519') {
        const canonicalPub = pubObj.export({ format: 'pem', type: 'spki' }).toString('utf8');
        const fp = computePublicKeyFingerprint(canonicalPub);
        const keyId = explicitKeyId || `niapolor-pub-${fp.slice(0, 8).toLowerCase()}`;
        trustedKeysById.set(keyId, {
          publicKeyPem: canonicalPub,
          fingerprint: fp,
          trustLevel: 'server_env_ed25519',
        });
      }
    } catch {
      // ignore invalid standalone public key
    }
  }

  cachedSignerState = {
    trustLevel: 'ephemeral_preview',
    keyId: eph.keyId,
    publicKeyPem: eph.publicKeyPem,
    publicKeyFingerprint: eph.fingerprint,
    privateKeyObj: eph.privateKeyObj,
    externalVerifierUrl: verifierUrl && /^https?:\/\//i.test(verifierUrl) ? verifierUrl : undefined,
    trustedKeysById,
    signerModeLabel: 'In-Memory Runtime Ephemeral Key (Preview Mode)',
  };
  cachedEnvSignature = sig;
  return cachedSignerState;
}

export function getPublicSecurityInfo(): InvoiceSignaturePublicInfo {
  const state = resolveSignerState();
  const keyCustodyNotice =
    state.trustLevel === 'external_kms'
      ? {
          ar: 'مفاتيح التوقيع محفوظة لدى خدمة KMS / HSM خارجية مستقلة عن مستودع الكود وقاعدة البيانات.',
          fr: 'Les clés de signature sont conservées dans un service KMS / HSM externe indépendant du code et de la base de données.',
          en: 'Signing keys are held in an external KMS / HSM boundary separated from source code and database.',
        }
      : state.trustLevel === 'server_env_ed25519'
      ? {
          ar: 'مفتاح التوقيع الخاص محفوظ حصراً في متغيرات بيئة الخادم (Env Secret) ولا يظهر في المستودع أو الواجهة الأمامية.',
          fr: 'La clé privée est isolée uniquement dans les variables d’environnement du serveur et absente du dépôt ou du navigateur.',
          en: 'Signing private key is isolated in server host environment secrets and never stored in code or frontend.',
        }
      : {
          ar: 'وضع المعاينة: يتم التوقيع بمفتاح Ed25519 مؤقت في ذاكرة الخادم. لتفعيل عزل الإنتاج الكامل عبر إعادة التشغيل، اضبط INVOICE_SIGNER_URL أو INVOICE_ED25519_PRIVATE_KEY_PEM في الخادم.',
          fr: 'Mode aperçu : signature par clé Ed25519 éphémère en mémoire serveur. En production, configurez INVOICE_SIGNER_URL ou INVOICE_ED25519_PRIVATE_KEY_PEM.',
          en: 'Preview mode: signed with an in-memory ephemeral Ed25519 key. For persistent production custody, configure INVOICE_SIGNER_URL or INVOICE_ED25519_PRIVATE_KEY_PEM on the server host.',
        };

  return {
    keyId: state.keyId,
    algorithm: 'Ed25519',
    publicKeyPem: state.publicKeyPem,
    publicKeyFingerprint: state.publicKeyFingerprint,
    trustLevel: state.trustLevel,
    ...(state.externalVerifierUrl ? { externalVerifierUrl: state.externalVerifierUrl } : {}),
    keyCustodyNotice,
  };
}

export async function signInvoicePayload(payload: SignedInvoicePayload): Promise<{
  payloadHash: string;
  signature: string;
  signatureAlgorithm: 'Ed25519';
  keyId: string;
  publicKeyFingerprint: string;
  trustLevel: InvoiceTrustLevel;
  signerModeLabel: string;
}> {
  const state = resolveSignerState();
  const message = buildInvoiceSigningMessage(payload);
  const payloadHash = crypto.createHash('sha256').update(message).digest('hex');

  if (state.trustLevel === 'external_kms' && state.externalSignerUrl) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (state.externalSignerToken) {
        headers.Authorization = `Bearer ${state.externalSignerToken}`;
      }
      const res = await fetch(state.externalSignerUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          algorithm: 'Ed25519',
          keyId: state.keyId,
          payloadHash,
          messageBase64: message.toString('base64'),
          domainPrefix: NIAPOLOR_INVOICE_DOMAIN_PREFIX,
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`External KMS signer HTTP ${res.status}`);
      }
      const body = (await res.json()) as { signature?: string; keyId?: string };
      const signature = String(body?.signature || '').trim();
      if (!signature) {
        throw new Error('External KMS signer returned an empty signature.');
      }
      // Verify immediately against trusted public key before trusting response
      const pubKey = crypto.createPublicKey({ key: state.publicKeyPem, format: 'pem' });
      const sigBuf = Buffer.from(signature, 'base64url');
      if (!crypto.verify(null, message, pubKey, sigBuf)) {
        throw new Error('External KMS signature failed local public-key verification.');
      }
      return {
        payloadHash,
        signature,
        signatureAlgorithm: 'Ed25519',
        keyId: body.keyId || state.keyId,
        publicKeyFingerprint: state.publicKeyFingerprint,
        trustLevel: 'external_kms',
        signerModeLabel: state.signerModeLabel,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  if (!state.privateKeyObj) {
    throw new Error('No signing private key available in server signing boundary.');
  }

  const sigBuffer = crypto.sign(null, message, state.privateKeyObj);
  return {
    payloadHash,
    signature: sigBuffer.toString('base64url'),
    signatureAlgorithm: 'Ed25519',
    keyId: state.keyId,
    publicKeyFingerprint: state.publicKeyFingerprint,
    trustLevel: state.trustLevel,
    signerModeLabel: state.signerModeLabel,
  };
}

export async function verifyInvoiceCryptographicSignature(input: {
  payload: SignedInvoicePayload;
  payloadHash: string;
  signature: string;
  keyId: string;
}): Promise<{
  digestMatches: boolean;
  keyTrusted: boolean;
  ed25519SignatureValid: boolean;
  externalVerifierConfirmed?: boolean;
}> {
  const message = buildInvoiceSigningMessage(input.payload);
  const recomputedHash = crypto.createHash('sha256').update(message).digest('hex');
  const digestMatches = Boolean(
    input.payloadHash &&
      recomputedHash.length === input.payloadHash.length &&
      crypto.timingSafeEqual(
        Buffer.from(recomputedHash, 'utf8'),
        Buffer.from(input.payloadHash, 'utf8')
      )
  );

  const state = resolveSignerState();
  const trustedEntry = state.trustedKeysById.get(input.keyId);
  if (!trustedEntry) {
    return {
      digestMatches,
      keyTrusted: false,
      ed25519SignatureValid: false,
    };
  }

  let ed25519SignatureValid = false;
  try {
    const pubKey = crypto.createPublicKey({ key: trustedEntry.publicKeyPem, format: 'pem' });
    const sigBuf = Buffer.from(input.signature, 'base64url');
    ed25519SignatureValid = sigBuf.length === 64 && crypto.verify(null, message, pubKey, sigBuf);
  } catch {
    ed25519SignatureValid = false;
  }

  if (ed25519SignatureValid && state.externalVerifierUrl) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(state.externalVerifierUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          keyId: input.keyId,
          payloadHash: recomputedHash,
          signature: input.signature,
          messageBase64: message.toString('base64'),
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        return {
          digestMatches,
          keyTrusted: true,
          ed25519SignatureValid: false,
          externalVerifierConfirmed: false,
        };
      }
      const verdict = (await res.json()) as { valid?: boolean };
      return {
        digestMatches,
        keyTrusted: true,
        ed25519SignatureValid: Boolean(verdict?.valid),
        externalVerifierConfirmed: Boolean(verdict?.valid),
      };
    } catch {
      return {
        digestMatches,
        keyTrusted: true,
        ed25519SignatureValid: false,
        externalVerifierConfirmed: false,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    digestMatches,
    keyTrusted: true,
    ed25519SignatureValid,
  };
}

export function resetInvoiceSignerCacheForTests(): void {
  cachedEnvSignature = '';
  cachedSignerState = null;
}
