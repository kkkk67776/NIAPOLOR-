import type {
  CouponRule,
  DeliveryBy,
  FinancialActivityLog,
  GovernorateShippingRule,
  InventoryAuditEntry,
  Language,
  LegalConsentRecord,
  Order,
  OrderItem,
  OrderStatus,
  PaymentMethodType,
  PaymentStatus,
  PaymentSystemPublicConfig,
  PaymentTransaction,
  PosteCcpTransferDetails,
  Product,
  ProductAvailabilityStatus,
  ProductCondition,
  RefundRequest,
  SellerType,
  SupportTransaction,
  TransferProof,
  VendorLedgerEntry,
  VendorSubOrder,
} from '../../src/types/index';
import {
  getGovernorateName,
  isValidDelegationForGovernorate,
  isValidGovernorate,
  normalizeTunisianPhone,
  TUNISIAN_GOVERNORATES,
} from '../../src/data/governorates';
import {
  checkEdgeSlidingWindowLimit,
  EdgeEnv,
  getEdgeClientIp,
  getEdgeRequestOrigin,
  hmacSha256Hex,
  jsonResponse,
  loadEdgeDocWithMeta,
  mutateEdgeDocWithRetry,
  randomHex,
  requireEdgeAdminAuth,
  resolveSharedHmacSecret,
  saveEdgeDoc,
  sha256Hex,
  timingSafeEqualHex,
  verifyEdgeOwnerSession,
} from './firestoreEdge';
import { appendEdgeAdminNotification } from './notificationsEdge';
import { verifyEdgeCustomerSession } from './customerEdge';
import {
  getEdgeLegalStoreMeta,
  maskEdgeIpForAudit,
  recordEdgeLegalConsentEvent,
  validateEdgeExplicitConsentPayload,
} from './legalEdge';

const CLOUD_PAYMENT_KEY = 'echox:payment_system_data';
const CLOUD_STORE_KEY = 'echox:storefront_state';

interface ServerSecretsConfig {
  apiKey: string;
  walletId: string;
  webhookSecret: string;
}

interface InternalPaymentConfig extends PaymentSystemPublicConfig {
  secrets: ServerSecretsConfig;
  bankIntegritySeal?: string;
  shipping: {
    standardShippingFee: number | null;
    freeShippingThreshold: number | null;
    governorateRules?: Record<string, GovernorateShippingRule>;
  };
  coupons?: CouponRule[];
}

interface ProductCatalogEntry {
  id: string;
  sku?: string;
  name?: Product['name'];
  image?: string;
  price: number;
  stock?: number;
  companyId: string;
  companyName: string;
  active: boolean;
  sellerType?: SellerType;
  governorate?: string;
  sellerGovernorate?: string;
  delegation?: string;
  productCondition?: ProductCondition;
  isNegotiable?: boolean;
  availabilityStatus?: ProductAvailabilityStatus;
  needsConfirmation?: boolean;
  deliveryBy?: DeliveryBy;
  deliveryAvailable?: boolean;
  pickupAvailable?: boolean;
  deliveryCost?: number;
  deliveryTime?: string;
}

interface PaymentSystemDatabase {
  config: InternalPaymentConfig;
  catalog: Record<string, ProductCatalogEntry>;
  orders: Order[];
  transactions: PaymentTransaction[];
  vendorLedgers: VendorLedgerEntry[];
  refundRequests: RefundRequest[];
  supportTransactions: SupportTransaction[];
  activityLogs: FinancialActivityLog[];
  inventoryLogs?: InventoryAuditEntry[];
  processedWebhookKeys: string[];
  recentCheckoutRequests?: Array<{
    key: string;
    orderId: string;
    paymentUrl?: string;
    encryptedTrackingToken?: string;
    createdAt: number;
  }>;
}

function buildDefaultGovernorateRules(standardFee = 7.0): Record<string, GovernorateShippingRule> {
  const rules: Record<string, GovernorateShippingRule> = {};
  for (const gov of TUNISIAN_GOVERNORATES) {
    const isGreaterTunis = ['tunis', 'ariana', 'ben_arous', 'manouba'].includes(gov.id);
    rules[gov.id] = {
      governorateId: gov.id,
      enabled: true,
      fee: standardFee,
      estimatedDelivery: isGreaterTunis ? '24–48 ساعة' : '48–72 ساعة',
      useStandardFee: true,
    };
  }
  return rules;
}

const DEFAULT_COUPONS: CouponRule[] = [
  {
    code: 'NIAPOLOR2026',
    discountType: 'percentage',
    discountValue: 10,
    active: true,
    description: 'خصم الإطلاق 10%',
  },
  {
    code: 'NIAPOLOR10',
    discountType: 'percentage',
    discountValue: 10,
    active: true,
    description: 'خصم ترحيبي 10%',
  },
  {
    code: 'ECHOX2026',
    discountType: 'percentage',
    discountValue: 10,
    active: true,
    description: 'خصم 10%',
  },
  {
    code: 'ECHOX10',
    discountType: 'percentage',
    discountValue: 10,
    active: true,
    description: 'خصم 10%',
  },
];

const DEFAULT_CATALOG: Record<string, ProductCatalogEntry> = {};

function createInitialDb(env?: EdgeEnv): PaymentSystemDatabase {
  const now = new Date().toISOString();
  return {
    config: {
      currency: 'TND',
      commissionRatePercent: 10,
      taxRatePercent: 0,
      shipping: {
        standardShippingFee: 7.0,
        freeShippingThreshold: 150.0,
        governorateRules: buildDefaultGovernorateRules(7.0),
      },
      coupons: DEFAULT_COUPONS.map((c) => ({ ...c })),
      methods: {
        cod: { enabled: true },
        bank_transfer: {
          enabled: false,
          accountHolder: 'ECHOX STORE TUNISIE SUARL',
          bankName: 'BIAT — Banque Internationale Arabe de Tunisie',
          ibanOrRib: 'TN59 0800 0000 1234 5678 9012',
          swiftCode: 'BIATTNTT',
          instructions: {
            ar: 'يرجى إجراء التحويل بالمبلغ الدقيق مع إدراج الرقم المرجعي للطلب في خانة البيان (Motif)، ثم إرسال إثبات التحويل للمراجعة والاعتماد.',
            fr: 'Veuillez effectuer le virement du montant exact en mentionnant la référence unique dans le motif, puis soumettre votre justificatif pour validation.',
            en: 'Please transfer the exact total amount including the unique order reference in the transfer note, then submit your transfer proof for admin verification.',
          },
        },
        poste_ccp: {
          enabled: true,
          instructions: {
            ar: 'يرجى إجراء التحويل عبر البريد التونسي (CCP) أو التحويل البريدي/البنكي بالمبلغ الدقيق إلى حساب الـ RIB المحفوظ، مع إدراج المرجع الفريد للطلب (ECH-CCP-...) ثم رفع صورة وصل التحويل للمراجعة والاعتماد اليدوي.',
            fr: 'Veuillez effectuer le virement via la Poste Tunisienne (CCP) du montant exact vers le RIB affiché en mentionnant la référence unique (ECH-CCP-...), puis téléverser le reçu pour vérification manuelle.',
            en: 'Please send the exact amount via Poste Tunisienne (CCP) to the displayed RIB using your unique reference (ECH-CCP-...), then upload your transfer receipt for manual funds verification.',
          },
        },
        online_payment: {
          enabled: false,
          provider: 'konnect',
          mode: 'sandbox',
          hasApiKey: false,
          hasWalletId: false,
          hasWebhookSecret: false,
          readyForLive: false,
        },
      },
      secrets: {
        apiKey: (env?.KONNECT_API_KEY || '').trim(),
        walletId: (env?.KONNECT_WALLET_ID || '').trim(),
        webhookSecret: (env?.PAYMENT_WEBHOOK_SECRET || '').trim(),
      },
      bankIntegritySeal: '',
      updatedAt: now,
    },
    catalog: { ...DEFAULT_CATALOG },
    orders: [],
    transactions: [],
    vendorLedgers: [],
    refundRequests: [],
    supportTransactions: [],
    activityLogs: [
      {
        id: `log_init_${Date.now()}`,
        action: 'PAYMENT_ENGINE_INITIALIZED',
        actor: 'system',
        details: 'Initialized ECHOX STORE multi-vendor payment engine.',
        timestamp: now,
      },
    ],
    inventoryLogs: [],
    processedWebhookKeys: [],
  };
}

function mergePaymentDb(raw: Partial<PaymentSystemDatabase> | null, env?: EdgeEnv): PaymentSystemDatabase {
  const def = createInitialDb(env);
  if (!raw || typeof raw !== 'object') return def;
  return {
    ...def,
    ...raw,
    config: {
      ...def.config,
      ...(raw.config || {}),
      shipping: {
        ...def.config.shipping,
        ...(raw.config?.shipping || {}),
        governorateRules: {
          ...(def.config.shipping.governorateRules || {}),
          ...(raw.config?.shipping?.governorateRules || {}),
        },
      },
      coupons: Array.isArray(raw.config?.coupons) ? raw.config!.coupons : def.config.coupons,
      methods: {
        cod: { ...def.config.methods.cod, ...(raw.config?.methods?.cod || {}) },
        bank_transfer: {
          ...def.config.methods.bank_transfer,
          ...(raw.config?.methods?.bank_transfer || {}),
          instructions: {
            ...def.config.methods.bank_transfer.instructions,
            ...(raw.config?.methods?.bank_transfer?.instructions || {}),
          },
        },
        poste_ccp: {
          ...def.config.methods.poste_ccp,
          ...(raw.config?.methods?.poste_ccp || {}),
          instructions: {
            ...(def.config.methods.poste_ccp?.instructions || { ar: '', fr: '', en: '' }),
            ...(raw.config?.methods?.poste_ccp?.instructions || {}),
          },
        },
        online_payment: {
          ...def.config.methods.online_payment,
          ...(raw.config?.methods?.online_payment || {}),
        },
      },
      secrets: {
        ...def.config.secrets,
        ...(raw.config?.secrets || {}),
      },
    },
    catalog: { ...DEFAULT_CATALOG, ...(raw.catalog || {}) },
    orders: Array.isArray(raw.orders) ? raw.orders : [],
    transactions: Array.isArray(raw.transactions) ? raw.transactions : [],
    vendorLedgers: Array.isArray(raw.vendorLedgers) ? raw.vendorLedgers : [],
    refundRequests: Array.isArray(raw.refundRequests) ? raw.refundRequests : [],
    supportTransactions: Array.isArray(raw.supportTransactions) ? raw.supportTransactions : [],
    activityLogs: Array.isArray(raw.activityLogs) ? raw.activityLogs : def.activityLogs,
    inventoryLogs: Array.isArray(raw.inventoryLogs) ? raw.inventoryLogs : [],
    processedWebhookKeys: Array.isArray(raw.processedWebhookKeys) ? raw.processedWebhookKeys : [],
    recentCheckoutRequests: Array.isArray(raw.recentCheckoutRequests) ? raw.recentCheckoutRequests : [],
  };
}

function maskSecret(val: string): string | undefined {
  if (!val || val.trim().length === 0) return undefined;
  const trimmed = val.trim();
  if (trimmed.length <= 4) return '••••';
  return `••••${trimmed.slice(-4)}`;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function normalizePhone(phone: string): string {
  return (phone || '').replace(/\D/g, '').slice(-8);
}

function toMinorUnits(amount: number, currency: string): number {
  return currency === 'TND' ? Math.round(amount * 1000) : Math.round(amount * 100);
}

function normalizePaymentMethod(method: PaymentMethodType): 'cod' | 'bank_transfer' | 'poste_ccp' | 'online_payment' {
  if (method === 'poste_ccp') return 'poste_ccp';
  if (method === 'bank_transfer') return 'bank_transfer';
  if (method === 'online_payment' || method === 'konnect' || method === 'flouci') return 'online_payment';
  return 'cod';
}

function isSafeHttpsUrl(rawUrl?: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const u = new URL(rawUrl);
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

function sanitizeReceiptImageDataUrl(raw?: string): { ok: boolean; value?: string; error?: string } {
  if (!raw || typeof raw !== 'string') return { ok: true, value: undefined };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: undefined };
  if (trimmed.length > 4_800_000) {
    return { ok: false, error: 'حجم صورة وصل التحويل كبير جداً (الحد الأقصى 3.5 ميغابايت).' };
  }
  const match = trimmed.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) {
    return {
      ok: false,
      error: 'صيغة صورة الوصل غير مدعومة لأسباب أمنية. يرجى رفع صورة PNG أو JPG أو WEBP فقط.',
    };
  }
  const declared = match[1].toLowerCase() === 'jpg' ? 'jpeg' : match[1].toLowerCase();
  const cleanB64 = match[2].replace(/\s+/g, '');
  let bytes: Uint8Array;
  try {
    const bin = atob(cleanB64);
    if (bin.length < 12) {
      return { ok: false, error: 'ملف الصورة غير مكتمل أو تالف.' };
    }
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
  } catch {
    return { ok: false, error: 'بيانات الصورة المشفرة غير صالحة.' };
  }

  let detected: string | null = null;
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    detected = 'png';
  } else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    detected = 'jpeg';
  } else if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    detected = 'gif';
  } else if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    detected = 'webp';
  }

  if (!detected || detected !== declared) {
    return {
      ok: false,
      error: 'رفض أمني: التوقيع الثنائي للملف (Magic Bytes) لا يطابق صيغة الصورة المصرح بها.',
    };
  }

  // Scan decoded header/payload for SVG/script polyglot markers
  const headText = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 4096))).toLowerCase();
  if (
    headText.includes('<svg') ||
    headText.includes('<script') ||
    headText.includes('javascript:') ||
    headText.includes('onload=') ||
    headText.includes('onerror=')
  ) {
    return {
      ok: false,
      error: 'تم صد ملف مشبوه يحتوي على شيفرة قابلة للتنفيذ داخل الصورة.',
    };
  }

  return { ok: true, value: `data:image/${declared};base64,${cleanB64}` };
}

const VALID_EDGE_RECEIPT_FILENAME_RE = /^(rcpt_[a-zA-Z0-9_-]{8,80})\.(jpe?g|png|webp|gif)$/i;
const EDGE_FIRESTORE_RECEIPT_MAX_BYTES = 650 * 1024;

async function signEdgeTransferReceiptToken(fileName: string, hmacSecret: string | null): Promise<string> {
  if (!hmacSecret || hmacSecret.length < 16) return '';
  const sig = await hmacSha256Hex(hmacSecret, `receipt:${fileName}`);
  return sig.slice(0, 24);
}

async function verifyEdgeTransferReceiptToken(
  fileName: string,
  token: string,
  hmacSecret: string | null
): Promise<boolean> {
  const expected = await signEdgeTransferReceiptToken(fileName, hmacSecret);
  if (!expected || !token || expected.length !== token.length) return false;
  return timingSafeEqualHex(expected, token);
}

async function uploadEdgeVerifiedTransferReceipt(
  env: EdgeEnv,
  cleanDataUrl: string,
  hmacSecret: string | null
): Promise<{ ok: boolean; statusCode?: number; url?: string; error?: string }> {
  const trimmed = String(cleanDataUrl || '').trim();
  if (!trimmed) return { ok: true, url: undefined };
  if (trimmed.startsWith('/api/payments/receipts/')) {
    return { ok: true, url: trimmed };
  }
  const match = trimmed.match(/^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    return {
      ok: false,
      statusCode: 400,
      error: 'صيغة صورة الوصل غير مدعومة لأسباب أمنية.',
    };
  }
  const declared = match[1].toLowerCase();
  const cleanB64 = match[2];
  const approxBytes = Math.floor((cleanB64.length * 3) / 4);
  if (approxBytes > EDGE_FIRESTORE_RECEIPT_MAX_BYTES) {
    return {
      ok: false,
      statusCode: 413,
      error: 'حجم صورة الوصل يتجاوز الحد المسموح لتخزين Firestore المباشر (650 كيلوبايت). يرجى ضغط الصورة.',
    };
  }

  const ext = declared === 'jpeg' ? 'jpg' : declared;
  const receiptId = `rcpt_${Date.now()}_${randomHex(6)}`;
  const fileName = `${receiptId}.${ext}`;
  const sig = await signEdgeTransferReceiptToken(fileName, hmacSecret);
  const accessUrl = sig ? `/api/payments/receipts/${fileName}?st=${sig}` : `/api/payments/receipts/${fileName}`;

  const saved = await saveEdgeDoc(env, `echox:receipt_media:${receiptId}`, {
    mediaId: receiptId,
    fileName,
    mime: `image/${declared}`,
    format: declared.toUpperCase(),
    sizeBytes: approxBytes,
    provider: 'firestore',
    createdAt: new Date().toISOString(),
    dataBase64: cleanB64,
  });
  if (!saved.ok) {
    return {
      ok: false,
      statusCode: 503,
      error: saved.error || 'تعذر حفظ صورة الوصل في التخزين السحابي.',
    };
  }
  return { ok: true, url: accessUrl };
}

function getCanonicalBankFields(bank: {
  accountHolder?: string;
  bankName?: string;
  ibanOrRib?: string;
  swiftCode?: string;
}): string {
  return [
    (bank.accountHolder || '').trim(),
    (bank.bankName || '').trim(),
    (bank.ibanOrRib || '').trim(),
    (bank.swiftCode || '').trim(),
  ].join('|');
}

async function computeBankSealWithKey(
  bank: {
    accountHolder?: string;
    bankName?: string;
    ibanOrRib?: string;
    swiftCode?: string;
  },
  secret: string
): Promise<string> {
  return hmacSha256Hex(secret, `bank:${getCanonicalBankFields(bank)}`);
}

async function computeIbanFingerprint(ibanOrRib: string): Promise<string> {
  const clean = (ibanOrRib || '').replace(/\s+/g, '').toUpperCase();
  if (!clean) return 'NONE';
  const digest = (await sha256Hex(clean)).slice(0, 8).toUpperCase();
  return `${digest.slice(0, 4)}-${digest.slice(4, 8)}`;
}

async function resolveOrCreateEdgeHmacSecret(env: EdgeEnv): Promise<string | null> {
  return resolveSharedHmacSecret(env);
}

function isEnvLockedBank(env: EdgeEnv): boolean {
  return Boolean((env.LOCKED_BANK_IBAN || '').trim().length >= 8);
}

async function getVerifiedBankTransferPublicEdge(
  env: EdgeEnv,
  cfg: InternalPaymentConfig,
  docExists: boolean
): Promise<PaymentSystemPublicConfig['methods']['bank_transfer']> {
  const rawBank = cfg.methods.bank_transfer;
  const envIban = (env.LOCKED_BANK_IBAN || '').trim();
  if (envIban.length >= 8) {
    const accountHolder = (env.LOCKED_BANK_HOLDER || rawBank.accountHolder || '').trim();
    const bankName = (env.LOCKED_BANK_NAME || rawBank.bankName || '').trim();
    const swiftCode = (env.LOCKED_BANK_SWIFT || rawBank.swiftCode || '').trim();
    return {
      ...rawBank,
      accountHolder,
      bankName,
      ibanOrRib: envIban,
      swiftCode,
      integrityVerified: true,
      lockedByEnv: true,
      tamperDetected: false,
      ibanFingerprint: await computeIbanFingerprint(envIban),
    };
  }

  const storedSeal = (cfg.bankIntegritySeal || '').trim();
  const sharedSecret = await resolveSharedHmacSecret(env);
  if (!sharedSecret) {
    return {
      ...rawBank,
      enabled: false,
      ibanOrRib: '⚠️ التحويل البنكي معطّل مؤقتاً لعدم ضبط مفتاح التوقيع الخادمي',
      integrityVerified: false,
      lockedByEnv: false,
      tamperDetected: false,
      ibanFingerprint: 'UNCONFIGURED',
    };
  }

  const expectedSeal = await computeBankSealWithKey(rawBank, sharedSecret);
  const sealValid = Boolean(storedSeal && timingSafeEqualHex(storedSeal, expectedSeal));
  if (!sealValid) {
    return {
      ...rawBank,
      enabled: false,
      ibanOrRib: '⚠️ تم تعليق التحويل البنكي تلقائياً لاكتشاف تعديل غير مصرّح به',
      integrityVerified: false,
      lockedByEnv: false,
      tamperDetected: true,
      ibanFingerprint: 'TAMPERED',
    };
  }

  return {
    ...rawBank,
    integrityVerified: true,
    lockedByEnv: false,
    tamperDetected: false,
    ibanFingerprint: await computeIbanFingerprint(rawBank.ibanOrRib),
  };
}

const CCP_MANUAL_VERIFICATION_NOTICE =
  'لا يوجد تحقق آلي من CCP عبر API رسمي — يتم التحقق من وصول المبلغ الفعلي يدوياً في كشف الحساب البريدي/البنكي من طرف المالك قبل اعتماد الطلب وشحنه.';

async function getPosteCcpTransferDetailsEdge(
  env: EdgeEnv,
  cfg: InternalPaymentConfig,
  docExists: boolean
): Promise<{ ok: boolean; statusCode?: number; error?: string; details?: PosteCcpTransferDetails }> {
  if (!cfg.methods.poste_ccp?.enabled) {
    return {
      ok: false,
      statusCode: 403,
      error: 'وسيلة الدفع عبر Poste Tunisienne / CCP غير مفعّلة حالياً من مركز التحكم.',
    };
  }
  const verifiedBank = await getVerifiedBankTransferPublicEdge(env, cfg, docExists);
  if (verifiedBank.tamperDetected || verifiedBank.integrityVerified === false) {
    return {
      ok: false,
      statusCode: 403,
      error: 'تم تعليق عرض بيانات التحويل مؤقتاً لاكتشاف خلل في ختم الأمان الخاص بالحساب.',
    };
  }
  if (!verifiedBank.ibanOrRib || !verifiedBank.ibanOrRib.trim()) {
    return {
      ok: false,
      statusCode: 503,
      error: 'بيانات الـ RIB / CCP غير مضبوطة بعد في إعدادات المالك.',
    };
  }
  return {
    ok: true,
    details: {
      enabled: true,
      accountHolder: verifiedBank.accountHolder,
      bankName: verifiedBank.bankName,
      ibanOrRib: verifiedBank.ibanOrRib,
      swiftCode: verifiedBank.swiftCode,
      instructions: cfg.methods.poste_ccp?.instructions || cfg.methods.bank_transfer.instructions,
      manualVerificationNotice: CCP_MANUAL_VERIFICATION_NOTICE,
    },
  };
}

