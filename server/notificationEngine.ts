import crypto from 'crypto';
import fs from 'fs';
import * as webpush from 'web-push';
import {
  atomicWriteJsonSync,
  getDataFilePath,
  isCloudPersistenceEnabled,
  loadCloudJsonWithMeta,
  pushCloudJson,
  saveCloudJson,
  savePersistentJson,
} from './cloudPersistence';
import { getValidatedHmacSecret } from './hmacKey';

export type NotificationCategory = 'order' | 'payment' | 'security' | 'activity' | 'support';
export type NotificationSeverity = 'critical' | 'warning' | 'info' | 'success';

export interface StoredPushSubscription {
  id: string;
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
  deviceLabel?: string;
  createdAt: string;
  lastSuccessAt?: string;
}

export interface AdminNotificationEvent {
  id: string;
  category: NotificationCategory;
  severity: NotificationSeverity;
  title: string;
  body: string;
  url: string;
  read: boolean;
  createdAt: string;
  meta?: Record<string, string | number | boolean>;
}

export interface PublicStoreAnnouncement {
  id: string;
  tag: string;
  title: string;
  body: string;
  url?: string;
  createdAt: string;
}

export interface NotificationSettings {
  notifyOrders: boolean;
  notifySecurity: boolean;
  notifyActivity: boolean;
  notifySupport: boolean;
  notifyStorefrontVisitors: boolean;
}

interface NotificationsDb {
  vapidKeys: {
    publicKey: string;
    privateKey: string;
  };
  settings: NotificationSettings;
  adminSubscriptions: StoredPushSubscription[];
  publicSubscriptions: StoredPushSubscription[];
  events: AdminNotificationEvent[];
  publicAnnouncements: PublicStoreAnnouncement[];
  updatedAt: string;
}

const DB_FILE = getDataFilePath('notifications_db.json');
const CLOUD_KEY = 'echox:notifications_db';

const DEFAULT_SETTINGS: NotificationSettings = {
  notifyOrders: true,
  notifySecurity: true,
  notifyActivity: true,
  notifySupport: true,
  notifyStorefrontVisitors: true,
};

let dbCache: NotificationsDb | null = null;
let lastNotifCloudSyncAt = 0;
const securityDebounceMap = new Map<string, number>();

function configureWebPush(keys: { publicKey: string; privateKey: string }) {
  const email = (process.env.ECHOX_OWNER_EMAIL || 'abdelkaderbahri570@gmail.com').trim();
  const subject = `mailto:${email}`;
  try {
    webpush.setVapidDetails(subject, keys.publicKey, keys.privateKey);
  } catch (err) {
    console.warn('[Notifications] VAPID configuration notice:', err);
  }
}

function buildInitialDb(): NotificationsDb {
  const envPub = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const vapidKeys =
    envPub && envPriv
      ? { publicKey: envPub, privateKey: envPriv }
      : webpush.generateVAPIDKeys();

  return {
    vapidKeys,
    settings: { ...DEFAULT_SETTINGS },
    adminSubscriptions: [],
    publicSubscriptions: [],
    events: [],
    publicAnnouncements: [],
    updatedAt: new Date().toISOString(),
  };
}

