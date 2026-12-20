import crypto from 'crypto';
import fs from 'fs';
import {
  fromMillimes,
  subtractMillimes,
  toMillimes,
} from '../src/lib/currency';
import type {
  AuthorizedInvoiceBundle,
  InvoiceAuditEvent,
  InvoiceDocumentKind,
  InvoiceVerificationResult,
  InvoiceVerificationStatus,
  Order,
  SignedInvoiceItem,
  SignedInvoicePayload,
  SignedInvoiceRecord,
} from '../src/types';
import {
  getDataFilePath,
  isCloudPersistenceEnabled,
  loadCloudJsonWithMeta,
  savePersistentJson,
} from './cloudPersistence';
import {
  computeCanonicalPayloadHash,
  getPublicSecurityInfo,
  signInvoicePayload,
  verifyInvoiceCryptographicSignature,
} from './invoiceSignerBoundary';

const CLOUD_INVOICE_REGISTRY_KEY = 'echox:invoice_registry';
const LOCAL_INVOICE_FILENAME = 'invoice_registry.json';

interface InvoiceRegistryDatabase {
  nextSequence: number;
  records: SignedInvoiceRecord[];
  auditEvents: InvoiceAuditEvent[];
  updatedAt: string;
}

let invoiceDb: InvoiceRegistryDatabase = {
  nextSequence: 1,
  records: [],
  auditEvents: [],
  updatedAt: new Date().toISOString(),
};

let lastCloudSyncAtMs = 0;
let invoiceLockQueue: Promise<void> = Promise.resolve();

