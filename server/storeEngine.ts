import fs from 'fs';
import {
  atomicWriteJsonSync,
  type CloudDocumentStatus,
  getDataFilePath,
  isCloudPersistenceEnabled,
  isEphemeralCloudRuntime,
  loadCloudJsonWithMeta,
  savePersistentJson,
} from './cloudPersistence';
import {
  isMediaSafeUrl,
  quarantineSuspiciousItem,
} from './securityEngine';
import {
  deleteStoredProductImageByUrl,
  extractManagedMediaDescriptor,
} from './mediaStorage';
import {
  getPaymentRecoverySnapshot,
  hardRemoveCatalogProduct,
  registerStoreProductBridge,
} from './paymentEngine';
import { removePublicAnnouncementsForProduct } from './notificationEngine';
import { normalizeProductImageUrl } from '../src/lib/imageUrl';
import { normalizeTunisianPhone } from '../src/data/governorates';
import {
  INITIAL_OWNER_SETTINGS,
  INITIAL_SITE_SETTINGS,
} from '../src/data/initialData';
import { sanitizeHomepageSections } from '../src/data/homepageSections';
import type {
  CategoryItem,
  Company,
  ContactInquiry,
  DeliveryBy,
  HomepageSectionConfig,
  Language,
  NavigationItemConfig,
  OwnerSettings,
  Product,
  ProductAvailabilityStatus,
  ProductCondition,
  PromoBanner,
  SellerType,
  SiteConfigRevision,
  SiteSettings,
} from '../src/types/index';

const STORE_DATA_FILE = getDataFilePath('store_state.json');
const CLOUD_STORE_KEY = 'echox:storefront_state';

const DEFAULT_CATEGORIES: CategoryItem[] = [];
const DEFAULT_BANNERS: PromoBanner[] = [];
const DEFAULT_INQUIRIES: ContactInquiry[] = [];

export interface StorefrontDatabase {
  products: Product[];
  companies: Company[];
  categories: CategoryItem[];
  banners: PromoBanner[];
  homepageSections?: HomepageSectionConfig[];
  siteSettings: SiteSettings;
  ownerSettings: OwnerSettings;
  inquiries: ContactInquiry[];
  updatedAt: string;
}

function createInitialStoreState(): StorefrontDatabase {
  return {
    products: [],
    companies: [],
    categories: DEFAULT_CATEGORIES,
    banners: DEFAULT_BANNERS,
    siteSettings: INITIAL_SITE_SETTINGS,
    ownerSettings: INITIAL_OWNER_SETTINGS,
    inquiries: DEFAULT_INQUIRIES,
    updatedAt: new Date(0).toISOString(),
  };
}

function mergeMultilingual(
  base: { ar: string; fr: string; en: string } | undefined,
  patch?: Partial<{ ar: string; fr: string; en: string }>
): { ar: string; fr: string; en: string } {
  return {
    ar: patch?.ar ?? base?.ar ?? '',
    fr: patch?.fr ?? base?.fr ?? '',
    en: patch?.en ?? base?.en ?? '',
  };
}

function mergeLegalProfile(
  base: SiteSettings['legalProfile'] | undefined,
  patch?: Partial<NonNullable<SiteSettings['legalProfile']>>
): NonNullable<SiteSettings['legalProfile']> {
  const def = INITIAL_SITE_SETTINGS.legalProfile!;
  const cleanStr = (val: unknown, fallback: string, maxLen = 160) =>
    typeof val === 'string' ? val.trim().slice(0, maxLen) : fallback;
  const rawRetraction = patch?.retractionDays;
  const retractionDays =
    typeof rawRetraction === 'number' && Number.isFinite(rawRetraction) && rawRetraction >= 1 && rawRetraction <= 90
      ? Math.round(rawRetraction)
      : base?.retractionDays ?? def.retractionDays;

  return {
    legalForm: cleanStr(patch?.legalForm, base?.legalForm ?? def.legalForm, 120),
    rneNumber: cleanStr(patch?.rneNumber, base?.rneNumber ?? def.rneNumber, 80),
    taxId: cleanStr(patch?.taxId, base?.taxId ?? def.taxId, 80),
    shareCapital: cleanStr(patch?.shareCapital, base?.shareCapital ?? def.shareCapital, 80),
    publicationDirector: cleanStr(patch?.publicationDirector, base?.publicationDirector ?? def.publicationDirector, 140),
    dpoEmail: cleanStr(patch?.dpoEmail, base?.dpoEmail ?? def.dpoEmail, 140),
    dpoPhone: cleanStr(patch?.dpoPhone, base?.dpoPhone ?? def.dpoPhone, 40),
    hostingProvider: cleanStr(patch?.hostingProvider, base?.hostingProvider ?? def.hostingProvider, 160),
    hostingAddress: cleanStr(patch?.hostingAddress, base?.hostingAddress ?? def.hostingAddress, 220),
    policyVersion: cleanStr(patch?.policyVersion, base?.policyVersion ?? def.policyVersion, 32) || def.policyVersion,
    effectiveDate: cleanStr(patch?.effectiveDate, base?.effectiveDate ?? def.effectiveDate, 20) || def.effectiveDate,
    retractionDays,
    mediationContact: cleanStr(patch?.mediationContact, base?.mediationContact ?? def.mediationContact, 180),
    customLegalNotice: mergeMultilingual(
      base?.customLegalNotice ?? def.customLegalNotice,
      patch?.customLegalNotice
    ),
  };
}

function mergeStoreState(raw: Partial<StorefrontDatabase>): StorefrontDatabase {
  const def = createInitialStoreState();
  return {
    products: Array.isArray(raw.products) ? raw.products : [],
    companies: Array.isArray(raw.companies) ? raw.companies : [],
    categories: Array.isArray(raw.categories) ? raw.categories : [],
    banners: Array.isArray(raw.banners) ? raw.banners : [],
    ...(Array.isArray(raw.homepageSections)
      ? { homepageSections: sanitizeHomepageSections(raw.homepageSections) }
      : {}),
    siteSettings: {
      ...def.siteSettings,
      ...(raw.siteSettings || {}),
      slogan: mergeMultilingual(def.siteSettings.slogan, raw.siteSettings?.slogan),
      description: mergeMultilingual(def.siteSettings.description, raw.siteSettings?.description),
      addressMultilingual: mergeMultilingual(
        def.siteSettings.addressMultilingual,
        raw.siteSettings?.addressMultilingual
      ),
      workingHours: mergeMultilingual(def.siteSettings.workingHours, raw.siteSettings?.workingHours),
      announcementText: mergeMultilingual(
        def.siteSettings.announcementText,
        raw.siteSettings?.announcementText
      ),
      deliveryTimeEstimate: mergeMultilingual(
        def.siteSettings.deliveryTimeEstimate,
        raw.siteSettings?.deliveryTimeEstimate
      ),
      legalProfile: mergeLegalProfile(def.siteSettings.legalProfile, raw.siteSettings?.legalProfile),
    },
    ownerSettings: {
      ...def.ownerSettings,
      ...(raw.ownerSettings || {}),
      bio: mergeMultilingual(def.ownerSettings.bio, raw.ownerSettings?.bio),
    },
    inquiries: Array.isArray(raw.inquiries) ? raw.inquiries : [],
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : new Date(0).toISOString(),
  };
}

function loadStoreState(): StorefrontDatabase {
  if (isCloudPersistenceEnabled()) {
    return createInitialStoreState();
  }
  try {
    if (fs.existsSync(STORE_DATA_FILE)) {
      const raw = JSON.parse(fs.readFileSync(STORE_DATA_FILE, 'utf-8'));
      return mergeStoreState(raw);
    }
  } catch (err) {
    console.warn('[StoreEngine] Notice loading store state, returning empty state:', err);
  }
  return createInitialStoreState();
}

let lastStoreCloudUpdateTime: string | undefined;
let lastStoreCloudExists: boolean | undefined;

async function persistStoreState(state: StorefrontDatabase) {
  const res = await savePersistentJson(CLOUD_STORE_KEY, STORE_DATA_FILE, state, {
    ...(lastStoreCloudUpdateTime ? { expectedUpdateTime: lastStoreCloudUpdateTime } : {}),
    ...(!lastStoreCloudUpdateTime && lastStoreCloudExists === false ? { expectedExists: false } : {}),
  });
  if (res.ok) {
    if (res.updateTime) {
      lastStoreCloudUpdateTime = res.updateTime;
    }
    lastStoreCloudExists = true;
  } else if (res.conflict) {
    await syncStoreStateIfStale(true).catch(() => null);
  }
  return res;
}

async function ensureCloudHydratedForMutation(): Promise<{ ok: boolean; error?: string }> {
  if (!isCloudPersistenceEnabled()) return { ok: true };
  const syncRes = await syncStoreStateIfStale(true).catch((err) => ({
    ok: false,
    error: (err as Error)?.message || 'Cloud sync failed',
  }));
  if (!syncRes.ok) {
    return {
      ok: false,
      error:
        syncRes.error ||
        'تعذر التحقق من أحدث نسخة محفوظة في قاعدة البيانات؛ تم إيقاف التعديل لمنع استبدال البيانات الحقيقية.',
    };
  }
  return { ok: true };
}

async function verifyPersistedStoreStateReadBack(
  expectedUpdatedAt: string
): Promise<{ ok: boolean; error?: string }> {
  if (isCloudPersistenceEnabled()) {
    const readBack = await loadCloudJsonWithMeta<Partial<StorefrontDatabase>>(CLOUD_STORE_KEY).catch(
      (err) => ({
        ok: false as const,
        data: null,
        error: (err as Error)?.message || 'Cloud read-back failed',
      })
    );
    if (readBack.ok === false || !readBack.data || readBack.data.updatedAt !== expectedUpdatedAt) {
      return {
        ok: false,
        error:
          readBack.error ||
          'تعذر تأكيد قراءة البيانات المحفوظة مجدداً من قاعدة البيانات السحابية.',
      };
    }
    if ('updateTime' in readBack && readBack.updateTime) {
      lastStoreCloudUpdateTime = readBack.updateTime;
      lastStoreCloudExists = true;
    }
    return { ok: true };
  }
  try {
    if (!fs.existsSync(STORE_DATA_FILE)) {
      return { ok: false, error: 'ملف التخزين غير موجود بعد الحفظ.' };
    }
    const raw = JSON.parse(fs.readFileSync(STORE_DATA_FILE, 'utf-8')) as Partial<StorefrontDatabase>;
    if (!raw || raw.updatedAt !== expectedUpdatedAt) {
      return { ok: false, error: 'تعذر مطابقة النسخة المقروءة من القرص بعد الحفظ.' };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error)?.message || 'فشل التحقق من الحفظ على القرص.' };
  }
}

let storeDb: StorefrontDatabase = loadStoreState();
let lastStoreCloudSyncAt = 0;
let storeCloudHydrated = false;
let storeCloudDocStatus: CloudDocumentStatus = 'uncheckable';

export function getStoreCloudDocStatus(): CloudDocumentStatus {
  if (!isCloudPersistenceEnabled()) return 'uncheckable';
  return storeCloudDocStatus;
}

let storeWriteQueue: Promise<void> = Promise.resolve();

function withStoreMutationLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = storeWriteQueue.then(fn, fn);
  storeWriteQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export function getStoreProductsSnapshot(): Product[] {
  return storeDb.products.map((p) => ({ ...p }));
}

export async function adjustStoreProductsStockBatch(
  adjustments: Array<{ productId: string; delta: number }>
): Promise<{ ok: boolean; error?: string }> {
  if (!Array.isArray(adjustments) || adjustments.length === 0) {
    return { ok: true };
  }
  return withStoreMutationLock(async () => {
    const hydrated = await ensureCloudHydratedForMutation();
    if (!hydrated.ok) {
      return { ok: false, error: hydrated.error };
    }
    const prev = storeDb;
    const adjMap = new Map<string, number>();
    for (const adj of adjustments) {
      if (!adj?.productId || !Number.isFinite(adj.delta)) continue;
      adjMap.set(adj.productId, (adjMap.get(adj.productId) || 0) + Math.trunc(adj.delta));
    }
    if (adjMap.size === 0) return { ok: true };

    const updatedProducts = storeDb.products.map((prod) => {
      const delta = adjMap.get(prod.id);
      if (!delta) return prod;
      const curStock = typeof prod.stock === 'number' && Number.isFinite(prod.stock) ? Math.max(0, Math.floor(prod.stock)) : 0;
      const nextStock = Math.max(0, curStock + delta);
      return {
        ...prod,
        stock: nextStock,
      };
    });

    const next: StorefrontDatabase = {
      ...storeDb,
      products: updatedProducts,
      updatedAt: new Date().toISOString(),
    };
    const persisted = await persistStoreState(next);
    if (!persisted.ok) {
      storeDb = prev;
      return { ok: false, error: persisted.error || 'تعذر مزامنة المخزون مع المتجر.' };
    }
    storeDb = next;
    lastStoreCloudSyncAt = Date.now();
    return { ok: true };
  });
}

