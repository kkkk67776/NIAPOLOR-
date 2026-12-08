// ECHOX OWNER SECURITY & OS PHONE LOCK (SERVER-SIDE ARGON2ID + HMAC SESSION + WEBAUTHN MASTER KEY)
import {
  createMasterKeyPasskey,
  signMasterKeyChallenge,
  checkMasterKeyPlatformSupport,
  type ServerCreationOptionsPayload,
  type ServerRequestOptionsPayload,
  type WebAuthnAssertionResult,
} from './webauthnMasterKey';

export const DEFAULT_OWNER_EMAIL = '';
export const DEFAULT_OWNER_PHONE = '';

export function getAuthorizedOwnerEmail(): string {
  try {
    const saved = localStorage.getItem('echox_owner_login_email');
    if (saved && saved.trim()) return saved.trim();
  } catch {}
  return '';
}

export function setAuthorizedOwnerEmail(email: string) {
  try {
    localStorage.setItem('echox_owner_login_email', email.trim().toLowerCase());
  } catch (e) {
    console.warn('Storage email write error:', e);
  }
}

export function getAuthorizedOwnerPhone(): string {
  try {
    const saved = localStorage.getItem('echox_owner_phone');
    if (saved && saved.trim()) return saved.trim();
  } catch {}
  return '';
}

export function setAuthorizedOwnerPhone(phone: string) {
  try {
    localStorage.setItem('echox_owner_phone', phone.trim());
  } catch (e) {
    console.warn('Storage phone write error:', e);
  }
}

export const OWNER_EMAIL = DEFAULT_OWNER_EMAIL;
export const OWNER_PHONE_MASKED = '+216 *** *** **';
export const OWNER_PHONE_FULL = DEFAULT_OWNER_PHONE;

export interface OwnerAuthState {
  currentUser: { email: string; uid: string } | null;
  customClaims: { owner?: boolean };
}

export interface OwnerLockConfig {
  lock_type: 'pattern' | 'pin';
  lock_hash: string;
  code_hash?: string;
  updated_at?: string;
  failed_attempts?: Array<{ timestamp: string; type: string }>;
}

// Memory & Session storage key for Google user
const GOOGLE_USER_KEY = 'echox_owner_google_user';
const CUSTOM_CLAIMS_KEY = 'echox_owner_custom_claims';
const OWNER_UNLOCKED_KEY = 'echox_owner_os_unlocked';

export function getOwnerGoogleUser(): { email: string; uid: string } | null {
  try {
    const raw = sessionStorage.getItem(GOOGLE_USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setOwnerGoogleUser(user: { email: string; uid: string } | null) {
  if (user) {
    sessionStorage.setItem(GOOGLE_USER_KEY, JSON.stringify(user));
  } else {
    sessionStorage.removeItem(GOOGLE_USER_KEY);
  }
}

export function getOwnerCustomClaims(): { owner?: boolean } {
  try {
    const raw = sessionStorage.getItem(CUSTOM_CLAIMS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function setOwnerCustomClaims(claims: { owner?: boolean }) {
  sessionStorage.setItem(CUSTOM_CLAIMS_KEY, JSON.stringify(claims));
}

export function isOwnerUnlocked(): boolean {
  return sessionStorage.getItem(OWNER_UNLOCKED_KEY) === 'true';
}

export function setOwnerUnlocked(unlocked: boolean) {
  if (unlocked) {
    sessionStorage.setItem(OWNER_UNLOCKED_KEY, 'true');
    sessionStorage.setItem('echox_owner_code_verified', 'true');
  } else {
    sessionStorage.removeItem(OWNER_UNLOCKED_KEY);
    sessionStorage.removeItem('echox_owner_code_verified');
  }
}

let activeMemorySessionToken: string | null = null;
let lastReauthSessionToken: string | null = null;
let activeCsrfToken: string | null = null;
let activeVaultGateToken: { token: string; expiresAt: number } | null = null;

// Purge any legacy bearer token left in Web Storage from older builds
try {
  if (typeof window !== 'undefined') {
    sessionStorage.removeItem('echox_admin_session_token');
    localStorage.removeItem('echox_admin_session_token');
  }
} catch {}

export function setPendingVaultGateToken(token: string | null) {
  if (token && token.trim()) {
    activeVaultGateToken = {
      token: token.trim(),
      expiresAt: Date.now() + 3 * 60 * 1000,
    };
  } else {
    activeVaultGateToken = null;
  }
}

export function getPendingVaultGateToken(): string | null {
  if (!activeVaultGateToken) return null;
  if (Date.now() > activeVaultGateToken.expiresAt) {
    activeVaultGateToken = null;
    return null;
  }
  return activeVaultGateToken.token;
}

export function clearPendingVaultGateToken() {
  activeVaultGateToken = null;
}

export function consumePendingVaultGateToken(): string | null {
  if (!activeVaultGateToken) return null;
  const { token, expiresAt } = activeVaultGateToken;
  activeVaultGateToken = null;
  if (Date.now() > expiresAt) return null;
  return token;
}

export function hasPendingVaultGateToken(): boolean {
  if (!activeVaultGateToken) return false;
  if (Date.now() > activeVaultGateToken.expiresAt) {
    activeVaultGateToken = null;
    return false;
  }
  return true;
}

function readCookie(name: string): string | null {
  try {
    if (typeof document === 'undefined' || !document.cookie) return null;
    const prefix = `${name}=`;
    for (const part of document.cookie.split(';')) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        const val = decodeURIComponent(trimmed.slice(prefix.length)).trim();
        return val || null;
      }
    }
  } catch {}
  return null;
}

export function setMemorySessionToken(token: string | null) {
  activeMemorySessionToken = token && token.trim() ? token.trim() : null;
}

export function setMemoryCsrfToken(token: string | null) {
  activeCsrfToken = token && token.trim() ? token.trim() : null;
}

export function getCsrfToken(): string | null {
  if (activeCsrfToken) return activeCsrfToken;
  const fromCookie = readCookie('echox_csrf');
  if (fromCookie) {
    activeCsrfToken = fromCookie;
    return fromCookie;
  }
  return null;
}

export function getAdminAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  if (activeMemorySessionToken) {
    headers['Authorization'] = `Bearer ${activeMemorySessionToken}`;
  }
  const csrf = getCsrfToken();
  if (csrf) {
    headers['X-CSRF-Token'] = csrf;
  }
  return headers;
}

export function clearOwnerSecuritySession() {
  activeMemorySessionToken = null;
  lastReauthSessionToken = null;
  activeCsrfToken = null;
  activeVaultGateToken = null;
  try {
    sessionStorage.removeItem('echox_admin_session_token');
    sessionStorage.removeItem(GOOGLE_USER_KEY);
    sessionStorage.removeItem(CUSTOM_CLAIMS_KEY);
    sessionStorage.removeItem(OWNER_UNLOCKED_KEY);
    sessionStorage.removeItem('echox_owner_code_verified');
    sessionStorage.removeItem('echox_owner_session');
    localStorage.removeItem('echox_owner_settings');
    localStorage.removeItem('echox_owner_login_email');
    localStorage.removeItem('echox_owner_phone');
  } catch {}
  if (typeof window !== 'undefined' && (window as any).confirmationResult) {
    delete (window as any).confirmationResult;
  }
}

export function notifySessionExpired() {
  const prevSession = activeMemorySessionToken;
  clearOwnerSecuritySession();
  if (prevSession) {
    lastReauthSessionToken = prevSession;
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('echox_session_expired'));
  }
}

// ==========================================
// 🔐 CRYPTOGRAPHIC SHA-256 HASHING
// ==========================================
export async function hashSecurityInput(input: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(input.trim());
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

// ==========================================
// 📱 FIRESTORE & SERVER CONFIGURATION SYNC
// ==========================================

/**
 * Reads server-side lock status from /api/security/ownerLockConfig.
 * Direct client Firestore access to store_settings is strictly disabled.
 */
export async function fetchOwnerLockConfig(): Promise<{
  configured: boolean;
  config: OwnerLockConfig | null;
  lockedOut?: boolean;
  remainingSeconds?: number;
}> {
  try {
    const res = await fetch('/api/security/ownerLockConfig', { credentials: 'same-origin' });
    if (res.ok) {
      const data = await res.json();
      if (data.configured && (data.lock_hash || data.code_hash)) {
        return {
          configured: true,
          config: {
            lock_type: data.lock_type || 'pattern',
            lock_hash: data.lock_hash || data.code_hash,
            code_hash: data.code_hash || data.lock_hash,
            updated_at: data.updated_at,
            failed_attempts: data.failed_attempts || []
          },
          lockedOut: data.lockedOut,
          remainingSeconds: data.remainingSeconds
        };
      }
      return {
        configured: Boolean(data.configured),
        config: null,
        lockedOut: data.lockedOut,
        remainingSeconds: data.remainingSeconds
      };
    }
  } catch (err) {
    console.warn('[Security] API config fetch notice:', err);
  }

  return { configured: false, config: null };
}

/**
 * Saves lock configuration strictly via authenticated server API.
 */
export async function saveOwnerLockConfig(
  lock_type: 'pattern' | 'pin',
  rawInputOrHash: string,
  isAlreadyHashed: boolean = false
): Promise<{ success: boolean; hash: string; error?: string }> {
  const finalHash = isAlreadyHashed
    ? rawInputOrHash
    : await hashSecurityInput(rawInputOrHash);

  const payload: OwnerLockConfig = {
    lock_type,
    lock_hash: finalHash,
    code_hash: finalHash,
    updated_at: new Date().toISOString(),
  };

  try {
    const res = await fetch('/api/security/saveLockConfig', {
      method: 'POST',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      credentials: 'same-origin',
      body: JSON.stringify(payload)
    });
    const data = await safeReadJson(res);
    if (res.status === 401 || res.status === 403) {
      notifySessionExpired();
      return { success: false, hash: '', error: data.error || 'انتهت جلسة مركز التحكم.' };
    }
    if (!res.ok || !data.success) {
      return { success: false, hash: '', error: data.error || 'تعذر حفظ إعدادات القفل بشكل دائم على الخادم.' };
    }
  } catch {
    return { success: false, hash: '', error: 'تعذر الاتصال بالخادم لحفظ إعدادات القفل.' };
  }

  return { success: true, hash: finalHash };
}

/**
 * Client-side hash check permanently disabled; verification runs strictly on server via Argon2id.
 */
export async function verifyOwnerLockInput(
  _rawInput: string,
  _storedHash: string,
  _type: 'pattern' | 'pin'
): Promise<{
  success: boolean;
  lockedOut?: boolean;
  remainingSeconds?: number;
  attemptsLeft?: number;
  error?: string;
}> {
  return {
    success: false,
    error: 'تم إيقاف التحقق المحلي نهائياً. يرجى استخدام التحقق الخادمي المعتمد via Argon2id.',
  };
}

/**
 * Resets lock configuration strictly via authenticated server API.
 */
export async function resetOwnerLockConfig(): Promise<boolean> {
  try {
    const res = await fetch('/api/security/resetLockConfig', {
      method: 'POST',
      credentials: 'same-origin',
      headers: getAdminAuthHeaders(),
    });
    if (res.status === 401 || res.status === 403) {
      notifySessionExpired();
      return false;
    }
    if (!res.ok) return false;
  } catch {
    return false;
  }

  clearOwnerSecuritySession();
  return true;
}

/**
 * Logs out of all devices and clears server sessions.
 */
export async function logoutAllDevices(): Promise<boolean> {
  let ok = false;
  try {
    const res = await fetch('/api/security/logoutAllDevices', {
      method: 'POST',
      credentials: 'same-origin',
      headers: getAdminAuthHeaders(),
    });
    ok = res.ok;
  } catch (e) {
    console.warn('logoutAllDevices notice:', e);
  }
  clearOwnerSecuritySession();
  return ok;
}

// Backward compatibility helpers
export const isSecurityCodeVerified = isOwnerUnlocked;
export const setSecurityCodeVerified = setOwnerUnlocked;

export async function createOwnerSessionCall(_email: string, _customToken?: string) {
  return {
    success: false,
    error: 'تم تعطيل إنشاء الجلسات المباشرة؛ المصادقة تمر حصرياً عبر /api/security/verifyPin.',
  };
}

export async function refreshCsrfTokenFromServer(): Promise<string | null> {
  try {
    const res = await fetch('/api/security/csrf', {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: activeMemorySessionToken ? { Authorization: `Bearer ${activeMemorySessionToken}` } : {},
    });
    if (!res.ok) return null;
    const data = await safeReadJson(res);
    if (typeof data.csrfToken === 'string' && data.csrfToken) {
      setMemoryCsrfToken(data.csrfToken);
      return data.csrfToken;
    }
  } catch {}
  return getCsrfToken();
}

let inFlightSessionRefresh: Promise<boolean> | null = null;

async function refreshAccessSessionSingleFlight(): Promise<boolean> {
  if (inFlightSessionRefresh) return inFlightSessionRefresh;
  inFlightSessionRefresh = (async () => {
    const res = await refreshSessionTokenServer();
    return Boolean(res.success);
  })().finally(() => {
    inFlightSessionRefresh = null;
  });
  return inFlightSessionRefresh;
}

export async function checkServerSession() {
  try {
    const send = () =>
      fetch('/api/owner/me', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: getAdminAuthHeaders()
      });

    let res = await send();
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      res = await send();
    }
    if (res.status === 401 || res.status === 403) {
      const refreshed = await refreshAccessSessionSingleFlight();
      if (refreshed) {
        res = await send();
      }
    }
    if (!res.ok) return false;
    const data = await res.json();
    const ok = data.authenticated === true && data.owner === true && data.codeVerified === true;
    if (ok && !getCsrfToken()) {
      await refreshCsrfTokenFromServer();
    }
    return ok;
  } catch {
    return false;
  }
}

export async function checkServerSessionPreCode() {
  return checkServerSession();
}

export async function logoutOwnerServer() {
  await logoutAllDevices();
}

export async function sendFirebasePhoneOtp(): Promise<any> { return null; }
export async function confirmFirebasePhoneOtp(): Promise<any> { return null; }
export async function sendOtpCall(): Promise<any> { return { success: false, error: 'Unsupported route' }; }
export async function verifyOtpCall(): Promise<any> { return { success: false, error: 'Unsupported route' }; }
export async function verifySecurityCodeCall(code: string) {
  return await verifyPinServer(code);
}
export async function updateSecurityCodeCall(curr: string, next: string) {
  return await updatePinServer(curr, next);
}
export async function emergencyLockdownCall() {
  return await logoutAllDevices();
}
export async function getSecurityStatusCall() {
  return fetchSecuritySystemStatus();
}

// ==========================================
// 🛡️ SERVER-SIDE ARGON2ID SECURITY CLIENT APIS
// ==========================================

async function safeReadJson(res: Response): Promise<any> {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

async function fetchSecurityPostWithWakeRetry(
  url: string,
  payload: Record<string, unknown>
): Promise<{ res: Response; data: any }> {
  const send = () =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
      body: JSON.stringify(payload)
    });

  let res = await send();
  const isJsonRes = (r: Response) =>
    (r.headers.get('content-type') || '').toLowerCase().includes('application/json');
  for (const waitMs of [2000, 4000, 6000]) {
    if ((res.status !== 502 && res.status !== 503 && res.status !== 504) || isJsonRes(res)) break;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    res = await send();
  }
  const data = await safeReadJson(res);
  return { res, data };
}

