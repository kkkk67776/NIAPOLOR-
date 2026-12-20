// Browser WebAuthn / FIDO2 client helpers delegating private-key storage & user verification
// to Android 15 Keystore / Credential Manager or device platform authenticator.

export interface MasterKeyWebAuthnSupport {
  webauthnSupported: boolean;
  platformAuthenticatorAvailable: boolean;
  reasonIfUnsupported?: string;
}

export interface ServerCreationOptionsPayload {
  challengeId: string;
  publicKey: {
    challenge: string;
    rp: { name: string; id: string };
    user: { id: string; name: string; displayName: string };
    pubKeyCredParams: Array<{ type: 'public-key'; alg: number }>;
    timeout: number;
    attestation?: 'none' | 'indirect' | 'direct' | 'enterprise';
    authenticatorSelection?: {
      authenticatorAttachment?: 'platform' | 'cross-platform';
      residentKey?: 'discouraged' | 'preferred' | 'required';
      requireResidentKey?: boolean;
      userVerification?: 'required' | 'preferred' | 'discouraged';
    };
    excludeCredentials?: Array<{ id: string; type: 'public-key'; transports?: AuthenticatorTransport[] }>;
  };
}

export interface ServerRequestOptionsPayload {
  challengeId: string;
  publicKey: {
    challenge: string;
    rpId: string;
    timeout: number;
    userVerification: 'required' | 'preferred' | 'discouraged';
    allowCredentials?: Array<{ id: string; type: 'public-key'; transports?: AuthenticatorTransport[] }>;
  };
}

export interface WebAuthnRegistrationResult {
  id: string;
  rawId: string;
  attestationObject: string;
  clientDataJSON: string;
  authenticatorAttachment: string | null;
}

export interface WebAuthnAssertionResult {
  id: string;
  rawId: string;
  authenticatorData: string;
  clientDataJSON: string;
  signature: string;
}

export function base64urlToUint8Array(base64url: string): Uint8Array {
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((base64url.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function arrayBufferToBase64url(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export async function checkMasterKeyPlatformSupport(): Promise<MasterKeyWebAuthnSupport> {
  if (typeof window === 'undefined' || !window.PublicKeyCredential || !navigator.credentials) {
    return {
      webauthnSupported: false,
      platformAuthenticatorAvailable: false,
      reasonIfUnsupported:
        'هذا المتصفح لا يدعم واجهة WebAuthn/FIDO2 المطلوبة لربط مفاتيح الجهاز المشفرة غير القابلة للتصدير.',
    };
  }
  if (!window.isSecureContext) {
    return {
      webauthnSupported: false,
      platformAuthenticatorAvailable: false,
      reasonIfUnsupported: 'يتطلب WebAuthn سياقاً آمناً (HTTPS).',
    };
  }

  let platformAvailable = false;
  try {
    if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
      platformAvailable = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    }
  } catch {
    platformAvailable = false;
  }

  return {
    webauthnSupported: true,
    platformAuthenticatorAvailable: platformAvailable,
    reasonIfUnsupported: platformAvailable
      ? undefined
      : 'لم يتم اكتشاف مصادِق مدمج يتحقق من هوية المستخدم (بصمة/قفل شاشة). يمكن استخدام مفتاح أمان FIDO2 أو تشغيله من هاتف Samsung Galaxy A05 (Android 15).',
  };
}

export async function createMasterKeyPasskey(
  serverOpts: ServerCreationOptionsPayload
): Promise<WebAuthnRegistrationResult> {
  const support = await checkMasterKeyPlatformSupport();
  if (!support.webauthnSupported) {
    throw new Error(support.reasonIfUnsupported || 'WebAuthn غير مدعوم في هذا المتصفح.');
  }

  const pk = serverOpts.publicKey;
  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge: toArrayBuffer(base64urlToUint8Array(pk.challenge)),
      rp: pk.rp,
      user: {
        id: toArrayBuffer(base64urlToUint8Array(pk.user.id)),
        name: pk.user.name,
        displayName: pk.user.displayName,
      },
      pubKeyCredParams: pk.pubKeyCredParams,
      timeout: pk.timeout || 120000,
      attestation: pk.attestation || 'none',
      authenticatorSelection: {
        authenticatorAttachment: pk.authenticatorSelection?.authenticatorAttachment || 'platform',
        residentKey: pk.authenticatorSelection?.residentKey || 'preferred',
        userVerification: 'required',
      },
      excludeCredentials: (pk.excludeCredentials || []).map((item) => ({
        id: toArrayBuffer(base64urlToUint8Array(item.id)),
        type: 'public-key',
        transports: item.transports,
      })),
    },
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error('تم إلغاء إنشاء المفتاح الرئيسي من الجهاز.');
  }

  const response = credential.response as AuthenticatorAttestationResponse;
  if (!response || !response.attestationObject || !response.clientDataJSON) {
    throw new Error('استجابة غير مكتملة من نظام مفاتيح الجهاز.');
  }

  return {
    id: credential.id,
    rawId: arrayBufferToBase64url(credential.rawId),
    attestationObject: arrayBufferToBase64url(response.attestationObject),
    clientDataJSON: arrayBufferToBase64url(response.clientDataJSON),
    authenticatorAttachment: credential.authenticatorAttachment || null,
  };
}

export async function signMasterKeyChallenge(
  serverOpts: ServerRequestOptionsPayload | { challenge: string; rpId: string; timeout?: number; allowCredentials?: Array<{ id: string; type: 'public-key'; transports?: AuthenticatorTransport[] }> }
): Promise<WebAuthnAssertionResult> {
  const support = await checkMasterKeyPlatformSupport();
  if (!support.webauthnSupported) {
    throw new Error(support.reasonIfUnsupported || 'WebAuthn غير مدعوم في هذا المتصفح.');
  }

  const pk = 'publicKey' in serverOpts ? serverOpts.publicKey : serverOpts;
  let credential: PublicKeyCredential | null = null;
  try {
    credential = (await navigator.credentials.get({
      publicKey: {
        challenge: toArrayBuffer(base64urlToUint8Array(pk.challenge)),
        rpId: pk.rpId,
        timeout: pk.timeout || 120000,
        userVerification: 'required',
        allowCredentials: (pk.allowCredentials || []).map((item) => ({
          id: toArrayBuffer(base64urlToUint8Array(item.id)),
          type: 'public-key',
          transports: item.transports,
        })),
      },
    })) as PublicKeyCredential | null;
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (err?.name === 'SecurityError' || /relying party ID|not a registrable domain suffix|related origin/i.test(msg)) {
      throw new Error(
        `مفتاح Passkey المسجل مرتبط بنطاق آخر (${pk.rpId}) لا يمكن التحقق منه على النطاق الحالي (${window.location.hostname}) لعدم توفر ملف /.well-known/webauthn بصيغة application/json على النطاق الأصلي أو عدم دعم المتصفح للربط بين النطاقين.`
      );
    }
    throw err;
  }

  if (!credential) {
    throw new Error('تم إلغاء التحقق الحيوي أو رفضه من الجهاز.');
  }

  const response = credential.response as AuthenticatorAssertionResponse;
  if (!response || !response.authenticatorData || !response.clientDataJSON || !response.signature) {
    throw new Error('بيانات التوقيع الرقمي من المفتاح غير مكتملة.');
  }

  return {
    id: credential.id,
    rawId: arrayBufferToBase64url(credential.rawId),
    authenticatorData: arrayBufferToBase64url(response.authenticatorData),
    clientDataJSON: arrayBufferToBase64url(response.clientDataJSON),
    signature: arrayBufferToBase64url(response.signature),
  };
}