let bridgeInitialized = false;
export function initStorePaymentBridge(): void {
  if (bridgeInitialized) return;
  bridgeInitialized = true;
  registerStoreProductBridge({
    getProducts: () => getStoreProductsSnapshot(),
    adjustStockBatch: adjustStoreProductsStockBatch,
  });
}

function resolveMetaDocStatus<T>(meta: {
  ok?: boolean;
  exists?: boolean;
  docStatus?: CloudDocumentStatus;
  data: T | null;
}): CloudDocumentStatus {
  if (meta.ok === false || meta.docStatus === 'uncheckable') return 'uncheckable';
  if (meta.docStatus === 'confirmed_missing' || meta.exists === false) return 'confirmed_missing';
  if (meta.exists === true) {
    return meta.data && typeof meta.data === 'object' ? 'readable' : 'exists_unreadable';
  }
  return 'uncheckable';
}

export async function hydrateStoreStateFromCloud(): Promise<void> {
  if (!isCloudPersistenceEnabled()) {
    storeCloudDocStatus = 'uncheckable';
    return;
  }
  const meta = await loadCloudJsonWithMeta<Partial<StorefrontDatabase>>(CLOUD_STORE_KEY);
  storeCloudDocStatus = resolveMetaDocStatus(meta);
  if (meta.ok === false) {
    console.warn('[StoreEngine] Cloud hydrate failed (preserving memory state, never overwriting Firestore):', meta.error);
    return;
  }
  lastStoreCloudSyncAt = Date.now();
  storeCloudHydrated = true;
  lastStoreCloudUpdateTime = meta.updateTime;
  lastStoreCloudExists = meta.exists;
  if (meta.data && typeof meta.data === 'object') {
    storeDb = mergeStoreState(meta.data);
  } else {
    // Firestore document does not exist yet — return empty store state and NEVER seed/overwrite Firestore.
    storeDb = createInitialStoreState();
  }
}

export async function syncStoreStateIfStale(
  force = false,
  maxAgeMs = 2500
): Promise<{ ok: boolean; error?: string }> {
  if (!isCloudPersistenceEnabled()) {
    storeCloudDocStatus = 'uncheckable';
    if (isEphemeralCloudRuntime()) {
      return {
        ok: false,
        error: 'تعذر الاتصال بقاعدة بيانات Firestore على الخادم السحابي (بيانات الاعتماد غير متوفرة حالياً).',
      };
    }
    return { ok: true };
  }
  if (!force && storeCloudHydrated && Date.now() - lastStoreCloudSyncAt < maxAgeMs) {
    return { ok: true };
  }
  const meta = await loadCloudJsonWithMeta<Partial<StorefrontDatabase>>(CLOUD_STORE_KEY);
  storeCloudDocStatus = resolveMetaDocStatus(meta);
  if (meta.ok === false) {
    return { ok: storeCloudHydrated, error: meta.error || 'Firestore read failed' };
  }
  lastStoreCloudSyncAt = Date.now();
  storeCloudHydrated = true;
  lastStoreCloudUpdateTime = meta.updateTime;
  lastStoreCloudExists = meta.exists;
  if (meta.data && typeof meta.data === 'object') {
    storeDb = mergeStoreState(meta.data);
  } else if (meta.exists === false) {
    storeDb = createInitialStoreState();
  }
  return { ok: true };
}

const VALID_SELLER_TYPES = new Set<SellerType>(['niapolor', 'citizen', 'store', 'company', 'distributor']);
const VALID_PRODUCT_CONDITIONS = new Set<ProductCondition>(['new', 'used']);
const VALID_AVAILABILITY_STATUSES = new Set<ProductAvailabilityStatus>([
  'available',
  'out_of_stock',
  'needs_confirmation',
]);

export function resolveSellerInfo(
  product: Product,
  siteSettings: Partial<SiteSettings> = storeDb.siteSettings
): Product {
  const isPhonePublic = typeof product.isPhonePublic === 'boolean' ? product.isPhonePublic : false;
  const rawSellerPhone = typeof product.sellerPhone === 'string' ? product.sellerPhone.trim().slice(0, 40) : '';
  const rawSellerAddress =
    typeof product.sellerAddress === 'string' ? product.sellerAddress.trim().slice(0, 240) : '';
  const rawSellerName =
    typeof product.sellerName === 'string' ? product.sellerName.trim().slice(0, 140) : '';
  const rawSellerGov =
    typeof product.sellerGovernorate === 'string' ? product.sellerGovernorate.trim().slice(0, 60) : '';

  const isNiapolor = product.sellerType === 'niapolor';
  const isPhoneEmpty = rawSellerPhone.length === 0;

  if (isNiapolor || isPhoneEmpty) {
    const rawOfficialPhone =
      (typeof siteSettings?.supportPhone === 'string' ? siteSettings.supportPhone.trim() : '') ||
      (typeof siteSettings?.whatsappPhone === 'string' ? siteSettings.whatsappPhone.trim() : '');
    const officialPhoneNorm = rawOfficialPhone ? normalizeTunisianPhone(rawOfficialPhone) : null;
    const officialPhone = rawOfficialPhone
      ? (officialPhoneNorm?.valid ? officialPhoneNorm.normalized : rawOfficialPhone).slice(0, 40)
      : null;

    const officialAddress =
      (typeof siteSettings?.addressMultilingual?.ar === 'string' ? siteSettings.addressMultilingual.ar.trim() : '') ||
      (typeof siteSettings?.address === 'string' ? siteSettings.address.trim() : '') ||
      (typeof siteSettings?.addressMultilingual?.fr === 'string' ? siteSettings.addressMultilingual.fr.trim() : '') ||
      (typeof siteSettings?.addressMultilingual?.en === 'string' ? siteSettings.addressMultilingual.en.trim() : '');

    const officialGov =
      typeof siteSettings?.governorate === 'string' ? siteSettings.governorate.trim().slice(0, 60) : '';
    const officialStoreName =
      (typeof siteSettings?.storeName === 'string' ? siteSettings.storeName.trim() : '') || 'NIAPOLOR';

    const next: Product = {
      ...product,
      sellerPhone: officialPhone,
      isPhonePublic,
    };

    const resolvedAddress = (officialAddress || rawSellerAddress).slice(0, 240);
    if (resolvedAddress) {
      next.sellerAddress = resolvedAddress;
    } else {
      delete next.sellerAddress;
    }

    if (isNiapolor) {
      next.sellerName = rawSellerName || officialStoreName.slice(0, 140);
      const resolvedGov = rawSellerGov || officialGov || product.governorate;
      if (resolvedGov) next.sellerGovernorate = resolvedGov;
    }

    return next;
  }

  const phoneNorm = normalizeTunisianPhone(rawSellerPhone);
  return {
    ...product,
    sellerPhone: phoneNorm.valid ? phoneNorm.normalized : rawSellerPhone,
    isPhonePublic,
  };
}

export function resolveCompanyInfo(
  company: Company,
  siteSettings: Partial<SiteSettings> = storeDb.siteSettings
): Company {
  const isPhonePublic = typeof company.isPhonePublic === 'boolean' ? company.isPhonePublic : false;
  const rawPhone = typeof company.phone === 'string' ? company.phone.trim().slice(0, 40) : '';
  const rawAddress = typeof company.address === 'string' ? company.address.trim().slice(0, 240) : '';
  const rawName = typeof company.name === 'string' ? company.name.trim().slice(0, 140) : '';
  const rawGov = typeof company.governorate === 'string' ? company.governorate.trim().slice(0, 60) : '';

  const isNiapolor = company.sellerType === 'niapolor';
  const isPhoneEmpty = rawPhone.length === 0;

  if (isNiapolor || isPhoneEmpty) {
    const rawOfficialPhone =
      (typeof siteSettings?.supportPhone === 'string' ? siteSettings.supportPhone.trim() : '') ||
      (typeof siteSettings?.whatsappPhone === 'string' ? siteSettings.whatsappPhone.trim() : '');
    const officialPhoneNorm = rawOfficialPhone ? normalizeTunisianPhone(rawOfficialPhone) : null;
    const officialPhone = rawOfficialPhone
      ? (officialPhoneNorm?.valid ? officialPhoneNorm.normalized : rawOfficialPhone).slice(0, 40)
      : '';

    const officialAddress =
      (typeof siteSettings?.addressMultilingual?.ar === 'string' ? siteSettings.addressMultilingual.ar.trim() : '') ||
      (typeof siteSettings?.address === 'string' ? siteSettings.address.trim() : '') ||
      (typeof siteSettings?.addressMultilingual?.fr === 'string' ? siteSettings.addressMultilingual.fr.trim() : '') ||
      (typeof siteSettings?.addressMultilingual?.en === 'string' ? siteSettings.addressMultilingual.en.trim() : '');

    const officialGov =
      typeof siteSettings?.governorate === 'string' ? siteSettings.governorate.trim().slice(0, 60) : '';
    const officialStoreName =
      (typeof siteSettings?.storeName === 'string' ? siteSettings.storeName.trim() : '') || 'NIAPOLOR';

    const resolvedAddress = isNiapolor
      ? (officialAddress || rawAddress).slice(0, 240)
      : (rawAddress || officialAddress).slice(0, 240);

    return {
      ...company,
      name: isNiapolor ? rawName || officialStoreName.slice(0, 140) : rawName || company.name,
      governorate: isNiapolor ? rawGov || officialGov || 'tunis' : rawGov || 'tunis',
      phone: officialPhone,
      address: resolvedAddress,
      isPhonePublic,
    };
  }

  const phoneNorm = normalizeTunisianPhone(rawPhone);
  return {
    ...company,
    phone: phoneNorm.valid ? phoneNorm.normalized : rawPhone,
    address: rawAddress,
    isPhonePublic,
  };
}

function applyCompanyInfoToProduct(prod: Product, company: Company): Product {
  const next: Product = {
    ...prod,
    companyName: company.name || prod.companyName,
    governorate: company.governorate || prod.governorate || 'tunis',
    sellerGovernorate: company.governorate || prod.sellerGovernorate || prod.governorate,
    sellerName: company.name || prod.sellerName,
    sellerPhone: company.phone || null,
    isPhonePublic: typeof company.isPhonePublic === 'boolean' ? company.isPhonePublic : false,
  };
  if (company.sellerType) next.sellerType = company.sellerType;
  else delete next.sellerType;
  if (company.delegation) next.delegation = company.delegation;
  else delete next.delegation;
  if (company.address) next.sellerAddress = company.address;
  if (company.deliveryBy) next.deliveryBy = company.deliveryBy;
  else delete next.deliveryBy;
  if (typeof company.deliveryCost === 'number') next.deliveryCost = company.deliveryCost;
  else delete next.deliveryCost;
  return next;
}

export function sanitizeProductForPublic(product: Product): Product {
  const { sellerPhone, sellerAddress: _omitSellerAddress, ...rest } = product;
  if (product.isPhonePublic === true && sellerPhone) {
    return {
      ...rest,
      sellerPhone,
    };
  }
  return rest;
}

export function sanitizeCompanyForPublic(company: Company): Company {
  if (company.isPhonePublic === false && company.sellerType !== 'niapolor') {
    return {
      ...company,
      phone: '',
      ...(company.sellerType === 'citizen' ? { address: '' } : {}),
    };
  }
  return company;
}

export function getPublicStoreState() {
  const { configHistory: _omitHistory, ...publicSiteSettings } = storeDb.siteSettings || ({} as SiteSettings);
  return {
    products: storeDb.products
      .filter((p) => p.sellerApprovalStatus !== 'pending_review' && p.sellerApprovalStatus !== 'rejected')
      .map(sanitizeProductForPublic),
    companies: storeDb.companies.map(sanitizeCompanyForPublic),
    categories: storeDb.categories,
    banners: storeDb.banners,
    ...(Array.isArray(storeDb.homepageSections) ? { homepageSections: storeDb.homepageSections } : {}),
    siteSettings: publicSiteSettings,
    updatedAt: storeDb.updatedAt,
  };
}

export function getAdminStoreState() {
  return {
    products: storeDb.products,
    companies: storeDb.companies,
    categories: storeDb.categories,
    banners: storeDb.banners,
    ...(Array.isArray(storeDb.homepageSections) ? { homepageSections: storeDb.homepageSections } : {}),
    siteSettings: storeDb.siteSettings,
    updatedAt: storeDb.updatedAt,
    ownerSettings: storeDb.ownerSettings,
    inquiries: storeDb.inquiries,
  };
}

export function getStoreLegalPolicyMeta(): { policyVersion: string; effectiveDate: string } {
  const lp = storeDb.siteSettings?.legalProfile;
  return {
    policyVersion: lp?.policyVersion?.trim() || '2026.1',
    effectiveDate: lp?.effectiveDate?.trim() || '2026-01-01',
  };
}

