import crypto from 'crypto';
import fs from 'fs';
import {
  atomicWriteJsonSync,
  getDataFilePath,
  isCloudPersistenceEnabled,
  loadCloudJson,
  loadCloudJsonWithMeta,
  saveCloudJson,
  savePersistentJson,
} from './cloudPersistence';
import { normalizeTunisianPhone } from '../src/data/governorates';
import type {
  SellerAccountPublic,
  SellerAccountStatus,
  SellerActivityEntry,
  SellerPermissions,
} from '../src/types/index';

const SELLER_DATA_FILE = getDataFilePath('seller_accounts.json');
const CLOUD_SELLER_KEY = 'echox:seller_accounts';
const PBKDF2_ITERATIONS = 120000;
const DUMMY_PBKDF2_SALT = crypto.randomBytes(16);
const SELLER_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface StoredSellerRecord {
  id: string;
  vendorId: string;
  storeName: string;
  ownerName: string;
  email: string;
  phone: string;
  governorate: string;
  address?: string;
  logo?: string;
  passwordHash: string;
  status: SellerAccountStatus;
  permissions: SellerPermissions;
  commissionRateOverride?: number | null;
  mustChangePassword?: boolean;
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
}

interface SellerDatabase {
  sellers: StoredSellerRecord[];
  revokedSessionIds: Record<string, number>;
  activities: SellerActivityEntry[];
  updatedAt: string;
}

const DEFAULT_PERMISSIONS: SellerPermissions = {
  canAddProducts: true,
  canEditProducts: true,
  canDeleteProducts: true,
  canUpdateOrderStatus: true,
  requiresProductApproval: false,
};

const memoryRevokedSellerSessions = new Map<string, number>();

function createInitialSellerDb(): SellerDatabase {
  return {
    sellers: [],
    revokedSessionIds: {},
    activities: [],
    updatedAt: new Date(0).toISOString(),
  };
}

function pruneRevokedSessions(raw?: Record<string, number>): Record<string, number> {
  const now = Date.now();
  const next: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return next;
  for (const [sid, exp] of Object.entries(raw)) {
    if (sid && typeof exp === 'number' && Number.isFinite(exp) && exp > now) {
      next[sid] = exp;
    }
  }
  return next;
}

function sanitizePermissions(raw?: Partial<SellerPermissions> | null, fallback = DEFAULT_PERMISSIONS): SellerPermissions {
  return {
    canAddProducts: typeof raw?.canAddProducts === 'boolean' ? raw.canAddProducts : fallback.canAddProducts,
    canEditProducts: typeof raw?.canEditProducts === 'boolean' ? raw.canEditProducts : fallback.canEditProducts,
    canDeleteProducts: typeof raw?.canDeleteProducts === 'boolean' ? raw.canDeleteProducts : fallback.canDeleteProducts,
    canUpdateOrderStatus:
      typeof raw?.canUpdateOrderStatus === 'boolean' ? raw.canUpdateOrderStatus : fallback.canUpdateOrderStatus,
    requiresProductApproval:
      typeof raw?.requiresProductApproval === 'boolean' ? raw.requiresProductApproval : fallback.requiresProductApproval,
  };
}

function loadSellerDb(): SellerDatabase {
  if (isCloudPersistenceEnabled()) {
    return createInitialSellerDb();
  }
  try {
    if (fs.existsSync(SELLER_DATA_FILE)) {
      const raw = JSON.parse(fs.readFileSync(SELLER_DATA_FILE, 'utf-8')) as Partial<SellerDatabase>;
      return {
        sellers: Array.isArray(raw.sellers) ? raw.sellers : [],
        revokedSessionIds: pruneRevokedSessions(raw.revokedSessionIds),
        activities: Array.isArray(raw.activities) ? raw.activities.slice(0, 1000) : [],
        updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : new Date(0).toISOString(),
      };
    }
  } catch (err) {
    console.warn('[SellerEngine] Notice loading seller database:', err);
  }
  return createInitialSellerDb();
}

let sellerDb: SellerDatabase = loadSellerDb();
let lastSellerSyncAt = 0;
let sellerWriteQueue: Promise<void> = Promise.resolve();

function withSellerLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = sellerWriteQueue.then(fn, fn);
  sellerWriteQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function mergeRemoteSellerDb(remote: Partial<SellerDatabase>) {
  const revoked = pruneRevokedSessions({
    ...sellerDb.revokedSessionIds,
    ...(remote.revokedSessionIds || {}),
  });
  for (const [sid, exp] of Object.entries(revoked)) {
    memoryRevokedSellerSessions.set(sid, exp);
  }
  sellerDb = {
    sellers: Array.isArray(remote.sellers) ? remote.sellers : sellerDb.sellers,
    revokedSessionIds: revoked,
    activities: Array.isArray(remote.activities) ? remote.activities.slice(0, 1000) : sellerDb.activities,
    updatedAt: typeof remote.updatedAt === 'string' && remote.updatedAt ? remote.updatedAt : sellerDb.updatedAt,
  };
}

let lastSellerCloudUpdateTime: string | undefined;
let lastSellerCloudExists: boolean | undefined;

async function persistSellerDbStrict(nextDb: SellerDatabase): Promise<{ ok: boolean; statusCode?: number; conflict?: boolean; error?: string }> {
  if (isCloudPersistenceEnabled()) {
    const res = await savePersistentJson(CLOUD_SELLER_KEY, SELLER_DATA_FILE, nextDb, {
      ...(lastSellerCloudUpdateTime ? { expectedUpdateTime: lastSellerCloudUpdateTime } : {}),
      ...(!lastSellerCloudUpdateTime && lastSellerCloudExists === false ? { expectedExists: false } : {}),
    });
    if (!res.ok) {
      if (res.conflict) {
        await syncSellerAccountsIfStale(true).catch(() => {});
      }
      return {
        ok: false,
        statusCode: res.conflict ? 409 : 503,
        conflict: res.conflict,
        error: res.error || 'تعذر حفظ بيانات حسابات البائعين في قاعدة البيانات السحابية.',
      };
    }
    if (res.updateTime) {
      lastSellerCloudUpdateTime = res.updateTime;
    }
    lastSellerCloudExists = true;
  } else {
    atomicWriteJsonSync(SELLER_DATA_FILE, nextDb);
  }
  sellerDb = nextDb;
  lastSellerSyncAt = Date.now();
  return { ok: true };
}

export async function hydrateSellerAccountsFromCloud(): Promise<void> {
  if (!isCloudPersistenceEnabled()) return;
  const meta = await loadCloudJsonWithMeta<Partial<SellerDatabase>>(CLOUD_SELLER_KEY).catch(() => null);
  if (!meta || meta.ok === false) {
    return;
  }
  lastSellerCloudUpdateTime = meta.updateTime;
  lastSellerCloudExists = meta.exists;
  if (meta.data && Array.isArray(meta.data.sellers)) {
    mergeRemoteSellerDb(meta.data);
    lastSellerSyncAt = Date.now();
    return;
  }
  if (meta.docStatus === 'confirmed_missing' && fs.existsSync(SELLER_DATA_FILE)) {
    try {
      const raw = JSON.parse(fs.readFileSync(SELLER_DATA_FILE, 'utf-8')) as Partial<SellerDatabase>;
      if (raw && Array.isArray(raw.sellers) && raw.sellers.length > 0) {
        mergeRemoteSellerDb(raw);
        const saved = await saveCloudJson(CLOUD_SELLER_KEY, sellerDb, { expectedExists: false }).catch(() => null);
        if (saved?.ok && saved.updateTime) {
          lastSellerCloudUpdateTime = saved.updateTime;
          lastSellerCloudExists = true;
        }
      }
    } catch {
      // ignore invalid local fallback
    }
  }
}

export async function syncSellerAccountsIfStale(force = false, maxAgeMs = 3000): Promise<void> {
  if (!isCloudPersistenceEnabled()) return;
  if (!force && Date.now() - lastSellerSyncAt < maxAgeMs) return;
  const meta = await loadCloudJsonWithMeta<Partial<SellerDatabase>>(CLOUD_SELLER_KEY).catch(() => null);
  if (!meta || meta.ok === false) return;
  lastSellerSyncAt = Date.now();
  lastSellerCloudUpdateTime = meta.updateTime;
  lastSellerCloudExists = meta.exists;
  if (meta.data && Array.isArray(meta.data.sellers)) {
    mergeRemoteSellerDb(meta.data);
  }
}

function hashSellerPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.pbkdf2Sync(password, Buffer.from(salt, 'hex'), PBKDF2_ITERATIONS, 32, 'sha256').toString('hex');
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${salt}$${derived}`;
}

function verifySellerPassword(password: string, storedHash: string): boolean {
  if (!password || !storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
  const iterations = Number(parts[1]);
  const saltHex = parts[2];
  const hashHex = parts[3];
  if (!Number.isFinite(iterations) || iterations < 10000 || !/^[a-f0-9]+$/i.test(saltHex) || !/^[a-f0-9]+$/i.test(hashHex)) {
    return false;
  }
  const derived = crypto.pbkdf2Sync(password, Buffer.from(saltHex, 'hex'), iterations, 32, 'sha256').toString('hex');
  if (derived.length !== hashHex.length) return false;
  return crypto.timingSafeEqual(Buffer.from(derived, 'hex'), Buffer.from(hashHex, 'hex'));
}

export function isValidEmailFormat(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 140;
}

export function isStrongSellerPassword(password: string): { valid: boolean; error?: string } {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return { valid: false, error: 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل (حتى 128 حرفاً).' };
  }
  return { valid: true };
}

export function toPublicSellerAccount(rec: StoredSellerRecord): SellerAccountPublic {
  return {
    id: rec.id,
    vendorId: rec.vendorId,
    storeName: rec.storeName,
    ownerName: rec.ownerName,
    email: rec.email,
    phone: rec.phone,
    governorate: rec.governorate,
    ...(rec.address ? { address: rec.address } : {}),
    ...(rec.logo ? { logo: rec.logo } : {}),
    status: rec.status,
    permissions: sanitizePermissions(rec.permissions),
    commissionRateOverride:
      typeof rec.commissionRateOverride === 'number' && Number.isFinite(rec.commissionRateOverride)
        ? rec.commissionRateOverride
        : null,
    mustChangePassword: Boolean(rec.mustChangePassword),
    ...(rec.lastLoginAt ? { lastLoginAt: rec.lastLoginAt } : {}),
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
  };
}

export function signSellerSessionToken(
  sellerId: string,
  vendorId: string,
  secret: string
): { token: string; expiresAt: number } {
  const sessionId = crypto.randomBytes(16).toString('hex');
  const issuedAt = Date.now();
  const expiresAt = issuedAt + SELLER_SESSION_TTL_MS;
  const payload = `sel1.${sellerId}.${vendorId}.${sessionId}.${issuedAt}.${expiresAt}`;
  const hmac = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return {
    token: `${payload}.${hmac}`,
    expiresAt,
  };
}

export function isSellerSessionRevoked(sessionId: string): boolean {
  if (!sessionId) return true;
  const memExp = memoryRevokedSellerSessions.get(sessionId);
  if (typeof memExp === 'number' && memExp > Date.now()) return true;
  const dbExp = sellerDb.revokedSessionIds?.[sessionId];
  return typeof dbExp === 'number' && dbExp > Date.now();
}

export async function revokeSellerSession(sessionId: string, expiresAt?: number): Promise<void> {
  if (!sessionId) return;
  const exp =
    typeof expiresAt === 'number' && Number.isFinite(expiresAt) && expiresAt > Date.now()
      ? expiresAt
      : Date.now() + SELLER_SESSION_TTL_MS;
  memoryRevokedSellerSessions.set(sessionId, exp);
  await withSellerLock(async () => {
    await syncSellerAccountsIfStale(true).catch(() => {});
    const pruned = pruneRevokedSessions(sellerDb.revokedSessionIds);
    pruned[sessionId] = exp;
    await persistSellerDbStrict({
      ...sellerDb,
      revokedSessionIds: pruned,
      updatedAt: new Date().toISOString(),
    }).catch(() => {});
  });
}

export function verifySellerSessionToken(
  token: string,
  secret: string
): { sellerId: string; vendorId: string; sessionId: string; issuedAt: number; expiresAt: number } | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 7 || parts[0] !== 'sel1') return null;
  const [ver, sellerId, vendorId, sessionId, iatStr, expStr, hmac] = parts;
  if (!sellerId || !vendorId || !sessionId || !hmac) return null;
  const payload = `${ver}.${sellerId}.${vendorId}.${sessionId}.${iatStr}.${expStr}`;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  if (hmac.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(hmac), Buffer.from(expected))) return null;
  const issuedAt = Number(iatStr);
  const expiresAt = Number(expStr);
  if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt) || expiresAt < Date.now()) {
    return null;
  }
  if (isSellerSessionRevoked(sessionId)) return null;
  return { sellerId, vendorId, sessionId, issuedAt, expiresAt };
}

export function getSellerAccountById(sellerId: string): SellerAccountPublic | null {
  const found = sellerDb.sellers.find((s) => s.id === sellerId);
  return found ? toPublicSellerAccount(found) : null;
}

export function getSellerAccountByVendorId(vendorId: string): SellerAccountPublic | null {
  const found = sellerDb.sellers.find((s) => s.vendorId === vendorId);
  return found ? toPublicSellerAccount(found) : null;
}

export function listSellerAccountsAdmin(): SellerAccountPublic[] {
  return sellerDb.sellers
    .map(toPublicSellerAccount)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export function getSellerActivities(vendorId: string, limit = 30): SellerActivityEntry[] {
  return sellerDb.activities
    .filter((a) => a.vendorId === vendorId)
    .slice(0, limit);
}

export async function recordSellerActivity(entry: Omit<SellerActivityEntry, 'id' | 'timestamp'>): Promise<void> {
  await withSellerLock(async () => {
    await syncSellerAccountsIfStale(false).catch(() => {});
    const now = new Date().toISOString();
    const item: SellerActivityEntry = {
      id: `sact_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      vendorId: entry.vendorId,
      sellerId: entry.sellerId,
      action: entry.action,
      details: entry.details.slice(0, 300),
      ...(entry.targetId ? { targetId: entry.targetId } : {}),
      timestamp: now,
    };
    const nextDb: SellerDatabase = {
      ...sellerDb,
      activities: [item, ...sellerDb.activities].slice(0, 1000),
      updatedAt: now,
    };
    await persistSellerDbStrict(nextDb).catch(() => {});
  });
}

