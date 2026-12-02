import crypto from 'crypto';
import fs from 'fs';
import argon2 from 'argon2';
import {
  atomicWriteJsonSync,
  getDataFilePath,
  isCloudPersistenceEnabled,
  loadCloudJson,
  saveCloudJson,
  savePersistentJson,
} from './cloudPersistence';
import {
  appendSecurityAuditEvent,
  revokeSessionId,
} from './securityEngine';
import {
  emitAdminNotification,
} from './notificationEngine';
import {
  getEmailDeliveryStatus,
  sendOwnerSecurityEmail,
  type EmailDeliveryStatus,
  type SendSecurityEmailResult,
} from './securityMailer';
import {
  bufferToBase64Url,
  verifyWebAuthnAssertion,
  verifyWebAuthnRegistration,
} from './webauthnMasterKey';

export const CLOUD_OWNER_PROTECTION_KEY = 'echox:owner_protection_vault';
export const OWNER_PROTECTION_FILE_NAME = 'owner_protection_vault.json';
export const TRUSTED_DEVICE_COOKIE_NAME = 'niapolor_trusted_dev';
export const TRUSTED_DEVICE_TTL_SECONDS = 180 * 24 * 3600; // 180 days (recognition only — NEVER bypasses auth)
export const RECOVERY_CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const PRIMARY_DEVICE_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
export const UNTRUSTED_EXPORT_DELAY_MS = 7 * 24 * 60 * 60 * 1000;
export const MIN_OWNER_PASSPHRASE_LENGTH = 14;
export const RECOVERY_CODES_COUNT = 10;
export const RECOVERY_CODE_DIGITS = 8;

export type DeviceType =
  | 'android'
  | 'iphone'
  | 'ipad'
  | 'windows'
  | 'macos'
  | 'linux'
  | 'tablet'
  | 'desktop'
  | 'unknown';

export interface RecoveryCodeRecord {
  id: string;
  keyId: string;
  format?: 'numeric8' | 'legacy_nia';
  hint: string;
  codeHash: string;
  createdAt: string;
  usedAt?: string;
  usedIp?: string;
}

export interface TrustedDeviceRecord {
  deviceId: string;
  deviceTokenHash: string;
  name: string;
  deviceType: DeviceType;
  browser: string;
  userAgentSummary: string;
  firstRegisteredAt: string;
  lastAccessedAt: string;
  lastIp: string;
  trusted: boolean;
  revokedAt?: string;
  revokedReason?: string;
}

export interface PersistentAdminSessionRecord {
  sessionId: string;
  deviceId?: string;
  deviceName: string;
  deviceType: string;
  browser: string;
  ip: string;
  userAgent: string;
  authMethod?: 'webauthn' | 'pin' | 'master_key_approval';
  riskLevel?: 'low' | 'medium' | 'high';
  createdAt: string;
  lastSeenAt: string;
  expiresAt: number;
  refreshTokenHash: string;
  refreshGeneration: number;
  consumedRefreshHashes: string[];
  revokedAt?: string;
  revokedReason?: string;
}

export type ChallengePurpose =
  | 'email_verify'
  | 'new_device_verify'
  | 'owner_recovery'
  | 'owner_stepup'
  | 'email_change';

export interface PendingVerificationChallenge {
  challengeId: string;
  purpose: ChallengePurpose;
  targetEmail: string;
  pendingNewEmail?: string;
  codeHash: string;
  createdAt: number;
  expiresAt: number;
  attempts: number;
  consumedAt?: number;
  deliveryStatus: 'sent' | 'not_configured' | 'failed';
  deviceMeta?: {
    deviceType: DeviceType;
    browser: string;
    defaultName: string;
    ip: string;
    userAgent: string;
  };
}

export interface MasterKeyRecord {
  keyId: string;
  label: string;
  deviceModelLabel: string;
  osLabel: string;
  deviceType: DeviceType;
  browser: string;
  credentialId: string;
  publicKeySpkiBase64: string;
  publicKeyFingerprint: string;
  coseAlg: number;
  aaguid: string;
  signCount: number;
  authenticatorAttachment: 'platform' | 'cross-platform';
  rpId: string;
  registeredOrigin: string;
  isPrimaryMasterKey: boolean;
  primaryActivatedAt?: string;
  userPresent?: boolean;
  userVerified?: boolean;
  backupEligible?: boolean;
  backupState?: boolean;
  isDeviceBound?: boolean;
  userVerificationEnforced: true;
  createdAt: string;
  lastUsedAt: string;
  lastIp: string;
  revokedAt?: string;
  revokedReason?: string;
}

export interface PendingMasterKeyWebAuthnChallenge {
  challengeId: string;
  purpose:
    | 'master_key_register'
    | 'master_key_transfer'
    | 'master_key_login'
    | 'master_key_stepup'
    | 'master_key_phone_auth';
  challenge: string;
  rpId: string;
  actionLabel?: string;
  isReplacement?: boolean;
  createdAt: number;
  expiresAt: number;
  consumedAt?: number;
}

export interface PendingMasterKeyApproval {
  approvalId: string;
  kind: 'device_login' | 'sensitive_action';
  actionLabel?: string;
  challenge: string;
  pollSecretHash: string;
  requestDevice: {
    deviceType: DeviceType;
    browser: string;
    defaultName: string;
    ip: string;
    userAgentSummary: string;
  };
  status: 'pending' | 'approved' | 'rejected' | 'expired' | 'consumed';
  createdAt: string;
  expiresAt: number;
  decidedAt?: string;
  decidedByKeyId?: string;
  decidedIp?: string;
  decisionMethod?: 'master_key_webauthn' | 'email_otp_fallback' | 'admin_reject';
  trustApprovedDevice?: boolean;
  consumedAt?: number;
}

export interface SecurityNotificationLogEntry {
  id: string;
  eventType: string;
  recipient: string;
  subject: string;
  status: 'sent' | 'not_configured' | 'failed';
  provider: string;
  error?: string;
  createdAt: string;
}

export interface RiskAssessmentRecord {
  assessmentId: string;
  timestamp: string;
  authMethod: 'webauthn' | 'pin' | 'master_key_approval' | 'refresh';
  score: number;
  level: 'low' | 'medium' | 'high';
  factors: string[];
  trustedDevice: boolean;
  recommendedAction: 'allow' | 'monitor' | 'step_up_required';
  restrictions: string[];
}

export interface PendingSecurityExportRecord {
  exportId: string;
  requestedAt: string;
  unlockAt: number;
  requestedIp: string;
  deviceTrustedOnRequest: boolean;
  status: 'pending_delay' | 'ready' | 'downloaded' | 'cancelled';
  downloadedAt?: string;
  requestedByKeyId?: string;
}

export interface ManualRecoveryRequestRecord {
  requestId: string;
  requestedAt: string;
  requestedIp: string;
  reason: string;
  contactNote?: string;
  status: 'pending_manual_review' | 'approved_by_owner' | 'rejected';
  resolvedAt?: string;
}

export interface OwnerProtectionVault {
  schemaVersion: 2;
  ownerEmail: string;
  emailVerified: boolean;
  emailVerifiedAt?: string;
  ownerIdentityInitialized: boolean;
  enforceTrustedDeviceVerification: boolean;
  independentPassphraseArgon2?: string;
  passphraseUpdatedAt?: string;
  recoveryCodes: RecoveryCodeRecord[];
  recoveryCodesGeneratedAt?: string;
  masterKeys: MasterKeyRecord[];
  webAuthnChallenges: PendingMasterKeyWebAuthnChallenge[];
  pendingLoginApprovals: PendingMasterKeyApproval[];
  trustedDevices: TrustedDeviceRecord[];
  adminSessions: PersistentAdminSessionRecord[];
  pendingChallenges: PendingVerificationChallenge[];
  consumedProofNonces: Record<string, number>;
  securityNotifications: SecurityNotificationLogEntry[];
  riskHistory: RiskAssessmentRecord[];
  lastRiskAssessment?: RiskAssessmentRecord;
  pendingSecurityExports: PendingSecurityExportRecord[];
  manualRecoveryRequests: ManualRecoveryRequestRecord[];
  lastRecoveryAt?: string;
  updatedAt: string;
}

export function getDefaultLockedOwnerEmail(): string {
  return (process.env.ECHOX_OWNER_EMAIL || 'abdelkaderbahri570@gmail.com').trim().toLowerCase();
}

function getVaultFilePath(): string {
  return getDataFilePath(OWNER_PROTECTION_FILE_NAME);
}

function createEmptyVault(): OwnerProtectionVault {
  return {
    schemaVersion: 2,
    ownerEmail: getDefaultLockedOwnerEmail(),
    emailVerified: false,
    ownerIdentityInitialized: false,
    enforceTrustedDeviceVerification: false,
    recoveryCodes: [],
    masterKeys: [],
    webAuthnChallenges: [],
    pendingLoginApprovals: [],
    trustedDevices: [],
    adminSessions: [],
    pendingChallenges: [],
    consumedProofNonces: {},
    securityNotifications: [],
    riskHistory: [],
    pendingSecurityExports: [],
    manualRecoveryRequests: [],
    updatedAt: new Date().toISOString(),
  };
}

function normalizeVault(raw: Partial<OwnerProtectionVault> | null | undefined): OwnerProtectionVault {
  const base = createEmptyVault();
  if (!raw || typeof raw !== 'object') return base;
  const masterKeysRaw = Array.isArray(raw.masterKeys) ? raw.masterKeys : [];
  let primarySeen = false;
  const masterKeys: MasterKeyRecord[] = masterKeysRaw.map((k) => {
    if (!k.revokedAt) {
      if (!primarySeen) {
        primarySeen = true;
        return {
          ...k,
          isPrimaryMasterKey: true,
          primaryActivatedAt: k.primaryActivatedAt || k.createdAt || base.updatedAt,
        };
      }
      return {
        ...k,
        isPrimaryMasterKey: false,
        revokedAt: k.revokedAt || new Date().toISOString(),
        revokedReason: k.revokedReason || 'NORMALIZED_SINGLE_PRIMARY_INVARIANT',
      };
    }
    return {
      ...k,
      isPrimaryMasterKey: false,
    };
  });

  return {
    schemaVersion: 2,
    ownerEmail:
      typeof raw.ownerEmail === 'string' && raw.ownerEmail.includes('@')
        ? raw.ownerEmail.trim().toLowerCase()
        : base.ownerEmail,
    emailVerified: Boolean(raw.emailVerified),
    emailVerifiedAt: typeof raw.emailVerifiedAt === 'string' ? raw.emailVerifiedAt : undefined,
    ownerIdentityInitialized: Boolean(raw.ownerIdentityInitialized),
    enforceTrustedDeviceVerification: Boolean(raw.enforceTrustedDeviceVerification),
    independentPassphraseArgon2:
      typeof raw.independentPassphraseArgon2 === 'string' && raw.independentPassphraseArgon2.startsWith('$argon2id$')
        ? raw.independentPassphraseArgon2
        : undefined,
    passphraseUpdatedAt: typeof raw.passphraseUpdatedAt === 'string' ? raw.passphraseUpdatedAt : undefined,
    recoveryCodes: Array.isArray(raw.recoveryCodes) ? raw.recoveryCodes : [],
    recoveryCodesGeneratedAt:
      typeof raw.recoveryCodesGeneratedAt === 'string' ? raw.recoveryCodesGeneratedAt : undefined,
    masterKeys,
    webAuthnChallenges: Array.isArray(raw.webAuthnChallenges) ? raw.webAuthnChallenges : [],
    pendingLoginApprovals: Array.isArray(raw.pendingLoginApprovals) ? raw.pendingLoginApprovals : [],
    trustedDevices: Array.isArray(raw.trustedDevices) ? raw.trustedDevices : [],
    adminSessions: Array.isArray(raw.adminSessions) ? raw.adminSessions : [],
    pendingChallenges: Array.isArray(raw.pendingChallenges) ? raw.pendingChallenges : [],
    consumedProofNonces:
      raw.consumedProofNonces && typeof raw.consumedProofNonces === 'object' ? raw.consumedProofNonces : {},
    securityNotifications: Array.isArray(raw.securityNotifications) ? raw.securityNotifications : [],
    riskHistory: Array.isArray(raw.riskHistory) ? raw.riskHistory : [],
    lastRiskAssessment:
      raw.lastRiskAssessment && typeof raw.lastRiskAssessment === 'object'
        ? raw.lastRiskAssessment
        : undefined,
    pendingSecurityExports: Array.isArray(raw.pendingSecurityExports) ? raw.pendingSecurityExports : [],
    manualRecoveryRequests: Array.isArray(raw.manualRecoveryRequests) ? raw.manualRecoveryRequests : [],
    lastRecoveryAt: typeof raw.lastRecoveryAt === 'string' ? raw.lastRecoveryAt : undefined,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : base.updatedAt,
  };
}

let vaultCache: OwnerProtectionVault | null = null;
let loadedFromPath = '';
let lastCloudSyncAt = 0;

function loadVaultSync(): OwnerProtectionVault {
  const filePath = getVaultFilePath();
  if (vaultCache && loadedFromPath === filePath) {
    return vaultCache;
  }
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<OwnerProtectionVault>;
      vaultCache = normalizeVault(parsed);
      loadedFromPath = filePath;
      return vaultCache;
    }
  } catch (err) {
    console.warn('[OwnerProtection] Error reading vault file:', (err as Error)?.message || err);
  }
  vaultCache = createEmptyVault();
  loadedFromPath = filePath;
  return vaultCache;
}

export function resetOwnerProtectionMemoryCacheForTest(): void {
  vaultCache = null;
  loadedFromPath = '';
  lastCloudSyncAt = 0;
}

function pruneTransientVaultEntries(v: OwnerProtectionVault): void {
  const now = Date.now();
  v.pendingChallenges = v.pendingChallenges
    .filter((c) => c.expiresAt + 30 * 60 * 1000 > now)
    .slice(0, 40);
  v.webAuthnChallenges = (v.webAuthnChallenges || [])
    .filter((c) => c.expiresAt + 15 * 60 * 1000 > now)
    .slice(0, 40);
  v.pendingLoginApprovals = (v.pendingLoginApprovals || [])
    .filter((a) => a.expiresAt + 60 * 60 * 1000 > now)
    .slice(0, 30);
  v.adminSessions = v.adminSessions
    .filter((s) => s.expiresAt + 24 * 3600 * 1000 > now)
    .slice(0, 80);
  const nextNonces: Record<string, number> = {};
  Object.entries(v.consumedProofNonces || {}).forEach(([k, exp]) => {
    if (typeof exp === 'number' && exp > now) nextNonces[k] = exp;
  });
  v.consumedProofNonces = nextNonces;
  v.securityNotifications = v.securityNotifications.slice(0, 60);
  v.riskHistory = (v.riskHistory || []).slice(0, 30);
  v.pendingSecurityExports = (v.pendingSecurityExports || []).slice(0, 30);
  v.manualRecoveryRequests = (v.manualRecoveryRequests || []).slice(0, 20);
}

async function persistVault(
  nextVault: OwnerProtectionVault,
  allowEphemeral = false
): Promise<{ ok: boolean; error?: string }> {
  pruneTransientVaultEntries(nextVault);
  nextVault.updatedAt = new Date().toISOString();
  const filePath = getVaultFilePath();
  const res = await savePersistentJson(CLOUD_OWNER_PROTECTION_KEY, filePath, nextVault, { allowEphemeral });
  if (res.ok) {
    vaultCache = nextVault;
    loadedFromPath = filePath;
    lastCloudSyncAt = Date.now();
    return { ok: true };
  }
  return { ok: false, error: res.error || 'تعذر حفظ بيانات حماية المالك بشكل دائم على الخادم.' };
}

export async function hydrateOwnerProtectionFromCloud(): Promise<void> {
  const current = loadVaultSync();
  if (!isCloudPersistenceEnabled()) return;
  try {
    const remote = await loadCloudJson<Partial<OwnerProtectionVault>>(CLOUD_OWNER_PROTECTION_KEY);
    lastCloudSyncAt = Date.now();
    if (remote && typeof remote === 'object' && remote.ownerEmail) {
      const normalized = normalizeVault(remote);
      vaultCache = normalized;
      loadedFromPath = getVaultFilePath();
      try {
        atomicWriteJsonSync(loadedFromPath, normalized);
      } catch {}
    } else if (
      current.ownerIdentityInitialized ||
      current.masterKeys.length > 0 ||
      current.trustedDevices.length > 0 ||
      current.recoveryCodes.length > 0 ||
      current.adminSessions.length > 0
    ) {
      await saveCloudJson(CLOUD_OWNER_PROTECTION_KEY, current).catch(() => {});
    }
  } catch (err) {
    console.warn('[OwnerProtection] Cloud hydration notice:', (err as Error)?.message || err);
  }
}

export async function syncOwnerProtectionIfStale(force = false, maxAgeMs = 3000): Promise<OwnerProtectionVault> {
  const local = loadVaultSync();
  if (!isCloudPersistenceEnabled()) return local;
  if (!force && Date.now() - lastCloudSyncAt < maxAgeMs) return local;
  try {
    const remote = await loadCloudJson<Partial<OwnerProtectionVault>>(CLOUD_OWNER_PROTECTION_KEY);
    lastCloudSyncAt = Date.now();
    if (remote && typeof remote === 'object' && remote.ownerEmail) {
      const normalized = normalizeVault(remote);
      vaultCache = normalized;
      loadedFromPath = getVaultFilePath();
      try {
        atomicWriteJsonSync(loadedFromPath, normalized);
      } catch {}
      return normalized;
    }
  } catch {}
  return local;
}

export function getLockedOwnerEmail(): string {
  return loadVaultSync().ownerEmail;
}

export function maskEmailAddress(email: string): string {
  const clean = (email || '').trim().toLowerCase();
  const [local, domain] = clean.split('@');
  if (!local || !domain) return '***';
  if (local.length <= 2) return `${local[0] || '*'}*@${domain}`;
  return `${local.slice(0, 2)}${'*'.repeat(Math.min(6, Math.max(2, local.length - 3)))}${local.slice(-1)}@${domain}`;
}