export async function verifyAccessCodeServer(code: string): Promise<{
  success: boolean;
  gateToken?: string;
  webauthnLoginAvailable?: boolean;
  lockedOut?: boolean;
  remainingSeconds?: number;
  attemptsLeft?: number;
  httpStatus?: number;
  code?: string;
  error?: string;
}> {
  try {
    const { res, data } = await fetchSecurityPostWithWakeRetry('/api/security/verifyAccessCode', {
      code: code.trim()
    });
    if (res.status >= 500 || res.status === 429 || res.status === 401 || res.status === 400) {
      return {
        success: false,
        lockedOut: Boolean(data?.lockedOut),
        remainingSeconds: typeof data?.remainingSeconds === 'number' ? data.remainingSeconds : undefined,
        attemptsLeft: typeof data?.attemptsLeft === 'number' ? data.attemptsLeft : undefined,
        httpStatus: res.status,
        code: typeof data?.code === 'string' ? data.code : undefined,
        error: typeof data?.error === 'string' ? data.error : undefined,
      };
    }
    if (data.success && typeof data.gateToken === 'string' && data.gateToken) {
      setPendingVaultGateToken(data.gateToken);
    }
    return {
      success: Boolean(data.success),
      gateToken: typeof data.gateToken === 'string' ? data.gateToken : undefined,
      webauthnLoginAvailable: typeof data.webauthnLoginAvailable === 'boolean' ? data.webauthnLoginAvailable : undefined,
      httpStatus: res.status
    };
  } catch {
    return { success: false, httpStatus: 0 };
  }
}

export async function verifyWebAuthnAutoLoginServer(): Promise<{
  success: boolean;
  available?: boolean;
  canRetry?: boolean;
  gateExpired?: boolean;
  fallbackReason?: string;
  riskAssessment?: RiskAssessmentSummary;
  error?: string;
}> {
  try {
    const gateToken = getPendingVaultGateToken();
    const reauthToken = !gateToken ? lastReauthSessionToken : null;
    if (!gateToken && !reauthToken) {
      return {
        success: false,
        available: false,
        canRetry: false,
        gateExpired: true,
        fallbackReason: 'NO_GATE_TOKEN',
      };
    }

    const { res: optRes, data: optData } = await fetchSecurityPostWithWakeRetry(
      '/api/security/webauthn-login/options',
      {
        ...(gateToken ? { gateToken } : {}),
        ...(reauthToken ? { reauthToken } : {}),
      }
    );

    if (optRes.status === 403) {
      return {
        success: false,
        available: false,
        canRetry: false,
        gateExpired: true,
        fallbackReason: 'GATE_TOKEN_EXPIRED',
        error: typeof optData?.error === 'string' ? optData.error : undefined,
      };
    }

    if (!optRes.ok || !optData.success) {
      return {
        success: false,
        available: false,
        canRetry: optRes.status !== 429,
        fallbackReason: String(optData?.reason || optData?.error || `WEBAUTHN_OPTIONS_HTTP_${optRes.status}`),
        error: typeof optData?.error === 'string' ? optData.error : undefined,
      };
    }

    if (!optData.available || !optData.challengeId) {
      return {
        success: false,
        available: false,
        canRetry: false,
        fallbackReason: String(optData?.reason || 'NO_ACTIVE_PRIMARY_DEVICE'),
      };
    }

    const support = await checkMasterKeyPlatformSupport();
    if (!support.webauthnSupported) {
      return {
        success: false,
        available: false,
        canRetry: false,
        fallbackReason: 'WEBAUTHN_UNSUPPORTED',
        error: support.reasonIfUnsupported,
      };
    }
    if (!support.platformAuthenticatorAvailable) {
      return {
        success: false,
        available: false,
        canRetry: false,
        fallbackReason: 'PLATFORM_AUTHENTICATOR_UNAVAILABLE',
        error: support.reasonIfUnsupported,
      };
    }

    let assertion: WebAuthnAssertionResult;
    try {
      assertion = await signMasterKeyChallenge(optData as ServerRequestOptionsPayload);
    } catch (err: any) {
      const errName = typeof err?.name === 'string' ? err.name : '';
      const fallbackReason =
        errName === 'NotAllowedError'
          ? 'WEBAUTHN_CANCELLED_OR_TIMEOUT'
          : errName === 'NotSupportedError'
          ? 'WEBAUTHN_NOT_SUPPORTED'
          : 'WEBAUTHN_CLIENT_FAILED';
      return {
        success: false,
        available: true,
        canRetry: errName !== 'NotSupportedError',
        fallbackReason,
        error: typeof err?.message === 'string' ? err.message : undefined,
      };
    }

    const { res: verRes, data: verData } = await fetchSecurityPostWithWakeRetry(
      '/api/security/webauthn-login/verify',
      {
        ...(gateToken ? { gateToken } : {}),
        ...(reauthToken ? { reauthToken } : {}),
        challengeId: optData.challengeId,
        assertion,
      }
    );

    if (verRes.ok && verData.success) {
      activeVaultGateToken = null;
      lastReauthSessionToken = null;
      setOwnerUnlocked(true);
      if (typeof verData.sessionToken === 'string' && verData.sessionToken) {
        setMemorySessionToken(verData.sessionToken);
      }
      if (typeof verData.csrfToken === 'string' && verData.csrfToken) {
        setMemoryCsrfToken(verData.csrfToken);
      }
      return {
        success: true,
        available: true,
        canRetry: false,
        riskAssessment: verData.riskAssessment,
      };
    }

    if (verRes.status === 403 && !verData?.fallbackToPin) {
      return {
        success: false,
        available: false,
        canRetry: false,
        gateExpired: true,
        fallbackReason: 'GATE_TOKEN_EXPIRED',
        error: typeof verData?.error === 'string' ? verData.error : undefined,
      };
    }

    return {
      success: false,
      available: true,
      canRetry: verRes.status !== 429,
      fallbackReason:
        verRes.status === 429
          ? 'WEBAUTHN_RATE_LIMITED'
          : String(verData?.error || `WEBAUTHN_VERIFY_HTTP_${verRes.status}`),
      error: typeof verData?.error === 'string' ? verData.error : undefined,
    };
  } catch (err: any) {
    return {
      success: false,
      available: false,
      canRetry: false,
      fallbackReason: err?.message || 'WEBAUTHN_EXCEPTION',
    };
  }
}