function isOnlineGatewayReady(cfg: InternalPaymentConfig): boolean {
  const s = cfg.secrets;
  const provider = cfg.methods.online_payment.provider || 'konnect';
  const hasBasicKeys = Boolean(
    s.apiKey && s.apiKey.trim().length >= 8 && s.walletId && s.walletId.trim().length >= 4
  );
  if (!hasBasicKeys) return false;
  if (provider === 'stripe_custom') {
    return Boolean(s.webhookSecret && s.webhookSecret.trim().length >= 8);
  }
  return true;
}

function getHiddenBankTransferPublicEdge(): PaymentSystemPublicConfig['methods']['bank_transfer'] {
  return {
    enabled: false,
    accountHolder: '',
    bankName: '',
    ibanOrRib: '',
    swiftCode: '',
    instructions: { ar: '', fr: '', en: '' },
  };
}

async function getPublicPaymentConfigEdge(
  env: EdgeEnv,
  db: PaymentSystemDatabase,
  docExists: boolean
): Promise<PaymentSystemPublicConfig> {
  const cfg = db.config;
  const ready = isOnlineGatewayReady(cfg);
  const provider = cfg.methods.online_payment.provider || 'konnect';
  const verifiedBank = await getVerifiedBankTransferPublicEdge(env, cfg, docExists);
  const posteCcpReady =
    Boolean(cfg.methods.poste_ccp?.enabled) &&
    verifiedBank.integrityVerified !== false &&
    !verifiedBank.tamperDetected &&
    Boolean(verifiedBank.ibanOrRib && verifiedBank.ibanOrRib.trim().length > 0);
  return {
    currency: cfg.currency,
    commissionRatePercent: cfg.commissionRatePercent,
    taxRatePercent: cfg.taxRatePercent,
    standardShippingFee: cfg.shipping.standardShippingFee,
    freeShippingThreshold: cfg.shipping.freeShippingThreshold,
    shippingRules: cfg.shipping.governorateRules,
    methods: {
      cod: { enabled: !!cfg.methods.cod.enabled },
      bank_transfer: getHiddenBankTransferPublicEdge(),
      poste_ccp: {
        enabled: posteCcpReady,
        instructions: cfg.methods.poste_ccp?.instructions || { ar: '', fr: '', en: '' },
        integrityVerified: verifiedBank.integrityVerified,
        tamperDetected: verifiedBank.tamperDetected,
      },
      online_payment: {
        enabled: !!cfg.methods.online_payment.enabled && ready,
        provider,
        mode: cfg.methods.online_payment.mode || 'sandbox',
        hasApiKey: Boolean(cfg.secrets.apiKey && cfg.secrets.apiKey.trim().length > 0),
        hasWalletId: Boolean(cfg.secrets.walletId && cfg.secrets.walletId.trim().length > 0),
        hasWebhookSecret: Boolean(cfg.secrets.webhookSecret && cfg.secrets.webhookSecret.trim().length > 0),
        readyForLive: ready,
        lastConnectionCheck: cfg.methods.online_payment.lastConnectionCheck,
      },
    },
    updatedAt: cfg.updatedAt,
  };
}

async function getAdminPaymentConfigEdge(
  env: EdgeEnv,
  db: PaymentSystemDatabase,
  docExists: boolean
): Promise<PaymentSystemPublicConfig> {
  const cfg = db.config;
  const ready = isOnlineGatewayReady(cfg);
  const provider = cfg.methods.online_payment.provider || 'konnect';
  const verifiedBank = await getVerifiedBankTransferPublicEdge(env, cfg, docExists);
  return {
    currency: cfg.currency,
    commissionRatePercent: cfg.commissionRatePercent,
    taxRatePercent: cfg.taxRatePercent,
    standardShippingFee: cfg.shipping.standardShippingFee,
    freeShippingThreshold: cfg.shipping.freeShippingThreshold,
    shippingRules: cfg.shipping.governorateRules,
    coupons: cfg.coupons || [],
    methods: {
      cod: { enabled: !!cfg.methods.cod.enabled },
      bank_transfer: verifiedBank,
      poste_ccp: {
        enabled: Boolean(cfg.methods.poste_ccp?.enabled),
        instructions: cfg.methods.poste_ccp?.instructions || { ar: '', fr: '', en: '' },
        integrityVerified: verifiedBank.integrityVerified,
        tamperDetected: verifiedBank.tamperDetected,
      },
      online_payment: {
        enabled: !!cfg.methods.online_payment.enabled && ready,
        provider,
        mode: cfg.methods.online_payment.mode || 'sandbox',
        hasApiKey: Boolean(cfg.secrets.apiKey && cfg.secrets.apiKey.trim().length > 0),
        hasWalletId: Boolean(cfg.secrets.walletId && cfg.secrets.walletId.trim().length > 0),
        hasWebhookSecret: Boolean(cfg.secrets.webhookSecret && cfg.secrets.webhookSecret.trim().length > 0),
        apiKeyMasked: maskSecret(cfg.secrets.apiKey),
        walletIdMasked: maskSecret(cfg.secrets.walletId),
        readyForLive: ready,
        lastConnectionCheck: cfg.methods.online_payment.lastConnectionCheck,
        webhookPath: `/api/payments/webhook/${provider}`,
      },
    },
    updatedAt: cfg.updatedAt,
  };
}

function makeActivity(
  action: string,
  actor: FinancialActivityLog['actor'],
  details: string,
  targetId?: string,
  amount?: number
): FinancialActivityLog {
  return {
    id: `flog_${Date.now()}_${randomHex(3)}`,
    action,
    actor,
    targetId,
    details,
    amount,
    timestamp: new Date().toISOString(),
  };
}

function prependActivity(
  db: PaymentSystemDatabase,
  action: string,
  actor: FinancialActivityLog['actor'],
  details: string,
  targetId?: string,
  amount?: number
): FinancialActivityLog[] {
  return [makeActivity(action, actor, details, targetId, amount), ...db.activityLogs].slice(0, 300);
}

function isBankIdentityChange(
  current: InternalPaymentConfig['methods']['bank_transfer'],
  bankPublicTampered: boolean,
  incoming?: Partial<InternalPaymentConfig['methods']['bank_transfer']>
): boolean {
  if (!incoming) return false;
  const check = (nextVal: string | undefined, curVal: string | undefined) =>
    typeof nextVal === 'string' && nextVal.trim() !== (curVal || '').trim();
  return (
    check(incoming.ibanOrRib, current.ibanOrRib) ||
    check(incoming.accountHolder, current.accountHolder) ||
    check(incoming.bankName, current.bankName) ||
    check(incoming.swiftCode, current.swiftCode) ||
    (incoming.enabled === true && bankPublicTampered)
  );
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 10_000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function computeOrderWebhookTokenEdge(
  hmacSecret: string | null,
  trackingRef: string
): Promise<string> {
  if (!hmacSecret) return '';
  return (await hmacSha256Hex(hmacSecret, `wh1:${trackingRef}`)).slice(0, 32);
}

async function initiateGatewaySessionEdge(
  cfg: InternalPaymentConfig,
  params: {
    amount: number;
    currency: 'TND' | 'EUR' | 'USD';
    trackingRef: string;
    description: string;
    customerName: string;
    customerPhone: string;
    customerEmail?: string;
    origin: string;
    hmacSecret?: string | null;
  }
): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  externalPaymentId?: string;
  paymentUrl?: string;
  provider?: string;
}> {
  const provider = cfg.methods.online_payment.provider || 'konnect';
  const mode = cfg.methods.online_payment.mode || 'sandbox';
  const origin = params.origin.replace(/\/$/, '');
  const amountMinor = toMinorUnits(params.amount, params.currency);
  const successUrl = `${origin}/?payment_return=success&provider=${encodeURIComponent(provider)}&tracking=${encodeURIComponent(params.trackingRef)}`;
  const failUrl = `${origin}/?payment_return=fail&provider=${encodeURIComponent(provider)}&tracking=${encodeURIComponent(params.trackingRef)}`;

  if (provider === 'konnect') {
    const endpoint =
      mode === 'live'
        ? 'https://api.konnect.network/api/v2/payments/init-payment'
        : 'https://api.sandbox.konnect.network/api/v2/payments/init-payment';
    const whToken = await computeOrderWebhookTokenEdge(params.hmacSecret || null, params.trackingRef);
    const webhookUrl = whToken
      ? `${origin}/api/payments/webhook/konnect/${whToken}`
      : `${origin}/api/payments/webhook/konnect`;
    try {
      const initRes = await fetchWithTimeout(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': cfg.secrets.apiKey,
        },
        body: JSON.stringify({
          receiverWalletId: cfg.secrets.walletId,
          token: params.currency,
          amount: amountMinor,
          type: 'immediate',
          description: params.description,
          acceptedPaymentMethods: ['wallet', 'bank_card', 'e-DINAR'],
          lifespan: 20,
          checkoutForm: true,
          addPaymentFeesToAmount: false,
          orderId: params.trackingRef,
          firstName: params.customerName.trim(),
          phoneNumber: params.customerPhone.trim(),
          email: params.customerEmail?.trim() || undefined,
          webhook: webhookUrl,
          successUrl,
          failUrl,
          silentWebhook: true,
        }),
      });
      const initJson: any = await initRes.json().catch(() => ({}));
      if (!initRes.ok || !isSafeHttpsUrl(initJson?.payUrl)) {
        return {
          ok: false,
          statusCode: 502,
          error:
            initJson?.message ||
            'فشل إنشاء جلسة الدفع الإلكتروني مع بوابة Konnect. يرجى التحقق من المفاتيح أو اختيار الدفع عند الاستلام.',
        };
      }
      return {
        ok: true,
        provider: 'konnect',
        externalPaymentId: String(initJson.paymentRef || ''),
        paymentUrl: initJson.payUrl,
      };
    } catch {
      return {
        ok: false,
        statusCode: 502,
        error: 'تعذر الاتصال ببوابة Konnect حالياً. يرجى المحاولة لاحقاً أو اختيار الدفع عند الاستلام.',
      };
    }
  }

  if (provider === 'flouci') {
    if (params.currency !== 'TND') {
      return {
        ok: false,
        statusCode: 400,
        error: 'بوابة Flouci Tunisia تقبل عملة الدينار التونسي (TND) فقط.',
      };
    }
    try {
      const initRes = await fetchWithTimeout('https://developers.flouci.com/api/generate_payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          app_token: cfg.secrets.apiKey,
          app_secret: cfg.secrets.walletId,
          amount: amountMinor,
          accept_card: 'true',
          session_timeout_secs: 1200,
          success_link: successUrl,
          fail_link: failUrl,
          developer_tracking_id: params.trackingRef,
        }),
      });
      const initJson: any = await initRes.json().catch(() => ({}));
      const payLink = initJson?.result?.link;
      const payId = initJson?.result?.payment_id;
      if (!initRes.ok || !initJson?.result?.success || !isSafeHttpsUrl(payLink)) {
        return {
          ok: false,
          statusCode: 502,
          error: 'فشل إنشاء جلسة الدفع عبر بوابة Flouci. يرجى التحقق من App Token و App Secret في مركز التحكم.',
        };
      }
      return {
        ok: true,
        provider: 'flouci',
        externalPaymentId: String(payId || ''),
        paymentUrl: payLink,
      };
    } catch {
      return {
        ok: false,
        statusCode: 502,
        error: 'تعذر الاتصال ببوابة Flouci حالياً. يرجى المحاولة لاحقاً أو اختيار الدفع عند الاستلام.',
      };
    }
  }

  return {
    ok: false,
    statusCode: 400,
    error: 'البوابة المختارة (Custom Bridge) تتطلب ربط رابط دفع خارجي مخصص؛ يرجى اختيار Konnect أو Flouci للدفع المباشر.',
  };
}

async function verifyGatewayPaymentRefEdge(
  cfg: InternalPaymentConfig,
  params: {
    provider: string;
    payRef: string;
    expectedAmount: number;
    expectedCurrency: string;
    expectedOrderId?: string;
  }
): Promise<{ ok: boolean; status: 'completed' | 'pending' | 'failed'; reason?: string; statusCode?: number }> {
  const secrets = cfg.secrets;
  const expectedMinor = toMinorUnits(params.expectedAmount, params.expectedCurrency);

  if (params.provider === 'konnect') {
    if (!secrets.apiKey) {
      return { ok: false, status: 'failed', reason: 'Missing Konnect API key', statusCode: 503 };
    }
    const baseUrl =
      cfg.methods.online_payment.mode === 'live'
        ? `https://api.konnect.network/api/v2/payments/${encodeURIComponent(params.payRef)}`
        : `https://api.sandbox.konnect.network/api/v2/payments/${encodeURIComponent(params.payRef)}`;
    try {
      const checkRes = await fetchWithTimeout(baseUrl, {
        headers: { 'x-api-key': secrets.apiKey },
      });
      const checkJson: any = await checkRes.json().catch(() => ({}));
      if (!checkRes.ok || !checkJson?.payment) {
        return { ok: false, status: 'failed', reason: `Konnect returned HTTP ${checkRes.status}`, statusCode: 502 };
      }
      const pStatus = String(checkJson.payment.status || '').toLowerCase();
      const paidAmount = Number(checkJson.payment.amount);
      const paidToken = String(checkJson.payment.token || params.expectedCurrency).toUpperCase();
      const gatewayOrderId = String(checkJson.payment.orderId || '').trim();

      if (
        params.expectedOrderId &&
        gatewayOrderId &&
        gatewayOrderId.toUpperCase() !== params.expectedOrderId.trim().toUpperCase()
      ) {
        return {
          ok: false,
          status: 'failed',
          reason: `Konnect orderId mismatch (${gatewayOrderId} != ${params.expectedOrderId})`,
          statusCode: 403,
        };
      }
      if (paidToken !== String(params.expectedCurrency).toUpperCase()) {
        return {
          ok: false,
          status: 'failed',
          reason: `Currency mismatch (${paidToken} != ${params.expectedCurrency})`,
          statusCode: 403,
        };
      }
      if (Number.isFinite(paidAmount) && Math.abs(paidAmount - expectedMinor) > 1) {
        return {
          ok: false,
          status: 'failed',
          reason: `Amount tamper mismatch (${paidAmount} != ${expectedMinor})`,
          statusCode: 403,
        };
      }
      if (pStatus === 'completed' || pStatus === 'paid') return { ok: true, status: 'completed' };
      if (pStatus === 'pending') return { ok: true, status: 'pending' };
      return { ok: true, status: 'failed', reason: `Konnect status=${pStatus}` };
    } catch {
      return { ok: false, status: 'failed', reason: 'Failed to reach Konnect verification API', statusCode: 502 };
    }
  }

  if (params.provider === 'flouci') {
    if (!secrets.apiKey || !secrets.walletId) {
      return { ok: false, status: 'failed', reason: 'Missing Flouci credentials', statusCode: 503 };
    }
    try {
      const checkRes = await fetchWithTimeout(
        `https://developers.flouci.com/api/verify_payment/${encodeURIComponent(params.payRef)}`,
        {
          method: 'GET',
          headers: {
            apppublic: secrets.apiKey,
            appsecret: secrets.walletId,
          },
        }
      );
      const checkJson: any = await checkRes.json().catch(() => ({}));
      const result = checkJson?.result;
      if (!checkRes.ok || !result) {
        return { ok: false, status: 'failed', reason: `Flouci returned HTTP ${checkRes.status}`, statusCode: 502 };
      }
      const gatewayTrackId = String(result.developer_tracking_id || '').trim();
      if (
        params.expectedOrderId &&
        gatewayTrackId &&
        gatewayTrackId.toUpperCase() !== params.expectedOrderId.trim().toUpperCase()
      ) {
        return {
          ok: false,
          status: 'failed',
          reason: `Flouci order tracking mismatch (${gatewayTrackId} != ${params.expectedOrderId})`,
          statusCode: 403,
        };
      }
      const fStatus = String(result.status || '').toUpperCase();
      if (fStatus === 'SUCCESS') {
        if (typeof result.amount === 'number' && Math.abs(result.amount - expectedMinor) > 1) {
          return {
            ok: false,
            status: 'failed',
            reason: `Flouci amount tamper mismatch (${result.amount} != ${expectedMinor})`,
            statusCode: 403,
          };
        }
        return { ok: true, status: 'completed' };
      }
      if (fStatus === 'PENDING' || fStatus === 'CREATED') return { ok: true, status: 'pending' };
      return { ok: true, status: 'failed', reason: `Flouci status=${fStatus}` };
    } catch {
      return { ok: false, status: 'failed', reason: 'Failed to reach Flouci verification API', statusCode: 502 };
    }
  }

  return { ok: false, status: 'failed', reason: 'Unsupported provider verification', statusCode: 400 };
}

function getScopedVendorFinancialsFromDb(db: PaymentSystemDatabase, vendorId: string) {
  const entries = db.vendorLedgers.filter((e) => e.vendorId === vendorId);
  const grossTotal = round3(
    entries.filter((e) => e.payoutStatus !== 'reversed').reduce((s, e) => s + e.grossAmount, 0)
  );
  const commissionTotal = round3(
    entries.filter((e) => e.payoutStatus !== 'reversed').reduce((s, e) => s + e.commissionAmount, 0)
  );
  const netPending = round3(entries.filter((e) => e.payoutStatus === 'pending').reduce((s, e) => s + e.netAmount, 0));
  const netEligible = round3(
    entries.filter((e) => e.payoutStatus === 'eligible').reduce((s, e) => s + e.netAmount, 0)
  );
  const netSettled = round3(entries.filter((e) => e.payoutStatus === 'settled').reduce((s, e) => s + e.netAmount, 0));

  const subOrders = db.orders.flatMap((o) =>
    (o.subOrders || [])
      .filter((s) => s.vendorId === vendorId)
      .map((s) => ({
        ...s,
        orderPaymentStatus: o.paymentStatus,
        orderTrackingStatus: o.status,
        paymentMethod: o.paymentMethod,
      }))
  );

  return {
    vendorId,
    currency: db.config.currency,
    grossTotal,
    commissionTotal,
    netPending,
    netEligible,
    netSettled,
    subOrders,
    ledgerEntries: entries,
  };
}

function canOrderShip(order: Pick<Order, 'paymentMethod' | 'paymentStatus'>): boolean {
  const norm = normalizePaymentMethod(order.paymentMethod);
  if (norm === 'cod') return true;
  return order.paymentStatus === 'Paid' || order.paymentStatus === 'paid';
}

function applyGatewayStatusToOrder(
  db: PaymentSystemDatabase,
  txn: PaymentTransaction,
  nextStatus: PaymentStatus,
  sourceTag: string,
  failureReason?: string
): Order | undefined {
  const now = new Date().toISOString();
  if (txn.status === 'Refunded' || txn.status === 'Cancelled') {
    return db.orders.find((o) => o.id === txn.orderId);
  }
  if (txn.status === 'Paid' && nextStatus !== 'Paid') {
    return db.orders.find((o) => o.id === txn.orderId);
  }

  txn.status = nextStatus;
  txn.failureReason = nextStatus === 'Payment Failed' ? failureReason : undefined;
  txn.updatedAt = now;

  const order = db.orders.find((o) => o.id === txn.orderId);
  if (order && order.paymentStatus !== 'Refunded' && order.paymentStatus !== 'Cancelled') {
    if (!(order.paymentStatus === 'Paid' && nextStatus !== 'Paid')) {
      order.paymentStatus = nextStatus;
      order.updatedAt = now;
      if (nextStatus === 'Paid') {
        order.statusHistory = [
          ...order.statusHistory,
          { status: order.status, timestamp: now, note: `تم تأكيد الدفع الإلكتروني تلقائياً (${sourceTag})` },
        ];
      }
      if (order.subOrders) {
        order.subOrders.forEach((s) => {
          s.payoutStatus = nextStatus === 'Paid' ? 'eligible' : 'pending';
          s.updatedAt = now;
        });
      }
    }
  }

  db.vendorLedgers.forEach((entry) => {
    if (entry.orderId === txn.orderId) {
      if (!(entry.paymentStatus === 'Paid' && nextStatus !== 'Paid')) {
        entry.paymentStatus = nextStatus;
        entry.payoutStatus = nextStatus === 'Paid' ? 'eligible' : 'pending';
        entry.updatedAt = now;
      }
    }
  });

  return order;
}

function stripOrderSecretsEdge(order: Order): Order {
  const { trackingTokenHash: _h, trackingToken: _t, ...clean } = order;
  return clean;
}

async function hashTrackingTokenEdge(token: string, hmacSecret: string | null): Promise<string> {
  const clean = (token || '').trim();
  if (!clean) return '';
  if (hmacSecret) {
    return hmacSha256Hex(hmacSecret, `track:${clean}`);
  }
  return sha256Hex(`track:${clean}`);
}

async function verifyTrackingTokenEdge(
  order: Order,
  candidateToken: string | undefined,
  hmacSecret: string | null
): Promise<boolean> {
  const clean = (candidateToken || '').trim();
  if (!clean || clean.length < 16 || !order.trackingTokenHash) return false;
  const computed = await hashTrackingTokenEdge(clean, hmacSecret);
  return Boolean(computed && timingSafeEqualHex(computed, order.trackingTokenHash));
}

function maskPersonNameEdge(raw: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '***';
  return clean
    .split(/\s+/)
    .map((p) => (p.length <= 1 ? '*' : `${p.slice(0, 1)}${'*'.repeat(Math.min(4, p.length - 1))}`))
    .join(' ');
}

function maskPhoneNumberEdge(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 4) return '****';
  return `${digits.slice(0, 2)}****${digits.slice(-2)}`;
}