export function hasActiveMasterKey(): boolean {
  const v = loadVaultSync();
  return v.masterKeys.some((k) => !k.revokedAt);
}

export function isMultiDeviceProtectionEnforced(): boolean {
  const v = loadVaultSync();
  const hasActiveTrusted = v.trustedDevices.some((d) => d.trusted && !d.revokedAt);
  const hasMasterKey = v.masterKeys.some((k) => !k.revokedAt);
  return Boolean(v.enforceTrustedDeviceVerification || v.ownerIdentityInitialized || hasActiveTrusted || hasMasterKey);
}

export function getOwnerProtectionEnforcementState(): {
  multiDeviceEnforced: boolean;
  hasActiveMasterKey: boolean;
  ownerIdentityInitialized: boolean;
  hasSecondaryRecovery: boolean;
} {
  const v = loadVaultSync();
  return {
    multiDeviceEnforced: isMultiDeviceProtectionEnforced(),
    hasActiveMasterKey: v.masterKeys.some((k) => !k.revokedAt),
    ownerIdentityInitialized: v.ownerIdentityInitialized,
    hasSecondaryRecovery: v.recoveryCodes.some((c) => !c.usedAt) || Boolean(v.independentPassphraseArgon2),
  };
}

export function parseUserAgentSummary(userAgentRaw: unknown): {
  deviceType: DeviceType;
  browser: string;
  defaultName: string;
  summary: string;
} {
  const ua = typeof userAgentRaw === 'string' ? userAgentRaw : '';
  let deviceType: DeviceType = 'unknown';
  let osLabel = 'Device';

  if (/iPad/i.test(ua)) {
    deviceType = 'ipad';
    osLabel = 'iPad';
  } else if (/iPhone/i.test(ua)) {
    deviceType = 'iphone';
    osLabel = 'iPhone';
  } else if (/Android/i.test(ua)) {
    deviceType = /Mobile/i.test(ua) ? 'android' : 'tablet';
    osLabel = deviceType === 'tablet' ? 'Android Tablet' : 'Android Phone';
  } else if (/Windows/i.test(ua)) {
    deviceType = 'windows';
    osLabel = 'Windows PC';
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    deviceType = 'macos';
    osLabel = 'Mac';
  } else if (/Linux/i.test(ua)) {
    deviceType = 'linux';
    osLabel = 'Linux';
  } else if (ua) {
    deviceType = 'desktop';
    osLabel = 'Browser';
  }

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';
  else if (/node|undici|curl/i.test(ua)) browser = 'API Client';

  const defaultName = `${osLabel} · ${browser}`.slice(0, 64);
  return {
    deviceType,
    browser,
    defaultName,
    summary: ua.slice(0, 180) || 'Browser',
  };
}

function hmacHex(secret: string, data: string): string {
  return crypto.createHmac('sha256', secret).update(data).digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
  } catch {
    return false;
  }
}

// ==========================================
// 1. SECURITY NOTIFICATION DISPATCHER
// ==========================================

async function recordAndSendOwnerNotification(params: {
  eventType: string;
  subject: string;
  text: string;
  recipient?: string;
  internalOtpForTestSinkOnly?: string;
}): Promise<SendSecurityEmailResult> {
  const v = loadVaultSync();
  const recipient = (params.recipient || v.ownerEmail).trim().toLowerCase();
  const result = await sendOwnerSecurityEmail(
    {
      to: recipient,
      subject: params.subject,
      text: params.text,
      eventType: params.eventType,
    },
    params.internalOtpForTestSinkOnly
  );

  v.securityNotifications.unshift({
    id: `mail_${crypto.randomBytes(6).toString('hex')}`,
    eventType: params.eventType,
    recipient: maskEmailAddress(recipient),
    subject: params.subject,
    status: result.status,
    provider: result.provider,
    ...(result.error ? { error: result.error.slice(0, 200) } : {}),
    createdAt: new Date().toISOString(),
  });
  await persistVault(v, true).catch(() => {});
  return result;
}

export async function notifyOwnerSecurityEvent(params: {
  eventType: string;
  subject: string;
  text: string;
}): Promise<SendSecurityEmailResult> {
  return recordAndSendOwnerNotification(params);
}

export async function emitSecurityLifecycleEvent(params: {
  event: string;
  severity: 'critical' | 'warning' | 'info' | 'success';
  ip: string;
  actor?: string;
  auditSummary: string;
  notifTitle: string;
  notifBody: string;
  emailSubject: string;
  emailText: string;
  meta?: Record<string, string | number | boolean>;
  sendEmail?: boolean;
}): Promise<void> {
  const v = loadVaultSync();
  const auditSeverity: 'critical' | 'warning' | 'info' =
    params.severity === 'success' ? 'info' : params.severity;

  appendSecurityAuditEvent({
    event: params.event,
    severity: auditSeverity,
    actor: params.actor || v.ownerEmail,
    ip: params.ip,
    summary: params.auditSummary,
    meta: params.meta,
  });

  emitAdminNotification({
    category: 'security',
    severity: params.severity,
    title: params.notifTitle,
    body: params.notifBody,
    url: '/owner/dashboard',
    meta: params.meta,
  });

  if (params.sendEmail !== false) {
    await recordAndSendOwnerNotification({
      eventType: params.event,
      subject: params.emailSubject,
      text: params.emailText,
    }).catch(() => {});
  }
}

export function getPrimaryDeviceCooldownState(vInput?: OwnerProtectionVault): {
  hasActivePrimary: boolean;
  activePrimaryCount: number;
  activePrimaryKey?: MasterKeyRecord;
  primaryActivatedAt?: string;
  cooldownActive: boolean;
  unlocksAt?: number;
  waitRemainingMs: number;
} {
  const v = vInput || loadVaultSync();
  const activeKeys = v.masterKeys.filter((k) => !k.revokedAt);
  const primary = activeKeys.find((k) => k.isPrimaryMasterKey) || activeKeys[0];
  if (!primary) {
    return {
      hasActivePrimary: false,
      activePrimaryCount: 0,
      cooldownActive: false,
      waitRemainingMs: 0,
    };
  }
  const activatedIso = primary.primaryActivatedAt || primary.createdAt;
  const activatedMs = Date.parse(activatedIso);
  if (!Number.isFinite(activatedMs)) {
    return {
      hasActivePrimary: true,
      activePrimaryCount: activeKeys.length,
      activePrimaryKey: primary,
      primaryActivatedAt: activatedIso,
      cooldownActive: true,
      unlocksAt: Date.now() + PRIMARY_DEVICE_COOLDOWN_MS,
      waitRemainingMs: PRIMARY_DEVICE_COOLDOWN_MS,
    };
  }
  const unlocksAt = activatedMs + PRIMARY_DEVICE_COOLDOWN_MS;
  const waitRemainingMs = Math.max(0, unlocksAt - Date.now());
  return {
    hasActivePrimary: true,
    activePrimaryCount: activeKeys.length,
    activePrimaryKey: primary,
    primaryActivatedAt: activatedIso,
    cooldownActive: waitRemainingMs > 0,
    unlocksAt,
    waitRemainingMs,
  };
}

export async function assessOwnerAuthRisk(params: {
  authMethod: 'webauthn' | 'pin' | 'master_key_approval' | 'refresh';
  trustedDevice: boolean;
  userAgent: string;
  ip: string;
  recentFailedAttemptsCount?: number;
  suspiciousFlags?: string[];
  webauthnFallbackUsed?: boolean;
  ipChanged?: boolean; // Explicitly ignored per Stage 2 Layer A (IP change alone MUST NEVER increase risk)
}): Promise<RiskAssessmentRecord> {
  const v = loadVaultSync();
  const uaInfo = parseUserAgentSummary(params.userAgent);
  const factors: string[] = [];
  let score = 0;

  // NOTE: params.ipChanged is intentionally NOT penalized. IP changes alone must never increase risk or indicate compromise.
  if (!params.trustedDevice) {
    score += 25;
    factors.push('UNTRUSTED_OR_NEW_DEVICE');
  }

  const now = Date.now();
  const activeOtherUaSessions = v.adminSessions.filter(
    (s) => !s.revokedAt && s.expiresAt > now && s.userAgent && s.userAgent !== uaInfo.summary
  );
  const knownUa =
    v.trustedDevices.some((d) => !d.revokedAt && d.userAgentSummary === uaInfo.summary) ||
    v.adminSessions.some((s) => s.userAgent === uaInfo.summary);

  if (!knownUa && (v.trustedDevices.length > 0 || v.adminSessions.length > 0)) {
    score += 20;
    factors.push('USER_AGENT_ANOMALY');
  }

  if (activeOtherUaSessions.length > 0) {
    score += 15;
    factors.push('CONCURRENT_MULTI_DEVICE_SESSION');
  }

  const failedCount = Math.max(0, Number(params.recentFailedAttemptsCount || 0));
  if (failedCount >= 3) {
    score += 25;
    factors.push('RECENT_FAILED_ATTEMPTS_HIGH');
  } else if (failedCount >= 1) {
    score += 10;
    factors.push('RECENT_FAILED_ATTEMPTS');
  }

  const hasActiveMk = v.masterKeys.some((k) => !k.revokedAt);
  if ((params.authMethod === 'pin' || params.webauthnFallbackUsed) && hasActiveMk) {
    score += 15;
    factors.push('PIN_FALLBACK_WITH_ACTIVE_PRIMARY');
  }

  const flags = Array.isArray(params.suspiciousFlags) ? params.suspiciousFlags.filter(Boolean) : [];
  if (flags.length > 0) {
    score += 35;
    for (const f of flags) factors.push(`FLAG:${f}`);
  }

  score = Math.min(100, Math.max(0, score));
  let level: 'low' | 'medium' | 'high' = 'low';
  let recommendedAction: 'allow' | 'monitor' | 'step_up_required' = 'allow';
  const restrictions: string[] = [];

  if (score >= 65) {
    level = 'high';
    recommendedAction = 'step_up_required';
    restrictions.push('REQUIRE_BIOMETRIC_FOR_SENSITIVE_ACTIONS', 'UNTRUSTED_EXPORT_DELAY_7D', 'ENHANCED_SESSION_MONITORING');
  } else if (score >= 30) {
    level = 'medium';
    recommendedAction = 'monitor';
    restrictions.push('REQUIRE_BIOMETRIC_FOR_SENSITIVE_ACTIONS', 'SESSION_ACTIVITY_MONITORED');
  } else if (!params.trustedDevice) {
    restrictions.push('UNTRUSTED_EXPORT_DELAY_7D');
  }

  const record: RiskAssessmentRecord = {
    assessmentId: `risk_${crypto.randomBytes(8).toString('hex')}`,
    timestamp: new Date().toISOString(),
    authMethod: params.authMethod,
    score,
    level,
    factors,
    trustedDevice: params.trustedDevice,
    recommendedAction,
    restrictions,
  };

  v.lastRiskAssessment = record;
  v.riskHistory.unshift(record);
  await persistVault(v, true).catch(() => {});

  appendSecurityAuditEvent({
    event: level === 'high' ? 'SUSPICIOUS_ACTIVITY_RISK_HIGH' : 'RISK_ASSESSED',
    severity: level === 'high' ? 'critical' : level === 'medium' ? 'warning' : 'info',
    actor: v.ownerEmail,
    ip: params.ip,
    summary: `تقييم المخاطر (${level.toUpperCase()} - ${score}/100) لطريقة الدخول ${params.authMethod}: ${factors.join(', ') || 'NORMAL'}`,
    meta: { score, level, authMethod: params.authMethod, trustedDevice: params.trustedDevice },
  });

  if (level === 'high' || flags.length > 0) {
    emitAdminNotification({
      category: 'security',
      severity: 'critical',
      title: 'تحذير أمني: نشاط عالي المخاطر على حساب المالك',
      body: `تم تسجيل تقييم مخاطر مرتفع (${score}/100) عبر ${params.authMethod}. العوامل: ${factors.join(', ')}`,
      url: '/owner/dashboard',
      meta: { score, level },
    });
    await recordAndSendOwnerNotification({
      eventType: 'SUSPICIOUS_ACTIVITY',
      subject: 'CRITICAL NIAPOLOR Security Alert — High-Risk Owner Auth Event',
      text: `A high-risk authentication signal was recorded.\nScore: ${score}/100 (${level})\nMethod: ${params.authMethod}\nFactors: ${factors.join(', ') || 'None'}\nIP: ${params.ip}\nTime: ${record.timestamp}`,
    }).catch(() => {});
  }

  return record;
}

// ==========================================
// 2. TRUSTED DEVICE REGISTRY & SIGNED COOKIE
// ==========================================

export function buildTrustedDeviceCookieHeader(
  signedDeviceToken: string,
  opts: { isHttps: boolean; sameSiteNone: boolean; maxAgeSeconds?: number }
): string {
  const maxAge = typeof opts.maxAgeSeconds === 'number' ? opts.maxAgeSeconds : TRUSTED_DEVICE_TTL_SECONDS;
  const sameSite = opts.isHttps && opts.sameSiteNone ? 'None' : 'Lax';
  const secureFlag = opts.isHttps || sameSite === 'None' ? '; Secure' : '';
  return `${TRUSTED_DEVICE_COOKIE_NAME}=${signedDeviceToken}; Path=/; Max-Age=${maxAge}; SameSite=${sameSite}; HttpOnly${secureFlag}`;
}

export interface VerifiedDeviceResult {
  valid: boolean;
  wasRevoked: boolean;
  deviceId?: string;
  device?: TrustedDeviceRecord;
}

export function verifyTrustedDeviceToken(
  rawCookieOrHeader: string | undefined | null,
  hmacSecret: string
): VerifiedDeviceResult {
  if (!rawCookieOrHeader || !hmacSecret) {
    return { valid: false, wasRevoked: false };
  }
  const parts = String(rawCookieOrHeader).trim().split('.');
  if (parts.length !== 4 || parts[0] !== 'dev1') {
    return { valid: false, wasRevoked: false };
  }
  const [ver, deviceId, deviceSecret, sig] = parts;
  if (!/^dev_[a-f0-9]{16,32}$/.test(deviceId) || !/^[a-f0-9]{32,128}$/.test(deviceSecret)) {
    return { valid: false, wasRevoked: false };
  }
  const payload = `${ver}.${deviceId}.${deviceSecret}`;
  const expectedSig = hmacHex(hmacSecret, payload);
  if (!timingSafeHexEqual(sig, expectedSig)) {
    return { valid: false, wasRevoked: false };
  }

  const v = loadVaultSync();
  const device = v.trustedDevices.find((d) => d.deviceId === deviceId);
  if (!device) {
    return { valid: false, wasRevoked: false, deviceId };
  }
  const tokenHash = hmacHex(hmacSecret, `${deviceId}:${deviceSecret}`);
  if (!device.deviceTokenHash || !timingSafeHexEqual(tokenHash, device.deviceTokenHash)) {
    return { valid: false, wasRevoked: Boolean(device.revokedAt), deviceId };
  }
  if (device.revokedAt || !device.trusted) {
    return { valid: false, wasRevoked: true, deviceId, device };
  }
  return { valid: true, wasRevoked: false, deviceId, device };
}

export async function touchTrustedDeviceAccess(deviceId: string, ip: string): Promise<void> {
  const v = loadVaultSync();
  const dev = v.trustedDevices.find((d) => d.deviceId === deviceId && d.trusted && !d.revokedAt);
  if (!dev) return;
  dev.lastAccessedAt = new Date().toISOString();
  dev.lastIp = ip;
  await persistVault(v, true).catch(() => {});
}