export async function verifyPinServer(
  pin: string,
  extra?: {
    masterKeyChallengeId?: string;
    masterKeyAssertion?: WebAuthnAssertionResult;
    webauthnFallbackUsed?: boolean;
    webauthnFallbackReason?: string;
  }
): Promise<{
  success: boolean;
  requiresMasterKeyApproval?: boolean;
  approvalId?: string;
  pollSecret?: string;
  challenge?: string;
  expiresAt?: string;
  emailMasked?: string;
  hasActiveMasterKey?: boolean;
  canUseEmailFallback?: boolean;
  message?: string;
  sessionId?: string;
  trustedDeviceId?: string;
  riskAssessment?: RiskAssessmentSummary;
  lockedOut?: boolean;
  remainingSeconds?: number;
  attemptsLeft?: number;
  httpStatus?: number;
  error?: string;
}> {
  try {
    const gateToken = getPendingVaultGateToken();
    const reauthToken = !gateToken ? lastReauthSessionToken : null;
    const payload: Record<string, unknown> = { pin: pin.trim() };
    if (gateToken) payload.gateToken = gateToken;
    if (reauthToken) payload.reauthToken = reauthToken;
    if (extra?.webauthnFallbackUsed) {
      payload.webauthnFallbackUsed = true;
      if (extra.webauthnFallbackReason) payload.webauthnFallbackReason = extra.webauthnFallbackReason;
    }
    if (extra?.masterKeyChallengeId && extra?.masterKeyAssertion) {
      payload.masterKeyChallengeId = extra.masterKeyChallengeId;
      payload.masterKeyAssertion = extra.masterKeyAssertion;
    }

    const { res, data } = await fetchSecurityPostWithWakeRetry('/api/security/verifyPin', payload);
    if (res.status === 503) {
      return {
        success: false,
        httpStatus: 503,
        error:
          data.error ||
          'الخادم الخلفي في وضع الاستيقاظ الآن، يرجى الانتظار 15 ثانية ثم إعادة المحاولة.'
      };
    }
    if (res.status >= 500) {
      return {
        success: false,
        httpStatus: res.status,
        error: data.error || 'تعذر الاتصال بخادم التحقق الخلفي حالياً، يرجى المحاولة بعد لحظات.'
      };
    }
    if (res.status === 202 && data.requiresMasterKeyApproval) {
      activeVaultGateToken = null;
      lastReauthSessionToken = null;
      return {
        ...data,
        success: false,
        requiresMasterKeyApproval: true,
        httpStatus: 202,
      };
    }
    if (data.success) {
      activeVaultGateToken = null;
      lastReauthSessionToken = null;
      setOwnerUnlocked(true);
      if (typeof data.sessionToken === 'string' && data.sessionToken) {
        setMemorySessionToken(data.sessionToken);
      }
      if (typeof data.csrfToken === 'string' && data.csrfToken) {
        setMemoryCsrfToken(data.csrfToken);
      }
    } else if (res.status === 403) {
      activeVaultGateToken = null;
      lastReauthSessionToken = null;
    }
    return {
      ...data,
      success: Boolean(data.success),
      httpStatus: res.status
    };
  } catch (err) {
    console.warn('[Security] verifyPinServer notice:', err);
    return { success: false, httpStatus: 0, error: 'فشل الاتصال بالخادم للتحقق من PIN.' };
  }
}

export interface SensitiveOwnerProofPayload {
  masterKeyProof?: string;
  ownerProofToken?: string;
}

export async function updateAccessCodeServer(
  currentPinOrCode: string,
  newCode: string,
  proofs?: SensitiveOwnerProofPayload
): Promise<{
  success: boolean;
  unauthorized?: boolean;
  requiresMasterKeyAuth?: boolean;
  requiresOwnerProof?: boolean;
  hasActiveMasterKey?: boolean;
  message?: string;
  error?: string;
}> {
  try {
    const headers = getAdminAuthHeaders({ 'Content-Type': 'application/json' });
    if (proofs?.masterKeyProof) headers['X-Master-Key-Proof'] = proofs.masterKeyProof;
    if (proofs?.ownerProofToken) headers['X-Owner-Proof'] = proofs.ownerProofToken;
    const res = await fetch('/api/security/updateAccessCode', {
      method: 'POST',
      headers,
      credentials: 'same-origin',
      body: JSON.stringify({
        currentPinOrCode,
        newCode,
        masterKeyProof: proofs?.masterKeyProof,
        ownerProofToken: proofs?.ownerProofToken,
      })
    });
    const data = await safeReadJson(res);
    if (res.status === 403 && (data.requiresMasterKeyAuth || data.requiresOwnerProof)) {
      return {
        success: false,
        requiresMasterKeyAuth: Boolean(data.requiresMasterKeyAuth),
        requiresOwnerProof: Boolean(data.requiresOwnerProof),
        hasActiveMasterKey: Boolean(data.hasActiveMasterKey),
        error: data.error || 'يتطلب هذا التغيير الحساس مصادقة المفتاح الرئيسي.',
      };
    }
    if (res.status === 401 || res.status === 403) {
      notifySessionExpired();
      return {
        success: false,
        unauthorized: true,
        error: data.error || 'وصول مرفوض: جلسة مركز التحكم مطلوبة أو منتهية.'
      };
    }
    if (!res.ok || !data.success) {
      return {
        success: false,
        error: data.error || 'تعذر حفظ رمز الوصول الجديد بشكل دائم على الخادم.'
      };
    }
    return data;
  } catch {
    return { success: false, error: 'تعذر تحديث رمز الوصول على الخادم.' };
  }
}

export async function updatePinServer(
  currentPin: string,
  newPin: string,
  proofs?: SensitiveOwnerProofPayload
): Promise<{
  success: boolean;
  unauthorized?: boolean;
  requiresMasterKeyAuth?: boolean;
  requiresOwnerProof?: boolean;
  hasActiveMasterKey?: boolean;
  message?: string;
  error?: string;
}> {
  try {
    const headers = getAdminAuthHeaders({ 'Content-Type': 'application/json' });
    if (proofs?.masterKeyProof) headers['X-Master-Key-Proof'] = proofs.masterKeyProof;
    if (proofs?.ownerProofToken) headers['X-Owner-Proof'] = proofs.ownerProofToken;
    const res = await fetch('/api/security/updatePin', {
      method: 'POST',
      headers,
      credentials: 'same-origin',
      body: JSON.stringify({
        currentPin,
        newPin,
        masterKeyProof: proofs?.masterKeyProof,
        ownerProofToken: proofs?.ownerProofToken,
      })
    });
    const data = await safeReadJson(res);
    if (res.status === 403 && (data.requiresMasterKeyAuth || data.requiresOwnerProof)) {
      return {
        success: false,
        requiresMasterKeyAuth: Boolean(data.requiresMasterKeyAuth),
        requiresOwnerProof: Boolean(data.requiresOwnerProof),
        hasActiveMasterKey: Boolean(data.hasActiveMasterKey),
        error: data.error || 'يتطلب تغيير رمز الـ PIN مصادقة المفتاح الرئيسي.',
      };
    }
    if (res.status === 401 || res.status === 403) {
      notifySessionExpired();
      return {
        success: false,
        unauthorized: true,
        error: data.error || 'وصول مرفوض: جلسة مركز التحكم مطلوبة أو منتهية.'
      };
    }
    if (!res.ok || !data.success) {
      return {
        success: false,
        error: data.error || 'تعذر حفظ رمز الـ PIN الجديد بشكل دائم على الخادم.'
      };
    }
    return data;
  } catch {
    return { success: false, error: 'تعذر تحديث رمز الـ PIN على الخادم.' };
  }
}

export async function fetchActiveSessions(): Promise<{
  sessions: Array<{ id: string; ip: string; userAgent: string; createdAt: string; isCurrent: boolean }>;
  securityEngine: string;
  unauthorized?: boolean;
}> {
  try {
    const res = await fetch('/api/security/sessions', {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: getAdminAuthHeaders()
    });
    if (res.status === 401 || res.status === 403) {
      return { sessions: [], securityEngine: 'Argon2id', unauthorized: true };
    }
    if (res.ok) {
      return await res.json();
    }
  } catch {}
  return { sessions: [], securityEngine: 'Argon2id' };
}

export async function revokeAllSessionsServer(): Promise<{ success: boolean; unauthorized?: boolean; message: string }> {
  try {
    const res = await fetch('/api/security/logoutAllDevices', {
      method: 'POST',
      credentials: 'same-origin',
      headers: getAdminAuthHeaders()
    });
    const data = await safeReadJson(res);
    if (res.status === 401 || res.status === 403) {
      notifySessionExpired();
      return { success: false, unauthorized: true, message: data.error || 'انتهت صلاحية الجلسة.' };
    }
    clearOwnerSecuritySession();
    return data;
  } catch {
    return { success: false, message: 'فشل إنهاء الجلسات.' };
  }
}

export async function fetchSecuritySystemStatus(): Promise<any> {
  try {
    const res = await fetch('/api/security/systemStatus', { credentials: 'same-origin' });
    if (res.ok) return await res.json();
  } catch {}
  return { argon2idEnabled: true, serverSideEnforced: true };
}

// ==========================================
// 🏰 SECRET CONTROL ROOM APIS
// ==========================================

export type SecurityAuditSeverity = 'info' | 'warning' | 'critical';

export interface SecurityAuditLogEntry {
  seq: number;
  id: string;
  timestamp: string;
  event: string;
  severity: SecurityAuditSeverity;
  actor: string;
  ip: string;
  summary: string;
  meta?: Record<string, string | number | boolean>;
  prevHash: string;
  entryHash: string;
}

export interface SystemIntegrityCheck {
  id: string;
  label: string;
  passed: boolean;
  severity: 'ok' | 'warning' | 'critical';
  detail: string;
}

export interface SystemIntegrityReport {
  checkedAt: string;
  overallStatus: 'healthy' | 'warning' | 'critical';
  checks: SystemIntegrityCheck[];
  auditChain: { intact: boolean; totalEntries: number; brokenAtSeq?: number; latestHash: string };
  quarantineActiveCount: number;
  snapshotsCount: number;
}