function calculateShippingForLocationEdge(
  cfg: InternalPaymentConfig,
  params: { governorate: string; delegation?: string; subtotal: number }
): {
  ok: boolean;
  statusCode?: number;
  code?: string;
  error?: string;
  shippingFee: number;
  estimatedDelivery: string;
  freeShippingApplied: boolean;
} {
  const gov = String(params.governorate || '').trim();
  const delegation = String(params.delegation || '').trim();
  if (!isValidGovernorate(gov)) {
    return {
      ok: false,
      statusCode: 400,
      code: 'INVALID_LOCATION',
      error: 'يرجى اختيار الولاية التونسية من القائمة المعتمدة.',
      shippingFee: 0,
      estimatedDelivery: '',
      freeShippingApplied: false,
    };
  }
  if (delegation && !isValidDelegationForGovernorate(gov, delegation)) {
    return {
      ok: false,
      statusCode: 400,
      code: 'INVALID_LOCATION',
      error: 'يرجى اختيار المعتمدية التابعة للولاية المختارة.',
      shippingFee: 0,
      estimatedDelivery: '',
      freeShippingApplied: false,
    };
  }
  const rule = cfg.shipping?.governorateRules?.[gov];
  if (!rule) {
    return {
      ok: false,
      statusCode: 400,
      code: 'SHIPPING_UNCONFIGURED',
      error: 'قواعد الشحن لهذه الولاية غير مهيأة حالياً — يرجى التواصل مع الإدارة.',
      shippingFee: 0,
      estimatedDelivery: '',
      freeShippingApplied: false,
    };
  }
  const delOverride = delegation && rule.delegationOverrides ? rule.delegationOverrides[delegation] : undefined;
  if (rule.enabled === false || delOverride?.enabled === false) {
    return {
      ok: false,
      statusCode: 400,
      code: 'SHIPPING_UNAVAILABLE',
      error: 'التوصيل غير متاح حالياً لهذه المنطقة.',
      shippingFee: 0,
      estimatedDelivery: '',
      freeShippingApplied: false,
    };
  }
  let rawBaseFee: number | null | undefined;
  if (delOverride && delOverride.fee !== undefined) {
    rawBaseFee = delOverride.fee;
  } else if (rule.useStandardFee) {
    rawBaseFee = cfg.shipping.standardShippingFee;
  } else {
    rawBaseFee = rule.fee;
  }
  if (typeof rawBaseFee !== 'number' || !Number.isFinite(rawBaseFee) || rawBaseFee < 0) {
    return {
      ok: false,
      statusCode: 400,
      code: 'SHIPPING_UNCONFIGURED',
      error: 'تعريفة الشحن لهذه الولاية لم يتم ضبطها بعد.',
      shippingFee: 0,
      estimatedDelivery: '',
      freeShippingApplied: false,
    };
  }
  const baseFee = round3(rawBaseFee);
  const threshold =
    rule.freeShippingThreshold !== undefined && rule.freeShippingThreshold !== null
      ? rule.freeShippingThreshold
      : cfg.shipping.freeShippingThreshold;
  const freeShippingApplied =
    typeof threshold === 'number' && Number.isFinite(threshold) && threshold > 0 && params.subtotal >= threshold;
  const shippingFee = freeShippingApplied ? 0 : baseFee;
  const estimatedDelivery =
    (delOverride?.estimatedDelivery && delOverride.estimatedDelivery.trim()) ||
    rule.estimatedDelivery ||
    '48 ساعة';
  return { ok: true, shippingFee, estimatedDelivery, freeShippingApplied };
}

function validateCouponEdge(
  cfg: InternalPaymentConfig,
  params: { couponCode?: string; subtotal: number }
): {
  ok: boolean;
  statusCode?: number;
  code?: string;
  error?: string;
  discount: number;
  coupon: CouponRule | null;
} {
  const cleanCode = String(params.couponCode || '').trim().toUpperCase();
  if (!cleanCode) return { ok: true, discount: 0, coupon: null };
  const found = (cfg.coupons || []).find((c) => c.code.trim().toUpperCase() === cleanCode);
  if (!found || found.active === false) {
    return { ok: false, statusCode: 400, code: 'INVALID_COUPON', error: 'كود الخصم غير صالح أو تم إيقافه.', discount: 0, coupon: null };
  }
  if (found.expiresAt) {
    const expMs = new Date(found.expiresAt).getTime();
    if (Number.isFinite(expMs) && expMs <= Date.now()) {
      return { ok: false, statusCode: 400, code: 'EXPIRED_COUPON', error: 'انتهت صلاحية كود الخصم هذا.', discount: 0, coupon: null };
    }
  }
  if (typeof found.minSubtotal === 'number' && Number.isFinite(found.minSubtotal) && params.subtotal < found.minSubtotal) {
    return {
      ok: false,
      statusCode: 400,
      code: 'COUPON_MIN_SUBTOTAL',
      error: `يتطلب هذا الكوبون حداً أدنى للمشتريات قدره ${found.minSubtotal.toFixed(3)} ${cfg.currency}.`,
      discount: 0,
      coupon: null,
    };
  }
  let rawDiscount =
    found.discountType === 'fixed'
      ? found.discountValue
      : params.subtotal * (Math.min(100, Math.max(0, found.discountValue)) / 100);
  if (typeof found.maxDiscount === 'number' && Number.isFinite(found.maxDiscount) && found.maxDiscount > 0) {
    rawDiscount = Math.min(rawDiscount, found.maxDiscount);
  }
  return {
    ok: true,
    discount: round3(Math.min(params.subtotal, Math.max(0, rawDiscount))),
    coupon: { ...found },
  };
}

function restoreOrderStockOnceEdge(
  db: PaymentSystemDatabase,
  order: Order,
  reason: 'order_cancel_restore' | 'order_refund_restore',
  actor: string
): InventoryAuditEntry[] {
  if (!order.stockDeducted || order.stockRestored) return [];
  const addedLogs: InventoryAuditEntry[] = [];
  const qtyByProduct = new Map<string, number>();
  for (const item of order.items || []) {
    const qty = Math.max(0, Math.floor(Number(item?.quantity) || 0));
    if (item?.productId && qty > 0) {
      qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) || 0) + qty);
    }
  }
  for (const [productId, qty] of qtyByProduct.entries()) {
    const cat = db.catalog[productId];
    if (cat) {
      const prevStock = typeof cat.stock === 'number' ? Math.max(0, Math.floor(cat.stock)) : 0;
      const nextStock = prevStock + qty;
      db.catalog[productId] = { ...cat, stock: nextStock };
      addedLogs.push({
        id: `inv_${Date.now()}_${randomHex(3)}`,
        productId,
        sku: cat.sku,
        productName: cat.name?.ar || cat.name?.en || productId,
        delta: qty,
        previousStock: prevStock,
        newStock: nextStock,
        reason,
        orderId: order.id,
        trackingNumber: order.trackingNumber,
        actor,
        timestamp: new Date().toISOString(),
      });
    }
  }
  order.stockRestored = true;
  return addedLogs;
}

export async function syncEdgeCatalogSnapshot(
  env: EdgeEnv,
  products: Array<{
    id: string;
    sku?: string;
    name?: Product['name'];
    images?: string[];
    stock?: number;
    price: number;
    companyId?: string;
    companyName?: string;
    active?: boolean;
    sellerType?: SellerType;
    governorate?: string;
    sellerGovernorate?: string;
    delegation?: string;
    productCondition?: ProductCondition;
    isNegotiable?: boolean;
    availabilityStatus?: ProductAvailabilityStatus;
    needsConfirmation?: boolean;
    deliveryBy?: DeliveryBy;
    deliveryAvailable?: boolean;
    pickupAvailable?: boolean;
    deliveryCost?: number;
    deliveryTime?: string;
  }>,
  options?: { replaceAll?: boolean }
): Promise<{ ok: boolean; statusCode?: number; error?: string }> {
  if (!Array.isArray(products)) return { ok: true };
  const hmacSecret = await resolveOrCreateEdgeHmacSecret(env);

  const mut = await mutateEdgeDocWithRetry<PaymentSystemDatabase, boolean>(
    env,
    CLOUD_PAYMENT_KEY,
    async (raw) => {
      const db = mergePaymentDb(raw, env);
      const nextCatalog = { ...db.catalog };
      const seenIds = new Set<string>();
      for (const p of products) {
        if (!p || !p.id || typeof p.price !== 'number' || !Number.isFinite(p.price) || p.price < 0) continue;
        seenIds.add(p.id);
        const existing = nextCatalog[p.id];
        nextCatalog[p.id] = {
          id: p.id,
          sku: p.sku || existing?.sku || p.id.toUpperCase(),
          name: p.name || existing?.name,
          image: p.images?.[0] || existing?.image || '',
          price: round3(p.price),
          stock:
            typeof p.stock === 'number' && Number.isFinite(p.stock)
              ? Math.max(0, Math.floor(p.stock))
              : existing?.stock ?? 0,
          companyId: p.companyId || existing?.companyId || 'comp_echox',
          companyName: p.companyName || existing?.companyName || 'NIAPOLOR Distribution Tunisie',
          active: p.active !== false,
          ...(p.sellerType || existing?.sellerType ? { sellerType: p.sellerType || existing?.sellerType } : {}),
          ...(p.governorate || existing?.governorate ? { governorate: p.governorate || existing?.governorate } : {}),
          ...(p.sellerGovernorate || existing?.sellerGovernorate
            ? { sellerGovernorate: p.sellerGovernorate || existing?.sellerGovernorate }
            : {}),
          ...(p.delegation || existing?.delegation ? { delegation: p.delegation || existing?.delegation } : {}),
          ...(p.productCondition || existing?.productCondition
            ? { productCondition: p.productCondition || existing?.productCondition }
            : {}),
          ...(typeof p.isNegotiable === 'boolean'
            ? { isNegotiable: p.isNegotiable }
            : typeof existing?.isNegotiable === 'boolean'
            ? { isNegotiable: existing.isNegotiable }
            : {}),
          ...(p.availabilityStatus || existing?.availabilityStatus
            ? { availabilityStatus: p.availabilityStatus || existing?.availabilityStatus }
            : {}),
          ...(typeof p.needsConfirmation === 'boolean'
            ? { needsConfirmation: p.needsConfirmation }
            : typeof existing?.needsConfirmation === 'boolean'
            ? { needsConfirmation: existing.needsConfirmation }
            : {}),
          ...(p.deliveryBy || existing?.deliveryBy ? { deliveryBy: p.deliveryBy || existing?.deliveryBy } : {}),
          ...(typeof p.deliveryAvailable === 'boolean'
            ? { deliveryAvailable: p.deliveryAvailable }
            : typeof existing?.deliveryAvailable === 'boolean'
            ? { deliveryAvailable: existing.deliveryAvailable }
            : {}),
          ...(typeof p.pickupAvailable === 'boolean'
            ? { pickupAvailable: p.pickupAvailable }
            : typeof existing?.pickupAvailable === 'boolean'
            ? { pickupAvailable: existing.pickupAvailable }
            : {}),
          ...(typeof p.deliveryCost === 'number' && Number.isFinite(p.deliveryCost) && p.deliveryCost >= 0
            ? { deliveryCost: round3(p.deliveryCost) }
            : typeof existing?.deliveryCost === 'number'
            ? { deliveryCost: existing.deliveryCost }
            : {}),
          ...(p.deliveryTime || existing?.deliveryTime ? { deliveryTime: p.deliveryTime || existing?.deliveryTime } : {}),
        };
      }
      if (options?.replaceAll) {
        Object.keys(nextCatalog).forEach((catId) => {
          if (!seenIds.has(catId) && nextCatalog[catId]) {
            nextCatalog[catId] = { ...nextCatalog[catId], active: false };
          }
        });
      }
      const nextConfig = { ...db.config };
      if (!nextConfig.bankIntegritySeal && hmacSecret) {
        nextConfig.bankIntegritySeal = await computeBankSealWithKey(
          nextConfig.methods.bank_transfer,
          hmacSecret
        );
      }
      return {
        nextDoc: { ...db, config: nextConfig, catalog: nextCatalog },
        result: true,
      };
    }
  );
  if (!mut.ok) {
    return { ok: false, statusCode: mut.statusCode || 503, error: mut.error };
  }
  return { ok: true };
}

