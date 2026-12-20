import express, { Request, Response } from 'express';
import crypto from 'crypto';
import dns from 'dns';
import dotenv from 'dotenv';
import net from 'net';
import path from 'path';
import fs from 'fs';
import argon2 from 'argon2';
import {
  getPublicPaymentConfig,
  getAdminPaymentConfig,
  getPosteCcpTransferDetails,
  syncCatalogSnapshot,
  updateAdminPaymentConfig,
  testOnlineGatewayConnection,
  processServerCheckout,
  calculateServerOrderQuote,
  validateCouponServer,
  recoverCheckoutByRequestId,
  submitBankTransferProof,
  adminVerifyPayment,
  adminProcessRefundOrCancel,
  createCustomerRefundOrCancelRequest,
  adminUpdateOrderStatus,
  adminSettleVendorPayout,
  getScopedVendorFinancials,
  getAdminPaymentOverview,
  getAdminOrdersFiltered,
  adminCreateManualOrder,
  adminDeleteOrder,
  trackPublicOrder,
  handlePaymentWebhook,
  verifyGatewayReturn,
  createSupportContribution,
  adminVerifySupportTransaction,
  hydratePaymentDbFromCloud,
  ensureInitialBankSealAfterHydrate,
  getActiveCatalogProductIds,
  hasVerifiedCustomerPurchase,
  getCustomerScopedOrders,
  getSellerScopedOrders,
  getSellerDashboardData,
  sellerUpdateScopedOrderStatus,
  isBankIdentityChange,
  isEnvLockedBank,
  syncPaymentDbIfStale,
  getPaymentRecoverySnapshot,
  restorePaymentRecoverySnapshot,
  getAuthoritativeOrderForInvoice,
  resolveOrderForAuthorizedInvoiceRequest,
} from './server/paymentEngine';
import {
  hydrateInvoiceRegistryFromCloud,
  registerInvoiceOrderParityProvider,
  issueOrSyncInvoiceForOrder,
  getAuthorizedInvoiceForOrder,
  verifyInvoicePublic,
  listAdminInvoicesSummary,
} from './server/invoiceEngine';
import { getPublicSecurityInfo } from './server/invoiceSignerBoundary';
import {
  hydrateSellerAccountsFromCloud,
  syncSellerAccountsIfStale,
  authenticateSellerAccount,
  changeSellerPasswordSelf,
  getSellerAccountById,
  getSellerAccountByVendorId,
  listSellerAccountsAdmin,
  recordSellerActivity,
  adminCreateSellerAccount,
  adminUpdateSellerAccount,
  adminResetSellerPassword,
  adminDeleteSellerAccount,
  signSellerSessionToken,
  verifySellerSessionToken,
  revokeSellerSession,
} from './server/sellerEngine';
import {
  hydrateCustomerAccountsFromCloud,
  syncCustomerAccountsIfStale,
  registerCustomerAccount,
  authenticateCustomerAccount,
  getCustomerById,
  getCustomerFullPrivacyExport,
  updateCustomerProfileServer,
  syncCustomerWishlistServer,
  addCustomerAddressServer,
  setDefaultCustomerAddressServer,
  deleteCustomerAddressServer,
  signCustomerSessionToken,
  verifyCustomerSessionToken,
  revokeCustomerSession,
  getCustomerAccountsRecoverySnapshot,
  restoreCustomerAccountsRecoverySnapshot,
} from './server/customerEngine';
import {
  getAdminLegalConsents,
  getLegalConsentsRecoverySnapshot,
  hydrateLegalConsentsFromCloud,
  maskIpForAudit,
  recordLegalConsentEvent,
  restoreLegalConsentsRecoverySnapshot,
  syncLegalConsentsIfStale,
  updatePrivacyRequestStatus,
  validateExplicitConsentPayload,
} from './server/legalEngine';
import { resolveLegalDisclosures } from './src/lib/legal';
import {
  resolveCustomerLang,
  getCustomerAuthMessage,
  type AuthLang,
} from './src/lib/customerAuthMessages';
import { getGovernorateName } from './src/data/governorates';
import {
  getPublicStoreState,
  getAdminStoreState,
  getStoreLegalPolicyMeta,
  updateAdminStoreState,
  hardDeleteProduct,
  hardDeleteCategory,
  hardDeleteCompany,
  hardDeleteBanner,
  type HardDeleteEntityResult,
  addPublicProductReview,
  addPublicInquiry,
  adminReplyToInquiry,
  hydrateStoreStateFromCloud,
  syncStoreStateIfStale,
  getStoreRecoverySnapshot,
  restoreStoreRecoverySnapshot,
  initStorePaymentBridge,
  updateLockedOwnerLoginEmailInStore,
  getStoreCloudDocStatus,
  getStoreCompanyById,
  getAdminCompaniesSnapshot,
  getSellerScopedProducts,
  sellerUpsertScopedProduct,
  sellerProductAction,
  adminReviewSellerProduct,
} from './server/storeEngine';
import {
  atomicWriteJsonSync,
  type CloudDocumentStatus,
  deletePersistentJson,
  flushCloudWrites,
  getDataFilePath,
  getHostingRuntimeInfo,
  getPersistenceStatus,
  isCloudPersistenceEnabled,
  loadCloudJson,
  loadCloudJsonWithMeta,
  probeCloudPersistenceConnection,
  pushCloudJson,
  saveCloudJson,
  savePersistentJson,
  verifyFirestoreReadWriteRoundtrip,
} from './server/cloudPersistence';
import {
  adminSendChatReply,
  deleteChatThread,
  getChatThread,
  getPublicChatConfig,
  hydrateChatDbFromCloud,
  listAdminChatThreads,
  markThreadReadByOwner,
  recordCustomerChatExchange,
  syncChatDbIfStale,
  updateChatConfig,
  restoreChatConfigSnapshot,
} from './server/chatEngine';
import {
  clearAdminNotifications,
  emitAdminNotification,
  emitPublicStoreNotification,
  emitSecurityAlertRateLimited,
  getAdminNotificationsOverview,
  getPublicAnnouncements,
  getVapidPublicKey,
  hydrateNotificationsFromCloud,
  markAdminNotificationsRead,
  sendTestAdminPush,
  subscribeAdminPush,
  subscribePublicPush,
  syncNotificationsIfStale,
  unsubscribeAdminPush,
  unsubscribePublicPush,
  updateNotificationSettings,
  getNotificationSettingsSnapshot,
  restoreNotificationSettingsSnapshot,
} from './server/notificationEngine';
import {
  actOnQuarantineItem,
  appendSecurityAuditEvent,
  createSignedRecoverySnapshot,
  dryRunRecoveryBundle,
  getQuarantineVault,
  getRecoverySnapshotById,
  getSecurityAuditLogs,
  hydrateSecurityEngineFromCloud,
  isSessionRevoked,
  listRecoverySnapshots,
  revokeSessionId,
  runSystemIntegrityAudit,
  type RecoveryPayloadBundle,
} from './server/securityEngine';
import { inspectImageUrlOnServer } from './server/mediaInspector';
import {
  getMediaStorageStatus,
  MAX_PRODUCT_IMAGE_UPLOAD_BYTES,
  readStoredProductImage,
  readStoredTransferReceipt,
  uploadVerifiedProductImage,
  verifyTransferReceiptToken,
} from './server/mediaStorage';
import {
  getServerHmacStatus,
  getValidatedHmacSecret,
  HmacSecretNotConfiguredError,
  requireServerHmacSecret,
} from './server/hmacKey';
import {
  approvePendingLoginViaEmailOtpFallback,
  assessOwnerAuthRisk,
  buildTrustedDeviceCookieHeader,
  checkAndConsumeSecurityExport,
  checkMasterKeyApprovalStatus,
  completeAtomicPrimaryDeviceTransfer,
  completeMasterKeyRegistration,
  consumeApprovedMasterKeyRequest,
  createEmailVerificationChallenge,
  createManualRecoveryRequest,
  createMasterKeyRegistrationOptions,
  createMasterKeyStepUpOptions,
  createPendingMasterKeyApproval,
  createPersistentAdminSession,
  createPrimaryTransferRegistrationOptions,
  createWebAuthnLoginOptions,
  decideMasterKeyApproval,
  emitSecurityLifecycleEvent,
  generateAndStoreRecoveryCodes,
  getLockedOwnerEmail,
  getOwnerProtectionEnforcementState,
  getOwnerSecurityCenterOverview,
  hasActiveMasterKey,
  hasSecondaryOwnerRecoveryFactor,
  hydrateOwnerProtectionFromCloud,
  inspectSignedSingleUseToken,
  issueSignedSingleUseToken,
  isMultiDeviceProtectionEnforced,
  isPersistentSessionActive,
  listPendingMasterKeyApprovals,
  listPersistentAdminSessions,
  maskEmailAddress,
  notifyOwnerSecurityEvent,
  recordEmergencyRecoveryCompletion,
  registerTrustedDevice,
  removeTrustedDevice,
  renameTrustedDevice,
  requestSecurityDataExport,
  resolveManualRecoveryRequest,
  revokeAllPersistentSessions,
  revokeMasterKey,
  revokeSinglePersistentSession,
  revokeTrustedDevice,
  rotateSessionRefreshToken,
  setIndependentOwnerPassphrase,
  syncOwnerProtectionIfStale,
  touchTrustedDeviceAccess,
  TRUSTED_DEVICE_COOKIE_NAME,
  updateOwnerProtectionSettings,
  updateVerifiedOwnerEmail,
  verifyAndConsumeEmailChallenge,
  verifyAndConsumeSignedSingleUseToken,
  verifyIndependentOwnerProof,
  verifyMasterKeyStepUp,
  verifyTrustedDeviceToken,
  verifyWebAuthnLoginAssertion,
} from './server/ownerProtectionEngine';
import { getEmailDeliveryStatus } from './server/securityMailer';

dotenv.config();

// Prefer IPv4 DNS resolution so Render/Docker external API calls (Konnect, Flouci, Upstash) never hang on broken IPv6 routes
try {
  dns.setDefaultResultOrder('ipv4first');
} catch {}

// Fix any mismatched container env vars
if (process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID === 'G-LLXC1GEL75') {
  process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID = 'ai-studio-echoxstore-9e1d54e8-7960-44b2-951a-524166c61a13';
}
if (process.env.FIREBASE_FIRESTORE_DATABASE_ID === 'G-LLXC1GEL75') {
  process.env.FIREBASE_FIRESTORE_DATABASE_ID = 'ai-studio-echoxstore-9e1d54e8-7960-44b2-951a-524166c61a13';
}
if (process.env.VITE_FIREBASE_MEASUREMENT_ID === 'VITE_FIREBASE_API_KEY') {
  process.env.VITE_FIREBASE_MEASUREMENT_ID = 'G-LLXC1GEL75';
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

app.use(
  express.json({
    limit: '6mb',
    verify: (req, _res, buf) => {
      (req as any).rawBodyText = buf.toString('utf8');
    },
  })
);

function isHttpsRequest(req: Request): boolean {
  const proto = (req.headers['x-forwarded-proto'] as string) || '';
  return req.secure || proto.split(',')[0].trim().toLowerCase() === 'https';
}

function extractHostname(rawHostOrUrl: string): string {
  const cleaned = (rawHostOrUrl || '').split(',')[0].trim().toLowerCase();
  if (!cleaned) return '';
  try {
    if (cleaned.includes('://')) {
      return new URL(cleaned).hostname.toLowerCase();
    }
    return new URL(`http://${cleaned}`).hostname.toLowerCase();
  } catch {
    return cleaned.replace(/:\d+$/, '').trim();
  }
}

function isLoopbackHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '0.0.0.0' || hostname === '::1';
}

function isTrustedRunAppHostname(hostname: string): boolean {
  return /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.run\.app$/i.test(hostname);
}

function getConfiguredExternalHosts(): Set<string> {
  const hosts = new Set<string>();
  const addHost = (raw: string | undefined) => {
    if (!raw) return;
    for (const part of raw.split(',')) {
      const h = extractHostname(part);
      if (h) hosts.add(h);
    }
  };
  addHost(process.env.SITE_URL);
  addHost(process.env.VITE_SITE_URL);
  addHost(process.env.VERCEL_URL);
  addHost(process.env.VERCEL_PROJECT_PRODUCTION_URL);
  addHost(process.env.VERCEL_BRANCH_URL);
  addHost(process.env.SECONDARY_BACKEND_ORIGIN);
  addHost(process.env.VITE_SECONDARY_API_ORIGIN);
  addHost(process.env.CORS_ORIGIN);
  addHost(process.env.ALLOWED_ORIGINS);
  return hosts;
}

function isTrustedNiapolorVercelHostname(hostname: string): boolean {
  if (!hostname) return false;
  if (/^niapolor(?:-[a-z0-9-]+)?\.vercel\.app$/i.test(hostname)) {
    return true;
  }
  for (const envHost of [
    process.env.VERCEL_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.VERCEL_BRANCH_URL,
  ]) {
    const clean = extractHostname(envHost || '');
    if (clean && hostname === clean) return true;
  }
  return false;
}

function isTrustedStorefrontHostname(hostname: string): boolean {
  if (!hostname) return false;
  if (
    hostname === 'echoxstore-production.up.railway.app' ||
    hostname === 'echox-store-final.onrender.com' ||
    hostname === 'niapolor.pages.dev' ||
    hostname === 'niapolor.vercel.app' ||
    hostname === 'niapolor.com' ||
    hostname === 'www.niapolor.com' ||
    hostname === 'niapolor.tn' ||
    hostname === 'www.niapolor.tn' ||
    isLoopbackHostname(hostname) ||
    isTrustedRunAppHostname(hostname) ||
    isTrustedNiapolorVercelHostname(hostname) ||
    /^([a-z0-9-]+\.)*niapolor\.pages\.dev$/i.test(hostname)
  ) {
    return true;
  }
  return getConfiguredExternalHosts().has(hostname);
}

function resolveAuthoritativeHost(req: Request): string {
  const rawHost = extractHostname(req.get('host') || '');
  // If the concrete Host header is already a non-loopback host (e.g. echoxstore-production.up.railway.app),
  // NEVER let client-supplied X-Forwarded-Host override it.
  if (rawHost && !isLoopbackHostname(rawHost)) {
    return rawHost;
  }
  const fwdHost = extractHostname(String(req.headers['x-forwarded-host'] || ''));
  return fwdHost || rawHost;
}

function isAiStudioPreviewRequest(req: Request): boolean {
  const rawHost = extractHostname(req.get('host') || '');
  // Concrete non-loopback host (e.g. production echoxstore-production.up.railway.app) is authoritative.
  if (rawHost && !isLoopbackHostname(rawHost)) {
    return isTrustedRunAppHostname(rawHost);
  }

  const fwdHost = extractHostname(String(req.headers['x-forwarded-host'] || ''));
  if (fwdHost) {
    return isTrustedRunAppHostname(fwdHost);
  }

  // Only allow strict Referer/Origin hostname fallback on non-production loopback requests
  if (process.env.NODE_ENV !== 'production' && isLoopbackHostname(rawHost)) {
    const refererHost = extractHostname(String(req.headers['referer'] || ''));
    const originHost = extractHostname(String(req.headers['origin'] || ''));
    const matchesStrictStudioHost = (h: string) =>
      h === 'aistudio.google.com' || /^[a-z0-9-]+\.scf\.usercontent\.goog$/i.test(h);
    return matchesStrictStudioHost(refererHost) || matchesStrictStudioHost(originHost);
  }

  return false;
}

function buildSessionCookie(req: Request, value: string, maxAgeSeconds: number): string {
  const https = isHttpsRequest(req);
  const sameSite = https && isAiStudioPreviewRequest(req) ? 'None' : 'Lax';
  const secureFlag = https || sameSite === 'None' ? '; Secure' : '';
  return `__session=${value}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=${sameSite}; HttpOnly${secureFlag}`;
}

const REFRESH_TOKEN_COOKIE_NAME = 'niapolor_refresh';

function buildRefreshCookie(req: Request, value: string, maxAgeSeconds: number): string {
  const https = isHttpsRequest(req);
  const sameSite = https && isAiStudioPreviewRequest(req) ? 'None' : 'Lax';
  const secureFlag = https || sameSite === 'None' ? '; Secure' : '';
  return `${REFRESH_TOKEN_COOKIE_NAME}=${value}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=${sameSite}; HttpOnly${secureFlag}`;
}

function getEffectiveRpId(req: Request): string {
  const originHost = extractHostname(String(req.headers.origin || ''));
  if (originHost && (isTrustedStorefrontHostname(originHost) || process.env.NODE_ENV !== 'production')) {
    return originHost;
  }
  const fwdHost = extractHostname(String(req.headers['x-forwarded-host'] || ''));
  if (fwdHost && isTrustedStorefrontHostname(fwdHost)) {
    return fwdHost;
  }
  const refererHost = extractHostname(String(req.headers.referer || ''));
  if (refererHost && isTrustedStorefrontHostname(refererHost)) {
    return refererHost;
  }
  const authHost = resolveAuthoritativeHost(req);
  if (authHost) return authHost;
  const configured = extractHostname(process.env.SITE_URL || process.env.VITE_SITE_URL || '');
  return configured || 'niapolor.pages.dev';
}

function getAllowedWebAuthnOrigins(req: Request): string[] {
  const origins = new Set<string>();
  const add = (val: unknown, requireTrusted = false) => {
    const raw = typeof val === 'string' ? val.trim().replace(/\/$/, '') : '';
    if (!raw) return;
    try {
      const u = new URL(raw);
      if (requireTrusted && !isTrustedStorefrontHostname(u.hostname.toLowerCase())) {
        return;
      }
      origins.add(`${u.protocol}//${u.host}`.toLowerCase());
    } catch {}
  };
  add(req.headers.origin, process.env.NODE_ENV === 'production');
  add(req.headers.referer, true);
  const fwdHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  if (fwdHost) {
    add(`https://${fwdHost}`, true);
  }
  add(getRequestOrigin(req));
  add(process.env.SITE_URL);
  add(process.env.VITE_SITE_URL);
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) add(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`, true);
  if (process.env.VERCEL_URL) add(`https://${process.env.VERCEL_URL}`, true);
  if (process.env.VERCEL_BRANCH_URL) add(`https://${process.env.VERCEL_BRANCH_URL}`, true);
  for (const listVar of [process.env.CORS_ORIGIN, process.env.ALLOWED_ORIGINS]) {
    if (listVar) {
      for (const entry of listVar.split(',')) {
        add(entry, true);
      }
    }
  }
  add('https://niapolor.pages.dev');
  add('https://niapolor.vercel.app');
  add('https://niapolor-qait.vercel.app');
  add('https://niapolor.com');
  add('https://www.niapolor.com');
  add('https://niapolor.tn');
  add('https://www.niapolor.tn');
  const host = (req.get('host') || '').trim();
  if (host) {
    add(`${isHttpsRequest(req) ? 'https' : 'http'}://${host}`);
  }
  return Array.from(origins);
}

function buildCustomerSessionCookie(req: Request, value: string, maxAgeSeconds: number): string {
  const https = isHttpsRequest(req);
  const sameSite = https && isAiStudioPreviewRequest(req) ? 'None' : 'Lax';
  const secureFlag = https || sameSite === 'None' ? '; Secure' : '';
  return `__customer_session=${value}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=${sameSite}; HttpOnly${secureFlag}`;
}

function resolveCustomerSession(req: Request): { customerId: string; sessionId: string } | null {
  const secret = getValidatedHmacSecret();
  if (!secret) return null;
  const cookies = parseCookies(req);
  const raw = cookies['__customer_session'];
  if (!raw) return null;
  const parsed = verifyCustomerSessionToken(raw, secret);
  if (!parsed) return null;
  return { customerId: parsed.customerId, sessionId: parsed.sessionId };
}

function extractCustomerLang(req: Request): AuthLang {
  return resolveCustomerLang(req.body?.lang ?? req.query?.lang, req.headers['accept-language']);
}

function assertNoCustomerIdorTampering(
  req: Request,
  res: Response,
  sessionCustomerId: string,
  lang: AuthLang
): boolean {
  const paramId = typeof req.params?.customerId === 'string' ? req.params.customerId.trim() : '';
  const queryId = typeof req.query?.customerId === 'string' ? req.query.customerId.trim() : '';
  const bodyId =
    req.body && typeof req.body === 'object' && typeof req.body.customerId === 'string'
      ? req.body.customerId.trim()
      : '';

  const suppliedId = paramId || queryId || bodyId;
  if (suppliedId && suppliedId !== sessionCustomerId) {
    res.status(403).json({
      success: false,
      error: getCustomerAuthMessage(lang, 'forbiddenIdor'),
    });
    return false;
  }
  return true;
}

function verifyCustomerMutationSecurity(req: Request, res: Response): boolean {
  const lang = extractCustomerLang(req);
  const reqOrigin = String(req.headers.origin || '').trim();
  if (reqOrigin && !isAllowedOrigin(reqOrigin)) {
    res.status(403).json({ success: false, error: getCustomerAuthMessage(lang, 'csrfOriginDenied') });
    return false;
  }
  if (!reqOrigin) {
    const reqReferer = String(req.headers.referer || '').trim();
    if (reqReferer && !isAllowedOrigin(reqReferer)) {
      res.status(403).json({ success: false, error: getCustomerAuthMessage(lang, 'csrfOriginDenied') });
      return false;
    }
  }
  const xrw = String(req.headers['x-requested-with'] || '').trim();
  if (xrw !== 'NIAPOLOR-Customer') {
    res.status(403).json({ success: false, error: getCustomerAuthMessage(lang, 'csrfHeaderMissing') });
    return false;
  }
  return true;
}

function buildSellerSessionCookie(req: Request, value: string, maxAgeSeconds: number): string {
  const https = isHttpsRequest(req);
  const sameSite = https && isAiStudioPreviewRequest(req) ? 'None' : 'Lax';
  const secureFlag = https || sameSite === 'None' ? '; Secure' : '';
  const partitionedFlag = sameSite === 'None' ? '; Partitioned' : '';
  return `__seller_session=${value}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=${sameSite}; HttpOnly${secureFlag}${partitionedFlag}`;
}

function resolveSellerSession(
  req: Request
): { sellerId: string; vendorId: string; sessionId: string } | null {
  const secret = getValidatedHmacSecret();
  if (!secret) return null;
  const cookies = parseCookies(req);
  const raw = cookies['__seller_session'];
  if (!raw) return null;
  const parsed = verifySellerSessionToken(raw, secret);
  if (!parsed) return null;
  return { sellerId: parsed.sellerId, vendorId: parsed.vendorId, sessionId: parsed.sessionId };
}

function verifySellerMutationSecurity(req: Request, res: Response): boolean {
  const reqOrigin = String(req.headers.origin || '').trim();
  if (reqOrigin && !isAllowedOrigin(reqOrigin)) {
    res.status(403).json({ success: false, error: 'حماية CSRF: مصدر الطلب غير مسموح به.' });
    return false;
  }
  if (!reqOrigin) {
    const reqReferer = String(req.headers.referer || '').trim();
    if (reqReferer && !isAllowedOrigin(reqReferer)) {
      res.status(403).json({ success: false, error: 'حماية CSRF: مصدر الطلب غير مسموح به.' });
      return false;
    }
  }
  const xrw = String(req.headers['x-requested-with'] || '').trim();
  if (xrw !== 'NIAPOLOR-Seller') {
    res.status(403).json({ success: false, error: 'رأس التحقق الأمني NIAPOLOR-Seller مفقود.' });
    return false;
  }
  return true;
}

async function requireSellerAuth(
  req: Request,
  res: Response
): Promise<{
  sellerId: string;
  vendorId: string;
  sessionId: string;
  seller: NonNullable<ReturnType<typeof getSellerAccountById>>;
} | null> {
  await syncSellerAccountsIfStale(false).catch(() => {});
  const sess = resolveSellerSession(req);
  if (!sess) {
    res.status(401).json({ success: false, error: 'يرجى تسجيل الدخول إلى بوابة البائع.' });
    return null;
  }
  const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());
  if (isMutating && !verifySellerMutationSecurity(req, res)) {
    return null;
  }

  let seller = getSellerAccountById(sess.sellerId);
  if (!seller) {
    await syncSellerAccountsIfStale(true, 0).catch(() => {});
    seller = getSellerAccountById(sess.sellerId);
  }
  if (!seller || seller.vendorId !== sess.vendorId) {
    res.status(401).json({ success: false, error: 'جلسة البائع غير صالحة أو منتهية.' });
    return null;
  }
  if (seller.status !== 'active') {
    res.status(403).json({ success: false, error: 'تم إيقاف حساب البائع مؤقتاً من قبل إدارة NIAPOLOR.' });
    return null;
  }

  // Enforce strict anti-IDOR isolation: reject any tampered vendorId/sellerId parameter
  const suppliedVendorId =
    (typeof req.params?.vendorId === 'string' && req.params.vendorId.trim()) ||
    (typeof req.query?.vendorId === 'string' && req.query.vendorId.trim()) ||
    (req.body && typeof req.body === 'object' && typeof req.body.vendorId === 'string' && req.body.vendorId.trim()) ||
    '';
  if (suppliedVendorId && suppliedVendorId !== seller.vendorId) {
    res.status(403).json({ success: false, error: 'وصول مرفوض: لا يمكنك طلب بيانات بائع آخر.' });
    return null;
  }

  return { sellerId: seller.id, vendorId: seller.vendorId, sessionId: sess.sessionId, seller };
}

function normalizeIpString(raw: string): string {
  let ip = (raw || '').trim();
  if (!ip) return '127.0.0.1';
  if (ip === '::1') return '127.0.0.1';
  if (ip.toLowerCase().startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  return ip || '127.0.0.1';
}

function getClientIp(req: Request): string {
  const proxySecret = (process.env.CF_PROXY_SECRET || '').trim();
  const hasTrustedEdgeHeader =
    process.env.TRUST_CF_HEADERS === '1' ||
    (proxySecret.length >= 16 && String(req.headers['x-edge-proxy-secret'] || '') === proxySecret) ||
    process.env.NODE_ENV !== 'production';

  if (hasTrustedEdgeHeader) {
    const rawCf = String(req.headers['cf-connecting-ip'] || '').trim();
    if (rawCf) {
      const cfIp = normalizeIpString(rawCf);
      if (net.isIP(cfIp)) return cfIp;
    }
    const fwd = ((req.headers['x-forwarded-for'] as string) || '').split(',')[0].trim();
    if (fwd) {
      const fwdIp = normalizeIpString(fwd);
      if (net.isIP(fwdIp)) return fwdIp;
    }
  }

  return normalizeIpString(req.ip || req.socket.remoteAddress || '127.0.0.1');
}

function getRequestOrigin(req: Request): string {
  const rawHost = (req.get('host') || '').trim();
  const fwdHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  const candidate = rawHost && !isLoopbackHostname(extractHostname(rawHost)) ? rawHost : fwdHost || rawHost;
  const candidateHostname = extractHostname(candidate);
  const protoHeader = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
  const proto = protoHeader.split(',')[0].trim().toLowerCase() === 'http' ? 'http' : 'https';

  if (candidate && isTrustedStorefrontHostname(candidateHostname) && !isLoopbackHostname(candidateHostname)) {
    return `${proto}://${candidate}`.replace(/\/$/, '');
  }

  const configured = (process.env.SITE_URL || process.env.VITE_SITE_URL || '').trim().replace(/\/$/, '');
  if (configured) return configured;

  if (candidate && isLoopbackHostname(candidateHostname)) {
    return `${proto}://${candidate}`.replace(/\/$/, '');
  }
  return 'https://niapolor.pages.dev';
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function getDynamicCatalogProductIds(): string[] {
  return getActiveCatalogProductIds();
}

function getConfiguredCorsOrigins(): string[] {
  const out = new Set<string>();
  const addOrigin = (raw: string | undefined) => {
    if (!raw) return;
    for (const part of raw.split(',')) {
      const cleaned = part.trim().replace(/\/$/, '');
      if (!cleaned) continue;
      if (cleaned.includes('://')) {
        try {
          const u = new URL(cleaned);
          if (u.protocol === 'https:' || (process.env.NODE_ENV !== 'production' && u.protocol === 'http:')) {
            out.add(`${u.protocol}//${u.host}`);
          }
        } catch {}
      } else {
        const h = extractHostname(cleaned);
        if (h) out.add(`https://${h}`);
      }
    }
  };
  addOrigin(process.env.SITE_URL);
  addOrigin(process.env.VITE_SITE_URL);
  addOrigin(process.env.CORS_ORIGIN);
  addOrigin(process.env.ALLOWED_ORIGINS);
  addOrigin(process.env.SECONDARY_BACKEND_ORIGIN);
  addOrigin(process.env.VITE_SECONDARY_API_ORIGIN);
  addOrigin(process.env.VERCEL_URL);
  addOrigin(process.env.VERCEL_PROJECT_PRODUCTION_URL);
  addOrigin(process.env.VERCEL_BRANCH_URL);
  return Array.from(out);
}

// Security, CORS (Vercel Primary <-> Railway Secondary <-> Cloudflare Pages) & SEO indexing headers middleware
function isAllowedOrigin(origin: string): boolean {
  if (!origin) return false;
  const configuredOrigins = getConfiguredCorsOrigins();

  if (
    origin === 'https://niapolor.pages.dev' ||
    origin === 'https://niapolor.vercel.app' ||
    origin === 'https://echoxstore-production.up.railway.app' ||
    origin === 'https://echox-store-final.onrender.com' ||
    origin === 'https://niapolor.com' ||
    origin === 'https://www.niapolor.com' ||
    origin === 'https://niapolor.tn' ||
    origin === 'https://www.niapolor.tn' ||
    configuredOrigins.includes(origin)
  ) {
    return true;
  }
  try {
    const u = new URL(origin);
    if (
      u.protocol === 'https:' &&
      (/^([a-z0-9-]+\.)*niapolor\.pages\.dev$/i.test(u.hostname) ||
        isTrustedNiapolorVercelHostname(u.hostname.toLowerCase()))
    ) {
      return true;
    }
    if (
      process.env.NODE_ENV !== 'production' &&
      (u.hostname === 'localhost' || u.hostname === '127.0.0.1')
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

app.use((req: Request, res: Response, next) => {
  const reqOrigin = (req.headers.origin as string) || '';
  if (isAllowedOrigin(reqOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', reqOrigin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-CSRF-Token, X-File-Name, X-Chat-Token, X-Tracking-Phone, X-Requested-With, X-Master-Key-Proof, X-Owner-Proof, X-Master-Key-Phone-Token'
    );
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
  } else if (req.method === 'OPTIONS' && reqOrigin) {
    return res.status(403).json({ success: false, error: 'Origin not allowed' });
  }

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  const p = req.path.toLowerCase();
  res.setHeader(
    'Cross-Origin-Resource-Policy',
    p.startsWith('/api/media/') || p.startsWith('/api/payments/receipts/') || p.startsWith('/assets/')
      ? 'cross-origin'
      : 'same-site'
  );
  if (isHttpsRequest(req)) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  const effectiveHost = resolveAuthoritativeHost(req);
  const isLocalHost = isLoopbackHostname(effectiveHost);
  const isPreviewOrLocalHost = isAiStudioPreviewRequest(req) || isLocalHost;
  if (!isPreviewOrLocalHost) {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  }
  const isProdRuntime = process.env.NODE_ENV === 'production';
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      isProdRuntime
        ? "script-src 'self' https://apis.google.com https://www.gstatic.com https://www.googletagmanager.com https://www.google.com"
        : "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://www.gstatic.com https://www.googletagmanager.com https://www.google.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob: https:",
      isProdRuntime
        ? `connect-src 'self' https://www.googletagmanager.com https://www.google-analytics.com https://analytics.google.com https://region1.google-analytics.com https://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firebaseinstallations.googleapis.com https://www.googleapis.com https://apis.google.com https://www.google.com https://www.gstatic.com https://api.emailjs.com https://api.konnect.network https://api.sandbox.konnect.network https://developers.flouci.com https://niapolor.pages.dev https://niapolor.vercel.app https://echoxstore-production.up.railway.app https://echox-store-final.onrender.com${getConfiguredCorsOrigins().filter((o) => o.startsWith('https://')).map((o) => ` ${o}`).join('')}`
        : "connect-src 'self' https: ws: wss:",
      "frame-src https://www.googletagmanager.com https://www.google.com https://www.gstatic.com https://gen-lang-client-0499444627.firebaseapp.com https://konnect.network https://developers.flouci.com",
      "worker-src 'self'",
      "manifest-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self' https://konnect.network https://api.konnect.network https://developers.flouci.com",
      isPreviewOrLocalHost
        ? "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com https://*.usercontent.goog"
        : "frame-ancestors 'self'",
    ].join('; ')
  );
  if (
    p.startsWith('/owner') ||
    p.startsWith('/seller') ||
    p === '/my_orders' ||
    p === '/orders' ||
    p === '/account' ||
    p === '/wishlist' ||
    p.startsWith('/api/')
  ) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  }
  next();
});

app.use('/api', async (_req, _res, next) => {
  try {
    await ensureServerInitialized();
  } catch (err) {
    console.warn('[Init] Middleware initialization notice:', err);
  }
  next();
});

function isSensitiveHmacRoute(reqPath: string): boolean {
  if (reqPath === '/api/health') return false;
  if (reqPath === '/api/security/status' || reqPath === '/api/security/systemStatus') return false;
  if (reqPath === '/api/store/state' || reqPath === '/api/store/inquiries') return false;
  if (/^\/api\/store\/products\/[^/]+\/reviews$/.test(reqPath)) return false;
  if (reqPath === '/api/payments/config' || reqPath.startsWith('/api/payments/track/')) return false;
  if (
    reqPath === '/api/invoices/public-key' ||
    reqPath === '/api/invoices/verify-manual' ||
    reqPath.startsWith('/api/invoices/verify')
  ) {
    return false;
  }
  if (reqPath === '/api/chat/config' || reqPath === '/api/notifications/public') return false;
  if (reqPath.startsWith('/api/media/products/')) return false;
  return (
    reqPath === '/api/createOwnerSession' ||
    reqPath.startsWith('/api/owner/') ||
    reqPath.startsWith('/api/security/') ||
    reqPath.startsWith('/api/admin/') ||
    reqPath.startsWith('/api/customer/') ||
    reqPath.startsWith('/api/seller/') ||
    reqPath.startsWith('/api/payments/') ||
    reqPath.startsWith('/api/support/') ||
    reqPath.startsWith('/api/vendor/') ||
    reqPath.startsWith('/api/chat/session/') ||
    reqPath.startsWith('/api/notifications/public/')
  );
}

app.use('/api', (req: Request, res: Response, next) => {
  const reqPath = `${req.baseUrl || ''}${req.path || ''}`;
  if (!isSensitiveHmacRoute(reqPath)) {
    return next();
  }
  const hmacStatus = getServerHmacStatus();
  if (!hmacStatus.valid) {
    return res.status(503).json({
      success: false,
      code: 'HMAC_SECRET_NOT_CONFIGURED',
      error:
        'تعذر تشغيل الوظائف الأمنية الحساسة: متغير البيئة ECHOX_SECURITY_HMAC_SECRET غير مضبوط أو أقصر من 32 بايت.',
    });
  }
  return next();
});

app.use('/api/admin', async (_req, _res, next) => {
  await syncCentralSecurityIfStale(true).catch(() => null);
  next();
});

// Infrastructure health check endpoint (minimized for anonymous callers, full details for owner)
app.get('/api/health', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  await Promise.all([
    syncCentralSecurityIfStale().catch(() => null),
    syncStoreStateIfStale().catch(() => null),
  ]);
  const hmacStatus = getServerHmacStatus();
  let persistence = getPersistenceStatus();
  if (persistence.provider === 'firestore' && persistence.cloudVerified === null) {
    await probeCloudPersistenceConnection().catch(() => null);
    persistence = getPersistenceStatus();
  }
  const durablePersistence =
    persistence.provider === 'firestore'
      ? Boolean(persistence.durable && persistence.cloudVerified === true)
      : Boolean(persistence.durable);
  const session = resolveSessionRecord(req);
  const isAdmin = Boolean(session && isAuthorizedOwnerEmail(session.email) && session.owner && session.codeVerified);
  const ownerCredentialsReady = Boolean(
    centralSecurityConfig &&
      isValidArgon2idHash(centralSecurityConfig.access_code_argon2) &&
      isValidArgon2idHash(centralSecurityConfig.pin_argon2)
  );
  const securityReady = hmacStatus.valid && ownerCredentialsReady;
  const ownerConfigState: CloudDocumentStatus = isCloudPersistenceEnabled()
    ? centralSecurityCloudStatus
    : 'uncheckable';
  const catalogState: CloudDocumentStatus = getStoreCloudDocStatus();
  const hosting = getHostingRuntimeInfo();
  const isHealthyProduction =
    securityReady && (!persistence.isEphemeral || durablePersistence);
  res.setHeader('X-NIAPOLOR-Runtime', hosting.platform);
  res.setHeader('X-NIAPOLOR-Role', hosting.role);
  if (!isAdmin) {
    return res.json({
      status: isHealthyProduction ? 'ok' : 'degraded',
      securityReady,
      durablePersistence,
      persistenceProvider: persistence.provider,
      persistenceDiagnosticCode: persistence.diagnosticCode,
      hostingPlatform: hosting.platform,
      hostingRole: hosting.role,
      concurrencyGuard: 'firestore-optimistic-precondition',
      ownerConfigState,
      catalogState,
      service: 'echox-store-api',
      timestamp: new Date().toISOString(),
    });
  }
  return res.json({
    status: isHealthyProduction ? 'ok' : 'degraded',
    securityReady,
    hmacConfigured: hmacStatus.valid,
    ownerCredentialsReady,
    ownerConfigState,
    catalogState,
    hostingPlatform: hosting.platform,
    hostingRole: hosting.role,
    hostingInstanceId: hosting.instanceId,
    concurrencyGuard: 'firestore-optimistic-precondition',
    service: 'echox-store-api',
    uptimeSeconds: Math.floor(process.uptime()),
    storageMode: persistence.storageMode,
    durablePersistence,
    persistenceProvider: persistence.provider,
    persistence,
    securityEngine: 'Argon2id + HMAC-SHA256',
    timestamp: new Date().toISOString(),
  });
});

// Owner-only real non-destructive Firestore write -> read-back -> delete verification probe
app.post('/api/admin/persistence/verify-roundtrip', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  const result = await verifyFirestoreReadWriteRoundtrip();
  return res.status(result.ok ? 200 : 503).json({
    success: result.ok,
    ...result,
    persistence: getPersistenceStatus(),
  });
});

// W3C WebAuthn Level 3 Related Origin Requests (ROR) manifest
app.get('/.well-known/webauthn', (_req: Request, res: Response) => {
  const origins = new Set<string>([
    'https://niapolor-qait.vercel.app',
    'https://niapolor.pages.dev',
    'https://niapolor.vercel.app',
  ]);
  const addRelatedOrigin = (raw: string | undefined) => {
    if (!raw) return;
    for (const part of raw.split(',')) {
      const candidate = part.trim().replace(/\/$/, '');
      if (!candidate) continue;
      try {
        const u = new URL(candidate);
        if (u.protocol !== 'https:') continue;
        const host = u.hostname.toLowerCase();
        if (!isTrustedStorefrontHostname(host)) continue;
        origins.add(`${u.protocol}//${u.host}`.toLowerCase());
      } catch {
        // ignore invalid origin entries
      }
    }
  };
  addRelatedOrigin(process.env.WEBAUTHN_RELATED_ORIGINS);
  addRelatedOrigin(process.env.SITE_URL);
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    addRelatedOrigin(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.setHeader('Access-Control-Allow-Origin', '*');
  return res.status(200).json({ origins: Array.from(origins).slice(0, 5) });
});

// Google Search Console HTML file verification handler (hex ID allowlist prevents reflected XSS)
app.get('/google:id.html', (req: Request, res: Response) => {
  const id = String(req.params.id || '');
  if (!/^[a-f0-9]{16,64}$/i.test(id)) {
    return res.status(404).type('text/plain; charset=utf-8').send('Not Found');
  }
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  return res.send(`google-site-verification: google${id}.html`);
});

// Search Engine Optimization: canonical domain-aware robots.txt and sitemap.xml
app.get('/robots.txt', (_req: Request, res: Response) => {
  const origin = (process.env.VITE_SITE_URL || process.env.SITE_URL || 'https://niapolor.pages.dev')
    .trim()
    .replace(/\/$/, '');
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(`User-agent: *
Allow: /

Sitemap: ${origin}/sitemap.xml
`);
});

app.get('/sitemap.xml', (_req: Request, res: Response) => {
  const origin = (process.env.VITE_SITE_URL || process.env.SITE_URL || 'https://niapolor.pages.dev')
    .trim()
    .replace(/\/$/, '');
  const lastmod = new Date().toISOString().slice(0, 10);
  const productIds = getDynamicCatalogProductIds();

  const staticRoutes = [
    { loc: '/', changefreq: 'daily', priority: '1.0', multilingual: true },
    { loc: '/about', changefreq: 'monthly', priority: '0.8', multilingual: true },
    { loc: '/legal', changefreq: 'yearly', priority: '0.6', multilingual: true },
    { loc: '/shipping', changefreq: 'monthly', priority: '0.8', multilingual: true },
    { loc: '/returns', changefreq: 'monthly', priority: '0.8', multilingual: true },
    { loc: '/faq', changefreq: 'monthly', priority: '0.8', multilingual: true },
    { loc: '/privacy', changefreq: 'yearly', priority: '0.6', multilingual: true },
    { loc: '/terms', changefreq: 'yearly', priority: '0.6', multilingual: true },
    { loc: '/seller-terms', changefreq: 'yearly', priority: '0.6', multilingual: true },
    { loc: '/promise', changefreq: 'monthly', priority: '0.8', multilingual: true },
    { loc: '/companies', changefreq: 'weekly', priority: '0.8', multilingual: true },
    { loc: '/contact', changefreq: 'monthly', priority: '0.7', multilingual: true },
    { loc: '/?category=power_tools', changefreq: 'weekly', priority: '0.8', multilingual: false },
    { loc: '/?category=auto_parts', changefreq: 'weekly', priority: '0.8', multilingual: false },
    { loc: '/?category=electronics', changefreq: 'weekly', priority: '0.8', multilingual: false },
  ];

  const productRoutes = productIds.map((id) => ({
    loc: `/?product=${encodeURIComponent(id)}`,
    changefreq: 'weekly',
    priority: '0.9',
    multilingual: true,
  }));

  const entries = [...staticRoutes, ...productRoutes]
    .map((entry) => {
      const fullUrl = `${origin}${entry.loc}`;
      const sep = entry.loc.includes('?') ? '&' : '?';
      const alternates = entry.multilingual
        ? `
    <xhtml:link rel="alternate" hreflang="ar-TN" href="${escapeXml(`${fullUrl}${sep}lang=ar`)}" />
    <xhtml:link rel="alternate" hreflang="fr-TN" href="${escapeXml(`${fullUrl}${sep}lang=fr`)}" />
    <xhtml:link rel="alternate" hreflang="en" href="${escapeXml(`${fullUrl}${sep}lang=en`)}" />
    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(fullUrl)}" />`
        : '';

      return `  <url>
    <loc>${escapeXml(fullUrl)}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>${alternates}
  </url>`;
    })
    .join('\n');

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
${entries}
</urlset>
`);
});

// Sovereign Security Config (zero plaintext secrets or ephemeral fallback keys in source)
const OWNER_EMAIL = (process.env.ECHOX_OWNER_EMAIL || 'abdelkaderbahri570@gmail.com').trim().toLowerCase();

function getHmacSecret(): string {
  return requireServerHmacSecret();
}

// Fail-closed bootstrap hash validation (zero hardcoded credential hashes in source).
// Authoritative owner credentials MUST come from Firestore (echox:central_security_config),
// a durable local central_security_config.json (Railway Volume / DATA_DIR), or explicit
// one-time Argon2id hashes in ECHOX_BOOTSTRAP_ACCESS_HASH & ECHOX_BOOTSTRAP_PIN_HASH.
function isValidArgon2idHash(raw: string): boolean {
  return typeof raw === 'string' && raw.startsWith('$argon2id$') && raw.length >= 40;
}

function readBootstrapHashFromEnv(name: 'ECHOX_BOOTSTRAP_ACCESS_HASH' | 'ECHOX_BOOTSTRAP_PIN_HASH'): string | null {
  let raw = (process.env[name] || '')
    .replace(/^\uFEFF/, '')
    .replace(/[\u200B-\u200D\uFEFF\r\n]/g, '')
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .trim();
  if (!raw) return null;
  const prefixRe = new RegExp(`^(?:export\\s+)?${name}\\s*=\\s*`, 'i');
  raw = raw.replace(prefixRe, '').trim();
  const unwrapped =
    (raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))
      ? raw.slice(1, -1).trim()
      : raw;
  return isValidArgon2idHash(unwrapped) ? unwrapped : null;
}

// Per-IP Rate Limiter Store (Progressive exponential lockout)
interface RateLimitBucket {
  attempts: number;
  lockoutUntil: number;
  violationCount?: number;
  windowStart: number;
  lastSeen: number;
}

const ipRateBuckets = new Map<string, RateLimitBucket>();
const CLOUD_RATE_LIMITS_KEY = 'echox:security_rate_limits';

const STRICT_AUTH_MAX_ATTEMPTS_PER_TIER = 3;
const STRICT_AUTH_TIER_LOCKOUTS_MS = [
  15 * 60 * 1000,         // Tier 1: 3 failed attempts -> 15 minutes
  24 * 60 * 60 * 1000,    // Tier 2: 6 failed attempts -> 24 hours
  7 * 24 * 60 * 60 * 1000 // Tier 3: 9+ failed attempts -> 7 days
] as const;
const STRICT_AUTH_TIER_LABELS_AR = ['15 دقيقة', '24 ساعة', '7 أيام'] as const;
const STRICT_AUTH_TIER_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

function isRateBucketWorthPersisting(b: RateLimitBucket, now: number): boolean {
  return (
    b.lockoutUntil > now ||
    (b.attempts > 0 && now - b.lastSeen < 15 * 60 * 1000) ||
    ((b.violationCount || 0) > 0 && now - b.lastSeen < STRICT_AUTH_TIER_RETENTION_MS)
  );
}

function syncRateLimitsToCloudAsync(): void {
  if (!isCloudPersistenceEnabled()) return;
  const now = Date.now();
  const active: Record<string, RateLimitBucket> = {};
  ipRateBuckets.forEach((b, k) => {
    if (isRateBucketWorthPersisting(b, now)) {
      active[k] = b;
    }
  });
  pushCloudJson(CLOUD_RATE_LIMITS_KEY, { buckets: active, updatedAt: new Date().toISOString() });
}

async function hydrateRateLimitsFromCloud(): Promise<void> {
  if (!isCloudPersistenceEnabled()) return;
  try {
    const remote = await loadCloudJson<{ buckets?: Record<string, RateLimitBucket> }>(CLOUD_RATE_LIMITS_KEY);
    if (remote?.buckets && typeof remote.buckets === 'object') {
      const now = Date.now();
      Object.entries(remote.buckets).forEach(([k, b]) => {
        if (b && isRateBucketWorthPersisting(b, now)) {
          const cur = ipRateBuckets.get(k);
          if (!cur || b.lastSeen > cur.lastSeen) {
            ipRateBuckets.set(k, b);
          }
        }
      });
    }
  } catch {}
}

async function syncRateLimitsNow(): Promise<void> {
  if (!isCloudPersistenceEnabled()) return;
  const now = Date.now();
  const active: Record<string, RateLimitBucket> = {};
  ipRateBuckets.forEach((b, k) => {
    if (isRateBucketWorthPersisting(b, now)) {
      active[k] = b;
    }
  });
  await saveCloudJson(CLOUD_RATE_LIMITS_KEY, { buckets: active, updatedAt: new Date().toISOString() }).catch(() => {});
}

function getBucket(namespace: string, ip: string): RateLimitBucket {
  const key = `${namespace}:${ip}`;
  let bucket = ipRateBuckets.get(key);
  if (!bucket) {
    bucket = { attempts: 0, lockoutUntil: 0, violationCount: 0, windowStart: Date.now(), lastSeen: Date.now() };
    ipRateBuckets.set(key, bucket);
  }
  bucket.lastSeen = Date.now();
  return bucket;
}

function checkLockout(namespace: string, ip: string): { locked: boolean; remainingSeconds: number; attempts: number } {
  const bucket = getBucket(namespace, ip);
  const now = Date.now();
  if (now < bucket.lockoutUntil) {
    return {
      locked: true,
      remainingSeconds: Math.ceil((bucket.lockoutUntil - now) / 1000),
      attempts: bucket.attempts,
    };
  }
  if (bucket.lockoutUntil > 0 && now >= bucket.lockoutUntil) {
    bucket.attempts = 0;
    bucket.lockoutUntil = 0;
  }
  return { locked: false, remainingSeconds: 0, attempts: bucket.attempts };
}

function checkGlobalAuthLockout(namespace: string): { locked: boolean; remainingSeconds: number } {
  const globalCheck = checkLockout(`__global_${namespace}`, 'all');
  return { locked: globalCheck.locked, remainingSeconds: globalCheck.remainingSeconds };
}

function recordGlobalFailedAuth(namespace: string, maxGlobalAttempts = 25, windowMs = 15 * 60 * 1000, lockoutMs = 15 * 60 * 1000): { locked: boolean; remainingSeconds: number } {
  const key = `__global_${namespace}`;
  const bucket = getBucket(key, 'all');
  const now = Date.now();
  if (now - bucket.windowStart > windowMs) {
    bucket.windowStart = now;
    bucket.attempts = 0;
  }
  bucket.attempts += 1;
  if (bucket.attempts >= maxGlobalAttempts) {
    bucket.lockoutUntil = now + lockoutMs;
    syncRateLimitsToCloudAsync();
    return { locked: true, remainingSeconds: Math.ceil(lockoutMs / 1000) };
  }
  return { locked: false, remainingSeconds: 0 };
}

function recordFailedAttempt(namespace: string, ip: string, maxAttempts: number, lockoutMs: number): { locked: boolean; remainingSeconds: number; attemptsLeft: number } {
  const bucket = getBucket(namespace, ip);
  bucket.attempts += 1;
  if (bucket.attempts >= maxAttempts) {
    const nextViolations = (bucket.violationCount || 0) + 1;
    bucket.violationCount = nextViolations;
    const multiplier = [1, 4, 10, 30][Math.min(3, nextViolations - 1)];
    const effectiveLockoutMs = Math.min(30 * 60 * 1000, lockoutMs * multiplier);
    bucket.lockoutUntil = Date.now() + effectiveLockoutMs;
    syncRateLimitsToCloudAsync();
    return {
      locked: true,
      remainingSeconds: Math.ceil(effectiveLockoutMs / 1000),
      attemptsLeft: 0,
    };
  }
  syncRateLimitsToCloudAsync();
  return {
    locked: false,
    remainingSeconds: 0,
    attemptsLeft: Math.max(0, maxAttempts - bucket.attempts),
  };
}

function recordTieredAuthFailedAttempt(
  namespace: 'accessCode' | 'pin',
  ip: string
): {
  locked: boolean;
  remainingSeconds: number;
  attemptsLeft: number;
  totalFailedAttempts: number;
  tierLevel: number;
  tierDurationLabelAr: string;
} {
  const bucket = getBucket(namespace, ip);
  const now = Date.now();
  if ((bucket.violationCount || 0) > 0 && now - bucket.windowStart > STRICT_AUTH_TIER_RETENTION_MS) {
    bucket.violationCount = 0;
    bucket.attempts = 0;
    bucket.windowStart = now;
  }
  bucket.attempts += 1;
  const completedViolations = bucket.violationCount || 0;
  const totalFailedAttempts = completedViolations * STRICT_AUTH_MAX_ATTEMPTS_PER_TIER + bucket.attempts;

  if (bucket.attempts >= STRICT_AUTH_MAX_ATTEMPTS_PER_TIER) {
    const nextViolations = completedViolations + 1;
    bucket.violationCount = nextViolations;
    const tierIndex = Math.min(STRICT_AUTH_TIER_LOCKOUTS_MS.length - 1, nextViolations - 1);
    const effectiveLockoutMs = STRICT_AUTH_TIER_LOCKOUTS_MS[tierIndex];
    bucket.lockoutUntil = now + effectiveLockoutMs;
    bucket.windowStart = now;
    syncRateLimitsToCloudAsync();
    return {
      locked: true,
      remainingSeconds: Math.ceil(effectiveLockoutMs / 1000),
      attemptsLeft: 0,
      totalFailedAttempts,
      tierLevel: tierIndex + 1,
      tierDurationLabelAr: STRICT_AUTH_TIER_LABELS_AR[tierIndex],
    };
  }

  syncRateLimitsToCloudAsync();
  return {
    locked: false,
    remainingSeconds: 0,
    attemptsLeft: Math.max(0, STRICT_AUTH_MAX_ATTEMPTS_PER_TIER - bucket.attempts),
    totalFailedAttempts,
    tierLevel: 0,
    tierDurationLabelAr: '',
  };
}

function resetBucket(namespace: string, ip: string): void {
  if (ipRateBuckets.delete(`${namespace}:${ip}`)) {
    syncRateLimitsToCloudAsync();
  }
}

function checkSlidingWindowLimit(namespace: string, ip: string, maxRequests: number, windowMs: number): { allowed: boolean; retryAfterSeconds: number } {
  const bucket = getBucket(namespace, ip);
  const now = Date.now();
  if (now - bucket.windowStart > windowMs) {
    bucket.windowStart = now;
    bucket.attempts = 0;
  }
  bucket.attempts += 1;
  if (bucket.attempts > maxRequests) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.windowStart + windowMs - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

// Signed session helpers (supports both legacy sid.hmac and stateless v2 tokens across cold restarts)
function signSessionId(sessionId: string, issuedAt?: number, expiresAt?: number, codeVerified?: boolean): string {
  if (issuedAt && expiresAt) {
    const payload = `v2.${sessionId}.${issuedAt}.${expiresAt}.${codeVerified ? '1' : '0'}`;
    const hmac = crypto.createHmac('sha256', getHmacSecret()).update(payload).digest('hex');
    return `${payload}.${hmac}`;
  }
  const hmac = crypto.createHmac('sha256', getHmacSecret()).update(sessionId).digest('hex');
  return `${sessionId}.${hmac}`;
}

function verifySignedSessionDetailed(cookieVal: string): {
  sessionId: string;
  issuedAt?: number;
  expiresAt?: number;
  codeVerified?: boolean;
} | null {
  const secret = getValidatedHmacSecret();
  if (!secret || !cookieVal || !cookieVal.includes('.')) return null;
  const parts = cookieVal.split('.');
  if (parts.length === 6 && parts[0] === 'v2') {
    const [ver, sessionId, iatStr, expStr, cvStr, hmac] = parts;
    const payload = `${ver}.${sessionId}.${iatStr}.${expStr}.${cvStr}`;
    const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    if (hmac.length === expected.length && crypto.timingSafeEqual(Buffer.from(hmac), Buffer.from(expected))) {
      const issuedAt = Number(iatStr);
      const expiresAt = Number(expStr);
      if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt) || expiresAt < Date.now()) {
        return null;
      }
      const minValidAfter = centralSecurityConfig?.min_session_valid_after || 0;
      if (issuedAt < minValidAfter) {
        return null;
      }
      return {
        sessionId,
        issuedAt,
        expiresAt,
        codeVerified: cvStr === '1',
      };
    }
    return null;
  }
  if (parts.length !== 2) return null;
  const [sessionId, hmac] = parts;
  const expected = crypto.createHmac('sha256', secret).update(sessionId).digest('hex');
  if (hmac.length === expected.length && crypto.timingSafeEqual(Buffer.from(hmac), Buffer.from(expected))) {
    return { sessionId };
  }
  return null;
}

function verifySignedSession(cookieVal: string): string | null {
  return verifySignedSessionDetailed(cookieVal)?.sessionId || null;
}

function computeSessionHint(sessionId: string): string {
  return crypto.createHash('sha256').update(sessionId || 'anon').digest('hex').slice(0, 12);
}

function issueCsrfToken(sessionId: string): string {
  const nonce = crypto.randomBytes(12).toString('hex');
  const exp = Date.now() + 5 * 24 * 60 * 60 * 1000;
  const sidHint = computeSessionHint(sessionId);
  const payload = `csrf1.${nonce}.${exp}.${sidHint}`;
  const sig = crypto.createHmac('sha256', getHmacSecret()).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifyCsrfToken(token: string, expectedSessionId: string): boolean {
  const secret = getValidatedHmacSecret();
  if (!secret || !token || typeof token !== 'string') return false;
  const parts = token.trim().split('.');
  if (parts.length !== 5 || parts[0] !== 'csrf1') return false;
  const [ver, nonce, expStr, sidHint, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  if (sidHint !== computeSessionHint(expectedSessionId)) return false;
  const payload = `${ver}.${nonce}.${expStr}.${sidHint}`;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

const ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000; // 15-minute short-lived access token
const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const REFRESH_SESSION_TTL_MS = 5 * 24 * 60 * 60 * 1000; // 5-day rotating refresh session
const REFRESH_SESSION_TTL_SECONDS = 5 * 24 * 3600;

function buildCsrfCookie(req: Request, value: string, maxAgeSeconds: number): string {
  const https = isHttpsRequest(req);
  const sameSite = https && isAiStudioPreviewRequest(req) ? 'None' : 'Lax';
  const secureFlag = https || sameSite === 'None' ? '; Secure' : '';
  return `echox_csrf=${value}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=${sameSite}${secureFlag}`;
}

function extractSessionTokenFromReq(req: Request): string {
  const cookies = parseCookies(req);
  if (cookies['__session']) return cookies['__session'];
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

function isAuthorizedOwnerEmail(email: string): boolean {
  const clean = (email || '').trim().toLowerCase();
  return clean === OWNER_EMAIL || clean === getLockedOwnerEmail();
}

function resolveSessionRecord(req: Request): {
  rawSessionId: string;
  email: string;
  owner: boolean;
  codeVerified: boolean;
  expiresAt: number;
} | null {
  const cookieVal = extractSessionTokenFromReq(req);
  if (!cookieVal) return null;
  const parsed = verifySignedSessionDetailed(cookieVal);
  if (!parsed) return null;

  if (isSessionRevoked(parsed.sessionId) || !isPersistentSessionActive(parsed.sessionId)) {
    activeSessions.delete(parsed.sessionId);
    return null;
  }

  const existing = activeSessions.get(parsed.sessionId);
  if (existing) {
    if (existing.expiresAt < Date.now()) {
      activeSessions.delete(parsed.sessionId);
      return null;
    }
    return {
      rawSessionId: parsed.sessionId,
      email: existing.email,
      owner: existing.owner,
      codeVerified: existing.codeVerified,
      expiresAt: existing.expiresAt,
    };
  }

  // Rehydrate valid stateless v2 token after serverless/free-tier process restart (not revoked)
  if (parsed.expiresAt && parsed.codeVerified) {
    const restored = {
      email: getLockedOwnerEmail() || OWNER_EMAIL,
      owner: true,
      codeVerified: true,
      expiresAt: parsed.expiresAt,
      ip: getClientIp(req),
      userAgent: req.headers['user-agent'] || 'Browser',
      createdAt: new Date(parsed.issuedAt || Date.now()).toISOString(),
    };
    activeSessions.set(parsed.sessionId, restored);
    return {
      rawSessionId: parsed.sessionId,
      email: restored.email,
      owner: restored.owner,
      codeVerified: restored.codeVerified,
      expiresAt: restored.expiresAt,
    };
  }

  return null;
}

const activeSessions = new Map<string, { email: string; owner: boolean; codeVerified: boolean; expiresAt: number; ip?: string; userAgent?: string; createdAt?: string }>();

// Periodic garbage collection for expired sessions and stale rate limit buckets
setInterval(() => {
  const now = Date.now();
  activeSessions.forEach((sess, key) => {
    if (sess.expiresAt < now) activeSessions.delete(key);
  });
  ipRateBuckets.forEach((bucket, key) => {
    if (now - bucket.lastSeen > 30 * 60 * 1000 && now > bucket.lockoutUntil) {
      ipRateBuckets.delete(key);
    }
  });
}, 10 * 60 * 1000).unref();

// ==========================================
// 🛡️ ARGON2ID CENTRALIZED SECURITY SYSTEM
// ==========================================
const CENTRAL_SECURITY_FILE = getDataFilePath('central_security_config.json');
const CLOUD_SECURITY_KEY = 'echox:central_security_config';

interface CentralSecurityConfig {
  access_code_argon2: string;
  pin_argon2: string;
  updated_at: string;
  min_session_valid_after?: number;
  history: Array<{ type: string; timestamp: string }>;
}

let centralSecurityConfig: CentralSecurityConfig | null = null;
let centralSecurityCloudStatus: CloudDocumentStatus = 'uncheckable';
let lastSecurityCloudSyncAt = 0;
let lastSecurityCloudUpdateTime: string | undefined;
let lastSecurityCloudExists: boolean | undefined;

async function persistCentralSecurityConfig(
  cfg: CentralSecurityConfig,
  allowEphemeral = false,
  options?: { expectedExists?: boolean }
) {
  const res = await savePersistentJson(CLOUD_SECURITY_KEY, CENTRAL_SECURITY_FILE, cfg, {
    allowEphemeral,
    ...(typeof options?.expectedExists === 'boolean'
      ? { expectedExists: options.expectedExists }
      : lastSecurityCloudUpdateTime
      ? { expectedUpdateTime: lastSecurityCloudUpdateTime }
      : lastSecurityCloudExists === false
      ? { expectedExists: false }
      : {}),
  });
  if (res.ok) {
    if (res.updateTime) {
      lastSecurityCloudUpdateTime = res.updateTime;
    }
    lastSecurityCloudExists = true;
    lastSecurityCloudSyncAt = Date.now();
  } else if (res.conflict) {
    await syncCentralSecurityIfStale(true).catch(() => null);
  }
  return res;
}

function requireCentralSecurityConfig(res: Response): CentralSecurityConfig | null {
  if (
    centralSecurityConfig &&
    isValidArgon2idHash(centralSecurityConfig.access_code_argon2) &&
    isValidArgon2idHash(centralSecurityConfig.pin_argon2)
  ) {
    return centralSecurityConfig;
  }
  res.status(503).json({
    success: false,
    code: 'OWNER_BOOTSTRAP_NOT_CONFIGURED',
    error:
      'تم إيقاف مصادقة المالك مؤقتاً (Fail-Closed): لم يتم العثور على إعدادات أمان المالك المحفوظة أو متغيرات التهيئة الآمنة (ECHOX_BOOTSTRAP_ACCESS_HASH / ECHOX_BOOTSTRAP_PIN_HASH).',
  });
  return null;
}

function normalizeCentralSecurityRecord(raw: unknown): CentralSecurityConfig | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  let obj = raw as Record<string, unknown>;
  const hasTopLevelAuthFields =
    typeof obj.access_code_argon2 === 'string' ||
    typeof obj.accessCodeArgon2 === 'string' ||
    typeof obj.access_code_hash === 'string' ||
    typeof obj.accessCodeHash === 'string';
  if (!hasTopLevelAuthFields) {
    for (const nestedKey of ['centralSecurityConfig', 'central_security_config']) {
      const nested = obj[nestedKey];
      if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
        obj = nested as Record<string, unknown>;
        break;
      }
    }
  }
  const rawAccess =
    typeof obj.access_code_argon2 === 'string'
      ? obj.access_code_argon2
      : typeof obj.accessCodeArgon2 === 'string'
      ? obj.accessCodeArgon2
      : typeof obj.access_code_hash === 'string'
      ? obj.access_code_hash
      : typeof obj.accessCodeHash === 'string'
      ? obj.accessCodeHash
      : '';
  const rawPin =
    typeof obj.pin_argon2 === 'string'
      ? obj.pin_argon2
      : typeof obj.pinArgon2 === 'string'
      ? obj.pinArgon2
      : typeof obj.pin_hash === 'string'
      ? obj.pin_hash
      : typeof obj.pinHash === 'string'
      ? obj.pinHash
      : '';
  const accessHash = rawAccess.trim();
  const pinHash = rawPin.trim();
  if (!isValidArgon2idHash(accessHash) || !isValidArgon2idHash(pinHash)) return null;
  const minValidAfter =
    typeof obj.min_session_valid_after === 'number' && Number.isFinite(obj.min_session_valid_after)
      ? obj.min_session_valid_after
      : undefined;
  return {
    access_code_argon2: accessHash,
    pin_argon2: pinHash,
    updated_at: typeof obj.updated_at === 'string' && obj.updated_at ? obj.updated_at : new Date().toISOString(),
    ...(minValidAfter !== undefined ? { min_session_valid_after: minValidAfter } : {}),
    history: Array.isArray(obj.history)
      ? (obj.history as Array<{ type: string; timestamp: string }>)
      : [],
  };
}

function classifySecurityCloudMeta(
  cloudMeta: { ok?: boolean; exists?: boolean; docStatus?: CloudDocumentStatus; data: unknown },
  normalized: CentralSecurityConfig | null
): CloudDocumentStatus {
  if (cloudMeta.ok === false || cloudMeta.docStatus === 'uncheckable') return 'uncheckable';
  if (cloudMeta.docStatus === 'confirmed_missing' || cloudMeta.exists === false) return 'confirmed_missing';
  if (cloudMeta.exists === true) {
    return normalized ? 'readable' : 'exists_unreadable';
  }
  return 'uncheckable';
}

async function initCentralSecurityConfig(): Promise<CentralSecurityConfig | null> {
  let cloudReadFailed = false;
  if (isCloudPersistenceEnabled()) {
    const cloudMeta = await loadCloudJsonWithMeta<CentralSecurityConfig>(CLOUD_SECURITY_KEY);
    const cloudCfg = normalizeCentralSecurityRecord(cloudMeta.data);
    centralSecurityCloudStatus = classifySecurityCloudMeta(cloudMeta, cloudCfg);
    lastSecurityCloudSyncAt = Date.now();
    if (cloudMeta.ok === false) {
      cloudReadFailed = true;
      console.warn(
        '[Security] Transient cloud read error for central security config; skipping bootstrap/overwrite to protect existing Firestore record.'
      );
    } else {
      lastSecurityCloudUpdateTime = cloudMeta.updateTime;
      lastSecurityCloudExists = cloudMeta.exists;
    }
    if (cloudCfg && cloudCfg.access_code_argon2 && cloudCfg.pin_argon2) {
      centralSecurityConfig = cloudCfg;
      try {
        atomicWriteJsonSync(CENTRAL_SECURITY_FILE, cloudCfg);
      } catch {}
      return cloudCfg;
    }
  } else {
    centralSecurityCloudStatus = 'uncheckable';
  }

  try {
    if (fs.existsSync(CENTRAL_SECURITY_FILE)) {
      const parsedLocal = JSON.parse(fs.readFileSync(CENTRAL_SECURITY_FILE, 'utf-8'));
      const data = normalizeCentralSecurityRecord(parsedLocal);
      if (data && data.access_code_argon2 && data.pin_argon2) {
        centralSecurityConfig = data;
        if (isCloudPersistenceEnabled() && !cloudReadFailed && centralSecurityCloudStatus === 'confirmed_missing') {
          const saved = await saveCloudJson(CLOUD_SECURITY_KEY, data, { expectedExists: false });
          if (saved.ok && saved.updateTime) {
            lastSecurityCloudUpdateTime = saved.updateTime;
            lastSecurityCloudExists = true;
          }
        }
        return data;
      }
    }
  } catch (err) {
    console.warn('[Security] Notice reading central security config:', err);
  }

  // Never initialize/overwrite Firestore from ECHOX_BOOTSTRAP_* when a cloud read failed transiently
  if (cloudReadFailed) {
    return centralSecurityConfig;
  }

  const bootstrapAccessHash = readBootstrapHashFromEnv('ECHOX_BOOTSTRAP_ACCESS_HASH');
  const bootstrapPinHash = readBootstrapHashFromEnv('ECHOX_BOOTSTRAP_PIN_HASH');
  if (!bootstrapAccessHash || !bootstrapPinHash) {
    centralSecurityConfig = null;
    return null;
  }

  const config: CentralSecurityConfig = {
    access_code_argon2: bootstrapAccessHash,
    pin_argon2: bootstrapPinHash,
    updated_at: new Date().toISOString(),
    history: [{ type: 'INITIALIZED_FROM_ENV_BOOTSTRAP', timestamp: new Date().toISOString() }],
  };

  await persistCentralSecurityConfig(
    config,
    true,
    isCloudPersistenceEnabled() && centralSecurityCloudStatus === 'confirmed_missing'
      ? { expectedExists: false }
      : undefined
  );
  centralSecurityConfig = config;
  return config;
}

async function syncCentralSecurityIfStale(force = false, maxAgeMs = 3000): Promise<void> {
  if (!centralSecurityConfig) {
    await initCentralSecurityConfig();
    return;
  }
  if (!isCloudPersistenceEnabled()) {
    centralSecurityCloudStatus = 'uncheckable';
    return;
  }
  if (!force && Date.now() - lastSecurityCloudSyncAt < maxAgeMs) return;
  const cloudMeta = await loadCloudJsonWithMeta<CentralSecurityConfig>(CLOUD_SECURITY_KEY);
  const cloudCfg = normalizeCentralSecurityRecord(cloudMeta.data);
  centralSecurityCloudStatus = classifySecurityCloudMeta(cloudMeta, cloudCfg);
  if (cloudMeta.ok === false) {
    return;
  }
  lastSecurityCloudSyncAt = Date.now();
  lastSecurityCloudUpdateTime = cloudMeta.updateTime;
  lastSecurityCloudExists = cloudMeta.exists;
  if (cloudCfg && cloudCfg.access_code_argon2 && cloudCfg.pin_argon2) {
    centralSecurityConfig = cloudCfg;
    try {
      atomicWriteJsonSync(CENTRAL_SECURITY_FILE, cloudCfg);
    } catch {}
  }
}

function parseCookies(req: Request): Record<string, string> {
  const list: Record<string, string> = {};
  const rc = req.headers.cookie;
  if (rc) {
    rc.split(';').forEach(cookie => {
      const parts = cookie.split('=');
      const name = parts[0]?.trim();
      const val = parts.slice(1).join('=').trim();
      if (name) list[name] = decodeURIComponent(val);
    });
  }
  return list;
}

// 3. Legacy unauthenticated createOwnerSession disabled permanently (Zero-Trust Vault Enforcement)
app.post('/api/createOwnerSession', (req: Request, res: Response) => {
  appendSecurityAuditEvent({
    event: 'LEGACY_SESSION_MINT_BLOCKED',
    severity: 'warning',
    actor: 'anonymous',
    ip: getClientIp(req),
    summary: 'تم صد محاولة استدعاء مسار /api/createOwnerSession المعطّل أمنياً.',
  });
  return res.status(403).json({
    success: false,
    error: 'تم إغلاق هذا المسار نهائياً: يلزم اجتياز المصادقة الثنائية عبر رمز الوصول وPIN.',
  });
});

// 3.1 CSRF Token Mint for active authenticated Vault session
app.get('/api/security/csrf', (req: Request, res: Response) => {
  const session = resolveSessionRecord(req);
  if (!session || !isAuthorizedOwnerEmail(session.email) || !session.owner || !session.codeVerified) {
    return res.status(401).json({ success: false, error: 'جلسة غير نشطة.' });
  }
  const csrfToken = issueCsrfToken(session.rawSessionId);
  const maxAge = Math.max(60, Math.floor((session.expiresAt - Date.now()) / 1000));
  res.setHeader('Set-Cookie', [buildCsrfCookie(req, csrfToken, maxAge)]);
  return res.json({ success: true, csrfToken });
});

// 4. owner/me (Route Guard Server Verification)
app.get('/api/owner/me', async (req: Request, res: Response) => {
  await syncCentralSecurityIfStale(true).catch(() => {});
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const session = resolveSessionRecord(req);
  if (!session || !isAuthorizedOwnerEmail(session.email) || !session.owner) {
    return res.status(401).json({ authenticated: false, error: 'جلسة منتهية أو غير مصرح بها.' });
  }

  return res.json({
    authenticated: true,
    email: session.email,
    owner: true,
    codeVerified: !!session.codeVerified,
    expiresAt: session.expiresAt
  });
});

// 5. verifySecurityCode (Verified directly against Argon2id PIN hash)
app.post('/api/security/verifyCode', async (req: Request, res: Response) => {
  try {
    const session = resolveSessionRecord(req);
    if (!session) {
      return res.status(401).json({ error: 'جلسة غير صالحة أو منتهية.' });
    }

    const ip = getClientIp(req);
    const lockState = checkLockout('verifyCode', ip);
    if (lockState.locked) {
      return res.status(429).json({
        error: `تم قفل شيفرة الحماية مؤقتاً لحماية الحساب. يرجى الانتظار ${lockState.remainingSeconds} ثانية.`,
        locked: true,
        remainingSeconds: lockState.remainingSeconds
      });
    }

    if (!centralSecurityConfig) {
      await initCentralSecurityConfig();
    }
    const activeSecCfg = requireCentralSecurityConfig(res);
    if (!activeSecCfg) return;

    const { code } = req.body || {};
    if (!code || String(code).trim().length === 0) {
      return res.status(400).json({ error: 'يرجى إدخال شيفرة الأمان السيادية.' });
    }

    let isMatch = false;
    try {
      isMatch = await argon2.verify(activeSecCfg.pin_argon2, String(code).trim());
    } catch {}

    if (!isMatch) {
      const fail = recordFailedAttempt('verifyCode', ip, 3, 5 * 60 * 1000);
      if (fail.locked) {
        return res.status(429).json({
          error: 'تم تجاوز الحد الأقصى للمحاولات (3 محاولات خاطئة). تم تفعيل القفل الأمني لمدة 5 دقائق.',
          locked: true,
          remainingSeconds: fail.remainingSeconds
        });
      }

      return res.status(403).json({
        error: `شيفرة الأمان غير صحيحة! يتبقى لديك ${fail.attemptsLeft} ${fail.attemptsLeft === 1 ? 'محاولة واحدة' : 'محاولات'}.`,
        attemptsLeft: fail.attemptsLeft
      });
    }

    resetBucket('verifyCode', ip);
    const activeSess = activeSessions.get(session.rawSessionId);
    if (activeSess) {
      activeSess.codeVerified = true;
    } else {
      activeSessions.set(session.rawSessionId, {
        email: session.email,
        owner: true,
        codeVerified: true,
        expiresAt: session.expiresAt,
        ip,
        userAgent: req.headers['user-agent'] || 'Browser',
        createdAt: new Date().toISOString(),
      });
    }

    const issuedAt = Date.now();
    const signedCookie = signSessionId(session.rawSessionId, issuedAt, session.expiresAt, true);
    const csrfToken = issueCsrfToken(session.rawSessionId);
    const maxAgeSec = Math.max(60, Math.floor((session.expiresAt - issuedAt) / 1000));
    res.setHeader('Set-Cookie', [
      buildSessionCookie(req, signedCookie, maxAgeSec),
      buildCsrfCookie(req, csrfToken, maxAgeSec),
    ]);

    return res.json({
      success: true,
      sessionToken: signedCookie,
      csrfToken,
      message: 'تم التحقق من شيفرة الحماية السيادية بنجاح وتم فك قفل لوحة المالك.',
      codeVerified: true
    });

  } catch (err: any) {
    console.error('Error in /api/security/verifyCode:', err);
    return res.status(500).json({ error: 'فشل التحقق من شيفرة الحماية.' });
  }
});

async function verifySensitiveOwnerAuth(
  req: Request,
  res: Response
): Promise<{ ok: boolean; method?: 'master_key' | 'owner_proof' | 'uninitialized_bootstrap' }> {
  const state = getOwnerProtectionEnforcementState();
  const mkToken = String(req.body?.masterKeyProof || req.headers['x-master-key-proof'] || '').trim();
  const ownerProofToken = String(req.body?.ownerProofToken || req.headers['x-owner-proof'] || '').trim();
  const secret = getHmacSecret();

  if (mkToken) {
    const mkRes = await verifyAndConsumeSignedSingleUseToken(mkToken, 'mkproof1', secret);
    if (mkRes.valid) {
      return { ok: true, method: 'master_key' };
    }
    res.status(403).json({
      success: false,
      requiresMasterKeyAuth: true,
      hasActiveMasterKey: state.hasActiveMasterKey,
      error: 'توقيع/إثبات المفتاح الرئيسي غير صالح أو منتهي الصلاحية أو مُستخدم مسبقاً.',
    });
    return { ok: false };
  }

  if (state.hasActiveMasterKey) {
    res.status(403).json({
      success: false,
      requiresMasterKeyAuth: true,
      hasActiveMasterKey: true,
      error: 'تتطلب هذه العملية الحساسة موافقة وتوقيع المفتاح الرئيسي (Master Key — Samsung Galaxy A05). لا تكفي جلسة الإدارة أو الـ PIN.',
    });
    return { ok: false };
  }

  if (state.ownerIdentityInitialized || state.multiDeviceEnforced) {
    if (ownerProofToken) {
      const ownRes = await verifyAndConsumeSignedSingleUseToken(ownerProofToken, 'ownproof1', secret);
      if (ownRes.valid) {
        return { ok: true, method: 'owner_proof' };
      }
    }
    res.status(403).json({
      success: false,
      requiresMasterKeyAuth: true,
      requiresOwnerProof: true,
      hasActiveMasterKey: false,
      error: 'تتطلب هذه العملية الحساسة تحققاً مستقلاً لهوية المالك (بريد الاستعادة / رمز استعادة / عبارة المالك) أو مفتاحاً رئيسياً.',
    });
    return { ok: false };
  }

  return { ok: true, method: 'uninitialized_bootstrap' };
}

async function verifyBiometricSensitiveAction(
  req: Request,
  res: Response,
  actionDescAr: string
): Promise<{ ok: boolean; method?: 'master_key' }> {
  const mkToken = String(req.body?.masterKeyProof || req.headers['x-master-key-proof'] || '').trim();
  const secret = getHmacSecret();
  if (mkToken) {
    const mkRes = await verifyAndConsumeSignedSingleUseToken(mkToken, 'mkproof1', secret);
    if (mkRes.valid) {
      return { ok: true, method: 'master_key' };
    }
    res.status(403).json({
      success: false,
      requiresMasterKeyAuth: true,
      requiresWebAuthnBiometric: true,
      hasActiveMasterKey: hasActiveMasterKey(),
      error: 'توقيع المصادقة الحيوية (WebAuthn) غير صالح أو منتهي أو تم استخدامه مسبقاً.',
    });
    return { ok: false };
  }
  res.status(403).json({
    success: false,
    requiresMasterKeyAuth: true,
    requiresWebAuthnBiometric: true,
    hasActiveMasterKey: hasActiveMasterKey(),
    error: `يتطلب ${actionDescAr} تحققاً حيوياً مباشراً عبر WebAuthn من الجهاز الرئيسي ولا يكتفى بجلسة الإدارة أو الـ PIN.`,
  });
  return { ok: false };
}

// 6. updateSecurityCode (Owner can change their PIN through Argon2id — strictly biometric/WebAuthn gated)
app.post('/api/security/updateCode', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  try {
    await syncOwnerProtectionIfStale(false).catch(() => {});
    const bioAuth = await verifyBiometricSensitiveAction(req, res, 'تغيير رمز PIN');
    if (!bioAuth.ok) return;

    if (!centralSecurityConfig) {
      await initCentralSecurityConfig();
    }
    const activeSecCfg = requireCentralSecurityConfig(res);
    if (!activeSecCfg) return;

    const { currentCode, newCode } = req.body || {};
    if (!currentCode || !newCode || String(newCode).trim().length < 4) {
      return res.status(400).json({ error: 'الشيفرة الجديدة يجب أن تحتوي على 4 خانات على الأقل.' });
    }

    const isCurrentValid = await argon2.verify(activeSecCfg.pin_argon2, String(currentCode).trim());
    if (!isCurrentValid) {
      return res.status(403).json({ error: 'شيفرة الأمان الحالية غير صحيحة.' });
    }

    const snapshot: CentralSecurityConfig = {
      ...centralSecurityConfig!,
      history: [...(centralSecurityConfig!.history || [])],
    };

    const newHash = await argon2.hash(String(newCode).trim(), { type: argon2.argon2id });
    centralSecurityConfig!.pin_argon2 = newHash;
    centralSecurityConfig!.updated_at = new Date().toISOString();
    centralSecurityConfig!.history = [
      { type: 'PIN_CHANGED', timestamp: new Date().toISOString() },
      ...(centralSecurityConfig!.history || [])
    ].slice(0, 10);

    const persistRes = await persistCentralSecurityConfig(centralSecurityConfig!);
    if (!persistRes.ok) {
      centralSecurityConfig = snapshot;
      return res.status(503).json({ success: false, error: persistRes.error || 'تعذر حفظ شيفرة الأمان بشكل دائم على الخادم.' });
    }

    const ip = getClientIp(req);
    await emitSecurityLifecycleEvent({
      event: 'PIN_CHANGED',
      severity: 'warning',
      ip,
      auditSummary: 'تغيير رمز الـ PIN عبر التحقق الحيوي WebAuthn.',
      notifTitle: 'تم تغيير رمز الـ PIN',
      notifBody: `تم تحديث رمز الـ PIN بنجاح بعد مصادقة WebAuthn من العنوان ${ip}.`,
      emailSubject: 'NIAPOLOR Security Alert — Admin PIN Changed',
      emailText: `The Admin PIN was updated after biometric/WebAuthn verification from IP ${ip} at ${new Date().toISOString()}.`,
    }).catch(() => {});

    return res.json({
      success: true,
      message: 'تم تحديث شيفرة الحماية السيادية وتشفيرها وحفظها بنجاح.'
    });

  } catch (err: any) {
    console.error('Error in /api/security/updateCode:', err);
    return res.status(500).json({ error: 'حدث خطأ أثناء تحديث شيفرة الأمان.' });
  }
});

// 7. emergencyLockdown (Panic button: instantly revokes all active sessions)
app.post('/api/security/emergencyLockdown', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  try {
    if (centralSecurityConfig) {
      const snapshot: CentralSecurityConfig = {
        ...centralSecurityConfig,
        history: [...(centralSecurityConfig.history || [])],
      };
      centralSecurityConfig.min_session_valid_after = Date.now() + 1;
      const persistRes = await persistCentralSecurityConfig(centralSecurityConfig);
      if (!persistRes.ok) {
        centralSecurityConfig = snapshot;
        return res.status(503).json({ success: false, error: persistRes.error || 'تعذر حفظ حالة الإغلاق الأمني على الخادم.' });
      }
    }

    const persistentRevoked = await revokeAllPersistentSessions('EMERGENCY_LOCKDOWN');
    const sessionCount = Math.max(activeSessions.size, persistentRevoked);
    activeSessions.clear();

    res.setHeader('Set-Cookie', [
      buildSessionCookie(req, '', 0),
      buildCsrfCookie(req, '', 0),
      buildRefreshCookie(req, '', 0),
    ]);

    appendSecurityAuditEvent({
      event: 'EMERGENCY_LOCKDOWN_EXECUTED',
      severity: 'critical',
      actor: 'owner',
      ip: getClientIp(req),
      summary: `تفعيل الإغلاق الأمني الفوري وإبطال ${sessionCount} جلسة.`,
      meta: { sessionCount },
    });

    console.warn(`[ECHOX_SECURITY_LOCKDOWN] Emergency Lockdown triggered! Revoked ${sessionCount} active sessions.`);
    emitAdminNotification({
      category: 'security',
      severity: 'critical',
      title: '🚨 تفعيل القفل الأمني الفوري',
      body: `تم إنهاء كافة الجلسات النشطة (${sessionCount} جلسة) من غرفة الأمان.`,
      url: '/owner/dashboard',
    });
    await notifyOwnerSecurityEvent({
      eventType: 'EMERGENCY_LOCKDOWN_EXECUTED',
      subject: 'CRITICAL NIAPOLOR Security Alert — Emergency Lockdown Activated',
      text: `Emergency Lockdown was activated from IP ${getClientIp(req)}, revoking ${sessionCount} active session(s) at ${new Date().toISOString()}.`,
    }).catch(() => {});

    return res.json({
      success: true,
      message: `تم تنفيذ القفل الأمني الفوري وإلغاء جميع الجلسات النشطة (${sessionCount} جلسة).`
    });

  } catch (err: any) {
    console.error('Error in emergencyLockdown:', err);
    return res.status(500).json({ error: 'تعذر تنفيذ القفل الأمني.' });
  }
});

// 8. securityStatus (Minimized public response; omits default code flags)
app.get('/api/security/status', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = getClientIp(req);
  const lockState = checkLockout('verifyCode', ip);

  return res.json({
    activeLayers: 4,
    locked: lockState.locked,
    remainingSeconds: lockState.remainingSeconds,
    attemptsLeft: Math.max(0, 3 - lockState.attempts),
    encryptionAlgorithm: 'Argon2id + HMAC-SHA256'
  });
});

// 9. owner/logout (Persists session revocation across both Node RAM and stateless v2 tokens)
app.post('/api/owner/logout', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const token = extractSessionTokenFromReq(req);
  const parsed = token ? verifySignedSessionDetailed(token) : null;

  if (parsed) {
    const reqOrigin = (req.headers.origin as string) || '';
    const hostHeader = req.get('host') || '';
    if (reqOrigin && !isAllowedOrigin(reqOrigin)) {
      try {
        if (new URL(reqOrigin).host !== hostHeader) {
          return res.status(403).json({ success: false, error: 'مصدر طلب غير مصرح به.' });
        }
      } catch {
        return res.status(403).json({ success: false, error: 'مصدر طلب غير مصرح به.' });
      }
    }
    const csrfHeader = String(req.headers['x-csrf-token'] || '');
    if (!verifyCsrfToken(csrfHeader, parsed.sessionId)) {
      appendSecurityAuditEvent({
        event: 'LOGOUT_CSRF_REJECTED',
        severity: 'warning',
        actor: 'anonymous',
        ip,
        summary: 'رفض طلب تسجيل خروج لغياب رمز CSRF الصالح.',
      });
      return res.status(403).json({ success: false, error: 'رمز الحماية CSRF مطلوب لتسجيل الخروج.' });
    }
    activeSessions.delete(parsed.sessionId);
    await revokeSessionId(parsed.sessionId, parsed.expiresAt);
    await emitSecurityLifecycleEvent({
      event: 'SESSION_REVOKED',
      severity: 'info',
      ip,
      auditSummary: 'تسجيل خروج صريح وإبطال الجلسة دائماً.',
      notifTitle: 'تسجيل خروج وإبطال جلسة المالك',
      notifBody: 'تم إنهاء جلسة الإدارة الحالية وإبطال رمزها بنجاح.',
      emailSubject: 'NIAPOLOR Security Notice — Owner Session Signed Out',
      emailText: `Owner session (${parsed.sessionId.slice(0, 10)}) signed out and was revoked from IP ${ip} at ${new Date().toISOString()}.`,
      meta: { sessionPrefix: parsed.sessionId.slice(0, 10) },
    }).catch(() => {});
  }

  res.setHeader('Set-Cookie', [
    buildSessionCookie(req, '', 0),
    buildCsrfCookie(req, '', 0),
    buildRefreshCookie(req, '', 0),
  ]);
  return res.json({ success: true, message: 'تم إنهاء جلسة المالك وإبطالها دائماً بنجاح.' });
});

// ==========================================
// 📱 OS-LEVEL PHONE LOCK (LEGACY COMPAT APIS)
// ==========================================
const OWNER_LOCK_FILE = getDataFilePath('owner_lock_config.json');
const CLOUD_OWNER_LOCK_KEY = 'echox:owner_lock_config';

interface OwnerLockConfigData {
  lock_type: 'pattern' | 'pin';
  lock_hash: string;
  code_hash?: string;
  updated_at: string;
  failed_attempts: Array<{ timestamp: string; type: string }>;
}

function loadOwnerLockConfig(): OwnerLockConfigData | null {
  try {
    if (fs.existsSync(OWNER_LOCK_FILE)) {
      const content = fs.readFileSync(OWNER_LOCK_FILE, 'utf-8');
      const data = JSON.parse(content);
      if (data && (data.lock_hash || data.code_hash)) {
        return data;
      }
    }
  } catch (err) {
    console.warn('[LockConfig] Error reading lock config file:', err);
  }
  return null;
}

let ownerLockConfig = loadOwnerLockConfig();

async function hydrateOwnerLockConfigFromCloud(): Promise<void> {
  if (!isCloudPersistenceEnabled()) return;
  try {
    const cloudData = await loadCloudJson<OwnerLockConfigData>(CLOUD_OWNER_LOCK_KEY);
    if (cloudData && (cloudData.lock_hash || cloudData.code_hash)) {
      ownerLockConfig = cloudData;
      try {
        atomicWriteJsonSync(OWNER_LOCK_FILE, cloudData);
      } catch {}
    } else if (ownerLockConfig && (ownerLockConfig.lock_hash || ownerLockConfig.code_hash)) {
      await saveCloudJson(CLOUD_OWNER_LOCK_KEY, ownerLockConfig);
    }
  } catch (err) {
    console.warn('[LockConfig] Cloud hydration notice:', err);
  }
}

// 1. GET /api/security/ownerLockConfig
app.get('/api/security/ownerLockConfig', (req: Request, res: Response) => {
  if (!ownerLockConfig) {
    ownerLockConfig = loadOwnerLockConfig();
  }
  const ip = getClientIp(req);
  const lockState = checkLockout('osLock', ip);

  if (!ownerLockConfig || (!ownerLockConfig.lock_hash && !ownerLockConfig.code_hash)) {
    return res.json({
      configured: false,
      lock_type: 'pin',
      lock_hash: '',
      code_hash: '',
      failed_attempts: [],
      lockedOut: lockState.locked,
      remainingSeconds: lockState.remainingSeconds,
      consecutiveFailures: lockState.attempts
    });
  }

  return res.json({
    configured: true,
    lock_type: ownerLockConfig.lock_type || 'pin',
    lock_hash: '',
    code_hash: '',
    failed_attempts: ownerLockConfig.failed_attempts || [],
    lockedOut: lockState.locked,
    remainingSeconds: lockState.remainingSeconds,
    consecutiveFailures: lockState.attempts
  });
});

// 2. POST /api/security/saveLockConfig (Admin authenticated)
app.post('/api/security/saveLockConfig', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  try {
    const { lock_type = 'pattern', lock_hash, code_hash } = req.body || {};
    const finalHash = lock_hash || code_hash;

    if (!finalHash || typeof finalHash !== 'string' || finalHash.trim().length === 0) {
      return res.status(400).json({ error: 'الرمز المشفر (Hash) مطلوب.' });
    }

    const previous = ownerLockConfig;
    const currentAttempts = ownerLockConfig?.failed_attempts || [];
    const newConfig: OwnerLockConfigData = {
      lock_type: lock_type === 'pin' ? 'pin' : 'pattern',
      lock_hash: finalHash.trim(),
      code_hash: finalHash.trim(),
      updated_at: new Date().toISOString(),
      failed_attempts: currentAttempts.slice(0, 5)
    };

    const persistRes = await savePersistentJson(CLOUD_OWNER_LOCK_KEY, OWNER_LOCK_FILE, newConfig);
    if (!persistRes.ok) {
      ownerLockConfig = previous;
      return res.status(503).json({
        success: false,
        error: persistRes.error || 'تعذر حفظ إعدادات القفل بشكل دائم على الخادم.',
      });
    }
    ownerLockConfig = newConfig;

    return res.json({
      success: true,
      message: 'تم حفظ إعدادات قفل الهاتف المشفرة بشكل دائم بنجاح.',
      config: { ...newConfig, lock_hash: '', code_hash: '' }
    });
  } catch (err: any) {
    console.error('Error saving lock config:', err);
    return res.status(500).json({ error: 'فشل حفظ إعدادات القفل.' });
  }
});

// 3. POST /api/security/verifyLockHash — permanently disabled in favor of Vault Argon2id gate
app.post('/api/security/verifyLockHash', (req: Request, res: Response) => {
  appendSecurityAuditEvent({
    event: 'LEGACY_LOCK_ENDPOINT_BLOCKED',
    severity: 'warning',
    actor: 'anonymous',
    ip: getClientIp(req),
    summary: 'تم حظر محاولة استخدام نقطة verifyLockHash المحلية القديمة.',
  });
  return res.status(403).json({
    success: false,
    error: 'تم تعطيل مسار القفل المحلي القديم؛ المصادقة تمر حصرياً عبر بوابة Vault.',
  });
});

// 4. POST /api/security/logFailedAttempt — permanently disabled to prevent unauthenticated state pollution
app.post('/api/security/logFailedAttempt', (req: Request, res: Response) => {
  appendSecurityAuditEvent({
    event: 'LEGACY_LOCK_ENDPOINT_BLOCKED',
    severity: 'warning',
    actor: 'anonymous',
    ip: getClientIp(req),
    summary: 'تم حظر محاولة استخدام نقطة logFailedAttempt غير المصرح بها.',
  });
  return res.status(403).json({
    success: false,
    error: 'تم تعطيل هذا المسار؛ تُسجل محاولات الفشل حصرياً داخل الخادم.',
  });
});

// 5. POST /api/security/resetLockConfig (Admin authenticated)
app.post('/api/security/resetLockConfig', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  try {
    const delRes = await deletePersistentJson(CLOUD_OWNER_LOCK_KEY, OWNER_LOCK_FILE);
    if (!delRes.ok) {
      return res.status(503).json({ success: false, error: delRes.error || 'تعذر حذف إعدادات القفل من الخادم.' });
    }
    ownerLockConfig = null;
    resetBucket('osLock', getClientIp(req));

    return res.json({
      success: true,
      message: 'تم مسح رمز القفل وإعادة تعيين النظام.'
    });
  } catch {
    return res.status(500).json({ error: 'فشل إعادة التعيين.' });
  }
});

// 6. POST /api/security/logoutAllDevices (Admin authenticated)
app.post('/api/security/logoutAllDevices', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  if (centralSecurityConfig) {
    const snapshot: CentralSecurityConfig = {
      ...centralSecurityConfig,
      history: [...(centralSecurityConfig.history || [])],
    };
    centralSecurityConfig.min_session_valid_after = Date.now() + 1;
    const persistRes = await persistCentralSecurityConfig(centralSecurityConfig);
    if (!persistRes.ok) {
      centralSecurityConfig = snapshot;
      return res.status(503).json({ success: false, error: persistRes.error || 'تعذر حفظ إنهاء الجلسات على الخادم.' });
    }
  }
  const persistentRevoked = await revokeAllPersistentSessions('LOGOUT_ALL_DEVICES');
  const count = Math.max(activeSessions.size, persistentRevoked);
  activeSessions.clear();
  const ip = getClientIp(req);
  await emitSecurityLifecycleEvent({
    event: 'SESSION_REVOKED',
    severity: 'warning',
    ip,
    auditSummary: `إبطال جميع الجلسات النشطة على كل الأجهزة (${count} جلسة).`,
    notifTitle: 'تم إبطال جميع جلسات المالك',
    notifBody: `تم إنهاء ${count} جلسة نشطة على كافة الأجهزة.`,
    emailSubject: 'NIAPOLOR Security Alert — All Admin Sessions Signed Out',
    emailText: `All active admin sessions (${count}) were terminated from IP ${ip} at ${new Date().toISOString()}.`,
    meta: { revokedCount: count },
  }).catch(() => {});
  res.setHeader('Set-Cookie', [
    buildSessionCookie(req, '', 0),
    buildCsrfCookie(req, '', 0),
    buildRefreshCookie(req, '', 0),
  ]);
  return res.json({
    success: true,
    message: `تم تسجيل الخروج بنجاح من جميع الأجهزة النشطة (${count} جلسة).`
  });
});

// ==========================================
// 🛡️ ARGON2ID ACCESS CODE & PIN ENDPOINTS
// ==========================================

const USED_GATE_NONCES_FILE = getDataFilePath('used_gate_nonces.json');
const CLOUD_USED_GATE_NONCES_KEY = 'echox:security_used_gate_nonces';
const usedGateNonces = new Map<string, number>();

function pruneUsedGateNonces(): void {
  const now = Date.now();
  usedGateNonces.forEach((exp, nonce) => {
    if (!Number.isFinite(exp) || exp <= now) {
      usedGateNonces.delete(nonce);
    }
  });
}

function loadUsedGateNoncesSync(): void {
  try {
    if (fs.existsSync(USED_GATE_NONCES_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(USED_GATE_NONCES_FILE, 'utf-8')) as Record<string, number>;
      if (parsed && typeof parsed === 'object') {
        const now = Date.now();
        Object.entries(parsed).forEach(([nonce, exp]) => {
          if (typeof exp === 'number' && exp > now) {
            usedGateNonces.set(nonce, exp);
          }
        });
      }
    }
  } catch {}
}

loadUsedGateNoncesSync();

async function persistUsedGateNonce(nonce: string, expiresAt: number): Promise<void> {
  pruneUsedGateNonces();
  usedGateNonces.set(nonce, expiresAt);
  const obj: Record<string, number> = {};
  usedGateNonces.forEach((exp, n) => {
    obj[n] = exp;
  });
  try {
    atomicWriteJsonSync(USED_GATE_NONCES_FILE, obj);
  } catch {}
  if (isCloudPersistenceEnabled()) {
    await saveCloudJson(CLOUD_USED_GATE_NONCES_KEY, obj).catch(() => {});
  }
}

async function hydrateUsedGateNoncesFromCloud(): Promise<void> {
  if (!isCloudPersistenceEnabled()) return;
  try {
    const remote = await loadCloudJson<Record<string, number>>(CLOUD_USED_GATE_NONCES_KEY);
    if (remote && typeof remote === 'object') {
      const now = Date.now();
      Object.entries(remote).forEach(([nonce, exp]) => {
        if (typeof exp === 'number' && exp > now) {
          usedGateNonces.set(nonce, exp);
        }
      });
    }
  } catch {}
}

function createVaultGateToken(): string {
  const exp = Date.now() + 3 * 60 * 1000;
  const nonce = crypto.randomBytes(16).toString('hex');
  const payload = `gate1.${exp}.${nonce}`;
  const sig = crypto.createHmac('sha256', getHmacSecret()).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifyVaultGateToken(token: unknown): { valid: boolean; nonce?: string; exp?: number } {
  const secret = getValidatedHmacSecret();
  if (!secret || !token || typeof token !== 'string') return { valid: false };
  const parts = token.trim().split('.');
  if (parts.length !== 4 || parts[0] !== 'gate1') return { valid: false };
  const [ver, expStr, nonce, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp <= Date.now() || !/^[a-f0-9]{16,64}$/i.test(nonce)) {
    return { valid: false };
  }
  const payload = `${ver}.${expStr}.${nonce}`;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return { valid: false };
  }
  pruneUsedGateNonces();
  if (usedGateNonces.has(nonce)) {
    return { valid: false };
  }
  return { valid: true, nonce, exp };
}

function verifyReauthSessionToken(token: unknown): { valid: boolean; sessionId?: string; expiresAt?: number } {
  const secret = getValidatedHmacSecret();
  if (!secret || !token || typeof token !== 'string') return { valid: false };
  const parts = token.trim().split('.');
  if (parts.length !== 6 || parts[0] !== 'v2') return { valid: false };
  const [ver, sessionId, iatStr, expStr, cvStr, hmac] = parts;
  if (cvStr !== '1') return { valid: false };
  const payload = `${ver}.${sessionId}.${iatStr}.${expStr}.${cvStr}`;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  if (hmac.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(hmac), Buffer.from(expected))) {
    return { valid: false };
  }
  const issuedAt = Number(iatStr);
  const expiresAt = Number(expStr);
  // Allow re-unlock for recently expired sessions (up to 2 hours past expiry) if not revoked
  if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt) || Date.now() > expiresAt + 2 * 60 * 60 * 1000) {
    return { valid: false };
  }
  const minValidAfter = centralSecurityConfig?.min_session_valid_after || 0;
  if (issuedAt < minValidAfter || isSessionRevoked(sessionId)) {
    return { valid: false };
  }
  return { valid: true, sessionId, expiresAt };
}

// 1. Verify Secret Access Code (invoked silently from search bar; NEVER grants admin permissions)
app.post('/api/security/verifyAccessCode', async (req: Request, res: Response) => {
  try {
    const ip = getClientIp(req);
    const globalLock = checkGlobalAuthLockout('accessCode');
    if (globalLock.locked) {
      return res.status(429).json({
        success: false,
        lockedOut: true,
        remainingSeconds: globalLock.remainingSeconds,
        error: `تم تجميد بوابة رمز الوصول مؤقتاً لحماية النظام، يرجى الانتظار ${globalLock.remainingSeconds} ثانية.`,
      });
    }
    const lockState = checkLockout('accessCode', ip);
    if (lockState.locked) {
      return res.status(429).json({
        success: false,
        lockedOut: true,
        remainingSeconds: lockState.remainingSeconds,
        error: `تم تجميد محاولات رمز الوصول، يرجى الانتظار ${lockState.remainingSeconds} ثانية.`
      });
    }

    await syncCentralSecurityIfStale(true);
    const activeSecCfg = requireCentralSecurityConfig(res);
    if (!activeSecCfg) return;

    const { code } = req.body || {};
    if (!code || typeof code !== 'string') {
      return res.status(400).json({ success: false, error: 'رمز الوصول مطلوب.' });
    }

    const trimmed = code.trim();
    if (trimmed.length < 3) {
      return res.status(400).json({ success: false, error: 'رمز الوصول قصير جداً.' });
    }

    let isMatch = false;
    try {
      isMatch = await argon2.verify(activeSecCfg.access_code_argon2, trimmed);
    } catch (e) {
      console.warn('Argon2 verify access code error:', e);
    }

    if (isMatch) {
      resetBucket('accessCode', ip);
      await syncOwnerProtectionIfStale(true).catch(() => {});
      const webauthnLoginAvailable = hasActiveMasterKey();
      appendSecurityAuditEvent({
        event: 'ACCESS_CODE_VERIFIED',
        severity: 'info',
        actor: 'vault_gate',
        ip,
        summary: 'تحقق ناجح من رمز الوصول السري عبر Argon2id (الخطوة 1 فقط — لا يمنح جلسة إدارة).',
        meta: { webauthnLoginAvailable },
      });
      return res.json({
        success: true,
        gateToken: createVaultGateToken(),
        webauthnLoginAvailable,
        message: 'تم التحقق من رمز الوصول بنجاح.'
      });
    }

    const fail = recordTieredAuthFailedAttempt('accessCode', ip);
    const gFail = recordGlobalFailedAuth('accessCode', 25, 15 * 60 * 1000, 15 * 60 * 1000);
    await syncRateLimitsNow();

    if (fail.locked || gFail.locked) {
      const waitSec = Math.max(fail.remainingSeconds, gFail.remainingSeconds);
      const durationLabel = fail.locked ? fail.tierDurationLabelAr : `${waitSec} ثانية`;
      const reasonAr = fail.locked
        ? `تم حظر عنوان IP (${ip}) لمدة ${durationLabel} بسبب ${fail.totalFailedAttempts} محاولات دخول فاشلة على بوابة رمز الوصول.`
        : `تجميد عام لبوابة رمز الوصول لمدة ${waitSec} ثانية بعد محاولات فاشلة متكررة.`;
      appendSecurityAuditEvent({
        event: 'ACCESS_CODE_LOCKOUT',
        severity: 'critical',
        actor: 'vault_gate',
        ip,
        summary: reasonAr,
        meta: {
          blockedIp: ip,
          endpoint: '/api/security/verifyAccessCode',
          totalFailedAttempts: fail.totalFailedAttempts,
          tierLevel: fail.tierLevel,
          tierDuration: durationLabel,
          remainingSeconds: waitSec,
          globalLock: gFail.locked,
          reason: reasonAr,
        },
      });
      emitSecurityAlertRateLimited(`lock_access_${ip}`, {
        severity: 'critical',
        title: `🚨 تم حظر عنوان IP بسبب ${fail.totalFailedAttempts} محاولات دخول فاشلة`,
        body: reasonAr,
        url: '/owner/dashboard',
        meta: { ip, type: 'access_code_lockout', tierLevel: fail.tierLevel, totalFailedAttempts: fail.totalFailedAttempts },
      });
      await notifyOwnerSecurityEvent({
        eventType: 'FAILED_LOGIN_ACCESS_CODE_LOCKOUT',
        subject: `تنبيه أمني NIAPOLOR: تم حظر عنوان IP بسبب ${fail.totalFailedAttempts} محاولات دخول فاشلة`,
        text: `${reasonAr}\n\nEndpoint: /api/security/verifyAccessCode\nBlocked IP: ${ip}\nFailed Attempts: ${fail.totalFailedAttempts}\nLockout Tier: ${fail.tierLevel || 'global'}\nBlock Duration: ${durationLabel} (${waitSec}s)\nTime (UTC): ${new Date().toISOString()}\n\nملاحظة: يمكن للمالك الشرعي تجاوز الحظر فوراً عبر تسجيل الدخول بالبصمة (Passkey / WebAuthn).`,
      }).catch(() => {});
      return res.status(429).json({
        success: false,
        lockedOut: true,
        remainingSeconds: waitSec,
        tierLevel: fail.tierLevel || undefined,
        passkeyBypassAvailable: hasActiveMasterKey(),
        error: `تجاوزت عدد المحاولات المسموح به (${fail.totalFailedAttempts}). تم حظر عنوان IP لمدة ${durationLabel}.`
      });
    }

    if (trimmed.startsWith('#') || fail.attemptsLeft <= 2) {
      appendSecurityAuditEvent({
        event: 'ACCESS_CODE_FAILED',
        severity: 'warning',
        actor: 'vault_gate',
        ip,
        summary: `محاولة فاشلة لإدخال رمز الوصول (المتبقي ${fail.attemptsLeft}).`,
        meta: { attemptsLeft: fail.attemptsLeft },
      });
      emitSecurityAlertRateLimited(
        `warn_access_${ip}`,
        {
          severity: 'warning',
          title: '⚠️ محاولة فاشلة للدخول عبر رمز الوصول',
          body: `محاولة إدخال رمز وصول غير صحيح من IP: ${ip} (المتبقي ${fail.attemptsLeft}).`,
          url: '/owner/dashboard',
          meta: { ip, attemptsLeft: fail.attemptsLeft },
        },
        15000
      );
      if (fail.attemptsLeft <= 1) {
        await notifyOwnerSecurityEvent({
          eventType: 'FAILED_LOGIN',
          subject: 'NIAPOLOR Security Alert — Failed Access Code Attempt',
          text: `Failed secret access code attempt from IP ${ip} (${fail.attemptsLeft} attempt left) at ${new Date().toISOString()}.`,
        }).catch(() => {});
      }
    }

    return res.status(401).json({
      success: false,
      lockedOut: false,
      remainingSeconds: 0,
      attemptsLeft: fail.attemptsLeft,
      error: 'رمز الوصول غير صحيح.'
    });

  } catch (err: any) {
    console.error('Error in /api/security/verifyAccessCode:', err);
    return res.status(500).json({ error: 'خطأ في معالجة فحص رمز الوصول.' });
  }
});

// 1B. STEP 2 AUTOMATIC WEBAUTHN AUTHENTICATION (immediately after Step 1 Access Code)
app.post('/api/security/webauthn-login/options', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const ip = getClientIp(req);
    const rate = checkSlidingWindowLimit('webauthnLoginOpts', ip, 30, 5 * 60 * 1000);
    if (!rate.allowed) {
      return res.status(429).json({
        success: false,
        error: `محاولات كثيرة، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.`,
      });
    }

    await syncCentralSecurityIfStale(false).catch(() => {});
    await syncOwnerProtectionIfStale(true).catch(() => {});

    const { gateToken, reauthToken } = req.body || {};
    const gateCheck = verifyVaultGateToken(gateToken);
    const reauthCheck = !gateCheck.valid ? verifyReauthSessionToken(reauthToken) : { valid: false };
    const ipCurrentlyLocked =
      checkLockout('accessCode', ip).locked ||
      checkLockout('pin', ip).locked ||
      checkGlobalAuthLockout('accessCode').locked ||
      checkGlobalAuthLockout('pin').locked;
    const allowPasskeyLockoutBypass = ipCurrentlyLocked && hasActiveMasterKey();
    if (!gateCheck.valid && !reauthCheck.valid && !allowPasskeyLockoutBypass) {
      return res.status(403).json({
        success: false,
        error: 'رمز عبور البوابة السرية (gateToken) مفقود أو منتهي الصلاحية.',
      });
    }

    const opts = await createWebAuthnLoginOptions({ rpId: getEffectiveRpId(req) });
    if (!opts.available || !opts.challengeId || !opts.options) {
      return res.json({
        success: true,
        available: false,
        reason: opts.reason || 'NO_ACTIVE_PRIMARY_DEVICE',
      });
    }

    return res.json({
      success: true,
      available: true,
      challengeId: opts.challengeId,
      expiresAt: opts.expiresAt,
      publicKey: opts.options,
    });
  } catch (err: any) {
    console.error('Error in /api/security/webauthn-login/options:', err);
    return res.status(500).json({ success: false, error: 'تعذر تجهيز تحدي الدخول عبر WebAuthn.' });
  }
});

app.post('/api/security/webauthn-login/verify', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const ip = getClientIp(req);
    const wasAccessCodeLocked = checkLockout('accessCode', ip).locked;
    const wasPinLocked = checkLockout('pin', ip).locked;
    const wasWebAuthnLocked = checkLockout('webauthnLogin', ip).locked;
    const wasGlobalLocked =
      checkGlobalAuthLockout('accessCode').locked || checkGlobalAuthLockout('pin').locked;
    const wasIpOrGateLocked =
      wasAccessCodeLocked || wasPinLocked || wasWebAuthnLocked || wasGlobalLocked;

    await syncCentralSecurityIfStale(true);
    await syncOwnerProtectionIfStale(true).catch(() => {});

    const { gateToken, reauthToken, challengeId, assertion } = req.body || {};
    const gateCheck = verifyVaultGateToken(gateToken);
    const reauthCheck = !gateCheck.valid ? verifyReauthSessionToken(reauthToken) : { valid: false };
    // Golden Bypass: when the owner's IP is currently rate-limited, allow cryptographic WebAuthn Passkey verification without a prior gateToken
    const allowPasskeyLockoutBypass = wasIpOrGateLocked && hasActiveMasterKey();
    if (!gateCheck.valid && !reauthCheck.valid && !allowPasskeyLockoutBypass) {
      appendSecurityAuditEvent({
        event: 'WEBAUTHN_VERIFY_MISSING_GATE_TOKEN',
        severity: 'warning',
        actor: 'vault_gate',
        ip,
        summary: 'رفض محاولة التحقق عبر WebAuthn لغياب أو انتهاء رمز العبور (gateToken).',
      });
      return res.status(403).json({
        success: false,
        error: 'رمز عبور البوابة السرية مفقود أو منتهي أو مُستخدم مسبقاً.',
      });
    }

    const ver = await verifyWebAuthnLoginAssertion({
      challengeId: String(challengeId || ''),
      credentialId: String(assertion?.id || assertion?.rawId || ''),
      authenticatorData: String(assertion?.authenticatorData || ''),
      clientDataJSON: String(assertion?.clientDataJSON || ''),
      signature: String(assertion?.signature || ''),
      allowedOrigins: getAllowedWebAuthnOrigins(req),
      ip,
    });

    const hmacSecret = getHmacSecret();
    const cookies = parseCookies(req);
    const rawDeviceToken = cookies[TRUSTED_DEVICE_COOKIE_NAME] || '';
    const deviceCheck = verifyTrustedDeviceToken(rawDeviceToken, hmacSecret);
    const userAgent = String(req.headers['user-agent'] || 'Browser');

    if (!ver.ok || !ver.keyRec) {
      const fail = recordFailedAttempt('webauthnLogin', ip, 5, 30000);
      await assessOwnerAuthRisk({
        authMethod: 'webauthn',
        trustedDevice: deviceCheck.valid,
        userAgent,
        ip,
        recentFailedAttemptsCount: checkLockout('webauthnLogin', ip).attempts || Math.max(1, 5 - fail.attemptsLeft),
        suspiciousFlags: ver.suspiciousFlag ? [ver.suspiciousFlag] : ['WEBAUTHN_LOGIN_FAILED'],
      }).catch(() => {});
      return res.status(ver.statusCode || 403).json({
        success: false,
        fallbackToPin: true,
        attemptsLeft: fail.attemptsLeft,
        error: ver.error || 'فشل التحقق عبر WebAuthn.',
      });
    }

    // Golden Bypass: verified physical Passkey proves legitimate owner -> clear all IP lockout buckets
    resetBucket('webauthnLogin', ip);
    resetBucket('pin', ip);
    resetBucket('accessCode', ip);
    if (wasIpOrGateLocked) {
      appendSecurityAuditEvent({
        event: 'WEBAUTHN_RATE_LIMIT_BYPASS',
        severity: 'info',
        actor: ver.keyRec.label || 'owner_passkey',
        ip,
        summary: `تجاوز المالك حظر عنوان IP (${ip}) بنجاح عبر مفتاح Passkey / WebAuthn وتم مسح الحظر لهذه الجلسة.`,
        meta: {
          bypassedAccessCodeLock: wasAccessCodeLocked,
          bypassedPinLock: wasPinLocked,
          bypassedWebAuthnLock: wasWebAuthnLocked,
          bypassedGlobalLock: wasGlobalLocked,
        },
      });
      await syncRateLimitsNow();
    }

    // Consume single-use gateToken or revoke reauth session ONLY AFTER full cryptographic success
    if (gateCheck.valid && gateCheck.nonce && gateCheck.exp) {
      await persistUsedGateNonce(gateCheck.nonce, gateCheck.exp);
    } else if (reauthCheck.valid && reauthCheck.sessionId) {
      activeSessions.delete(reauthCheck.sessionId);
      await revokeSessionId(reauthCheck.sessionId, reauthCheck.expiresAt || Date.now() + 3600_000).catch(() => {});
    }

    const riskAssessment = await assessOwnerAuthRisk({
      authMethod: 'webauthn',
      trustedDevice: deviceCheck.valid,
      userAgent,
      ip,
    });

    if (deviceCheck.valid && deviceCheck.deviceId) {
      await touchTrustedDeviceAccess(deviceCheck.deviceId, ip);
    }

    const rawSessionId = `admin_${crypto.randomBytes(32).toString('hex')}`;
    const issuedAt = Date.now();
    const accessExpiresAt = issuedAt + ACCESS_TOKEN_TTL_MS;
    const refreshExpiresAt = issuedAt + REFRESH_SESSION_TTL_MS;
    const effectiveEmail = getLockedOwnerEmail() || OWNER_EMAIL;

    activeSessions.set(rawSessionId, {
      email: effectiveEmail,
      owner: true,
      codeVerified: true,
      expiresAt: accessExpiresAt,
      ip,
      userAgent,
      createdAt: new Date(issuedAt).toISOString(),
    });

    const { refreshToken } = await createPersistentAdminSession({
      sessionId: rawSessionId,
      deviceId: deviceCheck.valid ? deviceCheck.deviceId : undefined,
      ip,
      userAgent,
      expiresAt: refreshExpiresAt,
      hmacSecret,
      authMethod: 'webauthn',
      riskLevel: riskAssessment.level,
    });

    const signedCookie = signSessionId(rawSessionId, issuedAt, accessExpiresAt, true);
    const csrfToken = issueCsrfToken(rawSessionId);
    res.setHeader('Set-Cookie', [
      buildSessionCookie(req, signedCookie, ACCESS_TOKEN_TTL_SECONDS),
      buildCsrfCookie(req, csrfToken, REFRESH_SESSION_TTL_SECONDS),
      buildRefreshCookie(req, refreshToken, REFRESH_SESSION_TTL_SECONDS),
    ]);

    await emitSecurityLifecycleEvent({
      event: 'WEBAUTHN_AUTH_SUCCESS',
      severity: 'info',
      ip,
      actor: effectiveEmail,
      auditSummary: `دخول تلقائي فوري عبر WebAuthn (${ver.keyRec.label}) بدون طلب PIN [Risk:${riskAssessment.level}/${riskAssessment.score}].`,
      notifTitle: 'دخول مالك موثق عبر WebAuthn',
      notifBody: `تم تسجيل الدخول الفوري لمركز التحكم باستخدام المفتاح "${ver.keyRec.label}" (مستوى المخاطر: ${riskAssessment.level}).`,
      emailSubject: 'NIAPOLOR Security Notice — Owner Logged In via WebAuthn',
      emailText: `Owner authenticated directly into NIAPOLOR Control Room via WebAuthn (${ver.keyRec.label}) without PIN prompt.\nRisk Score: ${riskAssessment.score}/100 (${riskAssessment.level})\nIP: ${ip}\nTime: ${new Date(issuedAt).toISOString()}`,
      meta: {
        keyId: ver.keyRec.keyId,
        riskScore: riskAssessment.score,
        riskLevel: riskAssessment.level,
      },
    }).catch(() => {});

    return res.json({
      success: true,
      authMethod: 'webauthn',
      skipPinRequired: true,
      sessionId: rawSessionId,
      sessionToken: signedCookie,
      csrfToken,
      accessExpiresAt,
      trustedDeviceId: deviceCheck.valid ? deviceCheck.deviceId : undefined,
      riskAssessment,
      message: 'تم التحقق الفوري عبر البصمة/المفتاح الرئيسي والدخول إلى مركز التحكم.',
    });
  } catch (err: any) {
    console.error('Error in /api/security/webauthn-login/verify:', err);
    return res.status(500).json({ success: false, error: 'حدث خطأ أثناء التحقق من WebAuthn.' });
  }
});

// 2. Verify PIN with Argon2id (Step 3B fallback — requires cryptographic single-use gateToken or valid reauthToken)
app.post('/api/security/verifyPin', async (req: Request, res: Response) => {
  try {
    const ip = getClientIp(req);
    const globalLock = checkGlobalAuthLockout('pin');
    if (globalLock.locked) {
      return res.status(429).json({
        success: false,
        lockedOut: true,
        remainingSeconds: globalLock.remainingSeconds,
        error: `تم تجميد بوابة PIN مؤقتاً لحماية النظام، يرجى الانتظار ${globalLock.remainingSeconds} ثانية.`,
      });
    }
    const lockState = checkLockout('pin', ip);
    if (lockState.locked) {
      return res.status(429).json({
        success: false,
        lockedOut: true,
        remainingSeconds: lockState.remainingSeconds,
        error: `تم تجميد محاولات PIN، يرجى الانتظار ${lockState.remainingSeconds} ثانية.`
      });
    }

    await syncCentralSecurityIfStale(true);

    const { pin, gateToken, reauthToken, webauthnFallbackUsed, webauthnFallbackReason } = req.body || {};
    const gateCheck = verifyVaultGateToken(gateToken);
    const reauthCheck = !gateCheck.valid ? verifyReauthSessionToken(reauthToken) : { valid: false };

    if (!gateCheck.valid && !reauthCheck.valid) {
      const gateRate = checkSlidingWindowLimit('pinGateViolation', ip, 15, 5 * 60 * 1000);
      appendSecurityAuditEvent({
        event: 'PIN_VERIFY_MISSING_OR_INVALID_GATE_TOKEN',
        severity: 'warning',
        actor: 'vault_gate',
        ip,
        summary: 'رفض محاولة التحقق من PIN لغياب أو انتهاء أو إعادة استخدام رمز العبور (gateToken).',
      });
      if (!gateRate.allowed) {
        return res.status(429).json({
          success: false,
          lockedOut: true,
          remainingSeconds: gateRate.retryAfterSeconds,
          error: `محاولات غير مصرح بها متكررة، يرجى الانتظار ${gateRate.retryAfterSeconds} ثانية.`,
        });
      }
      return res.status(403).json({
        success: false,
        error: 'رمز عبور البوابة السرية مفقود أو منتهي الصلاحية أو مُستخدم مسبقاً. يرجى فتح المدخل عبر الشيفرة السرية أولاً.',
      });
    }

    const activeSecCfg = requireCentralSecurityConfig(res);
    if (!activeSecCfg) return;

    if (!pin || typeof pin !== 'string') {
      return res.status(400).json({ success: false, error: 'رمز PIN مطلوب.' });
    }

    const trimmed = pin.trim();
    let isMatch = false;
    try {
      isMatch = await argon2.verify(activeSecCfg.pin_argon2, trimmed);
    } catch (e) {
      console.warn('Argon2 verify pin notice:', e);
    }

    if (isMatch) {
      const recentFailedAttemptsCount = checkLockout('pin', ip).attempts || 0;
      resetBucket('pin', ip);

      // Single-use enforcement: consume gate nonce or revoke old reauth session immediately upon unlock
      if (gateCheck.valid && gateCheck.nonce && gateCheck.exp) {
        await persistUsedGateNonce(gateCheck.nonce, gateCheck.exp);
      } else if (reauthCheck.valid && reauthCheck.sessionId) {
        activeSessions.delete(reauthCheck.sessionId);
        await revokeSessionId(reauthCheck.sessionId, reauthCheck.expiresAt || Date.now() + 3600_000).catch(() => {});
      }

      await syncOwnerProtectionIfStale(false).catch(() => {});
      const hmacSecret = getHmacSecret();
      const cookies = parseCookies(req);
      const rawDeviceToken =
        cookies[TRUSTED_DEVICE_COOKIE_NAME] ||
        (typeof req.body?.trustedDeviceToken === 'string' ? req.body.trustedDeviceToken : '');
      const deviceCheck = verifyTrustedDeviceToken(rawDeviceToken, hmacSecret);
      const userAgent = String(req.headers['user-agent'] || 'Browser');

      // Also allow direct inline WebAuthn Master Key assertion on the primary phone itself
      let inlineMasterKeyVerified = false;
      if (
        !deviceCheck.valid &&
        req.body?.masterKeyChallengeId &&
        req.body?.masterKeyAssertion &&
        typeof req.body.masterKeyAssertion === 'object'
      ) {
        const mkRes = await verifyMasterKeyStepUp({
          challengeId: String(req.body.masterKeyChallengeId),
          expectedPurpose: 'master_key_stepup',
          credentialId: String(req.body.masterKeyAssertion.id || req.body.masterKeyAssertion.rawId || ''),
          authenticatorData: String(req.body.masterKeyAssertion.authenticatorData || ''),
          clientDataJSON: String(req.body.masterKeyAssertion.clientDataJSON || ''),
          signature: String(req.body.masterKeyAssertion.signature || ''),
          allowedOrigins: getAllowedWebAuthnOrigins(req),
          hmacSecret,
          ip,
        });
        if (mkRes.ok && mkRes.masterKeyProof) {
          await verifyAndConsumeSignedSingleUseToken(mkRes.masterKeyProof, 'mkproof1', hmacSecret);
          inlineMasterKeyVerified = true;
        }
      }

      const activeMkExists = hasActiveMasterKey();
      const fallbackActive = Boolean(webauthnFallbackUsed || activeMkExists);

      if (isMultiDeviceProtectionEnforced() && !deviceCheck.valid && !inlineMasterKeyVerified) {
        const approval = await createPendingMasterKeyApproval({
          kind: 'device_login',
          userAgent,
          ip,
          hmacSecret,
        });

        emitAdminNotification({
          category: 'security',
          severity: 'warning',
          title: '🔐 طلب دخول من جهاز جديد يتطلب موافقة الجهاز الرئيسي',
          body: `محاولة دخول بالـ PIN من ${approval.requestDevice.defaultName} (${ip}) بانتظار موافقة الجهاز الرئيسي.`,
          url: `/owner/dashboard?approval=${encodeURIComponent(approval.approvalId)}`,
        });

        return res.status(202).json({
          success: false,
          requiresMasterKeyApproval: true,
          approvalId: approval.approvalId,
          pollSecret: approval.pollSecret,
          challenge: approval.challenge,
          expiresAt: approval.expiresAt,
          emailMasked: approval.emailMasked,
          hasActiveMasterKey: approval.hasActiveMasterKey,
          canUseEmailFallback: false, // Layer B: Gmail is notification-only and NEVER authorizes a device
          message: 'تم التحقق من رمز PIN. بانتظار موافقة وتوقيع الجهاز الرئيسي (Primary Device) للسماح لهذا الجهاز بالدخول.',
        });
      }

      const riskAssessment = await assessOwnerAuthRisk({
        authMethod: 'pin',
        trustedDevice: deviceCheck.valid,
        userAgent,
        ip,
        recentFailedAttemptsCount,
        webauthnFallbackUsed: fallbackActive,
      });

      if (deviceCheck.valid && deviceCheck.deviceId) {
        await touchTrustedDeviceAccess(deviceCheck.deviceId, ip);
      }

      const rawSessionId = `admin_${crypto.randomBytes(32).toString('hex')}`;
      const issuedAt = Date.now();
      const accessExpiresAt = issuedAt + ACCESS_TOKEN_TTL_MS;
      const refreshExpiresAt = issuedAt + REFRESH_SESSION_TTL_MS;
      const effectiveEmail = getLockedOwnerEmail() || OWNER_EMAIL;

      activeSessions.set(rawSessionId, {
        email: effectiveEmail,
        owner: true,
        codeVerified: true,
        expiresAt: accessExpiresAt,
        ip,
        userAgent,
        createdAt: new Date(issuedAt).toISOString(),
      });

      const { refreshToken } = await createPersistentAdminSession({
        sessionId: rawSessionId,
        deviceId: deviceCheck.valid ? deviceCheck.deviceId : undefined,
        ip,
        userAgent,
        expiresAt: refreshExpiresAt,
        hmacSecret,
        authMethod: 'pin',
        riskLevel: riskAssessment.level,
      });

      const signedCookie = signSessionId(rawSessionId, issuedAt, accessExpiresAt, true);
      const csrfToken = issueCsrfToken(rawSessionId);
      res.setHeader('Set-Cookie', [
        buildSessionCookie(req, signedCookie, ACCESS_TOKEN_TTL_SECONDS),
        buildCsrfCookie(req, csrfToken, REFRESH_SESSION_TTL_SECONDS),
        buildRefreshCookie(req, refreshToken, REFRESH_SESSION_TTL_SECONDS),
      ]);

      if (fallbackActive) {
        await emitSecurityLifecycleEvent({
          event: 'PIN_FALLBACK_USED',
          severity: 'warning',
          ip,
          actor: effectiveEmail,
          auditSummary: `تسجيل الدخول بالبديل الاحتياطي (PIN_FALLBACK_USED) بدلاً من WebAuthn${webauthnFallbackReason ? ` [${String(webauthnFallbackReason).slice(0, 80)}]` : ''}.`,
          notifTitle: 'تم استخدام PIN كمسار بديل للدخول',
          notifBody: `تم فتح لوحة المالك باستخدام رمز PIN كمسار احتياطي بعد تعذر/إلغاء WebAuthn (مستوى المخاطر: ${riskAssessment.level}).`,
          emailSubject: 'NIAPOLOR Security Alert — PIN Fallback Login Used',
          emailText: `Owner authenticated via PIN fallback instead of WebAuthn.\nReason: ${String(webauthnFallbackReason || 'WebAuthn unavailable/cancelled')}\nRisk: ${riskAssessment.score}/100 (${riskAssessment.level})\nIP: ${ip}\nTime: ${new Date(issuedAt).toISOString()}`,
          meta: {
            sessionPrefix: rawSessionId.slice(0, 10),
            riskScore: riskAssessment.score,
          },
        }).catch(() => {});
      } else {
        await emitSecurityLifecycleEvent({
          event: 'OWNER_PIN_LOGIN_SUCCESS',
          severity: 'info',
          ip,
          actor: effectiveEmail,
          auditSummary: 'دخول موثق إلى مركز التحكم عبر رمز PIN (Argon2id) بعد بوابة GateToken أحادية الاستخدام.',
          notifTitle: 'تسجيل دخول موثق إلى لوحة المالك',
          notifBody: `تم فتح غرفة التحكم عبر PIN (مستوى المخاطر: ${riskAssessment.level}).`,
          emailSubject: 'NIAPOLOR Security Notice — Owner Control Room Login',
          emailText: `Owner logged into NIAPOLOR Control Room via PIN from IP ${ip} (${userAgent.slice(0, 120)}) at ${new Date(issuedAt).toISOString()}.`,
          meta: {
            sessionPrefix: rawSessionId.slice(0, 10),
            ...(deviceCheck.valid && deviceCheck.deviceId ? { trustedDeviceId: deviceCheck.deviceId } : {}),
          },
        }).catch(() => {});
      }

      return res.json({
        success: true,
        authMethod: 'pin',
        pinFallbackUsed: fallbackActive,
        sessionId: rawSessionId,
        sessionToken: signedCookie,
        csrfToken,
        accessExpiresAt,
        trustedDeviceId: deviceCheck.valid ? deviceCheck.deviceId : undefined,
        riskAssessment,
        message: 'تم التحقق بنجاح والدخول إلى مركز التحكم.',
      });
    }

    const fail = recordTieredAuthFailedAttempt('pin', ip);
    const gFail = recordGlobalFailedAuth('pin', 25, 15 * 60 * 1000, 15 * 60 * 1000);
    await syncRateLimitsNow();

    if (fail.locked || gFail.locked) {
      const waitSec = Math.max(fail.remainingSeconds, gFail.remainingSeconds);
      const durationLabel = fail.locked ? fail.tierDurationLabelAr : `${waitSec} ثانية`;
      const reasonAr = fail.locked
        ? `تم حظر عنوان IP (${ip}) لمدة ${durationLabel} بسبب ${fail.totalFailedAttempts} محاولات دخول فاشلة على بوابة رمز PIN.`
        : `تجميد عام لبوابة PIN لمدة ${waitSec} ثانية بعد محاولات فاشلة متكررة.`;
      appendSecurityAuditEvent({
        event: 'OWNER_PIN_LOCKOUT',
        severity: 'critical',
        actor: 'vault_gate',
        ip,
        summary: reasonAr,
        meta: {
          blockedIp: ip,
          endpoint: '/api/security/verifyPin',
          totalFailedAttempts: fail.totalFailedAttempts,
          tierLevel: fail.tierLevel,
          tierDuration: durationLabel,
          remainingSeconds: waitSec,
          globalLock: gFail.locked,
          reason: reasonAr,
        },
      });
      emitSecurityAlertRateLimited(`lock_pin_${ip}`, {
        severity: 'critical',
        title: `🚨 تم حظر عنوان IP بسبب ${fail.totalFailedAttempts} محاولات دخول فاشلة`,
        body: reasonAr,
        url: '/owner/dashboard',
        meta: { ip, type: 'pin_lockout', tierLevel: fail.tierLevel, totalFailedAttempts: fail.totalFailedAttempts },
      });
      await notifyOwnerSecurityEvent({
        eventType: 'OWNER_PIN_LOCKOUT',
        subject: `تنبيه أمني NIAPOLOR: تم حظر عنوان IP بسبب ${fail.totalFailedAttempts} محاولات دخول فاشلة`,
        text: `${reasonAr}\n\nEndpoint: /api/security/verifyPin\nBlocked IP: ${ip}\nFailed Attempts: ${fail.totalFailedAttempts}\nLockout Tier: ${fail.tierLevel || 'global'}\nBlock Duration: ${durationLabel} (${waitSec}s)\nTime (UTC): ${new Date().toISOString()}\n\nملاحظة: يمكن للمالك الشرعي تجاوز الحظر فوراً عبر تسجيل الدخول بالبصمة (Passkey / WebAuthn).`,
      }).catch(() => {});
      return res.status(429).json({
        success: false,
        lockedOut: true,
        remainingSeconds: waitSec,
        tierLevel: fail.tierLevel || undefined,
        passkeyBypassAvailable: hasActiveMasterKey(),
        error: `تجاوزت عدد محاولات PIN المسموحة (${fail.totalFailedAttempts}). تم حظر عنوان IP لمدة ${durationLabel}.`
      });
    }

    appendSecurityAuditEvent({
      event: 'OWNER_PIN_FAILED',
      severity: 'warning',
      actor: 'vault_gate',
      ip,
      summary: `إدخال رمز PIN خاطئ (المتبقي: ${fail.attemptsLeft}).`,
      meta: { attemptsLeft: fail.attemptsLeft },
    });

    emitSecurityAlertRateLimited(
      `warn_pin_${ip}`,
      {
        severity: 'critical',
        title: '⚠️ محاولة PIN خاطئة على غرفة التحكم',
        body: `تم إدخال رمز PIN خاطئ من ${ip} (المحاولات المتبقية: ${fail.attemptsLeft}).`,
        url: '/owner/dashboard',
        meta: { ip, attemptsLeft: fail.attemptsLeft },
      },
      10000
    );
    await notifyOwnerSecurityEvent({
      eventType: 'FAILED_LOGIN',
      subject: 'NIAPOLOR Security Alert — Failed Owner PIN Attempt',
      text: `An invalid Admin PIN attempt occurred from IP ${ip} (${fail.attemptsLeft} attempts left) at ${new Date().toISOString()}.`,
    }).catch(() => {});

    return res.status(401).json({
      success: false,
      lockedOut: false,
      remainingSeconds: 0,
      attemptsLeft: fail.attemptsLeft,
      error: `رمز PIN غير صحيح! المحاولات المتبقية: ${fail.attemptsLeft}`
    });

  } catch (err: any) {
    console.error('Error in /api/security/verifyPin:', err);
    return res.status(500).json({ error: 'خطأ أثناء التحقق من PIN.' });
  }
});

// 3. Update Access Code (Admin session + current PIN/code + Biometric WebAuthn verification)
app.post('/api/security/updateAccessCode', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  try {
    const ip = getClientIp(req);
    const rate = checkSlidingWindowLimit('updateAccessCode', ip, 10, 5 * 60 * 1000);
    if (!rate.allowed) {
      return res.status(429).json({ error: `محاولات كثيرة، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` });
    }

    await syncOwnerProtectionIfStale(false).catch(() => {});
    const bioAuth = await verifyBiometricSensitiveAction(req, res, 'تغيير رمز الوصول السري');
    if (!bioAuth.ok) return;

    if (!centralSecurityConfig) {
      await initCentralSecurityConfig();
    }
    if (!requireCentralSecurityConfig(res)) return;

    const { currentPinOrCode, newCode } = req.body || {};
    if (!currentPinOrCode || !newCode) {
      return res.status(400).json({ error: 'الرمز الحالي والرمز الجديد كلاهما مطلوبان.' });
    }

    let isAuthorized = false;
    try {
      if (await argon2.verify(centralSecurityConfig!.pin_argon2, String(currentPinOrCode).trim())) {
        isAuthorized = true;
      }
    } catch {}

    if (!isAuthorized) {
      try {
        if (await argon2.verify(centralSecurityConfig!.access_code_argon2, String(currentPinOrCode).trim())) {
          isAuthorized = true;
        }
      } catch {}
    }

    if (!isAuthorized) {
      return res.status(401).json({ error: 'رمز التحقق الحالي غير صحيح.' });
    }

    const cleanNew = String(newCode).trim();
    if (cleanNew.length < 4) {
      return res.status(400).json({ error: 'يجب أن يتكون رمز الوصول الجديد من 4 خانات على الأقل.' });
    }

    const snapshot: CentralSecurityConfig = {
      ...centralSecurityConfig!,
      history: [...(centralSecurityConfig!.history || [])],
    };

    const newHash = await argon2.hash(cleanNew, { type: argon2.argon2id });
    centralSecurityConfig!.access_code_argon2 = newHash;
    centralSecurityConfig!.updated_at = new Date().toISOString();
    centralSecurityConfig!.history = [
      { type: 'ACCESS_CODE_CHANGED', timestamp: new Date().toISOString() },
      ...(centralSecurityConfig!.history || [])
    ].slice(0, 10);

    const persistRes = await persistCentralSecurityConfig(centralSecurityConfig!);
    if (!persistRes.ok) {
      centralSecurityConfig = snapshot;
      return res.status(503).json({
        success: false,
        error: persistRes.error || 'تعذر حفظ رمز الوصول الجديد بشكل دائم على الخادم.',
      });
    }

    resetBucket('accessCode', ip);
    await emitSecurityLifecycleEvent({
      event: 'ACCESS_CODE_CHANGED',
      severity: 'warning',
      ip,
      actor: getLockedOwnerEmail() || OWNER_EMAIL,
      auditSummary: 'تغيير رمز الوصول السري وإعادة تشفيره عبر Argon2id بعد تحقق WebAuthn.',
      notifTitle: '🔐 تم تغيير رمز الوصول السري',
      notifBody: `تم تحديث رمز الوصول بنجاح من العنوان ${ip}.`,
      emailSubject: 'NIAPOLOR Security Alert — Secret Access Code Changed',
      emailText: `The secret entrance access code was changed (authorization: ${bioAuth.method}) from IP ${ip} at ${new Date().toISOString()}.`,
      meta: { authorization: bioAuth.method || 'webauthn' },
    }).catch(() => {});

    return res.json({
      success: true,
      message: 'تم تحديث رمز الوصول السري وحفظه بشكل دائم وتشفيره ببصمة Argon2id فورياً.'
    });

  } catch (err: any) {
    console.error('Error updating access code:', err);
    return res.status(500).json({ error: 'فشل حفظ رمز الوصول الجديد.' });
  }
});

// 4. Update PIN (Admin session + current PIN + Biometric WebAuthn verification)
app.post('/api/security/updatePin', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  try {
    const ip = getClientIp(req);
    const rate = checkSlidingWindowLimit('updatePin', ip, 10, 5 * 60 * 1000);
    if (!rate.allowed) {
      return res.status(429).json({ error: `محاولات كثيرة، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` });
    }

    await syncOwnerProtectionIfStale(false).catch(() => {});
    const bioAuth = await verifyBiometricSensitiveAction(req, res, 'تغيير رمز الـ PIN');
    if (!bioAuth.ok) return;

    if (!centralSecurityConfig) {
      await initCentralSecurityConfig();
    }
    if (!requireCentralSecurityConfig(res)) return;

    const { currentPin, newPin } = req.body || {};
    if (!currentPin || !newPin) {
      return res.status(400).json({ error: 'رمز PIN الحالي والجديد مطلوبان.' });
    }

    const pinMatch = await argon2.verify(centralSecurityConfig!.pin_argon2, String(currentPin).trim());
    if (!pinMatch) {
      return res.status(401).json({ error: 'رمز PIN الحالي غير صحيح.' });
    }

    const cleanNew = String(newPin).trim();
    if (cleanNew.length !== 6 || !/^\d{6}$/.test(cleanNew)) {
      return res.status(400).json({ error: 'يجب أن يتكون رمز الـ PIN الجديد من 6 أرقام بالضبط.' });
    }

    const snapshot: CentralSecurityConfig = {
      ...centralSecurityConfig!,
      history: [...(centralSecurityConfig!.history || [])],
    };

    const newHash = await argon2.hash(cleanNew, { type: argon2.argon2id });
    centralSecurityConfig!.pin_argon2 = newHash;
    centralSecurityConfig!.updated_at = new Date().toISOString();
    centralSecurityConfig!.history = [
      { type: 'PIN_CHANGED', timestamp: new Date().toISOString() },
      ...(centralSecurityConfig!.history || [])
    ].slice(0, 10);

    const persistRes = await persistCentralSecurityConfig(centralSecurityConfig!);
    if (!persistRes.ok) {
      centralSecurityConfig = snapshot;
      return res.status(503).json({
        success: false,
        error: persistRes.error || 'تعذر حفظ رمز الـ PIN الجديد بشكل دائم على الخادم.',
      });
    }

    const legacyLock: OwnerLockConfigData = {
      lock_type: 'pin',
      lock_hash: newHash,
      code_hash: newHash,
      updated_at: new Date().toISOString(),
      failed_attempts: []
    };
    await savePersistentJson(CLOUD_OWNER_LOCK_KEY, OWNER_LOCK_FILE, legacyLock, { allowEphemeral: true });
    ownerLockConfig = legacyLock;

    resetBucket('pin', ip);
    await emitSecurityLifecycleEvent({
      event: 'PIN_CHANGED',
      severity: 'warning',
      ip,
      actor: getLockedOwnerEmail() || OWNER_EMAIL,
      auditSummary: 'تغيير رمز الـ PIN الإداري وإعادة تشفيره عبر Argon2id بعد تحقق WebAuthn.',
      notifTitle: '🔑 تم تغيير رمز الـ PIN لغرفة التحكم',
      notifBody: `تم تحديث رمز الـ PIN المشفر بنجاح من العنوان ${ip}.`,
      emailSubject: 'NIAPOLOR Security Alert — Admin PIN Updated',
      emailText: `The Admin PIN was updated (authorization: ${bioAuth.method}) from IP ${ip} at ${new Date().toISOString()}.`,
      meta: { authorization: bioAuth.method || 'webauthn' },
    }).catch(() => {});

    return res.json({
      success: true,
      message: 'تم تحديث رمز PIN وحفظه بشكل دائم وتشفيره ببصمة Argon2id فورياً.'
    });

  } catch (err: any) {
    console.error('Error updating PIN:', err);
    return res.status(500).json({ error: 'فشل حفظ رمز الـ PIN الجديد.' });
  }
});

// 5. Active Sessions List (Admin authenticated)
app.get('/api/security/sessions', (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  const currentCookie = extractSessionTokenFromReq(req);
  const currentSessionId = currentCookie ? verifySignedSession(currentCookie) : null;
  const persistent = listPersistentAdminSessions(currentSessionId);
  if (persistent.length > 0) {
    return res.json({
      sessions: persistent.map((s) => ({
        id: s.id,
        sessionIdPrefix: s.sessionIdPrefix,
        deviceName: s.deviceName,
        deviceType: s.deviceType,
        browser: s.browser,
        ip: s.ip,
        userAgent: s.userAgent,
        createdAt: s.createdAt,
        lastSeenAt: s.lastSeenAt,
        isCurrent: s.isCurrent,
      })),
      securityEngine: 'Argon2id + HMAC-SHA256 + Master Key',
    });
  }

  const list: Array<{
    id: string;
    ip: string;
    userAgent: string;
    createdAt: string;
    isCurrent: boolean;
  }> = [];

  activeSessions.forEach((val, id) => {
    list.push({
      id: `${id.substring(0, 8)}...${id.substring(id.length - 4)}`,
      ip: val.ip || '127.0.0.1',
      userAgent: val.userAgent || 'Browser',
      createdAt: val.createdAt || new Date().toISOString(),
      isCurrent: id === currentSessionId
    });
  });

  return res.json({
    sessions: list,
    securityEngine: 'Argon2id + HMAC-SHA256'
  });
});

// 6. Security System Status (Minimized for public callers; full telemetry reserved for authenticated owner)
app.get('/api/security/systemStatus', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const hmacStatus = getServerHmacStatus();
  const session = resolveSessionRecord(req);
  const isAdmin = Boolean(session && isAuthorizedOwnerEmail(session.email) && session.owner && session.codeVerified);
  if (!isAdmin) {
    return res.json({
      argon2idEnabled: true,
      hashingAlgorithm: 'Argon2id (m=65536, t=3, p=4)',
      serverSideEnforced: true,
      hmacConfigured: hmacStatus.valid,
      securityReady: hmacStatus.valid,
      accessCodeConfigured: true,
      pinConfigured: true,
    });
  }
  const persistence = getPersistenceStatus();
  const prot = getOwnerProtectionEnforcementState();
  return res.json({
    argon2idEnabled: true,
    hashingAlgorithm: 'Argon2id (m=65536, t=3, p=4)',
    serverSideEnforced: true,
    hmacConfigured: hmacStatus.valid,
    securityReady: hmacStatus.valid,
    storageMode: persistence.storageMode,
    durablePersistence: persistence.durable,
    persistence,
    activeSessionsCount: Math.max(activeSessions.size, listPersistentAdminSessions(null).length),
    accessCodeConfigured: true,
    pinConfigured: true,
    hasActiveMasterKey: prot.hasActiveMasterKey,
    multiDeviceEnforced: prot.multiDeviceEnforced,
    updatedAt: centralSecurityConfig?.updated_at || new Date().toISOString()
  });
});

// ==========================================
// 🛡️ NIAPOLOR MASTER KEY & ADVANCED OWNER PROTECTION APIS
// ==========================================

app.get('/api/owner-security/overview', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  await syncOwnerProtectionIfStale(true).catch(() => {});
  const hmacSecret = getValidatedHmacSecret() || '';
  const cookies = parseCookies(req);
  const currentCookie = extractSessionTokenFromReq(req);
  const currentSessionId = currentCookie ? verifySignedSession(currentCookie) : null;
  const devCheck = verifyTrustedDeviceToken(cookies[TRUSTED_DEVICE_COOKIE_NAME], hmacSecret);
  const overview = getOwnerSecurityCenterOverview(currentSessionId, devCheck.valid ? devCheck.deviceId || null : null);
  const persistence = getPersistenceStatus();
  return res.json({
    success: true,
    overview,
    auditLogs: getSecurityAuditLogs(30).entries,
    persistence,
  });
});

// Step 1: Register Primary Master Key (or replacement Master Key using recoveryOnboardingToken)
app.post('/api/owner-security/master-key/register/options', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  await syncOwnerProtectionIfStale(true).catch(() => {});
  const hmacSecret = getHmacSecret();
  const recoveryToken = String(req.body?.recoveryOnboardingToken || '').trim();
  let isRecoveryReplacement = false;

  if (recoveryToken) {
    const recCheck = inspectSignedSingleUseToken(recoveryToken, 'recboard1', hmacSecret);
    if (!recCheck.valid) {
      return res.status(403).json({ success: false, error: 'رمز استكمال استعادة المفتاح الرئيسي غير صالح أو منتهي.' });
    }
    isRecoveryReplacement = true;
  } else {
    if (!requireAdminAuth(req, res)) return;
    if (hasActiveMasterKey()) {
      const sensAuth = await verifySensitiveOwnerAuth(req, res);
      if (!sensAuth.ok) return;
    }
  }

  const opts = await createMasterKeyRegistrationOptions({
    rpId: getEffectiveRpId(req),
    label: typeof req.body?.label === 'string' ? req.body.label : undefined,
    deviceModelLabel: typeof req.body?.deviceModelLabel === 'string' ? req.body.deviceModelLabel : 'Samsung Galaxy A05',
    osLabel: typeof req.body?.osLabel === 'string' ? req.body.osLabel : 'Android 15',
    isReplacement: isRecoveryReplacement || req.body?.isReplacement === true,
    ip: getClientIp(req),
  });
  if (!opts.ok) {
    return res.status(opts.statusCode || 409).json({ success: false, error: opts.error });
  }
  return res.json({
    success: true,
    challengeId: opts.challengeId,
    expiresAt: opts.expiresAt,
    publicKey: opts.options,
  });
});

app.post('/api/owner-security/master-key/register/verify', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  await syncOwnerProtectionIfStale(true).catch(() => {});
  const hmacSecret = getHmacSecret();
  const recoveryToken = String(req.body?.recoveryOnboardingToken || '').trim();

  if (recoveryToken) {
    const recInspect = inspectSignedSingleUseToken(recoveryToken, 'recboard1', hmacSecret);
    if (!recInspect.valid) {
      return res.status(403).json({ success: false, error: 'رمز استبدال المفتاح الرئيسي غير صالح أو مُستخدم مسبقاً.' });
    }
  } else {
    if (!requireAdminAuth(req, res)) return;
  }

  const {
    challengeId,
    credential,
    label,
    deviceModelLabel,
    osLabel,
    authenticatorAttachment,
  } = req.body || {};

  const regRes = await completeMasterKeyRegistration({
    challengeId: String(challengeId || ''),
    attestationObject: String(credential?.attestationObject || ''),
    clientDataJSON: String(credential?.clientDataJSON || ''),
    rawId: typeof credential?.rawId === 'string' ? credential.rawId : credential?.id,
    label,
    deviceModelLabel,
    osLabel,
    authenticatorAttachment,
    allowedOrigins: getAllowedWebAuthnOrigins(req),
    userAgent: String(req.headers['user-agent'] || 'Android Browser'),
    ip: getClientIp(req),
  });
  if (!regRes.ok || !regRes.masterKey || !regRes.persistenceConfirmed) {
    return res.status(regRes.statusCode || 403).json({ success: false, error: regRes.error });
  }

  if (recoveryToken) {
    await verifyAndConsumeSignedSingleUseToken(recoveryToken, 'recboard1', hmacSecret).catch(() => {});
  }

  return res.json({
    success: true,
    persistenceConfirmed: true,
    persistenceProvider: regRes.persistenceProvider,
    masterKey: {
      keyId: regRes.masterKey.keyId,
      label: regRes.masterKey.label,
      deviceModelLabel: regRes.masterKey.deviceModelLabel,
      osLabel: regRes.masterKey.osLabel,
      publicKeyFingerprint: regRes.masterKey.publicKeyFingerprint,
      primaryActivatedAt: regRes.masterKey.primaryActivatedAt,
      backupEligible: regRes.masterKey.backupEligible,
      backupState: regRes.masterKey.backupState,
      isDeviceBound: regRes.masterKey.isDeviceBound,
      coseAlg: regRes.masterKey.coseAlg,
      createdAt: regRes.masterKey.createdAt,
    },
    revokedOldCount: regRes.revokedOldCount || 0,
  });
});

// Atomic Primary Device Transfer (strictly preserves 1 active Primary Device invariant + resets 7-day wait)
app.post('/api/owner-security/master-key/transfer/options', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  await syncOwnerProtectionIfStale(true).catch(() => {});
  if (!requireAdminAuth(req, res)) return;
  const bioAuth = await verifyBiometricSensitiveAction(req, res, 'نقل الجهاز الرئيسي');
  if (!bioAuth.ok) return;

  const opts = await createPrimaryTransferRegistrationOptions({
    rpId: getEffectiveRpId(req),
    label: typeof req.body?.label === 'string' ? req.body.label : undefined,
    deviceModelLabel: typeof req.body?.deviceModelLabel === 'string' ? req.body.deviceModelLabel : undefined,
    osLabel: typeof req.body?.osLabel === 'string' ? req.body.osLabel : undefined,
  });
  if (!opts.ok) {
    return res.status(opts.statusCode || 400).json({ success: false, error: opts.error });
  }
  return res.json({
    success: true,
    challengeId: opts.challengeId,
    expiresAt: opts.expiresAt,
    publicKey: opts.options,
  });
});

app.post('/api/owner-security/master-key/transfer/verify', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  await syncOwnerProtectionIfStale(true).catch(() => {});
  if (!requireAdminAuth(req, res)) return;
  const { challengeId, credential, label, deviceModelLabel, osLabel, authenticatorAttachment } = req.body || {};

  const trRes = await completeAtomicPrimaryDeviceTransfer({
    challengeId: String(challengeId || ''),
    attestationObject: String(credential?.attestationObject || ''),
    clientDataJSON: String(credential?.clientDataJSON || ''),
    rawId: typeof credential?.rawId === 'string' ? credential.rawId : credential?.id,
    label,
    deviceModelLabel,
    osLabel,
    authenticatorAttachment,
    allowedOrigins: getAllowedWebAuthnOrigins(req),
    userAgent: String(req.headers['user-agent'] || 'Platform Browser'),
    ip: getClientIp(req),
  });
  if (!trRes.ok || !trRes.masterKey || !trRes.persistenceConfirmed) {
    return res.status(trRes.statusCode || 403).json({ success: false, error: trRes.error });
  }
  return res.json({
    success: true,
    persistenceConfirmed: true,
    persistenceProvider: trRes.persistenceProvider,
    masterKey: {
      keyId: trRes.masterKey.keyId,
      label: trRes.masterKey.label,
      publicKeyFingerprint: trRes.masterKey.publicKeyFingerprint,
      primaryActivatedAt: trRes.masterKey.primaryActivatedAt,
      createdAt: trRes.masterKey.createdAt,
    },
    revokedOldCount: trRes.revokedOldCount || 0,
    message: 'تم النقل الذري للجهاز الرئيسي بنجاح مع تفعيل فترة الانتظار الإلزامية (7 أيام).',
  });
});

// Master Key Step-Up Challenge for Sensitive Actions (or direct login from primary phone)
app.post('/api/owner-security/master-key/stepup/options', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const opts = await createMasterKeyStepUpOptions({
    purpose: 'master_key_stepup',
    actionLabel: typeof req.body?.actionLabel === 'string' ? req.body.actionLabel : 'sensitive_action',
    rpId: getEffectiveRpId(req),
  });
  if (!opts.ok) {
    return res.status(opts.statusCode || 404).json({ success: false, error: opts.error });
  }
  return res.json({
    success: true,
    challengeId: opts.challengeId,
    expiresAt: opts.expiresAt,
    publicKey: opts.options,
  });
});

app.post('/api/owner-security/master-key/stepup/verify', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const { challengeId, assertion } = req.body || {};
  const verified = await verifyMasterKeyStepUp({
    challengeId: String(challengeId || ''),
    expectedPurpose: 'master_key_stepup',
    credentialId: String(assertion?.id || assertion?.rawId || ''),
    authenticatorData: String(assertion?.authenticatorData || ''),
    clientDataJSON: String(assertion?.clientDataJSON || ''),
    signature: String(assertion?.signature || ''),
    allowedOrigins: getAllowedWebAuthnOrigins(req),
    hmacSecret: getHmacSecret(),
    ip: getClientIp(req),
  });
  if (!verified.ok) {
    return res.status(verified.statusCode || 403).json({ success: false, error: verified.error });
  }
  return res.json({
    success: true,
    keyId: verified.keyId,
    masterKeyProof: verified.masterKeyProof,
  });
});

// Revoke a Master Key (requires another active Master Key OR independent Owner Proof if revoking lost phone)
app.post('/api/owner-security/master-key/revoke', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const hmacSecret = getHmacSecret();
  const mkToken = String(req.body?.masterKeyProof || req.headers['x-master-key-proof'] || '').trim();
  const ownerProofToken = String(req.body?.ownerProofToken || '').trim();
  let authorized = false;

  if (mkToken) {
    const mk = await verifyAndConsumeSignedSingleUseToken(mkToken, 'mkproof1', hmacSecret);
    if (mk.valid) authorized = true;
  } else if (ownerProofToken) {
    const op = await verifyAndConsumeSignedSingleUseToken(ownerProofToken, 'ownproof1', hmacSecret);
    if (op.valid) authorized = true;
  } else if (req.body?.recoveryCode || req.body?.ownerPassphrase || (req.body?.challengeId && req.body?.emailOtp)) {
    const indep = await verifyIndependentOwnerProof({
      challengeId: req.body?.challengeId,
      emailOtp: req.body?.emailOtp,
      recoveryCode: req.body?.recoveryCode,
      ownerPassphrase: req.body?.ownerPassphrase,
      hmacSecret,
      ip: getClientIp(req),
    });
    if (indep.ok) authorized = true;
  }

  if (!authorized) {
    return res.status(403).json({
      success: false,
      requiresMasterKeyAuth: true,
      requiresOwnerProof: true,
      error: 'يتطلب إبطال المفتاح الرئيسي توقيع المفتاح الرئيسي أو إثبات المالك المستقل (رمز استعادة / عبارة المالك / OTP).',
    });
  }

  const revRes = await revokeMasterKey({
    keyId: String(req.body?.keyId || ''),
    reason: String(req.body?.reason || 'OWNER_REVOKED'),
    ip: getClientIp(req),
  });
  if (!revRes.ok) {
    return res.status(revRes.statusCode || 400).json({ success: false, error: revRes.error });
  }
  return res.json({ success: true, message: 'تم إبطال المفتاح الرئيسي نهائياً.' });
});

// Cross-device Master Key Approval Queue & Phone-Auth flow
app.post('/api/owner-security/master-key/approval/create-challenge', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const approval = await createPendingMasterKeyApproval({
    kind: 'sensitive_action',
    actionLabel: String(req.body?.actionLabel || 'sensitive_action'),
    userAgent: String(req.headers['user-agent'] || 'Browser'),
    ip: getClientIp(req),
    hmacSecret: getHmacSecret(),
  });
  return res.json({
    success: true,
    approvalId: approval.approvalId,
    pollSecret: approval.pollSecret,
    challenge: approval.challenge,
    expiresAt: approval.expiresAt,
  });
});

app.post('/api/owner-security/master-key/approval/phone-auth/options', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('mkPhoneAuth', ip, 20, 5 * 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: `محاولات كثيرة، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` });
  }
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const opts = await createMasterKeyStepUpOptions({
    purpose: 'master_key_phone_auth',
    actionLabel: 'approve_device_queue',
    rpId: getEffectiveRpId(req),
  });
  if (!opts.ok) {
    return res.status(opts.statusCode || 404).json({ success: false, error: opts.error });
  }
  return res.json({
    success: true,
    challengeId: opts.challengeId,
    expiresAt: opts.expiresAt,
    publicKey: opts.options,
  });
});

app.post('/api/owner-security/master-key/approval/phone-auth/verify', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const { challengeId, assertion } = req.body || {};
  const verified = await verifyMasterKeyStepUp({
    challengeId: String(challengeId || ''),
    expectedPurpose: 'master_key_phone_auth',
    credentialId: String(assertion?.id || assertion?.rawId || ''),
    authenticatorData: String(assertion?.authenticatorData || ''),
    clientDataJSON: String(assertion?.clientDataJSON || ''),
    signature: String(assertion?.signature || ''),
    allowedOrigins: getAllowedWebAuthnOrigins(req),
    hmacSecret: getHmacSecret(),
    ip: getClientIp(req),
  });
  if (!verified.ok) {
    return res.status(verified.statusCode || 403).json({ success: false, error: verified.error });
  }
  return res.json({
    success: true,
    phoneAuthToken: verified.phoneAuthToken,
    pendingApprovals: listPendingMasterKeyApprovals(),
  });
});

app.get('/api/owner-security/master-key/approval/pending', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const phoneToken = String(req.headers['x-master-key-phone-token'] || '').trim();
  let allowed = false;
  if (phoneToken) {
    const chk = inspectSignedSingleUseToken(phoneToken, 'mkphone1', getHmacSecret());
    if (chk.valid) allowed = true;
  } else if (requireAdminAuth(req, res)) {
    allowed = true;
  } else {
    return;
  }
  if (!allowed) {
    return res.status(403).json({ success: false, error: 'مطلوب تصريح المفتاح الرئيسي أو جلسة المالك.' });
  }
  return res.json({
    success: true,
    pendingApprovals: listPendingMasterKeyApprovals(),
  });
});

app.post('/api/owner-security/master-key/approval/decide', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('mkDecide', ip, 30, 5 * 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: `محاولات كثيرة، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` });
  }
  await syncOwnerProtectionIfStale(false).catch(() => {});

  const { approvalId, decision, trustDevice, assertion, phoneAuthToken } = req.body || {};
  const cleanDecision = decision === 'reject' ? 'reject' : 'approve';

  // For reject without WebAuthn assertion, require an active admin session OR valid phoneAuthToken
  let allowAdminReject = false;
  if (cleanDecision === 'reject' && !assertion) {
    const sess = resolveSessionRecord(req);
    if (sess && isAuthorizedOwnerEmail(sess.email) && sess.owner && sess.codeVerified) {
      const csrfHeader = String(req.headers['x-csrf-token'] || '');
      if (verifyCsrfToken(csrfHeader, sess.rawSessionId)) {
        allowAdminReject = true;
      }
    } else if (phoneAuthToken) {
      const chk = inspectSignedSingleUseToken(String(phoneAuthToken), 'mkphone1', getHmacSecret());
      if (chk.valid) allowAdminReject = true;
    }
  }

  const decided = await decideMasterKeyApproval({
    approvalId: String(approvalId || ''),
    decision: cleanDecision,
    trustDevice: Boolean(trustDevice),
    credentialId: assertion ? String(assertion.id || assertion.rawId || '') : undefined,
    authenticatorData: assertion ? String(assertion.authenticatorData || '') : undefined,
    clientDataJSON: assertion ? String(assertion.clientDataJSON || '') : undefined,
    signature: assertion ? String(assertion.signature || '') : undefined,
    allowedOrigins: getAllowedWebAuthnOrigins(req),
    ip,
    allowAdminRejectionWithoutWebAuthn: allowAdminReject,
  });
  if (!decided.ok) {
    return res.status(decided.statusCode || 403).json({
      success: false,
      cooldownActive: Boolean(decided.cooldownActive),
      unlocksAt: decided.unlocksAt,
      waitRemainingMs: decided.waitRemainingMs,
      error: decided.error,
    });
  }
  return res.json({
    success: true,
    status: decided.approval?.status,
    message:
      cleanDecision === 'approve'
        ? 'تمت الموافقة التشفيرية من المفتاح الرئيسي بنجاح.'
        : 'تم رفض طلب الدخول وحظره.',
  });
});

app.post('/api/owner-security/master-key/approval/status', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('mkPollStatus', ip, 90, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: `تم تجاوز معدل الاستعلام، انتظر ${rate.retryAfterSeconds} ثانية.` });
  }
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const { approvalId, pollSecret } = req.body || {};
  const st = await checkMasterKeyApprovalStatus({
    approvalId: String(approvalId || ''),
    pollSecret: String(pollSecret || ''),
    hmacSecret: getHmacSecret(),
  });
  if (!st.ok) {
    return res.status(st.statusCode || 403).json({ success: false, error: st.error });
  }
  return res.json({ success: true, status: st.status, kind: st.kind, expiresAt: st.expiresAt });
});

app.post('/api/owner-security/master-key/approval/complete', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = getClientIp(req);
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const hmacSecret = getHmacSecret();
  const { approvalId, pollSecret, trustDeviceName } = req.body || {};
  const userAgent = String(req.headers['user-agent'] || 'Browser');

  const consumed = await consumeApprovedMasterKeyRequest({
    approvalId: String(approvalId || ''),
    pollSecret: String(pollSecret || ''),
    trustDeviceName: typeof trustDeviceName === 'string' ? trustDeviceName : undefined,
    userAgent,
    ip,
    hmacSecret,
  });
  if (!consumed.ok) {
    return res.status(consumed.statusCode || 403).json({ success: false, error: consumed.error });
  }

  if (consumed.kind === 'sensitive_action') {
    return res.json({
      success: true,
      kind: 'sensitive_action',
      masterKeyProof: consumed.masterKeyProof,
    });
  }

  // Mint short-lived 15m access token + 5d rotating refresh session after Primary Device approval
  const rawSessionId = `admin_${crypto.randomBytes(32).toString('hex')}`;
  const issuedAt = Date.now();
  const accessExpiresAt = issuedAt + ACCESS_TOKEN_TTL_MS;
  const refreshExpiresAt = issuedAt + REFRESH_SESSION_TTL_MS;
  const effectiveEmail = getLockedOwnerEmail() || OWNER_EMAIL;

  const riskAssessment = await assessOwnerAuthRisk({
    authMethod: 'master_key_approval',
    trustedDevice: Boolean(consumed.trustedDevice),
    userAgent,
    ip,
  });

  activeSessions.set(rawSessionId, {
    email: effectiveEmail,
    owner: true,
    codeVerified: true,
    expiresAt: accessExpiresAt,
    ip,
    userAgent,
    createdAt: new Date(issuedAt).toISOString(),
  });

  const { refreshToken } = await createPersistentAdminSession({
    sessionId: rawSessionId,
    deviceId: consumed.trustedDevice?.deviceId,
    ip,
    userAgent,
    expiresAt: refreshExpiresAt,
    hmacSecret,
    authMethod: 'master_key_approval',
    riskLevel: riskAssessment.level,
  });

  const signedCookie = signSessionId(rawSessionId, issuedAt, accessExpiresAt, true);
  const csrfToken = issueCsrfToken(rawSessionId);
  const cookiesToSet = [
    buildSessionCookie(req, signedCookie, ACCESS_TOKEN_TTL_SECONDS),
    buildCsrfCookie(req, csrfToken, REFRESH_SESSION_TTL_SECONDS),
    buildRefreshCookie(req, refreshToken, REFRESH_SESSION_TTL_SECONDS),
  ];
  if (consumed.signedDeviceToken) {
    cookiesToSet.push(
      buildTrustedDeviceCookieHeader(consumed.signedDeviceToken, {
        isHttps: isHttpsRequest(req),
        sameSiteNone: isHttpsRequest(req) && isAiStudioPreviewRequest(req),
      })
    );
  }
  res.setHeader('Set-Cookie', cookiesToSet);

  return res.json({
    success: true,
    kind: 'device_login',
    sessionId: rawSessionId,
    sessionToken: signedCookie,
    csrfToken,
    accessExpiresAt,
    trustedDeviceId: consumed.trustedDevice?.deviceId,
    riskAssessment,
    message: 'تمت المصادقة بموافقة المفتاح الرئيسي ومنح الجلسة بنجاح.',
  });
});

// Gmail Notifications Only — Email OTP NEVER authorizes a new device
app.post('/api/owner-security/master-key/approval/fallback-otp/send', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  appendSecurityAuditEvent({
    event: 'EMAIL_DEVICE_AUTHORIZATION_BLOCKED',
    severity: 'warning',
    actor: getLockedOwnerEmail(),
    ip: getClientIp(req),
    summary: 'منع محاولة إرسال رمز بريد إلكتروني لتفويض جهاز جديد (Gmail للتنبيهات فقط).',
  });
  return res.status(403).json({
    success: false,
    error: 'البريد الإلكتروني (Gmail) للتنبيهات الأمنية فقط ولا يُسمح باستخدامه لتفويض أو اعتماد أجهزة جديدة.',
  });
});

app.post('/api/owner-security/master-key/approval/fallback-otp/verify', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const { approvalId, pollSecret, challengeId, emailOtp } = req.body || {};
  const fallbackRes = await approvePendingLoginViaEmailOtpFallback({
    approvalId: String(approvalId || ''),
    pollSecret: String(pollSecret || ''),
    challengeId: String(challengeId || ''),
    emailOtp: String(emailOtp || ''),
    hmacSecret: getHmacSecret(),
    ip: getClientIp(req),
  });
  return res.status(fallbackRes.statusCode || 403).json({ success: false, error: fallbackRes.error });
});

// Persistent Sessions & Refresh Token Rotation (with Replay Detection)
app.get('/api/owner-security/sessions', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const currentCookie = extractSessionTokenFromReq(req);
  const currentSessionId = currentCookie ? verifySignedSession(currentCookie) : null;
  return res.json({
    success: true,
    sessions: listPersistentAdminSessions(currentSessionId),
  });
});

app.post('/api/owner-security/sessions/revoke', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const targetId = String(req.body?.sessionId || req.body?.sessionIdentifier || '').trim();
  const rev = await revokeSinglePersistentSession(targetId, 'OWNER_REVOKED_SESSION', getClientIp(req));
  if (!rev.ok) {
    return res.status(rev.statusCode || 404).json({ success: false, error: rev.error });
  }
  return res.json({ success: true, message: 'تم إنهاء الجلسة المحددة فوراً.' });
});

app.post('/api/owner-security/sessions/refresh', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  await syncCentralSecurityIfStale(false).catch(() => {});
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const cookies = parseCookies(req);
  const rawRefreshToken = String(cookies[REFRESH_TOKEN_COOKIE_NAME] || req.body?.refreshToken || '').trim();
  if (!rawRefreshToken) {
    return res.status(401).json({ success: false, error: 'رمز التحديث غير موجود.' });
  }

  const rotated = await rotateSessionRefreshToken({
    rawRefreshToken,
    ip: getClientIp(req),
    hmacSecret: getHmacSecret(),
    minSessionValidAfter: centralSecurityConfig?.min_session_valid_after || 0,
  });
  if (!rotated.ok || !rotated.session || !rotated.newRefreshToken) {
    if (rotated.replayDetected) {
      res.setHeader('Set-Cookie', [
        buildSessionCookie(req, '', 0),
        buildCsrfCookie(req, '', 0),
        buildRefreshCookie(req, '', 0),
      ]);
    }
    return res.status(rotated.statusCode || 401).json({
      success: false,
      replayDetected: Boolean(rotated.replayDetected),
      error: rotated.error,
    });
  }

  const issuedAt = Date.now();
  const accessExpiresAt = issuedAt + ACCESS_TOKEN_TTL_MS;
  const signedCookie = signSessionId(rotated.session.sessionId, issuedAt, accessExpiresAt, true);
  const csrfToken = issueCsrfToken(rotated.session.sessionId);
  const refreshMaxAgeSec = Math.max(60, Math.floor((rotated.session.expiresAt - issuedAt) / 1000));

  activeSessions.set(rotated.session.sessionId, {
    email: getLockedOwnerEmail() || OWNER_EMAIL,
    owner: true,
    codeVerified: true,
    expiresAt: accessExpiresAt,
    ip: getClientIp(req),
    userAgent: String(req.headers['user-agent'] || rotated.session.userAgent || 'Browser'),
    createdAt: rotated.session.createdAt,
  });

  res.setHeader('Set-Cookie', [
    buildSessionCookie(req, signedCookie, ACCESS_TOKEN_TTL_SECONDS),
    buildCsrfCookie(req, csrfToken, refreshMaxAgeSec),
    buildRefreshCookie(req, rotated.newRefreshToken, refreshMaxAgeSec),
  ]);

  return res.json({
    success: true,
    sessionToken: signedCookie,
    csrfToken,
    accessExpiresAt,
    refreshGeneration: rotated.session.refreshGeneration,
  });
});

// Multi-Device Registry (gated by Master Key / Owner verification)
app.post('/api/owner-security/devices/register', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const sensAuth = await verifySensitiveOwnerAuth(req, res);
  if (!sensAuth.ok) return;

  const reg = await registerTrustedDevice({
    confirmTrust: req.body?.confirmTrust === true,
    name: typeof req.body?.name === 'string' ? req.body.name : undefined,
    userAgent: String(req.headers['user-agent'] || 'Browser'),
    ip: getClientIp(req),
    hmacSecret: getHmacSecret(),
    actor: getLockedOwnerEmail() || OWNER_EMAIL,
  });
  if (!reg.ok || !reg.signedDeviceToken) {
    return res.status(reg.statusCode || 400).json({
      success: false,
      cooldownActive: Boolean(reg.cooldownActive),
      unlocksAt: reg.unlocksAt,
      waitRemainingMs: reg.waitRemainingMs,
      error: reg.error,
    });
  }
  res.setHeader('Set-Cookie', [
    buildTrustedDeviceCookieHeader(reg.signedDeviceToken, {
      isHttps: isHttpsRequest(req),
      sameSiteNone: isHttpsRequest(req) && isAiStudioPreviewRequest(req),
    }),
  ]);
  return res.json({
    success: true,
    device: {
      deviceId: reg.device?.deviceId,
      name: reg.device?.name,
      deviceType: reg.device?.deviceType,
      browser: reg.device?.browser,
      firstRegisteredAt: reg.device?.firstRegisteredAt,
      trusted: reg.device?.trusted,
    },
  });
});

app.patch('/api/owner-security/devices/:deviceId', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const renamed = await renameTrustedDevice(req.params.deviceId, String(req.body?.name || ''), getClientIp(req));
  if (!renamed.ok) {
    return res.status(renamed.statusCode || 400).json({ success: false, error: renamed.error });
  }
  return res.json({ success: true, device: renamed.device });
});

app.post('/api/owner-security/devices/:deviceId/revoke', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const sensAuth = await verifySensitiveOwnerAuth(req, res);
  if (!sensAuth.ok) return;

  const rev = await revokeTrustedDevice(
    req.params.deviceId,
    String(req.body?.reason || 'OWNER_REVOKED'),
    getClientIp(req)
  );
  if (!rev.ok) {
    return res.status(rev.statusCode || 404).json({ success: false, error: rev.error });
  }
  return res.json({ success: true, revokedSessionsCount: rev.revokedSessionsCount });
});

app.delete('/api/owner-security/devices/:deviceId', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const sensAuth = await verifySensitiveOwnerAuth(req, res);
  if (!sensAuth.ok) return;

  const rem = await removeTrustedDevice(req.params.deviceId, getClientIp(req));
  if (!rem.ok) {
    return res.status(rem.statusCode || 404).json({ success: false, error: rem.error });
  }
  return res.json({ success: true });
});

// Owner Email Verification & Master-Key-Gated Email Change
app.post('/api/owner-security/email/send-verify', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!requireAdminAuth(req, res)) return;
  const ip = getClientIp(req);
  const rl = checkSlidingWindowLimit('ownerEmailOtpSend', ip, 8, 10 * 60 * 1000);
  if (!rl.allowed) {
    return res.status(429).json({
      success: false,
      code: 'OTP_RATE_LIMITED',
      retryAfterSeconds: rl.retryAfterSeconds,
      error: `تم تجاوز حد إرسال رموز التحقق مؤقتاً. يرجى المحاولة بعد ${rl.retryAfterSeconds} ثانية.`,
    });
  }
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const ch = await createEmailVerificationChallenge({
    purpose: 'email_verify',
    hmacSecret: getHmacSecret(),
    ip,
  });
  if (!ch.delivery.sent || ch.delivery.status !== 'sent') {
    const isNotConfigured = ch.delivery.status === 'not_configured';
    return res.status(isNotConfigured ? 503 : 502).json({
      success: false,
      code: isNotConfigured ? 'EMAIL_PROVIDER_NOT_CONFIGURED' : 'EMAIL_DELIVERY_FAILED',
      emailMasked: ch.emailMasked,
      delivery: ch.delivery,
      error:
        ch.delivery.error ||
        (isNotConfigured
          ? 'لم يتم تهيئة مزود البريد الأمني على الخادم (RESEND_API_KEY / BREVO_API_KEY / SECURITY_MAIL_WEBHOOK_URL).'
          : 'فشل إرسال رمز التحقق عبر مزود البريد الخادمي.'),
    });
  }
  return res.json({
    success: true,
    challengeId: ch.challengeId,
    expiresAt: ch.expiresAt,
    emailMasked: ch.emailMasked,
    delivery: ch.delivery,
  });
});

app.post('/api/owner-security/email/verify-otp', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!requireAdminAuth(req, res)) return;
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const { challengeId, otpCode } = req.body || {};
  const verified = await verifyAndConsumeEmailChallenge({
    challengeId: String(challengeId || ''),
    otpCode: String(otpCode || ''),
    expectedPurpose: 'email_verify',
    hmacSecret: getHmacSecret(),
    ip: getClientIp(req),
  });
  if (!verified.ok) {
    return res.status(verified.statusCode || 403).json({ success: false, error: verified.error });
  }
  return res.json({ success: true, emailVerified: true });
});

app.post('/api/owner-security/email/change-request', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!requireAdminAuth(req, res)) return;
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const sensAuth = await verifySensitiveOwnerAuth(req, res);
  if (!sensAuth.ok) return;

  const ip = getClientIp(req);
  const rl = checkSlidingWindowLimit('ownerEmailOtpSend', ip, 8, 10 * 60 * 1000);
  if (!rl.allowed) {
    return res.status(429).json({
      success: false,
      code: 'OTP_RATE_LIMITED',
      retryAfterSeconds: rl.retryAfterSeconds,
      error: `تم تجاوز حد إرسال رموز التحقق مؤقتاً. يرجى المحاولة بعد ${rl.retryAfterSeconds} ثانية.`,
    });
  }

  const newEmail = String(req.body?.newEmail || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
    return res.status(400).json({ success: false, error: 'صيغة البريد الإلكتروني الجديد غير صالحة.' });
  }

  const ch = await createEmailVerificationChallenge({
    purpose: 'email_change',
    targetEmail: newEmail,
    pendingNewEmail: newEmail,
    hmacSecret: getHmacSecret(),
    ip,
  });
  if (!ch.delivery.sent || ch.delivery.status !== 'sent') {
    const isNotConfigured = ch.delivery.status === 'not_configured';
    return res.status(isNotConfigured ? 503 : 502).json({
      success: false,
      code: isNotConfigured ? 'EMAIL_PROVIDER_NOT_CONFIGURED' : 'EMAIL_DELIVERY_FAILED',
      emailMasked: ch.emailMasked,
      delivery: ch.delivery,
      error:
        ch.delivery.error ||
        (isNotConfigured
          ? 'لم يتم تهيئة مزود البريد الأمني على الخادم (RESEND_API_KEY / BREVO_API_KEY / SECURITY_MAIL_WEBHOOK_URL).'
          : 'فشل إرسال رمز التحقق إلى البريد الجديد عبر مزود البريد الخادمي.'),
    });
  }
  const confirmToken = issueSignedSingleUseToken('ownproof1', `emailchg:${newEmail}`, 15 * 60 * 1000, getHmacSecret());
  return res.json({
    success: true,
    challengeId: ch.challengeId,
    confirmToken,
    expiresAt: ch.expiresAt,
    emailMasked: ch.emailMasked,
    delivery: ch.delivery,
  });
});

app.post('/api/owner-security/email/change-confirm', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const hmacSecret = getHmacSecret();
  const { newEmail, challengeId, otpCode, confirmToken } = req.body || {};
  const tokenCheck = await verifyAndConsumeSignedSingleUseToken(String(confirmToken || ''), 'ownproof1', hmacSecret);
  if (!tokenCheck.valid || tokenCheck.payloadPart !== `emailchg:${String(newEmail || '').trim().toLowerCase()}`) {
    return res.status(403).json({ success: false, error: 'تصريح تغيير البريد غير صالح أو منتهي الصلاحية.' });
  }

  const updated = await updateVerifiedOwnerEmail({
    newEmail: String(newEmail || ''),
    newEmailChallengeId: String(challengeId || ''),
    newEmailOtp: String(otpCode || ''),
    hmacSecret,
    ip: getClientIp(req),
  });
  if (!updated.ok || !updated.ownerEmail) {
    return res.status(updated.statusCode || 403).json({ success: false, error: updated.error });
  }
  await updateLockedOwnerLoginEmailInStore(updated.ownerEmail).catch(() => {});
  return res.json({ success: true, ownerEmail: updated.ownerEmail });
});

// Recovery Codes, Independent Passphrase & Protection Settings (Master-Key gated)
app.post('/api/owner-security/recovery-codes/regenerate', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  await syncOwnerProtectionIfStale(false).catch(() => {});
  if (hasActiveMasterKey() || getOwnerProtectionEnforcementState().ownerIdentityInitialized) {
    const sensAuth = await verifySensitiveOwnerAuth(req, res);
    if (!sensAuth.ok) return;
  }
  const gen = await generateAndStoreRecoveryCodes(getClientIp(req));
  if (!gen.ok) {
    return res.status(503).json({ success: false, error: gen.error });
  }
  return res.json({
    success: true,
    recoveryCodes: gen.plaintextCodes,
    message: 'تم توليد 10 رموز استعادة طوارئ رقمية جديدة (تُعرض لمرة واحدة فقط).',
  });
});

app.post('/api/owner-security/passphrase/set', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  await syncOwnerProtectionIfStale(false).catch(() => {});
  if (hasActiveMasterKey() || getOwnerProtectionEnforcementState().ownerIdentityInitialized) {
    const sensAuth = await verifySensitiveOwnerAuth(req, res);
    if (!sensAuth.ok) return;
  }
  const resSet = await setIndependentOwnerPassphrase(String(req.body?.passphrase || ''), getClientIp(req));
  if (!resSet.ok) {
    return res.status(resSet.statusCode || 400).json({ success: false, error: resSet.error });
  }
  return res.json({ success: true, message: 'تم حفظ عبارة الاستعادة المستقلة للمالك (14+ محرفاً) بتشفير Argon2id.' });
});

app.post('/api/owner-security/settings/update', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const sensAuth = await verifySensitiveOwnerAuth(req, res);
  if (!sensAuth.ok) return;

  const upd = await updateOwnerProtectionSettings({
    enforceTrustedDeviceVerification: req.body?.enforceTrustedDeviceVerification,
    ip: getClientIp(req),
  });
  if (!upd.ok) {
    return res.status(upd.statusCode || 503).json({ success: false, error: upd.error });
  }
  return res.json({ success: true });
});

// Layer D — Security Data Export with Mandatory 7-Day Delay on Untrusted Devices
app.post('/api/owner-security/export/request', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const hmacSecret = getValidatedHmacSecret() || '';
  const cookies = parseCookies(req);
  const devCheck = verifyTrustedDeviceToken(cookies[TRUSTED_DEVICE_COOKIE_NAME], hmacSecret);
  const ip = getClientIp(req);

  const reqRes = await requestSecurityDataExport({
    deviceTrusted: devCheck.valid,
    ip,
  });
  if (!reqRes.ok || !reqRes.exportRecord) {
    return res.status(reqRes.statusCode || 503).json({ success: false, error: reqRes.error });
  }

  if (!reqRes.immediate) {
    return res.status(202).json({
      success: true,
      delayed: true,
      exportId: reqRes.exportRecord.exportId,
      unlocksAt: reqRes.exportRecord.unlockAt,
      waitRemainingMs: Math.max(0, reqRes.exportRecord.unlockAt - Date.now()),
      message: 'هذا الجهاز غير موثوق — تم تطبيق تأخير أمني إلزامي لمدة 7 أيام قبل تنزيل بيانات الأمان.',
    });
  }

  return res.json({
    success: true,
    delayed: false,
    exportId: reqRes.exportRecord.exportId,
    unlocksAt: reqRes.exportRecord.unlockAt,
    message: 'حزمة تصدير بيانات الأمان جاهزة للتنزيل الفوري من جهازك الموثوق.',
  });
});

app.get('/api/owner-security/export/download/:exportId', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const consume = await checkAndConsumeSecurityExport({
    exportId: req.params.exportId,
    ip: getClientIp(req),
  });
  if (!consume.ok) {
    return res.status(consume.statusCode || 403).json({
      success: false,
      unlocksAt: consume.unlocksAt,
      waitRemainingMs: consume.waitRemainingMs,
      error: consume.error,
    });
  }
  const currentCookie = extractSessionTokenFromReq(req);
  const currentSessionId = currentCookie ? verifySignedSession(currentCookie) : null;
  const hmacSecret = getValidatedHmacSecret() || '';
  const devCheck = verifyTrustedDeviceToken(parseCookies(req)[TRUSTED_DEVICE_COOKIE_NAME], hmacSecret);
  return res.json({
    success: true,
    exportedAt: new Date().toISOString(),
    exportId: consume.exportRecord?.exportId,
    overview: getOwnerSecurityCenterOverview(currentSessionId, devCheck.valid ? devCheck.deviceId || null : null),
    auditLogs: getSecurityAuditLogs(200).entries,
  });
});

// Independent Owner Emergency Recovery (Works even if PIN, Secret Access Code, Admin Session & Primary Phone are ALL lost/compromised)
app.get('/api/owner-security/recovery/status', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const ip = getClientIp(req);
  const lockState = checkLockout('ownerRecovery', ip);
  const prot = getOwnerProtectionEnforcementState();
  const delivery = getEmailDeliveryStatus();
  return res.json({
    success: true,
    ownerEmailMasked: maskEmailAddress(getLockedOwnerEmail()),
    emailDeliveryConfigured: delivery.configured,
    emailProvider: delivery.provider,
    hasActiveMasterKey: prot.hasActiveMasterKey,
    hasSecondaryRecovery: prot.hasSecondaryRecovery,
    lockedOut: lockState.locked,
    remainingSeconds: lockState.remainingSeconds,
  });
});

app.post('/api/owner-security/recovery/initiate', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = getClientIp(req);
  const lockState = checkLockout('ownerRecovery', ip);
  if (lockState.locked) {
    return res.status(429).json({
      success: false,
      lockedOut: true,
      remainingSeconds: lockState.remainingSeconds,
      error: `تم قفل استعادة الطوارئ مؤقتاً لمدة ${lockState.remainingSeconds} ثانية.`,
    });
  }
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const ch = await createEmailVerificationChallenge({
    purpose: 'owner_recovery',
    hmacSecret: getHmacSecret(),
    ip,
  });
  appendSecurityAuditEvent({
    event: 'OWNER_EMERGENCY_RECOVERY_INITIATED',
    severity: 'critical',
    actor: getLockedOwnerEmail(),
    ip,
    summary: `بدء طلب استعادة ملكية طارئة مستقل من ${ip}.`,
  });
  return res.json({
    success: true,
    challengeId: ch.challengeId,
    expiresAt: ch.expiresAt,
    emailMasked: ch.emailMasked,
    delivery: ch.delivery,
    hasSecondaryRecovery: hasSecondaryOwnerRecoveryFactor(),
  });
});

app.post('/api/owner-security/recovery/manual-review/request', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('manualRecoveryReq', ip, 5, 15 * 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({
      success: false,
      error: `محاولات كثيرة، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.`,
    });
  }
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const result = await createManualRecoveryRequest({
    reason: String(req.body?.reason || ''),
    contactNote: typeof req.body?.contactNote === 'string' ? req.body.contactNote : undefined,
    ip,
  });
  if (!result.ok) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  return res.status(202).json({
    success: true,
    status: 'pending_manual_review',
    request: result.request,
    message: 'تم تسجيل طلب المراجعة اليدوية بنجاح (Pending Manual Review). لا يتم فتح الحساب تلقائياً.',
  });
});

app.post('/api/owner-security/recovery/manual-review/resolve', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const sensAuth = await verifySensitiveOwnerAuth(req, res);
  if (!sensAuth.ok) return;
  const decision = req.body?.decision === 'approved_by_owner' ? 'approved_by_owner' : 'rejected';
  const result = await resolveManualRecoveryRequest({
    requestId: String(req.body?.requestId || ''),
    decision,
    ip: getClientIp(req),
  });
  if (!result.ok) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  return res.json({ success: true, request: result.request });
});

app.post('/api/owner-security/recovery/execute', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = getClientIp(req);
  const globalLock = checkGlobalAuthLockout('ownerRecovery');
  if (globalLock.locked) {
    return res.status(429).json({
      success: false,
      lockedOut: true,
      remainingSeconds: globalLock.remainingSeconds,
      error: `تم تجميد بوابة الاستعادة الطارئة مؤقتاً لمدة ${globalLock.remainingSeconds} ثانية.`,
    });
  }
  const lockState = checkLockout('ownerRecovery', ip);
  if (lockState.locked) {
    return res.status(429).json({
      success: false,
      lockedOut: true,
      remainingSeconds: lockState.remainingSeconds,
      error: `محاولات فاشلة متكررة: تم قفل الاستعادة مؤقتاً لمدة ${lockState.remainingSeconds} ثانية.`,
    });
  }

  await syncCentralSecurityIfStale(true).catch(() => {});
  await syncOwnerProtectionIfStale(false).catch(() => {});
  const hmacSecret = getHmacSecret();
  const hasSecondary = hasSecondaryOwnerRecoveryFactor();

  const {
    challengeId,
    emailOtp,
    recoveryCode,
    ownerPassphrase,
    newPin,
    newAccessCode,
    revokeAllTrustedDevices,
    revokeLostMasterKeys,
  } = req.body || {};

  // Layer C: Gmail notifications only — email OTP alone MUST NEVER execute recovery!
  // Ultimate recovery strictly requires a verified secondary cryptographic factor (8-digit Recovery Code or 14+ char Recovery Passphrase).
  if (!hasSecondary || (!recoveryCode && !ownerPassphrase)) {
    recordFailedAttempt('ownerRecovery', ip, 5, 60000);
    appendSecurityAuditEvent({
      event: 'RECOVERY_EMAIL_ONLY_BLOCKED',
      severity: 'warning',
      actor: getLockedOwnerEmail(),
      ip,
      summary: 'رفض محاولة استعادة عبر البريد فقط بدون عامل ثانوي (رمز استعادة أو عبارة مرور مستقلة).',
    });
    return res.status(403).json({
      success: false,
      requiresManualReviewFallback: !hasSecondary,
      error: !hasSecondary
        ? 'لا يوجد عامل استعادة ثانوي مُفعّل — البريد للتنبيهات فقط. يرجى تقديم طلب مراجعة يدوية (Pending Manual Review).'
        : 'البريد الإلكتروني للتنبيهات فقط ولا ينفذ الاستعادة؛ يلزم رمز الاستعادة (8 أرقام) أو عبارة الاستعادة المستقلة.',
    });
  }

  if (challengeId && emailOtp) {
    const otpRes = await verifyAndConsumeEmailChallenge({
      challengeId: String(challengeId),
      otpCode: String(emailOtp),
      expectedPurpose: 'owner_recovery',
      hmacSecret,
      ip,
    });
    if (!otpRes.ok) {
      const fail = recordFailedAttempt('ownerRecovery', ip, 5, 60000);
      recordGlobalFailedAuth('ownerRecovery', 15, 15 * 60 * 1000, 15 * 60 * 1000);
      return res.status(otpRes.statusCode || 403).json({
        success: false,
        attemptsLeft: fail.attemptsLeft,
        error: otpRes.error,
      });
    }
  }

  const secRes = await verifyIndependentOwnerProof({
    recoveryCode: typeof recoveryCode === 'string' ? recoveryCode : undefined,
    ownerPassphrase: typeof ownerPassphrase === 'string' ? ownerPassphrase : undefined,
    hmacSecret,
    ip,
  });
  if (!secRes.ok) {
    const fail = recordFailedAttempt('ownerRecovery', ip, 5, 60000);
    recordGlobalFailedAuth('ownerRecovery', 15, 15 * 60 * 1000, 15 * 60 * 1000);
    return res.status(403).json({
      success: false,
      attemptsLeft: fail.attemptsLeft,
      error: secRes.error,
    });
  }

  const cleanNewPin = typeof newPin === 'string' ? newPin.trim() : '';
  const cleanNewAccessCode = typeof newAccessCode === 'string' ? newAccessCode.trim() : '';
  if (!cleanNewPin && !cleanNewAccessCode) {
    return res.status(400).json({
      success: false,
      error: 'يرجى تحديد رمز PIN جديد (6 أرقام) و/أو رمز وصول سري جديد.',
    });
  }
  if (cleanNewPin && !/^\d{6}$/.test(cleanNewPin)) {
    return res.status(400).json({ success: false, error: 'يجب أن يتكون رمز PIN الجديد من 6 أرقام بالضبط.' });
  }
  if (cleanNewAccessCode && cleanNewAccessCode.length < 4) {
    return res.status(400).json({ success: false, error: 'يجب أن يتكون رمز الوصول السري الجديد من 4 محارف على الأقل.' });
  }

  if (!centralSecurityConfig) {
    await initCentralSecurityConfig();
  }
  if (!centralSecurityConfig) {
    return res.status(503).json({
      success: false,
      code: 'OWNER_BOOTSTRAP_NOT_CONFIGURED',
      error:
        'تعذر إتمام التحديث: إعدادات أمان المالك غير مهيأة على الخادم. اربط Firestore أو اضبط ECHOX_BOOTSTRAP_ACCESS_HASH وECHOX_BOOTSTRAP_PIN_HASH.',
    });
  }
  const snapshot: CentralSecurityConfig = {
    ...centralSecurityConfig,
    history: [...(centralSecurityConfig.history || [])],
  };

  if (cleanNewPin) {
    const pinHash = await argon2.hash(cleanNewPin, { type: argon2.argon2id });
    centralSecurityConfig!.pin_argon2 = pinHash;
    const legacyLock: OwnerLockConfigData = {
      lock_type: 'pin',
      lock_hash: pinHash,
      code_hash: pinHash,
      updated_at: new Date().toISOString(),
      failed_attempts: [],
    };
    await savePersistentJson(CLOUD_OWNER_LOCK_KEY, OWNER_LOCK_FILE, legacyLock, { allowEphemeral: true });
    ownerLockConfig = legacyLock;
  }
  if (cleanNewAccessCode) {
    centralSecurityConfig!.access_code_argon2 = await argon2.hash(cleanNewAccessCode, { type: argon2.argon2id });
  }

  centralSecurityConfig!.min_session_valid_after = Date.now() + 1;
  centralSecurityConfig!.updated_at = new Date().toISOString();
  centralSecurityConfig!.history = [
    { type: 'EMERGENCY_OWNER_RECOVERY', timestamp: new Date().toISOString() },
    ...(centralSecurityConfig!.history || []),
  ].slice(0, 10);

  const persistRes = await persistCentralSecurityConfig(centralSecurityConfig!);
  if (!persistRes.ok) {
    centralSecurityConfig = snapshot;
    return res.status(503).json({ success: false, error: persistRes.error });
  }

  activeSessions.clear();
  const completion = await recordEmergencyRecoveryCompletion({
    revokeAllTrustedDevices: revokeAllTrustedDevices !== false,
    revokeLostMasterKeys: revokeLostMasterKeys !== false,
    ip,
  });
  if (!completion.ok) {
    return res.status(completion.statusCode || 503).json({ success: false, error: completion.error });
  }

  resetBucket('ownerRecovery', ip);
  resetBucket('pin', ip);
  resetBucket('accessCode', ip);

  const recoveryOnboardingToken = issueSignedSingleUseToken('recboard1', 'replace_master_key', 10 * 60 * 1000, hmacSecret);

  res.setHeader('Set-Cookie', [
    buildSessionCookie(req, '', 0),
    buildCsrfCookie(req, '', 0),
    buildRefreshCookie(req, '', 0),
    buildTrustedDeviceCookieHeader('', {
      isHttps: isHttpsRequest(req),
      sameSiteNone: isHttpsRequest(req) && isAiStudioPreviewRequest(req),
      maxAgeSeconds: 0,
    }),
  ]);

  return res.json({
    success: true,
    revokedSessions: completion.revokedSessions,
    revokedDevices: completion.revokedDevices,
    revokedMasterKeys: completion.revokedMasterKeys,
    recoveryOnboardingToken,
    message: 'تمت استعادة ملكية المنصة بنجاح وإعادة تعيين الاعتماد وإبطال جميع الجلسات والمفاتيح السابقة.',
  });
});

// ==========================================
// 💳 ECHOX PROFESSIONAL PAYMENT SYSTEM APIS
// ==========================================

function requireAdminAuth(req: Request, res: Response): { email: string; rawSessionId: string } | null {
  const session = resolveSessionRecord(req);
  if (!session) {
    res.status(401).json({ error: 'وصول مرفوض: جلسة مركز التحكم مطلوبة أو منتهية.' });
    return null;
  }
  if (!isAuthorizedOwnerEmail(session.email) || !session.owner || !session.codeVerified) {
    res.status(403).json({ error: 'وصول غير مصرح به: صلاحيات مركز التحكم مطلوبة.' });
    return null;
  }

  const isMutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());
  if (isMutating) {
    const reqOrigin = (req.headers.origin as string) || '';
    const hostHeader = req.get('host') || '';
    if (reqOrigin && !isAllowedOrigin(reqOrigin)) {
      let sameHost = false;
      try {
        sameHost = new URL(reqOrigin).host === hostHeader;
      } catch {
        sameHost = false;
      }
      if (!sameHost) {
        appendSecurityAuditEvent({
          event: 'CSRF_ORIGIN_BLOCKED',
          severity: 'critical',
          actor: session.email,
          ip: getClientIp(req),
          summary: `حظر طلب تعديل إداري من مصدر غير موثوق (${req.path}).`,
        });
        res.status(403).json({ error: 'حماية CSRF: مصدر الطلب غير مسموح به.' });
        return null;
      }
    }

    const csrfHeader = String(req.headers['x-csrf-token'] || '');
    const cookies = parseCookies(req);
    const csrfCookie = cookies['echox_csrf'];
    const cookieMismatch = Boolean(csrfCookie && csrfCookie !== csrfHeader);
    if (!verifyCsrfToken(csrfHeader, session.rawSessionId) || cookieMismatch) {
      appendSecurityAuditEvent({
        event: 'CSRF_TOKEN_REJECTED',
        severity: 'critical',
        actor: session.email,
        ip: getClientIp(req),
        summary: `حظر طلب تعديل إداري لغياب أو عدم تطابق رمز CSRF (${req.path}).`,
      });
      res.status(403).json({ error: 'رمز الحماية CSRF مفقود أو غير صالح — يرجى تجديد الجلسة.' });
      return null;
    }
  }

  return { email: session.email, rawSessionId: session.rawSessionId };
}

// 1. Public Payment Config (never exposes server secrets or RIB/IBAN)
app.get('/api/payments/config', async (_req: Request, res: Response) => {
  await syncPaymentDbIfStale(false).catch(() => {});
  return res.json(getPublicPaymentConfig());
});

// 1.1 On-demand Poste Tunisienne / CCP Transfer Details (served ONLY when customer selects this method and bank seal is valid)
app.get('/api/payments/poste-ccp/details', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('posteCcpDetails', ip, 30, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: `تم تجاوز الحد المسموح، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` });
  }
  res.setHeader('Cache-Control', 'no-store');
  await syncPaymentDbIfStale(false).catch(() => {});
  const detailsRes = getPosteCcpTransferDetails();
  if (!detailsRes.ok || !detailsRes.details) {
    return res.status(detailsRes.statusCode || 403).json({ success: false, error: detailsRes.error });
  }
  return res.json({ success: true, details: detailsRes.details });
});

// 2. Catalog Price Sync (Admin only can overwrite catalog prices)
app.post('/api/admin/payments/catalog-sync', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  const { products } = req.body || {};
  const result = await syncCatalogSnapshot(products);
  if (!result.ok) {
    return res.status(result.statusCode || 503).json({ success: false, error: result.error });
  }
  return res.json({ success: true });
});

// 2.1 Server Authoritative Quote & Price Check
app.post('/api/payments/quote', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('paymentQuote', ip, 45, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: `تم تجاوز الحد المسموح، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` });
  }
  res.setHeader('Cache-Control', 'no-store');
  await syncPaymentDbIfStale(false).catch(() => {});
  const quote = calculateServerOrderQuote(req.body || {});
  if (!quote.ok && quote.code !== 'PRICE_CHANGED') {
    return res.status(quote.statusCode || 400).json({
      success: false,
      code: quote.code,
      error: quote.error,
    });
  }
  return res.json({
    success: true,
    priceChanged: quote.code === 'PRICE_CHANGED',
    code: quote.code,
    message: quote.code === 'PRICE_CHANGED' ? quote.error : undefined,
    updatedPrices: quote.updatedPrices,
    verifiedItems: quote.verifiedItems,
    subtotal: quote.subtotal,
    discount: quote.discount,
    coupon: quote.coupon,
    taxAmount: quote.taxAmount,
    shippingFee: quote.shippingFee,
    estimatedDelivery: quote.estimatedDelivery,
    freeShippingApplied: quote.freeShippingApplied,
    totalAmount: quote.totalAmount,
    currency: quote.currency,
  });
});

// 2.2 Server Coupon Validation
app.post('/api/payments/apply-coupon', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('applyCoupon', ip, 30, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: `تم تجاوز الحد المسموح، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` });
  }
  res.setHeader('Cache-Control', 'no-store');
  await syncPaymentDbIfStale(false).catch(() => {});
  const couponCode = typeof req.body?.couponCode === 'string' ? req.body.couponCode.trim() : '';
  if (!couponCode) {
    return res.status(400).json({ success: false, code: 'INVALID_COUPON', error: 'يرجى إدخال كود الخصم.' });
  }
  let subtotal = Number(req.body?.subtotal || 0);
  if (Array.isArray(req.body?.items) && req.body.items.length > 0) {
    const q = calculateServerOrderQuote({ items: req.body.items });
    if (typeof q.subtotal === 'number') {
      subtotal = q.subtotal;
    } else if (!q.ok) {
      return res.status(q.statusCode || 400).json({ success: false, code: q.code, error: q.error });
    }
  }
  const check = validateCouponServer({ couponCode, subtotal });
  if (!check.ok) {
    return res.status(check.statusCode || 400).json({
      success: false,
      code: check.code,
      error: check.error,
    });
  }
  return res.json({
    success: true,
    discount: check.discount,
    coupon: check.coupon,
    subtotal,
  });
});

// 2.3 Timeout / Idempotent Checkout Recovery Status
app.post('/api/payments/checkout/status', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('checkoutRecovery', ip, 30, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: `تم تجاوز الحد المسموح، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` });
  }
  res.setHeader('Cache-Control', 'no-store');
  const clientRequestId = typeof req.body?.clientRequestId === 'string' ? req.body.clientRequestId : '';
  const recovered = await recoverCheckoutByRequestId(clientRequestId);
  if (!recovered.ok) {
    return res.status(400).json({ success: false, found: false, error: 'معرف الطلب المؤقت غير صالح.' });
  }
  return res.json(recovered);
});

app.get('/api/payments/checkout/status/:requestId', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('checkoutRecovery', ip, 30, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: `تم تجاوز الحد المسموح، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` });
  }
  res.setHeader('Cache-Control', 'no-store');
  const recovered = await recoverCheckoutByRequestId(String(req.params.requestId || ''));
  if (!recovered.ok) {
    return res.status(400).json({ success: false, found: false, error: 'معرف الطلب المؤقت غير صالح.' });
  }
  return res.json(recovered);
});

// 3. Server-Verified Multi-Vendor Checkout (Rate limited per IP)
app.post('/api/payments/checkout', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('checkout', ip, 20, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: `تم تجاوز حد الطلبات، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` });
  }
  try {
    const custSess = resolveCustomerSession(req);
    const reqLang = extractCustomerLang(req);
    const enforceCheckoutConsent = Boolean(
      req.headers.origin ||
        req.headers.referer ||
        req.body?.legalConsent !== undefined ||
        req.body?.requireLegalConsent === true
    );
    let verifiedConsentRecord: ReturnType<typeof validateExplicitConsentPayload> extends infer T
      ? T extends { ok: true; record: infer R }
        ? R | undefined
        : never
      : never;

    if (enforceCheckoutConsent) {
      const policyMeta = getStoreLegalPolicyMeta();
      const consentCheck = validateExplicitConsentPayload(req.body?.legalConsent, reqLang, {
        source: 'checkout_order',
        policyVersion: policyMeta.policyVersion,
        requireReturns: true,
      });
      if (!consentCheck.ok) {
        return res.status(consentCheck.statusCode).json({
          success: false,
          code: 'LEGAL_CONSENT_REQUIRED',
          error: consentCheck.error,
        });
      }
      verifiedConsentRecord = consentCheck.record;
    }

    const result = await processServerCheckout({
      ...(req.body || {}),
      customerId: custSess?.customerId || undefined,
      origin: getRequestOrigin(req),
      actorIp: ip,
      ...(verifiedConsentRecord ? { legalConsent: verifiedConsentRecord } : {}),
    });
    if (!result.ok) {
      if ((result.statusCode || 400) >= 400 && /تلاعب|ملف|SVG|صورة/i.test(result.error || '')) {
        emitSecurityAlertRateLimited(`checkout_sec_${ip}`, {
          severity: 'critical',
          title: '🚨 صد محاولة تلاعب في الدفع أو الأسعار',
          body: `${result.error} (IP: ${ip})`,
          url: '/owner/dashboard',
        });
      }
      return res.status(result.statusCode || 400).json({
        success: false,
        code: result.code,
        error: result.error,
        ...(result.updatedPrices ? { updatedPrices: result.updatedPrices } : {}),
        ...(result.updatedQuote ? { updatedQuote: result.updatedQuote } : {}),
      });
    }
    if (result.order) {
      const ord = result.order;
      if (verifiedConsentRecord) {
        await recordLegalConsentEvent({
          source: 'checkout_order',
          actorType: custSess ? 'customer' : 'guest',
          actorId: custSess?.customerId || ord.customerPhone,
          actorLabel: ord.customerName,
          trackingNumber: ord.trackingNumber,
          termsAccepted: verifiedConsentRecord.termsAccepted,
          privacyAccepted: verifiedConsentRecord.privacyAccepted,
          returnsAccepted: verifiedConsentRecord.returnsAccepted,
          termsVersion: verifiedConsentRecord.termsVersion,
          privacyVersion: verifiedConsentRecord.privacyVersion,
          language: verifiedConsentRecord.language,
          ipMasked: maskIpForAudit(ip),
          acceptedAt: verifiedConsentRecord.acceptedAt,
        }).catch(() => {});
      }
      const govLabel = getGovernorateName(ord.shippingAddress?.governorate || '', 'ar');
      const delLabel = ord.shippingAddress?.delegation || ord.shippingAddress?.city || '';
      emitAdminNotification({
        category: 'order',
        severity: 'success',
        title: `🛒 طلب جديد #${ord.trackingNumber}`,
        body: `${ord.customerName} — ${ord.totalAmount} د.ت (${govLabel}${delLabel ? ` · ${delLabel}` : ''})`,
        url: '/owner/dashboard',
        meta: { trackingNumber: ord.trackingNumber, total: ord.totalAmount },
      });
    }
    return res.json({
      success: true,
      order: result.order,
      transaction: result.transaction,
      paymentUrl: result.paymentUrl,
      ...(result.trackingToken ? { trackingToken: result.trackingToken } : {}),
      ...(result.transferDetails ? { transferDetails: result.transferDetails } : {}),
    });
  } catch (err: any) {
    console.error('[Payments] Checkout error:', err);
    return res.status(500).json({ success: false, error: 'تعذر إتمام عملية الدفع على الخادم.' });
  }
});

// 4. Customer Submit Poste Tunisienne / CCP or Bank Transfer Proof (Rate limited per IP)
const handleTransferProofSubmit = async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('bankProof', ip, 20, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: `تم تجاوز حد الإرسال، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` });
  }
  const sess = resolveSessionRecord(req);
  const isAdmin = Boolean(sess && sess.codeVerified);
  const custSess = resolveCustomerSession(req);
  const trackingToken = String(
    req.body?.trackingToken || req.headers['x-tracking-token'] || req.query?.token || ''
  ).trim();

  const result = await submitBankTransferProof({
    ...(req.body || {}),
    trackingToken: trackingToken || undefined,
    customerId: custSess?.customerId || undefined,
    isAdmin,
    actorIp: ip,
  });
  if (!result.ok) {
    if (/SVG|ملف|صورة/i.test(result.error || '')) {
      emitSecurityAlertRateLimited(`proof_sec_${ip}`, {
        severity: 'critical',
        title: '🚨 صد ملف مشبوه في إثبات التحويل',
        body: `${result.error} (IP: ${ip})`,
        url: '/owner/dashboard',
      });
    }
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  const isCcp = result.order?.paymentMethod === 'poste_ccp';
  emitAdminNotification({
    category: 'payment',
    severity: 'info',
    title: isCcp
      ? `📮 وصل تحويل البريد التونسي / CCP #${result.order?.trackingNumber || ''}`
      : `🏦 إثبات تحويل بنكي جديد #${result.order?.trackingNumber || ''}`,
    body: `المرسل: ${result.order?.customerName || 'زبون'} — بانتظار المراجعة اليدوية والتحقق من وصول الأموال.`,
    url: '/owner/dashboard',
  });
  return res.json({ success: true, order: result.order });
};

app.post('/api/payments/poste-ccp/proof', handleTransferProofSubmit);
app.post('/api/payments/bank-transfer/proof', handleTransferProofSubmit);

app.get('/api/payments/receipts/:fileName', async (req: Request, res: Response) => {
  const fileName = String(req.params.fileName || '').trim();
  const sess = resolveSessionRecord(req);
  const isAdmin = Boolean(sess && sess.email === OWNER_EMAIL && sess.owner && sess.codeVerified);
  const st = typeof req.query.st === 'string' ? req.query.st.trim() : '';
  const hmacSecret = getValidatedHmacSecret() || '';
  const hasValidSig = Boolean(st && hmacSecret && verifyTransferReceiptToken(fileName, st, hmacSecret));

  if (!isAdmin && !hasValidSig) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(st ? 403 : 401).json({
      success: false,
      error: 'صلاحية عرض وصل التحويل مفقودة أو غير صالحة.',
    });
  }

  const asset = await readStoredTransferReceipt(fileName);
  if (!asset) {
    return res.status(404).json({
      success: false,
      error: 'ملف وصل التحويل غير موجود.',
    });
  }

  const ifNoneMatch = String(req.headers['if-none-match'] || '').trim();
  if (ifNoneMatch && ifNoneMatch === asset.etag) {
    return res.status(304).end();
  }

  res.setHeader('Content-Type', asset.mime);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.setHeader('ETag', asset.etag);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Content-Length', String(asset.buffer.length));
  return res.status(200).send(asset.buffer);
});

// 5. Customer Request Cancellation / Refund
app.post('/api/payments/request-refund', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('refundReq', ip, 15, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: `تم تجاوز الحد المسموح، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` });
  }
  const custSess = resolveCustomerSession(req);
  const trackingToken = String(
    req.body?.trackingToken || req.headers['x-tracking-token'] || req.query?.token || ''
  ).trim();
  const result = await createCustomerRefundOrCancelRequest({
    ...(req.body || {}),
    trackingToken: trackingToken || undefined,
    customerId: custSess?.customerId || undefined,
  });
  if (!result.ok) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  emitAdminNotification({
    category: 'payment',
    severity: 'warning',
    title: '↩️ طلب إلغاء أو استرجاع من زبون',
    body: `رقم الطلب: ${result.refundRequest?.trackingNumber || ''} — ${result.refundRequest?.reason || ''}`,
    url: '/owner/dashboard',
  });
  return res.json({ success: true, refundRequest: result.refundRequest });
});

// 6. Server-Side Payment Webhook (Supports both GET silentWebhook & POST signed Webhook with per-order token)
const handleWebhookRoute = async (req: Request, res: Response) => {
  const provider = req.params.provider || 'konnect';
  const webhookToken = req.params.webhookToken || undefined;
  const sigHeader =
    (req.headers['x-konnect-signature'] as string) ||
    (req.headers['x-signature'] as string) ||
    (req.headers['x-webhook-signature'] as string);

  const result = await handlePaymentWebhook({
    provider,
    webhookToken,
    method: req.method === 'GET' ? 'GET' : 'POST',
    signatureHeader: sigHeader,
    rawBody: req.body,
    rawBodyText: (req as any).rawBodyText,
    query: req.query as Record<string, any>,
  });
  if (result.statusCode === 403) {
    emitSecurityAlertRateLimited(`webhook_sig_${provider}`, {
      severity: 'critical',
      title: `🚨 محاولة تزوير توقيع Webhook (${provider})`,
      body: `تم رفض إشعار دفع بتوقيع أو رمز غير صالح من ${getClientIp(req)}.`,
      url: '/owner/dashboard',
    });
  } else if (result.ok && !result.idempotentDuplicate && /Paid/i.test(result.message || '')) {
    emitAdminNotification({
      category: 'payment',
      severity: 'success',
      title: `💳 تأكيد دفع إلكتروني (${provider})`,
      body: `تم التحقق من دفع ناجح عبر البوابة: ${result.message || ''}`,
      url: '/owner/dashboard',
    });
  }
  return res.status(result.statusCode).json(result);
};

app.get('/api/payments/webhook/:provider/:webhookToken?', handleWebhookRoute);
app.post('/api/payments/webhook/:provider/:webhookToken?', handleWebhookRoute);

// 6.1 Authoritative Return Verification after Gateway Redirect (Konnect / Flouci)
app.get('/api/payments/verify-return', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('verifyReturn', ip, 30, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: `تم تجاوز الحد المسموح، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` });
  }
  res.setHeader('Cache-Control', 'no-store');
  const result = await verifyGatewayReturn({
    tracking: String(req.query.tracking || ''),
    paymentRef: String(req.query.payment_ref || req.query.payment_id || ''),
    provider: String(req.query.provider || ''),
  });
  if (!result.ok) {
    return res.status(result.statusCode || 404).json({ success: false, error: result.error });
  }
  if (result.paymentStatus === 'Paid') {
    emitAdminNotification({
      category: 'payment',
      severity: 'success',
      title: '💳 اكتمال دفع إلكتروني من الزبون',
      body: `الطلب/المساهمة #${result.order?.trackingNumber || result.supportTransaction?.id || ''} مدفوع ومؤكد.`,
      url: '/owner/dashboard',
    });
  }
  return res.json({ success: true, ...result });
});

// 7. Scoped Vendor Financial Ledger View (Strict Admin Auth + Vendor Data Isolation)
app.get('/api/vendor/:vendorId/financials', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  const vendorId = String(req.params.vendorId || '').trim();
  if (!vendorId) {
    return res.status(400).json({ error: 'معرف البائع مطلوب.' });
  }
  await syncPaymentDbIfStale(false).catch(() => {});
  return res.json(getScopedVendorFinancials(vendorId));
});

// 8. Independent Support ECHOX Endpoints (Rate limited per IP)
app.post('/api/support/contribute', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('supportContribute', ip, 15, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: `تم تجاوز حد الطلبات، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` });
  }
  try {
    const result = await createSupportContribution({
      ...(req.body || {}),
      origin: getRequestOrigin(req),
      actorIp: ip,
    });
    if (!result.ok) {
      return res.status(result.statusCode || 400).json({ success: false, error: result.error });
    }
    if (result.supportTransaction) {
      emitAdminNotification({
        category: 'payment',
        severity: 'success',
        title: '🤝 مساهمة دعم جديدة لمنصة NIAPOLOR',
        body: `${result.supportTransaction.supporterName || 'داعم'} — ${result.supportTransaction.amount} د.ت`,
        url: '/owner/dashboard',
      });
    }
    return res.json({
      success: true,
      supportTransaction: result.supportTransaction,
      paymentUrl: result.paymentUrl,
    });
  } catch (err: any) {
    console.error('[Support] Contribution error:', err);
    return res.status(500).json({ success: false, error: 'تعذر معالجة مساهمة الدعم حالياً.' });
  }
});

// 9. Admin Panel Payment Management Routes (Protected by requireAdminAuth)
app.get('/api/admin/payments/config', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  await syncPaymentDbIfStale(true).catch(() => {});
  return res.json(getAdminPaymentConfig());
});

app.put('/api/admin/payments/config', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  const body = req.body || {};

  // Step-Up Security Shield: Any change to bank account identity requires re-verifying PIN via Argon2id
  if (isBankIdentityChange(body.bankTransfer)) {
    if (isEnvLockedBank()) {
      return res.status(403).json({
        success: false,
        error: 'الحساب البنكي مقفول من متغيرات البيئة (LOCKED_BANK_IBAN) ولا يمكن تعديله من الموقع.',
      });
    }

    const ip = getClientIp(req);
    const lockState = checkLockout('bankPinConfirm', ip);
    if (lockState.locked) {
      return res.status(429).json({
        success: false,
        error: `تم قفل تعديل الحساب البنكي مؤقتاً، يرجى الانتظار ${lockState.remainingSeconds} ثانية.`,
      });
    }

    if (!centralSecurityConfig) {
      await initCentralSecurityConfig();
    }

    const confirmPin = typeof body.confirmPin === 'string' ? body.confirmPin.trim() : '';
    if (!confirmPin) {
      return res.status(403).json({
        success: false,
        requiresPinConfirmation: true,
        error: 'لتعديل بيانات الحساب البنكي أو فك تعليقه، يجب إدخال رمز الـ PIN الأمني للتأكيد.',
      });
    }

    let pinValid = false;
    try {
      pinValid = await argon2.verify(centralSecurityConfig!.pin_argon2, confirmPin);
    } catch {}

    if (!pinValid) {
      const fail = recordFailedAttempt('bankPinConfirm', ip, 3, 5 * 60 * 1000);
      emitSecurityAlertRateLimited(`bank_pin_${ip}`, {
        severity: 'critical',
        title: '🚨 محاولة فاشلة لتعديل الحساب البنكي (IBAN)',
        body: `إدخال PIN خاطئ عند محاولة تغيير الحساب البنكي من IP: ${ip}.`,
        url: '/owner/dashboard',
      });
      return res.status(403).json({
        success: false,
        requiresPinConfirmation: true,
        error: fail.locked
          ? 'محاولات PIN خاطئة متعددة! تم تجميد تعديل الحساب البنكي لمدة 5 دقائق.'
          : `رمز الـ PIN التأكيدي غير صحيح! المحاولات المتبقية: ${fail.attemptsLeft}`,
      });
    }

    resetBucket('bankPinConfirm', ip);
  }

  const bankChanged = isBankIdentityChange(body.bankTransfer);
  const result = await updateAdminPaymentConfig(body);
  if (!result.ok) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  appendSecurityAuditEvent({
    event: bankChanged ? 'BANK_IDENTITY_MODIFIED' : 'PAYMENT_CONFIG_UPDATED',
    severity: bankChanged ? 'warning' : 'info',
    actor: OWNER_EMAIL,
    ip: getClientIp(req),
    summary: bankChanged
      ? 'تحديث بيانات الحساب البنكي وإعادة ختم RIB Integrity Seal بعد تأكيد PIN.'
      : 'تحديث إعدادات بوابات الدفع والعمولات.',
  });
  emitAdminNotification({
    category: 'activity',
    severity: 'info',
    title: '💳 تحديث إعدادات الدفع في غرفة التحكم',
    body: 'تم حفظ إعدادات بوابات الدفع والتسوية والعمولات.',
    url: '/owner/dashboard',
  });
  return res.json({ success: true, config: result.config });
});

app.post('/api/admin/payments/test-gateway', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  const check = await testOnlineGatewayConnection();
  return res.json(check);
});

app.get('/api/admin/payments/overview', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  await syncPaymentDbIfStale(true).catch(() => {});
  return res.json(getAdminPaymentOverview());
});

app.post('/api/admin/payments/verify', async (req: Request, res: Response) => {
  const admin = requireAdminAuth(req, res);
  if (!admin) return;
  const result = await adminVerifyPayment({
    ...(req.body || {}),
    adminEmail: admin.email,
  });
  if (!result.ok) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  appendSecurityAuditEvent({
    event: 'PAYMENT_VERIFICATION_DECISION',
    severity: 'info',
    actor: admin.email,
    ip: getClientIp(req),
    summary: `اعتماد/مراجعة دفع الطلب ${result.order?.trackingNumber || req.body?.orderId || ''}.`,
    meta: { action: String(req.body?.action || 'verify') },
  });
  return res.json({ success: true, order: result.order, transaction: result.transaction });
});

app.post('/api/admin/payments/refund', async (req: Request, res: Response) => {
  const admin = requireAdminAuth(req, res);
  if (!admin) return;
  const result = await adminProcessRefundOrCancel(req.body || {});
  if (!result.ok) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  appendSecurityAuditEvent({
    event: 'PAYMENT_REFUND_OR_CANCEL',
    severity: 'warning',
    actor: admin.email,
    ip: getClientIp(req),
    summary: `معالجة طلب استرجاع/إلغاء (${result.order?.trackingNumber || req.body?.orderId || ''}).`,
  });
  return res.json({ success: true, order: result.order });
});

app.post('/api/admin/payments/vendor-payout', async (req: Request, res: Response) => {
  const admin = requireAdminAuth(req, res);
  if (!admin) return;
  const { vendorId, settlementNote } = req.body || {};
  if (!vendorId) {
    return res.status(400).json({ success: false, error: 'معرف البائع مطلوب.' });
  }
  const result = await adminSettleVendorPayout(vendorId, settlementNote, admin.email);
  if (!result.ok) {
    return res.status(result.statusCode || 503).json({ success: false, error: result.error });
  }
  return res.json({ success: true, ...result });
});

app.post('/api/admin/support/verify', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  const { id, action } = req.body || {};
  const result = await adminVerifySupportTransaction(id, action);
  if (!result.ok) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  return res.json({ success: true, supportTransaction: result.supportTransaction });
});

const handleTrackOrderRequest = async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('trackOrder', ip, 15, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: `تم تجاوز الحد المسموح، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` });
  }
  res.setHeader('Cache-Control', 'no-store');
  await syncPaymentDbIfStale(true).catch(() => {});
  const sess = resolveSessionRecord(req);
  const isAdmin = Boolean(
    sess && isAuthorizedOwnerEmail(sess.email) && sess.owner && sess.codeVerified
  );
  const custSess = resolveCustomerSession(req);
  const code = String(req.params.code || req.body?.trackingNumber || req.body?.code || '').trim();
  const trackingToken = String(
    req.headers['x-tracking-token'] || req.body?.trackingToken || req.query?.token || ''
  ).trim();
  const result = trackPublicOrder(code, {
    isAdmin,
    customerId: custSess?.customerId || undefined,
    trackingToken: trackingToken || undefined,
  });
  if (!result.ok) {
    return res.status(result.statusCode || 404).json({ success: false, error: result.error });
  }
  return res.json({ success: true, order: result.order });
};

app.get('/api/payments/track/:code', handleTrackOrderRequest);
app.post('/api/payments/track', handleTrackOrderRequest);

app.get('/api/admin/orders', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  await syncPaymentDbIfStale(true).catch(() => {});
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  const paymentStatus = typeof req.query.paymentStatus === 'string' ? req.query.paymentStatus : undefined;
  const orders = getAdminOrdersFiltered({ q, status, paymentStatus });
  return res.json({ success: true, orders });
});

app.post('/api/admin/orders', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  const result = await adminCreateManualOrder(req.body || {});
  if (!result.ok) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  if (result.order) {
    emitAdminNotification({
      category: 'order',
      severity: 'info',
      title: `📝 إضافة طلب يدوي #${result.order.trackingNumber}`,
      body: `${result.order.customerName} — ${result.order.totalAmount} د.ت`,
      url: '/owner/dashboard',
    });
  }
  return res.json({ success: true, order: result.order });
});

app.patch('/api/admin/orders/:orderId/status', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  const { status, note, reason } = req.body || {};
  const result = await adminUpdateOrderStatus(req.params.orderId, status, note, reason);
  if (!result.ok) {
    return res.status(result.statusCode || 409).json({ success: false, error: result.error });
  }
  return res.json({ success: true, order: result.order });
});

app.delete('/api/admin/orders/:orderId', async (req: Request, res: Response) => {
  const admin = requireAdminAuth(req, res);
  if (!admin) return;
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('adminHardDelete', ip, 40, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({
      success: false,
      error: `تم تجاوز حد عمليات الحذف، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.`,
    });
  }
  const result = await adminDeleteOrder(req.params.orderId);
  if (!result.ok) {
    appendSecurityAuditEvent({
      event: result.statusCode === 409 ? 'ORDER_DELETE_BLOCKED_LEGAL_RETENTION' : 'ORDER_DELETE_FAILED',
      severity: 'warning',
      actor: admin.email,
      ip,
      summary: `رفض أو تعذر حذف الطلب (${req.params.orderId}): ${result.error || 'خطأ غير محدد'}`,
    });
    return res.status(result.statusCode || 404).json({ success: false, error: result.error });
  }
  appendSecurityAuditEvent({
    event: 'HARD_DELETE_ORDER_CONFIRMED',
    severity: 'info',
    actor: admin.email,
    ip,
    summary: `حذف نهائي مؤكد للطلب غير المدفوع (${req.params.orderId}) وتنظيف سجلاته المرتبطة.`,
  });
  return res.json({
    success: true,
    verified: true,
    deletedId: req.params.orderId,
    backupRetentionNote:
      'النسخ الاحتياطية المُنشأة مسبقاً والملفات المصدّرة قبل الحذف تبقى محفوظة وفق سياسة الاحتفاظ ولا تُعدّل بأثر رجعي.',
  });
});

// 9.5 Cryptographic Anti-Counterfeit Digital Invoice Routes
app.get('/api/invoices/public-key', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  return res.json({
    success: true,
    ...getPublicSecurityInfo(),
  });
});

app.get('/api/invoices/verify/:ref?', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('invoiceVerifyPublic', ip, 40, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({
      success: false,
      error: `تم تجاوز حد طلبات التحقق، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.`,
    });
  }
  res.setHeader('Cache-Control', 'no-store');
  await syncPaymentDbIfStale(false).catch(() => {});
  const ref = String(req.params.ref || req.query.ref || '').trim();
  const digestPrefix = typeof req.query.h === 'string' ? req.query.h : undefined;
  const sigPrefix = typeof req.query.s === 'string' ? req.query.s : undefined;
  const checkAmount = typeof req.query.amount === 'string' ? req.query.amount : undefined;
  const printedSerial = typeof req.query.serial === 'string' ? req.query.serial : undefined;

  const result = await verifyInvoicePublic({
    ref,
    digestPrefix,
    sigPrefix,
    checkAmount,
    printedSerial,
  });

  return res.json({
    success: true,
    verification: result,
  });
});

app.post('/api/invoices/verify-manual', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('invoiceVerifyManual', ip, 30, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({
      success: false,
      error: `تم تجاوز حد طلبات التحقق، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.`,
    });
  }
  res.setHeader('Cache-Control', 'no-store');
  await syncPaymentDbIfStale(false).catch(() => {});
  const ref = String(req.body?.ref || req.body?.invoiceNumber || req.body?.serialNumber || '').trim();
  const digestPrefix = typeof req.body?.digestPrefix === 'string' ? req.body.digestPrefix : typeof req.body?.h === 'string' ? req.body.h : undefined;
  const sigPrefix = typeof req.body?.sigPrefix === 'string' ? req.body.sigPrefix : typeof req.body?.s === 'string' ? req.body.s : undefined;
  const checkAmount = req.body?.checkAmount ?? req.body?.printedTotal ?? undefined;
  const printedSerial = typeof req.body?.printedSerial === 'string' ? req.body.printedSerial : undefined;

  const result = await verifyInvoicePublic({
    ref,
    digestPrefix,
    sigPrefix,
    checkAmount,
    printedSerial,
  });

  return res.json({
    success: true,
    verification: result,
  });
});

app.get('/api/invoices/order/:orderIdOrTracking', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('invoiceFetchAuth', ip, 40, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({
      success: false,
      error: `تم تجاوز الحد المسموح، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.`,
    });
  }
  res.setHeader('Cache-Control', 'no-store');
  await syncPaymentDbIfStale(false).catch(() => {});

  const adminSess = resolveSessionRecord(req);
  const isAdmin = Boolean(
    adminSess && isAuthorizedOwnerEmail(adminSess.email) && adminSess.owner && adminSess.codeVerified
  );
  const custSess = resolveCustomerSession(req);
  const sellerSess = resolveSellerSession(req);
  const trackingToken = String(
    req.headers['x-tracking-token'] || req.query?.token || ''
  ).trim();

  const authCheck = resolveOrderForAuthorizedInvoiceRequest(
    String(req.params.orderIdOrTracking || ''),
    {
      isAdmin,
      customerId: custSess?.customerId || undefined,
      trackingToken: trackingToken || undefined,
      sellerVendorId: sellerSess?.vendorId || undefined,
    }
  );

  if (!authCheck.ok || !authCheck.order) {
    return res.status(authCheck.statusCode || 401).json({
      success: false,
      error: authCheck.error || 'غير مصرح بالوصول إلى الفاتورة.',
    });
  }

  const actorLabel = isAdmin
    ? `admin:${adminSess!.email}`
    : sellerSess
    ? `seller:${sellerSess.vendorId}`
    : custSess
    ? `customer:${custSess.customerId}`
    : 'guest_tracking_token';

  const bundleRes = await getAuthorizedInvoiceForOrder(authCheck.order, {
    role: authCheck.role || 'guest_token',
    actorLabel,
    piiMasked: authCheck.piiMasked,
  });

  if (!bundleRes.ok || !bundleRes.bundle) {
    return res.status(bundleRes.statusCode || 503).json({
      success: false,
      error: bundleRes.error || 'تعذر استخراج أو توقيع الفاتورة.',
    });
  }

  return res.json({
    success: true,
    invoiceBundle: bundleRes.bundle,
    publicSecurityInfo: getPublicSecurityInfo(),
  });
});

app.get('/api/admin/invoices', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  const summary = listAdminInvoicesSummary();
  return res.json({ success: true, ...summary });
});

app.post('/api/admin/invoices/:orderId/reissue', async (req: Request, res: Response) => {
  const admin = requireAdminAuth(req, res);
  if (!admin) return;
  await syncPaymentDbIfStale(true).catch(() => {});
  const order = getAuthoritativeOrderForInvoice(String(req.params.orderId || ''));
  if (!order) {
    return res.status(404).json({ success: false, error: 'الطلب غير موجود.' });
  }
  const explicitInvoiceNumber =
    typeof req.body?.explicitInvoiceNumber === 'string' && req.body.explicitInvoiceNumber.trim()
      ? req.body.explicitInvoiceNumber.trim()
      : undefined;
  const reason =
    typeof req.body?.reason === 'string' && req.body.reason.trim()
      ? req.body.reason.trim().slice(0, 200)
      : 'Admin explicit cryptographic invoice reissue';

  const issued = await issueOrSyncInvoiceForOrder(order, {
    reason,
    actor: `admin:${admin.email}`,
    forceNewVersion: true,
    explicitInvoiceNumber,
  });

  if (!issued.ok || !issued.record) {
    return res.status(issued.statusCode || 409).json({
      success: false,
      error: issued.error || 'تعذر إعادة إصدار الفاتورة.',
    });
  }

  return res.json({
    success: true,
    invoice: issued.record,
  });
});

// 10. Live Customer Support Chat Routes
function issueChatSessionToken(sessionId: string): string {
  const sig = crypto
    .createHmac('sha256', getHmacSecret())
    .update(`chat1:${sessionId}`)
    .digest('hex');
  return `chat1.${sessionId}.${sig}`;
}

function verifyChatSessionToken(token: string, expectedSessionId: string): boolean {
  const secret = getValidatedHmacSecret();
  if (!secret || !token || !expectedSessionId) return false;
  const expected = `chat1.${expectedSessionId}.${crypto
    .createHmac('sha256', secret)
    .update(`chat1:${expectedSessionId}`)
    .digest('hex')}`;
  const a = Buffer.from(token.trim());
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

app.get('/api/chat/config', async (_req: Request, res: Response) => {
  await syncChatDbIfStale(false).catch(() => {});
  return res.json({ success: true, config: getPublicChatConfig() });
});

app.get('/api/chat/session/:sessionId', async (req: Request, res: Response) => {
  await syncChatDbIfStale(false).catch(() => {});
  const thread = getChatThread(req.params.sessionId);
  if (!thread) {
    return res.json({ success: true, thread: null });
  }
  const sess = resolveSessionRecord(req);
  const isAdmin = Boolean(sess && sess.email === OWNER_EMAIL && sess.owner && sess.codeVerified);
  const chatToken = String(req.headers['x-chat-token'] || '');
  if (!isAdmin && !verifyChatSessionToken(chatToken, thread.sessionId)) {
    return res.status(403).json({
      success: false,
      error: 'رمز ملكية جلسة المحادثة مطلوب أو غير صالح.',
    });
  }
  return res.json({ success: true, thread });
});

app.post('/api/chat/session/:sessionId/message', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('supportChat', ip, 30, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({
      success: false,
      error: `تم تجاوز حد الرسائل، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.`,
    });
  }
  await syncChatDbIfStale(false).catch(() => {});
  const existingThread = getChatThread(req.params.sessionId);
  if (existingThread) {
    const sess = resolveSessionRecord(req);
    const isAdmin = Boolean(sess && sess.email === OWNER_EMAIL && sess.owner && sess.codeVerified);
    const chatToken = String(req.headers['x-chat-token'] || '');
    if (!isAdmin && !verifyChatSessionToken(chatToken, existingThread.sessionId)) {
      return res.status(403).json({
        success: false,
        error: 'رمز ملكية جلسة المحادثة مطلوب لإضافة رسائل لهذه المحادثة.',
      });
    }
  }
  const { language, customerLabel, customerText, autoReplyText, suggestedProducts, actionView } = req.body || {};
  const result = await recordCustomerChatExchange({
    sessionId: req.params.sessionId,
    language,
    customerLabel,
    customerText,
    autoReplyText,
    suggestedProducts,
    actionView,
  });
  if (!result.ok) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  emitAdminNotification({
    category: 'support',
    severity: 'info',
    title: '💬 رسالة جديدة في دعم الزبائن',
    body: `${customerLabel || 'زبون'}: ${String(customerText || '').slice(0, 120)}`,
    url: '/owner/dashboard',
  });
  return res.json({
    success: true,
    thread: result.thread,
    chatToken: result.thread ? issueChatSessionToken(result.thread.sessionId) : undefined,
  });
});

app.get('/api/admin/chat/threads', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  await syncChatDbIfStale(true).catch(() => {});
  return res.json({ success: true, ...listAdminChatThreads() });
});

app.post('/api/admin/chat/threads/:sessionId/reply', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  const { replyText } = req.body || {};
  const result = await adminSendChatReply({
    sessionId: req.params.sessionId,
    replyText,
  });
  if (!result.ok) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  return res.json({ success: true, thread: result.thread, message: result.message });
});

app.post('/api/admin/chat/threads/:sessionId/read', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  const result = await markThreadReadByOwner(req.params.sessionId);
  if (!result.ok) {
    return res.status(result.statusCode || 503).json({ success: false, error: result.error });
  }
  return res.json({ success: true });
});

app.delete('/api/admin/chat/threads/:sessionId', async (req: Request, res: Response) => {
  const admin = requireAdminAuth(req, res);
  if (!admin) return;
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('adminHardDelete', ip, 40, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({
      success: false,
      error: `تم تجاوز حد عمليات الحذف، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.`,
    });
  }
  const result = await deleteChatThread(req.params.sessionId);
  if (!result.ok) {
    return res.status(result.statusCode || 503).json({ success: false, error: result.error });
  }
  appendSecurityAuditEvent({
    event: 'HARD_DELETE_CHAT_THREAD_CONFIRMED',
    severity: 'info',
    actor: admin.email,
    ip,
    summary: `حذف نهائي مؤكد لمحادثة الدعم (${req.params.sessionId}).`,
  });
  return res.json({ success: true, verified: true, deletedId: req.params.sessionId });
});

app.put('/api/admin/chat/config', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  const result = await updateChatConfig(req.body || {});
  if (!result.ok) {
    return res.status(result.statusCode || 503).json({ success: false, error: result.error });
  }
  return res.json({ success: true, config: result.config });
});

// ==========================================
// 🏪 SERVER-SYNCHRONIZED STOREFRONT STATE APIS
// ==========================================
app.get('/api/store/state', async (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const syncRes = await syncStoreStateIfStale(false).catch((err) => ({
    ok: false,
    error: (err as Error)?.message || 'Firestore read failed',
  }));
  if (!syncRes.ok) {
    return res.status(503).json({
      success: false,
      error: 'تعذر الاتصال بقاعدة البيانات. يرجى المحاولة لاحقاً.',
    });
  }
  return res.json({
    success: true,
    ...getPublicStoreState(),
  });
});

app.get('/api/admin/store/state', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  const syncRes = await syncStoreStateIfStale(true).catch((err) => ({
    ok: false,
    error: (err as Error)?.message || 'Firestore read failed',
  }));
  if (!syncRes.ok) {
    return res.status(503).json({
      success: false,
      error: 'تعذر تحميل أحدث بيانات المتجر من قاعدة البيانات. يرجى إعادة المحاولة لمنع فقدان البيانات.',
      persistenceStatus: getPersistenceStatus(),
    });
  }
  return res.json({
    success: true,
    ...getAdminStoreState(),
    persistenceStatus: getPersistenceStatus(),
  });
});

app.put('/api/admin/store/state', async (req: Request, res: Response) => {
  const admin = requireAdminAuth(req, res);
  if (!admin) return;
  const ip = getClientIp(req);
  const prevState = getPublicStoreState();
  const result = await updateAdminStoreState(req.body || {}, ip);
  if (!result.ok) {
    if (result.quarantined) {
      emitSecurityAlertRateLimited(`store_media_sec_${ip}`, {
        severity: 'critical',
        title: '🚨 صد وعزل وسائط غير آمنة عند تعديل المتجر',
        body: `${result.error || 'رابط صورة غير آمن'} (IP: ${ip})`,
        url: '/owner/dashboard',
      });
    }
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  // Keep server-side payment catalog prices in exact sync with edited products
  const catalogSync = await syncCatalogSnapshot(result.state.products, { replaceAll: true });
  if (!catalogSync.ok) {
    return res.status(catalogSync.statusCode || 503).json({
      success: false,
      error: catalogSync.error || 'تعذر مزامنة أسعار الكاتالوج في محرك الدفع.',
    });
  }

  const changedSections: string[] = [];
  if (Array.isArray(req.body?.products)) changedSections.push('المنتجات');
  if (Array.isArray(req.body?.categories)) changedSections.push('التصنيفات');
  if (Array.isArray(req.body?.companies)) changedSections.push('الشركات');
  if (Array.isArray(req.body?.banners)) changedSections.push('البانرات');
  if (Array.isArray(req.body?.homepageSections)) changedSections.push('أقسام الصفحة الرئيسية');
  if (req.body?.siteSettings) changedSections.push('إعدادات المتجر');
  if (req.body?.ownerSettings) changedSections.push('إعدادات المالك');

  appendSecurityAuditEvent({
    event: 'STORE_STATE_UPDATED',
    severity: 'info',
    actor: admin.email,
    ip,
    summary: changedSections.length > 0 ? `تحديث بيانات المتجر (${changedSections.join('، ')}).` : 'تحديث بيانات المتجر.',
  });

  if (Array.isArray(req.body?.companies)) {
    const policyMeta = getStoreLegalPolicyMeta();
    for (const nextComp of result.state.companies) {
      const lm = nextComp.legalMetadata;
      if (!lm?.agreementAccepted) continue;
      const prevComp = prevState.companies.find((old) => old.id === nextComp.id);
      const alreadyLogged =
        prevComp?.legalMetadata?.agreementAccepted &&
        prevComp?.legalMetadata?.agreementAcceptedAt === lm.agreementAcceptedAt;
      if (!alreadyLogged) {
        await recordLegalConsentEvent({
          source: 'seller_onboarding',
          actorType: 'admin',
          actorId: nextComp.id,
          actorLabel: `${nextComp.name} (${admin.email})`,
          termsAccepted: true,
          privacyAccepted: true,
          partnerAgreementAccepted: true,
          termsVersion: lm.agreementVersion || policyMeta.policyVersion,
          privacyVersion: policyMeta.policyVersion,
          language: 'ar',
          ipMasked: maskIpForAudit(ip),
          acceptedAt: lm.agreementAcceptedAt || new Date().toISOString(),
        }).catch(() => {});
      }
    }
  }

  emitAdminNotification({
    category: 'activity',
    severity: 'info',
    title: '⚙️ تحديث في غرفة التحكم',
    body: changedSections.length > 0 ? `تم تحديث وحفظ: ${changedSections.join('، ')}` : 'تم حفظ تعديلات المتجر بشكل دائم.',
    url: '/owner/dashboard',
  });

  if (Array.isArray(req.body?.products) && result.state.products.length > prevState.products.length) {
    const newest = result.state.products.find((p) => !prevState.products.some((old) => old.id === p.id));
    if (newest) {
      emitPublicStoreNotification({
        tag: 'منتج جديد',
        title: `🆕 منتج جديد في NIAPOLOR: ${newest.name?.ar || newest.name?.en || newest.name?.fr || 'منتج جديد'}`,
        body: `متوفر الآن بسعر ${newest.price} د.ت — اطلبه الآن مع التوصيل لكافة الولايات.`,
        url: `/?product=${encodeURIComponent(newest.id)}`,
      });
    }
  } else if (Array.isArray(req.body?.banners) && result.state.banners.length > prevState.banners.length) {
    const newestBanner = result.state.banners.find((b) => !prevState.banners.some((old) => old.id === b.id));
    if (newestBanner && newestBanner.active) {
      emitPublicStoreNotification({
        tag: newestBanner.tag || 'عرض جديد',
        title: `🔥 ${newestBanner.title}`,
        body: newestBanner.subtitle || 'اكتشف العروض الجديدة في NIAPOLOR الآن.',
        url: '/',
      });
    }
  }

  return res.json({
    success: true,
    ...result.state,
    persistenceStatus: getPersistenceStatus(),
  });
});

async function respondAdminHardDelete(
  req: Request,
  res: Response,
  admin: { email: string },
  label: string,
  result: HardDeleteEntityResult
) {
  const ip = getClientIp(req);
  if (result.partialFailure) {
    appendSecurityAuditEvent({
      event: 'HARD_DELETE_PARTIAL_FAILURE',
      severity: 'warning',
      actor: admin.email,
      ip,
      summary: `حذف جزئي (${label}: ${result.deletedId}): تم المسح من قاعدة البيانات مع تعذر حذف بعض الملفات السحابية (${result.failedMediaFiles.length}).`,
      meta: {
        entityType: result.entityType,
        deletedId: result.deletedId,
        deletedMediaCount: result.deletedMediaFiles.length,
        failedMediaCount: result.failedMediaFiles.length,
      },
    });
    return res.status(207).json({
      success: false,
      partialFailure: true,
      error: result.error,
      entityType: result.entityType,
      deletedId: result.deletedId,
      dbDeleted: result.dbDeleted,
      verifiedRemovedFromDb: result.verifiedRemovedFromDb,
      deletedMediaFiles: result.deletedMediaFiles,
      skippedSharedMediaFiles: result.skippedSharedMediaFiles,
      failedMediaFiles: result.failedMediaFiles,
      cleanedDependencies: result.cleanedDependencies,
      retainedLegalRecordsNote: result.retainedLegalRecordsNote,
      backupRetentionNote: result.backupRetentionNote,
      ...result.state,
      persistenceStatus: getPersistenceStatus(),
    });
  }

  if (!result.ok) {
    return res.status(result.statusCode || 400).json({
      success: false,
      error: result.error || `تعذر حذف ${label} نهائياً.`,
      entityType: result.entityType,
      deletedId: result.deletedId,
      dbDeleted: result.dbDeleted,
      verifiedRemovedFromDb: result.verifiedRemovedFromDb,
    });
  }

  appendSecurityAuditEvent({
    event: 'HARD_DELETE_CONFIRMED',
    severity: 'info',
    actor: admin.email,
    ip,
    summary: `حذف نهائي مؤكد (${label}: ${result.deletedId}) — تم المسح من قاعدة البيانات وتنظيف ${result.deletedMediaFiles.length} ملف وسائط.`,
    meta: {
      entityType: result.entityType,
      deletedId: result.deletedId,
      deletedMediaCount: result.deletedMediaFiles.length,
      skippedSharedMediaCount: result.skippedSharedMediaFiles.length,
      cleanedDependencies: result.cleanedDependencies.join(' | '),
    },
  });

  emitAdminNotification({
    category: 'activity',
    severity: 'warning',
    title: `🗑️ حذف نهائي مؤكد (${label})`,
    body: `تم حذف ${label} (${result.deletedId}) من الخادم والتخزين السحابي نهائياً.`,
    url: '/owner/dashboard',
  });

  return res.status(200).json({
    success: true,
    verified: result.verifiedRemovedFromDb,
    partialFailure: false,
    entityType: result.entityType,
    deletedId: result.deletedId,
    dbDeleted: result.dbDeleted,
    verifiedRemovedFromDb: result.verifiedRemovedFromDb,
    deletedMediaFiles: result.deletedMediaFiles,
    skippedSharedMediaFiles: result.skippedSharedMediaFiles,
    failedMediaFiles: [],
    cleanedDependencies: result.cleanedDependencies,
    retainedLegalRecordsNote: result.retainedLegalRecordsNote,
    backupRetentionNote: result.backupRetentionNote,
    ...result.state,
    persistenceStatus: getPersistenceStatus(),
  });
}

app.delete('/api/admin/store/products/:productId', async (req: Request, res: Response) => {
  const admin = requireAdminAuth(req, res);
  if (!admin) return;
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('adminHardDelete', ip, 40, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({
      success: false,
      error: `تم تجاوز حد عمليات الحذف، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.`,
    });
  }
  const result = await hardDeleteProduct(req.params.productId);
  return respondAdminHardDelete(req, res, admin, 'المنتج', result);
});

app.delete('/api/admin/store/categories/:categoryId', async (req: Request, res: Response) => {
  const admin = requireAdminAuth(req, res);
  if (!admin) return;
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('adminHardDelete', ip, 40, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({
      success: false,
      error: `تم تجاوز حد عمليات الحذف، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.`,
    });
  }
  const result = await hardDeleteCategory(req.params.categoryId);
  return respondAdminHardDelete(req, res, admin, 'القسم', result);
});

app.delete('/api/admin/store/companies/:companyId', async (req: Request, res: Response) => {
  const admin = requireAdminAuth(req, res);
  if (!admin) return;
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('adminHardDelete', ip, 40, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({
      success: false,
      error: `تم تجاوز حد عمليات الحذف، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.`,
    });
  }
  const result = await hardDeleteCompany(req.params.companyId);
  return respondAdminHardDelete(req, res, admin, 'الشريك', result);
});

app.delete('/api/admin/store/banners/:bannerId', async (req: Request, res: Response) => {
  const admin = requireAdminAuth(req, res);
  if (!admin) return;
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('adminHardDelete', ip, 40, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({
      success: false,
      error: `تم تجاوز حد عمليات الحذف، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.`,
    });
  }
  const result = await hardDeleteBanner(req.params.bannerId);
  return respondAdminHardDelete(req, res, admin, 'البانر', result);
});

app.post('/api/admin/media/inspect', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('adminMediaInspect', ip, 40, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({
      success: false,
      error: `تم تجاوز حد فحص الصور مؤقتاً، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.`,
    });
  }
  const urlInput = typeof req.body?.url === 'string' ? req.body.url : '';
  const allowLoopback =
    process.env.NODE_ENV !== 'production' &&
    process.env.ECHOX_ALLOW_TEST_LOOPBACK_MEDIA === '1' &&
    isLoopbackHostname(getClientIp(req));
  const result = await inspectImageUrlOnServer(urlInput, { allowLoopbackForTest: allowLoopback });
  return res.json({
    success: true,
    result,
  });
});

app.get('/api/admin/media/status', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  return res.json({
    success: true,
    ...getMediaStorageStatus(),
  });
});

app.post(
  '/api/admin/media/upload',
  express.raw({
    type: ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/octet-stream'],
    limit: MAX_PRODUCT_IMAGE_UPLOAD_BYTES + 1024 * 64,
  }),
  async (req: Request, res: Response) => {
    const admin = requireAdminAuth(req, res);
    if (!admin) return;

    const ip = getClientIp(req);
    const rate = checkSlidingWindowLimit('adminMediaUpload', ip, 30, 60 * 1000);
    if (!rate.allowed) {
      return res.status(429).json({
        success: false,
        error: `تم تجاوز حد رفع الصور مؤقتاً، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.`,
      });
    }

    if (!Buffer.isBuffer(req.body)) {
      return res.status(415).json({
        success: false,
        error: 'تنسيق الطلب غير مدعوم. يرجى إرسال ملف الصورة الفعلي (JPEG / PNG / WebP).',
      });
    }

    const rawFileNameHeader = String(req.headers['x-file-name'] || '');
    let decodedFileName = rawFileNameHeader;
    try {
      decodedFileName = decodeURIComponent(rawFileNameHeader);
    } catch {
      decodedFileName = rawFileNameHeader;
    }

    const result = await uploadVerifiedProductImage({
      buffer: req.body,
      declaredMime: String(req.headers['content-type'] || ''),
      originalName: decodedFileName,
      actorIp: ip,
      actorEmail: admin.email,
    });

    if (!result.ok || !result.url) {
      return res.status(result.statusCode || 400).json({
        success: false,
        error: result.error || 'تعذر حفظ الصورة في التخزين السحابي الدائم.',
      });
    }

    appendSecurityAuditEvent({
      event: 'PRODUCT_MEDIA_UPLOADED',
      severity: 'info',
      actor: admin.email,
      ip,
      summary: `رفع صورة منتج (${result.format || 'IMAGE'}) بحجم ${result.sizeBytes || 0} بايت عبر ${result.provider}.`,
      meta: {
        mediaId: result.mediaId || '',
        provider: result.provider || '',
        sizeBytes: result.sizeBytes || 0,
        url: result.url,
      },
    });

    return res.status(201).json({
      success: true,
      mediaId: result.mediaId,
      fileName: result.fileName,
      url: result.url,
      mime: result.mime,
      format: result.format,
      sizeBytes: result.sizeBytes,
      provider: result.provider,
    });
  }
);

app.use((err: any, req: Request, res: Response, next: any) => {
  if (req.path === '/api/admin/media/upload' && (err?.type === 'entity.too.large' || err?.status === 413)) {
    return res.status(413).json({
      success: false,
      error: 'حجم الصورة يتجاوز الحد الأقصى المسموح به (10 ميغابايت).',
    });
  }
  return next(err);
});

app.get('/api/media/products/:fileName', async (req: Request, res: Response) => {
  const asset = await readStoredProductImage(req.params.fileName || '');
  if (!asset) {
    return res.status(404).json({
      success: false,
      error: 'ملف الصورة غير موجود.',
    });
  }

  const ifNoneMatch = String(req.headers['if-none-match'] || '').trim();
  if (ifNoneMatch && ifNoneMatch === asset.etag) {
    return res.status(304).end();
  }

  res.setHeader('Content-Type', asset.mime);
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('ETag', asset.etag);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Content-Length', String(asset.buffer.length));
  return res.status(200).send(asset.buffer);
});

// ==========================================
// 👤 CUSTOMER ACCOUNTS, SESSIONS & ORDERS
// ==========================================
app.post('/api/customer/register', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!verifyCustomerMutationSecurity(req, res)) return;
  const lang = extractCustomerLang(req);
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('custRegister', ip, 10, 15 * 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({
      success: false,
      error: getCustomerAuthMessage(lang, 'rateLimitRegister'),
    });
  }
  const secret = getValidatedHmacSecret();
  if (!secret) {
    return res.status(503).json({
      success: false,
      error: getCustomerAuthMessage(lang, 'sessionSignFailed'),
    });
  }
  const enforceRegisterConsent = Boolean(
    req.headers.origin ||
      req.headers.referer ||
      req.body?.legalConsent !== undefined ||
      req.body?.requireLegalConsent === true
  );
  let verifiedConsentRecord: ReturnType<typeof validateExplicitConsentPayload> extends infer T
    ? T extends { ok: true; record: infer R }
      ? R | undefined
      : never
    : never;

  if (enforceRegisterConsent) {
    const policyMeta = getStoreLegalPolicyMeta();
    const consentCheck = validateExplicitConsentPayload(req.body?.legalConsent, lang, {
      source: 'customer_registration',
      policyVersion: policyMeta.policyVersion,
    });
    if (!consentCheck.ok) {
      return res.status(consentCheck.statusCode).json({
        success: false,
        code: 'LEGAL_CONSENT_REQUIRED',
        error: consentCheck.error,
      });
    }
    verifiedConsentRecord = consentCheck.record;
  }

  const result = await registerCustomerAccount({
    fullName: String(req.body?.fullName || ''),
    email: String(req.body?.email || ''),
    phone: String(req.body?.phone || ''),
    password: String(req.body?.password || ''),
    confirmPassword: req.body?.confirmPassword,
    lang,
    ...(verifiedConsentRecord ? { legalConsent: verifiedConsentRecord } : {}),
  });
  if (!result.ok || !result.customer) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  if (verifiedConsentRecord) {
    await recordLegalConsentEvent({
      source: 'customer_registration',
      actorType: 'customer',
      actorId: result.customer.id,
      actorLabel: result.customer.email,
      termsAccepted: verifiedConsentRecord.termsAccepted,
      privacyAccepted: verifiedConsentRecord.privacyAccepted,
      termsVersion: verifiedConsentRecord.termsVersion,
      privacyVersion: verifiedConsentRecord.privacyVersion,
      language: verifiedConsentRecord.language,
      ipMasked: maskIpForAudit(ip),
      acceptedAt: verifiedConsentRecord.acceptedAt,
    }).catch(() => {});
  }
  const signed = signCustomerSessionToken(result.customer.id, secret);
  res.setHeader('Set-Cookie', [buildCustomerSessionCookie(req, signed.token, 14 * 24 * 3600)]);
  return res.status(201).json({ success: true, customer: result.customer });
});

app.post('/api/customer/login', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!verifyCustomerMutationSecurity(req, res)) return;
  const lang = extractCustomerLang(req);
  const ip = getClientIp(req);
  const cleanEmailKey = String(req.body?.email || '').trim().toLowerCase();

  const ipLock = checkLockout('custLogin', ip);
  if (ipLock.locked) {
    return res.status(429).json({
      success: false,
      error: getCustomerAuthMessage(lang, 'rateLimitLogin'),
    });
  }
  if (cleanEmailKey) {
    const emailLock = checkLockout('custLoginEmail', cleanEmailKey);
    if (emailLock.locked) {
      return res.status(429).json({
        success: false,
        error: getCustomerAuthMessage(lang, 'rateLimitLogin'),
      });
    }
  }

  const secret = getValidatedHmacSecret();
  if (!secret) {
    return res.status(503).json({
      success: false,
      error: getCustomerAuthMessage(lang, 'sessionSignFailed'),
    });
  }

  const result = await authenticateCustomerAccount({
    email: String(req.body?.email || ''),
    password: String(req.body?.password || ''),
    lang,
  });
  if (!result.ok || !result.customer) {
    recordFailedAttempt('custLogin', ip, 10, 5 * 60 * 1000);
    if (cleanEmailKey) {
      recordFailedAttempt('custLoginEmail', cleanEmailKey, 8, 5 * 60 * 1000);
    }
    return res.status(result.statusCode || 401).json({ success: false, error: result.error });
  }
  resetBucket('custLogin', ip);
  if (cleanEmailKey) {
    resetBucket('custLoginEmail', cleanEmailKey);
  }
  const signed = signCustomerSessionToken(result.customer.id, secret);
  res.setHeader('Set-Cookie', [buildCustomerSessionCookie(req, signed.token, 14 * 24 * 3600)]);
  return res.json({ success: true, customer: result.customer });
});

app.post('/api/customer/logout', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!verifyCustomerMutationSecurity(req, res)) return;
  const rawToken = parseCookies(req)['__customer_session'];
  const secret = getValidatedHmacSecret();
  if (rawToken && secret) {
    const parsed = verifyCustomerSessionToken(rawToken, secret);
    if (parsed) {
      await revokeCustomerSession(parsed.sessionId, parsed.expiresAt);
    }
  }
  res.setHeader('Set-Cookie', [buildCustomerSessionCookie(req, '', 0)]);
  return res.json({ success: true });
});

app.get('/api/customer/me', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const lang = extractCustomerLang(req);
  await syncCustomerAccountsIfStale(false).catch(() => {});
  const sess = resolveCustomerSession(req);
  if (!sess) {
    return res.status(401).json({ success: false, authenticated: false, customer: null });
  }
  if (!assertNoCustomerIdorTampering(req, res, sess.customerId, lang)) return;

  let customer = getCustomerById(sess.customerId);
  if (!customer) {
    await syncCustomerAccountsIfStale(true, 0).catch(() => {});
    customer = getCustomerById(sess.customerId);
  }
  if (!customer) {
    return res.status(401).json({ success: false, authenticated: false, customer: null });
  }
  return res.json({ success: true, authenticated: true, customer });
});

app.get('/api/customer/profile', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const lang = extractCustomerLang(req);
  await syncCustomerAccountsIfStale(false).catch(() => {});
  const sess = resolveCustomerSession(req);
  if (!sess) {
    return res.status(401).json({ success: false, error: getCustomerAuthMessage(lang, 'loginRequiredProfile') });
  }
  if (!assertNoCustomerIdorTampering(req, res, sess.customerId, lang)) return;
  const customer = getCustomerById(sess.customerId);
  if (!customer) {
    return res.status(401).json({ success: false, error: getCustomerAuthMessage(lang, 'accountNotFound') });
  }
  return res.json({ success: true, customer });
});

app.patch('/api/customer/profile', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!verifyCustomerMutationSecurity(req, res)) return;
  const lang = extractCustomerLang(req);
  const sess = resolveCustomerSession(req);
  if (!sess) {
    return res.status(401).json({ success: false, error: getCustomerAuthMessage(lang, 'loginRequiredProfile') });
  }
  if (!assertNoCustomerIdorTampering(req, res, sess.customerId, lang)) return;

  const rate = checkSlidingWindowLimit('custProfile', sess.customerId, 15, 5 * 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: getCustomerAuthMessage(lang, 'rateLimitProfile') });
  }

  const result = await updateCustomerProfileServer(sess.customerId, {
    fullName: typeof req.body?.fullName === 'string' ? req.body.fullName : undefined,
    phone: typeof req.body?.phone === 'string' ? req.body.phone : undefined,
    lang,
  });
  if (!result.ok || !result.customer) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  return res.json({ success: true, customer: result.customer });
});

app.put('/api/customer/wishlist', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!verifyCustomerMutationSecurity(req, res)) return;
  const lang = extractCustomerLang(req);
  const sess = resolveCustomerSession(req);
  if (!sess) {
    return res.status(401).json({ success: false, error: getCustomerAuthMessage(lang, 'loginRequiredWishlist') });
  }
  if (!assertNoCustomerIdorTampering(req, res, sess.customerId, lang)) return;

  const result = await syncCustomerWishlistServer(sess.customerId, req.body?.wishlist, lang);
  if (!result.ok || !result.customer) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  return res.json({ success: true, customer: result.customer });
});

app.post('/api/customer/addresses', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!verifyCustomerMutationSecurity(req, res)) return;
  const lang = extractCustomerLang(req);
  const sess = resolveCustomerSession(req);
  if (!sess) {
    return res.status(401).json({ success: false, error: getCustomerAuthMessage(lang, 'loginRequiredAddresses') });
  }
  if (!assertNoCustomerIdorTampering(req, res, sess.customerId, lang)) return;

  const result = await addCustomerAddressServer(sess.customerId, req.body || {}, lang);
  if (!result.ok || !result.customer) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  return res.json({ success: true, customer: result.customer });
});

app.patch('/api/customer/addresses/default', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!verifyCustomerMutationSecurity(req, res)) return;
  const lang = extractCustomerLang(req);
  const sess = resolveCustomerSession(req);
  if (!sess) {
    return res.status(401).json({ success: false, error: getCustomerAuthMessage(lang, 'loginRequiredAddresses') });
  }
  if (!assertNoCustomerIdorTampering(req, res, sess.customerId, lang)) return;

  const result = await setDefaultCustomerAddressServer(sess.customerId, String(req.body?.addressId || ''), lang);
  if (!result.ok || !result.customer) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  return res.json({ success: true, customer: result.customer });
});

app.delete('/api/customer/addresses/:addressId', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!verifyCustomerMutationSecurity(req, res)) return;
  const lang = extractCustomerLang(req);
  const sess = resolveCustomerSession(req);
  if (!sess) {
    return res.status(401).json({ success: false, error: getCustomerAuthMessage(lang, 'loginRequiredAddresses') });
  }
  if (!assertNoCustomerIdorTampering(req, res, sess.customerId, lang)) return;

  const result = await deleteCustomerAddressServer(sess.customerId, req.params.addressId || '', lang);
  if (!result.ok || !result.customer) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  return res.json({ success: true, customer: result.customer });
});

app.get('/api/customer/orders', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const lang = extractCustomerLang(req);
  await Promise.all([
    syncCustomerAccountsIfStale(false).catch(() => {}),
    syncPaymentDbIfStale(false).catch(() => {}),
  ]);
  const sess = resolveCustomerSession(req);
  if (!sess) {
    return res.status(401).json({ success: false, error: getCustomerAuthMessage(lang, 'loginRequiredOrders') });
  }
  if (!assertNoCustomerIdorTampering(req, res, sess.customerId, lang)) return;

  let customer = getCustomerById(sess.customerId);
  if (!customer) {
    await syncCustomerAccountsIfStale(true, 0).catch(() => {});
    customer = getCustomerById(sess.customerId);
  }
  if (!customer) {
    return res.status(401).json({ success: false, error: getCustomerAuthMessage(lang, 'accountNotFound') });
  }
  const orders = getCustomerScopedOrders(customer.id);
  return res.json({ success: true, orders });
});

// Customer Loi 2004-63 Data Access Export & Privacy Rights Requests
app.get('/api/customer/privacy/export', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const lang = extractCustomerLang(req);
  await Promise.all([
    syncCustomerAccountsIfStale(false).catch(() => {}),
    syncPaymentDbIfStale(false).catch(() => {}),
  ]);
  const sess = resolveCustomerSession(req);
  if (!sess) {
    return res.status(401).json({ success: false, error: getCustomerAuthMessage(lang, 'loginRequiredProfile') });
  }
  if (!assertNoCustomerIdorTampering(req, res, sess.customerId, lang)) return;

  const rate = checkSlidingWindowLimit('custPrivacyExport', sess.customerId, 10, 5 * 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: getCustomerAuthMessage(lang, 'rateLimitProfile') });
  }

  const baseExport = getCustomerFullPrivacyExport(sess.customerId);
  if (!baseExport) {
    return res.status(404).json({ success: false, error: getCustomerAuthMessage(lang, 'accountNotFound') });
  }
  const orders = getCustomerScopedOrders(sess.customerId);
  return res.json({
    success: true,
    exportData: {
      ...baseExport,
      orders,
    },
  });
});

app.post('/api/customer/privacy/request', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!verifyCustomerMutationSecurity(req, res)) return;
  const lang = extractCustomerLang(req);
  const ip = getClientIp(req);
  const sess = resolveCustomerSession(req);
  if (!sess) {
    return res.status(401).json({ success: false, error: getCustomerAuthMessage(lang, 'loginRequiredProfile') });
  }
  if (!assertNoCustomerIdorTampering(req, res, sess.customerId, lang)) return;

  const rate = checkSlidingWindowLimit('custPrivacyReq', sess.customerId, 8, 15 * 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: getCustomerAuthMessage(lang, 'rateLimitProfile') });
  }

  const customer = getCustomerById(sess.customerId);
  if (!customer) {
    return res.status(404).json({ success: false, error: getCustomerAuthMessage(lang, 'accountNotFound') });
  }

  const requestType = req.body?.requestType;
  if (requestType !== 'rectification' && requestType !== 'erasure' && requestType !== 'opposition') {
    return res.status(400).json({ success: false, error: 'Invalid privacy request type.' });
  }
  const rawDetails = String(req.body?.details || '').trim().slice(0, 600);
  if (/<[^>]*>|<script|<iframe|javascript:|onerror=|onload=/i.test(rawDetails)) {
    return res.status(400).json({ success: false, error: 'Invalid characters in privacy request details.' });
  }

  const policyMeta = getStoreLegalPolicyMeta();
  const saved = await recordLegalConsentEvent({
    source: 'privacy_request',
    actorType: 'customer',
    actorId: customer.id,
    actorLabel: `${customer.fullName} (${customer.email})`,
    termsAccepted: Boolean(customer.legalConsent?.termsAccepted ?? true),
    privacyAccepted: true,
    requestType,
    requestDetails: rawDetails || undefined,
    requestStatus: 'recorded',
    termsVersion: policyMeta.policyVersion,
    privacyVersion: policyMeta.policyVersion,
    language: lang,
    ipMasked: maskIpForAudit(ip),
  });

  if (!saved.ok || !saved.entry) {
    return res.status(503).json({ success: false, error: getCustomerAuthMessage(lang, 'dbSaveFailed') });
  }

  emitAdminNotification({
    category: 'security',
    severity: 'info',
    title: `🛡️ طلب حماية معطيات (${requestType})`,
    body: `${customer.fullName} (${customer.email}) قدّم طلباً وفق القانون الأساسي عدد 63 لسنة 2004.`,
    url: '/owner/dashboard',
    meta: { entryId: saved.entry.id, requestType },
  });

  return res.status(201).json({ success: true, entry: saved.entry });
});

// Public Legal Information & Mandatory Merchant Disclosures
app.get('/api/legal/info', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  await syncStoreStateIfStale(false).catch(() => {});
  const lang = extractCustomerLang(req);
  const pub = getPublicStoreState();
  const disclosures = resolveLegalDisclosures(pub.siteSettings, lang);
  return res.json({
    success: true,
    disclosures,
    policyMeta: getStoreLegalPolicyMeta(),
  });
});

// Explicit Cookie / Local Storage Choice Recording (Visitor Action Only)
app.post('/api/legal/cookie-consent', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('cookieConsent', ip, 30, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: 'Too many requests.' });
  }
  const choice = req.body?.choice;
  if (choice !== 'essential_only' && choice !== 'all_preferences') {
    return res.status(400).json({ success: false, error: 'Invalid cookie preference choice.' });
  }
  const lang = extractCustomerLang(req);
  const custSess = resolveCustomerSession(req);
  const policyMeta = getStoreLegalPolicyMeta();
  const saved = await recordLegalConsentEvent({
    source: 'cookie_preferences',
    actorType: custSess ? 'customer' : 'visitor',
    actorId: custSess?.customerId,
    termsAccepted: false,
    privacyAccepted: true,
    cookieConsentChoice: choice,
    termsVersion: policyMeta.policyVersion,
    privacyVersion: policyMeta.policyVersion,
    language: lang,
    ipMasked: maskIpForAudit(ip),
  });
  return res.json({ success: saved.ok, entry: saved.entry });
});

// Owner Legal Consents & Privacy Requests Audit Routes
app.get('/api/admin/legal/consents', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  await syncLegalConsentsIfStale(false).catch(() => {});
  const source = typeof req.query.source === 'string' ? req.query.source : undefined;
  const limit = req.query.limit ? Number(req.query.limit) : undefined;
  return res.json({
    success: true,
    ...getAdminLegalConsents({ source, limit }),
  });
});

app.patch('/api/admin/legal/requests/:id', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  const nextStatus = req.body?.status;
  if (nextStatus !== 'reviewed' && nextStatus !== 'completed') {
    return res.status(400).json({ success: false, error: 'حالة المعالجة غير صالحة.' });
  }
  const updated = await updatePrivacyRequestStatus(req.params.id || '', nextStatus);
  if (!updated.ok) {
    return res.status(updated.statusCode || 400).json({ success: false, error: updated.error });
  }
  return res.json({ success: true, entry: updated.entry });
});

// ==========================================
// 🏪 MULTI-VENDOR SELLER PORTAL & OWNER SELLER RBAC
// ==========================================

app.post('/api/seller/login', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!verifySellerMutationSecurity(req, res)) return;
  const ip = getClientIp(req);
  const identifier = String(req.body?.identifier || req.body?.email || '').trim();
  const identKey = identifier.toLowerCase();

  const ipLock = checkLockout('sellerLogin', ip);
  if (ipLock.locked) {
    return res.status(429).json({ success: false, error: 'محاولات تسجيل دخول كثيرة جداً. يرجى الانتظار قليلاً.' });
  }
  if (identKey) {
    const acctLock = checkLockout('sellerLoginIdent', identKey);
    if (acctLock.locked) {
      return res.status(429).json({ success: false, error: 'محاولات تسجيل دخول كثيرة جداً لهذا الحساب.' });
    }
  }

  const secret = getValidatedHmacSecret();
  if (!secret) {
    return res.status(503).json({ success: false, error: 'خدمة التوثيق غير مهيأة حالياً.' });
  }

  const result = await authenticateSellerAccount({
    identifier,
    password: String(req.body?.password || ''),
  });
  if (!result.ok || !result.seller) {
    recordFailedAttempt('sellerLogin', ip, 10, 5 * 60 * 1000);
    if (identKey) {
      recordFailedAttempt('sellerLoginIdent', identKey, 8, 5 * 60 * 1000);
    }
    return res.status(result.statusCode || 401).json({ success: false, error: result.error });
  }

  resetBucket('sellerLogin', ip);
  if (identKey) resetBucket('sellerLoginIdent', identKey);

  const signed = signSellerSessionToken(result.seller.id, result.seller.vendorId, secret);
  res.setHeader('Set-Cookie', [buildSellerSessionCookie(req, signed.token, 7 * 24 * 3600)]);
  await recordSellerActivity({
    vendorId: result.seller.vendorId,
    sellerId: result.seller.id,
    action: 'SELLER_LOGIN',
    details: 'تسجيل دخول ناجح إلى بوابة البائع.',
  }).catch(() => {});

  return res.json({ success: true, seller: result.seller });
});

app.post('/api/seller/logout', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!verifySellerMutationSecurity(req, res)) return;
  const rawToken = parseCookies(req)['__seller_session'];
  const secret = getValidatedHmacSecret();
  if (rawToken && secret) {
    const parsed = verifySellerSessionToken(rawToken, secret);
    if (parsed) {
      await revokeSellerSession(parsed.sessionId, parsed.expiresAt);
    }
  }
  res.setHeader('Set-Cookie', [buildSellerSessionCookie(req, '', 0)]);
  return res.json({ success: true });
});

app.get('/api/seller/me', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const auth = await requireSellerAuth(req, res);
  if (!auth) return;
  await syncStoreStateIfStale(false).catch(() => {});
  const company = getStoreCompanyById(auth.vendorId);
  return res.json({
    success: true,
    authenticated: true,
    seller: auth.seller,
    company,
  });
});

app.post('/api/seller/change-password', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const auth = await requireSellerAuth(req, res);
  if (!auth) return;
  const result = await changeSellerPasswordSelf({
    sellerId: auth.sellerId,
    currentPassword: String(req.body?.currentPassword || ''),
    newPassword: String(req.body?.newPassword || ''),
  });
  if (!result.ok) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  return res.json({ success: true, seller: result.seller });
});

app.get('/api/seller/dashboard', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const auth = await requireSellerAuth(req, res);
  if (!auth) return;
  await Promise.all([
    syncPaymentDbIfStale(false).catch(() => {}),
    syncStoreStateIfStale(false).catch(() => {}),
  ]);
  const sellerProducts = getSellerScopedProducts(auth.vendorId);
  const company = getStoreCompanyById(auth.vendorId);
  const dashboard = getSellerDashboardData(auth.vendorId, sellerProducts, company);
  if (!dashboard) {
    return res.status(404).json({ success: false, error: 'حساب البائع غير موجود.' });
  }
  return res.json({ success: true, ...dashboard });
});

app.get('/api/seller/orders', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const auth = await requireSellerAuth(req, res);
  if (!auth) return;
  await syncPaymentDbIfStale(false).catch(() => {});
  const orders = getSellerScopedOrders(auth.vendorId);
  return res.json({ success: true, orders });
});

app.patch('/api/seller/orders/:orderId/status', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const auth = await requireSellerAuth(req, res);
  if (!auth) return;
  const status = req.body?.status;
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 240) : undefined;
  const result = await sellerUpdateScopedOrderStatus({
    vendorId: auth.vendorId,
    sellerId: auth.sellerId,
    storeName: auth.seller.storeName,
    orderId: req.params.orderId || '',
    status,
    note,
    canUpdateOrderStatus: auth.seller.permissions.canUpdateOrderStatus,
  });
  if (!result.ok) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  return res.json({ success: true, order: result.order });
});

app.get('/api/seller/financials', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const auth = await requireSellerAuth(req, res);
  if (!auth) return;
  await syncPaymentDbIfStale(false).catch(() => {});
  const financials = getScopedVendorFinancials(auth.vendorId);
  return res.json({ success: true, ...financials });
});

app.get('/api/seller/products', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const auth = await requireSellerAuth(req, res);
  if (!auth) return;
  await syncStoreStateIfStale(false).catch(() => {});
  const products = getSellerScopedProducts(auth.vendorId);
  const pubState = getPublicStoreState();
  return res.json({ success: true, products, categories: pubState.categories });
});

app.post('/api/seller/products', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const auth = await requireSellerAuth(req, res);
  if (!auth) return;
  const result = await sellerUpsertScopedProduct({
    vendorId: auth.vendorId,
    sellerId: auth.sellerId,
    canAddProducts: auth.seller.permissions.canAddProducts,
    canEditProducts: auth.seller.permissions.canEditProducts,
    requiresProductApproval: auth.seller.permissions.requiresProductApproval,
    payload: req.body || {},
    actorIp: getClientIp(req),
  });
  if (!result.ok || !result.product) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  await syncCatalogSnapshot(getPublicStoreState().products, { replaceAll: false }).catch(() => {});
  await recordSellerActivity({
    vendorId: auth.vendorId,
    sellerId: auth.sellerId,
    action: 'SELLER_PRODUCT_CREATED',
    details: `إضافة منتج: ${result.product.name.ar}`,
    targetId: result.product.id,
  }).catch(() => {});
  return res.status(201).json({ success: true, product: result.product });
});

app.put('/api/seller/products/:productId', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const auth = await requireSellerAuth(req, res);
  if (!auth) return;
  const result = await sellerUpsertScopedProduct({
    vendorId: auth.vendorId,
    sellerId: auth.sellerId,
    canAddProducts: auth.seller.permissions.canAddProducts,
    canEditProducts: auth.seller.permissions.canEditProducts,
    requiresProductApproval: auth.seller.permissions.requiresProductApproval,
    productId: req.params.productId || '',
    payload: req.body || {},
    actorIp: getClientIp(req),
  });
  if (!result.ok || !result.product) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  await syncCatalogSnapshot(getPublicStoreState().products, { replaceAll: false }).catch(() => {});
  await recordSellerActivity({
    vendorId: auth.vendorId,
    sellerId: auth.sellerId,
    action: 'SELLER_PRODUCT_UPDATED',
    details: `تعديل منتج / مخزون: ${result.product.name.ar}`,
    targetId: result.product.id,
  }).catch(() => {});
  return res.json({ success: true, product: result.product });
});

app.post('/api/seller/products/:productId/action', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const auth = await requireSellerAuth(req, res);
  if (!auth) return;
  const action = req.body?.action;
  if (action !== 'toggle_active' && action !== 'request_delete') {
    return res.status(400).json({ success: false, error: 'الإجراء المطلوب غير صالح.' });
  }
  const result = await sellerProductAction({
    vendorId: auth.vendorId,
    productId: req.params.productId || '',
    action,
    canEditProducts: auth.seller.permissions.canEditProducts,
    canDeleteProducts: auth.seller.permissions.canDeleteProducts,
    reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
  });
  if (!result.ok || !result.product) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  await syncCatalogSnapshot(getPublicStoreState().products, { replaceAll: false }).catch(() => {});
  await recordSellerActivity({
    vendorId: auth.vendorId,
    sellerId: auth.sellerId,
    action: action === 'request_delete' ? 'SELLER_PRODUCT_DELETE_REQUESTED' : 'SELLER_PRODUCT_VISIBILITY_TOGGLED',
    details:
      action === 'request_delete'
        ? `طلب حذف المنتج: ${result.product.name.ar}`
        : `${result.product.active ? 'تفعيل ظهور' : 'إخفاء'} المنتج: ${result.product.name.ar}`,
    targetId: result.product.id,
  }).catch(() => {});
  return res.json({ success: true, product: result.product });
});

app.post(
  '/api/seller/media/upload',
  express.raw({
    type: ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/octet-stream'],
    limit: MAX_PRODUCT_IMAGE_UPLOAD_BYTES + 1024 * 64,
  }),
  async (req: Request, res: Response) => {
    const auth = await requireSellerAuth(req, res);
    if (!auth) return;
    if (!auth.seller.permissions.canAddProducts && !auth.seller.permissions.canEditProducts) {
      return res.status(403).json({ success: false, error: 'صلاحية رفع صور المنتجات غير مفعلة لهذا الحساب.' });
    }
    const ip = getClientIp(req);
    const rate = checkSlidingWindowLimit('sellerMediaUpload', auth.vendorId, 25, 60 * 1000);
    if (!rate.allowed) {
      return res.status(429).json({ success: false, error: `يرجى الانتظار ${rate.retryAfterSeconds} ثانية قبل رفع المزيد من الصور.` });
    }
    if (!Buffer.isBuffer(req.body)) {
      return res.status(415).json({ success: false, error: 'يرجى إرسال ملف صورة فعلي (JPEG / PNG / WebP).' });
    }
    const rawFileNameHeader = String(req.headers['x-file-name'] || '');
    let decodedFileName = rawFileNameHeader;
    try {
      decodedFileName = decodeURIComponent(rawFileNameHeader);
    } catch {
      decodedFileName = rawFileNameHeader;
    }
    const result = await uploadVerifiedProductImage({
      buffer: req.body,
      declaredMime: String(req.headers['content-type'] || ''),
      originalName: decodedFileName,
      actorIp: ip,
      actorEmail: auth.seller.email,
    });
    if (!result.ok || !result.url) {
      return res.status(result.statusCode || 400).json({ success: false, error: result.error || 'فشل رفع الصورة.' });
    }
    return res.status(201).json({
      success: true,
      url: result.url,
      fileName: result.fileName,
      sizeBytes: result.sizeBytes,
    });
  }
);

app.get('/api/seller/reports', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const auth = await requireSellerAuth(req, res);
  if (!auth) return;
  await Promise.all([
    syncPaymentDbIfStale(false).catch(() => {}),
    syncStoreStateIfStale(false).catch(() => {}),
  ]);
  const fromParam = typeof req.query.from === 'string' && req.query.from ? new Date(req.query.from).getTime() : 0;
  const toParam =
    typeof req.query.to === 'string' && req.query.to ? new Date(req.query.to).getTime() + 24 * 3600 * 1000 - 1 : Infinity;

  const allOrders = getSellerScopedOrders(auth.vendorId);
  const orders = allOrders.filter((o) => {
    const t = new Date(o.createdAt).getTime();
    return t >= (Number.isFinite(fromParam) ? fromParam : 0) && t <= (Number.isFinite(toParam) ? toParam : Infinity);
  });
  const financials = getScopedVendorFinancials(auth.vendorId);
  const sellerProducts = getSellerScopedProducts(auth.vendorId);
  const company = getStoreCompanyById(auth.vendorId);
  const dashboard = getSellerDashboardData(auth.vendorId, sellerProducts, company);

  return res.json({
    success: true,
    seller: auth.seller,
    currency: financials.currency,
    orders,
    settlements: financials.settlements,
    ledgerEntries: financials.ledgerEntries,
    topProducts: dashboard?.topProducts || [],
    summary: {
      totalOrders: orders.length,
      completedOrders: orders.filter((o) => o.status === 'delivered' || o.status === 'completed').length,
      cancelledOrReturnedOrders: orders.filter((o) => o.status === 'cancelled' || o.status === 'returned').length,
      grossSales: orders
        .filter((o) => o.status !== 'cancelled' && o.status !== 'returned')
        .reduce((s, o) => s + o.sellerGrossTotal, 0),
      commissionDeducted: orders
        .filter((o) => o.status !== 'cancelled' && o.status !== 'returned')
        .reduce((s, o) => s + o.commissionAmount, 0),
      netEarnings: orders
        .filter((o) => o.status !== 'cancelled' && o.status !== 'returned')
        .reduce((s, o) => s + o.netVendorAmount, 0),
      settledTotal: financials.netSettled,
      eligibleTotal: financials.netEligible,
      pendingTotal: financials.netPending,
    },
  });
});

// Owner Admin Seller Accounts & Multi-Vendor Management Routes
app.get('/api/admin/sellers', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  await Promise.all([
    syncSellerAccountsIfStale(true).catch(() => {}),
    syncPaymentDbIfStale(false).catch(() => {}),
    syncStoreStateIfStale(false).catch(() => {}),
  ]);
  const sellers = listSellerAccountsAdmin();
  const companies = getAdminCompaniesSnapshot();
  const adminStore = getAdminStoreState();
  const paymentOverview = getAdminPaymentOverview();

  const enriched = sellers.map((seller) => {
    const fin = getScopedVendorFinancials(seller.vendorId);
    const prodCount = adminStore.products.filter((p) => p.companyId === seller.vendorId).length;
    const pendingProductsCount = adminStore.products.filter(
      (p) => p.companyId === seller.vendorId && p.sellerApprovalStatus === 'pending_review'
    ).length;
    const deletionRequestsCount = adminStore.products.filter(
      (p) => p.companyId === seller.vendorId && p.sellerDeletionRequested === true
    ).length;
    const scopedOrders = getSellerScopedOrders(seller.vendorId);
    return {
      ...seller,
      productsCount: prodCount,
      pendingProductsCount,
      deletionRequestsCount,
      ordersCount: scopedOrders.length,
      grossTotal: fin.grossTotal,
      commissionTotal: fin.commissionTotal,
      netPending: fin.netPending,
      netEligible: fin.netEligible,
      netSettled: fin.netSettled,
      settlements: fin.settlements,
    };
  });

  const pendingProducts = adminStore.products.filter(
    (p) => p.sellerApprovalStatus === 'pending_review' || p.sellerDeletionRequested === true
  );

  return res.json({
    success: true,
    sellers: enriched,
    companies,
    pendingProducts,
    vendorSummaries: paymentOverview.vendorSummaries,
    vendorSettlements: paymentOverview.vendorSettlements || [],
    currency: paymentOverview.config.currency,
  });
});

app.post('/api/admin/sellers', async (req: Request, res: Response) => {
  const admin = requireAdminAuth(req, res);
  if (!admin) return;
  res.setHeader('Cache-Control', 'no-store');
  await syncStoreStateIfStale(true).catch(() => {});

  const body = req.body || {};
  let vendorId = String(body.vendorId || '').trim();
  const storeName = String(body.storeName || '').trim();
  const companies = getAdminCompaniesSnapshot();
  const linkedCompany = vendorId ? companies.find((c) => c.id === vendorId) : undefined;

  if (!linkedCompany) {
    // Allow creating a paired partner/company automatically if not already created
    const adminStore = getAdminStoreState();
    const newCompId = vendorId || `comp_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
    vendorId = newCompId;
    const newComp = {
      id: newCompId,
      name: storeName || 'متجر شريك جديد',
      logo: typeof body.logo === 'string' && body.logo.trim() ? body.logo.trim() : '/assets/images/niapolor-badge.webp',
      phone: String(body.phone || '').trim(),
      email: String(body.email || '').trim().toLowerCase(),
      address: String(body.address || '').trim() || 'تونس',
      governorate: String(body.governorate || 'tunis').trim() || 'tunis',
      description: {
        ar: `${storeName || 'شريك NIAPOLOR'} — بائع معتمد على المنصة`,
        fr: `${storeName || 'Partenaire NIAPOLOR'} — Vendeur certifié`,
        en: `${storeName || 'NIAPOLOR Partner'} — Verified Marketplace Seller`,
      },
      sellerType: 'company' as const,
      isPhonePublic: false,
      deliveryBy: 'niapolor' as const,
    };
    await updateAdminStoreState({ companies: [...adminStore.companies, newComp] }, getClientIp(req));
  }

  const created = await adminCreateSellerAccount({
    vendorId,
    storeName: storeName || linkedCompany?.name || vendorId,
    ownerName: String(body.ownerName || storeName || linkedCompany?.name || ''),
    email: String(body.email || linkedCompany?.email || ''),
    phone: String(body.phone || linkedCompany?.phone || ''),
    governorate: String(body.governorate || linkedCompany?.governorate || 'tunis'),
    address: typeof body.address === 'string' ? body.address : linkedCompany?.address,
    logo: typeof body.logo === 'string' ? body.logo : linkedCompany?.logo,
    password: typeof body.password === 'string' ? body.password : undefined,
    status: body.status,
    permissions: body.permissions,
    commissionRateOverride:
      body.commissionRateOverride === null || body.commissionRateOverride === ''
        ? null
        : body.commissionRateOverride !== undefined
        ? Number(body.commissionRateOverride)
        : undefined,
  });

  if (!created.ok) {
    return res.status(created.statusCode || 400).json({ success: false, error: created.error });
  }

  appendSecurityAuditEvent({
    event: 'SELLER_ACCOUNT_CREATED',
    severity: 'info',
    actor: admin.email,
    ip: getClientIp(req),
    summary: `إنشاء حساب بائع (${created.seller?.storeName}) مرتبط بالشريك ${vendorId}.`,
  });

  return res.status(201).json({
    success: true,
    seller: created.seller,
    ...(created.initialPassword ? { initialPassword: created.initialPassword } : {}),
  });
});

app.put('/api/admin/sellers/:sellerId', async (req: Request, res: Response) => {
  const admin = requireAdminAuth(req, res);
  if (!admin) return;
  res.setHeader('Cache-Control', 'no-store');
  const updated = await adminUpdateSellerAccount(req.params.sellerId || '', req.body || {});
  if (!updated.ok) {
    return res.status(updated.statusCode || 400).json({ success: false, error: updated.error });
  }
  appendSecurityAuditEvent({
    event: 'SELLER_ACCOUNT_UPDATED',
    severity: 'info',
    actor: admin.email,
    ip: getClientIp(req),
    summary: `تحديث بيانات/صلاحيات البائع (${updated.seller?.storeName || req.params.sellerId}) — الحالة: ${updated.seller?.status}.`,
  });
  return res.json({ success: true, seller: updated.seller });
});

app.post('/api/admin/sellers/:sellerId/reset-password', async (req: Request, res: Response) => {
  const admin = requireAdminAuth(req, res);
  if (!admin) return;
  res.setHeader('Cache-Control', 'no-store');
  const customPwd = typeof req.body?.newPassword === 'string' ? req.body.newPassword : undefined;
  const reset = await adminResetSellerPassword(req.params.sellerId || '', customPwd);
  if (!reset.ok) {
    return res.status(reset.statusCode || 400).json({ success: false, error: reset.error });
  }
  appendSecurityAuditEvent({
    event: 'SELLER_PASSWORD_RESET',
    severity: 'warning',
    actor: admin.email,
    ip: getClientIp(req),
    summary: `إعادة تعيين كلمة مرور حساب البائع (${reset.seller?.storeName || req.params.sellerId}).`,
  });
  return res.json({
    success: true,
    temporaryPassword: reset.temporaryPassword,
    seller: reset.seller,
  });
});

app.delete('/api/admin/sellers/:sellerId', async (req: Request, res: Response) => {
  const admin = requireAdminAuth(req, res);
  if (!admin) return;
  res.setHeader('Cache-Control', 'no-store');
  const removed = await adminDeleteSellerAccount(req.params.sellerId || '');
  if (!removed.ok) {
    return res.status(removed.statusCode || 404).json({ success: false, error: removed.error });
  }
  appendSecurityAuditEvent({
    event: 'SELLER_ACCOUNT_DELETED',
    severity: 'warning',
    actor: admin.email,
    ip: getClientIp(req),
    summary: `إزالة حساب دخول البائع (${req.params.sellerId}) مع الإبقاء على السجلات القانونية للطلبات.`,
  });
  return res.json({ success: true });
});

app.post('/api/admin/sellers/products/:productId/review', async (req: Request, res: Response) => {
  const admin = requireAdminAuth(req, res);
  if (!admin) return;
  res.setHeader('Cache-Control', 'no-store');
  const decision = req.body?.decision;
  if (decision !== 'approve' && decision !== 'reject' && decision !== 'clear_delete_request') {
    return res.status(400).json({ success: false, error: 'قرار المراجعة غير صالح.' });
  }
  const reviewed = await adminReviewSellerProduct(req.params.productId || '', decision);
  if (!reviewed.ok) {
    return res.status(reviewed.statusCode || 400).json({ success: false, error: reviewed.error });
  }
  await syncCatalogSnapshot(getPublicStoreState().products, { replaceAll: false }).catch(() => {});
  appendSecurityAuditEvent({
    event: 'SELLER_PRODUCT_REVIEWED',
    severity: 'info',
    actor: admin.email,
    ip: getClientIp(req),
    summary: `مراجعة منتج البائع (${req.params.productId}): ${decision}.`,
  });
  return res.json({ success: true, product: reviewed.product });
});

app.post('/api/store/products/:productId/reviews', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('productReview', ip, 15, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: `تم تجاوز الحد المسموح، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` });
  }
  await Promise.all([
    syncCustomerAccountsIfStale(false).catch(() => {}),
    syncPaymentDbIfStale(false).catch(() => {}),
  ]);
  const sess = resolveCustomerSession(req);
  const customer = sess ? getCustomerById(sess.customerId) : null;

  const verifiedPurchase = hasVerifiedCustomerPurchase({
    productId: req.params.productId,
    customerId: customer?.id,
    customerPhone: customer?.phone,
    orderTrackingNumber:
      typeof req.body?.orderTrackingNumber === 'string' ? req.body.orderTrackingNumber : undefined,
    orderPhone: typeof req.body?.orderPhone === 'string' ? req.body.orderPhone : undefined,
  });

  const result = await addPublicProductReview(req.params.productId, {
    authorName: String(req.body?.authorName || req.body?.customerName || customer?.fullName || ''),
    rating: Number(req.body?.rating),
    comment: String(req.body?.comment || ''),
    verifiedPurchase,
    customerId: customer?.id,
  });
  if (!result.ok) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  emitAdminNotification({
    category: 'activity',
    severity: 'info',
    title: `⭐ تقييم جديد (${req.body?.rating || 5}/5)${verifiedPurchase ? ' — مشتري موثق' : ''}`,
    body: `المنتج: ${result.product?.name?.ar || req.params.productId} — ${req.body?.customerName || req.body?.authorName || customer?.fullName || 'زائر NIAPOLOR'}`,
    url: '/owner/dashboard',
  });
  return res.json({ success: true, product: result.product, review: result.product?.reviews?.[0] });
});

app.post('/api/store/inquiries', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rate = checkSlidingWindowLimit('inquiries', ip, 10, 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({ success: false, error: `تم تجاوز الحد المسموح، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` });
  }
  const result = await addPublicInquiry(req.body || {});
  if (!result.ok) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  emitAdminNotification({
    category: 'support',
    severity: 'info',
    title: '📩 استفسار جديد من صفحة اتصل بنا',
    body: `${result.inquiry?.senderName || 'زبون'}: ${result.inquiry?.subject || ''}`,
    url: '/owner/dashboard',
  });
  return res.json({ success: true, inquiry: result.inquiry });
});

app.post('/api/admin/store/inquiries/:inquiryId/reply', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  const result = await adminReplyToInquiry(req.params.inquiryId, req.body?.reply || '');
  if (!result.ok) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  return res.json({ success: true, inquiry: result.inquiry });
});

// ==========================================
// 🔔 MOBILE WEB PUSH & CONTROL ROOM NOTIFICATIONS
// ==========================================
app.get('/api/notifications/public', async (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  await syncNotificationsIfStale(false).catch(() => {});
  return res.json({
    success: true,
    vapidPublicKey: getVapidPublicKey(),
    announcements: getPublicAnnouncements(),
  });
});

app.post('/api/notifications/public/subscribe', async (req: Request, res: Response) => {
  const result = await subscribePublicPush(req.body?.subscription, getHmacSecret());
  if (!result.ok) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  return res.json({ success: true, unsubscribeToken: result.unsubscribeToken });
});

app.post('/api/notifications/public/unsubscribe', async (req: Request, res: Response) => {
  const result = await unsubscribePublicPush(
    String(req.body?.endpoint || ''),
    String(req.body?.unsubscribeToken || ''),
    getHmacSecret()
  );
  if (!result.ok) {
    return res.status(result.statusCode || 503).json({ success: false, error: result.error });
  }
  return res.json({ success: true });
});

app.get('/api/admin/notifications', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  await syncNotificationsIfStale(true).catch(() => {});
  const since = typeof req.query.since === 'string' ? req.query.since : undefined;
  return res.json({
    success: true,
    ...getAdminNotificationsOverview(since),
  });
});

app.post('/api/admin/notifications/subscribe', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  const result = await subscribeAdminPush(req.body?.subscription, req.body?.deviceLabel);
  if (!result.ok) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  return res.json({ success: true, subscriptionsCount: result.subscriptionsCount });
});

app.post('/api/admin/notifications/unsubscribe', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  const result = await unsubscribeAdminPush(String(req.body?.endpoint || ''));
  if (!result.ok) {
    return res.status(result.statusCode || 503).json({ success: false, error: result.error });
  }
  return res.json({ success: true });
});

app.put('/api/admin/notifications/settings', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  const result = await updateNotificationSettings(req.body || {});
  if (!result.ok) {
    return res.status(result.statusCode || 503).json({ success: false, error: result.error });
  }
  return res.json({ success: true, settings: result.settings });
});

app.post('/api/admin/notifications/read', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  const ids = Array.isArray(req.body?.ids) ? req.body.ids : undefined;
  const result = await markAdminNotificationsRead(ids);
  if (!result.ok) {
    return res.status(result.statusCode || 503).json({ success: false, error: result.error });
  }
  return res.json({ success: true, unreadCount: result.unreadCount });
});

app.delete('/api/admin/notifications', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  const result = await clearAdminNotifications();
  if (!result.ok) {
    return res.status(result.statusCode || 503).json({ success: false, error: result.error });
  }
  return res.json({ success: true });
});

app.post('/api/admin/notifications/test', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  const result = await sendTestAdminPush(typeof req.body?.endpoint === 'string' ? req.body.endpoint : undefined);
  return res.json({ success: true, ...result });
});

// ==========================================
// 🏰 SECRET CONTROL ROOM — AUDIT, INTEGRITY, QUARANTINE & SAFE RECOVERY
// ==========================================

function collectCurrentRecoveryBundle(): RecoveryPayloadBundle {
  return {
    store: getStoreRecoverySnapshot(),
    payments: getPaymentRecoverySnapshot(),
    chatConfig: getPublicChatConfig(),
    notificationSettings: { ...getNotificationSettingsSnapshot() },
    customerAccounts: getCustomerAccountsRecoverySnapshot(),
    legalConsents: getLegalConsentsRecoverySnapshot(),
  };
}

async function verifyStepUpPin(req: Request, pinInput: unknown): Promise<{ ok: boolean; statusCode?: number; error?: string }> {
  const ip = getClientIp(req);
  const lockState = checkLockout('recoveryStepUpPin', ip);
  if (lockState.locked) {
    return {
      ok: false,
      statusCode: 429,
      error: `تم تجميد تأكيد الـ PIN للعمليات الحساسة لمدة ${lockState.remainingSeconds} ثانية.`,
    };
  }
  if (!centralSecurityConfig) {
    await initCentralSecurityConfig();
  }
  const cleanPin = typeof pinInput === 'string' ? pinInput.trim() : '';
  if (!cleanPin) {
    return { ok: false, statusCode: 403, error: 'يلزم إدخال رمز الـ PIN الأمني لتنفيذ هذا الإجراء الحساس.' };
  }
  let valid = false;
  try {
    valid = await argon2.verify(centralSecurityConfig!.pin_argon2, cleanPin);
  } catch {}
  if (!valid) {
    const fail = recordFailedAttempt('recoveryStepUpPin', ip, 3, 60 * 1000);
    appendSecurityAuditEvent({
      event: 'RECOVERY_STEP_UP_PIN_FAILED',
      severity: 'critical',
      actor: OWNER_EMAIL,
      ip,
      summary: `فشل تأكيد رمز الـ PIN عند محاولة إجراء استعادة أو نسخ احتياطي موقع.`,
      meta: { attemptsLeft: fail.attemptsLeft, locked: fail.locked },
    });
    return {
      ok: false,
      statusCode: fail.locked ? 429 : 403,
      error: fail.locked
        ? `محاولات PIN خاطئة متعددة! تم التجميد لمدة ${fail.remainingSeconds} ثانية.`
        : `رمز الـ PIN التأكيدي غير صحيح (المتبقي: ${fail.attemptsLeft}).`,
    };
  }
  resetBucket('recoveryStepUpPin', ip);
  return { ok: true };
}

app.get('/api/admin/security/audit-logs', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  const isExport = req.query.export === '1' || req.query.download === '1';
  if (isExport) {
    await syncOwnerProtectionIfStale(false).catch(() => {});
    const hmacSecret = getValidatedHmacSecret() || '';
    const devCheck = verifyTrustedDeviceToken(parseCookies(req)[TRUSTED_DEVICE_COOKIE_NAME], hmacSecret);
    if (!devCheck.valid) {
      const exportId = typeof req.query.exportId === 'string' ? req.query.exportId.trim() : '';
      if (!exportId) {
        return res.status(403).json({
          success: false,
          requiresExportDelay: true,
          error: 'يتطلب تصدير السجلات من جهاز غير موثوق تقديم طلب تصدير والانتظار 7 أيام.',
        });
      }
      const consume = await checkAndConsumeSecurityExport({ exportId, ip: getClientIp(req) });
      if (!consume.ok) {
        return res.status(consume.statusCode || 403).json({
          success: false,
          unlocksAt: consume.unlocksAt,
          waitRemainingMs: consume.waitRemainingMs,
          error: consume.error,
        });
      }
    }
  }
  const limit = Number(req.query.limit || 100);
  const severity = typeof req.query.severity === 'string' ? req.query.severity : undefined;
  return res.json({
    success: true,
    ...getSecurityAuditLogs(limit, severity),
  });
});

app.get('/api/admin/security/integrity', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  await Promise.all([
    syncCentralSecurityIfStale(true).catch(() => {}),
    syncStoreStateIfStale(true).catch(() => {}),
    syncPaymentDbIfStale(true).catch(() => {}),
  ]);
  const paymentOverview = getAdminPaymentOverview();
  const hmacStatus = getServerHmacStatus();
  const report = runSystemIntegrityAudit({
    actorIp: getClientIp(req),
    centralSecurityConfig,
    hmacSecretLength: hmacStatus.charLength,
    hmacEffectiveBytes: hmacStatus.effectiveBytes,
    hmacFromEnv: hmacStatus.valid,
    storeState: getStoreRecoverySnapshot(),
    paymentPublicConfig: getAdminPaymentConfig(),
    paymentOrders: paymentOverview.orders,
  });
  return res.json({
    success: true,
    report,
    persistenceStatus: getPersistenceStatus(),
  });
});

app.get('/api/admin/security/quarantine', (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  return res.json({
    success: true,
    ...getQuarantineVault(),
  });
});

app.post('/api/admin/security/quarantine/:id/action', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  const action = req.body?.action === 'purge' ? 'purge' : req.body?.action === 'inspect' ? 'inspect' : null;
  if (!action) {
    return res.status(400).json({ success: false, error: 'الإجراء المطلوب غير صالح (inspect أو purge).' });
  }
  const result = await actOnQuarantineItem(req.params.id, action, getClientIp(req));
  if (!result.ok) {
    return res.status(result.statusCode || 400).json({ success: false, error: result.error });
  }
  return res.json({ success: true, item: result.item, vault: getQuarantineVault() });
});

app.get('/api/admin/security/backup/snapshots', (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  return res.json({
    success: true,
    snapshots: listRecoverySnapshots(),
  });
});

app.post('/api/admin/security/backup/create', async (req: Request, res: Response) => {
  const admin = requireAdminAuth(req, res);
  if (!admin) return;
  const pinCheck = await verifyStepUpPin(req, req.body?.confirmPin);
  if (!pinCheck.ok) {
    return res.status(pinCheck.statusCode || 403).json({
      success: false,
      requiresPinConfirmation: true,
      error: pinCheck.error,
    });
  }
  await Promise.all([
    syncStoreStateIfStale(true).catch(() => {}),
    syncPaymentDbIfStale(true).catch(() => {}),
    syncChatDbIfStale(true).catch(() => {}),
    syncNotificationsIfStale(true).catch(() => {}),
    syncCustomerAccountsIfStale(true).catch(() => {}),
    syncLegalConsentsIfStale(true).catch(() => {}),
  ]);
  const created = await createSignedRecoverySnapshot({
    label: typeof req.body?.label === 'string' ? req.body.label : undefined,
    kind: 'manual',
    createdBy: admin.email,
    actorIp: getClientIp(req),
    hmacSecret: getHmacSecret(),
    payload: collectCurrentRecoveryBundle(),
    redactSecrets: true,
  });
  if (!created.ok || !created.snapshot) {
    return res.status(503).json({ success: false, error: created.error || 'تعذر إنشاء اللقطة الموقعة.' });
  }
  return res.json({
    success: true,
    snapshot: created.snapshot,
    snapshots: listRecoverySnapshots(),
  });
});

app.post('/api/admin/security/backup/dry-run', async (req: Request, res: Response) => {
  if (!requireAdminAuth(req, res)) return;
  await Promise.all([
    syncStoreStateIfStale(true).catch(() => {}),
    syncPaymentDbIfStale(true).catch(() => {}),
    syncCustomerAccountsIfStale(true).catch(() => {}),
    syncLegalConsentsIfStale(true).catch(() => {}),
  ]);
  let rawBundle: unknown = req.body?.bundle;
  if (!rawBundle && typeof req.body?.snapshotId === 'string') {
    const snap = getRecoverySnapshotById(req.body.snapshotId);
    if (!snap) {
      return res.status(404).json({ success: false, error: 'اللقطة المطلوبة غير موجودة.' });
    }
    rawBundle = snap;
  }
  const { dryRun } = dryRunRecoveryBundle({
    rawBundle,
    hmacSecret: getHmacSecret(),
    currentPayload: collectCurrentRecoveryBundle(),
    actorIp: getClientIp(req),
  });
  return res.json({ success: true, dryRun });
});

app.post('/api/admin/security/backup/restore', async (req: Request, res: Response) => {
  const admin = requireAdminAuth(req, res);
  if (!admin) return;
  const pinCheck = await verifyStepUpPin(req, req.body?.confirmPin);
  if (!pinCheck.ok) {
    return res.status(pinCheck.statusCode || 403).json({
      success: false,
      requiresPinConfirmation: true,
      error: pinCheck.error,
    });
  }

  let rawBundle: unknown = req.body?.bundle;
  if (!rawBundle && typeof req.body?.snapshotId === 'string') {
    const snap = getRecoverySnapshotById(req.body.snapshotId);
    if (!snap) {
      return res.status(404).json({ success: false, error: 'اللقطة المطلوبة غير موجودة.' });
    }
    rawBundle = snap;
  }

  await Promise.all([
    syncStoreStateIfStale(true).catch(() => {}),
    syncPaymentDbIfStale(true).catch(() => {}),
    syncCustomerAccountsIfStale(true).catch(() => {}),
    syncLegalConsentsIfStale(true).catch(() => {}),
  ]);
  const currentBundle = collectCurrentRecoveryBundle();
  const analysis = dryRunRecoveryBundle({
    rawBundle,
    hmacSecret: getHmacSecret(),
    currentPayload: currentBundle,
    actorIp: getClientIp(req),
  });

  if (!analysis.dryRun.validToApply || !analysis.extracted) {
    return res.status(400).json({
      success: false,
      error: analysis.dryRun.schemaErrors[0] || 'فشل التحقق المبدئي (Dry-Run) للنسخة الاحتياطية.',
      dryRun: analysis.dryRun,
    });
  }

  const requireSigned = req.body?.allowUnsigned !== true;
  if (requireSigned && !analysis.dryRun.signatureValid) {
    return res.status(400).json({
      success: false,
      error: 'النسخة غير موقعة خادمياً بختم HMAC؛ فعّل خيار السماح للاستعادة من نسخة محلية بعد مراجعة الفحص.',
      dryRun: analysis.dryRun,
    });
  }

  const ip = getClientIp(req);
  const preSnap = await createSignedRecoverySnapshot({
    label: `نقطة استرجاع تلقائية قبل استعادة (${new Date().toLocaleTimeString('ar-TN')})`,
    kind: 'pre_restore',
    createdBy: admin.email,
    actorIp: ip,
    hmacSecret: getHmacSecret(),
    payload: currentBundle,
    redactSecrets: false,
  });
  if (!preSnap.ok || !preSnap.snapshot) {
    return res.status(503).json({
      success: false,
      error: preSnap.error || 'تعذر إنشاء نقطة الاسترجاع التلقائية قبل تطبيق الاستعادة؛ تم الإلغاء حفاظاً على البيانات.',
    });
  }

  const extracted = analysis.extracted;
  const storeRes = await restoreStoreRecoverySnapshot(extracted.store);
  if (!storeRes.ok) {
    return res.status(storeRes.statusCode || 503).json({ success: false, error: storeRes.error });
  }

  const payRes = await restorePaymentRecoverySnapshot(extracted.payments, { preserveLiveSecrets: true });
  if (!payRes.ok) {
    await restoreStoreRecoverySnapshot(currentBundle.store).catch(() => {});
    return res.status(payRes.statusCode || 503).json({ success: false, error: payRes.error });
  }

  if (extracted.customerAccounts) {
    const custRes = await restoreCustomerAccountsRecoverySnapshot(extracted.customerAccounts);
    if (!custRes.ok) {
      await restoreStoreRecoverySnapshot(currentBundle.store).catch(() => {});
      await restorePaymentRecoverySnapshot(currentBundle.payments, { preserveLiveSecrets: false }).catch(() => {});
      return res.status(custRes.statusCode || 503).json({ success: false, error: custRes.error });
    }
  }

  if (extracted.legalConsents) {
    const legalRes = await restoreLegalConsentsRecoverySnapshot(extracted.legalConsents);
    if (!legalRes.ok) {
      await restoreStoreRecoverySnapshot(currentBundle.store).catch(() => {});
      await restorePaymentRecoverySnapshot(currentBundle.payments, { preserveLiveSecrets: false }).catch(() => {});
      if (currentBundle.customerAccounts) {
        await restoreCustomerAccountsRecoverySnapshot(currentBundle.customerAccounts).catch(() => {});
      }
      return res.status(legalRes.statusCode || 503).json({ success: false, error: legalRes.error });
    }
  }

  await syncCatalogSnapshot(storeRes.state.products, { replaceAll: true }).catch(() => {});
  await restoreChatConfigSnapshot(extracted.chatConfig).catch(() => {});
  await restoreNotificationSettingsSnapshot(extracted.notificationSettings).catch(() => {});

  appendSecurityAuditEvent({
    event: 'SYSTEM_RECOVERY_APPLIED',
    severity: 'warning',
    actor: admin.email,
    ip,
    summary: `تم تنفيذ استعادة آمنة للبيانات (نقطة التراجع التلقائية: ${preSnap.snapshot.snapshotId}).`,
    meta: {
      preRestoreSnapshotId: preSnap.snapshot.snapshotId,
      signatureValid: analysis.dryRun.signatureValid,
    },
  });

  return res.json({
    success: true,
    preRestoreSnapshotId: preSnap.snapshot.snapshotId,
    dryRun: analysis.dryRun,
    snapshots: listRecoverySnapshots(),
    message: 'تمت الاستعادة بنجاح مع حفظ نقطة تراجع تلقائية ومزامنة الكاتالوج.',
  });
});

app.post('/api/admin/security/backup/rollback', async (req: Request, res: Response) => {
  const admin = requireAdminAuth(req, res);
  if (!admin) return;
  const pinCheck = await verifyStepUpPin(req, req.body?.confirmPin);
  if (!pinCheck.ok) {
    return res.status(pinCheck.statusCode || 403).json({
      success: false,
      requiresPinConfirmation: true,
      error: pinCheck.error,
    });
  }

  const requestedId = typeof req.body?.snapshotId === 'string' ? req.body.snapshotId : '';
  const targetSnap = requestedId
    ? getRecoverySnapshotById(requestedId)
    : (() => {
        const list = listRecoverySnapshots();
        const latestPre = list.find((s) => s.kind === 'pre_restore');
        return latestPre ? getRecoverySnapshotById(latestPre.snapshotId) : null;
      })();

  if (!targetSnap) {
    return res.status(404).json({ success: false, error: 'لا توجد نقطة تراجع (Pre-Restore) متاحة حالياً.' });
  }

  const storeRes = await restoreStoreRecoverySnapshot(targetSnap.payload.store);
  if (!storeRes.ok) {
    return res.status(storeRes.statusCode || 503).json({ success: false, error: storeRes.error });
  }
  const payRes = await restorePaymentRecoverySnapshot(targetSnap.payload.payments, { preserveLiveSecrets: true });
  if (!payRes.ok) {
    return res.status(payRes.statusCode || 503).json({ success: false, error: payRes.error });
  }

  if (targetSnap.payload.customerAccounts) {
    const custRes = await restoreCustomerAccountsRecoverySnapshot(targetSnap.payload.customerAccounts);
    if (!custRes.ok) {
      return res.status(custRes.statusCode || 503).json({ success: false, error: custRes.error });
    }
  }
  if (targetSnap.payload.legalConsents) {
    const legalRes = await restoreLegalConsentsRecoverySnapshot(targetSnap.payload.legalConsents);
    if (!legalRes.ok) {
      return res.status(legalRes.statusCode || 503).json({ success: false, error: legalRes.error });
    }
  }

  await syncCatalogSnapshot(storeRes.state.products, { replaceAll: true }).catch(() => {});
  await restoreChatConfigSnapshot(targetSnap.payload.chatConfig).catch(() => {});
  await restoreNotificationSettingsSnapshot(targetSnap.payload.notificationSettings).catch(() => {});

  appendSecurityAuditEvent({
    event: 'SYSTEM_RECOVERY_ROLLBACK',
    severity: 'warning',
    actor: admin.email,
    ip: getClientIp(req),
    summary: `تم تنفيذ تراجع فوري (Rollback) إلى اللقطة ${targetSnap.snapshotId}.`,
    meta: { snapshotId: targetSnap.snapshotId },
  });

  return res.json({
    success: true,
    restoredSnapshotId: targetSnap.snapshotId,
    snapshots: listRecoverySnapshots(),
    message: `تم التراجع بنجاح واستعادة الحالة السابقة (${targetSnap.snapshotId}).`,
  });
});

app.use((err: any, _req: Request, res: Response, next: any) => {
  if (err instanceof HmacSecretNotConfiguredError || err?.code === 'HMAC_SECRET_NOT_CONFIGURED') {
    return res.status(503).json({
      success: false,
      code: 'HMAC_SECRET_NOT_CONFIGURED',
      error:
        'تعذر تشغيل الوظائف الأمنية الحساسة: متغير البيئة ECHOX_SECURITY_HMAC_SECRET غير مضبوط أو أقصر من 32 بايت.',
    });
  }
  return next(err);
});

// --- SERVER INITIALIZATION & EXPORT (Supports both Render/Dev standalone & Serverless Node adapters) ---
let initPromise: Promise<void> | null = null;

async function ensureServerInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      await Promise.all([
        initCentralSecurityConfig().catch((err) => console.error('[Security] Init notice:', err)),
        hydrateUsedGateNoncesFromCloud().catch((err) => console.error('[Security] Gate nonces hydrate notice:', err)),
        hydrateSecurityEngineFromCloud().catch((err) => console.error('[SecurityEngine] Cloud hydrate notice:', err)),
        hydrateOwnerProtectionFromCloud().catch((err) => console.error('[OwnerProtection] Cloud hydrate notice:', err)),
        hydrateRateLimitsFromCloud().catch((err) => console.error('[Security] Rate limit hydrate notice:', err)),
        hydrateOwnerLockConfigFromCloud().catch((err) => console.error('[LockConfig] Cloud hydrate notice:', err)),
        hydratePaymentDbFromCloud().catch((err) => console.error('[PaymentEngine] Cloud hydrate notice:', err)),
        hydrateChatDbFromCloud().catch((err) => console.error('[ChatEngine] Cloud hydrate notice:', err)),
        hydrateStoreStateFromCloud().catch((err) => console.error('[StoreEngine] Cloud hydrate notice:', err)),
        hydrateNotificationsFromCloud().catch((err) => console.error('[Notifications] Cloud hydrate notice:', err)),
        hydrateCustomerAccountsFromCloud().catch((err) => console.error('[CustomerEngine] Cloud hydrate notice:', err)),
        hydrateSellerAccountsFromCloud().catch((err) => console.error('[SellerEngine] Cloud hydrate notice:', err)),
        hydrateLegalConsentsFromCloud().catch((err) => console.error('[LegalEngine] Cloud hydrate notice:', err)),
        hydrateInvoiceRegistryFromCloud().catch((err) => console.error('[InvoiceEngine] Cloud hydrate notice:', err)),
      ]);

      initStorePaymentBridge();
      registerInvoiceOrderParityProvider({
        getOrderByIdOrTracking: getAuthoritativeOrderForInvoice,
        getSiteLegalIdentity: () => {
          const pub = getPublicStoreState();
          const meta = getStoreLegalPolicyMeta();
          return {
            domain: (process.env.VITE_SITE_URL || process.env.SITE_URL || 'https://niapolor.pages.dev').trim(),
            legalEntity: pub.siteSettings.legalEntityName || 'NIAPOLOR Distribution Tunisie',
            rneNumber: pub.siteSettings.legalProfile?.rneNumber || pub.siteSettings.commercialRegisterId || undefined,
            taxId: pub.siteSettings.legalProfile?.taxId || undefined,
            ...(meta.policyVersion ? {} : {}),
          };
        },
      });
      ensureInitialBankSealAfterHydrate();
      await syncCatalogSnapshot(getPublicStoreState().products, { replaceAll: true, allowEphemeral: true }).catch(() => {});
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

async function startServer() {
  await ensureServerInitialized();

  const hmacStatus = getServerHmacStatus();
  if (!hmacStatus.valid) {
    if (process.env.NODE_ENV === 'production') {
      console.error(
        '[Security CRITICAL] ECHOX_SECURITY_HMAC_SECRET is missing or shorter than 32 bytes. Sensitive security, authentication, session signing, payment sealing, and recovery features are blocked.'
      );
    } else {
      console.error(
        '[Security ERROR] ECHOX_SECURITY_HMAC_SECRET is missing or shorter than 32 bytes. Sensitive security, auth, session, and payment endpoints will return 503 until configured.'
      );
    }
  }

  if (!centralSecurityConfig) {
    const rawAccessSet = Boolean((process.env.ECHOX_BOOTSTRAP_ACCESS_HASH || '').trim());
    const rawPinSet = Boolean((process.env.ECHOX_BOOTSTRAP_PIN_HASH || '').trim());
    const accessValid = Boolean(readBootstrapHashFromEnv('ECHOX_BOOTSTRAP_ACCESS_HASH'));
    const pinValid = Boolean(readBootstrapHashFromEnv('ECHOX_BOOTSTRAP_PIN_HASH'));
    const detail =
      (rawAccessSet && !accessValid) || (rawPinSet && !pinValid)
        ? 'One or both ECHOX_BOOTSTRAP_* variables are not valid $argon2id$ hashes.'
        : 'No persisted owner security store found and ECHOX_BOOTSTRAP_ACCESS_HASH / ECHOX_BOOTSTRAP_PIN_HASH are unset.';
    console.error(
      `[Security CRITICAL] Owner authentication is FAIL-CLOSED (503): ${detail} Connect Firestore (echox:central_security_config) or configure valid Argon2id hashes in Railway Variables.`
    );
  }

  // Synchronize authoritative payment catalog with persisted store products on startup
  await syncCatalogSnapshot(getPublicStoreState().products, { replaceAll: true, allowEphemeral: true });

  await probeCloudPersistenceConnection().catch(() => null);
  const persistence = getPersistenceStatus();
  const ef = persistence.envFlags;
  console.log(
    `[Persistence] Provider=${persistence.provider} | Durable=${persistence.durable} | Cloud=${persistence.cloudEnabled} | CloudVerified=${persistence.cloudVerified} | Reason=${persistence.diagnosticCode} | Source=${persistence.credentialSource || 'none'} | Project=${persistence.firestoreProjectId || ''} | DB=${persistence.firestoreDatabaseId || ''} | EnvFlags=saJson:${ef.saJsonSet ? 1 : 0},saB64:${ef.saBase64Set ? 1 : 0},email:${ef.clientEmailSet ? 1 : 0},key:${ef.privateKeySet ? 1 : 0},gac:${ef.gacSet ? 1 : 0},proj:${ef.projectIdSet ? 1 : 0},db:${ef.databaseIdSet ? 1 : 0} | DataDir=${persistence.dataDir}${persistence.projectIdMismatch ? ' | ProjectMismatch=true' : ''}${persistence.lastCloudError ? ` | Notice=${persistence.lastCloudError}` : ''}`
  );

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (isProd && fs.existsSync(distDir)) {
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '365d',
        immutable: true,
      })
    );
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (base === 'sw.js') {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Service-Worker-Allowed', '/');
          } else if (base === 'sw-precache.json' || base === 'index.html') {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (base === 'manifest.webmanifest' || base === 'manifest.json') {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          } else if (base.startsWith('pwa-') || base.startsWith('apple-touch-icon')) {
            res.setHeader('Cache-Control', 'public, max-age=3600, must-revalidate');
          }
        },
      })
    );
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ success: false, error: 'Endpoint not found' });
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      return res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vitePkg = 'vite';
    const { createServer: createViteServer } = await import(/* @vite-ignore */ vitePkg);
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: ['.run.app', 'localhost', '127.0.0.1'] },
      appType: 'spa',
    });

    app.use(vite.middlewares);
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[ECHOX STORE] Full-Stack Server (${isProd ? 'production' : 'development'}) listening on http://0.0.0.0:${PORT}`);
  });

  const shutdown = async (signal: string) => {
    console.log(`[ECHOX STORE] Received ${signal}, flushing cloud writes and shutting down cleanly...`);
    await flushCloudWrites();
    server.close(() => {
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
}

const isServerlessRuntime = Boolean(
  process.env.VERCEL ||
    process.env.AWS_LAMBDA_FUNCTION_NAME ||
    process.env.ECHOX_DISABLE_LISTEN === '1'
);

if (!isServerlessRuntime) {
  startServer();
}

export async function getReadOnlyHealthDiagnostics(): Promise<Record<string, unknown>> {
  const hmacStatus = getServerHmacStatus();
  const initialPersistence = getPersistenceStatus();
  const cloudMeta =
    initialPersistence.provider === 'firestore'
      ? await loadCloudJsonWithMeta<CentralSecurityConfig>(CLOUD_SECURITY_KEY)
      : { data: null, ok: false, exists: false, docStatus: 'uncheckable' as CloudDocumentStatus };
  const cloudConfig = normalizeCentralSecurityRecord(cloudMeta.data);
  const ownerConfigState = classifySecurityCloudMeta(cloudMeta, cloudConfig);
  const catalogMeta =
    initialPersistence.provider === 'firestore'
      ? await loadCloudJsonWithMeta('echox:storefront_state')
      : { data: null, ok: false, exists: false, docStatus: 'uncheckable' as CloudDocumentStatus };
  const persistence = getPersistenceStatus();
  const durablePersistence =
    persistence.provider === 'firestore'
      ? Boolean(persistence.durable && persistence.cloudVerified === true)
      : Boolean(persistence.durable);
  const ownerCredentialsReady = Boolean(
    cloudConfig &&
      isValidArgon2idHash(cloudConfig.access_code_argon2) &&
      isValidArgon2idHash(cloudConfig.pin_argon2)
  );
  const securityReady = hmacStatus.valid && ownerCredentialsReady && ownerConfigState === 'readable';
  const hosting = getHostingRuntimeInfo();

  return {
    status: securityReady && (!persistence.isEphemeral || durablePersistence) ? 'ok' : 'degraded',
    securityReady,
    hmacConfigured: hmacStatus.valid,
    ownerCredentialsReady,
    ownerConfigState,
    catalogState: catalogMeta.docStatus || 'uncheckable',
    hostingPlatform: hosting.platform,
    hostingRole: hosting.role,
    concurrencyGuard: 'firestore-optimistic-precondition',
    service: 'echox-store-api',
    durablePersistence,
    persistenceProvider: persistence.provider,
    persistenceDiagnosticCode: persistence.diagnosticCode,
    firebaseCredentialSource: persistence.credentialSource || 'none',
    firebaseCredentialMatchedName: persistence.matchedEnvName || null,
    firestoreProjectId: persistence.firestoreProjectId || null,
    firestoreDatabaseId: persistence.firestoreDatabaseId || null,
    timestamp: new Date().toISOString(),
  };
}

export async function getReadOnlySecuritySystemStatus(): Promise<Record<string, unknown>> {
  const health = await getReadOnlyHealthDiagnostics();
  return {
    argon2idEnabled: true,
    hashingAlgorithm: 'Argon2id (m=65536, t=3, p=4)',
    serverSideEnforced: true,
    hmacConfigured: health.hmacConfigured,
    securityReady: health.securityReady,
    durablePersistence: health.durablePersistence,
    persistenceProvider: health.persistenceProvider,
    persistenceDiagnosticCode: health.persistenceDiagnosticCode,
    firebaseCredentialSource: health.firebaseCredentialSource,
    firebaseCredentialMatchedName: health.firebaseCredentialMatchedName,
    firestoreProjectId: health.firestoreProjectId,
    firestoreDatabaseId: health.firestoreDatabaseId,
    ownerConfigState: health.ownerConfigState,
    accessCodeConfigured: health.ownerCredentialsReady,
    pinConfigured: health.ownerCredentialsReady,
  };
}

export { app, ensureServerInitialized };
export default app;