export interface QuarantineVaultItem {
  id: string;
  createdAt: string;
  source: string;
  reason: string;
  severity: 'warning' | 'critical';
  actorIp: string;
  mimeDeclared: string;
  payloadHash: string;
  payloadPreview: string;
  status: 'quarantined' | 'purged';
  purgedAt?: string;
}

export interface RecoverySnapshotSummary {
  snapshotId: string;
  label: string;
  kind: 'manual' | 'pre_restore';
  createdAt: string;
  createdBy: string;
  payloadSha256: string;
  productsCount: number;
  companiesCount: number;
  ordersCount: number;
}

export interface RecoveryDryRunSectionDiff {
  currentCount: number;
  incomingCount: number;
  added: number;
  updated: number;
  removed: number;
}

export interface RecoveryDryRunResult {
  validToApply: boolean;
  signatureValid: boolean;
  schemaErrors: string[];
  warnings: string[];
  quarantinedItems: number;
  diff: {
    products: RecoveryDryRunSectionDiff;
    companies: RecoveryDryRunSectionDiff;
    categories: RecoveryDryRunSectionDiff;
    banners: RecoveryDryRunSectionDiff;
    orders: RecoveryDryRunSectionDiff;
    siteSettingsChanged: boolean;
    chatConfigChanged: boolean;
    notificationSettingsChanged: boolean;
  };
}

