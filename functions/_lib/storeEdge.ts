import {
  INITIAL_OWNER_SETTINGS,
  INITIAL_SITE_SETTINGS,
} from '../../src/data/initialData';
import { sanitizeHomepageSections } from '../../src/data/homepageSections';
import type {
  CategoryItem,
  Company,
  ContactInquiry,
  DeliveryBy,
  HomepageSectionConfig,
  OwnerSettings,
  Product,
  ProductAvailabilityStatus,
  ProductCondition,
  PromoBanner,
  SellerType,
  SiteSettings,
} from '../../src/types/index';
import {
  checkEdgeSlidingWindowLimit,
  EdgeEnv,
  getEdgeClientIp,
  getEdgePersistenceStatus,
  jsonResponse,
  loadEdgeDocWithMeta,
  mutateEdgeDocWithRetry,
  requireEdgeAdminAuth,
} from './firestoreEdge';
import { appendEdgeAdminNotification, appendEdgePublicAnnouncement } from './notificationsEdge';
import { hasVerifiedCustomerPurchaseEdge, syncEdgeCatalogSnapshot } from './paymentsEdge';
import { getEdgeCustomerById, verifyEdgeCustomerSession } from './customerEdge';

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

export function mergeStoreState(raw: Partial<StorefrontDatabase> | null): StorefrontDatabase {
  const def = createInitialStoreState();
  if (!raw || typeof raw !== 'object') return def;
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
    },
    ownerSettings: {
      ...def.ownerSettings,
      ...(raw.ownerSettings || {}),
      bio: mergeMultilingual(def.ownerSettings.bio, raw.ownerSettings?.bio),
    },
    inquiries: Array.isArray(raw.inquiries) ? raw.inquiries : def.inquiries,
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : new Date(0).toISOString(),
  };
}

export async function getEdgeActiveProductIds(env: EdgeEnv): Promise<string[] | null> {
  const loaded = await loadEdgeDocWithMeta<Partial<StorefrontDatabase>>(env, CLOUD_STORE_KEY);
  if (!loaded.ok) return null;
  const db = mergeStoreState(loaded.data);
  const ids = db.products
    .filter((p) => p && p.active !== false && typeof p.id === 'string' && p.id.trim())
    .map((p) => String(p.id).trim());
  return ids.length > 0 ? ids : null;
}

const VALID_EDGE_SELLER_TYPES = new Set<SellerType>(['niapolor', 'citizen', 'store', 'company', 'distributor']);
const VALID_EDGE_PRODUCT_CONDITIONS = new Set<ProductCondition>(['new', 'used']);
const VALID_EDGE_AVAILABILITY_STATUSES = new Set<ProductAvailabilityStatus>([
  'available',
  'out_of_stock',
  'needs_confirmation',
]);

export function resolveSellerInfo(
  product: Product,
  siteSettings: Partial<SiteSettings> = {}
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
    const officialPhone = rawOfficialPhone ? rawOfficialPhone.slice(0, 40) : null;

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

  return {
    ...product,
    sellerPhone: rawSellerPhone,
    isPhonePublic,
  };
}

export function resolveCompanyInfo(
  company: Company,
  siteSettings: Partial<SiteSettings> = INITIAL_SITE_SETTINGS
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
    const officialPhone = rawOfficialPhone ? rawOfficialPhone.slice(0, 40) : '';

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

  return {
    ...company,
    phone: rawPhone,
    address: rawAddress,
    isPhonePublic,
  };
}