function normalizeDb(raw: Partial<NotificationsDb> | null): NotificationsDb {
  const base = buildInitialDb();
  if (!raw || typeof raw !== 'object') return base;

  const envPub = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const vapidKeys =
    envPub && envPriv
      ? { publicKey: envPub, privateKey: envPriv }
      : raw.vapidKeys?.publicKey && raw.vapidKeys?.privateKey
      ? raw.vapidKeys
      : base.vapidKeys;

  return {
    vapidKeys,
    settings: {
      ...DEFAULT_SETTINGS,
      ...(raw.settings || {}),
    },
    adminSubscriptions: Array.isArray(raw.adminSubscriptions) ? raw.adminSubscriptions.slice(0, 50) : [],
    publicSubscriptions: Array.isArray(raw.publicSubscriptions) ? raw.publicSubscriptions.slice(0, 500) : [],
    events: Array.isArray(raw.events) ? raw.events.slice(0, 250) : [],
    publicAnnouncements: Array.isArray(raw.publicAnnouncements) ? raw.publicAnnouncements.slice(0, 30) : [],
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

function loadDb(): NotificationsDb {
  if (dbCache) return dbCache;
  try {
    if (fs.existsSync(DB_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      dbCache = normalizeDb(parsed);
      configureWebPush(dbCache.vapidKeys);
      return dbCache;
    }
  } catch (err) {
    console.warn('[Notifications] Local read notice:', err);
  }
  dbCache = buildInitialDb();
  try {
    atomicWriteJsonSync(DB_FILE, dbCache);
  } catch {}
  configureWebPush(dbCache.vapidKeys);
  return dbCache;
}

function saveDbFireAndForget(next: NotificationsDb): void {
  next.updatedAt = new Date().toISOString();
  dbCache = next;
  lastNotifCloudSyncAt = Date.now();
  try {
    atomicWriteJsonSync(DB_FILE, next);
  } catch (err) {
    console.warn('[Notifications] Local write notice:', err);
  }
  pushCloudJson(CLOUD_KEY, next);
}

let lastNotifCloudUpdateTime: string | undefined;
let lastNotifCloudExists: boolean | undefined;

async function saveDbStrict(next: NotificationsDb): Promise<{ ok: boolean; statusCode?: number; conflict?: boolean; error?: string }> {
  const prev = dbCache;
  const candidate: NotificationsDb = {
    ...next,
    updatedAt: new Date().toISOString(),
  };
  const persisted = await savePersistentJson(CLOUD_KEY, DB_FILE, candidate, {
    ...(lastNotifCloudUpdateTime ? { expectedUpdateTime: lastNotifCloudUpdateTime } : {}),
    ...(!lastNotifCloudUpdateTime && lastNotifCloudExists === false ? { expectedExists: false } : {}),
  });
  if (!persisted.ok) {
    dbCache = prev;
    if (persisted.conflict) {
      await syncNotificationsIfStale(true).catch(() => {});
    }
    return {
      ok: false,
      statusCode: persisted.conflict ? 409 : 503,
      conflict: persisted.conflict,
      error: persisted.error,
    };
  }
  if (persisted.updateTime) {
    lastNotifCloudUpdateTime = persisted.updateTime;
  }
  lastNotifCloudExists = true;
  dbCache = candidate;
  lastNotifCloudSyncAt = Date.now();
  return { ok: true };
}

export async function hydrateNotificationsFromCloud(): Promise<void> {
  const local = loadDb();
  if (!isCloudPersistenceEnabled()) return;
  try {
    const meta = await loadCloudJsonWithMeta<Partial<NotificationsDb>>(CLOUD_KEY);
    if (meta.ok === false) {
      return;
    }
    lastNotifCloudSyncAt = Date.now();
    lastNotifCloudUpdateTime = meta.updateTime;
    lastNotifCloudExists = meta.exists;
    if (meta.data && typeof meta.data === 'object') {
      const normalized = normalizeDb(meta.data);
      dbCache = normalized;
      configureWebPush(normalized.vapidKeys);
      try {
        atomicWriteJsonSync(DB_FILE, normalized);
      } catch {}
    } else if (meta.docStatus === 'confirmed_missing') {
      const saved = await saveCloudJson(CLOUD_KEY, local, { expectedExists: false }).catch(() => null);
      if (saved?.ok && saved.updateTime) {
        lastNotifCloudUpdateTime = saved.updateTime;
        lastNotifCloudExists = true;
      }
    }
  } catch (err) {
    console.warn('[Notifications] Cloud hydrate notice:', err);
  }
}

export async function syncNotificationsIfStale(force = false, maxAgeMs = 2500): Promise<void> {
  loadDb();
  if (!isCloudPersistenceEnabled()) return;
  if (!force && Date.now() - lastNotifCloudSyncAt < maxAgeMs) return;
  try {
    const meta = await loadCloudJsonWithMeta<Partial<NotificationsDb>>(CLOUD_KEY);
    if (meta.ok === false) {
      return;
    }
    lastNotifCloudSyncAt = Date.now();
    lastNotifCloudUpdateTime = meta.updateTime;
    lastNotifCloudExists = meta.exists;
    if (meta.data && typeof meta.data === 'object') {
      const normalized = normalizeDb(meta.data);
      dbCache = normalized;
      configureWebPush(normalized.vapidKeys);
      try {
        atomicWriteJsonSync(DB_FILE, normalized);
      } catch {}
    }
  } catch (err) {
    console.warn('[Notifications] Cloud sync notice:', err);
  }
}

export function getVapidPublicKey(): string {
  return loadDb().vapidKeys.publicKey;
}

export function getNotificationSettings(): NotificationSettings {
  return loadDb().settings;
}

export async function updateNotificationSettings(
  patch: Partial<NotificationSettings>
): Promise<{ ok: boolean; statusCode?: number; settings?: NotificationSettings; error?: string }> {
  await syncNotificationsIfStale(true);
  const db = loadDb();
  const nextSettings: NotificationSettings = {
    notifyOrders: typeof patch.notifyOrders === 'boolean' ? patch.notifyOrders : db.settings.notifyOrders,
    notifySecurity: typeof patch.notifySecurity === 'boolean' ? patch.notifySecurity : db.settings.notifySecurity,
    notifyActivity: typeof patch.notifyActivity === 'boolean' ? patch.notifyActivity : db.settings.notifyActivity,
    notifySupport: typeof patch.notifySupport === 'boolean' ? patch.notifySupport : db.settings.notifySupport,
    notifyStorefrontVisitors:
      typeof patch.notifyStorefrontVisitors === 'boolean'
        ? patch.notifyStorefrontVisitors
        : db.settings.notifyStorefrontVisitors,
  };
  const saved = await saveDbStrict({ ...db, settings: nextSettings });
  if (!saved.ok) {
    return {
      ok: false,
      statusCode: 503,
      error: saved.error || 'تعذر حفظ إعدادات الإشعارات في قاعدة البيانات.',
    };
  }
  return { ok: true, settings: nextSettings };
}

function isValidPushSubscription(sub: any): sub is {
  endpoint: string;
  expirationTime?: number | null;
  keys: { p256dh: string; auth: string };
} {
  return Boolean(
    sub &&
      typeof sub.endpoint === 'string' &&
      sub.endpoint.startsWith('https://') &&
      sub.keys &&
      typeof sub.keys.p256dh === 'string' &&
      sub.keys.p256dh.length >= 16 &&
      typeof sub.keys.auth === 'string' &&
      sub.keys.auth.length >= 8
  );
}

export async function subscribeAdminPush(
  rawSub: any,
  deviceLabel?: string
): Promise<{ ok: boolean; statusCode?: number; subscriptionsCount: number; error?: string }> {
  if (!isValidPushSubscription(rawSub)) {
    return { ok: false, statusCode: 400, subscriptionsCount: loadDb().adminSubscriptions.length, error: 'بيانات الاشتراك بالإشعارات غير صالحة.' };
  }

  await syncNotificationsIfStale(true);
  const db = loadDb();
  const id = crypto.createHash('sha256').update(rawSub.endpoint).digest('hex').slice(0, 16);
  const cleanLabel = String(deviceLabel || 'جهاز المالك').slice(0, 80);

  const existingIdx = db.adminSubscriptions.findIndex((s) => s.endpoint === rawSub.endpoint);
  const record: StoredPushSubscription = {
    id,
    endpoint: rawSub.endpoint,
    expirationTime: rawSub.expirationTime ?? null,
    keys: {
      p256dh: rawSub.keys.p256dh,
      auth: rawSub.keys.auth,
    },
    deviceLabel: cleanLabel,
    createdAt: existingIdx >= 0 ? db.adminSubscriptions[existingIdx].createdAt : new Date().toISOString(),
    lastSuccessAt: new Date().toISOString(),
  };

  const nextSubs = [...db.adminSubscriptions];
  if (existingIdx >= 0) {
    nextSubs[existingIdx] = record;
  } else {
    nextSubs.unshift(record);
  }
  const sliced = nextSubs.slice(0, 50);

  const saved = await saveDbStrict({ ...db, adminSubscriptions: sliced });
  if (!saved.ok) {
    return {
      ok: false,
      statusCode: 503,
      subscriptionsCount: db.adminSubscriptions.length,
      error: saved.error || 'تعذر حفظ اشتراك الجهاز في قاعدة البيانات.',
    };
  }
  return { ok: true, subscriptionsCount: sliced.length };
}

export async function unsubscribeAdminPush(endpoint: string): Promise<{ ok: boolean; statusCode?: number; subscriptionsCount: number; error?: string }> {
  await syncNotificationsIfStale(true);
  const db = loadDb();
  if (endpoint) {
    const nextSubs = db.adminSubscriptions.filter((s) => s.endpoint !== endpoint);
    const saved = await saveDbStrict({ ...db, adminSubscriptions: nextSubs });
    if (!saved.ok) {
      return { ok: false, statusCode: 503, subscriptionsCount: db.adminSubscriptions.length, error: saved.error };
    }
    return { ok: true, subscriptionsCount: nextSubs.length };
  }
  return { ok: true, subscriptionsCount: db.adminSubscriptions.length };
}

function resolveNotificationHmacSecret(hmacSecret?: string): string {
  return (hmacSecret || getValidatedHmacSecret() || '').trim();
}

export function computePublicUnsubscribeToken(endpoint: string, hmacSecret: string): string {
  const effectiveSecret = resolveNotificationHmacSecret(hmacSecret);
  if (!effectiveSecret || !endpoint) return '';
  const sig = crypto
    .createHmac('sha256', effectiveSecret)
    .update(`pub_unsub:${endpoint}`)
    .digest('hex');
  return `unsub1.${sig}`;
}

export function verifyPublicUnsubscribeToken(endpoint: string, token: string, hmacSecret: string): boolean {
  const effectiveSecret = resolveNotificationHmacSecret(hmacSecret);
  if (!effectiveSecret || !endpoint || !token || typeof token !== 'string') return false;
  const expected = computePublicUnsubscribeToken(endpoint, effectiveSecret);
  if (!expected) return false;
  const a = Buffer.from(token.trim());
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function subscribePublicPush(
  rawSub: any,
  hmacSecret = ''
): Promise<{ ok: boolean; statusCode?: number; error?: string; unsubscribeToken?: string }> {
  if (!isValidPushSubscription(rawSub)) {
    return { ok: false, statusCode: 400, error: 'بيانات اشتراك الإشعارات غير صالحة.' };
  }
  await syncNotificationsIfStale(true);
  const db = loadDb();
  const id = crypto.createHash('sha256').update(rawSub.endpoint).digest('hex').slice(0, 16);
  const existingIdx = db.publicSubscriptions.findIndex((s) => s.endpoint === rawSub.endpoint);
  const record: StoredPushSubscription = {
    id,
    endpoint: rawSub.endpoint,
    expirationTime: rawSub.expirationTime ?? null,
    keys: {
      p256dh: rawSub.keys.p256dh,
      auth: rawSub.keys.auth,
    },
    createdAt: existingIdx >= 0 ? db.publicSubscriptions[existingIdx].createdAt : new Date().toISOString(),
  };
  const nextSubs = [...db.publicSubscriptions];
  if (existingIdx >= 0) {
    nextSubs[existingIdx] = record;
  } else {
    nextSubs.unshift(record);
  }
  const saved = await saveDbStrict({ ...db, publicSubscriptions: nextSubs.slice(0, 500) });
  if (!saved.ok) {
    return { ok: false, statusCode: 503, error: saved.error };
  }
  return {
    ok: true,
    unsubscribeToken: hmacSecret ? computePublicUnsubscribeToken(rawSub.endpoint, hmacSecret) : undefined,
  };
}

export async function unsubscribePublicPush(
  endpoint: string,
  token = '',
  hmacSecret = ''
): Promise<{ ok: boolean; statusCode?: number; error?: string }> {
  await syncNotificationsIfStale(true);
  if (!endpoint) {
    return { ok: false, statusCode: 400, error: 'رابط الاشتراك مطلوب لإلغاء الاشتراك.' };
  }
  if (hmacSecret && !verifyPublicUnsubscribeToken(endpoint, token, hmacSecret)) {
    return { ok: false, statusCode: 403, error: 'رمز تأكيد إلغاء الاشتراك غير صالح أو مفقود.' };
  }
  const db = loadDb();
  const nextSubs = db.publicSubscriptions.filter((s) => s.endpoint !== endpoint);
  const saved = await saveDbStrict({ ...db, publicSubscriptions: nextSubs });
  if (!saved.ok) return { ok: false, statusCode: 503, error: saved.error };
  return { ok: true };
}

async function dispatchWebPushToList(
  subscriptions: StoredPushSubscription[],
  payload: Record<string, unknown>,
  onPrune: (expiredEndpoints: string[]) => void
): Promise<{ sent: number; failed: number }> {
  if (subscriptions.length === 0) return { sent: 0, failed: 0 };
  const db = loadDb();
  configureWebPush(db.vapidKeys);

  const expiredEndpoints: string[] = [];
  let sent = 0;
  let failed = 0;

  await Promise.all(
    subscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            expirationTime: sub.expirationTime ?? null,
            keys: sub.keys,
          },
          JSON.stringify(payload),
          {
            TTL: 60 * 60 * 12,
            urgency: payload.severity === 'critical' || payload.severity === 'warning' ? 'high' : 'normal',
          }
        );
        sent += 1;
        sub.lastSuccessAt = new Date().toISOString();
      } catch (err: any) {
        failed += 1;
        const status = err?.statusCode;
        if (status === 404 || status === 410 || status === 403 || status === 401) {
          expiredEndpoints.push(sub.endpoint);
        }
      }
    })
  );

  if (expiredEndpoints.length > 0) {
    onPrune(expiredEndpoints);
  }
  return { sent, failed };
}