export async function fetchSecurityAuditLogs(limit = 100, severity?: string): Promise<{
  success: boolean;
  entries: SecurityAuditLogEntry[];
  chainIntact: boolean;
  totalEntries: number;
  brokenAtSeq?: number;
  unauthorized?: boolean;
  error?: string;
}> {
  try {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (severity && severity !== 'all') qs.set('severity', severity);
    const res = await fetch(`/api/admin/security/audit-logs?${qs.toString()}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: getAdminAuthHeaders(),
    });
    const data = await safeReadJson(res);
    if (res.status === 401 || res.status === 403) {
      notifySessionExpired();
      return { success: false, entries: [], chainIntact: false, totalEntries: 0, unauthorized: true, error: data.error };
    }
    if (!res.ok) return { success: false, entries: [], chainIntact: false, totalEntries: 0, error: data.error };
    return {
      success: Boolean(data.success),
      entries: Array.isArray(data.entries) ? data.entries : [],
      chainIntact: Boolean(data.chainIntact),
      totalEntries: Number(data.totalEntries || 0),
      brokenAtSeq: data.brokenAtSeq,
    };
  } catch {
    return { success: false, entries: [], chainIntact: false, totalEntries: 0, error: 'تعذر تحميل سجل التدقيق الأمني.' };
  }
}

export async function fetchSystemIntegrityAudit(): Promise<{
  success: boolean;
  report?: SystemIntegrityReport;
  persistenceStatus?: Record<string, unknown>;
  unauthorized?: boolean;
  error?: string;
}> {
  try {
    const res = await fetch('/api/admin/security/integrity', {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: getAdminAuthHeaders(),
    });
    const data = await safeReadJson(res);
    if (res.status === 401 || res.status === 403) {
      notifySessionExpired();
      return { success: false, unauthorized: true, error: data.error };
    }
    if (!res.ok) return { success: false, error: data.error || 'تعذر تنفيذ فحص السلامة.' };
    return {
      success: Boolean(data.success),
      report: data.report,
      persistenceStatus: data.persistenceStatus,
    };
  } catch {
    return { success: false, error: 'تعذر الاتصال بخدمة فحص السلامة.' };
  }
}

export async function fetchSecurityQuarantine(): Promise<{
  success: boolean;
  items: QuarantineVaultItem[];
  activeCount: number;
  unauthorized?: boolean;
  error?: string;
}> {
  try {
    const res = await fetch('/api/admin/security/quarantine', {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: getAdminAuthHeaders(),
    });
    const data = await safeReadJson(res);
    if (res.status === 401 || res.status === 403) {
      notifySessionExpired();
      return { success: false, items: [], activeCount: 0, unauthorized: true, error: data.error };
    }
    if (!res.ok) return { success: false, items: [], activeCount: 0, error: data.error };
    return {
      success: Boolean(data.success),
      items: Array.isArray(data.items) ? data.items : [],
      activeCount: Number(data.activeCount || 0),
    };
  } catch {
    return { success: false, items: [], activeCount: 0, error: 'تعذر جلب خزينة الحجر الأمني.' };
  }
}

export async function actOnQuarantineItem(
  id: string,
  action: 'inspect' | 'purge'
): Promise<{ success: boolean; item?: QuarantineVaultItem; error?: string }> {
  try {
    const res = await fetch(`/api/admin/security/quarantine/${encodeURIComponent(id)}/action`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ action }),
    });
    const data = await safeReadJson(res);
    if (res.status === 401 || res.status === 403) {
      notifySessionExpired();
      return { success: false, error: data.error || 'الجلسة منتهية.' };
    }
    if (!res.ok || !data.success) {
      return { success: false, error: data.error || 'فشل تنفيذ الإجراء على عنصر الحجر.' };
    }
    return { success: true, item: data.item };
  } catch {
    return { success: false, error: 'تعذر الاتصال بالخادم.' };
  }
}

export async function listServerBackupSnapshots(): Promise<{
  success: boolean;
  snapshots: RecoverySnapshotSummary[];
  unauthorized?: boolean;
  error?: string;
}> {
  try {
    const res = await fetch('/api/admin/security/backup/snapshots', {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: getAdminAuthHeaders(),
    });
    const data = await safeReadJson(res);
    if (res.status === 401 || res.status === 403) {
      notifySessionExpired();
      return { success: false, snapshots: [], unauthorized: true, error: data.error };
    }
    if (!res.ok) return { success: false, snapshots: [], error: data.error };
    return {
      success: Boolean(data.success),
      snapshots: Array.isArray(data.snapshots) ? data.snapshots : [],
    };
  } catch {
    return { success: false, snapshots: [], error: 'تعذر تحميل اللقطات الاحتياطية.' };
  }
}

export async function createServerSignedBackup(
  confirmPin: string,
  label?: string
): Promise<{
  success: boolean;
  snapshot?: any;
  snapshots?: RecoverySnapshotSummary[];
  requiresPinConfirmation?: boolean;
  error?: string;
}> {
  try {
    const res = await fetch('/api/admin/security/backup/create', {
      method: 'POST',
      credentials: 'same-origin',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ confirmPin, label }),
    });
    const data = await safeReadJson(res);
    if (res.status === 401) {
      notifySessionExpired();
      return { success: false, error: data.error };
    }
    if (!res.ok || !data.success) {
      return {
        success: false,
        requiresPinConfirmation: Boolean(data.requiresPinConfirmation),
        error: data.error || 'تعذر إنشاء اللقطة الاحتياطية الموقعة.',
      };
    }
    return {
      success: true,
      snapshot: data.snapshot,
      snapshots: data.snapshots,
    };
  } catch {
    return { success: false, error: 'فشل الاتصال بالخادم لإنشاء اللقطة.' };
  }
}

export async function dryRunServerRecovery(params: {
  snapshotId?: string;
  bundle?: unknown;
}): Promise<{ success: boolean; dryRun?: RecoveryDryRunResult; error?: string }> {
  try {
    const res = await fetch('/api/admin/security/backup/dry-run', {
      method: 'POST',
      credentials: 'same-origin',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(params),
    });
    const data = await safeReadJson(res);
    if (res.status === 401) {
      notifySessionExpired();
      return { success: false, error: data.error };
    }
    if (!res.ok || !data.success) {
      return { success: false, error: data.error || 'فشل الفحص المبدئي للنسخة الاحتياطية.' };
    }
    return { success: true, dryRun: data.dryRun };
  } catch {
    return { success: false, error: 'فشل الاتصال بالخادم أثناء الفحص المبدئي.' };
  }
}

export async function applyServerRecovery(params: {
  confirmPin: string;
  snapshotId?: string;
  bundle?: unknown;
  allowUnsigned?: boolean;
}): Promise<{
  success: boolean;
  preRestoreSnapshotId?: string;
  dryRun?: RecoveryDryRunResult;
  snapshots?: RecoverySnapshotSummary[];
  requiresPinConfirmation?: boolean;
  message?: string;
  error?: string;
}> {
  try {
    const res = await fetch('/api/admin/security/backup/restore', {
      method: 'POST',
      credentials: 'same-origin',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(params),
    });
    const data = await safeReadJson(res);
    if (res.status === 401) {
      notifySessionExpired();
      return { success: false, error: data.error };
    }
    if (!res.ok || !data.success) {
      return {
        success: false,
        requiresPinConfirmation: Boolean(data.requiresPinConfirmation),
        dryRun: data.dryRun,
        error: data.error || 'فشل تطبيق الاستعادة على الخادم.',
      };
    }
    return {
      success: true,
      preRestoreSnapshotId: data.preRestoreSnapshotId,
      dryRun: data.dryRun,
      snapshots: data.snapshots,
      message: data.message,
    };
  } catch {
    return { success: false, error: 'فشل الاتصال بالخادم أثناء الاستعادة.' };
  }
}

export async function rollbackServerRecovery(
  confirmPin: string,
  snapshotId?: string
): Promise<{
  success: boolean;
  restoredSnapshotId?: string;
  snapshots?: RecoverySnapshotSummary[];
  requiresPinConfirmation?: boolean;
  message?: string;
  error?: string;
}> {
  try {
    const res = await fetch('/api/admin/security/backup/rollback', {
      method: 'POST',
      credentials: 'same-origin',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ confirmPin, snapshotId }),
    });
    const data = await safeReadJson(res);
    if (res.status === 401) {
      notifySessionExpired();
      return { success: false, error: data.error };
    }
    if (!res.ok || !data.success) {
      return {
        success: false,
        requiresPinConfirmation: Boolean(data.requiresPinConfirmation),
        error: data.error || 'تعذر تنفيذ التراجع.',
      };
    }
    return {
      success: true,
      restoredSnapshotId: data.restoredSnapshotId,
      snapshots: data.snapshots,
      message: data.message,
    };
  } catch {
    return { success: false, error: 'تعذر الاتصال بالخادم لتنفيذ التراجع.' };
  }
}

// ==========================================
// 🔑 NIAPOLOR MASTER KEY & OWNER PROTECTION CENTER APIS
// ==========================================

export interface MasterKeySummary {
  keyId: string;
  label: string;
  deviceModelLabel: string;
  osLabel: string;
  deviceType?: 'mobile' | 'desktop' | 'tablet';
  browser?: string;
  publicKeyFingerprint: string;
  coseAlg: number;
  authenticatorAttachment: string;
  isPrimaryMasterKey?: boolean;
  primaryActivatedAt?: string;
  userPresent?: boolean;
  userVerified?: boolean;
  backupEligible?: boolean;
  backupState?: boolean;
  isDeviceBound?: boolean;
  createdAt: string;
  lastUsedAt: string;
  lastIp?: string;
  revokedAt?: string | null;
  revokedReason?: string | null;
  signCount: number;
}

export interface PrimaryDeviceCooldownSummary {
  hasActivePrimary: boolean;
  activePrimaryCount: number;
  primaryActivatedAt?: string;
  cooldownActive: boolean;
  unlocksAt?: number;
  waitRemainingMs: number;
}

export interface RiskAssessmentSummary {
  id: string;
  assessedAt: string;
  authMethod: 'webauthn' | 'pin' | 'master_key_approval' | 'recovery';
  score: number;
  level: 'low' | 'medium' | 'high';
  decision: 'allow' | 'monitor' | 'step_up_required';
  factors: string[];
  trustedDevice: boolean;
  ip?: string;
  userAgentSummary?: string;
}

export interface PendingSecurityExportSummary {
  exportId: string;
  requestedAt: string;
  unlockAt: number;
  deviceTrusted: boolean;
  status: 'pending' | 'ready' | 'downloaded' | 'cancelled';
  downloadedAt?: string;
}

export interface ManualRecoveryRequestSummary {
  requestId: string;
  createdAt: string;
  ip: string;
  reason: string;
  status: 'pending_manual_review' | 'approved_by_owner' | 'rejected';
  resolvedAt?: string;
}

export interface PendingMasterKeyApprovalSummary {
  approvalId: string;
  kind: 'device_login' | 'sensitive_action';
  actionLabel?: string;
  challenge: string;
  rpId?: string;
  allowCredentialIds?: string[];
  requestDevice: {
    defaultName: string;
    deviceType: 'mobile' | 'desktop' | 'tablet';
    browser: string;
    userAgentSummary: string;
    ip: string;
  };
  status: 'pending' | 'approved' | 'rejected' | 'expired' | 'consumed';
  trustDeviceRequested?: boolean;
  createdAt: string;
  expiresAt: number | string;
  decidedAt?: string | null;
  decidedByKeyId?: string | null;
}

export interface TrustedDeviceSummary {
  deviceId: string;
  name: string;
  deviceType: 'mobile' | 'desktop' | 'tablet';
  browser: string;
  lastIp: string;
  firstRegisteredAt: string;
  lastAccessedAt: string;
  trusted: boolean;
  revokedAt?: string | null;
  revokedReason?: string | null;
  isCurrent: boolean;
}

export interface PersistentAdminSessionSummary {
  id: string;
  sessionIdPrefix: string;
  deviceId?: string;
  deviceName: string;
  deviceType: 'mobile' | 'desktop' | 'tablet';
  browser: string;
  ip: string;
  userAgent: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: number | string;
  refreshGeneration: number;
  isCurrent: boolean;
}

export interface OwnerNotificationLogEntry {
  id: string;
  timestamp: string;
  eventType: string;
  toEmailMasked: string;
  subject: string;
  delivered: boolean;
  provider: string;
  detail?: string;
}

export interface EmailDeliveryStatusInfo {
  configured: boolean;
  provider: 'resend' | 'brevo' | 'webhook' | 'test_sink' | 'unconfigured';
  senderEmail: string | null;
}

export interface OwnerSecurityOverview {
  ownerEmail: string;
  ownerEmailMasked: string;
  emailVerified: boolean;
  emailVerifiedAt?: string | null;
  ownerIdentityInitialized?: boolean;
  enforceTrustedDeviceVerification: boolean;
  hasActiveMasterKey: boolean;
  primaryDeviceCooldown?: PrimaryDeviceCooldownSummary;
  masterKeys: MasterKeySummary[];
  pendingApprovals: PendingMasterKeyApprovalSummary[];
  hasIndependentPassphrase: boolean;
  hasSecondaryRecovery: boolean;
  recoveryCodesRemaining: number;
  recoveryCodesTotal: number;
  recoveryCodesGeneratedAt?: string | null;
  currentDeviceId?: string;
  currentDeviceTrusted?: boolean;
  trustedDevices: TrustedDeviceSummary[];
  activeSessions: PersistentAdminSessionSummary[];
  recentNotifications: OwnerNotificationLogEntry[];
  lastRiskAssessment?: RiskAssessmentSummary;
  riskHistory?: RiskAssessmentSummary[];
  pendingSecurityExports?: PendingSecurityExportSummary[];
  manualRecoveryRequests?: ManualRecoveryRequestSummary[];
  emailDelivery: EmailDeliveryStatusInfo;
  lastRecoveryAt?: string;
}

export async function fetchOwnerSecurityOverview(): Promise<{
  success: boolean;
  overview?: OwnerSecurityOverview;
  auditLogs?: SecurityAuditLogEntry[];
  persistence?: Record<string, unknown>;
  unauthorized?: boolean;
  error?: string;
}> {
  try {
    const res = await fetch('/api/owner-security/overview', {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: getAdminAuthHeaders(),
    });
    const data = await safeReadJson(res);
    if (res.status === 401 || res.status === 403) {
      return { success: false, unauthorized: true, error: data.error };
    }
    if (!res.ok || !data.success) {
      return { success: false, error: data.error || 'تعذر تحميل بيانات مركز أمان المالك.' };
    }
    const rawAudit = data.auditLogs;
    const normalizedAuditLogs: SecurityAuditLogEntry[] = Array.isArray(rawAudit)
      ? rawAudit
      : Array.isArray(rawAudit?.entries)
      ? rawAudit.entries
      : [];
    const rawOverview = data.overview;
    const normalizedOverview: OwnerSecurityOverview | undefined = rawOverview
      ? {
          ...rawOverview,
          masterKeys: Array.isArray(rawOverview.masterKeys) ? rawOverview.masterKeys : [],
          pendingApprovals: Array.isArray(rawOverview.pendingApprovals) ? rawOverview.pendingApprovals : [],
          trustedDevices: Array.isArray(rawOverview.trustedDevices) ? rawOverview.trustedDevices : [],
          activeSessions: Array.isArray(rawOverview.activeSessions) ? rawOverview.activeSessions : [],
          riskHistory: Array.isArray(rawOverview.riskHistory) ? rawOverview.riskHistory : [],
          pendingSecurityExports: Array.isArray(rawOverview.pendingSecurityExports)
            ? rawOverview.pendingSecurityExports
            : [],
          manualRecoveryRequests: Array.isArray(rawOverview.manualRecoveryRequests)
            ? rawOverview.manualRecoveryRequests
            : [],
          recentNotifications: Array.isArray(rawOverview.recentNotifications)
            ? rawOverview.recentNotifications.map((n: any) => ({
                id: String(n?.id || ''),
                timestamp: String(n?.timestamp || n?.createdAt || ''),
                eventType: String(n?.eventType || ''),
                toEmailMasked: String(n?.toEmailMasked || n?.recipient || ''),
                subject: String(n?.subject || ''),
                delivered: typeof n?.delivered === 'boolean' ? n.delivered : n?.status === 'sent',
                provider: String(n?.provider || 'unconfigured'),
                detail: typeof n?.detail === 'string' ? n.detail : typeof n?.error === 'string' ? n.error : undefined,
              }))
            : [],
        }
      : undefined;
    return {
      success: true,
      overview: normalizedOverview,
      auditLogs: normalizedAuditLogs,
      persistence: data.persistence,
    };
  } catch {
    return { success: false, error: 'تعذر الاتصال بخادم أمان المالك.' };
  }
}

async function postOwnerSecurityJson(
  url: string,
  payload: Record<string, unknown>,
  opts: {
    skipAdminAuth?: boolean;
    retryWake?: boolean;
    extraHeaders?: Record<string, string>;
  } = {}
): Promise<{ res: Response; data: any }> {
  if (!opts.skipAdminAuth && !getCsrfToken()) {
    await refreshCsrfTokenFromServer();
  }

  const send = () => {
    const headers = opts.skipAdminAuth
      ? { 'Content-Type': 'application/json', ...(opts.extraHeaders || {}) }
      : getAdminAuthHeaders({ 'Content-Type': 'application/json', ...(opts.extraHeaders || {}) });
    return fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers,
      body: JSON.stringify(payload),
    });
  };

  let res = await send();
  if (opts.retryWake) {
    for (const waitMs of [2000, 4000, 6000]) {
      if (res.status !== 502 && res.status !== 503 && res.status !== 504) break;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      res = await send();
    }
  }
  if (!opts.skipAdminAuth && res.status === 403) {
    await refreshCsrfTokenFromServer();
    res = await send();
  }
  const data = await safeReadJson(res);
  return { res, data };
}

export async function registerMasterKeyFlow(params: {
  label?: string;
  deviceModelLabel?: string;
  osLabel?: string;
  isReplacement?: boolean;
  recoveryOnboardingToken?: string;
  masterKeyProof?: string;
  ownerProofToken?: string;
}): Promise<{
  success: boolean;
  masterKey?: MasterKeySummary;
  revokedOldCount?: number;
  requiresMasterKeyAuth?: boolean;
  requiresOwnerProof?: boolean;
  error?: string;
}> {
  try {
    const support = await checkMasterKeyPlatformSupport();
    if (!support.webauthnSupported) {
      return { success: false, error: support.reasonIfUnsupported };
    }
    const extraHeaders: Record<string, string> = {};
    if (params.masterKeyProof) extraHeaders['X-Master-Key-Proof'] = params.masterKeyProof;
    if (params.ownerProofToken) extraHeaders['X-Owner-Proof'] = params.ownerProofToken;

    const { res: optRes, data: optData } = await postOwnerSecurityJson(
      '/api/owner-security/master-key/register/options',
      {
        label: params.label,
        deviceModelLabel: params.deviceModelLabel || 'Samsung Galaxy A05',
        osLabel: params.osLabel || 'Android 15',
        isReplacement: Boolean(params.isReplacement),
        recoveryOnboardingToken: params.recoveryOnboardingToken,
        masterKeyProof: params.masterKeyProof,
        ownerProofToken: params.ownerProofToken,
      },
      {
        skipAdminAuth: Boolean(params.recoveryOnboardingToken),
        retryWake: true,
        extraHeaders,
      }
    );
    if (!optRes.ok || !optData.success) {
      return {
        success: false,
        requiresMasterKeyAuth: Boolean(optData.requiresMasterKeyAuth),
        requiresOwnerProof: Boolean(optData.requiresOwnerProof),
        error: optData.error || 'تعذر تهيئة تحدي تسجيل المفتاح الرئيسي.',
      };
    }

    const credential = await createMasterKeyPasskey(optData as ServerCreationOptionsPayload);

    const { res: verRes, data: verData } = await postOwnerSecurityJson(
      '/api/owner-security/master-key/register/verify',
      {
        challengeId: optData.challengeId,
        credential,
        label: params.label,
        deviceModelLabel: params.deviceModelLabel || 'Samsung Galaxy A05',
        osLabel: params.osLabel || 'Android 15',
        authenticatorAttachment: credential.authenticatorAttachment || 'platform',
        recoveryOnboardingToken: params.recoveryOnboardingToken,
      },
      {
        skipAdminAuth: Boolean(params.recoveryOnboardingToken),
        retryWake: false,
      }
    );
    if (!verRes.ok || !verData.success || !verData.masterKey || verData.persistenceConfirmed === false) {
      return {
        success: false,
        error: verData.error || 'فشل التحقق التشفيري أو تأكيد الحفظ الدائم للمفتاح الرئيسي على الخادم.',
      };
    }
    return {
      success: true,
      masterKey: verData.masterKey,
      revokedOldCount: verData.revokedOldCount || 0,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'تم إلغاء أو فشل تسجيل المفتاح الرئيسي على الجهاز.' };
  }
}

export async function obtainMasterKeyStepUpProof(actionLabel: string): Promise<{
  success: boolean;
  masterKeyProof?: string;
  keyId?: string;
  noActiveMasterKey?: boolean;
  error?: string;
}> {
  try {
    const optRes = await fetch('/api/owner-security/master-key/stepup/options', {
      method: 'POST',
      credentials: 'same-origin',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ actionLabel }),
    });
    const optData = await safeReadJson(optRes);
    if (optRes.status === 404) {
      return { success: false, noActiveMasterKey: true, error: optData.error };
    }
    if (!optRes.ok || !optData.success) {
      return { success: false, error: optData.error || 'تعذر بدء تحدي المفتاح الرئيسي.' };
    }

    const assertion = await signMasterKeyChallenge(optData as ServerRequestOptionsPayload);

    const verRes = await fetch('/api/owner-security/master-key/stepup/verify', {
      method: 'POST',
      credentials: 'same-origin',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        challengeId: optData.challengeId,
        assertion,
      }),
    });
    const verData = await safeReadJson(verRes);
    if (!verRes.ok || !verData.success) {
      return { success: false, error: verData.error || 'فشل التحقق التشفيري من توقيع المفتاح الرئيسي.' };
    }
    return {
      success: true,
      masterKeyProof: verData.masterKeyProof,
      keyId: verData.keyId,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'تعذر إتمام التوقيع بالبصمة من هذا المتصفح.' };
  }
}

export async function createCrossDeviceMasterKeyChallenge(actionLabel: string): Promise<{
  success: boolean;
  approvalId?: string;
  pollSecret?: string;
  challenge?: string;
  expiresAt?: string;
  error?: string;
}> {
  try {
    const res = await fetch('/api/owner-security/master-key/approval/create-challenge', {
      method: 'POST',
      credentials: 'same-origin',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ actionLabel }),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return { success: false, error: data.error || 'تعذر إنشاء طلب موافقة لهاتف المالك.' };
    }
    return data;
  } catch {
    return { success: false, error: 'تعذر إنشاء طلب الموافقة عن بُعد.' };
  }
}

export async function revokeMasterKeyServer(params: {
  keyId: string;
  reason?: string;
  masterKeyProof?: string;
  ownerProofToken?: string;
  recoveryCode?: string;
  ownerPassphrase?: string;
}): Promise<{
  success: boolean;
  requiresMasterKeyAuth?: boolean;
  requiresOwnerProof?: boolean;
  message?: string;
  error?: string;
}> {
  try {
    const headers = getAdminAuthHeaders({ 'Content-Type': 'application/json' });
    if (params.masterKeyProof) headers['X-Master-Key-Proof'] = params.masterKeyProof;
    if (params.ownerProofToken) headers['X-Owner-Proof'] = params.ownerProofToken;
    const res = await fetch('/api/owner-security/master-key/revoke', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify(params),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return {
        success: false,
        requiresMasterKeyAuth: Boolean(data.requiresMasterKeyAuth),
        requiresOwnerProof: Boolean(data.requiresOwnerProof),
        error: data.error || 'تعذر إبطال المفتاح الرئيسي.',
      };
    }
    return { success: true, message: data.message };
  } catch {
    return { success: false, error: 'تعذر الاتصال بالخادم لإبطال المفتاح الرئيسي.' };
  }
}

export async function authenticateMasterKeyPhoneQueue(): Promise<{
  success: boolean;
  phoneAuthToken?: string;
  pendingApprovals?: PendingMasterKeyApprovalSummary[];
  error?: string;
}> {
  try {
    const optRes = await fetch('/api/owner-security/master-key/approval/phone-auth/options', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const optData = await safeReadJson(optRes);
    if (!optRes.ok || !optData.success) {
      return { success: false, error: optData.error || 'لا يوجد مفتاح رئيسي نشط أو تعذر تهيئة التحدي.' };
    }

    const assertion = await signMasterKeyChallenge(optData as ServerRequestOptionsPayload);

    const verRes = await fetch('/api/owner-security/master-key/approval/phone-auth/verify', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        challengeId: optData.challengeId,
        assertion,
      }),
    });
    const verData = await safeReadJson(verRes);
    if (!verRes.ok || !verData.success) {
      return { success: false, error: verData.error || 'فشل التحقق من هوية الهاتف الرئيسي.' };
    }
    return {
      success: true,
      phoneAuthToken: verData.phoneAuthToken,
      pendingApprovals: Array.isArray(verData.pendingApprovals) ? verData.pendingApprovals : [],
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'تم إلغاء مصادقة الهاتف الرئيسي.' };
  }
}

export async function fetchPendingMasterKeyApprovals(phoneAuthToken?: string): Promise<{
  success: boolean;
  pendingApprovals: PendingMasterKeyApprovalSummary[];
  error?: string;
}> {
  try {
    const headers = phoneAuthToken
      ? { 'X-Master-Key-Phone-Token': phoneAuthToken }
      : getAdminAuthHeaders();
    const res = await fetch('/api/owner-security/master-key/approval/pending', {
      credentials: 'same-origin',
      cache: 'no-store',
      headers,
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return { success: false, pendingApprovals: [], error: data.error };
    }
    return {
      success: true,
      pendingApprovals: Array.isArray(data.pendingApprovals) ? data.pendingApprovals : [],
    };
  } catch {
    return { success: false, pendingApprovals: [], error: 'تعذر جلب طلبات الموافقة المعلقة.' };
  }
}

export async function decideMasterKeyApprovalServer(params: {
  approval: PendingMasterKeyApprovalSummary;
  decision: 'approve' | 'reject';
  trustDevice?: boolean;
  phoneAuthToken?: string;
}): Promise<{ success: boolean; status?: string; message?: string; error?: string }> {
  try {
    let assertion: WebAuthnAssertionResult | undefined;
    if (params.decision === 'approve') {
      const rpId = params.approval.rpId || window.location.hostname;
      assertion = await signMasterKeyChallenge({
        challenge: params.approval.challenge,
        rpId,
        timeout: 120000,
      });
    }
    const headers = params.phoneAuthToken
      ? { 'Content-Type': 'application/json' }
      : getAdminAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch('/api/owner-security/master-key/approval/decide', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({
        approvalId: params.approval.approvalId,
        decision: params.decision,
        trustDevice: Boolean(params.trustDevice),
        assertion,
        phoneAuthToken: params.phoneAuthToken,
      }),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return { success: false, error: data.error || 'تعذر تنفيذ قرار المفتاح الرئيسي.' };
    }
    return { success: true, status: data.status, message: data.message };
  } catch (err: any) {
    return { success: false, error: err?.message || 'تم إلغاء توقيع الموافقة.' };
  }
}

export async function pollMasterKeyApprovalStatus(
  approvalId: string,
  pollSecret: string
): Promise<{
  success: boolean;
  status?: 'pending' | 'approved' | 'rejected' | 'expired' | 'consumed';
  kind?: 'device_login' | 'sensitive_action';
  expiresAt?: string;
  error?: string;
}> {
  try {
    const res = await fetch('/api/owner-security/master-key/approval/status', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approvalId, pollSecret }),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return { success: false, error: data.error };
    }
    return data;
  } catch {
    return { success: false, error: 'تعذر التحقق من حالة الموافقة.' };
  }
}

export async function completeMasterKeyApprovalLogin(params: {
  approvalId: string;
  pollSecret: string;
  trustDeviceName?: string;
}): Promise<{
  success: boolean;
  kind?: 'device_login' | 'sensitive_action';
  masterKeyProof?: string;
  sessionId?: string;
  trustedDeviceId?: string;
  message?: string;
  error?: string;
}> {
  try {
    const res = await fetch('/api/owner-security/master-key/approval/complete', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return { success: false, error: data.error || 'تعذر استكمال العملية بعد الموافقة.' };
    }
    if (data.kind === 'device_login') {
      setOwnerUnlocked(true);
      if (typeof data.sessionToken === 'string' && data.sessionToken) {
        setMemorySessionToken(data.sessionToken);
      }
      if (typeof data.csrfToken === 'string' && data.csrfToken) {
        setMemoryCsrfToken(data.csrfToken);
      }
    }
    return data;
  } catch {
    return { success: false, error: 'تعذر الاتصال بالخادم لاستكمال تسجيل الدخول.' };
  }
}

export async function sendFallbackOtpServer(): Promise<{
  success: boolean;
  challengeId?: string;
  expiresAt?: string;
  emailMasked?: string;
  delivery?: { delivered: boolean; configured: boolean; provider: string; error?: string };
  error?: string;
}> {
  try {
    const res = await fetch('/api/owner-security/master-key/approval/fallback-otp/send', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return { success: false, error: data.error || 'تعذر إرسال رمز البريد الاحتياطي.' };
    }
    return data;
  } catch {
    return { success: false, error: 'تعذر الاتصال بالخادم لإرسال الرمز.' };
  }
}

export async function verifyFallbackOtpServer(params: {
  approvalId: string;
  pollSecret: string;
  challengeId: string;
  emailOtp: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const res = await fetch('/api/owner-security/master-key/approval/fallback-otp/verify', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return { success: false, error: data.error || 'رمز التحقق عبر البريد غير صحيح.' };
    }
    return { success: true };
  } catch {
    return { success: false, error: 'تعذر التحقق من الرمز.' };
  }
}

export async function fetchOwnerPersistentSessions(): Promise<{
  success: boolean;
  sessions: PersistentAdminSessionSummary[];
  error?: string;
}> {
  try {
    const res = await fetch('/api/owner-security/sessions', {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: getAdminAuthHeaders(),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return { success: false, sessions: [], error: data.error };
    }
    return { success: true, sessions: Array.isArray(data.sessions) ? data.sessions : [] };
  } catch {
    return { success: false, sessions: [], error: 'تعذر جلب الجلسات النشطة.' };
  }
}

export async function revokeSingleSessionServer(sessionId: string): Promise<{
  success: boolean;
  message?: string;
  error?: string;
}> {
  try {
    const res = await fetch('/api/owner-security/sessions/revoke', {
      method: 'POST',
      credentials: 'same-origin',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ sessionId }),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return { success: false, error: data.error || 'تعذر إنهاء الجلسة.' };
    }
    return { success: true, message: data.message };
  } catch {
    return { success: false, error: 'تعذر الاتصال بالخادم.' };
  }
}

export async function refreshSessionTokenServer(): Promise<{
  success: boolean;
  refreshGeneration?: number;
  replayDetected?: boolean;
  error?: string;
}> {
  try {
    const res = await fetch('/api/owner-security/sessions/refresh', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      if (data.replayDetected) {
        notifySessionExpired();
      }
      return { success: false, replayDetected: Boolean(data.replayDetected), error: data.error };
    }
    if (typeof data.sessionToken === 'string' && data.sessionToken) {
      setMemorySessionToken(data.sessionToken);
    }
    if (typeof data.csrfToken === 'string' && data.csrfToken) {
      setMemoryCsrfToken(data.csrfToken);
    }
    return { success: true, refreshGeneration: data.refreshGeneration };
  } catch {
    return { success: false, error: 'تعذر تدوير رمز الجلسة.' };
  }
}

export async function registerTrustedDeviceServer(params: {
  name?: string;
  confirmTrust: boolean;
  masterKeyProof?: string;
  ownerProofToken?: string;
}): Promise<{
  success: boolean;
  device?: TrustedDeviceSummary;
  requiresMasterKeyAuth?: boolean;
  requiresOwnerProof?: boolean;
  error?: string;
}> {
  try {
    const headers = getAdminAuthHeaders({ 'Content-Type': 'application/json' });
    if (params.masterKeyProof) headers['X-Master-Key-Proof'] = params.masterKeyProof;
    if (params.ownerProofToken) headers['X-Owner-Proof'] = params.ownerProofToken;
    const res = await fetch('/api/owner-security/devices/register', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify(params),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return {
        success: false,
        requiresMasterKeyAuth: Boolean(data.requiresMasterKeyAuth),
        requiresOwnerProof: Boolean(data.requiresOwnerProof),
        error: data.error || 'تعذر توثيق هذا الجهاز.',
      };
    }
    return { success: true, device: data.device };
  } catch {
    return { success: false, error: 'تعذر الاتصال بالخادم لتسجيل الجهاز.' };
  }
}

export async function renameTrustedDeviceServer(deviceId: string, name: string): Promise<{
  success: boolean;
  device?: TrustedDeviceSummary;
  error?: string;
}> {
  try {
    const res = await fetch(`/api/owner-security/devices/${encodeURIComponent(deviceId)}`, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ name }),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return { success: false, error: data.error || 'تعذر تعديل اسم الجهاز.' };
    }
    return { success: true, device: data.device };
  } catch {
    return { success: false, error: 'تعذر تعديل اسم الجهاز.' };
  }
}

export async function revokeTrustedDeviceServer(params: {
  deviceId: string;
  reason?: string;
  masterKeyProof?: string;
  ownerProofToken?: string;
}): Promise<{
  success: boolean;
  revokedSessionsCount?: number;
  requiresMasterKeyAuth?: boolean;
  requiresOwnerProof?: boolean;
  error?: string;
}> {
  try {
    const headers = getAdminAuthHeaders({ 'Content-Type': 'application/json' });
    if (params.masterKeyProof) headers['X-Master-Key-Proof'] = params.masterKeyProof;
    if (params.ownerProofToken) headers['X-Owner-Proof'] = params.ownerProofToken;
    const res = await fetch(`/api/owner-security/devices/${encodeURIComponent(params.deviceId)}/revoke`, {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({
        reason: params.reason,
        masterKeyProof: params.masterKeyProof,
        ownerProofToken: params.ownerProofToken,
      }),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return {
        success: false,
        requiresMasterKeyAuth: Boolean(data.requiresMasterKeyAuth),
        requiresOwnerProof: Boolean(data.requiresOwnerProof),
        error: data.error || 'تعذر إبطال الجهاز.',
      };
    }
    return { success: true, revokedSessionsCount: data.revokedSessionsCount };
  } catch {
    return { success: false, error: 'تعذر إبطال الجهاز.' };
  }
}

export async function removeTrustedDeviceServer(params: {
  deviceId: string;
  masterKeyProof?: string;
  ownerProofToken?: string;
}): Promise<{
  success: boolean;
  requiresMasterKeyAuth?: boolean;
  requiresOwnerProof?: boolean;
  error?: string;
}> {
  try {
    const headers = getAdminAuthHeaders({ 'Content-Type': 'application/json' });
    if (params.masterKeyProof) headers['X-Master-Key-Proof'] = params.masterKeyProof;
    if (params.ownerProofToken) headers['X-Owner-Proof'] = params.ownerProofToken;
    const res = await fetch(`/api/owner-security/devices/${encodeURIComponent(params.deviceId)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({
        masterKeyProof: params.masterKeyProof,
        ownerProofToken: params.ownerProofToken,
      }),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return {
        success: false,
        requiresMasterKeyAuth: Boolean(data.requiresMasterKeyAuth),
        requiresOwnerProof: Boolean(data.requiresOwnerProof),
        error: data.error || 'تعذر حذف الجهاز.',
      };
    }
    return { success: true };
  } catch {
    return { success: false, error: 'تعذر حذف الجهاز.' };
  }
}

export async function sendOwnerEmailVerifyOtp(): Promise<{
  success: boolean;
  code?: string;
  challengeId?: string;
  expiresAt?: string;
  emailMasked?: string;
  delivery?: { sent?: boolean; delivered: boolean; configured: boolean; provider: string; status?: string; error?: string };
  error?: string;
}> {
  try {
    const res = await fetch('/api/owner-security/email/send-verify', {
      method: 'POST',
      credentials: 'same-origin',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({}),
    });
    const data = await safeReadJson(res);
    const delivery = data?.delivery
      ? {
          ...data.delivery,
          delivered: Boolean(data.delivery.sent ?? data.delivery.delivered),
        }
      : undefined;
    if (!res.ok || !data.success) {
      return {
        success: false,
        code: data?.code,
        emailMasked: data?.emailMasked,
        delivery,
        error: data?.error || delivery?.error || 'تعذر إرسال رمز تأكيد البريد.',
      };
    }
    return { ...data, delivery };
  } catch {
    return { success: false, error: 'تعذر الاتصال بخادم البريد.' };
  }
}

export async function verifyOwnerEmailOtp(challengeId: string, otpCode: string): Promise<{
  success: boolean;
  emailVerified?: boolean;
  error?: string;
}> {
  try {
    const res = await fetch('/api/owner-security/email/verify-otp', {
      method: 'POST',
      credentials: 'same-origin',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ challengeId, otpCode }),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return { success: false, error: data.error || 'رمز تأكيد البريد غير صحيح.' };
    }
    return data;
  } catch {
    return { success: false, error: 'تعذر تأكيد البريد.' };
  }
}