export async function handleEdgePaymentsRoute(
  request: Request,
  env: EdgeEnv,
  pathname: string,
  waitUntil?: (p: Promise<unknown>) => void,
  rawBodyText?: string
): Promise<Response | null> {
  const method = request.method.toUpperCase();

  const parseJsonBody = async (): Promise<any> => {
    if (typeof rawBodyText === 'string' && rawBodyText.length > 0) {
      try {
        return JSON.parse(rawBodyText);
      } catch {
        return {};
      }
    }
    return request.json().catch(() => ({}));
  };

  // 0. Stream Private Signed Transfer Receipt
  const receiptMatch = pathname.match(/^\/api\/payments\/receipts\/([^/]+)$/);
  if (method === 'GET' && receiptMatch) {
    const fileName = decodeURIComponent(receiptMatch[1] || '').trim();
    const match = fileName.match(VALID_EDGE_RECEIPT_FILENAME_RE);
    const sess = await verifyEdgeOwnerSession(request, env);
    const isAdmin = Boolean(sess && sess.codeVerified);
    const url = new URL(request.url);
    const st = (url.searchParams.get('st') || '').trim();
    const hmacSecret = await resolveOrCreateEdgeHmacSecret(env);
    const hasValidSig = await verifyEdgeTransferReceiptToken(fileName, st, hmacSecret);

    if (!isAdmin && !hasValidSig) {
      return jsonResponse(
        { success: false, error: 'صلاحية عرض وصل التحويل مفقودة أو غير صالحة.' },
        st ? 403 : 401
      );
    }
    if (!match) {
      return jsonResponse({ success: false, error: 'ملف وصل التحويل غير موجود.' }, 404);
    }

    const receiptId = match[1];
    const loaded = await loadEdgeDocWithMeta<{ mime?: string; dataBase64?: string }>(
      env,
      `echox:receipt_media:${receiptId}`
    );
    if (!loaded.ok || !loaded.data?.dataBase64) {
      // Allow proxy fallback to upstream Node backend in case asset was stored on R2/disk
      return null;
    }

    try {
      const binStr = atob(loaded.data.dataBase64);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) {
        bytes[i] = binStr.charCodeAt(i);
      }
      const mime = loaded.data.mime || 'image/jpeg';
      return new Response(bytes, {
        status: 200,
        headers: {
          'Content-Type': mime,
          'Cache-Control': 'private, max-age=86400',
          'X-Content-Type-Options': 'nosniff',
          'X-Robots-Tag': 'noindex, nofollow',
          'Cross-Origin-Resource-Policy': 'cross-origin',
          'Content-Length': String(bytes.length),
        },
      });
    } catch {
      return jsonResponse({ success: false, error: 'بيانات صورة الوصل غير صالحة.' }, 500);
    }
  }

  // 1. Public Payment Config
  if (method === 'GET' && pathname === '/api/payments/config') {
    const loaded = await loadEdgeDocWithMeta<Partial<PaymentSystemDatabase>>(env, CLOUD_PAYMENT_KEY);
    if (!loaded.ok) return jsonResponse({ success: false, error: loaded.error }, 503);
    const db = mergePaymentDb(loaded.data, env);
    return jsonResponse(await getPublicPaymentConfigEdge(env, db, loaded.exists));
  }

  // 1.1 On-demand Poste Tunisienne / CCP Transfer Details (revealed ONLY when selected)
  if (method === 'GET' && pathname === '/api/payments/poste-ccp/details') {
    const ip = getEdgeClientIp(request);
    const rate = checkEdgeSlidingWindowLimit('posteCcpDetails', ip, 40, 60_000);
    if (!rate.allowed) {
      return jsonResponse(
        { success: false, error: `تم تجاوز الحد المسموح، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` },
        429
      );
    }
    const loaded = await loadEdgeDocWithMeta<Partial<PaymentSystemDatabase>>(env, CLOUD_PAYMENT_KEY);
    if (!loaded.ok) return jsonResponse({ success: false, error: loaded.error }, 503);
    const db = mergePaymentDb(loaded.data, env);
    const result = await getPosteCcpTransferDetailsEdge(env, db.config, loaded.exists);
    if (!result.ok || !result.details) {
      return jsonResponse({ success: false, error: result.error || 'تعذر تحميل بيانات التحويل.' }, result.statusCode || 403);
    }
    const res = jsonResponse({ success: true, ...result.details });
    res.headers.set('Cache-Control', 'no-store');
    return res;
  }

  // 2. Catalog Price Sync (Admin)
  if (method === 'POST' && pathname === '/api/admin/payments/catalog-sync') {
    const auth = await requireEdgeAdminAuth(request, env);
    if (!auth.ok) return auth.response;
    const body = await parseJsonBody();
    const res = await syncEdgeCatalogSnapshot(env, body?.products, { replaceAll: false });
    if (!res.ok) return jsonResponse({ success: false, error: res.error }, res.statusCode || 503);
    return jsonResponse({ success: true });
  }

  // 2.1 Server Quote & Coupon Validation
  if (method === 'POST' && pathname === '/api/payments/quote') {
    const ip = getEdgeClientIp(request);
    const rate = checkEdgeSlidingWindowLimit('paymentQuote', ip, 45, 60_000);
    if (!rate.allowed) {
      return jsonResponse({ success: false, error: `تم تجاوز الحد المسموح، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` }, 429);
    }
    const body = await parseJsonBody();
    const loaded = await loadEdgeDocWithMeta<Partial<PaymentSystemDatabase>>(env, CLOUD_PAYMENT_KEY);
    if (!loaded.ok) return jsonResponse({ success: false, error: loaded.error }, 503);
    const db = mergePaymentDb(loaded.data, env);
    if (!body || !Array.isArray(body.items) || body.items.length === 0) {
      return jsonResponse({ success: false, code: 'EMPTY_CART', error: 'السلة فارغة — لا يمكن حساب الفاتورة.' }, 400);
    }
    const qtyByProd = new Map<string, number>();
    const verifiedItems: OrderItem[] = [];
    const priceMismatches: Array<{ productId: string; oldPrice: number; newPrice: number }> = [];
    for (const rawItem of body.items) {
      const pid = String(rawItem?.productId || '').trim();
      const qty = Math.floor(Number(rawItem?.quantity));
      if (!pid || !Number.isFinite(qty) || qty <= 0 || qty > 1000) {
        return jsonResponse({ success: false, code: 'INVALID_QUANTITY', error: `كمية غير صالحة للمنتج ${pid}.` }, 400);
      }
      const cat = db.catalog[pid];
      if (!cat) {
        return jsonResponse({ success: false, code: 'UNKNOWN_PRODUCT', error: `المنتج (${pid}) غير موجود في الكاتالوج.` }, 400);
      }
      if (!cat.active) {
        return jsonResponse({ success: false, code: 'PRODUCT_INACTIVE', error: `المنتج ${pid} غير متاح حالياً للشراء.` }, 400);
      }
      if (typeof rawItem.unitPrice === 'number' && Math.abs(rawItem.unitPrice - cat.price) > 0.01) {
        priceMismatches.push({ productId: pid, oldPrice: rawItem.unitPrice, newPrice: cat.price });
      }
      qtyByProd.set(pid, (qtyByProd.get(pid) || 0) + qty);
      verifiedItems.push({
        productId: pid,
        sku: cat.sku || pid.toUpperCase(),
        productName: cat.name || rawItem.productName || { ar: pid, fr: pid, en: pid },
        productImage: cat.image || rawItem.productImage || '',
        companyId: cat.companyId,
        companyName: cat.companyName,
        unitPrice: cat.price,
        quantity: qty,
        totalPrice: round3(cat.price * qty),
      });
    }
    for (const [pid, totQty] of qtyByProd.entries()) {
      const cat = db.catalog[pid];
      const avail = typeof cat?.stock === 'number' ? Math.max(0, Math.floor(cat.stock)) : 0;
      if (avail < totQty) {
        return jsonResponse({ success: false, code: 'STOCK_UNAVAILABLE', error: `الكمية المطلوبة للمنتج (${pid}) تتجاوز المخزون المتوفر (${avail}).` }, 409);
      }
    }
    const subtotal = round3(verifiedItems.reduce((s, i) => s + i.totalPrice, 0));
    const couponCheck = validateCouponEdge(db.config, { couponCode: body.couponCode, subtotal });
    if (!couponCheck.ok) {
      return jsonResponse({ success: false, code: couponCheck.code, error: couponCheck.error }, couponCheck.statusCode || 400);
    }
    const discount = couponCheck.discount;
    const netTotal = Math.max(0, round3(subtotal - discount));
    const taxAmount = round3(netTotal * (db.config.taxRatePercent / 100));
    let shippingFee = 0;
    let estimatedDelivery = '';
    let freeShippingApplied = false;
    if (body.governorate && String(body.governorate).trim()) {
      const sc = calculateShippingForLocationEdge(db.config, {
        governorate: String(body.governorate),
        delegation: body.delegation,
        subtotal,
      });
      if (!sc.ok) {
        return jsonResponse({ success: false, code: sc.code, error: sc.error }, sc.statusCode || 400);
      }
      shippingFee = sc.shippingFee;
      estimatedDelivery = sc.estimatedDelivery;
      freeShippingApplied = sc.freeShippingApplied;
    }
    const totalAmount = round3(netTotal + taxAmount + shippingFee);
    return jsonResponse({
      success: true,
      priceChanged: priceMismatches.length > 0,
      ...(priceMismatches.length > 0 ? { code: 'PRICE_CHANGED', updatedPrices: priceMismatches } : {}),
      verifiedItems,
      subtotal,
      discount,
      coupon: couponCheck.coupon,
      taxAmount,
      shippingFee,
      estimatedDelivery,
      freeShippingApplied,
      totalAmount,
      currency: db.config.currency,
    });
  }

  if (method === 'POST' && pathname === '/api/payments/apply-coupon') {
    const ip = getEdgeClientIp(request);
    const rate = checkEdgeSlidingWindowLimit('applyCoupon', ip, 30, 60_000);
    if (!rate.allowed) {
      return jsonResponse({ success: false, error: `تم تجاوز الحد المسموح، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` }, 429);
    }
    const body = await parseJsonBody();
    const loaded = await loadEdgeDocWithMeta<Partial<PaymentSystemDatabase>>(env, CLOUD_PAYMENT_KEY);
    if (!loaded.ok) return jsonResponse({ success: false, error: loaded.error }, 503);
    const db = mergePaymentDb(loaded.data, env);
    let subtotal = Number(body?.subtotal || 0);
    if (Array.isArray(body?.items) && body.items.length > 0) {
      subtotal = round3(
        body.items.reduce((s: number, it: any) => {
          const cat = db.catalog[String(it?.productId || '').trim()];
          const qty = Math.max(0, Math.floor(Number(it?.quantity) || 0));
          return s + (cat ? cat.price * qty : 0);
        }, 0)
      );
    }
    const check = validateCouponEdge(db.config, { couponCode: body?.couponCode, subtotal });
    if (!check.ok) {
      return jsonResponse({ success: false, code: check.code, error: check.error }, check.statusCode || 400);
    }
    return jsonResponse({ success: true, discount: check.discount, coupon: check.coupon, subtotal });
  }

  // 3. Server-Verified Multi-Vendor Checkout
  if (method === 'POST' && pathname === '/api/payments/checkout') {
    const ip = getEdgeClientIp(request);
    const rate = checkEdgeSlidingWindowLimit('checkout', ip, 20, 60_000);
    if (!rate.allowed) {
      return jsonResponse(
        { success: false, error: `تم تجاوز حد الطلبات، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` },
        429
      );
    }

    const input = await parseJsonBody();
    if (!input || !Array.isArray(input.items) || input.items.length === 0) {
      return jsonResponse({ success: false, error: 'السلة فارغة — لا يمكن إتمام الطلب.' }, 400);
    }
    const cleanName = String(input.customerName || '').trim();
    if (cleanName.length < 2) {
      return jsonResponse({ success: false, error: 'يرجى إدخال الاسم الكامل للمستلم.' }, 400);
    }
    const phoneCheck = normalizeTunisianPhone(String(input.customerPhone || ''));
    if (!phoneCheck.valid) {
      return jsonResponse({ success: false, error: 'يرجى إدخال رقم هاتف تونسي صحيح مكوّن من 8 أرقام (مثال: 21511162).' }, 400);
    }
    const cleanGov = String(input.shippingAddress?.governorate || '').trim();
    if (!isValidGovernorate(cleanGov)) {
      return jsonResponse({ success: false, error: 'يرجى اختيار الولاية التونسية من القائمة المعتمدة.' }, 400);
    }
    const cleanDelegation = String(input.shippingAddress?.delegation || input.shippingAddress?.city || '').trim();
    if (!isValidDelegationForGovernorate(cleanGov, cleanDelegation)) {
      return jsonResponse({ success: false, error: 'يرجى اختيار المعتمدية التابعة للولاية المختارة.' }, 400);
    }
    const cleanStreet = String(input.shippingAddress?.street || '').trim();
    if (cleanStreet.length < 4) {
      return jsonResponse({ success: false, error: 'يرجى إدخال العنوان التفصيلي (الحي، الشارع ورقم المنزل أو أقرب علامة مميزة).' }, 400);
    }
    const cleanEmail = String(input.customerEmail || '').trim();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return jsonResponse({ success: false, error: 'صيغة البريد الإلكتروني غير صحيحة.' }, 400);
    }

    const reqKey = String(input.clientRequestId || '').trim();
    const normalizedMethod = normalizePaymentMethod(input.paymentMethod);
    const origin = getEdgeRequestOrigin(request, env);
    const custSess = await verifyEdgeCustomerSession(request, env);

    const rawLangHeader = String(input.lang || request.headers.get('accept-language') || '').toLowerCase();
    const reqLang: Language = rawLangHeader.startsWith('fr')
      ? 'fr'
      : rawLangHeader.startsWith('en')
      ? 'en'
      : 'ar';
    const enforceCheckoutConsent = Boolean(
      request.headers.get('origin') ||
        request.headers.get('referer') ||
        input?.legalConsent !== undefined ||
        input?.requireLegalConsent === true
    );
    let verifiedConsentRecord: LegalConsentRecord | undefined;
    if (enforceCheckoutConsent) {
      const policyMeta = await getEdgeLegalStoreMeta(env);
      const consentCheck = validateEdgeExplicitConsentPayload(input?.legalConsent, reqLang, {
        source: 'checkout_order',
        policyVersion: policyMeta.policyVersion,
        requireReturns: true,
      });
      if (!consentCheck.ok) {
        return jsonResponse(
          {
            success: false,
            code: 'LEGAL_CONSENT_REQUIRED',
            error: consentCheck.error,
          },
          consentCheck.statusCode
        );
      }
      verifiedConsentRecord = consentCheck.record;
    }

    // Load storefront products lazily only if needed for an item missing from catalog
    let storefrontProductsCache: Product[] | null | undefined;
    const getStorefrontProducts = async (): Promise<Product[] | null> => {
      if (storefrontProductsCache !== undefined) return storefrontProductsCache;
      const storeLoaded = await loadEdgeDocWithMeta<{ products?: Product[] }>(env, CLOUD_STORE_KEY);
      storefrontProductsCache = Array.isArray(storeLoaded.data?.products) ? storeLoaded.data!.products : null;
      return storefrontProductsCache;
    };

    const hmacSecret = await resolveOrCreateEdgeHmacSecret(env);

    // Validate & compute order outside/inside optimistic retry loop
    type CheckoutResult = {
      errStatus?: number;
      errMsg?: string;
      securityAlert?: string;
      order?: Order;
      transaction?: PaymentTransaction;
      paymentUrl?: string;
      transferDetails?: PosteCcpTransferDetails;
    };

    let createdGatewaySession: { externalPaymentId?: string; paymentUrl?: string } | null = null;
    let cachedCheckoutReceiptUrl: string | undefined;

    const mut = await mutateEdgeDocWithRetry<PaymentSystemDatabase, CheckoutResult>(
      env,
      CLOUD_PAYMENT_KEY,
      async (raw) => {
        const docExists = raw !== null;
        const db = mergePaymentDb(raw, env);

        if (reqKey && reqKey.length >= 8) {
          const nowMs = Date.now();
          const validReqs = (db.recentCheckoutRequests || []).filter(
            (r) => nowMs - r.createdAt < 10 * 60 * 1000
          );
          const existingReq = validReqs.find((r) => r.key === reqKey);
          if (existingReq) {
            const existingOrder = db.orders.find((o) => o.id === existingReq.orderId);
            const existingTxn = db.transactions.find((t) => t.orderId === existingReq.orderId);
            if (existingOrder && existingTxn) {
              const cachedCcp =
                existingOrder.paymentMethod === 'poste_ccp'
                  ? await getPosteCcpTransferDetailsEdge(env, db.config, docExists)
                  : undefined;
              return {
                skipWrite: true,
                result: {
                  order: existingOrder,
                  transaction: existingTxn,
                  paymentUrl: existingReq.paymentUrl,
                  transferDetails: cachedCcp?.ok ? cachedCcp.details : undefined,
                },
              };
            }
          }
        }

        const cfg = db.config;
        let resolvedPosteCcpDetails: PosteCcpTransferDetails | undefined;
        if (normalizedMethod === 'cod' && !cfg.methods.cod.enabled) {
          return { skipWrite: true, result: { errStatus: 400, errMsg: 'وسيلة الدفع عند الاستلام معطلة حالياً من مركز التحكم.' } };
        }
        if (normalizedMethod === 'poste_ccp') {
          const ccpRes = await getPosteCcpTransferDetailsEdge(env, cfg, docExists);
          if (!ccpRes.ok || !ccpRes.details) {
            return {
              skipWrite: true,
              result: {
                errStatus: ccpRes.statusCode || 400,
                errMsg: ccpRes.error || 'وسيلة الدفع عبر Poste Tunisienne / CCP غير متاحة حالياً.',
              },
            };
          }
          resolvedPosteCcpDetails = ccpRes.details;
        }
        if (normalizedMethod === 'bank_transfer') {
          const bankPublic = await getVerifiedBankTransferPublicEdge(env, cfg, docExists);
          if (bankPublic.tamperDetected) {
            return {
              skipWrite: true,
              result: {
                errStatus: 403,
                errMsg: 'تم تعليق التحويل البنكي مؤقتاً لعدم تطابق ختم الأمان الخاص بالحساب البنكي. يرجى التواصل مع الإدارة.',
              },
            };
          }
          if (!bankPublic.enabled) {
            return { skipWrite: true, result: { errStatus: 400, errMsg: 'وسيلة التحويل البنكي معطلة حالياً من مركز التحكم.' } };
          }
        }
        if (normalizedMethod === 'online_payment') {
          if (!cfg.methods.online_payment.enabled || !isOnlineGatewayReady(cfg)) {
            return {
              skipWrite: true,
              result: {
                errStatus: 400,
                errMsg: 'الدفع الإلكتروني غير مفعّل بعد: يرجى إعداد مفاتيح البوابة المعتمدة في مركز التحكم أو اختيار الدفع عند الاستلام.',
              },
            };
          }
        }

        const verifiedItems: OrderItem[] = [];
        const nextCatalog = { ...db.catalog };
        const qtyByProd = new Map<string, number>();
        const priceMismatches: Array<{ productId: string; oldPrice: number; newPrice: number }> = [];

        for (const rawItem of input.items) {
          const qty = Math.floor(Number(rawItem.quantity));
          if (!Number.isFinite(qty) || qty <= 0 || qty > 1000) {
            return { skipWrite: true, result: { errStatus: 400, errMsg: `كمية غير صالحة للمنتج ${rawItem.productId}.` } };
          }

          let catalogItem = nextCatalog[rawItem.productId];
          if (!catalogItem) {
            const storeProds = await getStorefrontProducts();
            const foundStoreProd = storeProds?.find((p) => p.id === rawItem.productId);
            if (foundStoreProd && typeof foundStoreProd.price === 'number') {
              catalogItem = {
                id: foundStoreProd.id,
                sku: foundStoreProd.sku || foundStoreProd.id.toUpperCase(),
                name: foundStoreProd.name,
                image: foundStoreProd.images?.[0] || '',
                price: round3(foundStoreProd.price),
                stock: typeof foundStoreProd.stock === 'number' ? Math.max(0, Math.floor(foundStoreProd.stock)) : 0,
                companyId: foundStoreProd.companyId || 'comp_echox',
                companyName: foundStoreProd.companyName || 'NIAPOLOR Distribution Tunisie',
                active: foundStoreProd.active !== false,
              };
              nextCatalog[catalogItem.id] = catalogItem;
            }
          }

          if (!catalogItem) {
            return {
              skipWrite: true,
              result: {
                errStatus: 400,
                errMsg: `تم رفض الطلب: المنتج (${rawItem.productId}) غير موجود في الكاتالوج المعتمد على الخادم.`,
                securityAlert: `محاولة طلب منتج غير مسجل بالكاتالوج: ${rawItem.productId}`,
              },
            };
          }
          if (!catalogItem.active) {
            return { skipWrite: true, result: { errStatus: 400, errMsg: `المنتج ${rawItem.productId} غير متاح حالياً للشراء.` } };
          }
          if (typeof rawItem.unitPrice === 'number' && Math.abs(rawItem.unitPrice - catalogItem.price) > 0.01) {
            priceMismatches.push({
              productId: rawItem.productId,
              oldPrice: rawItem.unitPrice,
              newPrice: catalogItem.price,
            });
          }

          qtyByProd.set(rawItem.productId, (qtyByProd.get(rawItem.productId) || 0) + qty);
          verifiedItems.push({
            productId: rawItem.productId,
            sku: catalogItem.sku || rawItem.productId.toUpperCase(),
            productName: catalogItem.name || rawItem.productName,
            productImage: catalogItem.image || rawItem.productImage || '',
            companyId: catalogItem.companyId,
            companyName: catalogItem.companyName,
            unitPrice: catalogItem.price,
            quantity: qty,
            totalPrice: round3(catalogItem.price * qty),
          });
        }

        for (const [pid, totQty] of qtyByProd.entries()) {
          const cat = nextCatalog[pid];
          const avail = typeof cat?.stock === 'number' ? Math.max(0, Math.floor(cat.stock)) : 0;
          if (avail < totQty) {
            return {
              skipWrite: true,
              result: {
                errStatus: 409,
                errMsg:
                  avail === 0
                    ? `عذراً، المنتج (${cat.name?.ar || pid}) نفد من المخزون.`
                    : `الكمية المطلوبة للمنتج (${cat.name?.ar || pid}) تتجاوز المخزون المتوفر (${avail}).`,
              },
            };
          }
        }

        const subtotal = round3(verifiedItems.reduce((sum, it) => sum + it.totalPrice, 0));
        const cleanCoupon = String(input.couponCode || '').trim().toUpperCase();
        const couponCheck = validateCouponEdge(cfg, { couponCode: cleanCoupon, subtotal });
        if (!couponCheck.ok) {
          return { skipWrite: true, result: { errStatus: couponCheck.statusCode || 400, errMsg: couponCheck.error } };
        }
        const discount = couponCheck.discount;
        if (discount > 0 && subtotal > 0) {
          verifiedItems.forEach((it) => {
            it.discountApplied = round3(discount * (it.totalPrice / subtotal));
          });
        }
        const netItemsTotal = Math.max(0, round3(subtotal - discount));
        const taxAmount = round3(netItemsTotal * (cfg.taxRatePercent / 100));
        const shipCheck = calculateShippingForLocationEdge(cfg, {
          governorate: cleanGov,
          delegation: cleanDelegation,
          subtotal,
        });
        if (!shipCheck.ok) {
          return { skipWrite: true, result: { errStatus: shipCheck.statusCode || 400, errMsg: shipCheck.error } };
        }
        const shippingFee = shipCheck.shippingFee;
        const estimatedDelivery = shipCheck.estimatedDelivery;
        const totalAmount = round3(netItemsTotal + taxAmount + shippingFee);

        if (priceMismatches.length > 0) {
          return {
            skipWrite: true,
            result: {
              errStatus: 400,
              errMsg: 'تم رفض الطلب: السعر المرسل لا يطابق السعر المعتمد على الخادم (تم تحديث الأسعار).',
              securityAlert: `تلاعب بسعر المنتج (${priceMismatches.map((p) => p.productId).join(',')})`,
            },
          };
        }

        if (
          typeof input.clientExpectedTotal === 'number' &&
          Math.abs(input.clientExpectedTotal - totalAmount) > 0.05
        ) {
          return {
            skipWrite: true,
            result: {
              errStatus: 400,
              errMsg: 'تم رفض الطلب لعدم تطابق المبلغ الإجمالي المحسوب خادمياً.',
              securityAlert: `تلاعب بالمبلغ الإجمالي (${input.clientExpectedTotal} != ${totalAmount})`,
            },
          };
        }

        const now = new Date().toISOString();
        const orderId = `ord_${Date.now()}_${randomHex(2)}`;
        const trackingNumber = `ECH-TN-${randomHex(4).toUpperCase()}`;
        const refPrefix = normalizedMethod === 'poste_ccp' ? 'ECH-CCP' : 'ECH-REF';
        let paymentReference = `${refPrefix}-${randomHex(4).toUpperCase()}`;
        while (
          db.orders.some((o) => o.paymentReference === paymentReference) ||
          db.transactions.some((t) => t.paymentReference === paymentReference)
        ) {
          paymentReference = `${refPrefix}-${randomHex(5).toUpperCase()}`;
        }
        const transactionId = `txn_${Date.now()}_${randomHex(3)}`;

        const groupedByVendor = new Map<string, { vendorName: string; items: OrderItem[] }>();
        for (const item of verifiedItems) {
          const vId = item.companyId || 'comp_echox';
          const vName = item.companyName || 'NIAPOLOR Distribution Tunisie';
          if (!groupedByVendor.has(vId)) {
            groupedByVendor.set(vId, { vendorName: vName, items: [] });
          }
          groupedByVendor.get(vId)!.items.push(item);
        }

        const subOrders: VendorSubOrder[] = [];
        let platformCommissionTotal = 0;

        groupedByVendor.forEach((group, vendorId) => {
          const rawGross = round3(group.items.reduce((s, it) => s + it.totalPrice, 0));
          const proratedDiscount = subtotal > 0 ? round3(discount * (rawGross / subtotal)) : 0;
          const grossAfterDiscount = Math.max(0, round3(rawGross - proratedDiscount));
          const commAmount = round3(grossAfterDiscount * (cfg.commissionRatePercent / 100));
          const netVendor = round3(grossAfterDiscount - commAmount);
          platformCommissionTotal = round3(platformCommissionTotal + commAmount);

          const subOrderId = `sub_${Date.now()}_${vendorId.slice(-6)}_${randomHex(2)}`;
          subOrders.push({
            subOrderId,
            masterOrderId: orderId,
            trackingNumber,
            vendorId,
            vendorName: group.vendorName,
            items: group.items,
            grossAmount: grossAfterDiscount,
            commissionRate: cfg.commissionRatePercent,
            commissionAmount: commAmount,
            netVendorAmount: netVendor,
            payoutStatus: 'pending',
            createdAt: now,
            updatedAt: now,
          });
        });

        let initialPaymentStatus: PaymentStatus = 'Cash on Delivery';
        let submittedProof: TransferProof | undefined;

        if (normalizedMethod === 'bank_transfer' || normalizedMethod === 'poste_ccp') {
          if (
            input.transferProof &&
            (input.transferProof.referenceNumber?.trim() || input.transferProof.receiptImageDataUrl?.trim())
          ) {
            const cleanImg = sanitizeReceiptImageDataUrl(input.transferProof.receiptImageDataUrl);
            if (!cleanImg.ok) {
              return {
                skipWrite: true,
                result: {
                  errStatus: 400,
                  errMsg: cleanImg.error,
                  securityAlert: cleanImg.error,
                },
              };
            }
            let storedReceiptUrl = cleanImg.value;
            if (storedReceiptUrl && storedReceiptUrl.startsWith('data:image/')) {
              if (!cachedCheckoutReceiptUrl) {
                const upRes = await uploadEdgeVerifiedTransferReceipt(env, storedReceiptUrl, hmacSecret);
                if (!upRes.ok) {
                  return {
                    skipWrite: true,
                    result: {
                      errStatus: upRes.statusCode || 400,
                      errMsg: upRes.error,
                    },
                  };
                }
                cachedCheckoutReceiptUrl = upRes.url;
              }
              storedReceiptUrl = cachedCheckoutReceiptUrl;
            }
            initialPaymentStatus = 'Payment Verification';
            submittedProof = {
              referenceNumber: String(input.transferProof.referenceNumber || paymentReference).trim(),
              senderName: String(input.transferProof.senderName || input.customerName).trim(),
              transferDate: input.transferProof.transferDate || now.split('T')[0],
              receiptImageDataUrl: storedReceiptUrl,
              notes: input.transferProof.notes?.trim(),
              submittedAt: now,
            };
          } else {
            initialPaymentStatus = 'Awaiting Bank Transfer';
          }
        } else if (normalizedMethod === 'online_payment') {
          initialPaymentStatus = 'Pending Payment';
        }

        let externalPaymentId: string | undefined;
        let paymentUrl: string | undefined;

        if (normalizedMethod === 'online_payment') {
          if (!createdGatewaySession) {
            const gatewayInit = await initiateGatewaySessionEdge(cfg, {
              amount: totalAmount,
              currency: cfg.currency,
              trackingRef: trackingNumber,
              description: `NIAPOLOR Store Order ${trackingNumber}`,
              customerName: input.customerName,
              customerPhone: input.customerPhone,
              customerEmail: input.customerEmail,
              origin,
              hmacSecret,
            });
            if (!gatewayInit.ok) {
              return {
                skipWrite: true,
                result: { errStatus: gatewayInit.statusCode || 502, errMsg: gatewayInit.error },
              };
            }
            createdGatewaySession = {
              externalPaymentId: gatewayInit.externalPaymentId,
              paymentUrl: gatewayInit.paymentUrl,
            };
          }
          externalPaymentId = createdGatewaySession.externalPaymentId;
          paymentUrl = createdGatewaySession.paymentUrl;
        }

        const sanitizedShippingAddress: Order['shippingAddress'] = {
          id: String(input.shippingAddress?.id || `addr_${Date.now()}`),
          isDefault: Boolean(input.shippingAddress?.isDefault ?? true),
          fullName: cleanName,
          phone: phoneCheck.normalized,
          governorate: cleanGov,
          delegation: cleanDelegation,
          city: cleanDelegation,
          ...(input.shippingAddress?.postalCode?.trim() ? { postalCode: String(input.shippingAddress.postalCode).trim() } : {}),
          street: cleanStreet,
          ...(input.shippingAddress?.notes?.trim() ? { notes: String(input.shippingAddress.notes).trim() } : {}),
        };

        const newInvLogs: InventoryAuditEntry[] = [];
        for (const [pid, totQty] of qtyByProd.entries()) {
          const cat = nextCatalog[pid];
          const prevStock = typeof cat?.stock === 'number' ? Math.max(0, Math.floor(cat.stock)) : 0;
          const nextStock = Math.max(0, prevStock - totQty);
          nextCatalog[pid] = { ...cat, stock: nextStock };
          newInvLogs.push({
            id: `inv_${Date.now()}_${randomHex(3)}`,
            productId: pid,
            sku: cat.sku,
            productName: cat.name?.ar || cat.name?.en || pid,
            delta: -totQty,
            previousStock: prevStock,
            newStock: nextStock,
            reason: 'checkout_deduct',
            orderId,
            trackingNumber,
            actor: custSess?.customerId || 'guest',
            timestamp: now,
          });
        }

        const rawTrackingToken = randomHex(16);
        const trackingTokenHash = await hashTrackingTokenEdge(rawTrackingToken, hmacSecret);

        const order: Order = {
          id: orderId,
          trackingNumber,
          trackingTokenHash,
          customerId: custSess?.customerId || undefined,
          customerName: cleanName,
          customerEmail: cleanEmail,
          customerPhone: phoneCheck.normalized,
          shippingAddress: sanitizedShippingAddress,
          items: verifiedItems,
          subtotal,
          discount,
          ...(cleanCoupon && discount > 0 ? { couponCode: cleanCoupon } : {}),
          taxAmount,
          shippingFee,
          estimatedDelivery,
          totalAmount,
          platformCommissionTotal,
          currency: cfg.currency,
          status: 'new',
          paymentMethod: normalizedMethod,
          paymentStatus: initialPaymentStatus,
          paymentReference,
          transferProof: submittedProof,
          subOrders,
          transactionId,
          stockDeducted: true,
          stockRestored: false,
          carrierName: input.carrierName || 'NIAPOLOR Delivery Tunisie',
          createdAt: now,
          updatedAt: now,
          notes: String(input.notes || '').trim(),
          ...(verifiedConsentRecord ? { legalConsent: verifiedConsentRecord } : {}),
          statusHistory: [
            {
              status: 'new',
              timestamp: now,
            note:
                normalizedMethod === 'poste_ccp'
                  ? `تم تسجيل الطلب (${trackingNumber}) — مرجع تحويل البريد التونسي / CCP: ${paymentReference}`
                  : normalizedMethod === 'bank_transfer'
                  ? `تم تسجيل الطلب (${trackingNumber}) — مرجع التحويل: ${paymentReference}`
                  : normalizedMethod === 'online_payment'
                  ? `تم تسجيل الطلب (${trackingNumber}) — بانتظار تأكيد الدفع عبر بوابة ${cfg.methods.online_payment.provider}`
                  : 'تم تسجيل الطلب بنجاح عبر منصة NIAPOLOR (الدفع عند الاستلام)',
            },
          ],
        };

        const transaction: PaymentTransaction = {
          id: transactionId,
          orderId,
          trackingNumber,
          paymentReference,
          customerName: order.customerName,
          customerPhone: order.customerPhone,
          method: normalizedMethod,
          provider:
            normalizedMethod === 'online_payment'
              ? cfg.methods.online_payment.provider
              : normalizedMethod === 'poste_ccp'
              ? 'poste_ccp'
              : undefined,
          externalPaymentId,
          amount: totalAmount,
          currency: cfg.currency,
          taxAmount,
          commissionTotal: platformCommissionTotal,
          status: initialPaymentStatus,
          transferProof: submittedProof,
          createdAt: now,
          updatedAt: now,
        };

        const ledgerEntries: VendorLedgerEntry[] = subOrders.map((sub) => ({
          id: `vled_${sub.subOrderId}`,
          vendorId: sub.vendorId,
          vendorName: sub.vendorName,
          orderId,
          subOrderId: sub.subOrderId,
          trackingNumber,
          grossAmount: sub.grossAmount,
          commissionAmount: sub.commissionAmount,
          netAmount: sub.netVendorAmount,
          paymentStatus: initialPaymentStatus,
          payoutStatus: 'pending',
          createdAt: now,
          updatedAt: now,
        }));

        const nextConfig = { ...cfg };
        if (!nextConfig.bankIntegritySeal && hmacSecret) {
          nextConfig.bankIntegritySeal = await computeBankSealWithKey(
            nextConfig.methods.bank_transfer,
            hmacSecret
          );
        }

        const nextRecentReqs =
          reqKey && reqKey.length >= 8
            ? [
                { key: reqKey, orderId, paymentUrl, createdAt: Date.now() },
                ...(db.recentCheckoutRequests || []).filter((r) => Date.now() - r.createdAt < 10 * 60 * 1000).slice(0, 99),
              ]
            : db.recentCheckoutRequests;

        const nextDoc: PaymentSystemDatabase = {
          ...db,
          config: nextConfig,
          catalog: nextCatalog,
          orders: [order, ...db.orders],
          transactions: [transaction, ...db.transactions],
          vendorLedgers: [...ledgerEntries, ...db.vendorLedgers],
          inventoryLogs: [...newInvLogs, ...(db.inventoryLogs || [])].slice(0, 500),
          recentCheckoutRequests: nextRecentReqs,
          activityLogs: prependActivity(
            db,
            'ORDER_PAYMENT_CREATED',
            'customer',
            `Order ${trackingNumber} (${normalizedMethod}) created with status "${initialPaymentStatus}" & ${subOrders.length} vendor sub-order(s).`,
            orderId,
            totalAmount
          ),
        };

        return {
          nextDoc,
          result: {
            order: stripOrderSecretsEdge(order),
            transaction,
            paymentUrl,
            trackingToken: rawTrackingToken,
            transferDetails: resolvedPosteCcpDetails,
          },
        };
      }
    );

    if (!mut.ok) return jsonResponse({ success: false, error: mut.error }, mut.statusCode || 503);
    const out = mut.result! as CheckoutResult & { trackingToken?: string };
    if (out.errMsg) {
      if (out.securityAlert) {
        const alertTask = appendEdgeAdminNotification(env, {
          category: 'security',
          severity: 'critical',
          title: '🚨 صد محاولة تلاعب في الدفع أو الأسعار',
          body: `${out.securityAlert} (IP: ${ip})`,
          url: '/owner/dashboard',
        });
        if (waitUntil) waitUntil(alertTask);
        else await alertTask;
      }
      return jsonResponse({ success: false, error: out.errMsg }, out.errStatus || 400);
    }

    if (out.order) {
      const ord = out.order;
      if (verifiedConsentRecord) {
        const consentTask = recordEdgeLegalConsentEvent(env, {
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
          ipMasked: maskEdgeIpForAudit(ip),
          acceptedAt: verifiedConsentRecord.acceptedAt,
        }).catch(() => {});
        if (waitUntil) waitUntil(consentTask);
        else await consentTask;
      }
      const govLabel = getGovernorateName(ord.shippingAddress?.governorate || '', 'ar');
      const delLabel = ord.shippingAddress?.delegation || ord.shippingAddress?.city || '';
      const notifTask = appendEdgeAdminNotification(env, {
        category: 'order',
        severity: 'success',
        title: `🛒 طلب جديد #${ord.trackingNumber}`,
        body: `${ord.customerName} — ${ord.totalAmount} د.ت (${govLabel}${delLabel ? ` · ${delLabel}` : ''})`,
        url: '/owner/dashboard',
        meta: { trackingNumber: ord.trackingNumber, total: ord.totalAmount },
      });
      if (waitUntil) waitUntil(notifTask);
      else await notifTask;
    }

    return jsonResponse({
      success: true,
      order: out.order,
      transaction: out.transaction,
      paymentUrl: out.paymentUrl,
      ...(out.trackingToken ? { trackingToken: out.trackingToken } : {}),
      ...(out.transferDetails ? { transferDetails: out.transferDetails } : {}),
    });
  }

  // 4. Customer Submit Poste / Bank Transfer Proof
  if (method === 'POST' && (pathname === '/api/payments/bank-transfer/proof' || pathname === '/api/payments/poste-ccp/proof')) {
    const ip = getEdgeClientIp(request);
    const rate = checkEdgeSlidingWindowLimit('bankProof', ip, 20, 60_000);
    if (!rate.allowed) {
      return jsonResponse(
        { success: false, error: `تم تجاوز حد الإرسال، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` },
        429
      );
    }
    const body = await parseJsonBody();
    const sess = await verifyEdgeOwnerSession(request, env);
    const isAdmin = Boolean(sess && sess.codeVerified);
    const custSess = await verifyEdgeCustomerSession(request, env);
    const trackingToken = String(body?.trackingToken || request.headers.get('x-tracking-token') || '').trim();
    const hmacSecret = await resolveOrCreateEdgeHmacSecret(env);

    const cleanImg = sanitizeReceiptImageDataUrl(body?.receiptImageDataUrl);
    if (!cleanImg.ok) {
      const alertTask = appendEdgeAdminNotification(env, {
        category: 'security',
        severity: 'critical',
        title: '🚨 صد ملف مشبوه في إثبات التحويل',
        body: `${cleanImg.error} (IP: ${ip})`,
        url: '/owner/dashboard',
      });
      if (waitUntil) waitUntil(alertTask);
      else await alertTask;
      return jsonResponse({ success: false, error: cleanImg.error }, 400);
    }

    if (!body?.referenceNumber?.trim() || !body?.senderName?.trim()) {
      return jsonResponse({ success: false, error: 'يرجى إدخال رقم العملية بالوصل واسم المحوّل.' }, 400);
    }

    const cleanTrack = String(body?.trackingNumber || '').trim().toUpperCase();
    let cachedProofReceiptUrl: string | undefined;
    const mut = await mutateEdgeDocWithRetry<
      PaymentSystemDatabase,
      { errStatus?: number; errMsg?: string; order?: Order }
    >(env, CLOUD_PAYMENT_KEY, async (raw) => {
      const db = mergePaymentDb(raw, env);
      const orderIdx = db.orders.findIndex((o) => o.trackingNumber.toUpperCase() === cleanTrack);
      if (orderIdx < 0) {
        return { skipWrite: true, result: { errStatus: 404, errMsg: 'لم يتم العثور على الطلب بهذا الرقم.' } };
      }
      const order = { ...db.orders[orderIdx] };
      if (!isAdmin) {
        const ownsByCustomer = Boolean(custSess?.customerId && order.customerId && order.customerId === custSess.customerId);
        const validToken = await verifyTrackingTokenEdge(order, trackingToken, hmacSecret);
        if (!ownsByCustomer && !validToken) {
          return {
            skipWrite: true,
            result: { errStatus: trackingToken ? 403 : 401, errMsg: 'رمز التتبع السري غير صالح أو مفقود لإرفاق إثبات التحويل لهذا الطلب.' },
          };
        }
      }
      if (order.paymentMethod !== 'bank_transfer' && order.paymentMethod !== 'poste_ccp') {
        return { skipWrite: true, result: { errStatus: 400, errMsg: 'هذا الطلب ليس من نوع التحويل البريدي / البنكي.' } };
      }
      if (order.paymentStatus === 'Paid' || order.paymentStatus === 'Refunded' || order.paymentStatus === 'Cancelled') {
        return {
          skipWrite: true,
          result: { errStatus: 400, errMsg: `لا يمكن تعديل إثبات الدفع لحالة (${order.paymentStatus}).` },
        };
      }

      let storedReceiptUrl = cleanImg.value;
      if (storedReceiptUrl && storedReceiptUrl.startsWith('data:image/')) {
        if (!cachedProofReceiptUrl) {
          const upRes = await uploadEdgeVerifiedTransferReceipt(env, storedReceiptUrl, hmacSecret);
          if (!upRes.ok) {
            return { skipWrite: true, result: { errStatus: upRes.statusCode || 400, errMsg: upRes.error } };
          }
          cachedProofReceiptUrl = upRes.url;
        }
        storedReceiptUrl = cachedProofReceiptUrl;
      }

      const now = new Date().toISOString();
      const proof: TransferProof = {
        referenceNumber: String(body.referenceNumber).trim(),
        senderName: String(body.senderName).trim(),
        transferDate: body.transferDate || now.split('T')[0],
        receiptImageDataUrl: storedReceiptUrl,
        notes: body.notes?.trim(),
        submittedAt: now,
      };

      order.transferProof = proof;
      order.paymentStatus = 'Payment Verification';
      order.updatedAt = now;

      const nextOrders = [...db.orders];
      nextOrders[orderIdx] = order;

      const nextTxns = db.transactions.map((t) =>
        t.orderId === order.id ? { ...t, transferProof: proof, status: 'Payment Verification' as PaymentStatus, updatedAt: now } : t
      );
      const nextLedgers = db.vendorLedgers.map((l) =>
        l.orderId === order.id ? { ...l, paymentStatus: 'Payment Verification' as PaymentStatus, updatedAt: now } : l
      );

      return {
        nextDoc: {
          ...db,
          orders: nextOrders,
          transactions: nextTxns,
          vendorLedgers: nextLedgers,
          activityLogs: prependActivity(
            db,
            order.paymentMethod === 'poste_ccp' ? 'POSTE_CCP_PROOF_SUBMITTED' : 'BANK_TRANSFER_PROOF_SUBMITTED',
            isAdmin ? 'admin' : 'customer',
            `Submitted ${order.paymentMethod === 'poste_ccp' ? 'Poste/CCP' : 'bank'} transfer proof (${proof.referenceNumber}) for ${order.trackingNumber}. Awaiting owner manual funds verification.`,
            order.id,
            order.totalAmount
          ),
        },
        result: { order },
      };
    });

    if (!mut.ok) return jsonResponse({ success: false, error: mut.error }, mut.statusCode || 503);
    if (mut.result?.errMsg) return jsonResponse({ success: false, error: mut.result.errMsg }, mut.result.errStatus || 400);

    const isPoste = mut.result?.order?.paymentMethod === 'poste_ccp';
    const notifTask = appendEdgeAdminNotification(env, {
      category: 'payment',
      severity: 'info',
      title: isPoste
        ? `📮 وصل تحويل البريد التونسي / CCP #${mut.result?.order?.trackingNumber || ''}`
        : `🏦 إثبات تحويل بنكي جديد #${mut.result?.order?.trackingNumber || ''}`,
      body: `المرسل: ${mut.result?.order?.customerName || 'زبون'} — بانتظار التحقق اليدوي من وصول الأموال.`,
      url: '/owner/dashboard',
    });
    if (waitUntil) waitUntil(notifTask);
    else await notifTask;

    return jsonResponse({ success: true, order: mut.result?.order });
  }

  // 5. Customer Request Cancellation / Refund
  if (method === 'POST' && pathname === '/api/payments/request-refund') {
    const ip = getEdgeClientIp(request);
    const rate = checkEdgeSlidingWindowLimit('refundReq', ip, 15, 60_000);
    if (!rate.allowed) {
      return jsonResponse(
        { success: false, error: `تم تجاوز الحد المسموح، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` },
        429
      );
    }
    const body = await parseJsonBody();
    const cleanTrack = String(body?.trackingNumber || '').trim().toUpperCase();
    const custSess = await verifyEdgeCustomerSession(request, env);
    const trackingToken = String(body?.trackingToken || request.headers.get('x-tracking-token') || '').trim();
    const hmacSecret = await resolveOrCreateEdgeHmacSecret(env);

    const mut = await mutateEdgeDocWithRetry<
      PaymentSystemDatabase,
      { errStatus?: number; errMsg?: string; refundRequest?: RefundRequest }
    >(env, CLOUD_PAYMENT_KEY, async (raw) => {
      const db = mergePaymentDb(raw, env);
      const order = db.orders.find((o) => o.trackingNumber.toUpperCase() === cleanTrack);
      if (!order) return { skipWrite: true, result: { errStatus: 404, errMsg: 'الطلب غير موجود.' } };
      const ownsByCustomer = Boolean(custSess?.customerId && order.customerId && order.customerId === custSess.customerId);
      const validToken = await verifyTrackingTokenEdge(order, trackingToken, hmacSecret);
      if (!ownsByCustomer && !validToken) {
        return {
          skipWrite: true,
          result: { errStatus: trackingToken ? 403 : 401, errMsg: 'رمز التتبع السري غير صالح أو مفقود لتقديم طلب الإلغاء/الاسترجاع.' },
        };
      }

      const now = new Date().toISOString();
      const refundRequest: RefundRequest = {
        id: `refreq_${Date.now()}`,
        orderId: order.id,
        trackingNumber: order.trackingNumber,
        transactionId: order.transactionId,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        amount: order.totalAmount,
        reason: String(body?.reason || '').trim() || 'طلب إلغاء / استرجاع من الحريف',
        status: 'requested',
        createdAt: now,
        updatedAt: now,
      };
      return {
        nextDoc: {
          ...db,
          refundRequests: [refundRequest, ...db.refundRequests],
          activityLogs: prependActivity(
            db,
            'CUSTOMER_REFUND_REQUESTED',
            'customer',
            `Refund/cancellation requested for ${order.trackingNumber}: ${refundRequest.reason}`,
            order.id,
            order.totalAmount
          ),
        },
        result: { refundRequest },
      };
    });

    if (!mut.ok) return jsonResponse({ success: false, error: mut.error }, mut.statusCode || 503);
    if (mut.result?.errMsg) return jsonResponse({ success: false, error: mut.result.errMsg }, mut.result.errStatus || 400);

    const notifTask = appendEdgeAdminNotification(env, {
      category: 'payment',
      severity: 'warning',
      title: '↩️ طلب إلغاء أو استرجاع من زبون',
      body: `رقم الطلب: ${mut.result?.refundRequest?.trackingNumber || ''} — ${mut.result?.refundRequest?.reason || ''}`,
      url: '/owner/dashboard',
    });
    if (waitUntil) waitUntil(notifTask);
    else await notifTask;

    return jsonResponse({ success: true, refundRequest: mut.result?.refundRequest });
  }

  // 6. Payment Webhook (GET & POST with optional per-order HMAC token)
  const webhookMatch = pathname.match(/^\/api\/payments\/webhook\/([^/]+)(?:\/([^/]+))?$/);
  if ((method === 'GET' || method === 'POST') && webhookMatch) {
    const provider = decodeURIComponent(webhookMatch[1] || 'konnect');
    const webhookToken = webhookMatch[2] ? decodeURIComponent(webhookMatch[2]).trim() : '';
    const urlObj = new URL(request.url);
    const queryObj: Record<string, string> = {};
    urlObj.searchParams.forEach((v, k) => {
      queryObj[k] = v;
    });
    const parsedBody = method === 'POST' ? await parseJsonBody() : {};
    const sigHeader =
      request.headers.get('x-konnect-signature') ||
      request.headers.get('x-signature') ||
      request.headers.get('x-webhook-signature') ||
      '';
    const hmacSecret = webhookToken ? await resolveOrCreateEdgeHmacSecret(env) : null;

    const mut = await mutateEdgeDocWithRetry<
      PaymentSystemDatabase,
      {
        ok: boolean;
        statusCode: number;
        message: string;
        idempotentDuplicate?: boolean;
        sigFraud?: boolean;
        paidNotify?: boolean;
      }
    >(env, CLOUD_PAYMENT_KEY, async (raw) => {
      const db = mergePaymentDb(raw, env);
      const secrets = db.config.secrets;
      const mergedInput: Record<string, any> = {
        ...queryObj,
        ...(parsedBody && typeof parsedBody === 'object' ? parsedBody : {}),
      };
      const isSilentKonnectGet =
        method === 'GET' && provider === 'konnect' && Boolean(mergedInput.payment_ref);

      if (!isSilentKonnectGet && secrets.webhookSecret && secrets.webhookSecret.trim().length > 0) {
        if (!sigHeader) {
          return {
            nextDoc: {
              ...db,
              activityLogs: prependActivity(
                db,
                'WEBHOOK_UNAUTHORIZED',
                'webhook',
                `Rejected ${provider} webhook missing signature header.`
              ),
            },
            result: { ok: false, statusCode: 401, message: 'Missing webhook signature header.' },
          };
        }
        const cleanSig = sigHeader.trim().replace(/^sha256=/i, '');
        const wireText =
          typeof rawBodyText === 'string' && rawBodyText.length > 0
            ? rawBodyText
            : JSON.stringify(parsedBody || {});
        const expectedHmac = await hmacSha256Hex(secrets.webhookSecret.trim(), wireText);
        if (!timingSafeEqualHex(cleanSig, expectedHmac)) {
          return {
            nextDoc: {
              ...db,
              activityLogs: prependActivity(
                db,
                'WEBHOOK_SIGNATURE_INVALID',
                'webhook',
                `Rejected ${provider} webhook with invalid HMAC signature.`
              ),
            },
            result: { ok: false, statusCode: 403, message: 'Invalid webhook signature.', sigFraud: true },
          };
        }
      } else if (!secrets.apiKey) {
        return {
          skipWrite: true,
          result: { ok: false, statusCode: 503, message: 'Gateway not configured on server.' },
        };
      }

      const payRefParam =
        mergedInput?.payment_ref || mergedInput?.paymentRef || mergedInput?.payment_id || '';
      const trackingOrRef =
        mergedInput?.orderId ||
        mergedInput?.trackingNumber ||
        mergedInput?.developer_tracking_id ||
        payRefParam;
      if (!trackingOrRef) {
        return {
          skipWrite: true,
          result: { ok: false, statusCode: 400, message: 'Missing payment or order identifier in webhook payload.' },
        };
      }

      const eventId =
        mergedInput?.eventId ||
        mergedInput?.id ||
        `${provider}:${payRefParam || trackingOrRef}:${mergedInput?.status || method}`;
      if (eventId && db.processedWebhookKeys.includes(eventId)) {
        return {
          skipWrite: true,
          result: {
            ok: true,
            statusCode: 200,
            message: 'Duplicate webhook safely ignored (idempotent).',
            idempotentDuplicate: true,
          },
        };
      }

      const txn = db.transactions.find(
        (t) =>
          t.trackingNumber === trackingOrRef ||
          t.externalPaymentId === trackingOrRef ||
          t.paymentReference === trackingOrRef ||
          (payRefParam && t.externalPaymentId === payRefParam)
      );
      const supTxn = !txn
        ? db.supportTransactions.find(
            (s) =>
              s.supportReference === trackingOrRef ||
              s.externalPaymentId === trackingOrRef ||
              (payRefParam && s.externalPaymentId === payRefParam)
          )
        : undefined;

      if (!txn && !supTxn) {
        return { skipWrite: true, result: { ok: false, statusCode: 404, message: 'Transaction not found.' } };
      }

      const targetRefLabel = txn ? txn.trackingNumber : supTxn!.supportReference;

      if (webhookToken) {
        const expectedWhToken = await computeOrderWebhookTokenEdge(hmacSecret, targetRefLabel);
        if (!expectedWhToken || !timingSafeEqualHex(webhookToken, expectedWhToken)) {
          return {
            nextDoc: {
              ...db,
              activityLogs: prependActivity(
                db,
                'WEBHOOK_TOKEN_INVALID',
                'webhook',
                `Rejected ${provider} webhook with invalid per-order webhook token on ${targetRefLabel}.`
              ),
            },
            result: { ok: false, statusCode: 403, message: 'Invalid webhook token.', sigFraud: true },
          };
        }
      }

      const targetAmount = txn ? txn.amount : supTxn!.amount;
      const targetCurrency = txn ? txn.currency : supTxn!.currency;
      const targetExternalRef = (
        txn?.externalPaymentId ||
        supTxn?.externalPaymentId ||
        payRefParam ||
        ''
      ).trim();

      if (
        payRefParam &&
        (txn?.externalPaymentId || supTxn?.externalPaymentId) &&
        payRefParam !== (txn?.externalPaymentId || supTxn?.externalPaymentId)
      ) {
        return {
          nextDoc: {
            ...db,
            activityLogs: prependActivity(
              db,
              'TAMPER_WEBHOOK_REF_MISMATCH',
              'webhook',
              `Rejected mismatched payment_ref (${payRefParam}) on ${trackingOrRef}.`
            ),
          },
          result: { ok: false, statusCode: 403, message: 'Payment reference mismatch.' },
        };
      }

      let verifiedStatus: 'completed' | 'pending' | 'failed' = 'failed';
      if ((provider === 'konnect' || provider === 'flouci') && targetExternalRef) {
        const check = await verifyGatewayPaymentRefEdge(db.config, {
          provider,
          payRef: targetExternalRef,
          expectedAmount: targetAmount,
          expectedCurrency: targetCurrency,
          expectedOrderId: targetRefLabel,
        });
        if (!check.ok) {
          if (check.statusCode === 403) {
            return {
              nextDoc: {
                ...db,
                activityLogs: prependActivity(
                  db,
                  'TAMPER_WEBHOOK_AMOUNT_MISMATCH',
                  'webhook',
                  `${provider} security violation on ${trackingOrRef}: ${check.reason}`
                ),
              },
              result: {
                ok: false,
                statusCode: 403,
                message: check.reason || 'Payment integrity verification failed.',
                sigFraud: true,
              },
            };
          }
          return {
            skipWrite: true,
            result: {
              ok: false,
              statusCode: check.statusCode || 502,
              message: check.reason || 'Gateway verification error.',
            },
          };
        }
        verifiedStatus = check.status;
      } else if (secrets.webhookSecret && secrets.webhookSecret.trim().length > 0) {
        const incomingStatus = String(mergedInput?.status || '').toLowerCase();
        verifiedStatus =
          incomingStatus === 'completed' ||
          incomingStatus === 'paid' ||
          incomingStatus === 'succeeded' ||
          incomingStatus === 'success'
            ? 'completed'
            : incomingStatus === 'pending'
            ? 'pending'
            : 'failed';
      } else {
        return {
          nextDoc: {
            ...db,
            activityLogs: prependActivity(
              db,
              'WEBHOOK_UNAUTHORIZED',
              'webhook',
              `Rejected unauthenticated ${provider} webhook without HMAC secret or gateway S2S reference.`
            ),
          },
          result: {
            ok: false,
            statusCode: 401,
            message: 'Webhook HMAC secret required for unsigned POST webhooks.',
          },
        };
      }

      if (verifiedStatus === 'pending') {
        return {
          skipWrite: true,
          result: { ok: true, statusCode: 200, message: 'Payment is still pending confirmation.' },
        };
      }

      const nextStatus: PaymentStatus = verifiedStatus === 'completed' ? 'Paid' : 'Payment Failed';

      if (txn) {
        applyGatewayStatusToOrder(db, txn, nextStatus, `${provider} webhook`);
      } else if (supTxn) {
        if (
          supTxn.status !== 'Refunded' &&
          supTxn.status !== 'Cancelled' &&
          !(supTxn.status === 'Paid' && nextStatus !== 'Paid')
        ) {
          supTxn.status = nextStatus;
          supTxn.updatedAt = new Date().toISOString();
        }
      }

      const nextKeys = eventId ? [eventId, ...db.processedWebhookKeys].slice(0, 500) : db.processedWebhookKeys;

      return {
        nextDoc: {
          ...db,
          processedWebhookKeys: nextKeys,
          activityLogs: prependActivity(
            db,
            'WEBHOOK_PROCESSED',
            'webhook',
            `${provider} webhook updated ${targetRefLabel} to ${nextStatus}.`,
            txn ? txn.orderId : supTxn!.id,
            targetAmount
          ),
        },
        result: {
          ok: true,
          statusCode: 200,
          message: `Webhook processed: ${nextStatus}`,
          paidNotify: nextStatus === 'Paid',
        },
      };
    });

    if (!mut.ok) return jsonResponse({ ok: false, statusCode: mut.statusCode || 503, message: mut.error }, mut.statusCode || 503);
    const out = mut.result!;
    if (out.sigFraud) {
      const alertTask = appendEdgeAdminNotification(env, {
        category: 'security',
        severity: 'critical',
        title: `🚨 محاولة تزوير توقيع Webhook (${provider})`,
        body: `تم رفض إشعار دفع بتوقيع غير صالح من ${getEdgeClientIp(request)}.`,
        url: '/owner/dashboard',
      });
      if (waitUntil) waitUntil(alertTask);
      else await alertTask;
    } else if (out.paidNotify) {
      const notifTask = appendEdgeAdminNotification(env, {
        category: 'payment',
        severity: 'success',
        title: `💳 تأكيد دفع إلكتروني (${provider})`,
        body: `تم التحقق من دفع ناجح عبر البوابة: ${out.message}`,
        url: '/owner/dashboard',
      });
      if (waitUntil) waitUntil(notifTask);
      else await notifTask;
    }
    return jsonResponse(out, out.statusCode);
  }

  // 6.1 Verify Gateway Return
  if (method === 'GET' && pathname === '/api/payments/verify-return') {
    const ip = getEdgeClientIp(request);
    const rate = checkEdgeSlidingWindowLimit('verifyReturn', ip, 30, 60_000);
    if (!rate.allowed) {
      return jsonResponse(
        { success: false, error: `تم تجاوز الحد المسموح، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` },
        429
      );
    }
    const urlObj = new URL(request.url);
    const cleanTrack = String(urlObj.searchParams.get('tracking') || '').trim().toUpperCase();
    const cleanPayRef = String(
      urlObj.searchParams.get('payment_ref') || urlObj.searchParams.get('payment_id') || ''
    ).trim();
    const providerParam = String(urlObj.searchParams.get('provider') || '').trim();

    const mut = await mutateEdgeDocWithRetry<
      PaymentSystemDatabase,
      {
        errStatus?: number;
        errMsg?: string;
        kind?: 'order' | 'support';
        paymentStatus?: PaymentStatus;
        order?: Order;
        supportTransaction?: SupportTransaction;
        becamePaid?: boolean;
      }
    >(env, CLOUD_PAYMENT_KEY, async (raw) => {
      const db = mergePaymentDb(raw, env);
      const txn = db.transactions.find(
        (t) =>
          (cleanTrack &&
            (t.trackingNumber.toUpperCase() === cleanTrack ||
              t.paymentReference.toUpperCase() === cleanTrack)) ||
          (cleanPayRef && t.externalPaymentId === cleanPayRef)
      );
      const supTxn = !txn
        ? db.supportTransactions.find(
            (s) =>
              (cleanTrack && s.supportReference.toUpperCase() === cleanTrack) ||
              (cleanPayRef && s.externalPaymentId === cleanPayRef)
          )
        : undefined;

      if (!txn && !supTxn) {
        return { skipWrite: true, result: { errStatus: 404, errMsg: 'لم يتم العثور على المعاملة للتحقق منها.' } };
      }

      const targetStatus = txn ? txn.status : supTxn!.status;
      const targetProvider = (
        providerParam ||
        txn?.provider ||
        supTxn?.provider ||
        db.config.methods.online_payment.provider ||
        'konnect'
      ).toLowerCase();
      const extRef = txn?.externalPaymentId || supTxn?.externalPaymentId || cleanPayRef;

      if (targetStatus === 'Paid') {
        return {
          skipWrite: true,
          result: {
            kind: txn ? 'order' : 'support',
            paymentStatus: 'Paid',
            order: txn ? db.orders.find((o) => o.id === txn.orderId) : undefined,
            supportTransaction: supTxn,
          },
        };
      }

      if ((targetProvider === 'konnect' || targetProvider === 'flouci') && extRef) {
        const check = await verifyGatewayPaymentRefEdge(db.config, {
          provider: targetProvider,
          payRef: extRef,
          expectedAmount: txn ? txn.amount : supTxn!.amount,
          expectedCurrency: txn ? txn.currency : supTxn!.currency,
          expectedOrderId: txn ? txn.trackingNumber : supTxn!.supportReference,
        });
        if (check.ok && (check.status === 'completed' || check.status === 'failed')) {
          const nextStatus: PaymentStatus = check.status === 'completed' ? 'Paid' : 'Payment Failed';
          if (txn) {
            const updatedOrder = applyGatewayStatusToOrder(
              db,
              txn,
              nextStatus,
              `${targetProvider} return verify`,
              check.reason
            );
            return {
              nextDoc: {
                ...db,
                activityLogs:
                  nextStatus === 'Paid'
                    ? prependActivity(
                        db,
                        'GATEWAY_RETURN_VERIFIED_PAID',
                        'system',
                        `Verified ${txn.trackingNumber} as Paid on return.`,
                        txn.orderId,
                        txn.amount
                      )
                    : db.activityLogs,
              },
              result: {
                kind: 'order',
                paymentStatus: nextStatus,
                order: updatedOrder,
                becamePaid: nextStatus === 'Paid',
              },
            };
          } else if (supTxn) {
            supTxn.status = nextStatus;
            supTxn.updatedAt = new Date().toISOString();
            return {
              nextDoc: {
                ...db,
                activityLogs:
                  nextStatus === 'Paid'
                    ? prependActivity(
                        db,
                        'SUPPORT_RETURN_VERIFIED_PAID',
                        'system',
                        `Verified support ${supTxn.supportReference} as Paid on return.`,
                        supTxn.id,
                        supTxn.amount
                      )
                    : db.activityLogs,
              },
              result: {
                kind: 'support',
                paymentStatus: nextStatus,
                supportTransaction: supTxn,
                becamePaid: nextStatus === 'Paid',
              },
            };
          }
        }
      }

      return {
        skipWrite: true,
        result: {
          kind: txn ? 'order' : 'support',
          paymentStatus: targetStatus,
          order: txn ? db.orders.find((o) => o.id === txn.orderId) : undefined,
          supportTransaction: supTxn,
        },
      };
    });

    if (!mut.ok) return jsonResponse({ success: false, error: mut.error }, mut.statusCode || 503);
    const out = mut.result!;
    if (out.errMsg) return jsonResponse({ success: false, error: out.errMsg }, out.errStatus || 404);

    if (out.paymentStatus === 'Paid') {
      const notifTask = appendEdgeAdminNotification(env, {
        category: 'payment',
        severity: 'success',
        title: '💳 اكتمال دفع إلكتروني من الزبون',
        body: `الطلب/المساهمة #${out.order?.trackingNumber || out.supportTransaction?.id || ''} مدفوع ومؤكد.`,
        url: '/owner/dashboard',
      });
      if (waitUntil) waitUntil(notifTask);
      else await notifTask;
    }

    return jsonResponse({
      success: true,
      ok: true,
      kind: out.kind,
      paymentStatus: out.paymentStatus,
      order: out.order,
      supportTransaction: out.supportTransaction,
    });
  }

  // 7. Scoped Vendor Financials (Strict Admin Auth Required)
  const vendorMatch = pathname.match(/^\/api\/vendor\/([^/]+)\/financials$/);
  if (method === 'GET' && vendorMatch) {
    const auth = await requireEdgeAdminAuth(request, env);
    if (!auth.ok) return auth.response;
    const vendorId = decodeURIComponent(vendorMatch[1] || '').trim();
    if (!vendorId) return jsonResponse({ error: 'معرف البائع مطلوب.' }, 400);
    const loaded = await loadEdgeDocWithMeta<Partial<PaymentSystemDatabase>>(env, CLOUD_PAYMENT_KEY);
    if (!loaded.ok) return jsonResponse({ error: loaded.error }, 503);
    const db = mergePaymentDb(loaded.data, env);
    return jsonResponse(getScopedVendorFinancialsFromDb(db, vendorId));
  }

  // 8. Independent Support Contribution
  if (method === 'POST' && pathname === '/api/support/contribute') {
    const ip = getEdgeClientIp(request);
    const rate = checkEdgeSlidingWindowLimit('supportContribute', ip, 15, 60_000);
    if (!rate.allowed) {
      return jsonResponse(
        { success: false, error: `تم تجاوز حد الطلبات، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` },
        429
      );
    }
    const payload = await parseJsonBody();
    const amt = round3(Number(payload?.amount));
    if (!Number.isFinite(amt) || amt <= 0 || amt > 50000) {
      return jsonResponse({ success: false, error: 'يرجى إدخال مبلغ دعم صالح (بين 0.5 و 50,000).' }, 400);
    }
    const payMethod = normalizePaymentMethod(payload?.method || 'cod');
    const origin = getEdgeRequestOrigin(request, env);
    let createdSupportGateway: { externalPaymentId?: string; paymentUrl?: string; provider?: string } | null = null;
    let cachedSupportReceiptUrl: string | undefined;

    const mut = await mutateEdgeDocWithRetry<
      PaymentSystemDatabase,
      { errStatus?: number; errMsg?: string; supportTransaction?: SupportTransaction; paymentUrl?: string }
    >(env, CLOUD_PAYMENT_KEY, async (raw) => {
      const db = mergePaymentDb(raw, env);
      const cfg = db.config;
      if (payMethod === 'cod' && !cfg.methods.cod.enabled) {
        return { skipWrite: true, result: { errStatus: 400, errMsg: 'الدفع النقدي غير مفعّل حالياً.' } };
      }
      if (payMethod === 'poste_ccp') {
        const ccpRes = await getPosteCcpTransferDetailsEdge(env, cfg, raw !== null);
        if (!ccpRes.ok) {
          return { skipWrite: true, result: { errStatus: ccpRes.statusCode || 400, errMsg: ccpRes.error || 'التحويل عبر Poste / CCP غير متاح حالياً.' } };
        }
      }
      if (payMethod === 'bank_transfer') {
        const bankPublic = await getVerifiedBankTransferPublicEdge(env, cfg, raw !== null);
        if (bankPublic.tamperDetected || !bankPublic.enabled) {
          return { skipWrite: true, result: { errStatus: 400, errMsg: 'التحويل البنكي غير متاح حالياً.' } };
        }
      }
      if (payMethod === 'online_payment' && (!cfg.methods.online_payment.enabled || !isOnlineGatewayReady(cfg))) {
        return { skipWrite: true, result: { errStatus: 400, errMsg: 'الدفع الإلكتروني غير مفعّل بعد في مركز التحكم.' } };
      }

      const now = new Date().toISOString();
      const supportRef = `ECH-SUP-${randomHex(4).toUpperCase()}`;
      let initialStatus: PaymentStatus = 'Cash on Delivery';
      let proof: TransferProof | undefined;

      if (payMethod === 'bank_transfer' || payMethod === 'poste_ccp') {
        if (payload?.transferProof?.referenceNumber?.trim()) {
          const cleanImg = sanitizeReceiptImageDataUrl(payload.transferProof.receiptImageDataUrl);
          if (!cleanImg.ok) {
            return { skipWrite: true, result: { errStatus: 400, errMsg: cleanImg.error } };
          }
          let storedReceiptUrl = cleanImg.value;
          if (storedReceiptUrl && storedReceiptUrl.startsWith('data:image/')) {
            if (!cachedSupportReceiptUrl) {
              const hmacSecret = await resolveOrCreateEdgeHmacSecret(env);
              const upRes = await uploadEdgeVerifiedTransferReceipt(env, storedReceiptUrl, hmacSecret);
              if (!upRes.ok) {
                return { skipWrite: true, result: { errStatus: upRes.statusCode || 400, errMsg: upRes.error } };
              }
              cachedSupportReceiptUrl = upRes.url;
            }
            storedReceiptUrl = cachedSupportReceiptUrl;
          }
          initialStatus = 'Payment Verification';
          proof = {
            referenceNumber: String(payload.transferProof.referenceNumber).trim(),
            senderName: String(payload.transferProof.senderName || payload.supporterName || 'داعم NIAPOLOR').trim(),
            transferDate: payload.transferProof.transferDate || now.split('T')[0],
            receiptImageDataUrl: storedReceiptUrl,
            notes: payload.transferProof.notes?.trim(),
            submittedAt: now,
          };
        } else {
          initialStatus = 'Awaiting Bank Transfer';
        }
      } else if (payMethod === 'online_payment') {
        initialStatus = 'Pending Payment';
      }

      if (payMethod === 'online_payment' && !createdSupportGateway) {
        const hmacSecret = await resolveOrCreateEdgeHmacSecret(env);
        const gw = await initiateGatewaySessionEdge(cfg, {
          amount: amt,
          currency: cfg.currency,
          trackingRef: supportRef,
          description: `NIAPOLOR Platform Support ${supportRef}`,
          customerName: payload.supporterName?.trim() || 'NIAPOLOR Supporter',
          customerPhone: payload.supporterPhone?.trim() || '00000000',
          customerEmail: payload.supporterEmail,
          origin,
          hmacSecret,
        });
        if (!gw.ok) {
          return { skipWrite: true, result: { errStatus: gw.statusCode || 502, errMsg: gw.error } };
        }
        createdSupportGateway = {
          externalPaymentId: gw.externalPaymentId,
          paymentUrl: gw.paymentUrl,
          provider: gw.provider,
        };
      }

      const supTxn: SupportTransaction = {
        id: `sup_${Date.now()}_${randomHex(2)}`,
        supportReference: supportRef,
        supporterName: payload.supporterName?.trim() || 'داعم NIAPOLOR',
        supporterEmail: payload.supporterEmail?.trim() || '',
        supporterPhone: payload.supporterPhone?.trim() || '',
        note: payload.note?.trim() || '',
        amount: amt,
        currency: cfg.currency,
        method: payMethod,
        provider: createdSupportGateway?.provider,
        externalPaymentId: createdSupportGateway?.externalPaymentId,
        status: initialStatus,
        transferProof: proof,
        createdAt: now,
        updatedAt: now,
      };

      return {
        nextDoc: {
          ...db,
          supportTransactions: [supTxn, ...db.supportTransactions],
          activityLogs: prependActivity(
            db,
            'SUPPORT_CONTRIBUTION_CREATED',
            'customer',
            `Independent Support ECHOX contribution (${supportRef}) created via ${payMethod}. Isolated from orders/commissions.`,
            supTxn.id,
            amt
          ),
        },
        result: { supportTransaction: supTxn, paymentUrl: createdSupportGateway?.paymentUrl },
      };
    });

    if (!mut.ok) return jsonResponse({ success: false, error: mut.error }, mut.statusCode || 503);
    const out = mut.result!;
    if (out.errMsg) return jsonResponse({ success: false, error: out.errMsg }, out.errStatus || 400);

    if (out.supportTransaction) {
      const notifTask = appendEdgeAdminNotification(env, {
        category: 'payment',
        severity: 'success',
        title: '🤝 مساهمة دعم جديدة لمنصة ECHOX',
        body: `${out.supportTransaction.supporterName || 'داعم'} — ${out.supportTransaction.amount} د.ت`,
        url: '/owner/dashboard',
      });
      if (waitUntil) waitUntil(notifTask);
      else await notifTask;
    }

    return jsonResponse({
      success: true,
      supportTransaction: out.supportTransaction,
      paymentUrl: out.paymentUrl,
    });
  }

  // 8.1 Public Track Order (GET & POST — requires trackingToken or authenticated customerId or Admin)
  const trackMatch = pathname.match(/^\/api\/payments\/track\/([^/]+)$/);
  if ((method === 'GET' && trackMatch) || (method === 'POST' && pathname === '/api/payments/track')) {
    const ip = getEdgeClientIp(request);
    const rate = checkEdgeSlidingWindowLimit('trackOrder', ip, 15, 60_000);
    if (!rate.allowed) {
      return jsonResponse(
        { success: false, error: `تم تجاوز الحد المسموح، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` },
        429
      );
    }
    const postBody = method === 'POST' ? await parseJsonBody() : {};
    const urlObj = new URL(request.url);
    const clean = String(
      trackMatch ? decodeURIComponent(trackMatch[1] || '') : postBody?.trackingNumber || postBody?.code || ''
    )
      .trim()
      .toUpperCase();
    if (!clean || clean.length < 6) {
      return jsonResponse({ success: false, error: 'يرجى إدخال رقم تتبع صالح (6 خانات على الأقل).' }, 400);
    }
    const adminSess = await verifyEdgeOwnerSession(request, env);
    const isAdmin = Boolean(adminSess && adminSess.codeVerified);
    if (!isAdmin && /^ORD_/i.test(clean)) {
      return jsonResponse({ success: false, error: 'رقم الطلب الداخلي غير مصرح به للتتبع العام.' }, 403);
    }
    const loaded = await loadEdgeDocWithMeta<Partial<PaymentSystemDatabase>>(env, CLOUD_PAYMENT_KEY);
    if (!loaded.ok) return jsonResponse({ success: false, error: loaded.error }, 503);
    const db = mergePaymentDb(loaded.data, env);
    const found = db.orders.find(
      (o) =>
        o.trackingNumber.toUpperCase() === clean ||
        (o.paymentReference && o.paymentReference.toUpperCase() === clean)
    );
    if (!found) {
      return jsonResponse({ success: false, error: 'لم يتم العثور على طلب بهذا الرمز.' }, 404);
    }
    const cleanFound = stripOrderSecretsEdge(found);
    if (isAdmin) {
      return jsonResponse({ success: true, order: cleanFound });
    }
    const custSess = await verifyEdgeCustomerSession(request, env);
    const ownsByCustomer = Boolean(custSess?.customerId && found.customerId && found.customerId === custSess.customerId);
    const trackingToken = String(
      request.headers.get('x-tracking-token') || postBody?.trackingToken || urlObj.searchParams.get('token') || ''
    ).trim();
    const hmacSecret = await resolveOrCreateEdgeHmacSecret(env);
    const validToken = await verifyTrackingTokenEdge(found, trackingToken, hmacSecret);
    if (!ownsByCustomer && !validToken) {
      return jsonResponse(
        {
          success: false,
          error: 'يتطلب تتبع الطلب رمز التتبع السري المرفق بالطلب أو تسجيل الدخول بحساب صاحب الطلب.',
        },
        trackingToken ? 403 : 401
      );
    }

    const ccpDetails =
      found.paymentMethod === 'poste_ccp' &&
      found.paymentStatus !== 'Paid' &&
      found.paymentStatus !== 'Refunded' &&
      found.paymentStatus !== 'Cancelled'
        ? await getPosteCcpTransferDetailsEdge(env, db.config, loaded.exists)
        : undefined;

    if (ownsByCustomer) {
      return jsonResponse({
        success: true,
        order: {
          ...cleanFound,
          ...(ccpDetails?.ok && ccpDetails.details ? { transferDetails: ccpDetails.details } : {}),
          piiMasked: false,
        },
      });
    }

    const maskedOrder: Order = {
      ...cleanFound,
      customerName: maskPersonNameEdge(found.customerName),
      customerPhone: maskPhoneNumberEdge(found.customerPhone),
      customerEmail: '',
      notes: '',
      shippingAddress: {
        ...found.shippingAddress,
        fullName: maskPersonNameEdge(found.shippingAddress?.fullName || found.customerName),
        phone: maskPhoneNumberEdge(found.shippingAddress?.phone || found.customerPhone),
        street: '***',
        notes: undefined,
      },
      subOrders: undefined,
      platformCommissionTotal: undefined,
      transferProof: undefined,
      ...(ccpDetails?.ok && ccpDetails.details ? { transferDetails: ccpDetails.details } : {}),
      piiMasked: true,
    };
    return jsonResponse({ success: true, order: maskedOrder });
  }

  // ==========================================
  // ADMIN PAYMENT & ORDER ENDPOINTS
  // ==========================================
  const isAdminPaymentPath =
    pathname.startsWith('/api/admin/payments/') ||
    pathname === '/api/admin/orders' ||
    pathname.startsWith('/api/admin/orders/') ||
    pathname === '/api/admin/support/verify';

  if (isAdminPaymentPath) {
    const auth = await requireEdgeAdminAuth(request, env);
    if (!auth.ok) return auth.response;

    if (method === 'GET' && pathname === '/api/admin/payments/config') {
      const loaded = await loadEdgeDocWithMeta<Partial<PaymentSystemDatabase>>(env, CLOUD_PAYMENT_KEY);
      if (!loaded.ok) return jsonResponse({ success: false, error: loaded.error }, 503);
      const db = mergePaymentDb(loaded.data, env);
      return jsonResponse(await getAdminPaymentConfigEdge(env, db, loaded.exists));
    }

    if (method === 'PUT' && pathname === '/api/admin/payments/config') {
      const body = await parseJsonBody();
      const preLoaded = await loadEdgeDocWithMeta<Partial<PaymentSystemDatabase>>(env, CLOUD_PAYMENT_KEY);
      if (!preLoaded.ok) return jsonResponse({ success: false, error: preLoaded.error }, 503);
      const preDb = mergePaymentDb(preLoaded.data, env);
      const preBankPublic = await getVerifiedBankTransferPublicEdge(env, preDb.config, preLoaded.exists);

      // Step-up Argon2id PIN verification required for any bank identity change -> delegate to Node!
      if (isBankIdentityChange(preDb.config.methods.bank_transfer, Boolean(preBankPublic.tamperDetected), body?.bankTransfer)) {
        if (isEnvLockedBank(env)) {
          return jsonResponse(
            {
              success: false,
              error: 'الحساب البنكي مقفول من متغيرات البيئة (LOCKED_BANK_IBAN) ولا يمكن تعديله من الموقع.',
            },
            403
          );
        }
        return null;
      }

      const hmacSecret = await resolveOrCreateEdgeHmacSecret(env);

      const mut = await mutateEdgeDocWithRetry<
        PaymentSystemDatabase,
        { errStatus?: number; errMsg?: string; config?: PaymentSystemPublicConfig }
      >(env, CLOUD_PAYMENT_KEY, async (raw) => {
        const docExists = raw !== null;
        const db = mergePaymentDb(raw, env);
        const cfg: InternalPaymentConfig = {
          ...db.config,
          shipping: { ...db.config.shipping },
          methods: {
            cod: { ...db.config.methods.cod },
            bank_transfer: {
              ...db.config.methods.bank_transfer,
              instructions: { ...db.config.methods.bank_transfer.instructions },
            },
            poste_ccp: {
              enabled: Boolean(db.config.methods.poste_ccp?.enabled),
              instructions: {
                ...(db.config.methods.poste_ccp?.instructions || { ar: '', fr: '', en: '' }),
              },
            },
            online_payment: { ...db.config.methods.online_payment },
          },
          secrets: { ...db.config.secrets },
        };

        const curBankPublic = await getVerifiedBankTransferPublicEdge(env, cfg, docExists);
        if (isBankIdentityChange(cfg.methods.bank_transfer, Boolean(curBankPublic.tamperDetected), body?.bankTransfer)) {
          return {
            skipWrite: true,
            result: {
              errStatus: 403,
              errMsg: 'لتعديل بيانات الحساب البنكي يجب التحقق عبر رمز PIN الأمني.',
            },
          };
        }

        if (body?.currency && ['TND', 'EUR', 'USD'].includes(body.currency)) {
          cfg.currency = body.currency;
        }
        if (typeof body?.commissionRatePercent === 'number') {
          if (body.commissionRatePercent < 0 || body.commissionRatePercent > 50) {
            return { skipWrite: true, result: { errStatus: 400, errMsg: 'نسبة عمولة المنصة يجب أن تكون بين 0% و 50%.' } };
          }
          cfg.commissionRatePercent = round3(body.commissionRatePercent);
        }
        if (typeof body?.taxRatePercent === 'number') {
          if (body.taxRatePercent < 0 || body.taxRatePercent > 40) {
            return { skipWrite: true, result: { errStatus: 400, errMsg: 'نسبة الضريبة يجب أن تكون بين 0% و 40%.' } };
          }
          cfg.taxRatePercent = round3(body.taxRatePercent);
        }
        if (body?.standardShippingFee === null) {
          cfg.shipping.standardShippingFee = null;
        } else if (typeof body?.standardShippingFee === 'number' && body.standardShippingFee >= 0) {
          cfg.shipping.standardShippingFee = round3(body.standardShippingFee);
        }
        if (body?.freeShippingThreshold === null) {
          cfg.shipping.freeShippingThreshold = null;
        } else if (typeof body?.freeShippingThreshold === 'number' && body.freeShippingThreshold >= 0) {
          cfg.shipping.freeShippingThreshold = round3(body.freeShippingThreshold);
        }
        if (body?.shippingRules && typeof body.shippingRules === 'object') {
          const nextRules: Record<string, GovernorateShippingRule> = { ...(cfg.shipping.governorateRules || {}) };
          for (const [govCode, rawRule] of Object.entries(body.shippingRules as Record<string, any>)) {
            if (!isValidGovernorate(govCode) || !rawRule || typeof rawRule !== 'object') continue;
            nextRules[govCode] = {
              governorateId: govCode,
              enabled: rawRule.enabled !== false,
              fee:
                rawRule.fee === null
                  ? null
                  : typeof rawRule.fee === 'number' && Number.isFinite(rawRule.fee) && rawRule.fee >= 0
                  ? round3(rawRule.fee)
                  : nextRules[govCode]?.fee ?? null,
              estimatedDelivery:
                typeof rawRule.estimatedDelivery === 'string' && rawRule.estimatedDelivery.trim()
                  ? rawRule.estimatedDelivery.trim()
                  : nextRules[govCode]?.estimatedDelivery || '48–72 ساعة',
              useStandardFee: Boolean(rawRule.useStandardFee),
              ...(rawRule.freeShippingThreshold !== undefined ? { freeShippingThreshold: rawRule.freeShippingThreshold } : {}),
              ...(rawRule.delegationOverrides && typeof rawRule.delegationOverrides === 'object'
                ? { delegationOverrides: rawRule.delegationOverrides }
                : {}),
            };
          }
          cfg.shipping.governorateRules = nextRules;
        }
        if (Array.isArray(body?.coupons)) {
          cfg.coupons = body.coupons
            .filter((c: any) => c && typeof c.code === 'string' && c.code.trim())
            .map((c: any) => ({
              code: String(c.code).trim().toUpperCase(),
              discountType: c.discountType === 'fixed' ? ('fixed' as const) : ('percent' as const),
              discountValue: round3(Math.max(0, Number(c.discountValue) || 0)),
              active: c.active !== false,
              ...(typeof c.minSubtotal === 'number' ? { minSubtotal: round3(Math.max(0, c.minSubtotal)) } : {}),
              ...(typeof c.maxDiscount === 'number' ? { maxDiscount: round3(Math.max(0, c.maxDiscount)) } : {}),
              ...(c.expiresAt ? { expiresAt: String(c.expiresAt) } : {}),
              ...(c.label ? { label: String(c.label) } : {}),
            }));
        }
        if (typeof body?.codEnabled === 'boolean') {
          cfg.methods.cod.enabled = body.codEnabled;
        }
        if (typeof body?.posteCcpEnabled === 'boolean') {
          cfg.methods.poste_ccp = {
            ...(cfg.methods.poste_ccp || { enabled: true, instructions: { ar: '', fr: '', en: '' } }),
            enabled: body.posteCcpEnabled,
          };
        }
        if (body?.posteCcp) {
          cfg.methods.poste_ccp = {
            ...(cfg.methods.poste_ccp || { enabled: true, instructions: { ar: '', fr: '', en: '' } }),
            ...body.posteCcp,
            instructions: {
              ...(cfg.methods.poste_ccp?.instructions || { ar: '', fr: '', en: '' }),
              ...(body.posteCcp.instructions || {}),
            },
          };
        }
        if (body?.bankTransfer) {
          cfg.methods.bank_transfer = {
            ...cfg.methods.bank_transfer,
            ...body.bankTransfer,
            instructions: {
              ...cfg.methods.bank_transfer.instructions,
              ...(body.bankTransfer.instructions || {}),
            },
          };
          if (hmacSecret) {
            cfg.bankIntegritySeal = await computeBankSealWithKey(cfg.methods.bank_transfer, hmacSecret);
          }
        }
        if (body?.onlinePayment) {
          if (body.onlinePayment.provider) cfg.methods.online_payment.provider = body.onlinePayment.provider;
          if (body.onlinePayment.mode) cfg.methods.online_payment.mode = body.onlinePayment.mode;
          if (typeof body.onlinePayment.apiKey === 'string' && body.onlinePayment.apiKey.trim()) {
            cfg.secrets.apiKey = body.onlinePayment.apiKey.trim();
          }
          if (typeof body.onlinePayment.walletId === 'string' && body.onlinePayment.walletId.trim()) {
            cfg.secrets.walletId = body.onlinePayment.walletId.trim();
          }
          if (typeof body.onlinePayment.webhookSecret === 'string' && body.onlinePayment.webhookSecret.trim()) {
            cfg.secrets.webhookSecret = body.onlinePayment.webhookSecret.trim();
          }
          if (typeof body.onlinePayment.enabled === 'boolean') {
            if (body.onlinePayment.enabled && !isOnlineGatewayReady(cfg)) {
              return {
                skipWrite: true,
                result: {
                  errStatus: 400,
                  errMsg:
                    'تعذر تفعيل الدفع الإلكتروني: يجب إدخال مفتاح API ومعرّف المحفظة الحقيقيين (Wallet ID & API Key) على الخادم أولاً.',
                },
              };
            }
            cfg.methods.online_payment.enabled = body.onlinePayment.enabled;
          }
        }

        if (!cfg.bankIntegritySeal && hmacSecret) {
          cfg.bankIntegritySeal = await computeBankSealWithKey(cfg.methods.bank_transfer, hmacSecret);
        }
        cfg.updatedAt = new Date().toISOString();

        const nextDb: PaymentSystemDatabase = {
          ...db,
          config: cfg,
          activityLogs: prependActivity(
            db,
            'PAYMENT_CONFIG_UPDATED',
            'admin',
            'Updated payment settings / methods / rates from Admin Panel.'
          ),
        };
        return {
          nextDoc: nextDb,
          result: { config: await getAdminPaymentConfigEdge(env, nextDb, true) },
        };
      });

      if (!mut.ok) return jsonResponse({ success: false, error: mut.error }, mut.statusCode || 503);
      if (mut.result?.errMsg) {
        return jsonResponse({ success: false, error: mut.result.errMsg }, mut.result.errStatus || 400);
      }

      const notifTask = appendEdgeAdminNotification(env, {
        category: 'activity',
        severity: 'info',
        title: '💳 تحديث إعدادات الدفع في غرفة التحكم',
        body: 'تم حفظ إعدادات بوابات الدفع والتسوية والعمولات.',
        url: '/owner/dashboard',
      });
      if (waitUntil) waitUntil(notifTask);
      else await notifTask;

      return jsonResponse({ success: true, config: mut.result?.config });
    }

    if (method === 'POST' && pathname === '/api/admin/payments/test-gateway') {
      const checkedAt = new Date().toISOString();
      const mut = await mutateEdgeDocWithRetry<
        PaymentSystemDatabase,
        { ok: boolean; message: string; checkedAt: string }
      >(env, CLOUD_PAYMENT_KEY, async (raw) => {
        const db = mergePaymentDb(raw, env);
        const cfg = db.config;
        const provider = cfg.methods.online_payment.provider || 'konnect';
        const mode = cfg.methods.online_payment.mode || 'sandbox';

        let ok = false;
        let msg = '';

        if (!isOnlineGatewayReady(cfg)) {
          msg =
            provider === 'stripe_custom'
              ? 'Gateway credentials missing: Custom/Stripe Bridge requires API Key, Wallet ID, and Webhook HMAC Secret.'
              : 'Gateway credentials missing: Configure real Provider API Key/App Token and Wallet ID/App Secret on server first.';
        } else if (provider === 'konnect') {
          const baseUrl =
            mode === 'live'
              ? 'https://api.konnect.network/api/v2/payments/test-check'
              : 'https://api.sandbox.konnect.network/api/v2/payments/test-check';
          try {
            const resp = await fetchWithTimeout(baseUrl, {
              method: 'GET',
              headers: { 'x-api-key': cfg.secrets.apiKey },
            });
            if (resp.status === 401 || resp.status === 403) {
              msg = `Konnect rejected credentials (HTTP ${resp.status}). Verify API Key matches ${mode} environment.`;
            } else {
              ok = true;
              msg = `Konnect endpoint reachable (${mode}) and API key accepted (HTTP ${resp.status}).`;
            }
          } catch (err: any) {
            msg = `Konnect connection check failed: ${err?.message || 'Network error'}`;
          }
        } else if (provider === 'flouci') {
          if (cfg.currency !== 'TND') {
            msg = 'Flouci Tunisia supports TND currency only. Change store currency to TND first.';
          } else {
            try {
              const resp = await fetchWithTimeout('https://developers.flouci.com/api/verify_payment/test_check', {
                method: 'GET',
                headers: {
                  apppublic: cfg.secrets.apiKey,
                  appsecret: cfg.secrets.walletId,
                },
              });
              if (resp.status === 401 || resp.status === 403) {
                msg = `Flouci rejected App Token / App Secret (HTTP ${resp.status}).`;
              } else {
                ok = true;
                msg = `Flouci endpoint reachable and credentials format accepted (HTTP ${resp.status}).`;
              }
            } catch (err: any) {
              msg = `Flouci connection check failed: ${err?.message || 'Network error'}`;
            }
          }
        } else {
          ok = true;
          msg =
            'Custom/Stripe Bridge configured with HMAC Webhook secret. Note: automatic checkout redirect requires Konnect or Flouci.';
        }

        const nextDb: PaymentSystemDatabase = {
          ...db,
          config: {
            ...cfg,
            methods: {
              ...cfg.methods,
              online_payment: {
                ...cfg.methods.online_payment,
                lastConnectionCheck: { checkedAt, ok, message: msg },
              },
            },
          },
          activityLogs: ok ? prependActivity(db, 'GATEWAY_TEST_PASSED', 'admin', msg) : db.activityLogs,
        };
        return { nextDoc: nextDb, result: { ok, message: msg, checkedAt } };
      });

      if (!mut.ok) return jsonResponse({ ok: false, message: mut.error || 'Failed connection test', checkedAt }, 503);
      return jsonResponse(mut.result!);
    }

    if (method === 'GET' && pathname === '/api/admin/payments/overview') {
      const loaded = await loadEdgeDocWithMeta<Partial<PaymentSystemDatabase>>(env, CLOUD_PAYMENT_KEY);
      if (!loaded.ok) return jsonResponse({ success: false, error: loaded.error }, 503);
      const db = mergePaymentDb(loaded.data, env);
      const vendorIds = Array.from(new Set(db.vendorLedgers.map((e) => e.vendorId)));
      const vendorSummaries = vendorIds.map((vId) => {
        const first = db.vendorLedgers.find((e) => e.vendorId === vId);
        const scoped = getScopedVendorFinancialsFromDb(db, vId);
        return {
          vendorId: vId,
          vendorName: first?.vendorName || vId,
          grossTotal: scoped.grossTotal,
          commissionTotal: scoped.commissionTotal,
          netPending: scoped.netPending,
          netEligible: scoped.netEligible,
          netSettled: scoped.netSettled,
          entriesCount: scoped.ledgerEntries.length,
        };
      });
      const supportTotalPaid = round3(
        db.supportTransactions.filter((s) => s.status === 'Paid').reduce((sum, s) => sum + s.amount, 0)
      );
      return jsonResponse({
        config: await getAdminPaymentConfigEdge(env, db, loaded.exists),
        orders: db.orders.map(stripOrderSecretsEdge),
        transactions: db.transactions,
        vendorLedgers: db.vendorLedgers,
        vendorSummaries,
        refundRequests: db.refundRequests,
        supportTransactions: db.supportTransactions,
        supportTotalPaid,
        activityLogs: db.activityLogs,
        inventoryLogs: db.inventoryLogs || [],
      });
    }

    if (method === 'POST' && pathname === '/api/admin/payments/verify') {
      const payload = await parseJsonBody();
      const mut = await mutateEdgeDocWithRetry<
        PaymentSystemDatabase,
        { errStatus?: number; errMsg?: string; order?: Order; transaction?: PaymentTransaction }
      >(env, CLOUD_PAYMENT_KEY, async (raw) => {
        const db = mergePaymentDb(raw, env);
        const txnIdx = db.transactions.findIndex(
          (t) =>
            (payload.transactionId && t.id === payload.transactionId) ||
            (payload.orderId && t.orderId === payload.orderId)
        );
        const txn = txnIdx >= 0 ? { ...db.transactions[txnIdx] } : undefined;
        const orderIdx = db.orders.findIndex(
          (o) => (payload.orderId && o.id === payload.orderId) || (txn && o.id === txn.orderId)
        );
        const order = orderIdx >= 0 ? { ...db.orders[orderIdx] } : undefined;

        if (!order && !txn) {
          return { skipWrite: true, result: { errStatus: 404, errMsg: 'المعاملة المالية غير موجودة.' } };
        }
        if (
          order &&
          (order.paymentStatus === 'Refunded' ||
            order.paymentStatus === 'Cancelled' ||
            order.status === 'cancelled')
        ) {
          return {
            skipWrite: true,
            result: { errStatus: 400, errMsg: 'لا يمكن اعتماد أو تعديل معاملة لطلب ملغى أو مسترجع مسبقاً.' },
          };
        }
        if (txn && (txn.status === 'Refunded' || txn.status === 'Cancelled')) {
          return { skipWrite: true, result: { errStatus: 400, errMsg: 'لا يمكن تعديل معاملة ملغاة أو مسترجعة.' } };
        }

        if (
          payload.action === 'approve' &&
          (order?.paymentMethod === 'poste_ccp' || txn?.method === 'poste_ccp') &&
          payload.confirmFundsReceived !== true
        ) {
          return {
            skipWrite: true,
            result: {
              errStatus: 400,
              errMsg: 'يجب تأكيد التحقق الفعلي من وصول الأموال في حساب CCP / البنك قبل اعتماد طلب Poste Tunisienne كمدفوع.',
            },
          };
        }

        const now = new Date().toISOString();
        const nextStatus: PaymentStatus = payload.action === 'approve' ? 'Paid' : 'Payment Failed';
        const cleanVerifyNote = typeof payload.verificationNote === 'string' ? payload.verificationNote.trim() : '';
        const nextOrders = [...db.orders];
        if (order && orderIdx >= 0) {
          order.paymentStatus = nextStatus;
          order.updatedAt = now;
          if (order.paymentMethod === 'poste_ccp') {
            order.statusHistory = [
              ...order.statusHistory,
              {
                status: order.status,
                timestamp: now,
                note:
                  payload.action === 'approve'
                    ? `تم التحقق يدوياً من وصول الأموال (${order.totalAmount.toFixed(3)} ${order.currency || 'TND'}) واعتماد الدفع عبر Poste Tunisienne / CCP${cleanVerifyNote ? ` — ${cleanVerifyNote}` : ''}`
                    : `تم رفض وصل التحويل البريدي / CCP${payload.reason ? `: ${payload.reason}` : ''}`,
              },
            ];
          }
          if (order.subOrders) {
            order.subOrders = order.subOrders.map((sub) => ({
              ...sub,
              payoutStatus: payload.action === 'approve' ? 'eligible' : 'pending',
              updatedAt: now,
            }));
          }
          nextOrders[orderIdx] = order;
        }
        const nextTxns = [...db.transactions];
        if (txn && txnIdx >= 0) {
          txn.status = nextStatus;
          txn.failureReason =
            payload.action === 'reject' ? payload.reason || 'Rejected by Admin' : undefined;
          txn.fundsVerifiedNote = payload.action === 'approve' && cleanVerifyNote ? cleanVerifyNote : txn.fundsVerifiedNote;
          txn.verifiedByAdmin = auth.session.email || 'Admin Panel';
          txn.verifiedAt = now;
          txn.updatedAt = now;
          nextTxns[txnIdx] = txn;
        }
        const targetOrderId = order?.id || txn?.orderId || '';
        const nextLedgers = db.vendorLedgers.map((entry) =>
          entry.orderId === targetOrderId
            ? {
                ...entry,
                paymentStatus: nextStatus,
                payoutStatus: (payload.action === 'approve' ? 'eligible' : 'pending') as VendorLedgerEntry['payoutStatus'],
                updatedAt: now,
              }
            : entry
        );

        return {
          nextDoc: {
            ...db,
            orders: nextOrders,
            transactions: nextTxns,
            vendorLedgers: nextLedgers,
            activityLogs: prependActivity(
              db,
              payload.action === 'approve'
                ? order?.paymentMethod === 'poste_ccp' || txn?.method === 'poste_ccp'
                  ? 'POSTE_CCP_FUNDS_CONFIRMED_PAID'
                  : 'PAYMENT_APPROVED_PAID'
                : 'PAYMENT_REJECTED_FAILED',
              'admin',
              `${payload.action === 'approve' ? 'Confirmed funds arrived & marked Paid' : 'Rejected payment'} for ${
                order?.trackingNumber || txn?.trackingNumber
              }${cleanVerifyNote ? ` [ref: ${cleanVerifyNote}]` : ''}${payload.reason ? ` (${payload.reason})` : ''}.`,
              targetOrderId,
              txn?.amount || order?.totalAmount
            ),
          },
          result: { order, transaction: txn },
        };
      });

      if (!mut.ok) return jsonResponse({ success: false, error: mut.error }, mut.statusCode || 503);
      if (mut.result?.errMsg) return jsonResponse({ success: false, error: mut.result.errMsg }, mut.result.errStatus || 400);
      return jsonResponse({ success: true, order: mut.result?.order, transaction: mut.result?.transaction });
    }

    if (method === 'POST' && pathname === '/api/admin/payments/refund') {
      const payload = await parseJsonBody();
      const mut = await mutateEdgeDocWithRetry<
        PaymentSystemDatabase,
        { errStatus?: number; errMsg?: string; order?: Order }
      >(env, CLOUD_PAYMENT_KEY, async (raw) => {
        const db = mergePaymentDb(raw, env);
        const orderIdx = db.orders.findIndex(
          (o) => o.id === payload.orderId || o.trackingNumber === payload.orderId
        );
        if (orderIdx < 0) {
          return { skipWrite: true, result: { errStatus: 404, errMsg: 'الطلب غير موجود بالنظام المالي.' } };
        }
        const order = { ...db.orders[orderIdx] };
        const now = new Date().toISOString();

        if (payload.action === 'reject_refund') {
          const nextReqs = db.refundRequests.map((r) =>
            r.orderId === order.id && r.status === 'requested'
              ? {
                  ...r,
                  status: 'rejected' as const,
                  adminNote: payload.reason || 'تم رفض طلب الاسترجاع من مركز التحكم',
                  updatedAt: now,
                }
              : r
          );
          return {
            nextDoc: {
              ...db,
              refundRequests: nextReqs,
              activityLogs: prependActivity(
                db,
                'REFUND_REQUEST_REJECTED',
                'admin',
                `Rejected refund request for ${order.trackingNumber}.`,
                order.id
              ),
            },
            result: { order },
          };
        }

        const isRefund = payload.action === 'refund';
        if (isRefund && order.paymentStatus === 'Refunded') {
          return { skipWrite: true, result: { errStatus: 400, errMsg: 'تم استرجاع مبلغ هذا الطلب مسبقاً.' } };
        }
        if (!isRefund && order.paymentStatus === 'Cancelled' && order.status === 'cancelled') {
          return { skipWrite: true, result: { errStatus: 400, errMsg: 'هذا الطلب ملغى مسبقاً.' } };
        }

        const nextPayStatus: PaymentStatus = isRefund ? 'Refunded' : 'Cancelled';
        const reason = payload.reason || (isRefund ? 'تم استرجاع المبلغ من مركز التحكم' : 'تم إلغاء الطلب والدفع');

        order.paymentStatus = nextPayStatus;
        order.status = 'cancelled';
        order.refundReason = reason;
        order.cancelReason = reason;
        order.updatedAt = now;
        order.statusHistory = [...order.statusHistory, { status: 'cancelled', timestamp: now, note: reason }];
        const restoredInvLogs = restoreOrderStockOnceEdge(
          db,
          order,
          isRefund ? 'order_refund_restore' : 'order_cancel_restore',
          'admin'
        );
        if (order.subOrders) {
          order.subOrders = order.subOrders.map((s) => ({ ...s, payoutStatus: 'reversed', updatedAt: now }));
        }

        const nextOrders = [...db.orders];
        nextOrders[orderIdx] = order;
        const txn = db.transactions.find((t) => t.orderId === order.id);
        const nextTxns = db.transactions.map((t) =>
          t.orderId === order.id
            ? { ...t, status: nextPayStatus, refundAmount: isRefund ? t.amount : 0, refundReason: reason, updatedAt: now }
            : t
        );
        const nextLedgers = db.vendorLedgers.map((entry) =>
          entry.orderId === order.id
            ? { ...entry, paymentStatus: nextPayStatus, payoutStatus: 'reversed' as const, updatedAt: now }
            : entry
        );

        let nextReqs = db.refundRequests;
        if (nextReqs.some((r) => r.orderId === order.id)) {
          nextReqs = nextReqs.map((r) =>
            r.orderId === order.id ? { ...r, status: 'processed', adminNote: reason, updatedAt: now } : r
          );
        } else if (isRefund) {
          nextReqs = [
            {
              id: `ref_${Date.now()}`,
              orderId: order.id,
              trackingNumber: order.trackingNumber,
              transactionId: txn?.id,
              customerName: order.customerName,
              customerPhone: order.customerPhone,
              amount: order.totalAmount,
              reason: reason || 'Admin Refund',
              status: 'processed',
              createdAt: now,
              updatedAt: now,
            },
            ...nextReqs,
          ];
        }

        return {
          nextDoc: {
            ...db,
            catalog: db.catalog,
            orders: nextOrders,
            transactions: nextTxns,
            vendorLedgers: nextLedgers,
            refundRequests: nextReqs,
            inventoryLogs: [...restoredInvLogs, ...(db.inventoryLogs || [])].slice(0, 500),
            activityLogs: prependActivity(
              db,
              isRefund ? 'PAYMENT_REFUNDED' : 'PAYMENT_CANCELLED',
              'admin',
              `${isRefund ? 'Refunded' : 'Cancelled'} order ${order.trackingNumber} and reversed vendor ledger balances.`,
              order.id,
              order.totalAmount
            ),
          },
          result: { order: stripOrderSecretsEdge(order) },
        };
      });

      if (!mut.ok) return jsonResponse({ success: false, error: mut.error }, mut.statusCode || 503);
      if (mut.result?.errMsg) return jsonResponse({ success: false, error: mut.result.errMsg }, mut.result.errStatus || 400);
      return jsonResponse({ success: true, order: mut.result?.order });
    }

    if (method === 'POST' && pathname === '/api/admin/payments/vendor-payout') {
      const { vendorId, settlementNote } = await parseJsonBody();
      if (!vendorId) return jsonResponse({ success: false, error: 'معرف البائع مطلوب.' }, 400);

      const mut = await mutateEdgeDocWithRetry<
        PaymentSystemDatabase,
        { settledCount: number; settledTotal: number }
      >(env, CLOUD_PAYMENT_KEY, async (raw) => {
        const db = mergePaymentDb(raw, env);
        const now = new Date().toISOString();
        let settledCount = 0;
        let settledTotal = 0;

        const nextLedgers = db.vendorLedgers.map((entry) => {
          if (entry.vendorId === vendorId && entry.payoutStatus === 'eligible') {
            settledCount += 1;
            settledTotal = round3(settledTotal + entry.netAmount);
            return {
              ...entry,
              payoutStatus: 'settled' as const,
              settledAt: now,
              settlementNote: settlementNote || 'Settled manually from Admin Panel',
              updatedAt: now,
            };
          }
          return entry;
        });

        if (settledCount === 0) {
          return { skipWrite: true, result: { settledCount: 0, settledTotal: 0 } };
        }

        const nextOrders = db.orders.map((o) =>
          o.subOrders
            ? {
                ...o,
                subOrders: o.subOrders.map((sub) =>
                  sub.vendorId === vendorId && sub.payoutStatus === 'eligible'
                    ? { ...sub, payoutStatus: 'settled' as const, updatedAt: now }
                    : sub
                ),
              }
            : o
        );

        return {
          nextDoc: {
            ...db,
            orders: nextOrders,
            vendorLedgers: nextLedgers,
            activityLogs: prependActivity(
              db,
              'VENDOR_PAYOUT_SETTLED',
              'admin',
              `Marked ${settledCount} ledger item(s) settled for vendor ${vendorId} (${settledTotal.toFixed(3)} ${
                db.config.currency
              }). Note: bank payouts are settled manually outside automated split.`,
              vendorId,
              settledTotal
            ),
          },
          result: { settledCount, settledTotal },
        };
      });

      if (!mut.ok) return jsonResponse({ success: false, error: mut.error }, mut.statusCode || 503);
      return jsonResponse({ success: true, ok: true, ...mut.result });
    }

    if (method === 'POST' && pathname === '/api/admin/support/verify') {
      const { id, action } = await parseJsonBody();
      const mut = await mutateEdgeDocWithRetry<
        PaymentSystemDatabase,
        { errStatus?: number; errMsg?: string; supportTransaction?: SupportTransaction }
      >(env, CLOUD_PAYMENT_KEY, async (raw) => {
        const db = mergePaymentDb(raw, env);
        const idx = db.supportTransactions.findIndex((s) => s.id === id || s.supportReference === id);
        if (idx < 0) return { skipWrite: true, result: { errStatus: 404, errMsg: 'معاملة الدعم غير موجودة.' } };
        const sup = { ...db.supportTransactions[idx] };
        if (sup.status === 'Refunded' || sup.status === 'Cancelled') {
          return { skipWrite: true, result: { errStatus: 400, errMsg: 'لا يمكن تعديل معاملة دعم ملغاة أو مسترجعة.' } };
        }
        const now = new Date().toISOString();
        sup.status = action === 'approve' ? 'Paid' : 'Payment Failed';
        sup.updatedAt = now;
        const nextSups = [...db.supportTransactions];
        nextSups[idx] = sup;

        return {
          nextDoc: {
            ...db,
            supportTransactions: nextSups,
            activityLogs: prependActivity(
              db,
              action === 'approve' ? 'SUPPORT_CONTRIBUTION_PAID' : 'SUPPORT_CONTRIBUTION_FAILED',
              'admin',
              `Admin ${action === 'approve' ? 'verified Paid' : 'rejected'} Support ECHOX transaction ${sup.supportReference}.`,
              sup.id,
              sup.amount
            ),
          },
          result: { supportTransaction: sup },
        };
      });

      if (!mut.ok) return jsonResponse({ success: false, error: mut.error }, mut.statusCode || 503);
      if (mut.result?.errMsg) return jsonResponse({ success: false, error: mut.result.errMsg }, mut.result.errStatus || 400);
      return jsonResponse({ success: true, supportTransaction: mut.result?.supportTransaction });
    }

    if (method === 'GET' && pathname === '/api/admin/orders') {
      const loaded = await loadEdgeDocWithMeta<Partial<PaymentSystemDatabase>>(env, CLOUD_PAYMENT_KEY);
      if (!loaded.ok) return jsonResponse({ success: false, error: loaded.error }, 503);
      const db = mergePaymentDb(loaded.data, env);
      const u = new URL(request.url);
      const q = (u.searchParams.get('q') || '').trim().toLowerCase();
      const statusF = (u.searchParams.get('status') || '').trim().toLowerCase();
      const payF = (u.searchParams.get('paymentStatus') || '').trim().toLowerCase();
      const orders = (db.orders || [])
        .map(stripOrderSecretsEdge)
        .filter((o) => {
          if (statusF && statusF !== 'all' && o.status.toLowerCase() !== statusF) return false;
          if (payF && payF !== 'all' && o.paymentStatus.toLowerCase() !== payF) return false;
          if (q) {
            const hay = `${o.id} ${o.trackingNumber} ${o.paymentReference || ''} ${o.customerName} ${o.customerPhone} ${o.customerEmail || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });
      return jsonResponse({ success: true, orders });
    }

    if (method === 'POST' && pathname === '/api/admin/orders') {
      const input = (await parseJsonBody()) as Partial<Order>;
      const customerName = (input.customerName || '').trim();
      const customerPhone = (input.customerPhone || '').trim();
      const amount = round3(Number(input.totalAmount ?? input.subtotal ?? 0));
      if (!customerName || !customerPhone || !Number.isFinite(amount) || amount < 0) {
        return jsonResponse({ success: false, error: 'بيانات الطلب اليدوي غير مكتملة أو غير صالحة.' }, 400);
      }

      const mut = await mutateEdgeDocWithRetry<PaymentSystemDatabase, Order>(env, CLOUD_PAYMENT_KEY, async (raw) => {
        const db = mergePaymentDb(raw, env);
        const now = new Date().toISOString();
        const orderId =
          input.id && input.id.startsWith('ord_') ? input.id : `ord_manual_${Date.now()}_${randomHex(2)}`;
        const trackingNumber =
          (input.trackingNumber || '').trim().toUpperCase() ||
          `ECH-TN-${randomHex(4).toUpperCase()}`;
        const payMethod = normalizePaymentMethod(input.paymentMethod || 'cod');
        const paymentStatus: PaymentStatus =
          input.paymentStatus || (payMethod === 'cod' ? 'Cash on Delivery' : 'Pending Payment');

        const created: Order = {
          id: orderId,
          trackingNumber,
          customerName,
          customerEmail: (input.customerEmail || '').trim(),
          customerPhone,
          shippingAddress: input.shippingAddress || {
            id: `addr_${Date.now()}`,
            isDefault: true,
            fullName: customerName,
            phone: customerPhone,
            governorate: 'tunis',
            city: 'تونس العاصمة',
            postalCode: '1000',
            street: 'طلب مباشر عبر الهاتف / واتساب',
          },
          items:
            Array.isArray(input.items) && input.items.length > 0
              ? input.items
              : [
                  {
                    productId: 'manual_item',
                    productName: {
                      ar: 'طلب هاتفي مباشر',
                      fr: 'Commande directe',
                      en: 'Direct Order',
                    },
                    productImage: '/assets/images/echox-logo.webp',
                    unitPrice: amount,
                    quantity: 1,
                    totalPrice: amount,
                  },
                ],
          subtotal: round3(Number(input.subtotal ?? amount)),
          discount: round3(Number(input.discount ?? 0)),
          taxAmount: round3(Number(input.taxAmount ?? 0)),
          shippingFee: round3(Number(input.shippingFee ?? 0)),
          totalAmount: amount,
          currency: db.config.currency,
          status: input.status || 'new',
          paymentMethod: payMethod,
          paymentStatus,
          carrierName: (input.carrierName || '').trim() || 'NIAPOLOR Delivery Tunisie',
          createdAt: now,
          updatedAt: now,
          notes: (input.notes || '').trim() || 'تم التسجيل يدوياً من لوحة التحكم',
          statusHistory: [
            {
              status: input.status || 'new',
              timestamp: now,
              note: 'تم تسجيل الطلب يدوياً عبر الهاتف / واتساب',
            },
          ],
        };

        return {
          nextDoc: {
            ...db,
            orders: [created, ...db.orders.filter((o) => o.id !== created.id)],
            activityLogs: prependActivity(
              db,
              'MANUAL_ORDER_CREATED',
              'admin',
              `Admin recorded manual order ${created.trackingNumber} for ${created.customerName}.`,
              created.id,
              created.totalAmount
            ),
          },
          result: created,
        };
      });

      if (!mut.ok) return jsonResponse({ success: false, error: mut.error }, mut.statusCode || 503);
      if (mut.result) {
        const notifTask = appendEdgeAdminNotification(env, {
          category: 'order',
          severity: 'info',
          title: `📝 إضافة طلب يدوي #${mut.result.trackingNumber}`,
          body: `${mut.result.customerName} — ${mut.result.totalAmount} د.ت`,
          url: '/owner/dashboard',
        });
        if (waitUntil) waitUntil(notifTask);
        else await notifTask;
      }
      return jsonResponse({ success: true, order: mut.result });
    }

    const orderStatusMatch = pathname.match(/^\/api\/admin\/orders\/([^/]+)\/status$/);
    if (method === 'PATCH' && orderStatusMatch) {
      const orderId = decodeURIComponent(orderStatusMatch[1] || '');
      const { status, note, reason } = (await parseJsonBody()) as { status: OrderStatus; note?: string; reason?: string };

      const mut = await mutateEdgeDocWithRetry<
        PaymentSystemDatabase,
        { errStatus?: number; errMsg?: string; order?: Order }
      >(env, CLOUD_PAYMENT_KEY, async (raw) => {
        const db = mergePaymentDb(raw, env);
        const orderIdx = db.orders.findIndex((o) => o.id === orderId || o.trackingNumber === orderId);
        if (orderIdx < 0) return { skipWrite: true, result: { errStatus: 404, errMsg: 'الطلب غير موجود.' } };
        const order = { ...db.orders[orderIdx] };
        if (order.status === 'cancelled' && status !== 'cancelled') {
          return { skipWrite: true, result: { errStatus: 409, errMsg: 'لا يمكن شحن أو تفعيل طلب ملغى مالياً.' } };
        }
        const shippingStatuses: OrderStatus[] = ['preparing', 'out_for_delivery', 'delivered'];
        if (shippingStatuses.includes(status) && !canOrderShip(order)) {
          return {
            skipWrite: true,
            result: {
              errStatus: 409,
              errMsg: 'لا يمكن شحن أو تجهيز أو تسليم هذا الطلب قبل تأكيد حالة الدفع كـ "مدفوع" (Paid).',
            },
          };
        }

        const now = new Date().toISOString();
        order.status = status;
        order.updatedAt = now;
        order.statusHistory = [
          ...order.statusHistory,
          { status, timestamp: now, note: note || reason || `Updated shipping status to ${status}` },
        ];

        let nextTxns = db.transactions;
        let nextLedgers = db.vendorLedgers;
        let logs = db.activityLogs;
        let invLogs = db.inventoryLogs || [];

        if (status === 'cancelled') {
          const cancelNote = (reason || note || 'تم إلغاء الطلب من لوحة الإدارة').trim();
          order.cancelReason = cancelNote;
          if (order.paymentStatus !== 'Refunded') {
            order.paymentStatus = 'Cancelled';
            nextTxns = db.transactions.map((t) =>
              t.orderId === order.id ? { ...t, status: 'Cancelled' as PaymentStatus, refundReason: cancelNote, updatedAt: now } : t
            );
            nextLedgers = db.vendorLedgers.map((entry) =>
              entry.orderId === order.id ? { ...entry, paymentStatus: 'Cancelled' as PaymentStatus, payoutStatus: 'reversed' as const, updatedAt: now } : entry
            );
            if (order.subOrders) {
              order.subOrders = order.subOrders.map((sub) => ({ ...sub, payoutStatus: 'reversed', updatedAt: now }));
            }
          }
          const restored = restoreOrderStockOnceEdge(db, order, 'order_cancel_restore', 'admin');
          if (restored.length > 0) invLogs = [...restored, ...invLogs].slice(0, 500);
        }

        if (
          status === 'delivered' &&
          normalizePaymentMethod(order.paymentMethod) === 'cod' &&
          order.paymentStatus !== 'Paid' &&
          order.paymentStatus !== 'paid' &&
          order.paymentStatus !== 'Refunded' &&
          order.paymentStatus !== 'Cancelled'
        ) {
          order.paymentStatus = 'Paid';
          nextTxns = db.transactions.map((t) =>
            t.orderId === order.id
              ? {
                  ...t,
                  status: 'Paid' as PaymentStatus,
                  verifiedByAdmin: 'COD Auto-Settlement on Delivery',
                  verifiedAt: now,
                  updatedAt: now,
                }
              : t
          );
          if (order.subOrders) {
            order.subOrders = order.subOrders.map((sub) => ({
              ...sub,
              payoutStatus: sub.payoutStatus === 'pending' ? 'eligible' : sub.payoutStatus,
              updatedAt: now,
            }));
          }
          nextLedgers = db.vendorLedgers.map((entry) =>
            entry.orderId === order.id
              ? {
                  ...entry,
                  paymentStatus: 'Paid' as PaymentStatus,
                  payoutStatus: entry.payoutStatus === 'pending' ? 'eligible' : entry.payoutStatus,
                  updatedAt: now,
                }
              : entry
          );
          logs = [
            makeActivity(
              'COD_COLLECTED_ON_DELIVERY',
              'system',
              `Marked COD order ${order.trackingNumber} Paid upon delivery and unlocked vendor balances.`,
              order.id,
              order.totalAmount
            ),
            ...logs,
          ];
        }

        const nextOrders = [...db.orders];
        nextOrders[orderIdx] = order;

        return {
          nextDoc: {
            ...db,
            catalog: db.catalog,
            orders: nextOrders,
            transactions: nextTxns,
            vendorLedgers: nextLedgers,
            inventoryLogs: invLogs,
            activityLogs: [
              makeActivity(
                'ORDER_STATUS_UPDATED',
                'admin',
                `Order ${order.trackingNumber} transitioned to "${status}".`,
                order.id
              ),
              ...logs,
            ].slice(0, 300),
          },
          result: { order: stripOrderSecretsEdge(order) },
        };
      });

      if (!mut.ok) return jsonResponse({ success: false, error: mut.error }, mut.statusCode || 503);
      if (mut.result?.errMsg) return jsonResponse({ success: false, error: mut.result.errMsg }, mut.result.errStatus || 409);
      return jsonResponse({ success: true, order: mut.result?.order });
    }

    const orderDeleteMatch = pathname.match(/^\/api\/admin\/orders\/([^/]+)$/);
    if (method === 'DELETE' && orderDeleteMatch) {
      const cleanId = decodeURIComponent(orderDeleteMatch[1] || '').trim();
      const mut = await mutateEdgeDocWithRetry<
        PaymentSystemDatabase,
        { errStatus?: number; errMsg?: string }
      >(env, CLOUD_PAYMENT_KEY, async (raw) => {
        const db = mergePaymentDb(raw, env);
        const target = db.orders.find((o) => o.id === cleanId || o.trackingNumber === cleanId);
        if (!target) {
          return { skipWrite: true, result: { errStatus: 404, errMsg: 'الطلب غير موجود على الخادم.' } };
        }
        const linkedTxns = db.transactions.filter((t) => t.orderId === target.id);
        const linkedLedgers = db.vendorLedgers.filter((v) => v.orderId === target.id);
        const hasProtectedFinancialStatus =
          target.paymentStatus === 'Paid' ||
          target.paymentStatus === 'Payment Verification' ||
          target.paymentStatus === 'Refunded' ||
          linkedTxns.some(
            (t) => t.status === 'Paid' || t.status === 'Payment Verification' || t.status === 'Refunded'
          ) ||
          linkedLedgers.some(
            (v) => v.paymentStatus === 'Paid' || v.payoutStatus === 'settled' || v.payoutStatus === 'eligible'
          );
        if (hasProtectedFinancialStatus) {
          return {
            skipWrite: true,
            result: {
              errStatus: 409,
              errMsg:
                'لا يمكن حذف هذا الطلب نهائياً لوجود معاملات مالية مدفوعة أو قيد المراجعة أو تسويات بائعين مرتبطة به يجب الاحتفاظ بها قانونياً. استخدم الإلغاء أو الاسترجاع بدلاً من الحذف.',
            },
          };
        }
        return {
          nextDoc: {
            ...db,
            orders: db.orders.filter((o) => o.id !== target.id),
            transactions: db.transactions.filter((t) => t.orderId !== target.id),
            vendorLedgers: db.vendorLedgers.filter((v) => v.orderId !== target.id),
            refundRequests: db.refundRequests.filter((r) => r.orderId !== target.id),
            activityLogs: prependActivity(
              db,
              'ORDER_DELETED',
              'admin',
              `Admin permanently deleted unpaid/non-financial order ${target.trackingNumber} (${target.customerName}).`,
              target.id,
              target.totalAmount
            ),
          },
          result: {},
        };
      });

      if (!mut.ok) return jsonResponse({ success: false, error: mut.error }, mut.statusCode || 503);
      if (mut.result?.errMsg) return jsonResponse({ success: false, error: mut.result.errMsg }, mut.result.errStatus || 404);
      return jsonResponse({ success: true });
    }
  }

  return null;
}