function categoryEnabled(settings: NotificationSettings, category: NotificationCategory): boolean {
  if (category === 'order' || category === 'payment') return settings.notifyOrders;
  if (category === 'security') return settings.notifySecurity;
  if (category === 'support') return settings.notifySupport;
  return settings.notifyActivity;
}

export function emitAdminNotification(input: {
  category: NotificationCategory;
  severity: NotificationSeverity;
  title: string;
  body: string;
  url?: string;
  meta?: Record<string, string | number | boolean>;
}): AdminNotificationEvent | null {
  const db = loadDb();
  if (!categoryEnabled(db.settings, input.category)) {
    return null;
  }

  const event: AdminNotificationEvent = {
    id: `notif_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    category: input.category,
    severity: input.severity,
    title: input.title.slice(0, 120),
    body: input.body.slice(0, 280),
    url: input.url || '/owner/dashboard',
    read: false,
    createdAt: new Date().toISOString(),
    meta: input.meta,
  };

  db.events.unshift(event);
  db.events = db.events.slice(0, 250);
  saveDbFireAndForget(db);

  if (db.adminSubscriptions.length > 0) {
    const pushPayload = {
      id: event.id,
      title: event.title,
      body: event.body,
      icon: '/pwa-any-192-v3.png',
      badge: '/pwa-any-192-v3.png',
      tag: `echox-${event.category}-${event.id}`,
      url: event.url,
      severity: event.severity,
      requireInteraction: event.severity === 'critical' || event.severity === 'warning',
      renotify: true,
      timestamp: Date.now(),
    };

    void dispatchWebPushToList(db.adminSubscriptions, pushPayload, (expired) => {
      const current = loadDb();
      current.adminSubscriptions = current.adminSubscriptions.filter((s) => !expired.includes(s.endpoint));
      saveDbFireAndForget(current);
    });
  }

  return event;
}

export function emitSecurityAlertRateLimited(
  dedupeKey: string,
  input: {
    severity: NotificationSeverity;
    title: string;
    body: string;
    url?: string;
    meta?: Record<string, string | number | boolean>;
  },
  cooldownMs = 25000
): AdminNotificationEvent | null {
  const now = Date.now();
  const last = securityDebounceMap.get(dedupeKey) || 0;
  if (now - last < cooldownMs) {
    return null;
  }
  securityDebounceMap.set(dedupeKey, now);
  if (securityDebounceMap.size > 500) {
    const cutoff = now - 5 * 60 * 1000;
    securityDebounceMap.forEach((ts, k) => {
      if (ts < cutoff) securityDebounceMap.delete(k);
    });
  }

  return emitAdminNotification({
    category: 'security',
    severity: input.severity,
    title: input.title,
    body: input.body,
    url: input.url || '/owner/dashboard',
    meta: input.meta,
  });
}

export function emitPublicStoreNotification(input: {
  tag: string;
  title: string;
  body: string;
  url?: string;
}): void {
  const db = loadDb();
  const item: PublicStoreAnnouncement = {
    id: `pub_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
    tag: input.tag.slice(0, 60),
    title: input.title.slice(0, 120),
    body: input.body.slice(0, 240),
    url: input.url || '/',
    createdAt: new Date().toISOString(),
  };
  db.publicAnnouncements.unshift(item);
  db.publicAnnouncements = db.publicAnnouncements.slice(0, 30);
  saveDbFireAndForget(db);

  if (db.settings.notifyStorefrontVisitors && db.publicSubscriptions.length > 0) {
    void dispatchWebPushToList(
      db.publicSubscriptions,
      {
        title: item.title,
        body: item.body,
        icon: '/pwa-any-192-v3.png',
        badge: '/pwa-any-192-v3.png',
        tag: `echox-store-${item.id}`,
        url: item.url || '/',
        severity: 'info',
        timestamp: Date.now(),
      },
      (expired) => {
        const current = loadDb();
        current.publicSubscriptions = current.publicSubscriptions.filter((s) => !expired.includes(s.endpoint));
        saveDbFireAndForget(current);
      }
    );
  }
}