export async function authenticateSellerAccount(input: {
  identifier: string; // email or phone
  password: string;
}): Promise<{ ok: boolean; statusCode?: number; error?: string; seller?: SellerAccountPublic }> {
  await syncSellerAccountsIfStale(true);
  const rawIdent = String(input.identifier || '').trim();
  const password = String(input.password || '');
  if (!rawIdent || !password) {
    return { ok: false, statusCode: 400, error: 'يرجى إدخال البريد الإلكتروني أو الهاتف وكلمة المرور.' };
  }

  const lowerEmail = rawIdent.toLowerCase();
  const phoneNorm = normalizeTunisianPhone(rawIdent);
  const cleanDigits = phoneNorm.valid ? phoneNorm.normalized.replace(/\D/g, '').slice(-8) : '';

  const found = sellerDb.sellers.find((s) => {
    if (s.email.toLowerCase() === lowerEmail) return true;
    if (cleanDigits && s.phone.replace(/\D/g, '').slice(-8) === cleanDigits) return true;
    return false;
  });

  if (!found) {
    crypto.pbkdf2Sync(password, DUMMY_PBKDF2_SALT, PBKDF2_ITERATIONS, 32, 'sha256');
    return { ok: false, statusCode: 401, error: 'بيانات تسجيل الدخول غير صحيحة.' };
  }

  if (!verifySellerPassword(password, found.passwordHash)) {
    return { ok: false, statusCode: 401, error: 'بيانات تسجيل الدخول غير صحيحة.' };
  }

  if (found.status !== 'active') {
    return {
      ok: false,
      statusCode: 403,
      error: 'هذا الحساب موقوف حالياً من قبل إدارة NIAPOLOR. يرجى التواصل مع الإدارة.',
    };
  }

  await withSellerLock(async () => {
    const idx = sellerDb.sellers.findIndex((s) => s.id === found.id);
    if (idx < 0) return;
    const now = new Date().toISOString();
    const updatedSellers = sellerDb.sellers.slice();
    updatedSellers[idx] = {
      ...updatedSellers[idx],
      lastLoginAt: now,
      updatedAt: now,
    };
    await persistSellerDbStrict({
      ...sellerDb,
      sellers: updatedSellers,
      updatedAt: now,
    }).catch(() => {});
  });

  return { ok: true, seller: toPublicSellerAccount(found) };
}