function withInvoiceMutationLock<T>(task: () => Promise<T>): Promise<T> {
  const run = invoiceLockQueue.then(task, task);
  invoiceLockQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export interface InvoiceOrderParityProvider {
  getOrderByIdOrTracking: (idOrTracking: string) => Order | null;
  getSiteLegalIdentity: () => {
    domain: string;
    legalEntity?: string;
    rneNumber?: string;
    taxId?: string;
  };
}

let parityProvider: InvoiceOrderParityProvider | null = null;

export function registerInvoiceOrderParityProvider(provider: InvoiceOrderParityProvider): void {
  parityProvider = provider;
}

function loadFromLocalDiskIfPresent(): InvoiceRegistryDatabase | null {
  try {
    const filePath = getDataFilePath(LOCAL_INVOICE_FILENAME);
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<InvoiceRegistryDatabase>;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.records)) {
      return null;
    }
    return {
      nextSequence:
        typeof parsed.nextSequence === 'number' && parsed.nextSequence >= 1
          ? Math.floor(parsed.nextSequence)
          : parsed.records.length + 1,
      records: parsed.records,
      auditEvents: Array.isArray(parsed.auditEvents) ? parsed.auditEvents : [],
      updatedAt: parsed.updatedAt || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

let lastInvoiceCloudUpdateTime: string | undefined;
let lastInvoiceCloudExists: boolean | undefined;

export async function hydrateInvoiceRegistryFromCloud(): Promise<void> {
  const local = loadFromLocalDiskIfPresent();
  if (local) {
    invoiceDb = local;
  }

  if (isCloudPersistenceEnabled()) {
    try {
      const remote = await loadCloudJsonWithMeta<InvoiceRegistryDatabase>(
        CLOUD_INVOICE_REGISTRY_KEY
      );
      if (remote.ok !== false) {
        lastInvoiceCloudUpdateTime = remote.updateTime;
        lastInvoiceCloudExists = remote.exists;
      }
      if (remote.ok && remote.data && Array.isArray(remote.data.records)) {
        const remoteCount = remote.data.records.length;
        const localCount = invoiceDb.records.length;
        if (remoteCount >= localCount) {
          invoiceDb = {
            nextSequence: Math.max(
              remote.data.nextSequence || 1,
              remoteCount + 1,
              invoiceDb.nextSequence
            ),
            records: remote.data.records,
            auditEvents: Array.isArray(remote.data.auditEvents) ? remote.data.auditEvents : [],
            updatedAt: remote.data.updatedAt || new Date().toISOString(),
          };
        }
      }
    } catch (err) {
      console.warn('[InvoiceEngine] Cloud hydrate notice:', err);
    }
  }
  lastCloudSyncAtMs = Date.now();
}

export async function syncInvoiceRegistryIfStale(force = false, maxAgeMs = 3000): Promise<void> {
  const now = Date.now();
  if (!force && now - lastCloudSyncAtMs < maxAgeMs) return;
  if (!isCloudPersistenceEnabled()) {
    lastCloudSyncAtMs = now;
    return;
  }
  await hydrateInvoiceRegistryFromCloud();
}

async function persistInvoiceDbStrict(rollbackSnapshotJson: string): Promise<{
  ok: boolean;
  statusCode?: number;
  conflict?: boolean;
  error?: string;
}> {
  invoiceDb.updatedAt = new Date().toISOString();
  const res = await savePersistentJson(
    CLOUD_INVOICE_REGISTRY_KEY,
    getDataFilePath(LOCAL_INVOICE_FILENAME),
    invoiceDb,
    {
      allowEphemeral: process.env.NODE_ENV !== 'production',
      ...(lastInvoiceCloudUpdateTime ? { expectedUpdateTime: lastInvoiceCloudUpdateTime } : {}),
      ...(!lastInvoiceCloudUpdateTime && lastInvoiceCloudExists === false ? { expectedExists: false } : {}),
    }
  );
  if (!res.ok) {
    invoiceDb = JSON.parse(rollbackSnapshotJson) as InvoiceRegistryDatabase;
    if (res.conflict) {
      await hydrateInvoiceRegistryFromCloud().catch(() => {});
    }
    return {
      ok: false,
      statusCode: res.conflict ? 409 : 503,
      conflict: res.conflict,
      error: res.error || 'تعذر حفظ سجل الفواتير المشفر على الخادم.',
    };
  }
  if (res.updateTime) {
    lastInvoiceCloudUpdateTime = res.updateTime;
  }
  lastInvoiceCloudExists = true;
  lastCloudSyncAtMs = Date.now();
  return { ok: true };
}

function appendAudit(event: Omit<InvoiceAuditEvent, 'id' | 'timestamp'>): InvoiceAuditEvent {
  const entry: InvoiceAuditEvent = {
    id: `invaud_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    timestamp: new Date().toISOString(),
    ...event,
  };
  invoiceDb.auditEvents = [entry, ...invoiceDb.auditEvents].slice(0, 2000);
  return entry;
}

export function deriveInvoiceDocumentKind(order: Pick<Order, 'status' | 'paymentStatus'>): InvoiceDocumentKind {
  if (
    order.status === 'cancelled' ||
    order.status === 'returned' ||
    order.paymentStatus === 'Cancelled' ||
    order.paymentStatus === 'Refunded'
  ) {
    return 'cancellation_notice';
  }

  const paid = order.paymentStatus === 'Paid' || order.paymentStatus === 'paid';
  if (paid && (order.status === 'delivered' || order.status === 'completed')) {
    return 'final_receipt';
  }
  if (order.status === 'shipped' || order.status === 'out_for_delivery') {
    return 'delivery_in_progress';
  }
  if (
    paid ||
    order.status === 'confirmed' ||
    order.status === 'preparing' ||
    order.status === 'ready_to_ship' ||
    order.status === 'delivered' ||
    order.status === 'completed'
  ) {
    return 'confirmed_invoice';
  }
  return 'proforma_order';
}

function computeCustomerBindingHash(order: Order): string {
  const normPhone = String(order.customerPhone || '').replace(/\D/g, '').trim();
  const normName = String(order.customerName || '').trim().toLowerCase();
  const normGov = String(order.shippingAddress?.governorate || '').trim().toLowerCase();
  return crypto
    .createHash('sha256')
    .update(`NP-CUST-BIND-V1|${order.id}|${normPhone}|${normName}|${normGov}`, 'utf8')
    .digest('hex');
}

function buildSellerEntitiesFromOrder(order: Order): Array<{ vendorId: string; vendorName: string }> {
  const map = new Map<string, string>();
  if (Array.isArray(order.subOrders) && order.subOrders.length > 0) {
    for (const sub of order.subOrders) {
      if (sub.vendorId) {
        map.set(sub.vendorId, sub.vendorName || 'NIAPOLOR Partner');
      }
    }
  }
  if (map.size === 0 && Array.isArray(order.items)) {
    for (const item of order.items) {
      const vId = item.companyId || 'comp_echox';
      const vName = item.companyName || 'NIAPOLOR Distribution Tunisie';
      if (!map.has(vId)) {
        map.set(vId, vName);
      }
    }
  }
  if (map.size === 0) {
    map.set('comp_echox', 'NIAPOLOR Distribution Tunisie');
  }
  return Array.from(map.entries())
    .map(([vendorId, vendorName]) => ({ vendorId, vendorName }))
    .sort((a, b) => a.vendorId.localeCompare(b.vendorId));
}

function buildSignedItemsFromOrder(order: Order): SignedInvoiceItem[] {
  return (order.items || []).map((it) => {
    const qty = Math.max(1, Math.floor(Number(it.quantity) || 1));
    const unitMillimes = toMillimes(it.unitPrice);
    const totalMillimes =
      typeof it.totalPrice === 'number' && Number.isFinite(it.totalPrice)
        ? toMillimes(it.totalPrice)
        : unitMillimes * qty;
    return {
      productId: String(it.productId || ''),
      ...(it.sku ? { sku: String(it.sku) } : {}),
      productName: {
        ar: it.productName?.ar || it.productName?.fr || it.productName?.en || it.productId,
        fr: it.productName?.fr || it.productName?.en || it.productName?.ar || it.productId,
        en: it.productName?.en || it.productName?.fr || it.productName?.ar || it.productId,
      },
      ...(it.companyId ? { companyId: String(it.companyId) } : {}),
      ...(it.companyName ? { companyName: String(it.companyName) } : {}),
      unitPriceMillimes: unitMillimes,
      quantity: qty,
      totalPriceMillimes: totalMillimes,
      unitPrice: fromMillimes(unitMillimes),
      totalPrice: fromMillimes(totalMillimes),
    };
  });
}

function buildSignedPayloadFromOrder(params: {
  order: Order;
  invoiceNumber: string;
  serialNumber: string;
  version: number;
  previousVersionHash: string | null;
  issuedAt: string;
}): SignedInvoicePayload {
  const { order, invoiceNumber, serialNumber, version, previousVersionHash, issuedAt } = params;
  const documentKind = deriveInvoiceDocumentKind(order);
  const isPaid = order.paymentStatus === 'Paid' || order.paymentStatus === 'paid';

  const subtotalMillimes = toMillimes(order.subtotal);
  const discountMillimes = toMillimes(order.discount || 0);
  const taxAmountMillimes = toMillimes(order.taxAmount || 0);
  const shippingFeeMillimes = toMillimes(order.shippingFee || 0);
  const totalAmountMillimes = toMillimes(order.totalAmount);

  const amountDueMillimes =
    isPaid || documentKind === 'cancellation_notice' ? 0 : totalAmountMillimes;

  const siteMeta = parityProvider?.getSiteLegalIdentity() || {
    domain: 'https://niapolor.pages.dev',
    legalEntity: 'NIAPOLOR Distribution Tunisie',
  };

  return {
    schemaVersion: '1.0',
    invoiceNumber,
    serialNumber,
    version,
    previousVersionHash,
    orderId: order.id,
    trackingNumber: order.trackingNumber,
    ...(order.paymentReference ? { paymentReference: order.paymentReference } : {}),
    issuedAt,
    documentKind,
    orderStatus: order.status,
    paymentStatus: order.paymentStatus,
    paymentMethod: order.paymentMethod,
    isPaid,
    amountDueMillimes,
    amountDue: fromMillimes(amountDueMillimes),
    currency: order.currency || 'TND',
    subtotalMillimes,
    discountMillimes,
    taxAmountMillimes,
    shippingFeeMillimes,
    totalAmountMillimes,
    subtotal: fromMillimes(subtotalMillimes),
    discount: fromMillimes(discountMillimes),
    taxAmount: fromMillimes(taxAmountMillimes),
    shippingFee: fromMillimes(shippingFeeMillimes),
    totalAmount: fromMillimes(totalAmountMillimes),
    ...(order.couponCode ? { couponCode: order.couponCode } : {}),
    carrierName: order.carrierName || 'NIAPOLOR Delivery Tunisie',
    sellerEntities: buildSellerEntitiesFromOrder(order),
    customerBindingHash: computeCustomerBindingHash(order),
    items: buildSignedItemsFromOrder(order),
    issuerMeta: {
      platformName: 'NIAPOLOR',
      domain: siteMeta.domain || 'https://niapolor.pages.dev',
      ...(siteMeta.legalEntity ? { legalEntity: siteMeta.legalEntity } : {}),
      ...(siteMeta.rneNumber ? { rneNumber: siteMeta.rneNumber } : {}),
      ...(siteMeta.taxId ? { taxId: siteMeta.taxId } : {}),
    },
  };
}

function hasMaterialDifferenceFromRecord(existing: SignedInvoiceRecord, order: Order): boolean {
  const p = existing.payload;
  const nextKind = deriveInvoiceDocumentKind(order);
  const nextIsPaid = order.paymentStatus === 'Paid' || order.paymentStatus === 'paid';
  const nextTotalM = toMillimes(order.totalAmount);
  const nextDueM = nextIsPaid || nextKind === 'cancellation_notice' ? 0 : nextTotalM;

  return (
    p.documentKind !== nextKind ||
    p.orderStatus !== order.status ||
    p.paymentStatus !== order.paymentStatus ||
    p.isPaid !== nextIsPaid ||
    p.amountDueMillimes !== nextDueM ||
    p.totalAmountMillimes !== nextTotalM ||
    p.subtotalMillimes !== toMillimes(order.subtotal) ||
    p.discountMillimes !== toMillimes(order.discount || 0) ||
    p.taxAmountMillimes !== toMillimes(order.taxAmount || 0) ||
    p.shippingFeeMillimes !== toMillimes(order.shippingFee || 0) ||
    (p.paymentReference || '') !== (order.paymentReference || '') ||
    p.items.length !== (order.items || []).length
  );
}

function allocateNextSequence(): number {
  const used = invoiceDb.nextSequence;
  invoiceDb.nextSequence = used + 1;
  return used;
}

export async function issueOrSyncInvoiceForOrder(
  order: Order,
  options: {
    reason: string;
    actor: string;
    forceNewVersion?: boolean;
    explicitInvoiceNumber?: string;
    persist?: boolean;
  }
): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  record?: SignedInvoiceRecord;
  createdNewVersion?: boolean;
}> {
  return withInvoiceMutationLock(async () => {
    const orderVersions = invoiceDb.records
      .filter((r) => r.orderId === order.id)
      .sort((a, b) => a.version - b.version);

    const activeExisting =
      orderVersions.find((r) => r.isActive) ||
      (orderVersions.length > 0 ? orderVersions[orderVersions.length - 1] : undefined);

    // Reject duplicate invoice numbers explicitly when caller supplies an explicit invoice number
    if (options.explicitInvoiceNumber) {
      const cleanExplicit = options.explicitInvoiceNumber.trim().toUpperCase();
      const duplicate = invoiceDb.records.find(
        (r) => r.invoiceNumber.toUpperCase() === cleanExplicit
      );
      if (duplicate) {
        const snap = JSON.stringify(invoiceDb);
        appendAudit({
          action: 'DUPLICATE_REJECTED',
          invoiceNumber: cleanExplicit,
          serialNumber: duplicate.serialNumber,
          orderId: order.id,
          trackingNumber: order.trackingNumber,
          actor: options.actor,
          details: `Rejected duplicate invoice number ${cleanExplicit} (already bound to ${duplicate.trackingNumber}).`,
        });
        if (options.persist !== false) {
          await persistInvoiceDbStrict(snap).catch(() => {});
        }
        return {
          ok: false,
          statusCode: 409,
          error: `رقم الفاتورة (${cleanExplicit}) مستعمل مسبقاً ولا يمكن تكراره في السجل.`,
        };
      }
    }

    if (activeExisting && !options.forceNewVersion && !hasMaterialDifferenceFromRecord(activeExisting, order)) {
      return { ok: true, record: activeExisting, createdNewVersion: false };
    }

    const snapshot = JSON.stringify(invoiceDb);
    const now = new Date().toISOString();
    const year = new Date(now).getUTCFullYear();
    const seq = allocateNextSequence();
    const paddedSeq = String(seq).padStart(6, '0');
    const serialNumber = `NP-${year}-${paddedSeq}`;

    let version = 1;
    let previousVersionHash: string | null = null;
    let invoiceNumber = options.explicitInvoiceNumber?.trim().toUpperCase() || `INV-${year}-${paddedSeq}`;

    if (activeExisting) {
      version = activeExisting.version + 1;
      previousVersionHash = activeExisting.payloadHash;
      const baseInv = orderVersions[0]?.invoiceNumber || activeExisting.invoiceNumber.replace(/-V\d+$/i, '');
      invoiceNumber = options.explicitInvoiceNumber?.trim().toUpperCase() || `${baseInv}-V${version}`;
    }

    // Final duplicate serial/invoice collision guard
    if (
      invoiceDb.records.some(
        (r) =>
          r.invoiceNumber.toUpperCase() === invoiceNumber.toUpperCase() ||
          r.serialNumber.toUpperCase() === serialNumber.toUpperCase()
      )
    ) {
      invoiceDb = JSON.parse(snapshot) as InvoiceRegistryDatabase;
      return {
        ok: false,
        statusCode: 409,
        error: 'تعارض في الرقم التسلسلي أو رقم الفاتورة. يرجى إعادة المحاولة.',
      };
    }

    const payload = buildSignedPayloadFromOrder({
      order,
      invoiceNumber,
      serialNumber,
      version,
      previousVersionHash,
      issuedAt: now,
    });

    const signed = await signInvoicePayload(payload);

    const newRecord: SignedInvoiceRecord = {
      id: `invrec_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      invoiceNumber,
      serialNumber,
      orderId: order.id,
      trackingNumber: order.trackingNumber,
      version,
      previousVersionHash,
      payload,
      payloadHash: signed.payloadHash,
      signatureAlgorithm: signed.signatureAlgorithm,
      signature: signed.signature,
      keyId: signed.keyId,
      publicKeyFingerprint: signed.publicKeyFingerprint,
      trustLevel: signed.trustLevel,
      signerModeLabel: signed.signerModeLabel,
      isActive: true,
      reason: options.reason,
      actor: options.actor,
    };

    // Supersede prior versions cleanly WITHOUT mutating historical payloads/hashes/signatures
    for (const r of invoiceDb.records) {
      if (r.orderId === order.id && r.isActive) {
        r.isActive = false;
        r.supersededByInvoiceNumber = invoiceNumber;
        r.supersededAt = now;
      }
    }

    invoiceDb.records = [newRecord, ...invoiceDb.records];

    const isVoid = payload.documentKind === 'cancellation_notice';
    appendAudit({
      action: isVoid ? 'VOIDED' : version > 1 ? 'VERSION_CHAINED' : 'ISSUED',
      invoiceNumber,
      serialNumber,
      orderId: order.id,
      trackingNumber: order.trackingNumber,
      actor: options.actor,
      details:
        version > 1
          ? `Issued chained invoice ${invoiceNumber} (v${version}, kind=${payload.documentKind}, prev=${previousVersionHash?.slice(0, 12)}) — ${options.reason}`
          : `Issued cryptographic invoice ${invoiceNumber} (serial=${serialNumber}, kind=${payload.documentKind}) — ${options.reason}`,
    });

    if (options.persist !== false) {
      const saved = await persistInvoiceDbStrict(snapshot);
      if (!saved.ok) {
        return { ok: false, statusCode: saved.statusCode || 503, error: saved.error };
      }
    }

    return { ok: true, record: newRecord, createdNewVersion: true };
  });
}