export function getPublicAnnouncements(): PublicStoreAnnouncement[] {
  return loadDb().publicAnnouncements;
}

export function getAdminNotificationsOverview(sinceIso?: string) {
  const db = loadDb();
  const events = sinceIso
    ? db.events.filter((e) => e.createdAt > sinceIso)
    : db.events;
  const unreadCount = db.events.reduce((sum, e) => sum + (e.read ? 0 : 1), 0);

  return {
    vapidPublicKey: db.vapidKeys.publicKey,
    unreadCount,
    events,
    subscriptionsCount: db.adminSubscriptions.length,
    subscriptions: db.adminSubscriptions.map((s) => ({
      id: s.id,
      deviceLabel: s.deviceLabel || 'جهاز المالك',
      createdAt: s.createdAt,
      lastSuccessAt: s.lastSuccessAt,
    })),
    settings: db.settings,
  };
}

export async function markAdminNotificationsRead(ids?: string[]): Promise<{
  ok: boolean;
  statusCode?: number;
  unreadCount: number;
  error?: string;
}> {
  await syncNotificationsIfStale(true);
  const db = loadDb();
  let updated = 0;
  const nextEvents = db.events.map((e) => {
    if (!e.read && (!ids || ids.length === 0 || ids.includes(e.id))) {
      updated += 1;
      return { ...e, read: true };
    }
    return e;
  });
  if (updated > 0) {
    const saved = await saveDbStrict({ ...db, events: nextEvents });
    if (!saved.ok) {
      const currentUnread = loadDb().events.reduce((sum, e) => sum + (e.read ? 0 : 1), 0);
      return {
        ok: false,
        statusCode: 503,
        unreadCount: currentUnread,
        error: saved.error || 'تعذر حفظ حالة قراءة الإشعارات.',
      };
    }
  }
  const unreadCount = loadDb().events.reduce((sum, e) => sum + (e.read ? 0 : 1), 0);
  return { ok: true, unreadCount };
}