function validateStorePatchSecurity(
  patch: Partial<StorefrontDatabase>,
  actorIp: string
): { ok: boolean; error?: string; quarantined?: boolean } {
  if (Array.isArray(patch.products)) {
    for (let i = 0; i < patch.products.length; i++) {
      const p = patch.products[i];
      if (!p || typeof p.id !== 'string' || !p.id.trim()) {
        return { ok: false, error: `معرف المنتج رقم ${i + 1} غير صالح.` };
      }
      if (typeof p.price !== 'number' || !Number.isFinite(p.price) || p.price < 0) {
        return { ok: false, error: `سعر المنتج (${p.id}) غير صالح.` };
      }
      if (p.stock !== undefined && (typeof p.stock !== 'number' || !Number.isFinite(p.stock) || p.stock < 0)) {
        return { ok: false, error: `كمية المخزون للمنتج (${p.id}) غير صالحة.` };
      }
      const normalizedImages: string[] = [];
      for (const rawImg of p.images || []) {
        const trimmed = typeof rawImg === 'string' ? rawImg.trim() : rawImg;
        const norm = typeof trimmed === 'string' ? normalizeProductImageUrl(trimmed) : null;
        const candidate =
          norm && norm.url && (!norm.issue || norm.issue === 'http_insecure')
            ? norm.url
            : trimmed;
        if (!isMediaSafeUrl(candidate)) {
          quarantineSuspiciousItem({
            source: 'admin_store_product_media',
            reason: `Blocked unsafe media URI in product ${p.id}`,
            severity: 'critical',
            actorIp,
            mimeDeclared: String(rawImg).slice(0, 40),
            payloadPreview: String(rawImg).slice(0, 100),
          });
          return {
            ok: false,
            quarantined: true,
            error: `تم رفض وعزل رابط صورة غير آمن في المنتج (${p.id}) حفاظاً على سلامة المتجر.`,
          };
        }
        if (typeof candidate === 'string' && candidate) {
          normalizedImages.push(candidate);
        }
      }
      p.images = normalizedImages;

      if (p.sellerType !== undefined && !VALID_SELLER_TYPES.has(p.sellerType)) {
        return { ok: false, error: `نوع البائع للمنتج (${p.id}) غير صالح.` };
      }
      if (p.productCondition !== undefined && !VALID_PRODUCT_CONDITIONS.has(p.productCondition)) {
        return { ok: false, error: `حالة المنتج (${p.id}) غير صالحة.` };
      }
      if (p.availabilityStatus !== undefined && !VALID_AVAILABILITY_STATUSES.has(p.availabilityStatus)) {
        return { ok: false, error: `حالة توفر المنتج (${p.id}) غير صالحة.` };
      }
      if (
        p.deliveryCost !== undefined &&
        (typeof p.deliveryCost !== 'number' || !Number.isFinite(p.deliveryCost) || p.deliveryCost < 0)
      ) {
        return { ok: false, error: `تكلفة التوصيل للمنتج (${p.id}) غير صالحة.` };
      }
      if (p.sellerPhone !== undefined && p.sellerPhone !== null && typeof p.sellerPhone !== 'string') {
        return { ok: false, error: `رقم هاتف البائع للمنتج (${p.id}) غير صالح.` };
      }
      const optStringFields = [
        p.sellerName,
        p.governorate,
        p.sellerGovernorate,
        p.delegation,
        p.sellerAddress,
        p.deliveryBy,
        p.deliveryTime,
      ];
      for (const strField of optStringFields) {
        if (strField !== undefined && typeof strField !== 'string') {
          return { ok: false, error: `أحد الحقول النصية للبائع في المنتج (${p.id}) غير صالح.` };
        }
      }
      const optBoolFields = [
        p.isPhonePublic,
        p.isApprovedBySeller,
        p.isNegotiable,
        p.needsConfirmation,
        p.deliveryAvailable,
        p.pickupAvailable,
      ];
      for (const boolField of optBoolFields) {
        if (boolField !== undefined && typeof boolField !== 'boolean') {
          return { ok: false, error: `أحد الحقول المنطقية للبائع في المنتج (${p.id}) غير صالح.` };
        }
      }
    }
  }

  if (Array.isArray(patch.companies)) {
    for (let i = 0; i < patch.companies.length; i++) {
      const c = patch.companies[i];
      if (!c || typeof c.id !== 'string' || !c.id.trim() || typeof c.name !== 'string') {
        return { ok: false, error: `بيانات الشركة رقم ${i + 1} غير صالحة.` };
      }
      if (c.sellerType !== undefined && !VALID_SELLER_TYPES.has(c.sellerType)) {
        return { ok: false, error: `نوع الشريك (${c.id}) غير صالح.` };
      }
      if (c.phone !== undefined && c.phone !== null && typeof c.phone !== 'string') {
        return { ok: false, error: `رقم هاتف الشريك (${c.id}) غير صالح.` };
      }
      if (c.isPhonePublic !== undefined && typeof c.isPhonePublic !== 'boolean') {
        return { ok: false, error: `خيار إظهار هاتف الشريك (${c.id}) غير صالح.` };
      }
      if (
        c.deliveryCost !== undefined &&
        (typeof c.deliveryCost !== 'number' || !Number.isFinite(c.deliveryCost) || c.deliveryCost < 0)
      ) {
        return { ok: false, error: `تكلفة توصيل الشريك (${c.id}) غير صالحة.` };
      }
      for (const strField of [c.governorate, c.delegation, c.address, c.deliveryBy]) {
        if (strField !== undefined && typeof strField !== 'string') {
          return { ok: false, error: `أحد الحقول النصية للشريك (${c.id}) غير صالح.` };
        }
      }
      if (c.logo && !isMediaSafeUrl(c.logo)) {
        quarantineSuspiciousItem({
          source: 'admin_store_company_logo',
          reason: `Blocked unsafe logo URI in company ${c.id}`,
          severity: 'critical',
          actorIp,
          mimeDeclared: String(c.logo).slice(0, 40),
          payloadPreview: String(c.logo).slice(0, 100),
        });
        return {
          ok: false,
          quarantined: true,
          error: `تم رفض وعزل شعار غير آمن للشركة (${c.id}) حفاظاً على سلامة المتجر.`,
        };
      }
    }
  }

  if (Array.isArray(patch.categories)) {
    for (let i = 0; i < patch.categories.length; i++) {
      const cat = patch.categories[i];
      if (!cat || typeof cat.id !== 'string' || !cat.id.trim() || typeof cat.label !== 'string' || !cat.label.trim()) {
        return { ok: false, error: `بيانات التصنيف رقم ${i + 1} غير صالحة.` };
      }
      if (typeof cat.imageUrl === 'string' && cat.imageUrl.trim()) {
        const rawUrl = cat.imageUrl.trim();
        const norm = normalizeProductImageUrl(rawUrl);
        if (norm.issue === 'cloud_share_link') {
          return {
            ok: false,
            error: norm.reason || `رابط صورة التصنيف (${cat.label}) ليس رابط صورة مباشر.`,
          };
        }
        const candidate = !norm.issue && norm.url ? norm.url : rawUrl;
        if (!isMediaSafeUrl(candidate)) {
          quarantineSuspiciousItem({
            source: 'admin_store_category_image',
            reason: `Blocked unsafe image URI in category ${cat.id}`,
            severity: 'critical',
            actorIp,
            mimeDeclared: rawUrl.slice(0, 40),
            payloadPreview: rawUrl.slice(0, 100),
          });
          return {
            ok: false,
            quarantined: true,
            error: `تم رفض وعزل رابط صورة غير آمن في التصنيف (${cat.id}) حفاظاً على سلامة المتجر.`,
          };
        }
        cat.imageUrl = candidate;
      } else if (cat.imageUrl !== undefined) {
        delete cat.imageUrl;
      }
    }
  }

  if (Array.isArray(patch.banners)) {
    for (let i = 0; i < patch.banners.length; i++) {
      const b = patch.banners[i];
      if (!b || typeof b.id !== 'string' || !b.id.trim() || typeof b.title !== 'string') {
        return { ok: false, error: `بيانات البانر رقم ${i + 1} غير صالحة.` };
      }
    }
  }

  if (patch.siteSettings && typeof patch.siteSettings === 'object') {
    const logoUrl = typeof patch.siteSettings.logoUrl === 'string' ? patch.siteSettings.logoUrl.trim() : '';
    if (logoUrl && !isMediaSafeUrl(logoUrl)) {
      return { ok: false, quarantined: true, error: 'رابط شعار المتجر غير آمن.' };
    }
    const ogImg = typeof patch.siteSettings.seo?.ogImageUrl === 'string' ? patch.siteSettings.seo.ogImageUrl.trim() : '';
    if (ogImg && !isMediaSafeUrl(ogImg)) {
      return { ok: false, quarantined: true, error: 'رابط صورة Open Graph غير آمن.' };
    }
  }

  return { ok: true };
}