function maskNamePublic(raw: string): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '***';
  return cleaned
    .split(/\s+/)
    .map((p) => (p.length <= 1 ? '*' : `${p.slice(0, 1)}${'*'.repeat(Math.min(4, p.length - 1))}`))
    .join(' ');
}

function maskPhonePublic(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 4) return '****';
  return `${digits.slice(0, 2)}****${digits.slice(-2)}`;
}

export async function getAuthorizedInvoiceForOrder(
  order: Order,
  caller: {
    role: 'admin' | 'customer' | 'guest_token' | 'seller';
    actorLabel: string;
    piiMasked?: boolean;
  }
): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  bundle?: AuthorizedInvoiceBundle;
}> {
  await syncInvoiceRegistryIfStale(false).catch(() => {});

  const syncRes = await issueOrSyncInvoiceForOrder(order, {
    reason: 'Sync verified order state to cryptographic invoice ledger',
    actor: caller.actorLabel,
  });

  if (!syncRes.ok || !syncRes.record) {
    return { ok: false, statusCode: syncRes.statusCode || 503, error: syncRes.error };
  }

  const versions = invoiceDb.records
    .filter((r) => r.orderId === order.id)
    .sort((a, b) => b.version - a.version);
  const activeInvoice = versions.find((v) => v.isActive) || syncRes.record;
  const masked = Boolean(caller.piiMasked || caller.role === 'guest_token');

  const auditEvents = invoiceDb.auditEvents
    .filter((ev) => ev.orderId === order.id)
    .slice(0, 30);

  return {
    ok: true,
    bundle: {
      activeInvoice,
      versions,
      customerDisplay: {
        customerName: masked ? maskNamePublic(order.customerName) : order.customerName,
        customerPhone: masked ? maskPhonePublic(order.customerPhone) : order.customerPhone,
        ...(masked ? {} : order.customerEmail ? { customerEmail: order.customerEmail } : {}),
        governorate: order.shippingAddress?.governorate || 'tunis',
        ...(order.shippingAddress?.delegation ? { delegation: order.shippingAddress.delegation } : {}),
        street: masked ? '***' : order.shippingAddress?.street || '',
        piiMasked: masked,
      },
      verificationUrlPath: `/verify-invoice/${encodeURIComponent(activeInvoice.invoiceNumber)}?h=${activeInvoice.payloadHash.slice(0, 16)}`,
      auditEvents,
    },
  };
}