export async function clearAdminNotifications(): Promise<{ ok: boolean; statusCode?: number; error?: string }> {
  await syncNotificationsIfStale(true);
  const db = loadDb();
  const saved = await saveDbStrict({ ...db, events: [] });
  if (!saved.ok) {
    return { ok: false, statusCode: 503, error: saved.error || 'تعذر مسح سجل الإشعارات.' };
  }
  return { ok: true };
}

export async function sendTestAdminPush(endpoint?: string): Promise<{
  sent: number;
  failed: number;
  total: number;
}> {
  const db = loadDb();
  const targets = endpoint
    ? db.adminSubscriptions.filter((s) => s.endpoint === endpoint)
    : db.adminSubscriptions;

  const event: AdminNotificationEvent = {
    id: `notif_test_${Date.now()}`,
    category: 'activity',
    severity: 'success',
    title: '🔔 تجربة إشعارات NIAPOLOR',
    body: 'إشعارات الهاتف لمركز التحكم والطلبات والتنبيهات الأمنية مفعّلة وتعمل بنجاح!',
    url: '/owner/dashboard',
    read: false,
    createdAt: new Date().toISOString(),
  };

  saveDbFireAndForget({
    ...db,
    events: [event, ...db.events].slice(0, 250),
  });

  if (targets.length === 0) {
    return { sent: 0, failed: 0, total: 0 };
  }

  const res = await dispatchWebPushToList(
    targets,
    {
      id: event.id,
      title: event.title,
      body: event.body,
      icon: '/pwa-any-192-v3.png',
      badge: '/pwa-any-192-v3.png',
      tag: 'echox-test-push',
      url: '/owner/dashboard',
      severity: 'success',
      requireInteraction: false,
      renotify: true,
      timestamp: Date.now(),
    },
    (expired) => {
      const current = loadDb();
      current.adminSubscriptions = current.adminSubscriptions.filter((s) => !expired.includes(s.endpoint));
      saveDbFireAndForget(current);
    }
  );

  return { sent: res.sent, failed: res.failed, total: targets.length };
}

export function getNotificationSettingsSnapshot(): NotificationSettings {
  return { ...loadDb().settings };
}

export async function restoreNotificationSettingsSnapshot(
  incoming?: Partial<NotificationSettings>
): Promise<{ ok: boolean; statusCode?: number; error?: string }> {
  if (!incoming || typeof incoming !== 'object' || Object.keys(incoming).length === 0) {
    return { ok: true };
  }
  const res = await updateNotificationSettings(incoming);
  return { ok: res.ok, statusCode: res.statusCode, error: res.error };
}

export async function removePublicAnnouncementsForProduct(productId: string): Promise<number> {
  const cleanId = (productId || '').trim();
  if (!cleanId) return 0;
  const db = loadDb();
  const encodedPath = `/?product=${encodeURIComponent(cleanId)}`;
  const rawPath = `/?product=${cleanId}`;
  const filtered = db.publicAnnouncements.filter(
    (ann) => ann.url !== encodedPath && ann.url !== rawPath
  );
  const removed = db.publicAnnouncements.length - filtered.length;
  if (removed > 0) {
    await saveDbStrict({ ...db, publicAnnouncements: filtered }).catch(() => {
      saveDbFireAndForget({ ...db, publicAnnouncements: filtered });
    });
  }
  return removed;
}