export async function changeSellerPasswordSelf(input: {
  sellerId: string;
  currentPassword: string;
  newPassword: string;
}): Promise<{ ok: boolean; statusCode?: number; error?: string; seller?: SellerAccountPublic }> {
  const pwdCheck = isStrongSellerPassword(input.newPassword);
  if (!pwdCheck.valid) {
    return { ok: false, statusCode: 400, error: pwdCheck.error };
  }

  return withSellerLock(async () => {
    await syncSellerAccountsIfStale(true);
    const idx = sellerDb.sellers.findIndex((s) => s.id === input.sellerId);
    if (idx < 0) {
      return { ok: false, statusCode: 404, error: 'حساب البائع غير موجود.' };
    }
    const existing = sellerDb.sellers[idx];
    if (!verifySellerPassword(input.currentPassword, existing.passwordHash)) {
      return { ok: false, statusCode: 401, error: 'كلمة المرور الحالية غير صحيحة.' };
    }
    const now = new Date().toISOString();
    const updated: StoredSellerRecord = {
      ...existing,
      passwordHash: hashSellerPassword(input.newPassword),
      mustChangePassword: false,
      updatedAt: now,
    };
    const nextSellers = sellerDb.sellers.slice();
    nextSellers[idx] = updated;
    const saved = await persistSellerDbStrict({
      ...sellerDb,
      sellers: nextSellers,
      updatedAt: now,
    });
    if (!saved.ok) {
      return { ok: false, statusCode: 503, error: saved.error };
    }
    return { ok: true, seller: toPublicSellerAccount(updated) };
  });
}