export async function updateAdminStoreState(
  patch: Partial<StorefrontDatabase>,
  actorIp = '127.0.0.1'
): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  quarantined?: boolean;
  verifiedPersisted?: boolean;
  state: ReturnType<typeof getAdminStoreState>;
}> {
  return withStoreMutationLock(async () => {
  const hydrated = await ensureCloudHydratedForMutation();
  if (!hydrated.ok) {
    return {
      ok: false,
      statusCode: 503,
      error: hydrated.error,
      state: getAdminStoreState(),
    };
  }
  if (!patch || typeof patch !== 'object') {
    return { ok: false, statusCode: 400, error: 'بيانات غير صالحة.', state: getAdminStoreState() };
  }

  const secCheck = validateStorePatchSecurity(patch, actorIp);
  if (!secCheck.ok) {
    return {
      ok: false,
      statusCode: 400,
      error: secCheck.error,
      quarantined: secCheck.quarantined,
      state: getAdminStoreState(),
    };
  }

  const prev = storeDb;
  const next: StorefrontDatabase = {
    ...storeDb,
    updatedAt: new Date().toISOString(),
  };

  if (Array.isArray(patch.products)) {
    next.products = patch.products.map((p) => {
      const cleanGov =
        typeof p.governorate === 'string' && p.governorate.trim()
          ? p.governorate.trim().slice(0, 60)
          : 'tunis';
      const cleanSellerGov =
        typeof p.sellerGovernorate === 'string' && p.sellerGovernorate.trim()
          ? p.sellerGovernorate.trim().slice(0, 60)
          : undefined;
      const cleanDel =
        typeof p.delegation === 'string' && p.delegation.trim()
          ? p.delegation.trim().slice(0, 80)
          : undefined;
      const cleanSellerName =
        typeof p.sellerName === 'string' && p.sellerName.trim()
          ? p.sellerName.trim().slice(0, 140)
          : undefined;
      const cleanSellerPhone =
        typeof p.sellerPhone === 'string' && p.sellerPhone.trim()
          ? p.sellerPhone.trim().slice(0, 40)
          : null;
      const cleanSellerAddress =
        typeof p.sellerAddress === 'string' && p.sellerAddress.trim()
          ? p.sellerAddress.trim().slice(0, 240)
          : undefined;
      const cleanDeliveryBy: DeliveryBy | undefined =
        typeof p.deliveryBy === 'string' && p.deliveryBy.trim()
          ? (p.deliveryBy.trim().slice(0, 60) as DeliveryBy)
          : undefined;
      const cleanDeliveryTime =
        typeof p.deliveryTime === 'string' && p.deliveryTime.trim()
          ? p.deliveryTime.trim().slice(0, 120)
          : undefined;
      const sellerType =
        p.sellerType && VALID_SELLER_TYPES.has(p.sellerType) ? p.sellerType : undefined;
      const productCondition =
        p.productCondition && VALID_PRODUCT_CONDITIONS.has(p.productCondition)
          ? p.productCondition
          : undefined;
      const availabilityStatus =
        p.availabilityStatus && VALID_AVAILABILITY_STATUSES.has(p.availabilityStatus)
          ? p.availabilityStatus
          : undefined;
      const deliveryCost =
        typeof p.deliveryCost === 'number' && Number.isFinite(p.deliveryCost) && p.deliveryCost >= 0
          ? Math.round(p.deliveryCost * 1000) / 1000
          : undefined;

      const normalized: Product = {
        ...p,
        governorate: cleanGov,
        sellerPhone: cleanSellerPhone,
        isPhonePublic: typeof p.isPhonePublic === 'boolean' ? p.isPhonePublic : false,
      };
      if (cleanSellerGov) normalized.sellerGovernorate = cleanSellerGov;
      else delete normalized.sellerGovernorate;

      if (cleanDel) normalized.delegation = cleanDel;
      else delete normalized.delegation;

      if (sellerType) normalized.sellerType = sellerType;
      else delete normalized.sellerType;

      if (cleanSellerName) normalized.sellerName = cleanSellerName;
      else delete normalized.sellerName;

      if (cleanSellerAddress) normalized.sellerAddress = cleanSellerAddress;
      else delete normalized.sellerAddress;

      if (typeof p.isApprovedBySeller === 'boolean') normalized.isApprovedBySeller = p.isApprovedBySeller;
      else delete normalized.isApprovedBySeller;

      if (productCondition) normalized.productCondition = productCondition;
      else delete normalized.productCondition;

      if (typeof p.isNegotiable === 'boolean') normalized.isNegotiable = p.isNegotiable;
      else delete normalized.isNegotiable;

      if (availabilityStatus) normalized.availabilityStatus = availabilityStatus;
      else delete normalized.availabilityStatus;

      if (typeof p.needsConfirmation === 'boolean') normalized.needsConfirmation = p.needsConfirmation;
      else delete normalized.needsConfirmation;

      if (cleanDeliveryBy) normalized.deliveryBy = cleanDeliveryBy;
      else delete normalized.deliveryBy;

      if (typeof p.deliveryAvailable === 'boolean') normalized.deliveryAvailable = p.deliveryAvailable;
      else delete normalized.deliveryAvailable;

      if (typeof p.pickupAvailable === 'boolean') normalized.pickupAvailable = p.pickupAvailable;
      else delete normalized.pickupAvailable;

      if (deliveryCost !== undefined) normalized.deliveryCost = deliveryCost;
      else delete normalized.deliveryCost;

      if (cleanDeliveryTime) normalized.deliveryTime = cleanDeliveryTime;
      else delete normalized.deliveryTime;

      return normalized;
    });
  }
  if (Array.isArray(patch.companies)) {
    next.companies = patch.companies.map((c) => {
      const sellerType =
        c.sellerType && VALID_SELLER_TYPES.has(c.sellerType) ? c.sellerType : undefined;
      const cleanGov =
        typeof c.governorate === 'string' && c.governorate.trim()
          ? c.governorate.trim().slice(0, 60)
          : 'tunis';
      const cleanDel =
        typeof c.delegation === 'string' && c.delegation.trim()
          ? c.delegation.trim().slice(0, 80)
          : undefined;
      const cleanDeliveryBy: DeliveryBy | undefined =
        typeof c.deliveryBy === 'string' && c.deliveryBy.trim()
          ? (c.deliveryBy.trim().slice(0, 60) as DeliveryBy)
          : undefined;
      const deliveryCost =
        typeof c.deliveryCost === 'number' && Number.isFinite(c.deliveryCost) && c.deliveryCost >= 0
          ? Math.round(c.deliveryCost * 1000) / 1000
          : undefined;
      const cleanPhone = typeof c.phone === 'string' ? c.phone.trim().slice(0, 40) : '';
      const cleanAddress = typeof c.address === 'string' ? c.address.trim().slice(0, 240) : '';

      const normalized: Company = {
        ...c,
        phone: cleanPhone,
        address: cleanAddress,
        governorate: cleanGov,
        isPhonePublic: typeof c.isPhonePublic === 'boolean' ? c.isPhonePublic : false,
      };
      if (sellerType) normalized.sellerType = sellerType;
      else delete normalized.sellerType;

      if (cleanDel) normalized.delegation = cleanDel;
      else delete normalized.delegation;

      if (cleanDeliveryBy) normalized.deliveryBy = cleanDeliveryBy;
      else delete normalized.deliveryBy;

      if (deliveryCost !== undefined) normalized.deliveryCost = deliveryCost;
      else delete normalized.deliveryCost;

      if (c.legalMetadata && typeof c.legalMetadata === 'object') {
        const lm = c.legalMetadata;
        normalized.legalMetadata = {
          ...(typeof lm.legalForm === 'string' && lm.legalForm.trim()
            ? { legalForm: lm.legalForm.trim().slice(0, 100) }
            : {}),
          ...(typeof lm.rneNumber === 'string' && lm.rneNumber.trim()
            ? { rneNumber: lm.rneNumber.trim().slice(0, 80) }
            : {}),
          ...(typeof lm.taxId === 'string' && lm.taxId.trim()
            ? { taxId: lm.taxId.trim().slice(0, 80) }
            : {}),
          ...(lm.agreementAccepted === true ? { agreementAccepted: true } : {}),
          ...(typeof lm.agreementVersion === 'string' && lm.agreementVersion.trim()
            ? { agreementVersion: lm.agreementVersion.trim().slice(0, 32) }
            : {}),
          ...(typeof lm.agreementAcceptedAt === 'string' && lm.agreementAcceptedAt.trim()
            ? { agreementAcceptedAt: lm.agreementAcceptedAt.trim().slice(0, 40) }
            : {}),
        };
      }
      return normalized;
    });
  }
  if (Array.isArray(patch.categories) && patch.categories.length > 0) {
    const seenIds = new Set<string>();
    const normalizedCats: CategoryItem[] = [];
    for (const cat of patch.categories) {
      if (!cat || typeof cat.id !== 'string' || !cat.id.trim()) continue;
      const cleanId = cat.id.trim().slice(0, 80);
      const idKey = cleanId.toLowerCase();
      if (seenIds.has(idKey)) continue;
      seenIds.add(idKey);

      const cleanImageUrl = typeof cat.imageUrl === 'string' ? cat.imageUrl.trim() : '';
      const cleanParentId =
        typeof cat.parentId === 'string' && cat.parentId.trim() && cat.parentId.trim() !== cleanId
          ? cat.parentId.trim().slice(0, 80)
          : undefined;
      const cleanLabels =
        cat.labels && typeof cat.labels === 'object'
          ? {
              ar: typeof cat.labels.ar === 'string' ? cat.labels.ar.trim().slice(0, 120) : '',
              fr: typeof cat.labels.fr === 'string' ? cat.labels.fr.trim().slice(0, 120) : '',
              en: typeof cat.labels.en === 'string' ? cat.labels.en.trim().slice(0, 120) : '',
            }
          : undefined;
      const hasAnyLabel = Boolean(cleanLabels && (cleanLabels.ar || cleanLabels.fr || cleanLabels.en));
      const cleanDescriptions =
        cat.descriptions && typeof cat.descriptions === 'object'
          ? {
              ar: typeof cat.descriptions.ar === 'string' ? cat.descriptions.ar.trim().slice(0, 260) : '',
              fr: typeof cat.descriptions.fr === 'string' ? cat.descriptions.fr.trim().slice(0, 260) : '',
              en: typeof cat.descriptions.en === 'string' ? cat.descriptions.en.trim().slice(0, 260) : '',
            }
          : undefined;
      const hasAnyDesc = Boolean(cleanDescriptions && (cleanDescriptions.ar || cleanDescriptions.fr || cleanDescriptions.en));
      const cleanOrder =
        typeof cat.order === 'number' && Number.isFinite(cat.order) ? Math.round(cat.order) : undefined;
      const cleanLabel =
        (typeof cat.label === 'string' ? cat.label.trim().slice(0, 120) : '') ||
        cleanLabels?.ar ||
        cleanLabels?.en ||
        cleanLabels?.fr ||
        cleanId;

      normalizedCats.push({
        id: cleanId,
        label: cleanLabel,
        ...(hasAnyLabel ? { labels: cleanLabels } : {}),
        ...(typeof cat.icon === 'string' && cat.icon.trim() ? { icon: cat.icon.trim().slice(0, 16) } : {}),
        ...(typeof cat.desc === 'string' && cat.desc.trim() ? { desc: cat.desc.trim().slice(0, 260) } : {}),
        ...(hasAnyDesc ? { descriptions: cleanDescriptions } : {}),
        ...(cleanImageUrl ? { imageUrl: cleanImageUrl } : {}),
        ...(cleanParentId ? { parentId: cleanParentId } : {}),
        ...(cleanOrder !== undefined ? { order: cleanOrder } : {}),
        ...(typeof cat.visible === 'boolean' ? { visible: cat.visible } : {}),
      });
    }
    if (normalizedCats.length > 0) {
      next.categories = normalizedCats;
    }
  }
  if (Array.isArray(patch.banners)) {
    next.banners = patch.banners;
  }

  const isConfigChange =
    Array.isArray(patch.homepageSections) ||
    (patch.siteSettings && typeof patch.siteSettings === 'object');

  if (isConfigChange) {
    const prevVersion =
      typeof prev.siteSettings.configVersion === 'number' && Number.isFinite(prev.siteSettings.configVersion)
        ? prev.siteSettings.configVersion
        : 1;
    const snapshot: SiteConfigRevision = {
      version: prevVersion,
      savedAt: prev.updatedAt && prev.updatedAt !== new Date(0).toISOString() ? prev.updatedAt : new Date().toISOString(),
      note: typeof (patch as any).configChangeNote === 'string'
        ? String((patch as any).configChangeNote).trim().slice(0, 120)
        : Array.isArray(patch.homepageSections)
        ? 'تحديث أقسام الرئيسية'
        : 'تحديث إعدادات الموقع',
      ...(Array.isArray(prev.homepageSections) ? { homepageSections: prev.homepageSections } : {}),
      storeStatus: prev.siteSettings.storeStatus || 'open',
      showAnnouncement: prev.siteSettings.showAnnouncement,
      announcementText: prev.siteSettings.announcementText,
      defaultLanguage: prev.siteSettings.defaultLanguage || 'ar',
      supportedLanguages: prev.siteSettings.supportedLanguages || ['ar', 'fr', 'en'],
      ...(prev.siteSettings.appearance ? { appearance: prev.siteSettings.appearance } : {}),
      ...(prev.siteSettings.navigation ? { navigation: prev.siteSettings.navigation } : {}),
      ...(prev.siteSettings.productDisplay ? { productDisplay: prev.siteSettings.productDisplay } : {}),
      ...(prev.siteSettings.customerExperience ? { customerExperience: prev.siteSettings.customerExperience } : {}),
      ...(prev.siteSettings.seo ? { seo: prev.siteSettings.seo } : {}),
    };
    const prevHistory = Array.isArray(prev.siteSettings.configHistory) ? prev.siteSettings.configHistory : [];
    next.siteSettings = {
      ...next.siteSettings,
      configVersion: prevVersion + 1,
      configHistory: [snapshot, ...prevHistory].slice(0, 5),
    };
  }

  if (Array.isArray(patch.homepageSections)) {
    next.homepageSections = sanitizeHomepageSections(patch.homepageSections);
  }

  if (patch.siteSettings && typeof patch.siteSettings === 'object') {
    const allowedLangs = new Set<Language>(['ar', 'fr', 'en']);
    const cleanSupportedLangs = Array.isArray(patch.siteSettings.supportedLanguages)
      ? Array.from(
          new Set(patch.siteSettings.supportedLanguages.filter((l): l is Language => allowedLangs.has(l)))
        )
      : next.siteSettings.supportedLanguages;
    const cleanNavList = (items: unknown): NavigationItemConfig[] | undefined => {
      if (!Array.isArray(items)) return undefined;
      return items
        .filter((it): it is NavigationItemConfig => Boolean(it && typeof it === 'object' && typeof (it as any).id === 'string' && typeof (it as any).route === 'string'))
        .slice(0, 20)
        .map((it, idx) => ({
          id: String(it.id).trim().slice(0, 60),
          route: String(it.route).trim().slice(0, 80),
          labels: mergeMultilingual(undefined, it.labels),
          enabled: it.enabled !== false,
          order: typeof it.order === 'number' && Number.isFinite(it.order) ? Math.round(it.order) : idx + 1,
        }))
        .sort((a, b) => a.order - b.order);
    };
    const cleanAccent =
      typeof patch.siteSettings.appearance?.accentColor === 'string' &&
      /^#[0-9a-fA-F]{6}$/.test(patch.siteSettings.appearance.accentColor.trim())
        ? patch.siteSettings.appearance.accentColor.trim()
        : next.siteSettings.appearance?.accentColor;

    const preservedVersion = next.siteSettings.configVersion;
    const preservedHistory = next.siteSettings.configHistory;

    next.siteSettings = {
      ...next.siteSettings,
      ...patch.siteSettings,
      logoUrl:
        typeof patch.siteSettings.logoUrl === 'string'
          ? patch.siteSettings.logoUrl.trim().slice(0, 500) || undefined
          : next.siteSettings.logoUrl,
      slogan: mergeMultilingual(next.siteSettings.slogan, patch.siteSettings.slogan),
      description: mergeMultilingual(next.siteSettings.description, patch.siteSettings.description),
      addressMultilingual: mergeMultilingual(
        next.siteSettings.addressMultilingual,
        patch.siteSettings.addressMultilingual
      ),
      workingHours: mergeMultilingual(next.siteSettings.workingHours, patch.siteSettings.workingHours),
      announcementText: mergeMultilingual(
        next.siteSettings.announcementText,
        patch.siteSettings.announcementText
      ),
      maintenanceMessage: patch.siteSettings.maintenanceMessage
        ? mergeMultilingual(next.siteSettings.maintenanceMessage, patch.siteSettings.maintenanceMessage)
        : next.siteSettings.maintenanceMessage,
      storeStatus:
        patch.siteSettings.storeStatus === 'open' ||
        patch.siteSettings.storeStatus === 'closed' ||
        patch.siteSettings.storeStatus === 'maintenance'
          ? patch.siteSettings.storeStatus
          : next.siteSettings.storeStatus || 'open',
      defaultLanguage:
        patch.siteSettings.defaultLanguage && allowedLangs.has(patch.siteSettings.defaultLanguage)
          ? patch.siteSettings.defaultLanguage
          : next.siteSettings.defaultLanguage || 'ar',
      supportedLanguages:
        cleanSupportedLangs && cleanSupportedLangs.length > 0 ? cleanSupportedLangs : ['ar', 'fr', 'en'],
      appearance: patch.siteSettings.appearance
        ? {
            ...(next.siteSettings.appearance || {}),
            ...patch.siteSettings.appearance,
            ...(cleanAccent ? { accentColor: cleanAccent } : {}),
          }
        : next.siteSettings.appearance,
      navigation: patch.siteSettings.navigation
        ? {
            ...(next.siteSettings.navigation || {}),
            ...(cleanNavList(patch.siteSettings.navigation.headerItems)
              ? { headerItems: cleanNavList(patch.siteSettings.navigation.headerItems) }
              : {}),
            ...(cleanNavList(patch.siteSettings.navigation.footerItems)
              ? { footerItems: cleanNavList(patch.siteSettings.navigation.footerItems) }
              : {}),
          }
        : next.siteSettings.navigation,
      productDisplay: patch.siteSettings.productDisplay
        ? {
            ...(next.siteSettings.productDisplay || {}),
            ...patch.siteSettings.productDisplay,
          }
        : next.siteSettings.productDisplay,
      customerExperience: patch.siteSettings.customerExperience
        ? {
            ...(next.siteSettings.customerExperience || {}),
            ...patch.siteSettings.customerExperience,
          }
        : next.siteSettings.customerExperience,
      seo: patch.siteSettings.seo
        ? {
            ...(next.siteSettings.seo || {}),
            ...(patch.siteSettings.seo.homeTitle
              ? { homeTitle: mergeMultilingual(next.siteSettings.seo?.homeTitle, patch.siteSettings.seo.homeTitle) }
              : {}),
            ...(patch.siteSettings.seo.homeDescription
              ? {
                  homeDescription: mergeMultilingual(
                    next.siteSettings.seo?.homeDescription,
                    patch.siteSettings.seo.homeDescription
                  ),
                }
              : {}),
            ...(patch.siteSettings.seo.ogTitle
              ? { ogTitle: mergeMultilingual(next.siteSettings.seo?.ogTitle, patch.siteSettings.seo.ogTitle) }
              : {}),
            ...(patch.siteSettings.seo.ogDescription
              ? {
                  ogDescription: mergeMultilingual(
                    next.siteSettings.seo?.ogDescription,
                    patch.siteSettings.seo.ogDescription
                  ),
                }
              : {}),
            ...(typeof patch.siteSettings.seo.ogImageUrl === 'string'
              ? { ogImageUrl: patch.siteSettings.seo.ogImageUrl.trim().slice(0, 500) || undefined }
              : {}),
          }
        : next.siteSettings.seo,
      deliveryTimeEstimate: mergeMultilingual(
        next.siteSettings.deliveryTimeEstimate,
        patch.siteSettings.deliveryTimeEstimate
      ),
      legalProfile: mergeLegalProfile(
        next.siteSettings.legalProfile,
        patch.siteSettings.legalProfile
      ),
      legalEntityName:
        typeof patch.siteSettings.legalEntityName === 'string'
          ? patch.siteSettings.legalEntityName.trim().slice(0, 140)
          : next.siteSettings.legalEntityName,
      commercialRegisterId:
        typeof patch.siteSettings.commercialRegisterId === 'string'
          ? patch.siteSettings.commercialRegisterId.trim().slice(0, 80)
          : next.siteSettings.commercialRegisterId,
      returnWindowDays:
        typeof patch.siteSettings.returnWindowDays === 'number' &&
        Number.isFinite(patch.siteSettings.returnWindowDays) &&
        patch.siteSettings.returnWindowDays >= 0 &&
        patch.siteSettings.returnWindowDays <= 90
          ? Math.round(patch.siteSettings.returnWindowDays)
          : next.siteSettings.returnWindowDays,
      configVersion: preservedVersion,
      configHistory: preservedHistory,
    };
  }
  if (Array.isArray(patch.companies)) {
    next.companies = next.companies.map((comp) => resolveCompanyInfo(comp, next.siteSettings));
    const companyMap = new Map(next.companies.map((c) => [c.id, c]));
    next.products = next.products.map((prod) => {
      const matched = companyMap.get(prod.companyId);
      const synced = matched ? applyCompanyInfoToProduct(prod, matched) : prod;
      return resolveSellerInfo(synced, next.siteSettings);
    });
  } else if (Array.isArray(patch.products)) {
    const companyMap = new Map(next.companies.map((c) => [c.id, c]));
    next.products = next.products.map((prod) => {
      const matched = companyMap.get(prod.companyId);
      const enriched =
        matched && !prod.sellerType && !prod.sellerGovernorate
          ? applyCompanyInfoToProduct(prod, matched)
          : prod;
      return resolveSellerInfo(enriched, next.siteSettings);
    });
  }
  if (patch.ownerSettings && typeof patch.ownerSettings === 'object') {
    if (
      typeof patch.ownerSettings.loginEmail === 'string' &&
      patch.ownerSettings.loginEmail.trim() &&
      patch.ownerSettings.loginEmail.trim().toLowerCase() !==
        (prev.ownerSettings.loginEmail || '').trim().toLowerCase()
    ) {
      return {
        ok: false,
        statusCode: 403,
        error:
          'لا يمكن تغيير البريد المعتمد لاستعادة الملكية من الجلسة الإدارية العادية؛ يتطلب ذلك تحققاً مستقلاً عبر مركز أمان المالك.',
        state: getAdminStoreState(),
      };
    }
    next.ownerSettings = {
      ...next.ownerSettings,
      ...patch.ownerSettings,
      loginEmail: prev.ownerSettings.loginEmail,
      bio: mergeMultilingual(next.ownerSettings.bio, patch.ownerSettings.bio),
    };
  }
  if (Array.isArray(patch.inquiries)) {
    next.inquiries = patch.inquiries;
  }

  const persisted = await persistStoreState(next);
  if (!persisted.ok) {
    storeDb = prev;
    return {
      ok: false,
      statusCode: persisted.conflict ? 409 : 503,
      error:
        persisted.error ||
        (persisted.conflict
          ? 'تم تحديث بيانات المتجر من خادم آخر في نفس اللحظة. يرجى إعادة المحاولة.'
          : 'تعذر تأكيد الحفظ الدائم في قاعدة البيانات.'),
      state: getAdminStoreState(),
    };
  }

  const readBack = await verifyPersistedStoreStateReadBack(next.updatedAt);
  if (!readBack.ok) {
    return {
      ok: false,
      statusCode: 503,
      error: readBack.error || 'تعذر تأكيد قراءة التحديث بعد الحفظ.',
      state: getAdminStoreState(),
    };
  }

  storeDb = next;
  lastStoreCloudSyncAt = Date.now();
  return { ok: true, verifiedPersisted: true, state: getAdminStoreState() };
  });
}