function applyEdgeCompanyInfoToProduct(prod: Product, company: Company): Product {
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

function sanitizeEdgeProductForPublic(product: Product): Product {
  const { sellerPhone, sellerAddress: _omitSellerAddress, ...rest } = product;
  if (product.isPhonePublic === true && sellerPhone) {
    return {
      ...rest,
      sellerPhone,
    };
  }
  return rest;
}

function sanitizeEdgeCompanyForPublic(company: Company): Company {
  if (company.isPhonePublic === false && company.sellerType !== 'niapolor') {
    return {
      ...company,
      phone: '',
      ...(company.sellerType === 'citizen' ? { address: '' } : {}),
    };
  }
  return company;
}

export async function handleEdgeStoreRoute(
  request: Request,
  env: EdgeEnv,
  pathname: string,
  waitUntil?: (p: Promise<unknown>) => void
): Promise<Response | null> {
  const method = request.method.toUpperCase();

  if (method === 'GET' && pathname === '/api/store/state') {
    const loaded = await loadEdgeDocWithMeta<Partial<StorefrontDatabase>>(env, CLOUD_STORE_KEY);
    if (!loaded.ok) {
      return jsonResponse({ success: false, error: loaded.error }, 503);
    }
    const db = mergeStoreState(loaded.data);
    const { configHistory: _omit, ...publicSiteSettings } = db.siteSettings;
    return jsonResponse({
      success: true,
      products: db.products.map(sanitizeEdgeProductForPublic),
      companies: db.companies.map(sanitizeEdgeCompanyForPublic),
      categories: db.categories,
      banners: db.banners,
      ...(Array.isArray(db.homepageSections) ? { homepageSections: db.homepageSections } : {}),
      siteSettings: publicSiteSettings,
      updatedAt: db.updatedAt,
    });
  }

  if (method === 'GET' && pathname === '/api/admin/store/state') {
    const auth = await requireEdgeAdminAuth(request, env);
    if (!auth.ok) return auth.response;

    const loaded = await loadEdgeDocWithMeta<Partial<StorefrontDatabase>>(env, CLOUD_STORE_KEY);
    if (!loaded.ok) {
      return jsonResponse({ success: false, error: loaded.error }, 503);
    }
    const db = mergeStoreState(loaded.data);
    return jsonResponse({
      success: true,
      products: db.products,
      companies: db.companies,
      categories: db.categories,
      banners: db.banners,
      ...(Array.isArray(db.homepageSections) ? { homepageSections: db.homepageSections } : {}),
      siteSettings: db.siteSettings,
      updatedAt: db.updatedAt,
      ownerSettings: db.ownerSettings,
      inquiries: db.inquiries,
      persistenceStatus: getEdgePersistenceStatus(env),
    });
  }

function isEdgeSafeMediaUrl(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.length > 4_800_000) return false;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('data:text/') ||
    lower.startsWith('data:image/svg') ||
    lower.includes('<svg') ||
    lower.includes('<script')
  ) {
    return false;
  }
  if (lower.startsWith('data:image/')) {
    return /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed);
  }
  return (
    trimmed.startsWith('/') ||
    /^https:\/\//i.test(trimmed) ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(trimmed)
  );
}