export async function registerTrustedDevice(params: {
  confirmTrust: boolean;
  name?: string;
  userAgent: string;
  ip: string;
  hmacSecret: string;
  actor?: string;
  bypassCooldownForMigrationOrBootstrap?: boolean;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  cooldownActive?: boolean;
  unlocksAt?: number;
  waitRemainingMs?: number;
  device?: TrustedDeviceRecord;
  signedDeviceToken?: string;
}> {
  if (params.confirmTrust !== true) {
    return {
      ok: false,
      statusCode: 400,
      error: 'يجب تأكيد اعتماد الجهاز صراحةً لتسجيله كجهاز موثوق.',
    };
  }
  const v = loadVaultSync();
  const cooldown = getPrimaryDeviceCooldownState(v);
  if (!params.bypassCooldownForMigrationOrBootstrap && cooldown.cooldownActive) {
    appendSecurityAuditEvent({
      event: 'PRIMARY_DEVICE_COOLDOWN_BLOCKED_TRUSTED_DEVICE',
      severity: 'warning',
      actor: params.actor || v.ownerEmail,
      ip: params.ip,
      summary: 'تم منع اعتماد جهاز موثوق جديد أثناء فترة الانتظار الإلزامية (7 أيام) للجهاز الرئيسي.',
      meta: { waitRemainingMs: cooldown.waitRemainingMs },
    });
    return {
      ok: false,
      statusCode: 403,
      cooldownActive: true,
      unlocksAt: cooldown.unlocksAt,
      waitRemainingMs: cooldown.waitRemainingMs,
      error: 'لا يمكن اعتماد جهاز جديد قبل مرور 7 أيام كاملة على تفعيل أو نقل الجهاز الرئيسي.',
    };
  }

  const uaInfo = parseUserAgentSummary(params.userAgent);
  const cleanName =
    typeof params.name === 'string' && params.name.trim().length >= 2
      ? params.name.trim().slice(0, 64)
      : uaInfo.defaultName;

  const deviceId = `dev_${crypto.randomBytes(12).toString('hex')}`;
  const deviceSecret = crypto.randomBytes(32).toString('hex');
  const deviceTokenHash = hmacHex(params.hmacSecret, `${deviceId}:${deviceSecret}`);
  const nowIso = new Date().toISOString();

  const record: TrustedDeviceRecord = {
    deviceId,
    deviceTokenHash,
    name: cleanName,
    deviceType: uaInfo.deviceType,
    browser: uaInfo.browser,
    userAgentSummary: uaInfo.summary,
    firstRegisteredAt: nowIso,
    lastAccessedAt: nowIso,
    lastIp: params.ip,
    trusted: true,
  };

  const prev = JSON.parse(JSON.stringify(v)) as OwnerProtectionVault;
  v.trustedDevices.unshift(record);
  v.trustedDevices = v.trustedDevices.slice(0, 30);
  v.ownerIdentityInitialized = true;
  v.enforceTrustedDeviceVerification = true;

  const saved = await persistVault(v);
  if (!saved.ok) {
    vaultCache = prev;
    return { ok: false, statusCode: 503, error: saved.error };
  }

  const payload = `dev1.${deviceId}.${deviceSecret}`;
  const sig = hmacHex(params.hmacSecret, payload);

  await emitSecurityLifecycleEvent({
    event: 'TRUSTED_DEVICE_REGISTERED',
    severity: 'warning',
    ip: params.ip,
    actor: params.actor || v.ownerEmail,
    auditSummary: `تسجيل جهاز موثوق جديد: ${cleanName} (${uaInfo.deviceType}).`,
    notifTitle: 'تم تسجيل جهاز موثوق جديد',
    notifBody: `تمت إضافة الجهاز الموثوق "${cleanName}" لحساب المالك.`,
    emailSubject: 'NIAPOLOR Security Alert — New Trusted Device Registered',
    emailText: `A new trusted device was registered for NIAPOLOR Owner Control:\nDevice: ${cleanName}\nType: ${uaInfo.deviceType}\nBrowser: ${uaInfo.browser}\nIP: ${params.ip}\nTime: ${nowIso}`,
    meta: { deviceId, deviceType: uaInfo.deviceType, browser: uaInfo.browser },
  });

  return {
    ok: true,
    device: record,
    signedDeviceToken: `${payload}.${sig}`,
  };
}

export async function renameTrustedDevice(
  deviceId: string,
  newName: string,
  ip: string
): Promise<{ ok: boolean; statusCode?: number; error?: string; device?: TrustedDeviceRecord }> {
  const v = loadVaultSync();
  const cleanName = String(newName || '').trim().slice(0, 64);
  if (cleanName.length < 2) {
    return { ok: false, statusCode: 400, error: 'اسم الجهاز يجب أن يكون حرفين على الأقل.' };
  }
  const dev = v.trustedDevices.find((d) => d.deviceId === deviceId);
  if (!dev) {
    return { ok: false, statusCode: 404, error: 'الجهاز غير موجود في السجل.' };
  }
  const prevName = dev.name;
  dev.name = cleanName;
  const saved = await persistVault(v);
  if (!saved.ok) {
    dev.name = prevName;
    return { ok: false, statusCode: 503, error: saved.error };
  }
  appendSecurityAuditEvent({
    event: 'TRUSTED_DEVICE_RENAMED',
    severity: 'info',
    actor: v.ownerEmail,
    ip,
    summary: `تغيير اسم الجهاز الموثوق (${prevName} -> ${cleanName}).`,
    meta: { deviceId },
  });
  return { ok: true, device: dev };
}

export async function revokeTrustedDevice(
  deviceId: string,
  reason: string,
  ip: string
): Promise<{ ok: boolean; statusCode?: number; error?: string; revokedSessionsCount: number }> {
  const v = loadVaultSync();
  const dev = v.trustedDevices.find((d) => d.deviceId === deviceId);
  if (!dev) {
    return { ok: false, statusCode: 404, error: 'الجهاز غير موجود في السجل.', revokedSessionsCount: 0 };
  }

  const nowIso = new Date().toISOString();
  const prevSnapshot = JSON.parse(JSON.stringify(v)) as OwnerProtectionVault;

  dev.trusted = false;
  dev.revokedAt = nowIso;
  dev.revokedReason = reason;
  dev.deviceTokenHash = '';

  let revokedSessionsCount = 0;
  for (const s of v.adminSessions) {
    if (s.deviceId === deviceId && !s.revokedAt) {
      s.revokedAt = nowIso;
      s.revokedReason = `DEVICE_REVOKED:${reason}`;
      s.refreshTokenHash = '';
      revokedSessionsCount++;
      await revokeSessionId(s.sessionId, s.expiresAt).catch(() => {});
    }
  }

  const saved = await persistVault(v);
  if (!saved.ok) {
    vaultCache = prevSnapshot;
    return { ok: false, statusCode: 503, error: saved.error, revokedSessionsCount: 0 };
  }

  appendSecurityAuditEvent({
    event: 'TRUSTED_DEVICE_REVOKED',
    severity: 'critical',
    actor: v.ownerEmail,
    ip,
    summary: `إبطال صلاحية الجهاز "${dev.name}" وإنهاء ${revokedSessionsCount} جلسة مرتبطة به.`,
    meta: { deviceId, revokedSessionsCount },
  });

  await recordAndSendOwnerNotification({
    eventType: 'TRUSTED_DEVICE_REVOKED',
    subject: 'NIAPOLOR Security Alert — Trusted Device Revoked',
    text: `Trusted device "${dev.name}" (${dev.deviceType}) was revoked and ${revokedSessionsCount} linked session(s) were terminated.\nIP: ${ip}\nTime: ${nowIso}`,
  });

  return { ok: true, revokedSessionsCount };
}

export async function removeTrustedDevice(
  deviceId: string,
  ip: string
): Promise<{ ok: boolean; statusCode?: number; error?: string }> {
  const v = loadVaultSync();
  const idx = v.trustedDevices.findIndex((d) => d.deviceId === deviceId);
  if (idx === -1) {
    return { ok: false, statusCode: 404, error: 'الجهاز غير موجود.' };
  }
  const removed = v.trustedDevices[idx];
  const prev = JSON.parse(JSON.stringify(v)) as OwnerProtectionVault;
  const nowIso = new Date().toISOString();

  for (const s of v.adminSessions) {
    if (s.deviceId === deviceId && !s.revokedAt) {
      s.revokedAt = nowIso;
      s.revokedReason = 'DEVICE_REMOVED';
      s.refreshTokenHash = '';
      await revokeSessionId(s.sessionId, s.expiresAt).catch(() => {});
    }
  }
  v.trustedDevices.splice(idx, 1);

  const saved = await persistVault(v);
  if (!saved.ok) {
    vaultCache = prev;
    return { ok: false, statusCode: 503, error: saved.error };
  }
  appendSecurityAuditEvent({
    event: 'TRUSTED_DEVICE_REMOVED',
    severity: 'warning',
    actor: v.ownerEmail,
    ip,
    summary: `حذف الجهاز "${removed.name}" من سجل الأجهزة الموثوقة.`,
    meta: { deviceId },
  });
  return { ok: true };
}

// ==========================================
// 3. PERSISTENT SESSIONS & REFRESH ROTATION
// ==========================================

function hashRefreshToken(rawRefreshToken: string, hmacSecret: string): string {
  return hmacHex(hmacSecret, `rt:${rawRefreshToken}`);
}

export async function createPersistentAdminSession(params: {
  sessionId: string;
  deviceId?: string;
  deviceName?: string;
  ip: string;
  userAgent: string;
  expiresAt: number;
  hmacSecret: string;
  authMethod?: 'webauthn' | 'pin' | 'master_key_approval';
  riskLevel?: 'low' | 'medium' | 'high';
}): Promise<{ refreshToken: string }> {
  const v = loadVaultSync();
  const uaInfo = parseUserAgentSummary(params.userAgent);
  const linkedDevice = params.deviceId
    ? v.trustedDevices.find((d) => d.deviceId === params.deviceId && d.trusted && !d.revokedAt)
    : undefined;

  const secretPart = crypto.randomBytes(24).toString('hex');
  const payload = `rt1.${params.sessionId}.1.${secretPart}`;
  const sig = hmacHex(params.hmacSecret, payload);
  const refreshToken = `${payload}.${sig}`;
  const nowIso = new Date().toISOString();

  const rec: PersistentAdminSessionRecord = {
    sessionId: params.sessionId,
    deviceId: linkedDevice?.deviceId,
    deviceName: linkedDevice?.name || params.deviceName || uaInfo.defaultName,
    deviceType: linkedDevice?.deviceType || uaInfo.deviceType,
    browser: linkedDevice?.browser || uaInfo.browser,
    ip: params.ip,
    userAgent: uaInfo.summary,
    authMethod: params.authMethod || 'pin',
    riskLevel: params.riskLevel || 'low',
    createdAt: nowIso,
    lastSeenAt: nowIso,
    expiresAt: params.expiresAt,
    refreshTokenHash: hashRefreshToken(refreshToken, params.hmacSecret),
    refreshGeneration: 1,
    consumedRefreshHashes: [],
  };

  v.adminSessions.unshift(rec);
  await persistVault(v, true).catch(() => {});
  return { refreshToken };
}

export function isPersistentSessionActive(sessionId: string): boolean {
  const v = loadVaultSync();
  const rec = v.adminSessions.find((s) => s.sessionId === sessionId);
  if (!rec) return true; // Allows stateless v2 tokens created prior to persistent registry if not explicitly revoked
  if (rec.revokedAt) return false;
  if (rec.expiresAt < Date.now()) return false;
  if (rec.deviceId) {
    const dev = v.trustedDevices.find((d) => d.deviceId === rec.deviceId);
    if (dev && (dev.revokedAt || !dev.trusted)) return false;
  }
  return true;
}

export function getPersistentSessionRecord(sessionId: string): PersistentAdminSessionRecord | null {
  const v = loadVaultSync();
  return v.adminSessions.find((s) => s.sessionId === sessionId) || null;
}

export function listPersistentAdminSessions(currentSessionId: string | null): Array<{
  id: string;
  sessionIdPrefix: string;
  deviceId?: string;
  deviceName: string;
  deviceType: string;
  browser: string;
  ip: string;
  userAgent: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: number;
  refreshGeneration: number;
  isCurrent: boolean;
}> {
  const v = loadVaultSync();
  const now = Date.now();
  return v.adminSessions
    .filter((s) => !s.revokedAt && s.expiresAt > now)
    .map((s) => ({
      id: `${s.sessionId.slice(0, 10)}...${s.sessionId.slice(-4)}`,
      sessionIdPrefix: s.sessionId.slice(0, 14),
      deviceId: s.deviceId,
      deviceName: s.deviceName,
      deviceType: s.deviceType,
      browser: s.browser,
      ip: s.ip,
      userAgent: s.userAgent,
      createdAt: s.createdAt,
      lastSeenAt: s.lastSeenAt,
      expiresAt: s.expiresAt,
      refreshGeneration: s.refreshGeneration,
      isCurrent: Boolean(currentSessionId && s.sessionId === currentSessionId),
    }));
}

export async function revokeSinglePersistentSession(
  sessionIdentifier: string,
  reason: string,
  ip: string
): Promise<{ ok: boolean; statusCode?: number; error?: string }> {
  const v = loadVaultSync();
  const clean = String(sessionIdentifier || '').trim();
  const target = v.adminSessions.find(
    (s) =>
      !s.revokedAt &&
      (s.sessionId === clean ||
        `${s.sessionId.slice(0, 10)}...${s.sessionId.slice(-4)}` === clean ||
        s.sessionId.startsWith(clean))
  );
  if (!target) {
    return { ok: false, statusCode: 404, error: 'الجلسة غير موجودة أو منتهية بالفعل.' };
  }
  const nowIso = new Date().toISOString();
  target.revokedAt = nowIso;
  target.revokedReason = reason;
  target.refreshTokenHash = '';

  await revokeSessionId(target.sessionId, target.expiresAt).catch(() => {});
  const saved = await persistVault(v, true);
  if (!saved.ok) {
    return { ok: false, statusCode: 503, error: saved.error };
  }

  appendSecurityAuditEvent({
    event: 'ADMIN_SESSION_REVOKED',
    severity: 'warning',
    actor: v.ownerEmail,
    ip,
    summary: `إنهاء جلسة إدارية (${target.deviceName}) السبب: ${reason}.`,
    meta: { sessionPrefix: target.sessionId.slice(0, 10) },
  });
  emitAdminNotification({
    category: 'security',
    severity: 'warning',
    title: 'تم إنهاء جلسة إدارية للمالك',
    body: `تم إبطال الجلسة المرتبطة بالجهاز (${target.deviceName}).`,
    url: '/owner/dashboard',
    meta: { sessionPrefix: target.sessionId.slice(0, 10) },
  });
  await recordAndSendOwnerNotification({
    eventType: 'ADMIN_SESSION_REVOKED',
    subject: 'NIAPOLOR Security Alert — Admin Session Revoked',
    text: `An owner admin session (${target.deviceName}) was revoked.\nReason: ${reason}\nIP: ${ip}\nTime: ${nowIso}`,
  }).catch(() => {});
  return { ok: true };
}

export async function revokeAllPersistentSessions(reason: string): Promise<number> {
  const v = loadVaultSync();
  const nowIso = new Date().toISOString();
  let count = 0;
  for (const s of v.adminSessions) {
    if (!s.revokedAt) {
      s.revokedAt = nowIso;
      s.revokedReason = reason;
      s.refreshTokenHash = '';
      count++;
      await revokeSessionId(s.sessionId, s.expiresAt).catch(() => {});
    }
  }
  await persistVault(v, true).catch(() => {});
  return count;
}

export async function rotateSessionRefreshToken(params: {
  rawRefreshToken: string;
  ip: string;
  hmacSecret: string;
  minSessionValidAfter: number;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  replayDetected?: boolean;
  error?: string;
  session?: PersistentAdminSessionRecord;
  newRefreshToken?: string;
}> {
  const parts = String(params.rawRefreshToken || '').trim().split('.');
  if (parts.length !== 5 || parts[0] !== 'rt1') {
    return { ok: false, statusCode: 401, error: 'رمز التحديث غير صالح.' };
  }
  const [ver, sessionId, genStr, secretPart, sig] = parts;
  const gen = Number(genStr);
  if (!Number.isFinite(gen) || gen < 1 || !secretPart) {
    return { ok: false, statusCode: 401, error: 'تنسيق رمز التحديث غير صالح.' };
  }
  const payload = `${ver}.${sessionId}.${genStr}.${secretPart}`;
  if (!timingSafeHexEqual(sig, hmacHex(params.hmacSecret, payload))) {
    return { ok: false, statusCode: 401, error: 'توقيع رمز التحديث غير صالح.' };
  }

  const v = loadVaultSync();
  const sess = v.adminSessions.find((s) => s.sessionId === sessionId);
  if (!sess) {
    return { ok: false, statusCode: 401, error: 'الجلسة غير موجودة.' };
  }
  const createdMs = Date.parse(sess.createdAt);
  if (
    sess.revokedAt ||
    sess.expiresAt < Date.now() ||
    (Number.isFinite(createdMs) && createdMs < params.minSessionValidAfter)
  ) {
    return { ok: false, statusCode: 401, error: 'انتهت صلاحية الجلسة أو تم إبطالها.' };
  }
  if (sess.deviceId) {
    const dev = v.trustedDevices.find((d) => d.deviceId === sess.deviceId);
    if (dev && (dev.revokedAt || !dev.trusted)) {
      return { ok: false, statusCode: 401, error: 'تم إبطال صلاحية الجهاز المرتبط بهذه الجلسة.' };
    }
  }

  const presentedHash = hashRefreshToken(params.rawRefreshToken.trim(), params.hmacSecret);
  if (sess.consumedRefreshHashes.some((h) => timingSafeHexEqual(h, presentedHash))) {
    // REPLAY ATTACK DETECTED — revoke the entire session chain immediately!
    const nowIso = new Date().toISOString();
    sess.revokedAt = nowIso;
    sess.revokedReason = 'REFRESH_TOKEN_REPLAY_DETECTED';
    sess.refreshTokenHash = '';
    await revokeSessionId(sess.sessionId, sess.expiresAt).catch(() => {});
    await persistVault(v, true).catch(() => {});

    appendSecurityAuditEvent({
      event: 'REFRESH_TOKEN_REPLAY_DETECTED',
      severity: 'critical',
      actor: v.ownerEmail,
      ip: params.ip,
      summary: `اكتشاف إعادة استخدام رمز تحديث (Replay Attack) — تم إبطال الجلسة ${sess.sessionId.slice(0, 10)} فوراً.`,
      meta: { sessionPrefix: sess.sessionId.slice(0, 10), deviceName: sess.deviceName },
    });

    await recordAndSendOwnerNotification({
      eventType: 'REFRESH_TOKEN_REPLAY_DETECTED',
      subject: 'CRITICAL NIAPOLOR Security Alert — Refresh Token Replay Detected',
      text: `A previously used refresh token was replayed for session "${sess.deviceName}". The entire session was immediately revoked.\nIP: ${params.ip}\nTime: ${nowIso}`,
    });

    return {
      ok: false,
      statusCode: 401,
      replayDetected: true,
      error: 'تم رصد محاولة إعادة استخدام رمز التحديث — تم إبطال الجلسة فوراً لحماية الحساب.',
    };
  }

  if (!sess.refreshTokenHash || !timingSafeHexEqual(presentedHash, sess.refreshTokenHash)) {
    return { ok: false, statusCode: 401, error: 'رمز التحديث غير متطابق أو منتهي.' };
  }

  const nextGen = sess.refreshGeneration + 1;
  const nextSecret = crypto.randomBytes(24).toString('hex');
  const nextPayload = `rt1.${sess.sessionId}.${nextGen}.${nextSecret}`;
  const nextSig = hmacHex(params.hmacSecret, nextPayload);
  const newRefreshToken = `${nextPayload}.${nextSig}`;

  sess.consumedRefreshHashes = [sess.refreshTokenHash, ...sess.consumedRefreshHashes].slice(0, 12);
  sess.refreshTokenHash = hashRefreshToken(newRefreshToken, params.hmacSecret);
  sess.refreshGeneration = nextGen;
  sess.lastSeenAt = new Date().toISOString();
  sess.ip = params.ip;
  await persistVault(v, true).catch(() => {});

  return { ok: true, session: sess, newRefreshToken };
}

// ==========================================
// 4. RECOVERY CODES & INDEPENDENT VERIFICATION
// ==========================================

function generateSingle8DigitRecoveryCode(): string {
  return String(crypto.randomInt(0, 100_000_000)).padStart(RECOVERY_CODE_DIGITS, '0');
}

function normalizeRecoveryCodeInput(code: string): string {
  const clean = String(code || '').trim();
  const digitsOnly = clean.replace(/\D/g, '');
  if (/^\d{8}$/.test(digitsOnly) && !/[A-Za-z]/.test(clean)) {
    return digitsOnly;
  }
  return clean.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export async function generateAndStoreRecoveryCodes(actorIp: string): Promise<{
  ok: boolean;
  error?: string;
  plaintextCodes?: string[];
}> {
  const v = loadVaultSync();
  const isRegen = v.recoveryCodes.length > 0;
  const prev = JSON.parse(JSON.stringify(v)) as OwnerProtectionVault;
  const nowIso = new Date().toISOString();

  const seen = new Set<string>();
  const plaintextCodes: string[] = [];
  const hashedRecords: RecoveryCodeRecord[] = [];

  while (plaintextCodes.length < RECOVERY_CODES_COUNT) {
    const code = generateSingle8DigitRecoveryCode();
    if (seen.has(code)) continue;
    seen.add(code);
    const codeHash = await argon2.hash(code, { type: argon2.argon2id });
    plaintextCodes.push(code);
    hashedRecords.push({
      id: `rc_${crypto.randomBytes(6).toString('hex')}`,
      keyId: crypto.randomBytes(6).toString('hex'),
      format: 'numeric8',
      hint: `${code.slice(0, 2)}••••${code.slice(-2)}`,
      codeHash,
      createdAt: nowIso,
    });
  }

  // Atomic swap after all 10 Argon2id hashes succeed (invalidates entire previous set)
  v.recoveryCodes = hashedRecords;
  v.recoveryCodesGeneratedAt = nowIso;
  v.ownerIdentityInitialized = true;
  v.enforceTrustedDeviceVerification = true;

  const saved = await persistVault(v);
  if (!saved.ok) {
    vaultCache = prev;
    return { ok: false, error: saved.error };
  }

  const eventName = isRegen ? 'RECOVERY_CODES_REGENERATED' : 'RECOVERY_CODES_GENERATED';
  await emitSecurityLifecycleEvent({
    event: eventName,
    severity: 'warning',
    ip: actorIp,
    auditSummary: `توليد ${RECOVERY_CODES_COUNT} رموز استعادة طوارئ رقمية (8 أرقام) ببصمة Argon2id مع إبطال أي رموز سابقة.`,
    notifTitle: isRegen ? 'تمت إعادة توليد رموز الاستعادة' : 'تم توليد رموز استعادة الطوارئ',
    notifBody: `تم إنشاء ${RECOVERY_CODES_COUNT} رموز استعادة جديدة أحادية الاستخدام وإبطال الرموز السابقة.`,
    emailSubject: 'NIAPOLOR Security Alert — Emergency Recovery Codes Generated',
    emailText: `${RECOVERY_CODES_COUNT} new single-use 8-digit emergency recovery codes were generated for NIAPOLOR Owner Security (previous codes invalidated).\nIP: ${actorIp}\nTime: ${nowIso}`,
    meta: { count: RECOVERY_CODES_COUNT },
  });

  return { ok: true, plaintextCodes };
}

export async function verifyAndConsumeRecoveryCode(
  rawCode: string,
  ip: string
): Promise<{ ok: boolean; error?: string; codeId?: string }> {
  const v = loadVaultSync();
  const normalized = normalizeRecoveryCodeInput(rawCode);

  let pool: RecoveryCodeRecord[] = [];
  if (/^\d{8}$/.test(normalized)) {
    pool = v.recoveryCodes.filter((c) => !c.usedAt && c.format !== 'legacy_nia');
  } else if (normalized.startsWith('NIA') && normalized.length >= 15) {
    const keyId = normalized.slice(3, 7);
    pool = v.recoveryCodes.filter((c) => !c.usedAt && c.keyId === keyId);
  } else {
    return { ok: false, error: 'صيغة رمز الاستعادة غير صالحة (يجب أن يتكون من 8 أرقام).' };
  }

  for (const rec of pool) {
    try {
      const match = await argon2.verify(rec.codeHash, normalized);
      if (match) {
        rec.usedAt = new Date().toISOString();
        rec.usedIp = ip;
        await persistVault(v, true);
        await emitSecurityLifecycleEvent({
          event: 'RECOVERY_CODE_USED',
          severity: 'warning',
          ip,
          auditSummary: `استخدام رمز استعادة طوارئ أحادي الاستخدام (${rec.hint}).`,
          notifTitle: 'تم استخدام رمز استعادة طوارئ',
          notifBody: `تم استهلاك أحد رموز الاستعادة الأحادية (${rec.hint}).`,
          emailSubject: 'NIAPOLOR Security Alert — Emergency Recovery Code Used',
          emailText: `A single-use emergency recovery code (${rec.hint}) was consumed.\nIP: ${ip}\nTime: ${rec.usedAt}`,
          meta: { codeId: rec.id },
        });
        return { ok: true, codeId: rec.id };
      }
    } catch {}
  }

  return { ok: false, error: 'رمز الاستعادة غير صحيح أو تم استخدامه مسبقاً.' };
}

export async function setIndependentOwnerPassphrase(
  passphrase: string,
  ip: string
): Promise<{ ok: boolean; statusCode?: number; error?: string }> {
  const clean = String(passphrase || '').trim();
  if (clean.length < MIN_OWNER_PASSPHRASE_LENGTH) {
    return {
      ok: false,
      statusCode: 400,
      error: `عبارة استعادة المالك المستقلة يجب أن تتكون من ${MIN_OWNER_PASSPHRASE_LENGTH} محرفاً على الأقل.`,
    };
  }
  const v = loadVaultSync();
  const prev = JSON.parse(JSON.stringify(v)) as OwnerProtectionVault;
  v.independentPassphraseArgon2 = await argon2.hash(clean, { type: argon2.argon2id });
  v.passphraseUpdatedAt = new Date().toISOString();
  v.ownerIdentityInitialized = true;
  v.enforceTrustedDeviceVerification = true;

  const saved = await persistVault(v);
  if (!saved.ok) {
    vaultCache = prev;
    return { ok: false, statusCode: 503, error: saved.error };
  }

  await emitSecurityLifecycleEvent({
    event: 'OWNER_PASSPHRASE_UPDATED',
    severity: 'warning',
    ip,
    auditSummary: 'تحديث عبارة الاستعادة المستقلة للمالك (Argon2id - 14+ محرفاً).',
    notifTitle: 'تحديث عبارة الاستعادة المستقلة',
    notifBody: 'تم تعيين أو تحديث عبارة استعادة المالك المشفرة بنجاح.',
    emailSubject: 'NIAPOLOR Security Alert — Independent Recovery Passphrase Updated',
    emailText: `Your NIAPOLOR independent owner recovery passphrase was updated.\nIP: ${ip}\nTime: ${v.passphraseUpdatedAt}`,
  });
  return { ok: true };
}

export async function verifyIndependentOwnerPassphrase(passphrase: string): Promise<boolean> {
  const v = loadVaultSync();
  if (!v.independentPassphraseArgon2) return false;
  const clean = String(passphrase || '').trim();
  if (!clean) return false;
  try {
    return await argon2.verify(v.independentPassphraseArgon2, clean);
  } catch {
    return false;
  }
}

// ==========================================
// 5. SHORT-LIVED SINGLE-USE EMAIL CHALLENGES & PROOF TOKENS
// ==========================================

export async function createEmailVerificationChallenge(params: {
  purpose: ChallengePurpose;
  targetEmail?: string;
  pendingNewEmail?: string;
  hmacSecret: string;
  ip: string;
  deviceMeta?: PendingVerificationChallenge['deviceMeta'];
}): Promise<{
  ok: boolean;
  challengeId: string;
  expiresAt: number;
  emailMasked: string;
  delivery: SendSecurityEmailResult;
}> {
  const v = loadVaultSync();
  const targetEmail = (params.targetEmail || v.ownerEmail).trim().toLowerCase();
  const otp = String(crypto.randomInt(100000, 1000000));
  const challengeId = `ch_${crypto.randomBytes(12).toString('hex')}`;
  const now = Date.now();
  const expiresAt = now + 10 * 60 * 1000;
  const codeHash = hmacHex(params.hmacSecret, `${challengeId}:${otp}`);

  const subjectMap: Record<ChallengePurpose, string> = {
    email_verify: 'NIAPOLOR Owner Email Ownership Verification',
    new_device_verify: 'NIAPOLOR Security Verification — New Device Login',
    owner_recovery: 'NIAPOLOR EMERGENCY RECOVERY Verification Code',
    owner_stepup: 'NIAPOLOR Owner Security Sensitive Action Verification',
    email_change: 'NIAPOLOR Recovery Email Change Verification',
  };

  const delivery = await recordAndSendOwnerNotification({
    eventType: `OTP_${params.purpose.toUpperCase()}`,
    recipient: targetEmail,
    subject: subjectMap[params.purpose],
    text: `Your single-use NIAPOLOR Owner Security verification code is: ${otp}\nValid for 10 minutes.\nRequest IP: ${params.ip}\nIf you did not initiate this request, execute Owner Recovery immediately.`,
    internalOtpForTestSinkOnly: otp,
  });

  v.pendingChallenges.unshift({
    challengeId,
    purpose: params.purpose,
    targetEmail,
    ...(params.pendingNewEmail ? { pendingNewEmail: params.pendingNewEmail.trim().toLowerCase() } : {}),
    codeHash,
    createdAt: now,
    expiresAt,
    attempts: 0,
    deliveryStatus: delivery.status,
    ...(params.deviceMeta ? { deviceMeta: params.deviceMeta } : {}),
  });
  await persistVault(v, true);

  return {
    ok: true,
    challengeId,
    expiresAt,
    emailMasked: maskEmailAddress(targetEmail),
    delivery,
  };
}

export async function verifyAndConsumeEmailChallenge(params: {
  challengeId: string;
  otpCode: string;
  expectedPurpose?: ChallengePurpose;
  hmacSecret: string;
  ip: string;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  challenge?: PendingVerificationChallenge;
}> {
  const v = loadVaultSync();
  const ch = v.pendingChallenges.find((c) => c.challengeId === String(params.challengeId || '').trim());
  if (!ch) {
    return { ok: false, statusCode: 400, error: 'معرف تحدي التحقق غير صالح أو غير موجود.' };
  }
  if (params.expectedPurpose && ch.purpose !== params.expectedPurpose) {
    return { ok: false, statusCode: 403, error: 'نوع رمز التحقق غير متطابق مع العملية المطلوبة.' };
  }
  if (ch.consumedAt) {
    return { ok: false, statusCode: 403, error: 'تم استخدام رمز التحقق هذا مسبقاً.' };
  }
  if (ch.expiresAt < Date.now()) {
    return { ok: false, statusCode: 403, error: 'انتهت صلاحية رمز التحقق (10 دقائق).' };
  }
  if (ch.attempts >= 5) {
    return { ok: false, statusCode: 429, error: 'تم استنفاد محاولات هذا الرمز.' };
  }
  if (ch.deliveryStatus !== 'sent') {
    return {
      ok: false,
      statusCode: 403,
      error: 'لم يتم إرسال رمز البريد لعدم تهيئة مزود البريد الخادمي؛ استخدم رمز استعادة الطوارئ.',
    };
  }

  const candidateHash = hmacHex(params.hmacSecret, `${ch.challengeId}:${String(params.otpCode || '').trim()}`);
  if (!timingSafeHexEqual(candidateHash, ch.codeHash)) {
    ch.attempts += 1;
    await persistVault(v, true);
    return {
      ok: false,
      statusCode: 401,
      error: `رمز التحقق غير صحيح (المتبقي: ${Math.max(0, 5 - ch.attempts)}).`,
    };
  }

  ch.consumedAt = Date.now();
  if (ch.purpose === 'email_verify' && ch.targetEmail === v.ownerEmail) {
    v.emailVerified = true;
    v.emailVerifiedAt = new Date().toISOString();
    v.ownerIdentityInitialized = true;
    v.enforceTrustedDeviceVerification = true;
  }
  await persistVault(v, true);

  appendSecurityAuditEvent({
    event: 'OWNER_EMAIL_CHALLENGE_VERIFIED',
    severity: 'info',
    actor: ch.targetEmail,
    ip: params.ip,
    summary: `اجتياز التحقق عبر البريد (${ch.purpose}).`,
  });
  return { ok: true, challenge: ch };
}

export function issueSignedSingleUseToken(
  prefix: 'devchal1' | 'ownproof1' | 'trustoffer1' | 'mkproof1' | 'recboard1' | 'mkphone1',
  payloadPart: string,
  ttlMs: number,
  hmacSecret: string
): string {
  const nonce = crypto.randomBytes(12).toString('hex');
  const exp = Date.now() + ttlMs;
  const body = `${prefix}.${nonce}.${exp}.${payloadPart}`;
  const sig = hmacHex(hmacSecret, body);
  return `${body}.${sig}`;
}

export function inspectSignedSingleUseToken(
  token: string,
  expectedPrefix: 'devchal1' | 'ownproof1' | 'trustoffer1' | 'mkproof1' | 'recboard1' | 'mkphone1',
  hmacSecret: string
): { valid: boolean; payloadPart?: string; nonce?: string; exp?: number } {
  const clean = String(token || '').trim();
  const parts = clean.split('.');
  if (parts.length < 5 || parts[0] !== expectedPrefix) {
    return { valid: false };
  }
  const prefix = parts[0];
  const nonce = parts[1];
  const expStr = parts[2];
  const sig = parts[parts.length - 1];
  const payloadPart = parts.slice(3, -1).join('.');
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Date.now() || !/^[a-f0-9]{16,48}$/.test(nonce)) {
    return { valid: false };
  }
  const body = `${prefix}.${nonce}.${expStr}.${payloadPart}`;
  if (!timingSafeHexEqual(sig, hmacHex(hmacSecret, body))) {
    return { valid: false };
  }
  const v = loadVaultSync();
  if (v.consumedProofNonces[nonce]) {
    return { valid: false };
  }
  return { valid: true, payloadPart, nonce, exp };
}

export function hasSecondaryOwnerRecoveryFactor(): boolean {
  const v = loadVaultSync();
  return v.recoveryCodes.some((c) => !c.usedAt) || Boolean(v.independentPassphraseArgon2);
}

export async function verifyAndConsumeSignedSingleUseToken(
  token: string,
  expectedPrefix: 'devchal1' | 'ownproof1' | 'trustoffer1' | 'mkproof1' | 'recboard1' | 'mkphone1',
  hmacSecret: string
): Promise<{ valid: boolean; payloadPart?: string; nonce?: string; exp?: number }> {
  const check = inspectSignedSingleUseToken(token, expectedPrefix, hmacSecret);
  if (!check.valid || !check.nonce || !check.exp) {
    return { valid: false };
  }
  const v = loadVaultSync();
  v.consumedProofNonces[check.nonce] = check.exp;
  await persistVault(v, true).catch(() => {});
  return check;
}

export async function verifyIndependentOwnerProof(params: {
  challengeId?: string;
  emailOtp?: string;
  recoveryCode?: string;
  ownerPassphrase?: string;
  hmacSecret: string;
  ip: string;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  method?: 'recovery_code' | 'owner_passphrase';
  error?: string;
}> {
  if (params.recoveryCode) {
    const codeRes = await verifyAndConsumeRecoveryCode(params.recoveryCode, params.ip);
    if (codeRes.ok) {
      return { ok: true, method: 'recovery_code' };
    }
    return { ok: false, statusCode: 403, error: codeRes.error };
  }

  if (params.ownerPassphrase) {
    const passOk = await verifyIndependentOwnerPassphrase(params.ownerPassphrase);
    if (passOk) {
      return { ok: true, method: 'owner_passphrase' };
    }
    return { ok: false, statusCode: 403, error: 'عبارة تحقق المالك المستقلة غير صحيحة.' };
  }

  if (params.challengeId || params.emailOtp) {
    return {
      ok: false,
      statusCode: 403,
      error: 'البريد الإلكتروني للتنبيهات فقط ولا يُقبل كدليل وحيد للاستعادة؛ يلزم رمز استعادة الطوارئ أو عبارة المالك المستقلة.',
    };
  }

  return {
    ok: false,
    statusCode: 403,
    error: 'يلزم تحقق مستقل لهوية المالك (رمز استعادة الطوارئ أو عبارة المالك المستقلة).',
  };
}

export async function createManualRecoveryRequest(params: {
  reason: string;
  contactNote?: string;
  ip: string;
}): Promise<{ ok: boolean; statusCode?: number; error?: string; request?: ManualRecoveryRequestRecord }> {
  const cleanReason = String(params.reason || '').trim().slice(0, 300);
  if (cleanReason.length < 8) {
    return { ok: false, statusCode: 400, error: 'يرجى توضيح سبب طلب المراجعة اليدوية للاستعادة (8 محارف على الأقل).' };
  }
  const v = loadVaultSync();
  const prev = JSON.parse(JSON.stringify(v)) as OwnerProtectionVault;
  const nowIso = new Date().toISOString();
  const rec: ManualRecoveryRequestRecord = {
    requestId: `mrec_${crypto.randomBytes(8).toString('hex')}`,
    requestedAt: nowIso,
    requestedIp: params.ip,
    reason: cleanReason,
    ...(params.contactNote ? { contactNote: String(params.contactNote).trim().slice(0, 160) } : {}),
    status: 'pending_manual_review',
  };
  v.manualRecoveryRequests.unshift(rec);
  const saved = await persistVault(v);
  if (!saved.ok) {
    vaultCache = prev;
    return { ok: false, statusCode: 503, error: saved.error };
  }

  await emitSecurityLifecycleEvent({
    event: 'ULTIMATE_RECOVERY_MANUAL_REVIEW_REQUESTED',
    severity: 'critical',
    ip: params.ip,
    auditSummary: `فتح طلب مراجعة يدوية لاستعادة الحساب (${rec.requestId}) — في الانتظار دون أي تجاوز تلقائي.`,
    notifTitle: 'طلب مراجعة يدوية لاستعادة الملكية',
    notifBody: `تم تسجيل طلب مراجعة يدوية للاستعادة النهائية (${rec.requestId}) من العنوان ${params.ip}.`,
    emailSubject: 'CRITICAL NIAPOLOR Alert — Pending Manual Recovery Review Requested',
    emailText: `A Pending Manual Review request was submitted for Ultimate Owner Recovery.\nRequest ID: ${rec.requestId}\nReason: ${cleanReason}\nIP: ${params.ip}\nTime: ${nowIso}\nStatus: pending_manual_review (No automatic bypass permitted).`,
    meta: { requestId: rec.requestId },
  });

  return { ok: true, request: rec };
}

export async function resolveManualRecoveryRequest(params: {
  requestId: string;
  decision: 'approved_by_owner' | 'rejected';
  ip: string;
}): Promise<{ ok: boolean; statusCode?: number; error?: string; request?: ManualRecoveryRequestRecord }> {
  const v = loadVaultSync();
  const target = v.manualRecoveryRequests.find((r) => r.requestId === String(params.requestId || '').trim());
  if (!target) {
    return { ok: false, statusCode: 404, error: 'طلب المراجعة اليدوية غير موجود.' };
  }
  if (target.status !== 'pending_manual_review') {
    return { ok: false, statusCode: 409, error: 'تم البت في طلب المراجعة اليدوية مسبقاً.' };
  }
  const prev = JSON.parse(JSON.stringify(v)) as OwnerProtectionVault;
  target.status = params.decision;
  target.resolvedAt = new Date().toISOString();

  const saved = await persistVault(v);
  if (!saved.ok) {
    vaultCache = prev;
    return { ok: false, statusCode: 503, error: saved.error };
  }

  await emitSecurityLifecycleEvent({
    event: 'ULTIMATE_RECOVERY_MANUAL_REVIEW_RESOLVED',
    severity: 'warning',
    ip: params.ip,
    auditSummary: `البت في طلب المراجعة اليدوية (${target.requestId}): ${params.decision}.`,
    notifTitle: 'تحديث حالة طلب المراجعة اليدوية',
    notifBody: `تم تحديث طلب المراجعة (${target.requestId}) إلى ${params.decision}.`,
    emailSubject: 'NIAPOLOR Security Alert — Manual Recovery Request Resolved',
    emailText: `Manual recovery review request ${target.requestId} was marked as ${params.decision}.\nIP: ${params.ip}\nTime: ${target.resolvedAt}`,
    meta: { requestId: target.requestId, decision: params.decision },
  });

  return { ok: true, request: target };
}

export async function updateVerifiedOwnerEmail(params: {
  newEmail: string;
  newEmailChallengeId: string;
  newEmailOtp: string;
  hmacSecret: string;
  ip: string;
}): Promise<{ ok: boolean; statusCode?: number; error?: string; ownerEmail?: string }> {
  const cleanNew = String(params.newEmail || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanNew)) {
    return { ok: false, statusCode: 400, error: 'صيغة البريد الإلكتروني الجديد غير صالحة.' };
  }
  const verifyNew = await verifyAndConsumeEmailChallenge({
    challengeId: params.newEmailChallengeId,
    otpCode: params.newEmailOtp,
    expectedPurpose: 'email_change',
    hmacSecret: params.hmacSecret,
    ip: params.ip,
  });
  if (!verifyNew.ok || !verifyNew.challenge) {
    return { ok: false, statusCode: verifyNew.statusCode || 403, error: verifyNew.error };
  }
  if (verifyNew.challenge.targetEmail !== cleanNew) {
    return { ok: false, statusCode: 403, error: 'البريد المؤكد لا يطابق البريد الجديد المطلوب.' };
  }

  const v = loadVaultSync();
  const prevEmail = v.ownerEmail;
  v.ownerEmail = cleanNew;
  v.emailVerified = true;
  v.emailVerifiedAt = new Date().toISOString();
  const saved = await persistVault(v);
  if (!saved.ok) {
    v.ownerEmail = prevEmail;
    return { ok: false, statusCode: 503, error: saved.error };
  }

  await emitSecurityLifecycleEvent({
    event: 'OWNER_RECOVERY_EMAIL_CHANGED',
    severity: 'critical',
    ip: params.ip,
    actor: cleanNew,
    auditSummary: `تغيير بريد تنبيهات المالك بعد تحقق مزدوج (${maskEmailAddress(prevEmail)} -> ${maskEmailAddress(cleanNew)}).`,
    notifTitle: 'تم تحديث بريد تنبيهات المالك',
    notifBody: `تم تغيير بريد الإشعارات الأمنية إلى ${maskEmailAddress(cleanNew)}.`,
    emailSubject: 'CRITICAL NIAPOLOR Alert — Security Alert Email Updated',
    emailText: `Your NIAPOLOR owner security alert email was changed to ${cleanNew} after independent verification.\nIP: ${params.ip}\nTime: ${new Date().toISOString()}`,
    sendEmail: false,
  });
  await recordAndSendOwnerNotification({
    eventType: 'OWNER_RECOVERY_EMAIL_CHANGED',
    recipient: prevEmail,
    subject: 'CRITICAL NIAPOLOR Alert — Security Alert Email Updated',
    text: `Your NIAPOLOR owner security alert email was changed to ${cleanNew} after independent verification.\nIP: ${params.ip}\nTime: ${new Date().toISOString()}`,
  });
  return { ok: true, ownerEmail: cleanNew };
}

export async function updateOwnerProtectionSettings(params: {
  enforceTrustedDeviceVerification?: boolean;
  ip: string;
}): Promise<{ ok: boolean; statusCode?: number; error?: string }> {
  const v = loadVaultSync();
  const prev = JSON.parse(JSON.stringify(v)) as OwnerProtectionVault;
  if (typeof params.enforceTrustedDeviceVerification === 'boolean') {
    v.enforceTrustedDeviceVerification = params.enforceTrustedDeviceVerification;
  }
  const saved = await persistVault(v);
  if (!saved.ok) {
    vaultCache = prev;
    return { ok: false, statusCode: 503, error: saved.error };
  }
  await emitSecurityLifecycleEvent({
    event: 'SECURITY_SETTINGS_CHANGED',
    severity: 'warning',
    ip: params.ip,
    auditSummary: `تحديث إعدادات حماية المالك (تشديد الأجهزة: ${v.enforceTrustedDeviceVerification}).`,
    notifTitle: 'تحديث إعدادات الأمان',
    notifBody: `تم تعديل إعدادات الحماية (تشديد الأجهزة: ${v.enforceTrustedDeviceVerification ? 'مفعل' : 'مرن'}).`,
    emailSubject: 'NIAPOLOR Security Alert — Owner Security Settings Changed',
    emailText: `Owner security protection settings were updated (enforceTrustedDeviceVerification=${v.enforceTrustedDeviceVerification}).\nIP: ${params.ip}\nTime: ${new Date().toISOString()}`,
    meta: { enforceTrustedDeviceVerification: v.enforceTrustedDeviceVerification },
  });
  return { ok: true };
}

export async function recordEmergencyRecoveryCompletion(params: {
  revokeAllTrustedDevices: boolean;
  revokeLostMasterKeys?: boolean;
  ip: string;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  revokedSessions: number;
  revokedDevices: number;
  revokedMasterKeys: number;
}> {
  const v = loadVaultSync();
  const prev = JSON.parse(JSON.stringify(v)) as OwnerProtectionVault;
  const nowIso = new Date().toISOString();

  let revokedSessions = 0;
  for (const s of v.adminSessions) {
    if (!s.revokedAt) {
      s.revokedAt = nowIso;
      s.revokedReason = 'OWNER_EMERGENCY_RECOVERY';
      s.refreshTokenHash = '';
      revokedSessions++;
      await revokeSessionId(s.sessionId, s.expiresAt).catch(() => {});
    }
  }

  let revokedDevices = 0;
  if (params.revokeAllTrustedDevices) {
    for (const d of v.trustedDevices) {
      if (!d.revokedAt) {
        d.trusted = false;
        d.revokedAt = nowIso;
        d.revokedReason = 'OWNER_EMERGENCY_RECOVERY';
        d.deviceTokenHash = '';
        revokedDevices++;
      }
    }
  }

  let revokedMasterKeys = 0;
  if (params.revokeLostMasterKeys) {
    for (const k of v.masterKeys) {
      if (!k.revokedAt) {
        k.revokedAt = nowIso;
        k.revokedReason = 'OWNER_EMERGENCY_RECOVERY_LOST_DEVICE';
        revokedMasterKeys++;
      }
    }
  }

  // Expire all pending cross-device login approvals on emergency recovery
  for (const a of v.pendingLoginApprovals) {
    if (a.status === 'pending' || a.status === 'approved') {
      a.status = 'expired';
    }
  }

  v.lastRecoveryAt = nowIso;
  v.ownerIdentityInitialized = true;
  v.enforceTrustedDeviceVerification = true;

  const saved = await persistVault(v);
  if (!saved.ok) {
    vaultCache = prev;
    return {
      ok: false,
      statusCode: 503,
      error: saved.error,
      revokedSessions: 0,
      revokedDevices: 0,
      revokedMasterKeys: 0,
    };
  }

  appendSecurityAuditEvent({
    event: 'OWNER_EMERGENCY_RECOVERY_EXECUTED',
    severity: 'critical',
    actor: v.ownerEmail,
    ip: params.ip,
    summary: `تنفيذ استعادة الملكية الطارئة: إعادة تعيين PIN ورمز الوصول وإبطال ${revokedSessions} جلسة و${revokedDevices} جهاز و${revokedMasterKeys} مفتاح رئيسي.`,
    meta: { revokedSessions, revokedDevices, revokedMasterKeys },
  });

  await recordAndSendOwnerNotification({
    eventType: 'OWNER_EMERGENCY_RECOVERY_EXECUTED',
    subject: 'CRITICAL NIAPOLOR Security Alert — Owner Emergency Recovery Executed',
    text: `Owner Emergency Recovery was completed for ${v.ownerEmail}.\nAdmin PIN and Secret Access Code were reset.\nRevoked sessions: ${revokedSessions}\nRevoked trusted devices: ${revokedDevices}\nRevoked Master Keys: ${revokedMasterKeys}\nIP: ${params.ip}\nTime: ${nowIso}`,
  });

  return { ok: true, revokedSessions, revokedDevices, revokedMasterKeys };
}

// ==========================================
// 6. WEBAUTHN MASTER KEY & CROSS-DEVICE APPROVAL SYSTEM
// ==========================================

export async function createMasterKeyRegistrationOptions(params: {
  rpId: string;
  rpName?: string;
  label?: string;
  deviceModelLabel?: string;
  osLabel?: string;
  isReplacement?: boolean;
  ip: string;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  challengeId?: string;
  expiresAt?: number;
  options?: {
    challenge: string;
    rp: { name: string; id: string };
    user: { id: string; name: string; displayName: string };
    pubKeyCredParams: Array<{ type: 'public-key'; alg: number }>;
    timeout: number;
    attestation: 'none';
    authenticatorSelection: {
      authenticatorAttachment: 'platform';
      residentKey: 'preferred';
      userVerification: 'required';
    };
    excludeCredentials: Array<{ type: 'public-key'; id: string }>;
  };
}> {
  const v = loadVaultSync();
  const activeCount = v.masterKeys.filter((k) => !k.revokedAt).length;
  if (activeCount > 0 && !params.isReplacement) {
    return {
      ok: false,
      statusCode: 409,
      error: 'يوجد جهاز رئيسي (Primary Device) نشط بالفعل؛ استخدم النقل الذري للجهاز الرئيسي أو الاستعادة الطارئة.',
    };
  }

  const challenge = bufferToBase64Url(crypto.randomBytes(32));
  const challengeId = `mkreg_${crypto.randomBytes(12).toString('hex')}`;
  const now = Date.now();
  const expiresAt = now + 5 * 60 * 1000;

  v.webAuthnChallenges.unshift({
    challengeId,
    purpose: 'master_key_register',
    challenge,
    rpId: params.rpId.toLowerCase(),
    actionLabel: params.label || params.deviceModelLabel || 'Samsung Galaxy A05',
    isReplacement: Boolean(params.isReplacement),
    createdAt: now,
    expiresAt,
  });
  await persistVault(v, true);

  const userId = bufferToBase64Url(
    crypto.createHash('sha256').update(`niapolor-owner:${v.ownerEmail}`).digest().subarray(0, 16)
  );

  return {
    ok: true,
    challengeId,
    expiresAt,
    options: {
      challenge,
      rp: { name: params.rpName || 'NIAPOLOR Owner Security', id: params.rpId.toLowerCase() },
      user: {
        id: userId,
        name: v.ownerEmail,
        displayName: 'NIAPOLOR Master Owner',
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      timeout: 120000,
      attestation: 'none',
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'preferred',
        userVerification: 'required',
      },
      excludeCredentials: v.masterKeys
        .filter((k) => !k.revokedAt)
        .map((k) => ({ type: 'public-key' as const, id: k.credentialId })),
    },
  };
}

export async function completeMasterKeyRegistration(params: {
  challengeId: string;
  attestationObject: string;
  clientDataJSON: string;
  rawId?: string;
  label?: string;
  deviceModelLabel?: string;
  osLabel?: string;
  authenticatorAttachment?: 'platform' | 'cross-platform';
  allowedOrigins: string[];
  userAgent: string;
  ip: string;
}): Promise<{ ok: boolean; statusCode?: number; error?: string; masterKey?: MasterKeyRecord; revokedOldCount?: number }> {
  const v = loadVaultSync();
  const ch = v.webAuthnChallenges.find(
    (c) => c.challengeId === String(params.challengeId || '').trim() && c.purpose === 'master_key_register'
  );
  if (!ch) {
    return { ok: false, statusCode: 400, error: 'تحدي تسجيل المفتاح الرئيسي غير موجود أو منتهي.' };
  }
  if (ch.consumedAt) {
    return { ok: false, statusCode: 403, error: 'تم استهلاك تحدي التسجيل مسبقاً.' };
  }
  if (ch.expiresAt < Date.now()) {
    return { ok: false, statusCode: 403, error: 'انتهت صلاحية تحدي التسجيل (5 دقائق).' };
  }

  const existingActive = v.masterKeys.filter((k) => !k.revokedAt);
  if (existingActive.length > 0 && !ch.isReplacement) {
    return {
      ok: false,
      statusCode: 409,
      error: 'يسمح بجهاز رئيسي واحد نشط فقط؛ استخدم مسار النقل الذري للجهاز الرئيسي.',
    };
  }

  let verified;
  try {
    verified = verifyWebAuthnRegistration({
      attestationObject: params.attestationObject,
      clientDataJSON: params.clientDataJSON,
      expectedChallenge: ch.challenge,
      expectedRpId: ch.rpId,
      allowedOrigins: params.allowedOrigins,
      rawId: params.rawId,
    });
  } catch (err: any) {
    return { ok: false, statusCode: 403, error: err?.message || 'فشل التحقق التشفيري من مفتاح الجهاز الرئيسي.' };
  }

  const prev = JSON.parse(JSON.stringify(v)) as OwnerProtectionVault;
  ch.consumedAt = Date.now();

  const nowIso = new Date().toISOString();
  let revokedOldCount = 0;
  // Enforce strict 1 Primary Device invariant whenever replacing or normalizing
  for (const k of v.masterKeys) {
    if (!k.revokedAt) {
      k.revokedAt = nowIso;
      k.revokedReason = ch.isReplacement ? 'REPLACED_BY_NEW_MASTER_KEY' : 'SUPERSEDED_SINGLE_PRIMARY';
      k.isPrimaryMasterKey = false;
      revokedOldCount++;
    }
  }

  const uaInfo = parseUserAgentSummary(params.userAgent);
  const modelClean = String(params.deviceModelLabel || 'Samsung Galaxy A05').trim().slice(0, 64) || 'Samsung Galaxy A05';
  const osClean = String(params.osLabel || 'Android 15').trim().slice(0, 48) || 'Android 15';
  const labelClean =
    String(params.label || `${modelClean} (${osClean})`).trim().slice(0, 72) || `${modelClean} (${osClean})`;
  const fingerprint = crypto
    .createHash('sha256')
    .update(Buffer.from(verified.publicKeySpkiBase64, 'base64'))
    .digest('hex')
    .slice(0, 24)
    .toUpperCase();

  const record: MasterKeyRecord = {
    keyId: `mk_${crypto.randomBytes(10).toString('hex')}`,
    label: labelClean,
    deviceModelLabel: modelClean,
    osLabel: osClean,
    deviceType: uaInfo.deviceType === 'unknown' ? 'android' : uaInfo.deviceType,
    browser: uaInfo.browser,
    credentialId: verified.credentialId,
    publicKeySpkiBase64: verified.publicKeySpkiBase64,
    publicKeyFingerprint: fingerprint,
    coseAlg: verified.coseAlg,
    aaguid: verified.aaguid,
    signCount: verified.signCount,
    authenticatorAttachment: params.authenticatorAttachment === 'cross-platform' ? 'cross-platform' : 'platform',
    rpId: ch.rpId,
    registeredOrigin: params.allowedOrigins[0] || `https://${ch.rpId}`,
    isPrimaryMasterKey: true,
    primaryActivatedAt: nowIso,
    userPresent: verified.userPresent,
    userVerified: verified.userVerified,
    backupEligible: verified.backupEligible,
    backupState: verified.backupState,
    isDeviceBound: verified.isDeviceBound,
    userVerificationEnforced: true,
    createdAt: nowIso,
    lastUsedAt: nowIso,
    lastIp: params.ip,
  };

  v.masterKeys.unshift(record);
  v.masterKeys = v.masterKeys.slice(0, 12);
  v.ownerIdentityInitialized = true;
  v.enforceTrustedDeviceVerification = true;

  const saved = await persistVault(v);
  if (!saved.ok) {
    vaultCache = prev;
    return { ok: false, statusCode: 503, error: saved.error };
  }

  await emitSecurityLifecycleEvent({
    event: ch.isReplacement ? 'PRIMARY_DEVICE_TRANSFERRED' : 'MASTER_KEY_REGISTERED',
    severity: 'critical',
    ip: params.ip,
    auditSummary: `تسجيل المفتاح الرئيسي التشفيري (Primary Device): ${labelClean} [FP:${fingerprint.slice(0, 10)}] (بدء فترة انتظار 7 أيام).`,
    notifTitle: ch.isReplacement ? 'تم نقل الجهاز الرئيسي بنجاح' : 'تم تفعيل الجهاز الرئيسي للمالك',
    notifBody: `الجهاز النشط الآن: ${labelClean}. تبدأ فترة الانتظار الإلزامية (7 أيام) قبل اعتماد أجهزة إضافية.`,
    emailSubject: ch.isReplacement
      ? 'CRITICAL NIAPOLOR Alert — Primary Device Transferred'
      : 'NIAPOLOR Security Alert — Primary MASTER KEY Registered',
    emailText: `A hardware/platform Primary Device (${labelClean}) was activated for NIAPOLOR.\nPublic Key Fingerprint: ${fingerprint}\nOld Master Keys Revoked: ${revokedOldCount}\n7-Day Device Approval Waiting Period Starts Now.\nIP: ${params.ip}\nTime: ${nowIso}`,
    meta: { keyId: record.keyId, revokedOldCount, coseAlg: record.coseAlg },
  });

  return { ok: true, masterKey: record, revokedOldCount };
}

export async function createPrimaryTransferRegistrationOptions(params: {
  rpId: string;
  rpName?: string;
  label?: string;
  deviceModelLabel?: string;
  osLabel?: string;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  challengeId?: string;
  expiresAt?: number;
  options?: {
    challenge: string;
    rp: { name: string; id: string };
    user: { id: string; name: string; displayName: string };
    pubKeyCredParams: Array<{ type: 'public-key'; alg: number }>;
    timeout: number;
    attestation: 'none';
    authenticatorSelection: {
      authenticatorAttachment: 'platform';
      residentKey: 'preferred';
      userVerification: 'required';
    };
    excludeCredentials: Array<{ type: 'public-key'; id: string }>;
  };
}> {
  const v = loadVaultSync();
  const activeCount = v.masterKeys.filter((k) => !k.revokedAt).length;
  if (activeCount === 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'لا يوجد جهاز رئيسي نشط للنقل؛ استخدم مسار تسجيل الجهاز الرئيسي الأول.',
    };
  }

  const challenge = bufferToBase64Url(crypto.randomBytes(32));
  const challengeId = `mkxfer_${crypto.randomBytes(12).toString('hex')}`;
  const now = Date.now();
  const expiresAt = now + 5 * 60 * 1000;

  v.webAuthnChallenges.unshift({
    challengeId,
    purpose: 'master_key_transfer',
    challenge,
    rpId: params.rpId.toLowerCase(),
    actionLabel: params.label || params.deviceModelLabel || 'Transferred Primary Device',
    isReplacement: true,
    createdAt: now,
    expiresAt,
  });
  await persistVault(v, true);

  const userId = bufferToBase64Url(
    crypto.createHash('sha256').update(`niapolor-owner:${v.ownerEmail}`).digest().subarray(0, 16)
  );

  return {
    ok: true,
    challengeId,
    expiresAt,
    options: {
      challenge,
      rp: { name: params.rpName || 'NIAPOLOR Owner Security', id: params.rpId.toLowerCase() },
      user: {
        id: userId,
        name: v.ownerEmail,
        displayName: 'NIAPOLOR Master Owner',
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      timeout: 120000,
      attestation: 'none',
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'preferred',
        userVerification: 'required',
      },
      excludeCredentials: v.masterKeys
        .filter((k) => !k.revokedAt)
        .map((k) => ({ type: 'public-key' as const, id: k.credentialId })),
    },
  };
}

export async function completeAtomicPrimaryDeviceTransfer(params: {
  challengeId: string;
  attestationObject: string;
  clientDataJSON: string;
  rawId?: string;
  label?: string;
  deviceModelLabel?: string;
  osLabel?: string;
  authenticatorAttachment?: 'platform' | 'cross-platform';
  allowedOrigins: string[];
  userAgent: string;
  ip: string;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  masterKey?: MasterKeyRecord;
  revokedOldCount?: number;
}> {
  const v = loadVaultSync();
  const ch = v.webAuthnChallenges.find(
    (c) => c.challengeId === String(params.challengeId || '').trim() && c.purpose === 'master_key_transfer'
  );
  if (!ch) {
    return { ok: false, statusCode: 400, error: 'تحدي نقل الجهاز الرئيسي غير موجود أو غير صالح.' };
  }
  if (ch.consumedAt) {
    return { ok: false, statusCode: 403, error: 'تم استهلاك تحدي النقل مسبقاً.' };
  }
  if (ch.expiresAt < Date.now()) {
    return { ok: false, statusCode: 403, error: 'انتهت صلاحية تحدي نقل الجهاز الرئيسي.' };
  }

  let verified;
  try {
    verified = verifyWebAuthnRegistration({
      attestationObject: params.attestationObject,
      clientDataJSON: params.clientDataJSON,
      expectedChallenge: ch.challenge,
      expectedRpId: ch.rpId,
      allowedOrigins: params.allowedOrigins,
      rawId: params.rawId,
    });
  } catch (err: any) {
    return { ok: false, statusCode: 403, error: err?.message || 'فشل التحقق التشفيري من الجهاز الرئيسي الجديد أثناء النقل.' };
  }

  // Snapshot before atomic mutation — rolled back completely if persistence fails
  const prev = JSON.parse(JSON.stringify(v)) as OwnerProtectionVault;
  ch.consumedAt = Date.now();
  const nowIso = new Date().toISOString();

  let revokedOldCount = 0;
  for (const k of v.masterKeys) {
    if (!k.revokedAt) {
      k.revokedAt = nowIso;
      k.revokedReason = 'ATOMIC_PRIMARY_DEVICE_TRANSFER';
      k.isPrimaryMasterKey = false;
      revokedOldCount++;
    }
  }

  const uaInfo = parseUserAgentSummary(params.userAgent);
  const modelClean = String(params.deviceModelLabel || uaInfo.defaultName || 'New Primary Device').trim().slice(0, 64);
  const osClean = String(params.osLabel || 'Platform').trim().slice(0, 48);
  const labelClean = String(params.label || `${modelClean} (${osClean})`).trim().slice(0, 72);
  const fingerprint = crypto
    .createHash('sha256')
    .update(Buffer.from(verified.publicKeySpkiBase64, 'base64'))
    .digest('hex')
    .slice(0, 24)
    .toUpperCase();

  const newPrimary: MasterKeyRecord = {
    keyId: `mk_${crypto.randomBytes(10).toString('hex')}`,
    label: labelClean,
    deviceModelLabel: modelClean,
    osLabel: osClean,
    deviceType: uaInfo.deviceType === 'unknown' ? 'desktop' : uaInfo.deviceType,
    browser: uaInfo.browser,
    credentialId: verified.credentialId,
    publicKeySpkiBase64: verified.publicKeySpkiBase64,
    publicKeyFingerprint: fingerprint,
    coseAlg: verified.coseAlg,
    aaguid: verified.aaguid,
    signCount: verified.signCount,
    authenticatorAttachment: params.authenticatorAttachment === 'cross-platform' ? 'cross-platform' : 'platform',
    rpId: ch.rpId,
    registeredOrigin: params.allowedOrigins[0] || `https://${ch.rpId}`,
    isPrimaryMasterKey: true,
    primaryActivatedAt: nowIso,
    userPresent: verified.userPresent,
    userVerified: verified.userVerified,
    backupEligible: verified.backupEligible,
    backupState: verified.backupState,
    isDeviceBound: verified.isDeviceBound,
    userVerificationEnforced: true,
    createdAt: nowIso,
    lastUsedAt: nowIso,
    lastIp: params.ip,
  };

  v.masterKeys.unshift(newPrimary);
  v.masterKeys = v.masterKeys.slice(0, 12);
  v.ownerIdentityInitialized = true;
  v.enforceTrustedDeviceVerification = true;

  const saved = await persistVault(v);
  if (!saved.ok) {
    vaultCache = prev;
    return { ok: false, statusCode: 503, error: saved.error };
  }

  await emitSecurityLifecycleEvent({
    event: 'PRIMARY_DEVICE_TRANSFERRED',
    severity: 'critical',
    ip: params.ip,
    auditSummary: `نقل ذري للجهاز الرئيسي إلى "${labelClean}" وإبطال ${revokedOldCount} مفتاح قديم وإعادة ضبط فترة الانتظار (7 أيام).`,
    notifTitle: 'نقل ذري للجهاز الرئيسي',
    notifBody: `تم نقل الصلاحية الرئيسية إلى "${labelClean}" وإبطال الجهاز السابق. فترة انتظار 7 أيام نشطة الآن.`,
    emailSubject: 'CRITICAL NIAPOLOR Alert — Atomic Primary Device Transfer Completed',
    emailText: `Primary Device authority was atomically transferred to "${labelClean}" (${fingerprint}).\nPrevious Primary Keys Revoked: ${revokedOldCount}\n7-Day Waiting Period Reset.\nIP: ${params.ip}\nTime: ${nowIso}`,
    meta: { newKeyId: newPrimary.keyId, revokedOldCount },
  });

  return { ok: true, masterKey: newPrimary, revokedOldCount };
}

export async function createWebAuthnLoginOptions(params: {
  rpId: string;
}): Promise<{
  ok: boolean;
  available: boolean;
  reason?: string;
  challengeId?: string;
  expiresAt?: number;
  options?: {
    challenge: string;
    rpId: string;
    timeout: number;
    userVerification: 'required';
    allowCredentials: Array<{ type: 'public-key'; id: string }>;
  };
}> {
  const v = loadVaultSync();
  const activeKeys = v.masterKeys.filter((k) => !k.revokedAt);
  if (activeKeys.length === 0) {
    return { ok: false, available: false, reason: 'NO_ACTIVE_PRIMARY_DEVICE' };
  }

  const challenge = bufferToBase64Url(crypto.randomBytes(32));
  const challengeId = `mklogin_${crypto.randomBytes(12).toString('hex')}`;
  const now = Date.now();
  const expiresAt = now + 3 * 60 * 1000;

  v.webAuthnChallenges.unshift({
    challengeId,
    purpose: 'master_key_login',
    challenge,
    rpId: params.rpId.toLowerCase(),
    actionLabel: 'owner_panel_login',
    createdAt: now,
    expiresAt,
  });
  await persistVault(v, true);

  return {
    ok: true,
    available: true,
    challengeId,
    expiresAt,
    options: {
      challenge,
      rpId: activeKeys[0].rpId || params.rpId.toLowerCase(),
      timeout: 90000,
      userVerification: 'required',
      allowCredentials: activeKeys.map((k) => ({ type: 'public-key' as const, id: k.credentialId })),
    },
  };
}

export async function verifyWebAuthnLoginAssertion(params: {
  challengeId: string;
  credentialId: string;
  authenticatorData: string;
  clientDataJSON: string;
  signature: string;
  allowedOrigins: string[];
  ip: string;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  suspiciousFlag?: string;
  keyRec?: MasterKeyRecord;
}> {
  const v = loadVaultSync();
  const ch = v.webAuthnChallenges.find(
    (c) => c.challengeId === String(params.challengeId || '').trim() && c.purpose === 'master_key_login'
  );
  if (!ch) {
    return { ok: false, statusCode: 400, error: 'معرف تحدي تسجيل الدخول الحيوي غير صالح أو منتهي.' };
  }
  if (ch.consumedAt) {
    return {
      ok: false,
      statusCode: 403,
      suspiciousFlag: 'WEBAUTHN_CHALLENGE_REPLAY',
      error: 'تم استهلاك تحدي الدخول الحيوي مسبقاً.',
    };
  }
  if (ch.expiresAt < Date.now()) {
    return { ok: false, statusCode: 403, error: 'انتهت صلاحية تحدي الدخول الحيوي.' };
  }

  const keyRec = v.masterKeys.find((k) => k.credentialId === String(params.credentialId || '').trim());
  if (!keyRec) {
    return {
      ok: false,
      statusCode: 403,
      suspiciousFlag: 'UNKNOWN_WEBAUTHN_CREDENTIAL',
      error: 'مفتاح المرور المقدم غير مسجل كجهاز رئيسي للمالك.',
    };
  }
  if (keyRec.revokedAt) {
    await emitSecurityLifecycleEvent({
      event: 'REVOKED_MASTER_KEY_REJECTED',
      severity: 'critical',
      ip: params.ip,
      auditSummary: `رفض محاولة دخول عبر WebAuthn بمفتاح مبطل (${keyRec.label}).`,
      notifTitle: 'رفض محاولة دخول بمفتاح مبطل',
      notifBody: `حاول طرف ما استخدام المفتاح المبطل "${keyRec.label}" لتسجيل الدخول.`,
      emailSubject: 'CRITICAL NIAPOLOR Alert — Revoked Master Key Login Attempt Blocked',
      emailText: `A login attempt using revoked Master Key "${keyRec.label}" was blocked.\nIP: ${params.ip}\nTime: ${new Date().toISOString()}`,
      meta: { keyId: keyRec.keyId },
    });
    return {
      ok: false,
      statusCode: 403,
      suspiciousFlag: 'REVOKED_MASTER_KEY_ATTEMPT',
      error: 'تم إبطال هذا المفتاح الرئيسي ولا يمكن استخدامه للدخول.',
    };
  }

  let verified;
  try {
    verified = verifyWebAuthnAssertion({
      credentialId: keyRec.credentialId,
      publicKeySpkiBase64: keyRec.publicKeySpkiBase64,
      coseAlg: keyRec.coseAlg,
      storedSignCount: keyRec.signCount,
      expectedRpId: keyRec.rpId || ch.rpId,
      expectedChallenge: ch.challenge,
      allowedOrigins: params.allowedOrigins,
      authenticatorData: params.authenticatorData,
      clientDataJSON: params.clientDataJSON,
      signature: params.signature,
      rawId: params.credentialId,
    });
  } catch (err: any) {
    ch.consumedAt = Date.now();
    await persistVault(v, true).catch(() => {});
    appendSecurityAuditEvent({
      event: 'WEBAUTHN_AUTH_FAILED',
      severity: 'warning',
      actor: v.ownerEmail,
      ip: params.ip,
      summary: `فشل التحقق التلقائي عبر WebAuthn (${err?.message || 'assertion invalid'}).`,
      meta: { keyId: keyRec.keyId },
    });
    return {
      ok: false,
      statusCode: 403,
      suspiciousFlag: 'WEBAUTHN_SIGNATURE_INVALID',
      error: err?.message || 'فشل التحقق التشفيري من البصمة/المفتاح.',
    };
  }

  ch.consumedAt = Date.now();
  keyRec.signCount = verified.signCount;
  keyRec.userPresent = verified.userPresent;
  keyRec.userVerified = verified.userVerified;
  keyRec.backupEligible = verified.backupEligible;
  keyRec.backupState = verified.backupState;
  keyRec.lastUsedAt = new Date().toISOString();
  keyRec.lastIp = params.ip;
  await persistVault(v, true);

  return { ok: true, keyRec };
}

export async function createMasterKeyStepUpOptions(params: {
  purpose: 'master_key_stepup' | 'master_key_phone_auth';
  actionLabel?: string;
  rpId: string;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  challengeId?: string;
  expiresAt?: number;
  options?: {
    challenge: string;
    rpId: string;
    timeout: number;
    userVerification: 'required';
    allowCredentials: Array<{ type: 'public-key'; id: string }>;
  };
}> {
  const v = loadVaultSync();
  const activeKeys = v.masterKeys.filter((k) => !k.revokedAt);
  if (activeKeys.length === 0) {
    return {
      ok: false,
      statusCode: 404,
      error: 'لا يوجد مفتاح رئيسي (Master Key) نشط مسجل حالياً.',
    };
  }

  const challenge = bufferToBase64Url(crypto.randomBytes(32));
  const challengeId = `mkchk_${crypto.randomBytes(12).toString('hex')}`;
  const now = Date.now();
  const expiresAt = now + 3 * 60 * 1000;

  v.webAuthnChallenges.unshift({
    challengeId,
    purpose: params.purpose,
    challenge,
    rpId: params.rpId.toLowerCase(),
    actionLabel: params.actionLabel,
    createdAt: now,
    expiresAt,
  });
  await persistVault(v, true);

  return {
    ok: true,
    challengeId,
    expiresAt,
    options: {
      challenge,
      rpId: activeKeys[0].rpId || params.rpId.toLowerCase(),
      timeout: 120000,
      userVerification: 'required',
      allowCredentials: activeKeys.map((k) => ({ type: 'public-key' as const, id: k.credentialId })),
    },
  };
}

export async function verifyMasterKeyStepUp(params: {
  challengeId: string;
  expectedPurpose?: 'master_key_stepup' | 'master_key_phone_auth';
  credentialId: string;
  authenticatorData: string;
  clientDataJSON: string;
  signature: string;
  allowedOrigins: string[];
  hmacSecret: string;
  ip: string;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  keyId?: string;
  masterKeyProof?: string;
  phoneAuthToken?: string;
}> {
  const v = loadVaultSync();
  const ch = v.webAuthnChallenges.find((c) => c.challengeId === String(params.challengeId || '').trim());
  if (!ch) {
    return { ok: false, statusCode: 400, error: 'معرف تحدي المفتاح الرئيسي غير صالح أو مفقود.' };
  }
  if (params.expectedPurpose && ch.purpose !== params.expectedPurpose) {
    return { ok: false, statusCode: 403, error: 'نوع تحدي المفتاح الرئيسي غير متطابق.' };
  }
  if (ch.consumedAt) {
    return { ok: false, statusCode: 403, error: 'تم استخدام تحدي التوقيع مسبقاً (ممنوع إعادة الاستخدام).' };
  }
  if (ch.expiresAt < Date.now()) {
    return { ok: false, statusCode: 403, error: 'انتهت صلاحية تحدي التوقيع (3 دقائق).' };
  }

  const keyRec = v.masterKeys.find((k) => k.credentialId === String(params.credentialId || '').trim());
  if (!keyRec) {
    return { ok: false, statusCode: 403, error: 'هذا المفتاح غير مسجل ضمن مفاتيح المالك المعتمدة.' };
  }
  if (keyRec.revokedAt) {
    appendSecurityAuditEvent({
      event: 'REVOKED_MASTER_KEY_REJECTED',
      severity: 'critical',
      actor: v.ownerEmail,
      ip: params.ip,
      summary: `رفض محاولة مصادقة بمفتاح رئيسي مبطل (${keyRec.label}).`,
      meta: { keyId: keyRec.keyId },
    });
    return { ok: false, statusCode: 403, error: 'تم إبطال هذا المفتاح الرئيسي ولا يمكنه التوقيع أو الموافقة.' };
  }

  let verified;
  try {
    verified = verifyWebAuthnAssertion({
      credentialId: keyRec.credentialId,
      publicKeySpkiBase64: keyRec.publicKeySpkiBase64,
      coseAlg: keyRec.coseAlg,
      storedSignCount: keyRec.signCount,
      expectedRpId: keyRec.rpId || ch.rpId,
      expectedChallenge: ch.challenge,
      allowedOrigins: params.allowedOrigins,
      authenticatorData: params.authenticatorData,
      clientDataJSON: params.clientDataJSON,
      signature: params.signature,
      rawId: params.credentialId,
    });
  } catch (err: any) {
    appendSecurityAuditEvent({
      event: 'MASTER_KEY_SIGNATURE_FAILED',
      severity: 'critical',
      actor: v.ownerEmail,
      ip: params.ip,
      summary: `فشل التحقق من توقيع المفتاح الرئيسي: ${err?.message || 'signature invalid'}.`,
      meta: { keyId: keyRec.keyId },
    });
    return { ok: false, statusCode: 403, error: err?.message || 'توقيع المفتاح الرئيسي غير صالح.' };
  }

  ch.consumedAt = Date.now();
  keyRec.signCount = verified.signCount;
  keyRec.userPresent = verified.userPresent;
  keyRec.userVerified = verified.userVerified;
  keyRec.backupEligible = verified.backupEligible;
  keyRec.backupState = verified.backupState;
  keyRec.lastUsedAt = new Date().toISOString();
  keyRec.lastIp = params.ip;
  await persistVault(v, true);

  if (ch.purpose === 'master_key_phone_auth') {
    const phoneAuthToken = issueSignedSingleUseToken('mkphone1', keyRec.keyId, 5 * 60 * 1000, params.hmacSecret);
    return { ok: true, keyId: keyRec.keyId, phoneAuthToken };
  }

  const purposeHash = hmacHex(params.hmacSecret, ch.actionLabel || 'sensitive_action').slice(0, 16);
  const masterKeyProof = issueSignedSingleUseToken('mkproof1', `${keyRec.keyId}:${purposeHash}`, 3 * 60 * 1000, params.hmacSecret);

  appendSecurityAuditEvent({
    event: 'MASTER_KEY_VERIFIED',
    severity: 'info',
    actor: v.ownerEmail,
    ip: params.ip,
    summary: `توقيع ومصادقة ناجحة من المفتاح الرئيسي (${keyRec.label}).`,
    meta: { keyId: keyRec.keyId, actionLabel: ch.actionLabel || 'stepup' },
  });

  return { ok: true, keyId: keyRec.keyId, masterKeyProof };
}

export async function revokeMasterKey(params: {
  keyId: string;
  reason: string;
  ip: string;
}): Promise<{ ok: boolean; statusCode?: number; error?: string; revokedKey?: MasterKeyRecord }> {
  const v = loadVaultSync();
  const target = v.masterKeys.find((k) => k.keyId === String(params.keyId || '').trim());
  if (!target) {
    return { ok: false, statusCode: 404, error: 'المفتاح الرئيسي المطلوب غير موجود.' };
  }
  if (target.revokedAt) {
    return { ok: false, statusCode: 400, error: 'هذا المفتاح الرئيسي مبطل بالفعل.' };
  }
  const activeCount = v.masterKeys.filter((k) => !k.revokedAt).length;
  if (activeCount <= 1) {
    return {
      ok: false,
      statusCode: 409,
      error: 'لا يمكن إبطال الجهاز الرئيسي الوحيد مباشرة؛ استخدم النقل الذري للجهاز الرئيسي أو الاستعادة الطارئة لضمان وجود جهاز رئيسي واحد نشط دائماً.',
    };
  }

  const prev = JSON.parse(JSON.stringify(v)) as OwnerProtectionVault;
  const nowIso = new Date().toISOString();
  target.revokedAt = nowIso;
  target.revokedReason = String(params.reason || 'REVOKED_BY_OWNER').slice(0, 120);
  target.isPrimaryMasterKey = false;

  const saved = await persistVault(v);
  if (!saved.ok) {
    vaultCache = prev;
    return { ok: false, statusCode: 503, error: saved.error };
  }

  await emitSecurityLifecycleEvent({
    event: 'MASTER_KEY_REVOKED',
    severity: 'critical',
    ip: params.ip,
    auditSummary: `إبطال المفتاح الرئيسي "${target.label}" نهائياً (${target.revokedReason}).`,
    notifTitle: 'تم إبطال مفتاح رئيسي',
    notifBody: `تم إبطال المفتاح "${target.label}".`,
    emailSubject: 'CRITICAL NIAPOLOR Security Alert — Primary MASTER KEY Revoked',
    emailText: `Primary Master Key "${target.label}" (${target.publicKeyFingerprint}) was revoked.\nReason: ${target.revokedReason}\nIP: ${params.ip}\nTime: ${nowIso}`,
    meta: { keyId: target.keyId },
  });

  return { ok: true, revokedKey: target };
}

export async function createPendingMasterKeyApproval(params: {
  kind: 'device_login' | 'sensitive_action';
  actionLabel?: string;
  userAgent: string;
  ip: string;
  hmacSecret: string;
}): Promise<{
  approvalId: string;
  pollSecret: string;
  challenge: string;
  expiresAt: number;
  emailMasked: string;
  hasActiveMasterKey: boolean;
  requestDevice: PendingMasterKeyApproval['requestDevice'];
  delivery: SendSecurityEmailResult;
}> {
  const v = loadVaultSync();
  const uaInfo = parseUserAgentSummary(params.userAgent);
  const approvalId = `mka_${crypto.randomBytes(12).toString('hex')}`;
  const pollSecret = crypto.randomBytes(24).toString('hex');
  const challenge = bufferToBase64Url(crypto.randomBytes(32));
  const nowIso = new Date().toISOString();
  const expiresAt = Date.now() + 5 * 60 * 1000;

  const rec: PendingMasterKeyApproval = {
    approvalId,
    kind: params.kind,
    ...(params.actionLabel ? { actionLabel: params.actionLabel.slice(0, 80) } : {}),
    challenge,
    pollSecretHash: hmacHex(params.hmacSecret, `${approvalId}:${pollSecret}`),
    requestDevice: {
      deviceType: uaInfo.deviceType,
      browser: uaInfo.browser,
      defaultName: uaInfo.defaultName,
      ip: params.ip,
      userAgentSummary: uaInfo.summary,
    },
    status: 'pending',
    createdAt: nowIso,
    expiresAt,
  };

  v.pendingLoginApprovals.unshift(rec);
  await persistVault(v, true);

  appendSecurityAuditEvent({
    event: 'MASTER_KEY_APPROVAL_REQUESTED',
    severity: 'warning',
    actor: v.ownerEmail,
    ip: params.ip,
    summary: `طلب موافقة من المفتاح الرئيسي (${params.kind === 'sensitive_action' ? params.actionLabel || 'عملية حساسة' : uaInfo.defaultName}).`,
    meta: { approvalId, kind: params.kind, deviceType: uaInfo.deviceType, browser: uaInfo.browser },
  });

  const delivery = await recordAndSendOwnerNotification({
    eventType: 'MASTER_KEY_APPROVAL_REQUESTED',
    subject:
      params.kind === 'sensitive_action'
        ? `NIAPOLOR Master Key Approval Required — ${params.actionLabel || 'Sensitive Action'}`
        : `NIAPOLOR Security Alert — New Device Login Request (${uaInfo.defaultName})`,
    text: `A request requires authorization from your primary Master Key (Samsung Galaxy A05):\nType: ${params.kind}\nAction: ${params.actionLabel || 'Admin Panel Access'}\nDevice: ${uaInfo.defaultName}\nBrowser: ${uaInfo.browser}\nIP: ${params.ip}\nTime: ${nowIso}\nApproval ID: ${approvalId}\n\nIf this was not you, open NIAPOLOR Owner Security Center and reject it immediately.`,
  });

  return {
    approvalId,
    pollSecret,
    challenge,
    expiresAt,
    emailMasked: maskEmailAddress(v.ownerEmail),
    hasActiveMasterKey: hasActiveMasterKey(),
    requestDevice: rec.requestDevice,
    delivery,
  };
}

export function listPendingMasterKeyApprovals(): Array<{
  approvalId: string;
  kind: 'device_login' | 'sensitive_action';
  actionLabel?: string;
  challenge: string;
  rpId: string;
  allowCredentialIds: string[];
  requestDevice: PendingMasterKeyApproval['requestDevice'];
  status: PendingMasterKeyApproval['status'];
  createdAt: string;
  expiresAt: number;
  decidedAt?: string;
}> {
  const v = loadVaultSync();
  const now = Date.now();
  const activeKeys = v.masterKeys.filter((k) => !k.revokedAt);
  const rpId = activeKeys[0]?.rpId || '';
  const allowCredentialIds = activeKeys.map((k) => k.credentialId);

  return v.pendingLoginApprovals
    .filter((a) => a.status === 'pending' && a.expiresAt > now)
    .map((a) => ({
      approvalId: a.approvalId,
      kind: a.kind,
      actionLabel: a.actionLabel,
      challenge: a.challenge,
      rpId,
      allowCredentialIds,
      requestDevice: a.requestDevice,
      status: a.status,
      createdAt: a.createdAt,
      expiresAt: a.expiresAt,
      decidedAt: a.decidedAt,
    }));
}

export async function decideMasterKeyApproval(params: {
  approvalId: string;
  decision: 'approve' | 'reject';
  trustDevice?: boolean;
  credentialId?: string;
  authenticatorData?: string;
  clientDataJSON?: string;
  signature?: string;
  allowedOrigins: string[];
  ip: string;
  allowAdminRejectionWithoutWebAuthn?: boolean;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  cooldownActive?: boolean;
  unlocksAt?: number;
  waitRemainingMs?: number;
  error?: string;
  approval?: PendingMasterKeyApproval;
}> {
  const v = loadVaultSync();
  const approval = v.pendingLoginApprovals.find((a) => a.approvalId === String(params.approvalId || '').trim());
  if (!approval) {
    return { ok: false, statusCode: 404, error: 'طلب الموافقة غير موجود.' };
  }
  if (approval.expiresAt < Date.now()) {
    approval.status = 'expired';
    await persistVault(v, true);
    return { ok: false, statusCode: 403, error: 'انتهت صلاحية طلب الموافقة (5 دقائق).' };
  }
  if (approval.status !== 'pending') {
    return { ok: false, statusCode: 409, error: `تم البت في هذا الطلب مسبقاً (${approval.status}).` };
  }

  const nowIso = new Date().toISOString();

  if (params.decision === 'reject') {
    if (!params.allowAdminRejectionWithoutWebAuthn) {
      if (!params.credentialId || !params.authenticatorData || !params.clientDataJSON || !params.signature) {
        return { ok: false, statusCode: 403, error: 'توقيع المفتاح الرئيسي مطلوب لرفض الطلب بدون جلسة مالك نشطة.' };
      }
      const keyRec = v.masterKeys.find((k) => k.credentialId === String(params.credentialId).trim());
      if (!keyRec || keyRec.revokedAt) {
        return { ok: false, statusCode: 403, error: 'المفتاح الرئيسي غير صالح أو مبطل.' };
      }
      try {
        const verified = verifyWebAuthnAssertion({
          credentialId: keyRec.credentialId,
          publicKeySpkiBase64: keyRec.publicKeySpkiBase64,
          coseAlg: keyRec.coseAlg,
          storedSignCount: keyRec.signCount,
          expectedRpId: keyRec.rpId,
          expectedChallenge: approval.challenge,
          allowedOrigins: params.allowedOrigins,
          authenticatorData: params.authenticatorData,
          clientDataJSON: params.clientDataJSON,
          signature: params.signature,
          rawId: params.credentialId,
        });
        keyRec.signCount = verified.signCount;
        keyRec.lastUsedAt = nowIso;
        keyRec.lastIp = params.ip;
        approval.decidedByKeyId = keyRec.keyId;
      } catch (err: any) {
        return { ok: false, statusCode: 403, error: err?.message || 'فشل التحقق من توقيع المفتاح الرئيسي.' };
      }
    }

    approval.status = 'rejected';
    approval.decidedAt = nowIso;
    approval.decidedIp = params.ip;
    approval.decisionMethod = params.allowAdminRejectionWithoutWebAuthn ? 'admin_reject' : 'master_key_webauthn';
    await persistVault(v, true);

    await emitSecurityLifecycleEvent({
      event: 'MASTER_KEY_APPROVAL_REJECTED',
      severity: 'critical',
      ip: params.ip,
      auditSummary: `رفض طلب دخول/عملية حساسة للجهاز (${approval.requestDevice.defaultName}) من ${approval.requestDevice.ip}.`,
      notifTitle: 'تم رفض طلب دخول جهاز جديد',
      notifBody: `رفض المالك طلب الوصول من الجهاز "${approval.requestDevice.defaultName}".`,
      emailSubject: 'NIAPOLOR Security Alert — Suspicious Access Request REJECTED',
      emailText: `An access/action request was REJECTED by the Owner.\nRequested Device: ${approval.requestDevice.defaultName} (${approval.requestDevice.ip})\nRejected By IP: ${params.ip}\nTime: ${nowIso}`,
      meta: { approvalId: approval.approvalId },
    });

    return { ok: true, approval };
  }

  // Enforce 7-day Primary Device waiting period before approving any new device login
  if (approval.kind === 'device_login') {
    const cooldown = getPrimaryDeviceCooldownState(v);
    if (cooldown.cooldownActive) {
      await emitSecurityLifecycleEvent({
        event: 'PRIMARY_DEVICE_COOLDOWN_BLOCKED_APPROVAL',
        severity: 'warning',
        ip: params.ip,
        auditSummary: `تم منع الموافقة على جهاز جديد (${approval.requestDevice.defaultName}) أثناء فترة الانتظار الإلزامية (7 أيام) للجهاز الرئيسي.`,
        notifTitle: 'حظر اعتماد جهاز خلال فترة الـ 7 أيام',
        notifBody: `يجب مرور 7 أيام كاملة من تفعيل الجهاز الرئيسي قبل الموافقة على أجهزة جديدة.`,
        emailSubject: 'NIAPOLOR Security Notice — Device Approval Blocked by 7-Day Primary Cooldown',
        emailText: `A new-device approval attempt (${approval.requestDevice.defaultName}) was blocked because the 7-day Primary Device waiting period is still active.\nRemaining ms: ${cooldown.waitRemainingMs}\nIP: ${params.ip}\nTime: ${nowIso}`,
        meta: { approvalId: approval.approvalId, waitRemainingMs: cooldown.waitRemainingMs },
      });
      return {
        ok: false,
        statusCode: 403,
        cooldownActive: true,
        unlocksAt: cooldown.unlocksAt,
        waitRemainingMs: cooldown.waitRemainingMs,
        error: 'فترة الانتظار الأمنية (7 أيام) بعد تفعيل الجهاز الرئيسي ما زالت سارية — لا يمكن الموافقة على أجهزة جديدة حالياً.',
      };
    }
  }

  // Approve MUST cryptographically verify WebAuthn Master Key signature when any active Master Key is enrolled
  const activeKeys = v.masterKeys.filter((k) => !k.revokedAt);
  if (activeKeys.length === 0) {
    return {
      ok: false,
      statusCode: 403,
      error: 'لا يوجد مفتاح رئيسي نشط للموافقة التشفيرية.',
    };
  }
  if (!params.credentialId || !params.authenticatorData || !params.clientDataJSON || !params.signature) {
    return {
      ok: false,
      statusCode: 403,
      error: 'يلزم التوقيع الحيوي من الجهاز الرئيسي (Primary Device) للموافقة.',
    };
  }

  const keyRec = v.masterKeys.find((k) => k.credentialId === String(params.credentialId).trim());
  if (!keyRec) {
    return { ok: false, statusCode: 403, error: 'بيانات اعتماد المفتاح الرئيسي غير معروفة.' };
  }
  if (keyRec.revokedAt) {
    appendSecurityAuditEvent({
      event: 'REVOKED_MASTER_KEY_REJECTED',
      severity: 'critical',
      actor: v.ownerEmail,
      ip: params.ip,
      summary: `رفض موافقة من مفتاح رئيسي مبطل (${keyRec.label}).`,
      meta: { approvalId: approval.approvalId, keyId: keyRec.keyId },
    });
    return { ok: false, statusCode: 403, error: 'تم إبطال هذا المفتاح الرئيسي ولا يمكنه منح الموافقة.' };
  }

  try {
    const verified = verifyWebAuthnAssertion({
      credentialId: keyRec.credentialId,
      publicKeySpkiBase64: keyRec.publicKeySpkiBase64,
      coseAlg: keyRec.coseAlg,
      storedSignCount: keyRec.signCount,
      expectedRpId: keyRec.rpId,
      expectedChallenge: approval.challenge,
      allowedOrigins: params.allowedOrigins,
      authenticatorData: params.authenticatorData,
      clientDataJSON: params.clientDataJSON,
      signature: params.signature,
      rawId: params.credentialId,
    });
    keyRec.signCount = verified.signCount;
    keyRec.lastUsedAt = nowIso;
    keyRec.lastIp = params.ip;
  } catch (err: any) {
    appendSecurityAuditEvent({
      event: 'MASTER_KEY_APPROVAL_SIGNATURE_INVALID',
      severity: 'critical',
      actor: v.ownerEmail,
      ip: params.ip,
      summary: `رفض محاولة توقيع موافقة غير صالحة للطلب ${approval.approvalId}: ${err?.message || 'invalid'}`,
      meta: { approvalId: approval.approvalId },
    });
    return { ok: false, statusCode: 403, error: err?.message || 'توقيع المفتاح الرئيسي غير صالح.' };
  }

  approval.status = 'approved';
  approval.decidedAt = nowIso;
  approval.decidedByKeyId = keyRec.keyId;
  approval.decidedIp = params.ip;
  approval.decisionMethod = 'master_key_webauthn';
  approval.trustApprovedDevice = Boolean(params.trustDevice);
  await persistVault(v, true);

  await emitSecurityLifecycleEvent({
    event: 'NEW_DEVICE_APPROVED',
    severity: 'warning',
    ip: params.ip,
    auditSummary: `موافقة تشفيرية من الجهاز الرئيسي "${keyRec.label}" للطلب (${approval.requestDevice.defaultName}).`,
    notifTitle: 'تمت الموافقة على جهاز/طلب جديد',
    notifBody: `منح الجهاز الرئيسي "${keyRec.label}" الموافقة لطلب (${approval.requestDevice.defaultName}).`,
    emailSubject: `NIAPOLOR Security Alert — Primary Device Approved (${approval.kind})`,
    emailText: `Your Primary Device (${keyRec.label}) cryptographically approved:\nRequest: ${approval.actionLabel || 'New Device Admin Access'}\nDevice: ${approval.requestDevice.defaultName}\nIP: ${approval.requestDevice.ip}\nTime: ${nowIso}`,
    meta: { approvalId: approval.approvalId, keyId: keyRec.keyId, trustDevice: Boolean(params.trustDevice) },
  });

  return { ok: true, approval };
}

export async function approvePendingLoginViaEmailOtpFallback(params: {
  approvalId: string;
  pollSecret: string;
  challengeId: string;
  emailOtp: string;
  hmacSecret: string;
  ip: string;
}): Promise<{ ok: boolean; statusCode?: number; error?: string }> {
  appendSecurityAuditEvent({
    event: 'EMAIL_DEVICE_AUTHORIZATION_BLOCKED',
    severity: 'warning',
    actor: getLockedOwnerEmail(),
    ip: params.ip,
    summary: 'منع محاولة تفويض جهاز جديد عبر البريد الإلكتروني (Gmail للتنبيهات الأمنية فقط).',
    meta: { approvalId: String(params.approvalId || '').slice(0, 24) },
  });
  return {
    ok: false,
    statusCode: 403,
    error: 'البريد الإلكتروني (Gmail) للتنبيهات الأمنية فقط ولا يُسمح إطلاقاً باستخدامه لتفويض أو تفعيل جهاز جديد.',
  };
}

export async function checkMasterKeyApprovalStatus(params: {
  approvalId: string;
  pollSecret: string;
  hmacSecret: string;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  status?: PendingMasterKeyApproval['status'];
  kind?: PendingMasterKeyApproval['kind'];
  expiresAt?: number;
}> {
  const v = loadVaultSync();
  const approval = v.pendingLoginApprovals.find((a) => a.approvalId === String(params.approvalId || '').trim());
  if (!approval) {
    return { ok: false, statusCode: 404, error: 'طلب الموافقة غير موجود.' };
  }
  const expectedHash = hmacHex(params.hmacSecret, `${approval.approvalId}:${String(params.pollSecret || '').trim()}`);
  if (!timingSafeHexEqual(expectedHash, approval.pollSecretHash)) {
    return { ok: false, statusCode: 403, error: 'رمز متابعة الطلب غير صالح.' };
  }
  if (approval.status === 'pending' && approval.expiresAt < Date.now()) {
    approval.status = 'expired';
    await persistVault(v, true);
  }
  return {
    ok: true,
    status: approval.status,
    kind: approval.kind,
    expiresAt: approval.expiresAt,
  };
}

export async function consumeApprovedMasterKeyRequest(params: {
  approvalId: string;
  pollSecret: string;
  trustDeviceName?: string;
  userAgent: string;
  ip: string;
  hmacSecret: string;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  kind?: PendingMasterKeyApproval['kind'];
  trustApprovedDevice?: boolean;
  trustedDevice?: TrustedDeviceRecord;
  signedDeviceToken?: string;
  masterKeyProof?: string;
}> {
  const v = loadVaultSync();
  const approval = v.pendingLoginApprovals.find((a) => a.approvalId === String(params.approvalId || '').trim());
  if (!approval) {
    return { ok: false, statusCode: 404, error: 'طلب الموافقة غير موجود.' };
  }
  const expectedHash = hmacHex(params.hmacSecret, `${approval.approvalId}:${String(params.pollSecret || '').trim()}`);
  if (!timingSafeHexEqual(expectedHash, approval.pollSecretHash)) {
    return { ok: false, statusCode: 403, error: 'رمز إتمام الطلب غير صالح.' };
  }
  if (approval.consumedAt || approval.status === 'consumed') {
    return { ok: false, statusCode: 403, error: 'تم استهلاك هذه الموافقة مسبقاً (ممنوع إعادة الاستخدام).' };
  }
  if (approval.expiresAt < Date.now()) {
    approval.status = 'expired';
    await persistVault(v, true);
    return { ok: false, statusCode: 403, error: 'انتهت صلاحية موافقة المفتاح الرئيسي.' };
  }
  if (approval.status !== 'approved') {
    return { ok: false, statusCode: 403, error: `الطلب لم تتم الموافقة عليه (${approval.status}).` };
  }

  approval.status = 'consumed';
  approval.consumedAt = Date.now();
  await persistVault(v, true);

  let trustedDevice: TrustedDeviceRecord | undefined;
  let signedDeviceToken: string | undefined;

  if (approval.kind === 'device_login' && approval.trustApprovedDevice) {
    const reg = await registerTrustedDevice({
      confirmTrust: true,
      name: params.trustDeviceName || approval.requestDevice.defaultName,
      userAgent: params.userAgent,
      ip: params.ip,
      hmacSecret: params.hmacSecret,
      actor: v.ownerEmail,
      bypassCooldownForMigrationOrBootstrap: true,
    });
    if (reg.ok) {
      trustedDevice = reg.device;
      signedDeviceToken = reg.signedDeviceToken;
    }
  }

  let masterKeyProof: string | undefined;
  if (approval.kind === 'sensitive_action') {
    const keyId = approval.decidedByKeyId || 'mk_approved';
    const purposeHash = hmacHex(params.hmacSecret, approval.actionLabel || 'sensitive_action').slice(0, 16);
    masterKeyProof = issueSignedSingleUseToken('mkproof1', `${keyId}:${purposeHash}`, 3 * 60 * 1000, params.hmacSecret);
  }

  return {
    ok: true,
    kind: approval.kind,
    trustApprovedDevice: approval.trustApprovedDevice,
    trustedDevice,
    signedDeviceToken,
    masterKeyProof,
  };
}

// ==========================================
// 6B. LAYER D — SECURITY DATA EXPORT (7-DAY UNTRUSTED HOLD)
// ==========================================

export async function requestSecurityDataExport(params: {
  deviceTrusted: boolean;
  ip: string;
  keyId?: string;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  immediate?: boolean;
  exportRecord?: PendingSecurityExportRecord;
}> {
  const v = loadVaultSync();
  const prev = JSON.parse(JSON.stringify(v)) as OwnerProtectionVault;
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const exportId = `exp_${crypto.randomBytes(10).toString('hex')}`;
  const immediate = Boolean(params.deviceTrusted);

  const rec: PendingSecurityExportRecord = {
    exportId,
    requestedAt: nowIso,
    unlockAt: immediate ? now : now + UNTRUSTED_EXPORT_DELAY_MS,
    requestedIp: params.ip,
    deviceTrustedOnRequest: immediate,
    status: immediate ? 'ready' : 'pending_delay',
    ...(params.keyId ? { requestedByKeyId: params.keyId } : {}),
  };

  v.pendingSecurityExports.unshift(rec);
  const saved = await persistVault(v);
  if (!saved.ok) {
    vaultCache = prev;
    return { ok: false, statusCode: 503, error: saved.error };
  }

  await emitSecurityLifecycleEvent({
    event: immediate ? 'SECURITY_EXPORT_READY' : 'SECURITY_EXPORT_DELAYED_7D',
    severity: immediate ? 'info' : 'warning',
    ip: params.ip,
    auditSummary: immediate
      ? `السماح بتصدير بيانات الأمان فوراً من جهاز موثوق (${exportId}).`
      : `تطبيق مهلة تأخير إلزامية (7 أيام) على تصدير بيانات الأمان لعدم وثوقية الجهاز (${exportId}).`,
    notifTitle: immediate ? 'تصدير بيانات الأمان جاهز' : 'تصدير بيانات الأمان مؤجل 7 أيام',
    notifBody: immediate
      ? `تم إنشاء حزمة تصدير بيانات الأمان (${exportId}) من جهاز موثوق.`
      : `تم تقييد طلب تصدير بيانات الأمان (${exportId}) بمهلة 7 أيام لأن الجهاز غير موثوق.`,
    emailSubject: immediate
      ? 'NIAPOLOR Security Notice — Security Data Export Ready'
      : 'NIAPOLOR Security Alert — Security Data Export Delayed (7 Days)',
    emailText: immediate
      ? `Security Data Export ${exportId} was prepared from a trusted device.\nIP: ${params.ip}\nTime: ${nowIso}`
      : `A Security Data Export (${exportId}) was requested from an untrusted device and locked under the mandatory 7-day security delay.\nUnlocks at: ${new Date(rec.unlockAt).toISOString()}\nIP: ${params.ip}`,
    meta: { exportId, immediate },
  });

  return { ok: true, immediate, exportRecord: rec };
}

export async function checkAndConsumeSecurityExport(params: {
  exportId: string;
  ip: string;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  unlocksAt?: number;
  waitRemainingMs?: number;
  exportRecord?: PendingSecurityExportRecord;
}> {
  const v = loadVaultSync();
  const rec = v.pendingSecurityExports.find((e) => e.exportId === String(params.exportId || '').trim());
  if (!rec) {
    return { ok: false, statusCode: 404, error: 'طلب تصدير بيانات الأمان غير موجود.' };
  }
  if (rec.status === 'cancelled') {
    return { ok: false, statusCode: 403, error: 'تم إلغاء طلب تصدير البيانات.' };
  }
  if (rec.status === 'downloaded') {
    return { ok: false, statusCode: 409, error: 'تم تنزيل حزمة تصدير البيانات هذه مسبقاً.' };
  }
  const now = Date.now();
  if (rec.unlockAt > now) {
    return {
      ok: false,
      statusCode: 403,
      unlocksAt: rec.unlockAt,
      waitRemainingMs: rec.unlockAt - now,
      error: 'حزمة التصدير قيد فترة التأخير الأمني الإلزامية (7 أيام للجهاز غير الموثوق).',
    };
  }

  rec.status = 'downloaded';
  rec.downloadedAt = new Date(now).toISOString();
  await persistVault(v, true);

  appendSecurityAuditEvent({
    event: 'SECURITY_EXPORT_DOWNLOADED',
    severity: 'warning',
    actor: v.ownerEmail,
    ip: params.ip,
    summary: `تنزيل حزمة تصدير بيانات الأمان (${rec.exportId}).`,
    meta: { exportId: rec.exportId },
  });

  return { ok: true, exportRecord: rec };
}

// ==========================================
// 7. SANITIZED OVERVIEW FOR UI
// ==========================================

export interface SanitizedOwnerSecurityOverview {
  ownerEmail: string;
  ownerEmailMasked: string;
  emailVerified: boolean;
  emailVerifiedAt?: string;
  emailDelivery: EmailDeliveryStatus;
  ownerIdentityInitialized: boolean;
  enforceTrustedDeviceVerification: boolean;
  hasActiveMasterKey: boolean;
  primaryDeviceCooldown: {
    hasActivePrimary: boolean;
    activePrimaryCount: number;
    primaryActivatedAt?: string;
    cooldownActive: boolean;
    unlocksAt?: number;
    waitRemainingMs: number;
  };
  masterKeys: Array<{
    keyId: string;
    label: string;
    deviceModelLabel: string;
    osLabel: string;
    deviceType: DeviceType;
    browser: string;
    publicKeyFingerprint: string;
    coseAlg: number;
    authenticatorAttachment: 'platform' | 'cross-platform';
    isPrimaryMasterKey: boolean;
    primaryActivatedAt?: string;
    userPresent?: boolean;
    userVerified?: boolean;
    backupEligible?: boolean;
    backupState?: boolean;
    isDeviceBound?: boolean;
    signCount: number;
    createdAt: string;
    lastUsedAt: string;
    lastIp: string;
    revokedAt?: string;
    revokedReason?: string;
  }>;
  pendingApprovals: ReturnType<typeof listPendingMasterKeyApprovals>;
  hasIndependentPassphrase: boolean;
  hasSecondaryRecovery: boolean;
  passphraseUpdatedAt?: string;
  recoveryCodesTotal: number;
  recoveryCodesRemaining: number;
  recoveryCodesGeneratedAt?: string;
  recoveryCodeHints: Array<{ id: string; hint: string; used: boolean; usedAt?: string }>;
  currentDeviceId?: string;
  currentDeviceTrusted: boolean;
  trustedDevices: Array<{
    deviceId: string;
    name: string;
    deviceType: DeviceType;
    browser: string;
    firstRegisteredAt: string;
    lastAccessedAt: string;
    lastIp: string;
    trusted: boolean;
    revokedAt?: string;
    revokedReason?: string;
    isCurrent: boolean;
  }>;
  activeSessions: ReturnType<typeof listPersistentAdminSessions>;
  recentNotifications: SecurityNotificationLogEntry[];
  lastRiskAssessment?: RiskAssessmentRecord;
  riskHistory: RiskAssessmentRecord[];
  pendingSecurityExports: PendingSecurityExportRecord[];
  manualRecoveryRequests: ManualRecoveryRequestRecord[];
  lastRecoveryAt?: string;
}

export function getOwnerSecurityCenterOverview(
  currentSessionId: string | null,
  currentDeviceId: string | null
): SanitizedOwnerSecurityOverview {
  const v = loadVaultSync();
  const activeSessions = listPersistentAdminSessions(currentSessionId);
  const currentDevice = currentDeviceId
    ? v.trustedDevices.find((d) => d.deviceId === currentDeviceId && d.trusted && !d.revokedAt)
    : undefined;
  const cooldown = getPrimaryDeviceCooldownState(v);

  return {
    ownerEmail: v.ownerEmail,
    ownerEmailMasked: maskEmailAddress(v.ownerEmail),
    emailVerified: v.emailVerified,
    emailVerifiedAt: v.emailVerifiedAt,
    emailDelivery: getEmailDeliveryStatus(),
    ownerIdentityInitialized: v.ownerIdentityInitialized,
    enforceTrustedDeviceVerification: isMultiDeviceProtectionEnforced(),
    hasActiveMasterKey: cooldown.hasActivePrimary,
    primaryDeviceCooldown: {
      hasActivePrimary: cooldown.hasActivePrimary,
      activePrimaryCount: cooldown.activePrimaryCount,
      primaryActivatedAt: cooldown.primaryActivatedAt,
      cooldownActive: cooldown.cooldownActive,
      unlocksAt: cooldown.unlocksAt,
      waitRemainingMs: cooldown.waitRemainingMs,
    },
    masterKeys: v.masterKeys.map((k) => ({
      keyId: k.keyId,
      label: k.label,
      deviceModelLabel: k.deviceModelLabel,
      osLabel: k.osLabel,
      deviceType: k.deviceType,
      browser: k.browser,
      publicKeyFingerprint: k.publicKeyFingerprint,
      coseAlg: k.coseAlg,
      authenticatorAttachment: k.authenticatorAttachment,
      isPrimaryMasterKey: k.isPrimaryMasterKey,
      primaryActivatedAt: k.primaryActivatedAt,
      userPresent: k.userPresent,
      userVerified: k.userVerified,
      backupEligible: k.backupEligible,
      backupState: k.backupState,
      isDeviceBound: k.isDeviceBound,
      signCount: k.signCount,
      createdAt: k.createdAt,
      lastUsedAt: k.lastUsedAt,
      lastIp: k.lastIp,
      revokedAt: k.revokedAt,
      revokedReason: k.revokedReason,
    })),
    pendingApprovals: listPendingMasterKeyApprovals(),
    hasIndependentPassphrase: Boolean(v.independentPassphraseArgon2),
    hasSecondaryRecovery: hasSecondaryOwnerRecoveryFactor(),
    passphraseUpdatedAt: v.passphraseUpdatedAt,
    recoveryCodesTotal: v.recoveryCodes.length,
    recoveryCodesRemaining: v.recoveryCodes.filter((c) => !c.usedAt).length,
    recoveryCodesGeneratedAt: v.recoveryCodesGeneratedAt,
    recoveryCodeHints: v.recoveryCodes.map((c) => ({
      id: c.id,
      hint: c.hint,
      used: Boolean(c.usedAt),
      usedAt: c.usedAt,
    })),
    currentDeviceId: currentDevice?.deviceId,
    currentDeviceTrusted: Boolean(currentDevice),
    trustedDevices: v.trustedDevices.map((d) => ({
      deviceId: d.deviceId,
      name: d.name,
      deviceType: d.deviceType,
      browser: d.browser,
      firstRegisteredAt: d.firstRegisteredAt,
      lastAccessedAt: d.lastAccessedAt,
      lastIp: d.lastIp,
      trusted: d.trusted,
      revokedAt: d.revokedAt,
      revokedReason: d.revokedReason,
      isCurrent: Boolean(currentDevice && currentDevice.deviceId === d.deviceId),
    })),
    activeSessions,
    recentNotifications: v.securityNotifications.slice(0, 20),
    lastRiskAssessment: v.lastRiskAssessment,
    riskHistory: (v.riskHistory || []).slice(0, 10),
    pendingSecurityExports: (v.pendingSecurityExports || []).slice(0, 10),
    manualRecoveryRequests: (v.manualRecoveryRequests || []).slice(0, 10),
    lastRecoveryAt: v.lastRecoveryAt,
  };
}