export async function updateLockedOwnerLoginEmailInStore(newEmail: string): Promise<void> {
  const hydrated = await ensureCloudHydratedForMutation();
  if (!hydrated.ok) {
    console.error('[StoreEngine] Skipping owner email store sync because cloud state failed to hydrate:', hydrated.error);
    return;
  }
  const prev = storeDb;
  const next: StorefrontDatabase = {
    ...storeDb,
    ownerSettings: {
      ...storeDb.ownerSettings,
      loginEmail: newEmail.trim().toLowerCase(),
    },
    updatedAt: new Date().toISOString(),
  };
  const persisted = await persistStoreState(next);
  if (persisted.ok) {
    storeDb = next;
    lastStoreCloudSyncAt = Date.now();
  } else {
    storeDb = prev;
  }
}

export async function addPublicProductReview(
  productId: string,
  reviewInput: {
    authorName: string;
    rating: number;
    comment: string;
    verifiedPurchase?: boolean;
    customerId?: string;
  }
): Promise<{ ok: boolean; statusCode?: number; error?: string; product?: Product }> {
  const hydrated = await ensureCloudHydratedForMutation();
  if (!hydrated.ok) {
    return { ok: false, statusCode: 503, error: hydrated.error };
  }
  const prod = storeDb.products.find((p) => p.id === productId);
  if (!prod) {
    return { ok: false, statusCode: 404, error: 'المنتج غير موجود.' };
  }
  const rating = Math.min(5, Math.max(1, Math.round(Number(reviewInput.rating) || 5)));
  const comment = String(reviewInput.comment || '').trim().slice(0, 1000);
  const authorName = String(reviewInput.authorName || '').trim().slice(0, 80) || 'زائر NIAPOLOR';

  if (/<[^>]*>|<script|<iframe|javascript:|onerror=|onload=/i.test(comment) || /<[^>]*>|<script|<iframe|javascript:|onerror=|onload=/i.test(authorName)) {
    return { ok: false, statusCode: 400, error: 'يُمنع إدخال وسوم HTML أو رموز برمجية غير صالحة في التقييم.' };
  }
  if (!comment || comment.length < 4) {
    return { ok: false, statusCode: 400, error: 'يرجى كتابة تقييم واضح لا يقل عن 4 أحرف.' };
  }

  const normalizedComment = comment.toLowerCase();
  const isDuplicate = (prod.reviews || [])
    .slice(0, 15)
    .some((r) => String(r.comment || '').trim().toLowerCase() === normalizedComment);
  if (isDuplicate) {
    return { ok: false, statusCode: 409, error: 'تم تسجيل هذا التعليق مسبقاً لهذا المنتج.' };
  }

  const newRev = {
    id: `rev_${Date.now()}`,
    authorName,
    rating,
    comment,
    date: new Date().toISOString().split('T')[0],
    verifiedPurchase: Boolean(reviewInput.verifiedPurchase),
    ...(reviewInput.customerId ? { customerId: String(reviewInput.customerId) } : {}),
  };
  const updatedReviews = [newRev, ...(prod.reviews || [])].slice(0, 100);
  const newRating = +(
    updatedReviews.reduce((sum, r) => sum + r.rating, 0) / updatedReviews.length
  ).toFixed(1);

  const updatedProduct: Product = {
    ...prod,
    reviews: updatedReviews,
    rating: newRating,
    reviewCount: updatedReviews.length,
  };
  const next: StorefrontDatabase = {
    ...storeDb,
    products: storeDb.products.map((p) => (p.id === productId ? updatedProduct : p)),
    updatedAt: new Date().toISOString(),
  };
  const persisted = await persistStoreState(next);
  if (!persisted.ok) {
    return { ok: false, statusCode: 503, error: persisted.error || 'تعذر حفظ التقييم على الخادم.' };
  }
  storeDb = next;
  lastStoreCloudSyncAt = Date.now();
  return { ok: true, product: updatedProduct };
}

export async function addPublicInquiry(input: {
  senderName: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
}): Promise<{ ok: boolean; statusCode?: number; error?: string; inquiry?: ContactInquiry }> {
  const hydrated = await ensureCloudHydratedForMutation();
  if (!hydrated.ok) {
    return { ok: false, statusCode: 503, error: hydrated.error };
  }
  const senderName = (input.senderName || '').trim().slice(0, 120);
  const phone = (input.phone || '').trim().slice(0, 30);
  const email = (input.email || '').trim().slice(0, 120);
  const subject = (input.subject || '').trim().slice(0, 200);
  const message = (input.message || '').trim().slice(0, 2000);

  if (!senderName || !phone || !message) {
    return { ok: false, statusCode: 400, error: 'يرجى إكمال الاسم ورقم الهاتف ونص الرسالة.' };
  }

  const inquiry: ContactInquiry = {
    id: `inq_${Date.now()}`,
    senderName,
    email,
    phone,
    subject: subject || 'استفسار عام',
    message,
    createdAt: new Date().toISOString(),
    read: false,
  };

  const next: StorefrontDatabase = {
    ...storeDb,
    inquiries: [inquiry, ...storeDb.inquiries].slice(0, 200),
    updatedAt: new Date().toISOString(),
  };
  const persisted = await persistStoreState(next);
  if (!persisted.ok) {
    return { ok: false, statusCode: 503, error: persisted.error || 'تعذر حفظ الاستفسار على الخادم.' };
  }
  storeDb = next;
  lastStoreCloudSyncAt = Date.now();
  return { ok: true, inquiry };
}