function validateEdgeStorePatch(patch: Partial<StorefrontDatabase>): { ok: boolean; error?: string } {
  if (Array.isArray(patch.products)) {
    for (const p of patch.products) {
      if (!p || typeof p !== 'object') {
        return { ok: false, error: 'بيانات منتج غير صالحة.' };
      }
      if (typeof p.price !== 'number' || !Number.isFinite(p.price) || p.price < 0 || p.price > 10_000_000) {
        return { ok: false, error: `سعر غير صالح للمنتج ${p.id || ''}.` };
      }
      if (typeof p.stock !== 'number' || !Number.isFinite(p.stock) || p.stock < 0 || p.stock > 1_000_000) {
        return { ok: false, error: `كمية مخزون غير صالحة للمنتج ${p.id || ''}.` };
      }
      if (Array.isArray(p.images)) {
        for (const img of p.images) {
          if (!isEdgeSafeMediaUrl(img)) {
            return { ok: false, error: `تم رفض رابط صورة غير آمن أو بصيغة SVG/Script للمنتج ${p.id || ''}.` };
          }
        }
      }
      if (p.sellerType !== undefined && !VALID_EDGE_SELLER_TYPES.has(p.sellerType)) {
        return { ok: false, error: `نوع البائع غير صالح للمنتج ${p.id || ''}.` };
      }
      if (p.productCondition !== undefined && !VALID_EDGE_PRODUCT_CONDITIONS.has(p.productCondition)) {
        return { ok: false, error: `حالة المنتج غير صالحة للمنتج ${p.id || ''}.` };
      }
      if (p.availabilityStatus !== undefined && !VALID_EDGE_AVAILABILITY_STATUSES.has(p.availabilityStatus)) {
        return { ok: false, error: `حالة التوفر غير صالحة للمنتج ${p.id || ''}.` };
      }
      if (
        p.deliveryCost !== undefined &&
        (typeof p.deliveryCost !== 'number' || !Number.isFinite(p.deliveryCost) || p.deliveryCost < 0)
      ) {
        return { ok: false, error: `تكلفة التوصيل غير صالحة للمنتج ${p.id || ''}.` };
      }
      if (p.sellerPhone !== undefined && p.sellerPhone !== null && typeof p.sellerPhone !== 'string') {
        return { ok: false, error: `رقم هاتف البائع غير صالح للمنتج ${p.id || ''}.` };
      }
      if (p.isPhonePublic !== undefined && typeof p.isPhonePublic !== 'boolean') {
        return { ok: false, error: `قيمة إظهار رقم الهاتف غير صالحة للمنتج ${p.id || ''}.` };
      }
      for (const strField of [p.sellerName, p.governorate, p.sellerGovernorate, p.delegation, p.sellerAddress, p.deliveryBy, p.deliveryTime]) {
        if (strField !== undefined && typeof strField !== 'string') {
          return { ok: false, error: `أحد الحقول النصية للبائع غير صالح للمنتج ${p.id || ''}.` };
        }
      }
    }
  }
  if (Array.isArray(patch.companies)) {
    for (const c of patch.companies) {
      if (!c || typeof c !== 'object') {
        return { ok: false, error: 'بيانات شريك غير صالحة.' };
      }
      if (c.sellerType !== undefined && !VALID_EDGE_SELLER_TYPES.has(c.sellerType)) {
        return { ok: false, error: `نوع الشريك غير صالح ${c.id || ''}.` };
      }
      if (c.phone !== undefined && c.phone !== null && typeof c.phone !== 'string') {
        return { ok: false, error: `رقم هاتف الشريك غير صالح ${c.id || ''}.` };
      }
      if (c.isPhonePublic !== undefined && typeof c.isPhonePublic !== 'boolean') {
        return { ok: false, error: `قيمة إظهار هاتف الشريك غير صالحة ${c.id || ''}.` };
      }
      if (
        c.deliveryCost !== undefined &&
        (typeof c.deliveryCost !== 'number' || !Number.isFinite(c.deliveryCost) || c.deliveryCost < 0)
      ) {
        return { ok: false, error: `تكلفة توصيل الشريك غير صالحة ${c.id || ''}.` };
      }
      for (const strField of [c.governorate, c.delegation, c.address, c.deliveryBy]) {
        if (strField !== undefined && typeof strField !== 'string') {
          return { ok: false, error: `أحد الحقول النصية للشريك غير صالح ${c.id || ''}.` };
        }
      }
      if (c.logo && !isEdgeSafeMediaUrl(c.logo)) {
        return { ok: false, error: `شعار الشركة ${c.id || ''} غير آمن.` };
      }
    }
  }
  if (Array.isArray(patch.categories)) {
    for (const cat of patch.categories) {
      if (cat && (cat as any).imageUrl && !isEdgeSafeMediaUrl((cat as any).imageUrl)) {
        return { ok: false, error: `صورة التصنيف ${cat.id || ''} غير آمنة.` };
      }
    }
  }
  if (patch.siteSettings && (patch.siteSettings as any).logoUrl) {
    if (!isEdgeSafeMediaUrl((patch.siteSettings as any).logoUrl)) {
      return { ok: false, error: 'رابط شعار المتجر غير آمن.' };
    }
  }
  return { ok: true };
}

  if (method === 'PUT' && pathname === '/api/admin/store/state') {
    const auth = await requireEdgeAdminAuth(request, env);
    if (!auth.ok) return auth.response;

    const patch = (await request.json().catch(() => null)) as Partial<StorefrontDatabase> | null;
    if (!patch || typeof patch !== 'object') {
      return jsonResponse({ success: false, error: 'بيانات غير صالحة.' }, 400);
    }

    const secCheck = validateEdgeStorePatch(patch);
    if (!secCheck.ok) {
      return jsonResponse({ success: false, error: secCheck.error || 'بيانات غير آمنة.' }, 400);
    }

    let prevProductsSnapshot: Product[] = [];
    let prevBannersSnapshot: PromoBanner[] = [];
    let rejectedOwnerEmailChange = false;

    const mut = await mutateEdgeDocWithRetry<StorefrontDatabase, StorefrontDatabase>(
      env,
      CLOUD_STORE_KEY,
      async (raw) => {
        const current = mergeStoreState(raw);
        prevProductsSnapshot = current.products;
        prevBannersSnapshot = current.banners;

        if (
          patch.ownerSettings &&
          typeof patch.ownerSettings === 'object' &&
          typeof patch.ownerSettings.loginEmail === 'string' &&
          patch.ownerSettings.loginEmail.trim() &&
          patch.ownerSettings.loginEmail.trim().toLowerCase() !==
            (current.ownerSettings.loginEmail || '').trim().toLowerCase()
        ) {
          rejectedOwnerEmailChange = true;
          return { skipWrite: true, result: current };
        }

        const next: StorefrontDatabase = {
          ...current,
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
              p.sellerType && VALID_EDGE_SELLER_TYPES.has(p.sellerType) ? p.sellerType : undefined;
            const productCondition =
              p.productCondition && VALID_EDGE_PRODUCT_CONDITIONS.has(p.productCondition)
                ? p.productCondition
                : undefined;
            const availabilityStatus =
              p.availabilityStatus && VALID_EDGE_AVAILABILITY_STATUSES.has(p.availabilityStatus)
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
              c.sellerType && VALID_EDGE_SELLER_TYPES.has(c.sellerType) ? c.sellerType : undefined;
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
            return normalized;
          });
        }
        if (Array.isArray(patch.categories) && patch.categories.length > 0) {
          const seenCatIds = new Set<string>();
          next.categories = patch.categories
            .filter((c) => {
              if (!c || typeof c.id !== 'string' || !c.id.trim()) return false;
              const k = c.id.trim().toLowerCase();
              if (seenCatIds.has(k)) return false;
              seenCatIds.add(k);
              return true;
            })
            .map((c) => {
              const id = c.id.trim().slice(0, 80);
              const parentId =
                typeof c.parentId === 'string' && c.parentId.trim() && c.parentId.trim() !== id
                  ? c.parentId.trim().slice(0, 80)
                  : undefined;
              return {
                ...c,
                id,
                label: (typeof c.label === 'string' ? c.label.trim() : '') || c.labels?.ar || id,
                ...(parentId ? { parentId } : { parentId: undefined }),
              };
            });
        }
        if (Array.isArray(patch.banners)) next.banners = patch.banners;
        if (Array.isArray(patch.homepageSections)) {
          next.homepageSections = sanitizeHomepageSections(patch.homepageSections);
        }
        if (patch.siteSettings && typeof patch.siteSettings === 'object') {
          next.siteSettings = {
            ...next.siteSettings,
            ...patch.siteSettings,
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
            deliveryTimeEstimate: mergeMultilingual(
              next.siteSettings.deliveryTimeEstimate,
              patch.siteSettings.deliveryTimeEstimate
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
          };
        }
        if (Array.isArray(patch.companies)) {
          next.companies = next.companies.map((comp) => resolveCompanyInfo(comp, next.siteSettings));
          const companyMap = new Map(next.companies.map((c) => [c.id, c]));
          next.products = next.products.map((prod) => {
            const matched = companyMap.get(prod.companyId);
            const synced = matched ? applyEdgeCompanyInfoToProduct(prod, matched) : prod;
            return resolveSellerInfo(synced, next.siteSettings);
          });
        } else if (Array.isArray(patch.products)) {
          const companyMap = new Map(next.companies.map((c) => [c.id, c]));
          next.products = next.products.map((prod) => {
            const matched = companyMap.get(prod.companyId);
            const enriched =
              matched && !prod.sellerType && !prod.sellerGovernorate
                ? applyEdgeCompanyInfoToProduct(prod, matched)
                : prod;
            return resolveSellerInfo(enriched, next.siteSettings);
          });
        }
        if (patch.ownerSettings && typeof patch.ownerSettings === 'object') {
          next.ownerSettings = {
            ...next.ownerSettings,
            ...patch.ownerSettings,
            loginEmail: current.ownerSettings.loginEmail,
            bio: mergeMultilingual(next.ownerSettings.bio, patch.ownerSettings.bio),
          };
        }
        if (Array.isArray(patch.inquiries)) next.inquiries = patch.inquiries;

        return { nextDoc: next, result: next };
      }
    );

    if (rejectedOwnerEmailChange) {
      return jsonResponse(
        {
          success: false,
          error:
            'لا يمكن تغيير البريد المعتمد لاستعادة الملكية من الجلسة الإدارية العادية؛ يتطلب ذلك تحققاً مستقلاً عبر مركز أمان المالك.',
        },
        403
      );
    }

    if (!mut.ok || !mut.result) {
      return jsonResponse({ success: false, error: mut.error }, mut.statusCode || 503);
    }

    const savedState = mut.result;
    const catSync = await syncEdgeCatalogSnapshot(env, savedState.products, { replaceAll: true });
    if (!catSync.ok) {
      return jsonResponse(
        { success: false, error: catSync.error || 'تعذر مزامنة أسعار الكاتالوج في محرك الدفع.' },
        catSync.statusCode || 503
      );
    }

    const changedSections: string[] = [];
    if (Array.isArray(patch.products)) changedSections.push('المنتجات');
    if (Array.isArray(patch.categories)) changedSections.push('التصنيفات');
    if (Array.isArray(patch.companies)) changedSections.push('الشركات');
    if (Array.isArray(patch.banners)) changedSections.push('البانرات');
    if (patch.siteSettings) changedSections.push('إعدادات المتجر');
    if (patch.ownerSettings) changedSections.push('إعدادات المالك');

    const tasks: Array<Promise<void>> = [
      appendEdgeAdminNotification(env, {
        category: 'activity',
        severity: 'info',
        title: '⚙️ تحديث في غرفة التحكم',
        body:
          changedSections.length > 0
            ? `تم تحديث وحفظ: ${changedSections.join('، ')}`
            : 'تم حفظ تعديلات المتجر بشكل دائم.',
        url: '/owner/dashboard',
      }),
    ];

    if (Array.isArray(patch.products) && savedState.products.length > prevProductsSnapshot.length) {
      const newest = savedState.products.find((p) => !prevProductsSnapshot.some((old) => old.id === p.id));
      if (newest) {
        tasks.push(
          appendEdgePublicAnnouncement(env, {
            tag: 'منتج جديد',
            title: `🆕 منتج جديد في NIAPOLOR: ${newest.name?.ar || newest.name?.en || newest.name?.fr || 'منتج جديد'}`,
            body: `متوفر الآن بسعر ${newest.price} د.ت — اطلبه الآن مع التوصيل لكافة الولايات.`,
            url: `/?product=${encodeURIComponent(newest.id)}`,
          })
        );
      }
    } else if (Array.isArray(patch.banners) && savedState.banners.length > prevBannersSnapshot.length) {
      const newestBanner = savedState.banners.find((b) => !prevBannersSnapshot.some((old) => old.id === b.id));
      if (newestBanner && newestBanner.active) {
        tasks.push(
          appendEdgePublicAnnouncement(env, {
            tag: newestBanner.tag || 'عرض جديد',
            title: `🔥 ${newestBanner.title}`,
            body: newestBanner.subtitle || 'اكتشف العروض الجديدة في NIAPOLOR الآن.',
            url: '/',
          })
        );
      }
    }

    const joined = Promise.all(tasks);
    if (waitUntil) waitUntil(joined);
    else await joined;

    return jsonResponse({
      success: true,
      products: savedState.products,
      companies: savedState.companies,
      categories: savedState.categories,
      banners: savedState.banners,
      siteSettings: savedState.siteSettings,
      updatedAt: savedState.updatedAt,
      ownerSettings: savedState.ownerSettings,
      inquiries: savedState.inquiries,
      persistenceStatus: getEdgePersistenceStatus(env),
    });
  }

  const reviewMatch = pathname.match(/^\/api\/store\/products\/([^/]+)\/reviews$/);
  if (method === 'POST' && reviewMatch) {
    const ip = getEdgeClientIp(request);
    const rate = checkEdgeSlidingWindowLimit('productReview', ip, 15, 60_000);
    if (!rate.allowed) {
      return jsonResponse(
        { success: false, error: `تم تجاوز الحد المسموح، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` },
        429
      );
    }

    const productId = decodeURIComponent(reviewMatch[1]);
    const body = (await request.json().catch(() => ({}))) as {
      authorName?: string;
      customerName?: string;
      rating?: number;
      comment?: string;
      verifiedPurchase?: boolean;
      orderTrackingNumber?: string;
      orderPhone?: string;
    };
    const custSess = await verifyEdgeCustomerSession(request, env);
    const custUser = custSess ? await getEdgeCustomerById(env, custSess.customerId) : null;

    const comment = String(body.comment || '').trim().slice(0, 1000);
    const authorName =
      String(body.authorName || body.customerName || custUser?.fullName || '').trim().slice(0, 80) ||
      'زائر NIAPOLOR';

    if (
      /<[^>]*>|<script|<iframe|javascript:|onerror=|onload=/i.test(comment) ||
      /<[^>]*>|<script|<iframe|javascript:|onerror=|onload=/i.test(authorName)
    ) {
      return jsonResponse(
        { success: false, error: 'يُمنع إدخال وسوم HTML أو رموز برمجية غير صالحة في التقييم.' },
        400
      );
    }
    if (!comment || comment.length < 4) {
      return jsonResponse({ success: false, error: 'يرجى كتابة تقييم واضح لا يقل عن 4 أحرف.' }, 400);
    }

    const rating = Math.min(5, Math.max(1, Math.round(Number(body.rating) || 5)));
    const verifiedPurchase = await hasVerifiedCustomerPurchaseEdge(env, {
      productId,
      customerId: custUser?.id,
      customerPhone: custUser?.phone,
      orderTrackingNumber: typeof body.orderTrackingNumber === 'string' ? body.orderTrackingNumber : undefined,
      orderPhone: typeof body.orderPhone === 'string' ? body.orderPhone : undefined,
    });

    const mut = await mutateEdgeDocWithRetry<
      StorefrontDatabase,
      { notFound?: boolean; duplicate?: boolean; product?: Product }
    >(env, CLOUD_STORE_KEY, async (raw) => {
      const db = mergeStoreState(raw);
      const prod = db.products.find((p) => p.id === productId);
      if (!prod) return { skipWrite: true, result: { notFound: true } };

      const normalizedComment = comment.toLowerCase();
      if ((prod.reviews || []).slice(0, 15).some((r) => String(r.comment || '').trim().toLowerCase() === normalizedComment)) {
        return { skipWrite: true, result: { duplicate: true } };
      }

      const newRev = {
        id: `rev_${Date.now()}`,
        authorName,
        rating,
        comment,
        date: new Date().toISOString().split('T')[0],
        verifiedPurchase,
        ...(custUser?.id ? { customerId: custUser.id } : {}),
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
      return {
        nextDoc: {
          ...db,
          products: db.products.map((p) => (p.id === productId ? updatedProduct : p)),
          updatedAt: new Date().toISOString(),
        },
        result: { product: updatedProduct },
      };
    });

    if (!mut.ok) return jsonResponse({ success: false, error: mut.error }, mut.statusCode || 503);
    if (mut.result?.notFound) return jsonResponse({ success: false, error: 'المنتج غير موجود.' }, 404);
    if (mut.result?.duplicate) return jsonResponse({ success: false, error: 'تم تسجيل هذا التعليق مسبقاً لهذا المنتج.' }, 409);

    const notifTask = appendEdgeAdminNotification(env, {
      category: 'activity',
      severity: 'info',
      title: `⭐ تقييم جديد (${rating}/5)${verifiedPurchase ? ' — مشتري موثق' : ''}`,
      body: `المنتج: ${mut.result?.product?.name?.ar || productId} — ${authorName}`,
      url: '/owner/dashboard',
    });
    if (waitUntil) waitUntil(notifTask);
    else await notifTask;

    return jsonResponse({ success: true, product: mut.result?.product, review: mut.result?.product?.reviews?.[0] });
  }

  if (method === 'POST' && pathname === '/api/store/inquiries') {
    const ip = getEdgeClientIp(request);
    const rate = checkEdgeSlidingWindowLimit('inquiries', ip, 10, 60_000);
    if (!rate.allowed) {
      return jsonResponse(
        { success: false, error: `تم تجاوز الحد المسموح، يرجى الانتظار ${rate.retryAfterSeconds} ثانية.` },
        429
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      senderName?: string;
      email?: string;
      phone?: string;
      subject?: string;
      message?: string;
    };
    const senderName = (body.senderName || '').trim().slice(0, 120);
    const phone = (body.phone || '').trim().slice(0, 30);
    const email = (body.email || '').trim().slice(0, 120);
    const subject = (body.subject || '').trim().slice(0, 200);
    const message = (body.message || '').trim().slice(0, 2000);

    if (!senderName || !phone || !message) {
      return jsonResponse({ success: false, error: 'يرجى إكمال الاسم ورقم الهاتف ونص الرسالة.' }, 400);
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

    const mut = await mutateEdgeDocWithRetry<StorefrontDatabase, ContactInquiry>(
      env,
      CLOUD_STORE_KEY,
      async (raw) => {
        const db = mergeStoreState(raw);
        return {
          nextDoc: {
            ...db,
            inquiries: [inquiry, ...db.inquiries].slice(0, 200),
            updatedAt: new Date().toISOString(),
          },
          result: inquiry,
        };
      }
    );

    if (!mut.ok) return jsonResponse({ success: false, error: mut.error }, mut.statusCode || 503);

    const notifTask = appendEdgeAdminNotification(env, {
      category: 'support',
      severity: 'info',
      title: '📩 استفسار جديد من صفحة اتصل بنا',
      body: `${inquiry.senderName}: ${inquiry.subject}`,
      url: '/owner/dashboard',
    });
    if (waitUntil) waitUntil(notifTask);
    else await notifTask;

    return jsonResponse({ success: true, inquiry: mut.result });
  }

  const inqReplyMatch = pathname.match(/^\/api\/admin\/store\/inquiries\/([^/]+)\/reply$/);
  if (method === 'POST' && inqReplyMatch) {
    const auth = await requireEdgeAdminAuth(request, env);
    if (!auth.ok) return auth.response;

    const inquiryId = decodeURIComponent(inqReplyMatch[1]);
    const body = (await request.json().catch(() => ({}))) as { reply?: string };
    const cleanReply = (body.reply || '').trim().slice(0, 2000);
    if (!cleanReply) {
      return jsonResponse({ success: false, error: 'يرجى كتابة نص الرد.' }, 400);
    }

    const mut = await mutateEdgeDocWithRetry<
      StorefrontDatabase,
      { notFound?: boolean; inquiry?: ContactInquiry }
    >(env, CLOUD_STORE_KEY, async (raw) => {
      const db = mergeStoreState(raw);
      const existing = db.inquiries.find((i) => i.id === inquiryId);
      if (!existing) return { skipWrite: true, result: { notFound: true } };
      const updated: ContactInquiry = {
        ...existing,
        read: true,
        reply: cleanReply,
        repliedAt: new Date().toISOString(),
      };
      return {
        nextDoc: {
          ...db,
          inquiries: db.inquiries.map((i) => (i.id === inquiryId ? updated : i)),
          updatedAt: new Date().toISOString(),
        },
        result: { inquiry: updated },
      };
    });

    if (!mut.ok) return jsonResponse({ success: false, error: mut.error }, mut.statusCode || 503);
    if (mut.result?.notFound) return jsonResponse({ success: false, error: 'الرسالة غير موجودة.' }, 404);
    return jsonResponse({ success: true, inquiry: mut.result?.inquiry });
  }

  return null;
}