export async function hasVerifiedCustomerPurchaseEdge(
  env: EdgeEnv,
  params: {
    productId: string;
    customerId?: string;
    customerPhone?: string;
    orderTrackingNumber?: string;
    orderPhone?: string;
  }
): Promise<boolean> {
  const cleanProductId = String(params.productId || '').trim();
  if (!cleanProductId) return false;

  const loaded = await loadEdgeDocWithMeta<Partial<PaymentSystemDatabase>>(env, CLOUD_PAYMENT_KEY);
  const orders = Array.isArray(loaded.data?.orders) ? loaded.data!.orders : [];
  if (orders.length === 0) return false;

  const normPhone = (val: string) => (val || '').replace(/\D/g, '').slice(-8);
  const sessionPhoneDigits = normPhone(params.customerPhone || '');
  const trackingCode = String(params.orderTrackingNumber || '').trim().toUpperCase();
  const trackingPhoneDigits = normPhone(params.orderPhone || '');

  return orders.some((o) => {
    if (!o || o.status === 'cancelled') return false;
    if (
      o.paymentStatus === 'Cancelled' ||
      o.paymentStatus === 'Refunded' ||
      o.paymentStatus === 'Payment Failed' ||
      o.paymentStatus === 'failed'
    ) {
      return false;
    }
    const isCompletedOrPaid =
      o.paymentStatus === 'Paid' || o.paymentStatus === 'paid' || o.status === 'delivered';
    if (!isCompletedOrPaid) return false;

    const containsProduct =
      Array.isArray(o.items) && o.items.some((item) => item.productId === cleanProductId);
    if (!containsProduct) return false;

    const orderPhoneDigits = normPhone(o.customerPhone || '');
    const matchesCustomerId = Boolean(params.customerId && o.customerId && o.customerId === params.customerId);
    const matchesSessionPhone = Boolean(
      !o.customerId && sessionPhoneDigits.length === 8 && orderPhoneDigits === sessionPhoneDigits
    );
    const matchesTrackingProof = Boolean(
      trackingCode &&
        trackingPhoneDigits.length === 8 &&
        o.trackingNumber.toUpperCase() === trackingCode &&
        orderPhoneDigits === trackingPhoneDigits
    );

    return matchesCustomerId || matchesSessionPhone || matchesTrackingProof;
  });
}