export async function adminReplyToInquiry(inquiryId: string, reply: string): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  inquiry?: ContactInquiry;
}> {
  const hydrated = await ensureCloudHydratedForMutation();
  if (!hydrated.ok) {
    return { ok: false, statusCode: 503, error: hydrated.error };
  }
  const cleanReply = (reply || '').trim().slice(0, 2000);
  if (!cleanReply) {
    return { ok: false, statusCode: 400, error: 'يرجى كتابة نص الرد.' };
  }
  const existing = storeDb.inquiries.find((i) => i.id === inquiryId);
  if (!existing) {
    return { ok: false, statusCode: 404, error: 'الرسالة غير موجودة.' };
  }
  const updated: ContactInquiry = {
    ...existing,
    read: true,
    reply: cleanReply,
    repliedAt: new Date().toISOString(),
  };
  const next: StorefrontDatabase = {
    ...storeDb,
    inquiries: storeDb.inquiries.map((i) => (i.id === inquiryId ? updated : i)),
    updatedAt: new Date().toISOString(),
  };
  const persisted = await persistStoreState(next);
  if (!persisted.ok) {
    return { ok: false, statusCode: 503, error: persisted.error || 'تعذر حفظ الرد في قاعدة البيانات.' };
  }
  storeDb = next;
  lastStoreCloudSyncAt = Date.now();
  return { ok: true, inquiry: updated };
}

export function getStoreRecoverySnapshot(): StorefrontDatabase {
  return JSON.parse(JSON.stringify(storeDb));
}

export async function restoreStoreRecoverySnapshot(
  incoming: Partial<StorefrontDatabase>
): Promise<{ ok: boolean; statusCode?: number; error?: string; state: ReturnType<typeof getAdminStoreState> }> {
  const hydrated = await ensureCloudHydratedForMutation();
  if (!hydrated.ok) {
    return { ok: false, statusCode: 503, error: hydrated.error, state: getAdminStoreState() };
  }
  if (!incoming || typeof incoming !== 'object') {
    return { ok: false, statusCode: 400, error: 'بيانات المتجر المستعادة غير صالحة.', state: getAdminStoreState() };
  }
  const prev = storeDb;
  const next = mergeStoreState({
    ...storeDb,
    ...incoming,
    products: Array.isArray(incoming.products) ? incoming.products : storeDb.products,
    companies: Array.isArray(incoming.companies) ? incoming.companies : storeDb.companies,
    categories:
      Array.isArray(incoming.categories) && incoming.categories.length > 0
        ? incoming.categories
        : storeDb.categories,
    banners: Array.isArray(incoming.banners) ? incoming.banners : storeDb.banners,
    siteSettings:
      incoming.siteSettings && Object.keys(incoming.siteSettings).length > 0
        ? incoming.siteSettings
        : storeDb.siteSettings,
    ownerSettings:
      incoming.ownerSettings && Object.keys(incoming.ownerSettings).length > 0
        ? incoming.ownerSettings
        : storeDb.ownerSettings,
    inquiries: Array.isArray(incoming.inquiries) ? incoming.inquiries : storeDb.inquiries,
    updatedAt: new Date().toISOString(),
  });

  const persisted = await persistStoreState(next);
  if (!persisted.ok) {
    storeDb = prev;
    return {
      ok: false,
      statusCode: 503,
      error: persisted.error || 'تعذر حفظ بيانات المتجر المستعادة.',
      state: getAdminStoreState(),
    };
  }
  storeDb = next;
  lastStoreCloudSyncAt = Date.now();
  return { ok: true, state: getAdminStoreState() };
}

const BACKUP_RETENTION_NOTE =
  'النسخ الاحتياطية المُنشأة مسبقاً والملفات المصدّرة قبل الحذف تبقى محفوظة وفق سياسة الاحتفاظ بالنسخ ولا تُعدّل بأثر رجعي.';
const LEGAL_ORDER_RETENTION_NOTE =
  'الطلبات والفواتير وسجلات الدفع المرتبطة تاريخياً تبقى محفوظة بالنظام التزاماً بالاحتفاظ المحاسبي والقانوني ولا تُحذف تلقائياً.';

export interface HardDeleteEntityResult {
  ok: boolean;
  statusCode: number;
  error?: string;
  partialFailure?: boolean;
  entityType: 'product' | 'category' | 'company' | 'banner';
  deletedId: string;
  dbDeleted: boolean;
  verifiedRemovedFromDb: boolean;
  deletedMediaFiles: string[];
  skippedSharedMediaFiles: string[];
  failedMediaFiles: Array<{ url: string; error: string }>;
  cleanedDependencies: string[];
  retainedLegalRecordsNote: string;
  backupRetentionNote: string;
  state: ReturnType<typeof getAdminStoreState>;
}

function collectInUseMediaIdentifiers(opts?: {
  excludeProductId?: string;
  excludeCompanyId?: string;
}): { fileNames: Set<string>; urls: Set<string> } {
  const fileNames = new Set<string>();
  const urls = new Set<string>();

  const registerUrl = (raw?: string) => {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    if (!trimmed) return;
    urls.add(trimmed);
    const desc = extractManagedMediaDescriptor(trimmed);
    if (desc) {
      fileNames.add(desc.fileName);
      urls.add(desc.canonicalApiUrl);
    }
  };

  for (const prod of storeDb.products) {
    if (opts?.excludeProductId && prod.id === opts.excludeProductId) continue;
    for (const img of prod.images || []) {
      registerUrl(img);
    }
  }

  for (const comp of storeDb.companies) {
    if (opts?.excludeCompanyId && comp.id === opts.excludeCompanyId) continue;
    registerUrl(comp.logo);
  }

  try {
    const paymentSnapshot = getPaymentRecoverySnapshot();
    for (const order of paymentSnapshot.orders || []) {
      for (const item of order.items || []) {
        registerUrl(item.productImage);
      }
    }
  } catch {
    // Non-fatal if payment DB isn't initialized yet
  }

  return { fileNames, urls };
}

function verifyEntityRemovedFromDisk(
  section: 'products' | 'categories' | 'companies' | 'banners',
  id: string
): boolean {
  try {
    if (!fs.existsSync(STORE_DATA_FILE)) return true;
    const raw = JSON.parse(fs.readFileSync(STORE_DATA_FILE, 'utf-8')) as Partial<StorefrontDatabase>;
    const list = Array.isArray(raw?.[section]) ? (raw[section] as Array<{ id?: string }>) : [];
    return !list.some((item) => item?.id === id);
  } catch {
    return false;
  }
}

export async function hardDeleteProduct(productId: string): Promise<HardDeleteEntityResult> {
  const hydrated = await ensureCloudHydratedForMutation();
  if (!hydrated.ok) {
    return {
      ok: false,
      statusCode: 503,
      error: hydrated.error || 'تعذر الاتصال بقاعدة البيانات قبل الحذف.',
      entityType: 'product',
      deletedId: (productId || '').trim(),
      dbDeleted: false,
      verifiedRemovedFromDb: false,
      deletedMediaFiles: [],
      skippedSharedMediaFiles: [],
      failedMediaFiles: [],
      cleanedDependencies: [],
      retainedLegalRecordsNote: LEGAL_ORDER_RETENTION_NOTE,
      backupRetentionNote: BACKUP_RETENTION_NOTE,
      state: getAdminStoreState(),
    };
  }
  const cleanId = (productId || '').trim();
  const target = storeDb.products.find((p) => p.id === cleanId);
  if (!cleanId || !target) {
    return {
      ok: false,
      statusCode: 404,
      error: 'المنتج غير موجود في قاعدة البيانات.',
      entityType: 'product',
      deletedId: cleanId,
      dbDeleted: false,
      verifiedRemovedFromDb: false,
      deletedMediaFiles: [],
      skippedSharedMediaFiles: [],
      failedMediaFiles: [],
      cleanedDependencies: [],
      retainedLegalRecordsNote: LEGAL_ORDER_RETENTION_NOTE,
      backupRetentionNote: BACKUP_RETENTION_NOTE,
      state: getAdminStoreState(),
    };
  }

  const prev = storeDb;
  const next: StorefrontDatabase = {
    ...storeDb,
    products: storeDb.products.filter((p) => p.id !== cleanId),
    updatedAt: new Date().toISOString(),
  };

  const persisted = await persistStoreState(next);
  if (!persisted.ok) {
    storeDb = prev;
    return {
      ok: false,
      statusCode: 503,
      error: persisted.error || 'تعذر تأكيد الحذف النهائي للمنتج من قاعدة البيانات.',
      entityType: 'product',
      deletedId: cleanId,
      dbDeleted: false,
      verifiedRemovedFromDb: false,
      deletedMediaFiles: [],
      skippedSharedMediaFiles: [],
      failedMediaFiles: [],
      cleanedDependencies: [],
      retainedLegalRecordsNote: LEGAL_ORDER_RETENTION_NOTE,
      backupRetentionNote: BACKUP_RETENTION_NOTE,
      state: getAdminStoreState(),
    };
  }

  storeDb = next;
  lastStoreCloudSyncAt = Date.now();
  const verifiedRemoved =
    !storeDb.products.some((p) => p.id === cleanId) && verifyEntityRemovedFromDisk('products', cleanId);

  const cleanedDependencies: string[] = [];
  if (Array.isArray(target.reviews) && target.reviews.length > 0) {
    cleanedDependencies.push(`تقييمات المنتج المضمنة (${target.reviews.length})`);
  }

  let catalogPurgeError: string | undefined;
  const catalogRes = await hardRemoveCatalogProduct(cleanId);
  if (!catalogRes.ok) {
    catalogPurgeError = catalogRes.error || 'تعذر إزالة مرجع السعر من محرك الدفع.';
  } else if (catalogRes.removed) {
    cleanedDependencies.push('مرجع السعر والمخزون في محرك الدفع');
  }

  try {
    const removedAnnouncements = await removePublicAnnouncementsForProduct(cleanId);
    if (removedAnnouncements > 0) {
      cleanedDependencies.push(`إشعارات الإعلان العامة المرتبطة (${removedAnnouncements})`);
    }
  } catch {
    // Non-fatal auxiliary notification cleanup
  }

  const inUse = collectInUseMediaIdentifiers({ excludeProductId: cleanId });
  const candidateUrls = Array.from(
    new Set(
      (target.images || [])
        .map((img) => (typeof img === 'string' ? img.trim() : ''))
        .filter(Boolean)
    )
  );

  const deletedMediaFiles: string[] = [];
  const skippedSharedMediaFiles: string[] = [];
  const failedMediaFiles: Array<{ url: string; error: string }> = [];

  for (const url of candidateUrls) {
    const desc = extractManagedMediaDescriptor(url);
    if (!desc) {
      continue;
    }
    if (inUse.fileNames.has(desc.fileName) || inUse.urls.has(url) || inUse.urls.has(desc.canonicalApiUrl)) {
      skippedSharedMediaFiles.push(url);
      continue;
    }
    const delRes = await deleteStoredProductImageByUrl(url);
    if (delRes.ok) {
      deletedMediaFiles.push(url);
      if (desc.canonicalApiUrl !== url) {
        deletedMediaFiles.push(desc.canonicalApiUrl);
      }
    } else {
      failedMediaFiles.push({
        url,
        error: delRes.error || 'فشل حذف ملف الصورة من التخزين السحابي.',
      });
    }
  }

  const uniqueDeletedMedia = Array.from(new Set(deletedMediaFiles));

  if (failedMediaFiles.length > 0 || catalogPurgeError) {
    const parts: string[] = [];
    if (failedMediaFiles.length > 0) {
      parts.push(
        `تم حذف المنتج من قاعدة البيانات، لكن فشل حذف ${failedMediaFiles.length} ملف صورة من التخزين السحابي (${failedMediaFiles.map((f) => f.error).join('؛ ')}).`
      );
    }
    if (catalogPurgeError) {
      parts.push(catalogPurgeError);
    }
    return {
      ok: false,
      statusCode: 207,
      partialFailure: true,
      error: parts.join(' '),
      entityType: 'product',
      deletedId: cleanId,
      dbDeleted: true,
      verifiedRemovedFromDb: verifiedRemoved,
      deletedMediaFiles: uniqueDeletedMedia,
      skippedSharedMediaFiles,
      failedMediaFiles,
      cleanedDependencies,
      retainedLegalRecordsNote: LEGAL_ORDER_RETENTION_NOTE,
      backupRetentionNote: BACKUP_RETENTION_NOTE,
      state: getAdminStoreState(),
    };
  }

  return {
    ok: true,
    statusCode: 200,
    partialFailure: false,
    entityType: 'product',
    deletedId: cleanId,
    dbDeleted: true,
    verifiedRemovedFromDb: verifiedRemoved,
    deletedMediaFiles: uniqueDeletedMedia,
    skippedSharedMediaFiles,
    failedMediaFiles: [],
    cleanedDependencies,
    retainedLegalRecordsNote: LEGAL_ORDER_RETENTION_NOTE,
    backupRetentionNote: BACKUP_RETENTION_NOTE,
    state: getAdminStoreState(),
  };
}