export async function requestOwnerEmailChange(params: {
  newEmail: string;
  masterKeyProof?: string;
  ownerProofToken?: string;
}): Promise<{
  success: boolean;
  code?: string;
  challengeId?: string;
  confirmToken?: string;
  expiresAt?: string;
  emailMasked?: string;
  delivery?: { sent?: boolean; delivered: boolean; configured: boolean; provider: string; status?: string; error?: string };
  requiresMasterKeyAuth?: boolean;
  requiresOwnerProof?: boolean;
  error?: string;
}> {
  try {
    const headers = getAdminAuthHeaders({ 'Content-Type': 'application/json' });
    if (params.masterKeyProof) headers['X-Master-Key-Proof'] = params.masterKeyProof;
    if (params.ownerProofToken) headers['X-Owner-Proof'] = params.ownerProofToken;
    const res = await fetch('/api/owner-security/email/change-request', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify(params),
    });
    const data = await safeReadJson(res);
    const delivery = data?.delivery
      ? {
          ...data.delivery,
          delivered: Boolean(data.delivery.sent ?? data.delivery.delivered),
        }
      : undefined;
    if (!res.ok || !data.success) {
      return {
        success: false,
        code: data?.code,
        emailMasked: data?.emailMasked,
        delivery,
        requiresMasterKeyAuth: Boolean(data.requiresMasterKeyAuth),
        requiresOwnerProof: Boolean(data.requiresOwnerProof),
        error: data?.error || delivery?.error || 'تعذر بدء طلب تغيير بريد المالك.',
      };
    }
    return { ...data, delivery };
  } catch {
    return { success: false, error: 'تعذر الاتصال بالخادم.' };
  }
}