export async function verifyInvoicePublic(params: {
  ref: string;
  digestPrefix?: string;
  sigPrefix?: string;
  checkAmount?: number | string | null;
  printedSerial?: string;
}): Promise<InvoiceVerificationResult> {
  await syncInvoiceRegistryIfStale(false).catch(() => {});
  const checkedAt = new Date().toISOString();
  const publicSecurityInfo = getPublicSecurityInfo();
  const cleanRef = String(params.ref || '').trim();
  const cleanUpper = cleanRef.toUpperCase();

  if (!cleanRef) {
    return {
      ok: false,
      status: 'not_found',
      checkedAt,
      queryRef: cleanRef,
      checks: {
        recordFound: false,
        digestMatches: false,
        ed25519SignatureValid: false,
        keyTrusted: false,
        hashChainValid: false,
        orderParityValid: false,
        qrDigestMatches: false,
        printedAmountMatches: null,
        printedSerialMatches: null,
      },
      reasons: ['يرجى إدخال رقم الفاتورة أو الرقم التسلسلي أو مرجع التتبع.'],
      publicSecurityInfo,
      versionHistory: [],
    };
  }

  // Match by exact invoiceNumber or serialNumber first, then active invoice for trackingNumber
  let targetRecord = invoiceDb.records.find(
    (r) =>
      r.invoiceNumber.toUpperCase() === cleanUpper ||
      r.serialNumber.toUpperCase() === cleanUpper
  );

  if (!targetRecord) {
    const byTracking = invoiceDb.records
      .filter((r) => r.trackingNumber.toUpperCase() === cleanUpper)
      .sort((a, b) => b.version - a.version);
    targetRecord = byTracking.find((r) => r.isActive) || byTracking[0];
  }

  if (!targetRecord) {
    return {
      ok: false,
      status: 'not_found',
      checkedAt,
      queryRef: cleanRef,
      checks: {
        recordFound: false,
        digestMatches: false,
        ed25519SignatureValid: false,
        keyTrusted: false,
        hashChainValid: false,
        orderParityValid: false,
        qrDigestMatches: false,
        printedAmountMatches: null,
        printedSerialMatches: null,
      },
      reasons: [
        'لم يتم العثور على هذه الفاتورة أو الرقم التسلسلي في السجل الرسمي لـ NIAPOLOR (قد تكون الفاتورة مزوّرة أو صادرة خارج النظام).',
      ],
      publicSecurityInfo,
      versionHistory: [],
    };
  }

  const orderVersions = invoiceDb.records
    .filter((r) => r.orderId === targetRecord!.orderId)
    .sort((a, b) => a.version - b.version);

  const cryptoCheck = await verifyInvoiceCryptographicSignature({
    payload: targetRecord.payload,
    payloadHash: targetRecord.payloadHash,
    signature: targetRecord.signature,
    keyId: targetRecord.keyId,
  });

  // Verify hash chain integrity up to targetRecord.version
  let hashChainValid = true;
  if (targetRecord.version === 1) {
    hashChainValid = targetRecord.previousVersionHash === null;
  } else {
    for (let i = 0; i < orderVersions.length; i++) {
      const cur = orderVersions[i];
      if (cur.version > targetRecord.version) break;
      const curHashCheck = computeCanonicalPayloadHash(cur.payload) === cur.payloadHash;
      if (!curHashCheck) {
        hashChainValid = false;
        break;
      }
      if (cur.version === 1) {
        if (cur.previousVersionHash !== null) {
          hashChainValid = false;
          break;
        }
      } else {
        const prev = orderVersions.find((v) => v.version === cur.version - 1);
        if (!prev || cur.previousVersionHash !== prev.payloadHash) {
          hashChainValid = false;
          break;
        }
      }
    }
  }

  // Parity check against live authoritative order DB (catches silent order DB mutation)
  let orderParityValid = true;
  const reasons: string[] = [];

  if (parityProvider) {
    const liveOrder = parityProvider.getOrderByIdOrTracking(targetRecord.orderId);
    if (!liveOrder) {
      orderParityValid = false;
      reasons.push('الطلب المرتبط بهذه الفاتورة غير متطابق أو محذوف من سجل الطلبات.');
    } else if (targetRecord.isActive) {
      const liveTotalM = toMillimes(liveOrder.totalAmount);
      const liveSubM = toMillimes(liveOrder.subtotal);
      const liveDiscM = toMillimes(liveOrder.discount || 0);
      const liveTaxM = toMillimes(liveOrder.taxAmount || 0);
      const liveShipM = toMillimes(liveOrder.shippingFee || 0);
      const liveKind = deriveInvoiceDocumentKind(liveOrder);

      if (
        liveTotalM !== targetRecord.payload.totalAmountMillimes ||
        liveSubM !== targetRecord.payload.subtotalMillimes ||
        liveDiscM !== targetRecord.payload.discountMillimes ||
        liveTaxM !== targetRecord.payload.taxAmountMillimes ||
        liveShipM !== targetRecord.payload.shippingFeeMillimes ||
        liveOrder.trackingNumber !== targetRecord.payload.trackingNumber ||
        liveOrder.status !== targetRecord.payload.orderStatus ||
        liveOrder.paymentStatus !== targetRecord.payload.paymentStatus ||
        liveKind !== targetRecord.payload.documentKind
      ) {
        orderParityValid = false;
        reasons.push(
          'عدم تطابق بين بيانات الفاتورة المختومة وسجل الطلب الحي في قاعدة البيانات (اشتباه تعديل غير مصرح به).'
        );
      }
    }
  }

  // Optional QR hash/signature prefix cross-check
  const cleanHashPrefix = String(params.digestPrefix || '').trim().toLowerCase();
  const cleanSigPrefix = String(params.sigPrefix || '').trim();
  let qrDigestMatches = true;
  if (cleanHashPrefix) {
    if (
      cleanHashPrefix.length < 8 ||
      !targetRecord.payloadHash.toLowerCase().startsWith(cleanHashPrefix)
    ) {
      qrDigestMatches = false;
      reasons.push('بصمة التحقق داخل رمز QR (h) لا تطابق التجزئة التشفيرية المسجلة للفاتورة.');
    }
  }
  if (cleanSigPrefix) {
    if (cleanSigPrefix.length < 8 || !targetRecord.signature.startsWith(cleanSigPrefix)) {
      qrDigestMatches = false;
      reasons.push('مقطع التوقيع داخل رمز QR لا يطابق توقيع Ed25519 المسجل.');
    }
  }

  // Optional manual cross-check against paper/PDF printed total & serial
  let printedAmountMatches: boolean | null = null;
  if (
    params.checkAmount !== undefined &&
    params.checkAmount !== null &&
    String(params.checkAmount).trim() !== ''
  ) {
    const rawNum =
      typeof params.checkAmount === 'number'
        ? params.checkAmount
        : Number(String(params.checkAmount).trim().replace(/,/g, ''));
    if (!Number.isFinite(rawNum)) {
      printedAmountMatches = false;
      reasons.push('قيمة الإجمالي المدخلة للمطابقة غير صالحة.');
    } else {
      const checkedMillimes = toMillimes(rawNum);
      printedAmountMatches =
        subtractMillimes(checkedMillimes, targetRecord.payload.totalAmountMillimes) === 0;
      if (!printedAmountMatches) {
        reasons.push(
          `المبلغ المطبوع للمطابقة لا يطابق المبلغ الأصلي الموقّع رقمياً في خوادم NIAPOLOR.`
        );
      }
    }
  }

  let printedSerialMatches: boolean | null = null;
  if (params.printedSerial && params.printedSerial.trim()) {
    const cleanSer = params.printedSerial.trim().toUpperCase();
    printedSerialMatches = targetRecord.serialNumber.toUpperCase() === cleanSer;
    if (!printedSerialMatches) {
      reasons.push('الرقم التسلسلي المدخل لا يطابق السجل الأصلي لهذه الفاتورة.');
    }
  }

  if (!cryptoCheck.digestMatches) {
    reasons.push('بصمة SHA-256 للمحتوى لا تطابق الحمولة الأصلية (تم تعديل حقول الفاتورة بعد توقيعها).');
  }
  if (!cryptoCheck.keyTrusted) {
    reasons.push('معرّف مفتاح التوقيع غير معترف به ضمن المفاتيح العمومية الموثوقة للمنصة.');
  } else if (!cryptoCheck.ed25519SignatureValid) {
    reasons.push('التوقيع الرقمي Ed25519 غير صالح أو تالف.');
  }
  if (!hashChainValid) {
    reasons.push('سلسلة التجزئة بين إصدارات الفاتورة منكسرة أو معدّلة.');
  }

  let status: InvoiceVerificationStatus = 'authentic';
  if (!cryptoCheck.keyTrusted) {
    status = 'forged';
  } else if (!cryptoCheck.digestMatches) {
    status = 'tampered';
  } else if (!cryptoCheck.ed25519SignatureValid) {
    status = 'forged';
  } else if (
    !hashChainValid ||
    !orderParityValid ||
    !qrDigestMatches ||
    printedAmountMatches === false ||
    printedSerialMatches === false
  ) {
    status = 'tampered';
  } else if (!targetRecord.isActive) {
    status = 'superseded';
    reasons.push(
      `تم إصدار نسخة أحدث محيّنة من هذه الفاتورة (${targetRecord.supersededByInvoiceNumber || 'نسخة لاحقة'}).`
    );
  } else if (
    targetRecord.payload.documentKind === 'cancellation_notice' ||
    targetRecord.payload.orderStatus === 'cancelled' ||
    targetRecord.payload.orderStatus === 'returned' ||
    targetRecord.payload.paymentStatus === 'Cancelled' ||
    targetRecord.payload.paymentStatus === 'Refunded'
  ) {
    status = 'cancelled';
    reasons.push('هذه الفاتورة ملغاة أو تخص طلباً مسترجعاً بموجب إشعار إلغاء موقّع.');
  }

  const auditAction: InvoiceAuditEvent['action'] =
    status === 'forged'
      ? 'VERIFY_FORGED_DETECTED'
      : status === 'tampered'
      ? 'VERIFY_TAMPER_DETECTED'
      : 'VERIFIED_PUBLIC';

  // Record audit trail best-effort
  appendAudit({
    action: auditAction,
    invoiceNumber: targetRecord.invoiceNumber,
    serialNumber: targetRecord.serialNumber,
    orderId: targetRecord.orderId,
    trackingNumber: targetRecord.trackingNumber,
    actor: 'public_verifier',
    details: `Public verification for ${cleanRef} -> status=${status}`,
  });

  // NEVER return customer PII on public verification responses!
  return {
    ok: status === 'authentic' || status === 'cancelled' || status === 'superseded',
    status,
    checkedAt,
    queryRef: cleanRef,
    invoiceNumber: targetRecord.invoiceNumber,
    serialNumber: targetRecord.serialNumber,
    trackingNumber: targetRecord.trackingNumber,
    issuedAt: targetRecord.payload.issuedAt,
    version: targetRecord.version,
    totalVersionsForOrder: orderVersions.length,
    ...(targetRecord.supersededByInvoiceNumber
      ? { supersededByInvoiceNumber: targetRecord.supersededByInvoiceNumber }
      : {}),
    documentKind: targetRecord.payload.documentKind,
    orderStatus: targetRecord.payload.orderStatus,
    paymentStatus: targetRecord.payload.paymentStatus,
    paymentMethod: targetRecord.payload.paymentMethod,
    isPaid: targetRecord.payload.isPaid,
    amountDue: targetRecord.payload.amountDue,
    currency: targetRecord.payload.currency,
    subtotal: targetRecord.payload.subtotal,
    discount: targetRecord.payload.discount,
    taxAmount: targetRecord.payload.taxAmount,
    shippingFee: targetRecord.payload.shippingFee,
    totalAmount: targetRecord.payload.totalAmount,
    signatureAlgorithm: targetRecord.signatureAlgorithm,
    keyId: targetRecord.keyId,
    publicKeyFingerprint: targetRecord.publicKeyFingerprint,
    trustLevel: targetRecord.trustLevel,
    payloadHashPrefix: targetRecord.payloadHash.slice(0, 16),
    signaturePrefix: targetRecord.signature.slice(0, 18),
    previousVersionHashPrefix: targetRecord.previousVersionHash
      ? targetRecord.previousVersionHash.slice(0, 16)
      : null,
    checks: {
      recordFound: true,
      digestMatches: cryptoCheck.digestMatches,
      ed25519SignatureValid: cryptoCheck.ed25519SignatureValid,
      keyTrusted: cryptoCheck.keyTrusted,
      hashChainValid,
      orderParityValid,
      qrDigestMatches,
      printedAmountMatches,
      printedSerialMatches,
    },
    reasons,
    publicSecurityInfo,
    versionHistory: orderVersions.map((v) => ({
      invoiceNumber: v.invoiceNumber,
      serialNumber: v.serialNumber,
      version: v.version,
      documentKind: v.payload.documentKind,
      issuedAt: v.payload.issuedAt,
      totalAmount: v.payload.totalAmount,
      currency: v.payload.currency,
      payloadHashPrefix: v.payloadHash.slice(0, 16),
      isActive: v.isActive,
    })),
  };
}

export function listAdminInvoicesSummary(): {
  records: SignedInvoiceRecord[];
  auditEvents: InvoiceAuditEvent[];
  publicSecurityInfo: ReturnType<typeof getPublicSecurityInfo>;
} {
  return {
    records: invoiceDb.records.slice(0, 500),
    auditEvents: invoiceDb.auditEvents.slice(0, 200),
    publicSecurityInfo: getPublicSecurityInfo(),
  };
}

/**
 * Isolated internal helper strictly for automated adversarial tamper/forgery verification tests.
 */
export function __unsafeMutateInvoiceRecordForTestOnly(
  invoiceNumber: string,
  mutator: (record: SignedInvoiceRecord) => void
): boolean {
  const rec = invoiceDb.records.find((r) => r.invoiceNumber === invoiceNumber);
  if (!rec) return false;
  mutator(rec);
  return true;
}

export function __unsafeGetRawInvoiceRecordForTestOnly(
  invoiceNumber: string
): SignedInvoiceRecord | undefined {
  return invoiceDb.records.find((r) => r.invoiceNumber === invoiceNumber);
}