export async function hardDeleteCategory(categoryId: string): Promise<HardDeleteEntityResult> {
  const hydrated = await ensureCloudHydratedForMutation();
  if (!hydrated.ok) {
    return {
      ok: false,
      statusCode: 503,
      error: hydrated.error || 'تعذر الاتصال بقاعدة البيانات قبل الحذف.',
      entityType: 'category',
      deletedId: (categoryId || '').trim(),
      dbDeleted: false,
      verifiedRemovedFromDb: false,
      deletedMediaFiles: [],
      skippedSharedMediaFiles: [],
      failedMediaFiles: [],
      cleanedDependencies: [],
      retainedLegalRecordsNote: 'تبقى جميع المنتجات المرتبطة بهذا التصنيف محفوظة ولن تُحذف.',
      backupRetentionNote: BACKUP_RETENTION_NOTE,
      state: getAdminStoreState(),
    };
  }
  const cleanId = (categoryId || '').trim();
  if (!cleanId || cleanId === 'all') {
    return {
      ok: false,
      statusCode: 400,
      error: 'لا يمكن حذف التصنيف الأساسي (الكل).',
      entityType: 'category',
      deletedId: cleanId,
      dbDeleted: false,
      verifiedRemovedFromDb: false,
      deletedMediaFiles: [],
      skippedSharedMediaFiles: [],
      failedMediaFiles: [],
      cleanedDependencies: [],
      retainedLegalRecordsNote: 'تبقى جميع المنتجات المرتبطة بهذا التصنيف محفوظة ولن تُحذف.',
      backupRetentionNote: BACKUP_RETENTION_NOTE,
      state: getAdminStoreState(),
    };
  }

  const target = storeDb.categories.find((c) => c.id === cleanId);
  if (!target) {
    return {
      ok: false,
      statusCode: 404,
      error: 'التصنيف غير موجود في قاعدة البيانات.',
      entityType: 'category',
      deletedId: cleanId,
      dbDeleted: false,
      verifiedRemovedFromDb: false,
      deletedMediaFiles: [],
      skippedSharedMediaFiles: [],
      failedMediaFiles: [],
      cleanedDependencies: [],
      retainedLegalRecordsNote: 'تبقى جميع المنتجات محفوظة.',
      backupRetentionNote: BACKUP_RETENTION_NOTE,
      state: getAdminStoreState(),
    };
  }

  const prev = storeDb;
  const next: StorefrontDatabase = {
    ...storeDb,
    categories: storeDb.categories.filter((c) => c.id !== cleanId),
    updatedAt: new Date().toISOString(),
  };
  const persisted = await persistStoreState(next);
  if (!persisted.ok) {
    storeDb = prev;
    return {
      ok: false,
      statusCode: 503,
      error: persisted.error || 'تعذر حذف التصنيف نهائياً من قاعدة البيانات.',
      entityType: 'category',
      deletedId: cleanId,
      dbDeleted: false,
      verifiedRemovedFromDb: false,
      deletedMediaFiles: [],
      skippedSharedMediaFiles: [],
      failedMediaFiles: [],
      cleanedDependencies: [],
      retainedLegalRecordsNote: 'تبقى جميع المنتجات محفوظة.',
      backupRetentionNote: BACKUP_RETENTION_NOTE,
      state: getAdminStoreState(),
    };
  }

  storeDb = next;
  lastStoreCloudSyncAt = Date.now();
  const verifiedRemoved =
    !storeDb.categories.some((c) => c.id === cleanId) && verifyEntityRemovedFromDisk('categories', cleanId);

  return {
    ok: true,
    statusCode: 200,
    partialFailure: false,
    entityType: 'category',
    deletedId: cleanId,
    dbDeleted: true,
    verifiedRemovedFromDb: verifiedRemoved,
    deletedMediaFiles: [],
    skippedSharedMediaFiles: [],
    failedMediaFiles: [],
    cleanedDependencies: [],
    retainedLegalRecordsNote: 'تم الإبقاء على كافة المنتجات الموجودة دون حذف أي منتج.',
    backupRetentionNote: BACKUP_RETENTION_NOTE,
    state: getAdminStoreState(),
  };
}

export async function hardDeleteCompany(companyId: string): Promise<HardDeleteEntityResult> {
  const hydrated = await ensureCloudHydratedForMutation();
  if (!hydrated.ok) {
    return {
      ok: false,
      statusCode: 503,
      error: hydrated.error || 'تعذر الاتصال بقاعدة البيانات قبل الحذف.',
      entityType: 'company',
      deletedId: (companyId || '').trim(),
      dbDeleted: false,
      verifiedRemovedFromDb: false,
      deletedMediaFiles: [],
      skippedSharedMediaFiles: [],
      failedMediaFiles: [],
      cleanedDependencies: [],
      retainedLegalRecordsNote: LEGAL_ORDER_RETENTION_NOTE,
      backupRetentionNote: BACKUP_RETENTION_NOTE,
      state: getAdminStoreState(),
    };
  }
  const cleanId = (companyId || '').trim();
  const target = storeDb.companies.find((c) => c.id === cleanId);
  if (!cleanId || !target) {
    return {
      ok: false,
      statusCode: 404,
      error: 'الشريك أو الشركة غير موجودة في قاعدة البيانات.',
      entityType: 'company',
      deletedId: cleanId,
      dbDeleted: false,
      verifiedRemovedFromDb: false,
      deletedMediaFiles: [],
      skippedSharedMediaFiles: [],
      failedMediaFiles: [],
      cleanedDependencies: [],
      retainedLegalRecordsNote: LEGAL_ORDER_RETENTION_NOTE,
      backupRetentionNote: BACKUP_RETENTION_NOTE,
      state: getAdminStoreState(),
    };
  }

  const prev = storeDb;
  const next: StorefrontDatabase = {
    ...storeDb,
    companies: storeDb.companies.filter((c) => c.id !== cleanId),
    updatedAt: new Date().toISOString(),
  };

  const persisted = await persistStoreState(next);
  if (!persisted.ok) {
    storeDb = prev;
    return {
      ok: false,
      statusCode: 503,
      error: persisted.error || 'تعذر تأكيد الحذف النهائي للشريك من قاعدة البيانات.',
      entityType: 'company',
      deletedId: cleanId,
      dbDeleted: false,
      verifiedRemovedFromDb: false,
      deletedMediaFiles: [],
      skippedSharedMediaFiles: [],
      failedMediaFiles: [],
      cleanedDependencies: [],
      retainedLegalRecordsNote: LEGAL_ORDER_RETENTION_NOTE,
      backupRetentionNote: BACKUP_RETENTION_NOTE,
      state: getAdminStoreState(),
    };
  }

  storeDb = next;
  lastStoreCloudSyncAt = Date.now();
  const verifiedRemoved =
    !storeDb.companies.some((c) => c.id === cleanId) && verifyEntityRemovedFromDisk('companies', cleanId);

  const deletedMediaFiles: string[] = [];
  const skippedSharedMediaFiles: string[] = [];
  const failedMediaFiles: Array<{ url: string; error: string }> = [];

  const logoUrl = typeof target.logo === 'string' ? target.logo.trim() : '';
  const desc = logoUrl ? extractManagedMediaDescriptor(logoUrl) : null;
  if (logoUrl && desc) {
    const inUse = collectInUseMediaIdentifiers({ excludeCompanyId: cleanId });
    if (inUse.fileNames.has(desc.fileName) || inUse.urls.has(logoUrl) || inUse.urls.has(desc.canonicalApiUrl)) {
      skippedSharedMediaFiles.push(logoUrl);
    } else {
      const delRes = await deleteStoredProductImageByUrl(logoUrl);
      if (delRes.ok) {
        deletedMediaFiles.push(logoUrl);
        if (desc.canonicalApiUrl !== logoUrl) deletedMediaFiles.push(desc.canonicalApiUrl);
      } else {
        failedMediaFiles.push({
          url: logoUrl,
          error: delRes.error || 'فشل حذف شعار الشريك من التخزين السحابي.',
        });
      }
    }
  }

  const uniqueDeletedMedia = Array.from(new Set(deletedMediaFiles));

  if (failedMediaFiles.length > 0) {
    return {
      ok: false,
      statusCode: 207,
      partialFailure: true,
      error: `تم حذف سجل الشريك من قاعدة البيانات، لكن فشل حذف ملف الشعار من التخزين السحابي (${failedMediaFiles[0].error}).`,
      entityType: 'company',
      deletedId: cleanId,
      dbDeleted: true,
      verifiedRemovedFromDb: verifiedRemoved,
      deletedMediaFiles: uniqueDeletedMedia,
      skippedSharedMediaFiles,
      failedMediaFiles,
      cleanedDependencies: [],
      retainedLegalRecordsNote: LEGAL_ORDER_RETENTION_NOTE,
      backupRetentionNote: BACKUP_RETENTION_NOTE,
      state: getAdminStoreState(),
    };
  }

  return {
    ok: true,
    statusCode: 200,
    partialFailure: false,
    entityType: 'company',
    deletedId: cleanId,
    dbDeleted: true,
    verifiedRemovedFromDb: verifiedRemoved,
    deletedMediaFiles: uniqueDeletedMedia,
    skippedSharedMediaFiles,
    failedMediaFiles: [],
    cleanedDependencies: [],
    retainedLegalRecordsNote: LEGAL_ORDER_RETENTION_NOTE,
    backupRetentionNote: BACKUP_RETENTION_NOTE,
    state: getAdminStoreState(),
  };
}

export async function hardDeleteBanner(bannerId: string): Promise<HardDeleteEntityResult> {
  const hydrated = await ensureCloudHydratedForMutation();
  if (!hydrated.ok) {
    return {
      ok: false,
      statusCode: 503,
      error: hydrated.error || 'تعذر الاتصال بقاعدة البيانات قبل الحذف.',
      entityType: 'banner',
      deletedId: (bannerId || '').trim(),
      dbDeleted: false,
      verifiedRemovedFromDb: false,
      deletedMediaFiles: [],
      skippedSharedMediaFiles: [],
      failedMediaFiles: [],
      cleanedDependencies: [],
      retainedLegalRecordsNote: 'لا تتأثر أي بيانات منتجات أو طلبات بحذف البانر.',
      backupRetentionNote: BACKUP_RETENTION_NOTE,
      state: getAdminStoreState(),
    };
  }
  const cleanId = (bannerId || '').trim();
  const target = storeDb.banners.find((b) => b.id === cleanId);
  if (!cleanId || !target) {
    return {
      ok: false,
      statusCode: 404,
      error: 'البانر الإعلاني غير موجود في قاعدة البيانات.',
      entityType: 'banner',
      deletedId: cleanId,
      dbDeleted: false,
      verifiedRemovedFromDb: false,
      deletedMediaFiles: [],
      skippedSharedMediaFiles: [],
      failedMediaFiles: [],
      cleanedDependencies: [],
      retainedLegalRecordsNote: 'لا تتأثر أي بيانات منتجات أو طلبات بحذف البانر.',
      backupRetentionNote: BACKUP_RETENTION_NOTE,
      state: getAdminStoreState(),
    };
  }

  const prev = storeDb;
  const next: StorefrontDatabase = {
    ...storeDb,
    banners: storeDb.banners.filter((b) => b.id !== cleanId),
    updatedAt: new Date().toISOString(),
  };
  const persisted = await persistStoreState(next);
  if (!persisted.ok) {
    storeDb = prev;
    return {
      ok: false,
      statusCode: 503,
      error: persisted.error || 'تعذر تأكيد الحذف النهائي للبانر من قاعدة البيانات.',
      entityType: 'banner',
      deletedId: cleanId,
      dbDeleted: false,
      verifiedRemovedFromDb: false,
      deletedMediaFiles: [],
      skippedSharedMediaFiles: [],
      failedMediaFiles: [],
      cleanedDependencies: [],
      retainedLegalRecordsNote: 'لا تتأثر أي بيانات منتجات أو طلبات.',
      backupRetentionNote: BACKUP_RETENTION_NOTE,
      state: getAdminStoreState(),
    };
  }

  storeDb = next;
  lastStoreCloudSyncAt = Date.now();
  const verifiedRemoved =
    !storeDb.banners.some((b) => b.id === cleanId) && verifyEntityRemovedFromDisk('banners', cleanId);

  return {
    ok: true,
    statusCode: 200,
    partialFailure: false,
    entityType: 'banner',
    deletedId: cleanId,
    dbDeleted: true,
    verifiedRemovedFromDb: verifiedRemoved,
    deletedMediaFiles: [],
    skippedSharedMediaFiles: [],
    failedMediaFiles: [],
    cleanedDependencies: [],
    retainedLegalRecordsNote: 'لا تتأثر أي بيانات منتجات أو طلبات.',
    backupRetentionNote: BACKUP_RETENTION_NOTE,
    state: getAdminStoreState(),
  };
}

// ==========================================
// Multi-Vendor Seller Catalog Helpers
// ==========================================

export function getStoreCompanyById(vendorId: string): Company | null {
  const found = storeDb.companies.find((c) => c.id === vendorId);
  return found ? { ...found } : null;
}