export async function confirmOwnerEmailChange(params: {
  newEmail: string;
  challengeId: string;
  otpCode: string;
  confirmToken: string;
}): Promise<{ success: boolean; ownerEmail?: string; error?: string }> {
  try {
    const res = await fetch('/api/owner-security/email/change-confirm', {
      method: 'POST',
      credentials: 'same-origin',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(params),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return { success: false, error: data.error || 'تعذر تأكيد تغيير البريد الإلكتروني.' };
    }
    return data;
  } catch {
    return { success: false, error: 'تعذر تأكيد تغيير البريد الإلكتروني.' };
  }
}

export async function regenerateRecoveryCodesServer(proofs?: SensitiveOwnerProofPayload): Promise<{
  success: boolean;
  recoveryCodes?: string[];
  requiresMasterKeyAuth?: boolean;
  requiresOwnerProof?: boolean;
  message?: string;
  error?: string;
}> {
  try {
    const headers = getAdminAuthHeaders({ 'Content-Type': 'application/json' });
    if (proofs?.masterKeyProof) headers['X-Master-Key-Proof'] = proofs.masterKeyProof;
    if (proofs?.ownerProofToken) headers['X-Owner-Proof'] = proofs.ownerProofToken;
    const res = await fetch('/api/owner-security/recovery-codes/regenerate', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify(proofs || {}),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return {
        success: false,
        requiresMasterKeyAuth: Boolean(data.requiresMasterKeyAuth),
        requiresOwnerProof: Boolean(data.requiresOwnerProof),
        error: data.error || 'تعذر توليد رموز الاستعادة.',
      };
    }
    return data;
  } catch {
    return { success: false, error: 'تعذر توليد رموز الاستعادة.' };
  }
}

export async function setIndependentPassphraseServer(
  passphrase: string,
  proofs?: SensitiveOwnerProofPayload
): Promise<{
  success: boolean;
  requiresMasterKeyAuth?: boolean;
  requiresOwnerProof?: boolean;
  message?: string;
  error?: string;
}> {
  try {
    const headers = getAdminAuthHeaders({ 'Content-Type': 'application/json' });
    if (proofs?.masterKeyProof) headers['X-Master-Key-Proof'] = proofs.masterKeyProof;
    if (proofs?.ownerProofToken) headers['X-Owner-Proof'] = proofs.ownerProofToken;
    const res = await fetch('/api/owner-security/passphrase/set', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({ passphrase, ...(proofs || {}) }),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return {
        success: false,
        requiresMasterKeyAuth: Boolean(data.requiresMasterKeyAuth),
        requiresOwnerProof: Boolean(data.requiresOwnerProof),
        error: data.error || 'تعذر حفظ عبارة المالك المستقلة.',
      };
    }
    return data;
  } catch {
    return { success: false, error: 'تعذر حفظ عبارة المالك المستقلة.' };
  }
}

export async function updateOwnerProtectionSettingsServer(params: {
  enforceTrustedDeviceVerification: boolean;
  masterKeyProof?: string;
  ownerProofToken?: string;
}): Promise<{
  success: boolean;
  requiresMasterKeyAuth?: boolean;
  requiresOwnerProof?: boolean;
  error?: string;
}> {
  try {
    const headers = getAdminAuthHeaders({ 'Content-Type': 'application/json' });
    if (params.masterKeyProof) headers['X-Master-Key-Proof'] = params.masterKeyProof;
    if (params.ownerProofToken) headers['X-Owner-Proof'] = params.ownerProofToken;
    const res = await fetch('/api/owner-security/settings/update', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify(params),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return {
        success: false,
        requiresMasterKeyAuth: Boolean(data.requiresMasterKeyAuth),
        requiresOwnerProof: Boolean(data.requiresOwnerProof),
        error: data.error || 'تعذر تحديث إعدادات حماية الأجهزة.',
      };
    }
    return { success: true };
  } catch {
    return { success: false, error: 'تعذر تحديث إعدادات حماية الأجهزة.' };
  }
}

export async function fetchPublicRecoveryStatus(): Promise<{
  success: boolean;
  ownerEmailMasked?: string;
  emailDeliveryConfigured?: boolean;
  emailProvider?: string;
  hasActiveMasterKey?: boolean;
  hasSecondaryRecovery?: boolean;
  lockedOut?: boolean;
  remainingSeconds?: number;
}> {
  try {
    const res = await fetch('/api/owner-security/recovery/status', {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    const data = await safeReadJson(res);
    if (!res.ok) return { success: false };
    return data;
  } catch {
    return { success: false };
  }
}

export async function initiateEmergencyRecoveryServer(): Promise<{
  success: boolean;
  challengeId?: string;
  expiresAt?: string;
  emailMasked?: string;
  delivery?: { delivered: boolean; configured: boolean; provider: string; error?: string };
  hasSecondaryRecovery?: boolean;
  lockedOut?: boolean;
  remainingSeconds?: number;
  error?: string;
}> {
  try {
    const res = await fetch('/api/owner-security/recovery/initiate', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return {
        success: false,
        lockedOut: Boolean(data.lockedOut),
        remainingSeconds: data.remainingSeconds,
        error: data.error || 'تعذر بدء استعادة ملكية المنصة.',
      };
    }
    return data;
  } catch {
    return { success: false, error: 'تعذر الاتصال بخادم استعادة الطوارئ.' };
  }
}

export async function executeEmergencyRecoveryServer(params: {
  challengeId?: string;
  emailOtp?: string;
  recoveryCode?: string;
  ownerPassphrase?: string;
  newPin?: string;
  newAccessCode?: string;
  revokeAllTrustedDevices?: boolean;
  revokeLostMasterKeys?: boolean;
}): Promise<{
  success: boolean;
  revokedSessions?: number;
  revokedDevices?: number;
  revokedMasterKeys?: number;
  recoveryOnboardingToken?: string;
  attemptsLeft?: number;
  lockedOut?: boolean;
  remainingSeconds?: number;
  message?: string;
  error?: string;
}> {
  try {
    const res = await fetch('/api/owner-security/recovery/execute', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return {
        success: false,
        attemptsLeft: data.attemptsLeft,
        lockedOut: Boolean(data.lockedOut),
        remainingSeconds: data.remainingSeconds,
        error: data.error || 'تعذر تنفيذ استعادة الملكية الطارئة.',
      };
    }
    clearOwnerSecuritySession();
    return data;
  } catch {
    return { success: false, error: 'تعذر الاتصال بخادم استعادة الطوارئ.' };
  }
}

export async function transferPrimaryMasterKeyFlow(params: {
  label?: string;
  deviceModelLabel?: string;
  osLabel?: string;
  masterKeyProof?: string;
  ownerProofToken?: string;
}): Promise<{
  success: boolean;
  masterKey?: MasterKeySummary;
  revokedOldCount?: number;
  requiresMasterKeyAuth?: boolean;
  requiresOwnerProof?: boolean;
  message?: string;
  error?: string;
}> {
  try {
    const support = await checkMasterKeyPlatformSupport();
    if (!support.webauthnSupported) {
      return { success: false, error: support.reasonIfUnsupported };
    }
    const extraHeaders: Record<string, string> = {};
    if (params.masterKeyProof) extraHeaders['X-Master-Key-Proof'] = params.masterKeyProof;
    if (params.ownerProofToken) extraHeaders['X-Owner-Proof'] = params.ownerProofToken;

    const { res: optRes, data: optData } = await postOwnerSecurityJson(
      '/api/owner-security/master-key/transfer/options',
      {
        label: params.label,
        deviceModelLabel: params.deviceModelLabel || 'Primary Device',
        osLabel: params.osLabel || 'Android / OS',
        masterKeyProof: params.masterKeyProof,
        ownerProofToken: params.ownerProofToken,
      },
      {
        retryWake: true,
        extraHeaders,
      }
    );
    if (!optRes.ok || !optData.success) {
      return {
        success: false,
        requiresMasterKeyAuth: Boolean(optData.requiresMasterKeyAuth),
        requiresOwnerProof: Boolean(optData.requiresOwnerProof),
        error: optData.error || 'تعذر تهيئة نقل الجهاز الرئيسي.',
      };
    }

    const credential = await createMasterKeyPasskey(optData as ServerCreationOptionsPayload);

    const { res: verRes, data: verData } = await postOwnerSecurityJson(
      '/api/owner-security/master-key/transfer/verify',
      {
        challengeId: optData.challengeId,
        credential,
        label: params.label,
        deviceModelLabel: params.deviceModelLabel,
        osLabel: params.osLabel,
        authenticatorAttachment: credential.authenticatorAttachment || 'platform',
      },
      {
        retryWake: false,
      }
    );
    if (!verRes.ok || !verData.success || !verData.masterKey || verData.persistenceConfirmed === false) {
      return {
        success: false,
        error: verData.error || 'فشل النقل الذري أو تأكيد الحفظ الدائم للجهاز الرئيسي.',
      };
    }
    return {
      success: true,
      masterKey: verData.masterKey,
      revokedOldCount: verData.revokedOldCount || 0,
      message: verData.message,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'تم إلغاء عملية نقل الجهاز الرئيسي.' };
  }
}

export async function requestSecurityExportServer(): Promise<{
  success: boolean;
  delayed?: boolean;
  exportId?: string;
  unlocksAt?: number;
  waitRemainingMs?: number;
  message?: string;
  error?: string;
}> {
  try {
    const res = await fetch('/api/owner-security/export/request', {
      method: 'POST',
      credentials: 'same-origin',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({}),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return { success: false, error: data.error || 'تعذر بدء طلب تصدير بيانات الأمان.' };
    }
    return data;
  } catch {
    return { success: false, error: 'تعذر الاتصال بالخادم لتصدير بيانات الأمان.' };
  }
}

export async function downloadSecurityExportServer(exportId: string): Promise<{
  success: boolean;
  exportedAt?: string;
  exportId?: string;
  overview?: OwnerSecurityOverview;
  auditLogs?: SecurityAuditLogEntry[];
  unlocksAt?: number;
  waitRemainingMs?: number;
  error?: string;
}> {
  try {
    const res = await fetch(`/api/owner-security/export/download/${encodeURIComponent(exportId)}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: getAdminAuthHeaders(),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return {
        success: false,
        unlocksAt: data.unlocksAt,
        waitRemainingMs: data.waitRemainingMs,
        error: data.error || 'تعذر تنزيل بيانات الأمان.',
      };
    }
    return data;
  } catch {
    return { success: false, error: 'تعذر الاتصال بالخادم لتنزيل التصدير.' };
  }
}

export async function requestManualRecoveryReviewServer(
  reason: string,
  contactNote?: string
): Promise<{
  success: boolean;
  status?: string;
  request?: ManualRecoveryRequestSummary;
  message?: string;
  error?: string;
}> {
  try {
    const res = await fetch('/api/owner-security/recovery/manual-review/request', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason, contactNote }),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return { success: false, error: data.error || 'تعذر إرسال طلب المراجعة اليدوية.' };
    }
    return data;
  } catch {
    return { success: false, error: 'تعذر الاتصال بالخادم.' };
  }
}

export async function resolveManualRecoveryReviewServer(
  requestId: string,
  decision: 'approved_by_owner' | 'rejected',
  proofs?: SensitiveOwnerProofPayload
): Promise<{
  success: boolean;
  requiresMasterKeyAuth?: boolean;
  requiresOwnerProof?: boolean;
  request?: ManualRecoveryRequestSummary;
  error?: string;
}> {
  try {
    const headers = getAdminAuthHeaders({ 'Content-Type': 'application/json' });
    if (proofs?.masterKeyProof) headers['X-Master-Key-Proof'] = proofs.masterKeyProof;
    if (proofs?.ownerProofToken) headers['X-Owner-Proof'] = proofs.ownerProofToken;
    const res = await fetch('/api/owner-security/recovery/manual-review/resolve', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({ requestId, decision, ...(proofs || {}) }),
    });
    const data = await safeReadJson(res);
    if (!res.ok || !data.success) {
      return {
        success: false,
        requiresMasterKeyAuth: Boolean(data.requiresMasterKeyAuth),
        requiresOwnerProof: Boolean(data.requiresOwnerProof),
        error: data.error || 'تعذر البت في طلب المراجعة اليدوية.',
      };
    }
    return data;
  } catch {
    return { success: false, error: 'تعذر الاتصال بالخادم.' };
  }
}