export async function adminCreateSellerAccount(input: {
  vendorId: string;
  storeName: string;
  ownerName: string;
  email: string;
  phone: string;
  governorate: string;
  address?: string;
  logo?: string;
  password?: string;
  status?: SellerAccountStatus;
  permissions?: Partial<SellerPermissions>;
  commissionRateOverride?: number | null;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  seller?: SellerAccountPublic;
  initialPassword?: string;
}> {
  const vendorId = String(input.vendorId || '').trim().slice(0, 80);
  const storeName = String(input.storeName || '').trim().slice(0, 140);
  const ownerName = String(input.ownerName || storeName).trim().slice(0, 120);
  const email = String(input.email || '').trim().toLowerCase();
  const phoneCheck = normalizeTunisianPhone(String(input.phone || ''));
  const governorate = String(input.governorate || 'tunis').trim().slice(0, 60) || 'tunis';
  const address = typeof input.address === 'string' ? input.address.trim().slice(0, 240) : undefined;
  const logo = typeof input.logo === 'string' ? input.logo.trim().slice(0, 500) : undefined;
  const rawPassword = typeof input.password === 'string' ? input.password : '';
  const generatedPassword = rawPassword.trim()
    ? rawPassword.trim()
    : `NP-${crypto.randomBytes(5).toString('hex')}!`;

  if (!vendorId) {
    return { ok: false, statusCode: 400, error: 'يجب ربط حساب البائع بشريك / متجر محدد.' };
  }
  if (!storeName || storeName.length < 2) {
    return { ok: false, statusCode: 400, error: 'اسم المتجر / البائع مطلوب.' };
  }
  if (!isValidEmailFormat(email)) {
    return { ok: false, statusCode: 400, error: 'صيغة البريد الإلكتروني غير صالحة.' };
  }
  if (!phoneCheck.valid) {
    return { ok: false, statusCode: 400, error: 'رقم الهاتف التونسي غير صالح.' };
  }
  const pwdCheck = isStrongSellerPassword(generatedPassword);
  if (!pwdCheck.valid) {
    return { ok: false, statusCode: 400, error: pwdCheck.error };
  }

  let commissionOverride: number | null = null;
  if (
    typeof input.commissionRateOverride === 'number' &&
    Number.isFinite(input.commissionRateOverride) &&
    input.commissionRateOverride >= 0 &&
    input.commissionRateOverride <= 90
  ) {
    commissionOverride = Math.round(input.commissionRateOverride * 100) / 100;
  }

  return withSellerLock(async () => {
    await syncSellerAccountsIfStale(true);
    if (sellerDb.sellers.some((s) => s.vendorId === vendorId)) {
      return { ok: false, statusCode: 409, error: 'يوجد بالفعل حساب بائع مرتبط بهذا الشريك.' };
    }
    if (sellerDb.sellers.some((s) => s.email.toLowerCase() === email)) {
      return { ok: false, statusCode: 409, error: 'البريد الإلكتروني مستخدم لحساب بائع آخر.' };
    }
    const digits8 = phoneCheck.normalized.replace(/\D/g, '').slice(-8);
    if (sellerDb.sellers.some((s) => s.phone.replace(/\D/g, '').slice(-8) === digits8)) {
      return { ok: false, statusCode: 409, error: 'رقم الهاتف مستخدم لحساب بائع آخر.' };
    }

    const now = new Date().toISOString();
    const record: StoredSellerRecord = {
      id: `sel_${crypto.randomBytes(6).toString('hex')}`,
      vendorId,
      storeName,
      ownerName: ownerName || storeName,
      email,
      phone: phoneCheck.normalized,
      governorate,
      ...(address ? { address } : {}),
      ...(logo ? { logo } : {}),
      passwordHash: hashSellerPassword(generatedPassword),
      status: input.status === 'suspended' ? 'suspended' : 'active',
      permissions: sanitizePermissions(input.permissions),
      commissionRateOverride: commissionOverride,
      mustChangePassword: !rawPassword.trim(),
      createdAt: now,
      updatedAt: now,
    };

    const act: SellerActivityEntry = {
      id: `sact_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      vendorId,
      sellerId: record.id,
      action: 'SELLER_ACCOUNT_CREATED',
      details: `تم إنشاء حساب البائع (${storeName}) بواسطة المالك.`,
      timestamp: now,
    };

    const saved = await persistSellerDbStrict({
      ...sellerDb,
      sellers: [record, ...sellerDb.sellers],
      activities: [act, ...sellerDb.activities].slice(0, 1000),
      updatedAt: now,
    });
    if (!saved.ok) {
      return { ok: false, statusCode: 503, error: saved.error };
    }
    return {
      ok: true,
      seller: toPublicSellerAccount(record),
      ...(rawPassword.trim() ? {} : { initialPassword: generatedPassword }),
    };
  });
}

export async function adminUpdateSellerAccount(
  sellerId: string,
  patch: {
    storeName?: string;
    ownerName?: string;
    email?: string;
    phone?: string;
    governorate?: string;
    address?: string;
    logo?: string;
    status?: SellerAccountStatus;
    permissions?: Partial<SellerPermissions>;
    commissionRateOverride?: number | null;
  }
): Promise<{ ok: boolean; statusCode?: number; error?: string; seller?: SellerAccountPublic }> {
  return withSellerLock(async () => {
    await syncSellerAccountsIfStale(true);
    const idx = sellerDb.sellers.findIndex((s) => s.id === sellerId || s.vendorId === sellerId);
    if (idx < 0) {
      return { ok: false, statusCode: 404, error: 'حساب البائع غير موجود.' };
    }
    const existing = sellerDb.sellers[idx];
    const nextEmail = patch.email !== undefined ? String(patch.email).trim().toLowerCase() : existing.email;
    if (!isValidEmailFormat(nextEmail)) {
      return { ok: false, statusCode: 400, error: 'صيغة البريد الإلكتروني غير صالحة.' };
    }
    if (sellerDb.sellers.some((s) => s.id !== existing.id && s.email.toLowerCase() === nextEmail)) {
      return { ok: false, statusCode: 409, error: 'البريد الإلكتروني مستخدم لحساب بائع آخر.' };
    }

    let nextPhone = existing.phone;
    if (patch.phone !== undefined) {
      const pCheck = normalizeTunisianPhone(String(patch.phone));
      if (!pCheck.valid) {
        return { ok: false, statusCode: 400, error: 'رقم الهاتف التونسي غير صالح.' };
      }
      const digits8 = pCheck.normalized.replace(/\D/g, '').slice(-8);
      if (sellerDb.sellers.some((s) => s.id !== existing.id && s.phone.replace(/\D/g, '').slice(-8) === digits8)) {
        return { ok: false, statusCode: 409, error: 'رقم الهاتف مستخدم لحساب بائع آخر.' };
      }
      nextPhone = pCheck.normalized;
    }

    let nextComm = existing.commissionRateOverride ?? null;
    if (patch.commissionRateOverride === null) {
      nextComm = null;
    } else if (
      typeof patch.commissionRateOverride === 'number' &&
      Number.isFinite(patch.commissionRateOverride) &&
      patch.commissionRateOverride >= 0 &&
      patch.commissionRateOverride <= 90
    ) {
      nextComm = Math.round(patch.commissionRateOverride * 100) / 100;
    }

    const now = new Date().toISOString();
    const updated: StoredSellerRecord = {
      ...existing,
      storeName:
        patch.storeName !== undefined ? String(patch.storeName).trim().slice(0, 140) || existing.storeName : existing.storeName,
      ownerName:
        patch.ownerName !== undefined ? String(patch.ownerName).trim().slice(0, 120) || existing.ownerName : existing.ownerName,
      email: nextEmail,
      phone: nextPhone,
      governorate:
        patch.governorate !== undefined ? String(patch.governorate).trim().slice(0, 60) || existing.governorate : existing.governorate,
      ...(patch.address !== undefined ? { address: String(patch.address).trim().slice(0, 240) } : existing.address ? { address: existing.address } : {}),
      ...(patch.logo !== undefined ? { logo: String(patch.logo).trim().slice(0, 500) } : existing.logo ? { logo: existing.logo } : {}),
      status: patch.status === 'suspended' || patch.status === 'active' ? patch.status : existing.status,
      permissions: patch.permissions ? sanitizePermissions(patch.permissions, existing.permissions) : existing.permissions,
      commissionRateOverride: nextComm,
      updatedAt: now,
    };

    const nextSellers = sellerDb.sellers.slice();
    nextSellers[idx] = updated;
    const saved = await persistSellerDbStrict({
      ...sellerDb,
      sellers: nextSellers,
      updatedAt: now,
    });
    if (!saved.ok) {
      return { ok: false, statusCode: 503, error: saved.error };
    }
    return { ok: true, seller: toPublicSellerAccount(updated) };
  });
}

export async function adminResetSellerPassword(
  sellerId: string,
  customPassword?: string
): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  temporaryPassword?: string;
  seller?: SellerAccountPublic;
}> {
  const tempPassword =
    typeof customPassword === 'string' && customPassword.trim()
      ? customPassword.trim()
      : `NP-${crypto.randomBytes(6).toString('hex')}!`;
  const pwdCheck = isStrongSellerPassword(tempPassword);
  if (!pwdCheck.valid) {
    return { ok: false, statusCode: 400, error: pwdCheck.error };
  }

  return withSellerLock(async () => {
    await syncSellerAccountsIfStale(true);
    const idx = sellerDb.sellers.findIndex((s) => s.id === sellerId || s.vendorId === sellerId);
    if (idx < 0) {
      return { ok: false, statusCode: 404, error: 'حساب البائع غير موجود.' };
    }
    const existing = sellerDb.sellers[idx];
    const now = new Date().toISOString();
    const updated: StoredSellerRecord = {
      ...existing,
      passwordHash: hashSellerPassword(tempPassword),
      mustChangePassword: true,
      updatedAt: now,
    };
    const nextSellers = sellerDb.sellers.slice();
    nextSellers[idx] = updated;
    const saved = await persistSellerDbStrict({
      ...sellerDb,
      sellers: nextSellers,
      updatedAt: now,
    });
    if (!saved.ok) {
      return { ok: false, statusCode: 503, error: saved.error };
    }
    return { ok: true, temporaryPassword: tempPassword, seller: toPublicSellerAccount(updated) };
  });
}

export async function adminDeleteSellerAccount(sellerId: string): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
}> {
  return withSellerLock(async () => {
    await syncSellerAccountsIfStale(true);
    const exists = sellerDb.sellers.some((s) => s.id === sellerId || s.vendorId === sellerId);
    if (!exists) {
      return { ok: false, statusCode: 404, error: 'حساب البائع غير موجود.' };
    }
    const now = new Date().toISOString();
    const saved = await persistSellerDbStrict({
      ...sellerDb,
      sellers: sellerDb.sellers.filter((s) => s.id !== sellerId && s.vendorId !== sellerId),
      updatedAt: now,
    });
    if (!saved.ok) {
      return { ok: false, statusCode: 503, error: saved.error };
    }
    return { ok: true };
  });
}