export function getAdminCompaniesSnapshot(): Company[] {
  return storeDb.companies.map((c) => ({ ...c }));
}

export function getSellerScopedProducts(vendorId: string): Product[] {
  const cleanId = String(vendorId || '').trim();
  if (!cleanId) return [];
  return storeDb.products
    .filter((p) => p.companyId === cleanId)
    .map((p) => ({ ...p }));
}

export async function sellerUpsertScopedProduct(input: {
  vendorId: string;
  sellerId: string;
  canAddProducts: boolean;
  canEditProducts: boolean;
  requiresProductApproval: boolean;
  productId?: string;
  payload: Record<string, any>;
  actorIp?: string;
}): Promise<{
  ok: boolean;
  statusCode?: number;
  error?: string;
  product?: Product;
}> {
  return withStoreMutationLock(async () => {
    const hydrated = await ensureCloudHydratedForMutation();
    if (!hydrated.ok) {
      return { ok: false, statusCode: 503, error: hydrated.error };
    }

    const cleanId = typeof input.productId === 'string' ? input.productId.trim() : '';
    const existingIdx = cleanId
      ? storeDb.products.findIndex((p) => p.id === cleanId)
      : -1;

    if (cleanId && existingIdx < 0) {
      return { ok: false, statusCode: 404, error: 'المنتج غير موجود.' };
    }

    if (existingIdx >= 0) {
      const existing = storeDb.products[existingIdx];
      if (existing.companyId !== input.vendorId) {
        return {
          ok: false,
          statusCode: 403,
          error: 'وصول مرفوض: لا يمكنك تعديل منتج لا يعود لحسابك.',
        };
      }
      if (!input.canEditProducts) {
        return {
          ok: false,
          statusCode: 403,
          error: 'تم تقييد صلاحية تعديل المنتجات لهذا الحساب من طرف إدارة NIAPOLOR.',
        };
      }
    } else if (!input.canAddProducts) {
      return {
        ok: false,
        statusCode: 403,
        error: 'تم تقييد صلاحية إضافة منتجات جديدة لهذا الحساب من طرف إدارة NIAPOLOR.',
      };
    }

    const p = input.payload || {};
    const existing = existingIdx >= 0 ? storeDb.products[existingIdx] : null;
    const company = storeDb.companies.find((c) => c.id === input.vendorId) || null;

    const nameAr =
      typeof p.name === 'object' && p.name
        ? String(p.name.ar || p.name.fr || p.name.en || '').trim()
        : String(p.nameAr || existing?.name?.ar || '').trim();
    const nameFr =
      typeof p.name === 'object' && p.name
        ? String(p.name.fr || nameAr).trim()
        : String(p.nameFr || existing?.name?.fr || nameAr).trim();
    const nameEn =
      typeof p.name === 'object' && p.name
        ? String(p.name.en || nameAr).trim()
        : String(p.nameEn || existing?.name?.en || nameAr).trim();

    if (!nameAr || nameAr.length < 2) {
      return { ok: false, statusCode: 400, error: 'اسم المنتج مطلوب.' };
    }

    const descAr =
      typeof p.description === 'object' && p.description
        ? String(p.description.ar || '').trim()
        : String(p.descAr || existing?.description?.ar || '').trim();
    const descFr =
      typeof p.description === 'object' && p.description
        ? String(p.description.fr || descAr).trim()
        : String(p.descFr || existing?.description?.fr || descAr).trim();
    const descEn =
      typeof p.description === 'object' && p.description
        ? String(p.description.en || descAr).trim()
        : String(p.descEn || existing?.description?.en || descAr).trim();

    const price = Number(p.price ?? existing?.price ?? 0);
    if (!Number.isFinite(price) || price <= 0) {
      return { ok: false, statusCode: 400, error: 'سعر المنتج يجب أن يكون أكبر من 0.' };
    }

    const originalPriceRaw = p.originalPrice !== undefined ? Number(p.originalPrice) : existing?.originalPrice;
    const originalPrice =
      originalPriceRaw !== undefined && Number.isFinite(originalPriceRaw) && originalPriceRaw > price
        ? Math.round(originalPriceRaw * 1000) / 1000
        : undefined;

    const stock = Math.max(0, Math.floor(Number(p.stock ?? existing?.stock ?? 0) || 0));
    const category = String(p.category || existing?.category || 'other').trim().slice(0, 80);

    const rawImages = Array.isArray(p.images)
      ? p.images
      : existing?.images || ['/assets/images/niapolor-badge.webp'];
    const cleanImages: string[] = [];
    for (const rawImg of rawImages) {
      const trimmed = typeof rawImg === 'string' ? rawImg.trim() : '';
      if (!trimmed) continue;
      const norm = normalizeProductImageUrl(trimmed);
      const candidate = norm && norm.url && (!norm.issue || norm.issue === 'http_insecure') ? norm.url : trimmed;
      if (!isMediaSafeUrl(candidate)) {
        quarantineSuspiciousItem({
          source: 'seller_product_media',
          reason: `Blocked unsafe media URI by seller ${input.vendorId}`,
          severity: 'critical',
          actorIp: input.actorIp || '127.0.0.1',
          mimeDeclared: trimmed.slice(0, 40),
          payloadPreview: trimmed.slice(0, 100),
        });
        return { ok: false, statusCode: 400, error: 'رابط صورة غير آمن أو غير صالح.' };
      }
      cleanImages.push(candidate);
    }

    const deliveryTimeDays = Math.max(
      1,
      Math.min(30, Math.floor(Number(p.deliveryTimeDays ?? existing?.deliveryTimeDays ?? 2) || 2))
    );

    const nextActive =
      typeof p.active === 'boolean' ? p.active : existing ? existing.active !== false : true;

    const approvalStatus: Product['sellerApprovalStatus'] = input.requiresProductApproval
      ? existing?.sellerApprovalStatus === 'approved' && existing.price === Math.round(price * 1000) / 1000 && existing.name.ar === nameAr
        ? 'approved'
        : 'pending_review'
      : 'approved';

    const syncedGov = company?.governorate || existing?.governorate || 'tunis';
    const nextProduct: Product = {
      ...(existing || {}),
      id: existing ? existing.id : `prod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sku: String(p.sku || existing?.sku || '').trim().slice(0, 48) || existing?.sku,
      name: { ar: nameAr.slice(0, 160), fr: nameFr.slice(0, 160), en: nameEn.slice(0, 160) },
      description: { ar: descAr.slice(0, 1500), fr: descFr.slice(0, 1500), en: descEn.slice(0, 1500) },
      category,
      price: Math.round(price * 1000) / 1000,
      ...(originalPrice !== undefined ? { originalPrice } : {}),
      stock,
      companyId: input.vendorId,
      companyName: company?.name || existing?.companyName || input.vendorId,
      governorate: syncedGov,
      ...(company?.delegation ? { delegation: company.delegation } : {}),
      sellerGovernorate: syncedGov,
      sellerName: company?.name || existing?.sellerName,
      sellerType: company?.sellerType || existing?.sellerType || 'company',
      sellerPhone: company?.phone || existing?.sellerPhone || null,
      isPhonePublic: typeof company?.isPhonePublic === 'boolean' ? company.isPhonePublic : false,
      images: cleanImages.length > 0 ? cleanImages : ['/assets/images/niapolor-badge.webp'],
      active: nextActive,
      deliveryTimeDays,
      reviews: existing?.reviews || [],
      rating: existing?.rating ?? 5,
      reviewCount: existing?.reviewCount ?? 0,
      sellerApprovalStatus: approvalStatus,
      isApprovedBySeller: approvalStatus === 'approved',
      createdBySellerId: existing?.createdBySellerId || input.sellerId,
      ...(p.productCondition === 'new' || p.productCondition === 'used'
        ? { productCondition: p.productCondition }
        : existing?.productCondition
        ? { productCondition: existing.productCondition }
        : {}),
      ...(typeof p.isNegotiable === 'boolean'
        ? { isNegotiable: p.isNegotiable }
        : typeof existing?.isNegotiable === 'boolean'
        ? { isNegotiable: existing.isNegotiable }
        : {}),
      availabilityStatus:
        stock === 0
          ? 'out_of_stock'
          : p.availabilityStatus === 'needs_confirmation'
          ? 'needs_confirmation'
          : 'available',
    };

    const prev = storeDb;
    const nextProducts =
      existingIdx >= 0
        ? storeDb.products.map((item, idx) => (idx === existingIdx ? nextProduct : item))
        : [nextProduct, ...storeDb.products];

    const nextDb: StorefrontDatabase = {
      ...storeDb,
      products: nextProducts,
      updatedAt: new Date().toISOString(),
    };

    const persisted = await persistStoreState(nextDb);
    if (!persisted.ok) {
      storeDb = prev;
      return { ok: false, statusCode: 503, error: persisted.error || 'تعذر حفظ المنتج في قاعدة البيانات.' };
    }
    storeDb = nextDb;
    lastStoreCloudSyncAt = Date.now();

    return { ok: true, product: { ...nextProduct } };
  });
}

export async function sellerProductAction(input: {
  vendorId: string;
  productId: string;
  action: 'toggle_active' | 'request_delete';
  canEditProducts: boolean;
  canDeleteProducts: boolean;
  reason?: string;
}): Promise<{ ok: boolean; statusCode?: number; error?: string; product?: Product }> {
  return withStoreMutationLock(async () => {
    const hydrated = await ensureCloudHydratedForMutation();
    if (!hydrated.ok) {
      return { ok: false, statusCode: 503, error: hydrated.error };
    }
    const idx = storeDb.products.findIndex((p) => p.id === input.productId);
    if (idx < 0) {
      return { ok: false, statusCode: 404, error: 'المنتج غير موجود.' };
    }
    const existing = storeDb.products[idx];
    if (existing.companyId !== input.vendorId) {
      return { ok: false, statusCode: 403, error: 'وصول مرفوض: هذا المنتج لا يتبع متجرك.' };
    }
    if (input.action === 'toggle_active' && !input.canEditProducts) {
      return { ok: false, statusCode: 403, error: 'صلاحية تعديل حالة ظهور المنتجات غير مفعلة لهذا الحساب.' };
    }
    if (input.action === 'request_delete' && !input.canDeleteProducts) {
      return { ok: false, statusCode: 403, error: 'صلاحية طلب حذف المنتجات غير مفعلة لهذا الحساب.' };
    }

    const updated: Product =
      input.action === 'toggle_active'
        ? { ...existing, active: existing.active === false }
        : {
            ...existing,
            active: false,
            sellerDeletionRequested: true,
            ...(input.reason?.trim() ? { sellerDeletionReason: input.reason.trim().slice(0, 240) } : {}),
          };

    const prev = storeDb;
    const nextDb: StorefrontDatabase = {
      ...storeDb,
      products: storeDb.products.map((p, i) => (i === idx ? updated : p)),
      updatedAt: new Date().toISOString(),
    };
    const persisted = await persistStoreState(nextDb);
    if (!persisted.ok) {
      storeDb = prev;
      return { ok: false, statusCode: 503, error: persisted.error || 'تعذر حفظ التحديث.' };
    }
    storeDb = nextDb;
    lastStoreCloudSyncAt = Date.now();
    return { ok: true, product: { ...updated } };
  });
}

export async function adminReviewSellerProduct(
  productId: string,
  decision: 'approve' | 'reject' | 'clear_delete_request'
): Promise<{ ok: boolean; statusCode?: number; error?: string; product?: Product }> {
  return withStoreMutationLock(async () => {
    const hydrated = await ensureCloudHydratedForMutation();
    if (!hydrated.ok) {
      return { ok: false, statusCode: 503, error: hydrated.error };
    }
    const idx = storeDb.products.findIndex((p) => p.id === productId);
    if (idx < 0) {
      return { ok: false, statusCode: 404, error: 'المنتج غير موجود.' };
    }
    const existing = storeDb.products[idx];
    const updated: Product =
      decision === 'approve'
        ? {
            ...existing,
            sellerApprovalStatus: 'approved',
            isApprovedBySeller: true,
            active: true,
          }
        : decision === 'reject'
        ? {
            ...existing,
            sellerApprovalStatus: 'rejected',
            isApprovedBySeller: false,
            active: false,
          }
        : {
            ...existing,
            sellerDeletionRequested: false,
            sellerDeletionReason: undefined,
          };

    const prev = storeDb;
    const nextDb: StorefrontDatabase = {
      ...storeDb,
      products: storeDb.products.map((p, i) => (i === idx ? updated : p)),
      updatedAt: new Date().toISOString(),
    };
    const persisted = await persistStoreState(nextDb);
    if (!persisted.ok) {
      storeDb = prev;
      return { ok: false, statusCode: 503, error: persisted.error || 'تعذر حفظ قرار المراجعة.' };
    }
    storeDb = nextDb;
    lastStoreCloudSyncAt = Date.now();
    return { ok: true, product: { ...updated } };
  });
}



