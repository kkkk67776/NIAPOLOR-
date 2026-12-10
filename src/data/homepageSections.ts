import type {
  CategoryItem,
  HomepageSectionConfig,
  HomepageSectionLayout,
  HomepageSectionSortBy,
  HomepageSectionType,
  HomepageSectionViewAllRoute,
  Language,
  MultilingualText,
  NavigationItemConfig,
  Product,
} from '../types';
import { getCategoryDescendantIds } from './marketplaceCategories';

export interface HomepageSectionTypeMeta {
  type: HomepageSectionType;
  icon: string;
  defaultLayout: HomepageSectionLayout;
  defaultViewAllRoute: HomepageSectionViewAllRoute;
  defaultTitle: MultilingualText;
  defaultSubtitle: MultilingualText;
  supportsCategoriesOnly?: boolean;
}

export const HOMEPAGE_SECTION_TYPES: HomepageSectionTypeMeta[] = [
  {
    type: 'shop_by_category',
    icon: '🗂️',
    defaultLayout: 'category_strip',
    defaultViewAllRoute: 'categories',
    supportsCategoriesOnly: true,
    defaultTitle: { ar: 'تسوّق حسب الفئة', fr: 'Explorer par catégorie', en: 'Shop by Category' },
    defaultSubtitle: {
      ar: 'اختر الفئة المناسبة للوصول السريع إلى المنتجات',
      fr: 'Parcourez nos rayons principaux en un clic',
      en: 'Browse our main marketplace categories',
    },
  },
  {
    type: 'featured_products',
    icon: '✨',
    defaultLayout: 'carousel',
    defaultViewAllRoute: 'exclusive-offers',
    defaultTitle: { ar: 'منتجات مميزة وعروض حصرية', fr: 'Produits vedettes & offres exclusives', en: 'Featured Products & Exclusive Offers' },
    defaultSubtitle: {
      ar: 'اختيارات NIAPOLOR المميزة بأفضل قيمة وجودة',
      fr: 'La sélection phare NIAPOLOR au meilleur rapport qualité-prix',
      en: 'Handpicked highlights with top value and quality',
    },
  },
  {
    type: 'best_sellers',
    icon: '🏆',
    defaultLayout: 'ranked_grid',
    defaultViewAllRoute: 'best-sellers',
    defaultTitle: { ar: 'الأكثر مبيعاً', fr: 'Meilleures ventes', en: 'Best Sellers' },
    defaultSubtitle: {
      ar: 'المنتجات الأعلى تقييماً وطلباً من عملائنا',
      fr: 'Les articles les plus demandés et mieux notés',
      en: 'Top-rated and most requested products by our customers',
    },
  },
  {
    type: 'trending_now',
    icon: '🔥',
    defaultLayout: 'carousel',
    defaultViewAllRoute: 'best-sellers',
    defaultTitle: { ar: 'الرائج الآن', fr: 'Tendances du moment', en: 'Trending Now' },
    defaultSubtitle: {
      ar: 'اكتشف ما يتسوقه العملاء اليوم',
      fr: 'Découvrez ce qui fait sensation aujourd’hui',
      en: 'Discover what shoppers are loving today',
    },
  },
  {
    type: 'recommended_for_you',
    icon: '🎯',
    defaultLayout: 'compact_carousel',
    defaultViewAllRoute: 'suggested',
    defaultTitle: { ar: 'مقترحة لك', fr: 'Recommandé pour vous', en: 'Recommended for You' },
    defaultSubtitle: {
      ar: 'تشكيلة مختارة بعناية من مختلف الأقسام',
      fr: 'Une sélection variée issue de tous nos rayons',
      en: 'A curated mix across all store categories',
    },
  },
  {
    type: 'new_arrivals',
    icon: '🆕',
    defaultLayout: 'carousel',
    defaultViewAllRoute: 'catalog',
    defaultTitle: { ar: 'وصل حديثاً', fr: 'Nouveautés', en: 'New Arrivals' },
    defaultSubtitle: {
      ar: 'أحدث المنتجات المضافة إلى المتجر',
      fr: 'Les derniers articles ajoutés au catalogue',
      en: 'The latest products added to our catalog',
    },
  },
  {
    type: 'exclusive_deals',
    icon: '💎',
    defaultLayout: 'carousel',
    defaultViewAllRoute: 'exclusive-offers',
    defaultTitle: { ar: 'عروض حصرية', fr: 'Offres exclusives', en: 'Exclusive Deals' },
    defaultSubtitle: {
      ar: 'تخفيضات خاصة متوفرة لفترة محدودة',
      fr: 'Remises spéciales disponibles en exclusivité',
      en: 'Special discounts available exclusively on NIAPOLOR',
    },
  },
  {
    type: 'flash_deals',
    icon: '⚡',
    defaultLayout: 'carousel',
    defaultViewAllRoute: 'exclusive-offers',
    defaultTitle: { ar: 'عروض فلاش', fr: 'Ventes flash', en: 'Flash Deals' },
    defaultSubtitle: {
      ar: 'أقوى نسب الخصم المتاحة حالياً',
      fr: 'Nos plus fortes réductions du moment',
      en: 'Biggest percentage savings available right now',
    },
  },
  {
    type: 'limited_time_offers',
    icon: '⏳',
    defaultLayout: 'compact_carousel',
    defaultViewAllRoute: 'exclusive-offers',
    defaultTitle: { ar: 'عروض لفترة محدودة', fr: 'Offres à durée limitée', en: 'Limited-Time Offers' },
    defaultSubtitle: {
      ar: 'اغتنم الفرصة قبل نفاد الكمية',
      fr: 'Profitez-en avant épuisement des stocks',
      en: 'Grab these offers before stock runs out',
    },
  },
  {
    type: 'top_picks',
    icon: '⭐',
    defaultLayout: 'product_grid',
    defaultViewAllRoute: 'best-sellers',
    defaultTitle: { ar: 'أفضل الاختيارات', fr: 'Nos coups de cœur', en: 'Top Picks' },
    defaultSubtitle: {
      ar: 'منتجات موثوقة بتقييمات ممتازة',
      fr: 'Des références fiables aux excellents avis',
      en: 'Trusted products with standout ratings',
    },
  },
  {
    type: 'special_collections',
    icon: '🎁',
    defaultLayout: 'product_grid',
    defaultViewAllRoute: 'catalog',
    defaultTitle: { ar: 'تشكيلات خاصة', fr: 'Collections spéciales', en: 'Special Collections' },
    defaultSubtitle: {
      ar: 'مجموعات منسّقة لتناسب احتياجاتك',
      fr: 'Des collections pensées pour vos besoins',
      en: 'Curated collections tailored for your needs',
    },
  },
  {
    type: 'recently_viewed',
    icon: '👀',
    defaultLayout: 'compact_carousel',
    defaultViewAllRoute: 'catalog',
    defaultTitle: { ar: 'شاهدته مؤخراً', fr: 'Vus récemment', en: 'Recently Viewed' },
    defaultSubtitle: {
      ar: 'عودة سريعة إلى المنتجات التي تصفحتها',
      fr: 'Retrouvez rapidement vos derniers articles consultés',
      en: 'Quickly return to products you explored',
    },
  },
  {
    type: 'you_may_also_like',
    icon: '💡',
    defaultLayout: 'compact_carousel',
    defaultViewAllRoute: 'suggested',
    defaultTitle: { ar: 'قد يعجبك أيضاً', fr: 'Vous aimerez aussi', en: 'You May Also Like' },
    defaultSubtitle: {
      ar: 'اقتراحات إضافية بجودة مضمونة',
      fr: 'D’autres idées sélectionnées pour vous',
      en: 'More quality picks you might love',
    },
  },
  {
    type: 'frequently_bought_together',
    icon: '🛍️',
    defaultLayout: 'compact_carousel',
    defaultViewAllRoute: 'catalog',
    defaultTitle: { ar: 'يُشترى معاً غالباً', fr: 'Fréquemment achetés ensemble', en: 'Frequently Bought Together' },
    defaultSubtitle: {
      ar: 'منتجات متكاملة يختارها العملاء معاً',
      fr: 'Des articles complémentaires prisés par nos clients',
      en: 'Complementary items shoppers pair together',
    },
  },
  {
    type: 'back_in_stock',
    icon: '📦',
    defaultLayout: 'carousel',
    defaultViewAllRoute: 'catalog',
    defaultTitle: { ar: 'متوفر من جديد', fr: 'De retour en stock', en: 'Back in Stock' },
    defaultSubtitle: {
      ar: 'منتجات متاحة للشحن الفوري الآن',
      fr: 'Disponibles dès maintenant pour expédition rapide',
      en: 'Ready to ship right now',
    },
  },
  {
    type: 'price_drops',
    icon: '📉',
    defaultLayout: 'carousel',
    defaultViewAllRoute: 'exclusive-offers',
    defaultTitle: { ar: 'انخفاض الأسعار', fr: 'Baisses de prix', en: 'Price Drops' },
    defaultSubtitle: {
      ar: 'منتجات انخفض سعرها حديثاً',
      fr: 'Articles récemment remisés',
      en: 'Products with fresh price reductions',
    },
  },
  {
    type: 'custom_collection',
    icon: '🧩',
    defaultLayout: 'product_grid',
    defaultViewAllRoute: 'catalog',
    defaultTitle: { ar: 'تشكيلة مخصصة', fr: 'Collection personnalisée', en: 'Custom Collection' },
    defaultSubtitle: {
      ar: 'منتجات مختارة يدوياً من لوحة التحكم',
      fr: 'Sélection manuelle depuis le panneau d’administration',
      en: 'Hand-selected products from the Admin Panel',
    },
  },
];

export const HOMEPAGE_SECTION_TYPE_MAP: Record<HomepageSectionType, HomepageSectionTypeMeta> =
  Object.fromEntries(HOMEPAGE_SECTION_TYPES.map((m) => [m.type, m])) as Record<
    HomepageSectionType,
    HomepageSectionTypeMeta
  >;

export const VALID_SECTION_TYPES = new Set<HomepageSectionType>(
  HOMEPAGE_SECTION_TYPES.map((m) => m.type)
);

export const VALID_SECTION_LAYOUTS = new Set<HomepageSectionLayout>([
  'category_strip',
  'carousel',
  'ranked_grid',
  'compact_carousel',
  'product_grid',
]);

export const VALID_VIEW_ALL_ROUTES = new Set<HomepageSectionViewAllRoute>([
  'none',
  'categories',
  'exclusive-offers',
  'best-sellers',
  'suggested',
  'catalog',
]);

export const VALID_SECTION_SORT_BY = new Set<HomepageSectionSortBy>([
  'default',
  'newest',
  'price_asc',
  'price_desc',
  'rating_desc',
  'discount_desc',
  'stock_asc',
  'stock_desc',
  'delivery_asc',
  'manual_order',
]);

export const HOMEPAGE_BEST_SELLERS_MAX_ITEMS = 3;

/**
 * Default read-only fallback mirroring the exact existing 4 NIAPOLOR homepage sections.
 * Used ONLY when no `homepageSections` have been saved yet in production persistence.
 * Never written automatically to Firestore unless the Owner explicitly saves from Admin Panel.
 */
export const DEFAULT_HOMEPAGE_SECTIONS: HomepageSectionConfig[] = [
  {
    id: 'sec_shop_by_category',
    type: 'shop_by_category',
    title: { ar: 'تسوّق حسب الفئة', fr: 'Explorer par catégorie', en: 'Shop by Category' },
    subtitle: {
      ar: 'اختر الفئة المناسبة للوصول السريع إلى المنتجات',
      fr: 'Parcourez nos rayons principaux en un clic',
      en: 'Browse our main marketplace categories',
    },
    enabled: true,
    visible: true,
    order: 1,
    layout: 'category_strip',
    maxItems: 12,
    selectionMode: 'auto',
    viewAllRoute: 'categories',
  },
  {
    id: 'sec_featured_products',
    type: 'featured_products',
    title: { ar: 'منتجات مميزة وعروض حصرية', fr: 'Produits vedettes & offres exclusives', en: 'Featured & Exclusive Offers' },
    subtitle: {
      ar: 'اختيارات NIAPOLOR المميزة بأفضل قيمة وجودة',
      fr: 'La sélection phare NIAPOLOR au meilleur prix',
      en: 'Handpicked highlights with top value and quality',
    },
    enabled: true,
    visible: true,
    order: 2,
    layout: 'carousel',
    maxItems: 6,
    selectionMode: 'auto',
    viewAllRoute: 'exclusive-offers',
  },
  {
    id: 'sec_best_sellers',
    type: 'best_sellers',
    title: { ar: 'الأكثر مبيعاً', fr: 'Meilleures ventes', en: 'Best Sellers' },
    subtitle: {
      ar: 'المنتجات الأعلى تقييماً وطلباً من عملائنا',
      fr: 'Les articles les plus demandés et mieux notés',
      en: 'Top-rated and most requested products',
    },
    enabled: true,
    visible: true,
    order: 3,
    layout: 'ranked_grid',
    maxItems: HOMEPAGE_BEST_SELLERS_MAX_ITEMS,
    selectionMode: 'auto',
    viewAllRoute: 'best-sellers',
  },
  {
    id: 'sec_recommended_for_you',
    type: 'recommended_for_you',
    title: { ar: 'مقترحة لك', fr: 'Recommandé pour vous', en: 'Recommended for You' },
    subtitle: {
      ar: 'تشكيلة مختارة بعناية من مختلف الأقسام',
      fr: 'Une sélection variée de tous nos rayons',
      en: 'A curated mix across all categories',
    },
    enabled: true,
    visible: true,
    order: 4,
    layout: 'compact_carousel',
    maxItems: 6,
    selectionMode: 'auto',
    viewAllRoute: 'suggested',
  },
];

export const DEFAULT_HEADER_NAV_ITEMS: NavigationItemConfig[] = [
  { id: 'nav_store', route: 'store', labels: { ar: 'الرئيسية', fr: 'Accueil', en: 'Home' }, enabled: true, order: 1 },
  { id: 'nav_categories', route: 'categories', labels: { ar: 'الأقسام', fr: 'Catégories', en: 'Categories' }, enabled: true, order: 2 },
  { id: 'nav_offers', route: 'exclusive-offers', labels: { ar: 'العروض', fr: 'Offres', en: 'Deals' }, enabled: true, order: 3 },
  { id: 'nav_companies', route: 'companies', labels: { ar: 'الشركاء', fr: 'Partenaires', en: 'Sellers' }, enabled: true, order: 4 },
  { id: 'nav_orders', route: 'my_orders', labels: { ar: 'تتبّع طلبي', fr: 'Suivi', en: 'Track Order' }, enabled: true, order: 5 },
  { id: 'nav_contact', route: 'contact', labels: { ar: 'اتصل بنا', fr: 'Contact', en: 'Contact' }, enabled: true, order: 6 },
];

export function resolveMlText(
  ml: Partial<MultilingualText> | undefined,
  language: Language,
  fallback = ''
): string {
  if (!ml || typeof ml !== 'object') return fallback;
  return (
    ml[language]?.trim() ||
    ml.ar?.trim() ||
    ml.fr?.trim() ||
    ml.en?.trim() ||
    fallback
  );
}

export function sanitizeHomepageSections(raw: unknown): HomepageSectionConfig[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const clean: HomepageSectionConfig[] = [];

  for (let i = 0; i < raw.length && clean.length < 60; i++) {
    const item = raw[i] as Partial<HomepageSectionConfig> | null;
    if (!item || typeof item !== 'object') continue;
    const rawId = typeof item.id === 'string' ? item.id.trim() : '';
    if (!rawId) continue;
    const id = rawId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
    if (!id || seen.has(id.toLowerCase())) continue;
    seen.add(id.toLowerCase());

    const type: HomepageSectionType = VALID_SECTION_TYPES.has(item.type as HomepageSectionType)
      ? (item.type as HomepageSectionType)
      : 'custom_collection';
    const meta = HOMEPAGE_SECTION_TYPE_MAP[type];

    const layout: HomepageSectionLayout = VALID_SECTION_LAYOUTS.has(item.layout as HomepageSectionLayout)
      ? (item.layout as HomepageSectionLayout)
      : meta.defaultLayout;

    const viewAllRoute: HomepageSectionViewAllRoute = VALID_VIEW_ALL_ROUTES.has(
      item.viewAllRoute as HomepageSectionViewAllRoute
    )
      ? (item.viewAllRoute as HomepageSectionViewAllRoute)
      : meta.defaultViewAllRoute;

    const cleanMl = (src: unknown, def?: MultilingualText, maxLen = 140): MultilingualText => {
      const obj = src && typeof src === 'object' ? (src as Partial<MultilingualText>) : {};
      return {
        ar: typeof obj.ar === 'string' ? obj.ar.trim().slice(0, maxLen) : def?.ar || '',
        fr: typeof obj.fr === 'string' ? obj.fr.trim().slice(0, maxLen) : def?.fr || '',
        en: typeof obj.en === 'string' ? obj.en.trim().slice(0, maxLen) : def?.en || '',
      };
    };

    const title = cleanMl(item.title, meta.defaultTitle, 120);
    if (!title.ar && !title.fr && !title.en) {
      title.ar = meta.defaultTitle.ar;
      title.fr = meta.defaultTitle.fr;
      title.en = meta.defaultTitle.en;
    }
    const subtitle = cleanMl(item.subtitle, { ar: '', fr: '', en: '' }, 220);
    const hasSubtitle = Boolean(subtitle.ar || subtitle.fr || subtitle.en);

    const badgeText = cleanMl(item.badgeText, { ar: '', fr: '', en: '' }, 40);
    const hasBadge = Boolean(badgeText.ar || badgeText.fr || badgeText.en);

    const maxItemsRaw = Number(item.maxItems);
    const defaultMaxItems =
      type === 'shop_by_category'
        ? 12
        : type === 'best_sellers' || id === 'sec_best_sellers'
        ? HOMEPAGE_BEST_SELLERS_MAX_ITEMS
        : 6;
    const parsedMaxItems = Number.isFinite(maxItemsRaw)
      ? Math.max(1, Math.min(24, Math.round(maxItemsRaw)))
      : defaultMaxItems;
    const maxItems =
      type === 'best_sellers' || id === 'sec_best_sellers'
        ? Math.min(parsedMaxItems, HOMEPAGE_BEST_SELLERS_MAX_ITEMS)
        : parsedMaxItems;

    const orderRaw = Number(item.order);
    const order = Number.isFinite(orderRaw) ? Math.round(orderRaw) : i + 1;

    const productIds = Array.isArray(item.productIds)
      ? Array.from(
          new Set(
            item.productIds
              .filter((pid): pid is string => typeof pid === 'string' && pid.trim().length > 0)
              .map((pid) => pid.trim().slice(0, 80))
          )
        ).slice(0, 48)
      : undefined;

    const categoryIds = Array.isArray(item.categoryIds)
      ? Array.from(
          new Set(
            item.categoryIds
              .filter((cid): cid is string => typeof cid === 'string' && cid.trim().length > 0)
              .map((cid) => cid.trim().slice(0, 80))
          )
        ).slice(0, 40)
      : undefined;

    const companyIds = Array.isArray(item.companyIds)
      ? Array.from(
          new Set(
            item.companyIds
              .filter((cid): cid is string => typeof cid === 'string' && cid.trim().length > 0)
              .map((cid) => cid.trim().slice(0, 80))
          )
        ).slice(0, 40)
      : undefined;

    const templateId =
      typeof item.templateId === 'string' && item.templateId.trim()
        ? item.templateId.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80)
        : undefined;

    const sortBy: HomepageSectionSortBy | undefined =
      typeof item.sortBy === 'string' && VALID_SECTION_SORT_BY.has(item.sortBy as HomepageSectionSortBy)
        ? (item.sortBy as HomepageSectionSortBy)
        : undefined;

    const parseFiniteOpt = (v: unknown, min: number, max: number): number | undefined => {
      if (v === undefined || v === null || v === '') return undefined;
      const n = Number(v);
      if (!Number.isFinite(n)) return undefined;
      return Math.max(min, Math.min(max, n));
    };

    const minPrice = parseFiniteOpt(item.minPrice, 0, 1_000_000);
    const maxPrice = parseFiniteOpt(item.maxPrice, 0, 1_000_000);
    const minRating = parseFiniteOpt(item.minRating, 0, 5);
    const maxStock = parseFiniteOpt(item.maxStock, 1, 100_000);
    const maxDeliveryDays = parseFiniteOpt(item.maxDeliveryDays, 1, 90);

    clean.push({
      id,
      type,
      ...(templateId ? { templateId } : {}),
      title,
      ...(hasSubtitle ? { subtitle } : {}),
      enabled: item.enabled !== false,
      visible: item.visible !== false,
      order,
      layout: type === 'shop_by_category' ? 'category_strip' : layout,
      maxItems,
      selectionMode: item.selectionMode === 'manual' ? 'manual' : 'auto',
      ...(sortBy && sortBy !== 'default' ? { sortBy } : {}),
      ...(productIds && productIds.length > 0 ? { productIds } : {}),
      ...(categoryIds && categoryIds.length > 0 ? { categoryIds } : {}),
      ...(companyIds && companyIds.length > 0 ? { companyIds } : {}),
      ...(minPrice !== undefined ? { minPrice } : {}),
      ...(maxPrice !== undefined ? { maxPrice } : {}),
      ...(minRating !== undefined ? { minRating } : {}),
      ...(maxStock !== undefined ? { maxStock: Math.round(maxStock) } : {}),
      ...(maxDeliveryDays !== undefined ? { maxDeliveryDays: Math.round(maxDeliveryDays) } : {}),
      ...(item.onlyDiscounted === true ? { onlyDiscounted: true } : {}),
      ...(item.onlyInStock === true ? { onlyInStock: true } : {}),
      ...(item.onlyFeatured === true ? { onlyFeatured: true } : {}),
      viewAllRoute,
      ...(hasBadge ? { badgeText } : {}),
      ...(typeof item.updatedAt === 'string' && item.updatedAt.trim()
        ? { updatedAt: item.updatedAt.trim().slice(0, 40) }
        : {}),
    });
  }

  return clean.sort((a, b) => a.order - b.order);
}

export function sortHomepageSections(sections: HomepageSectionConfig[]): HomepageSectionConfig[] {
  return sections
    .map((s, idx) => ({ s, idx }))
    .sort((a, b) => (a.s.order !== b.s.order ? a.s.order - b.s.order : a.idx - b.idx))
    .map((e) => e.s);
}

function getDiscountPct(p: Product): number {
  if (!p.originalPrice || p.originalPrice <= p.price) return 0;
  return ((p.originalPrice - p.price) / p.originalPrice) * 100;
}

function applyExplicitSort(pool: Product[], sortBy: HomepageSectionSortBy): Product[] {
  switch (sortBy) {
    case 'newest':
      return pool.slice().reverse();
    case 'price_asc':
      return pool.slice().sort((a, b) => (a.price || 0) - (b.price || 0));
    case 'price_desc':
      return pool.slice().sort((a, b) => (b.price || 0) - (a.price || 0));
    case 'rating_desc':
      return pool
        .slice()
        .sort(
          (a, b) =>
            (b.rating || 0) * 10 + (b.reviewCount || 0) - ((a.rating || 0) * 10 + (a.reviewCount || 0))
        );
    case 'discount_desc':
      return pool.slice().sort((a, b) => getDiscountPct(b) - getDiscountPct(a));
    case 'stock_asc':
      return pool.slice().sort((a, b) => (a.stock || 0) - (b.stock || 0));
    case 'stock_desc':
      return pool.slice().sort((a, b) => (b.stock || 0) - (a.stock || 0));
    case 'delivery_asc':
      return pool.slice().sort((a, b) => (a.deliveryTimeDays || 99) - (b.deliveryTimeDays || 99));
    case 'manual_order':
    case 'default':
    default:
      return pool;
  }
}

/**
 * Resolves the exact list of real active products for any HomepageSectionConfig.
 * Never fabricates products or fills empty manual/strict-filter sections with unrelated items.
 */
export function resolveSectionProducts(
  section: HomepageSectionConfig,
  allProducts: Product[],
  allCategories: CategoryItem[],
  recentlyViewedIds: string[] = [],
  hideOutOfStock = false
): Product[] {
  const active = allProducts.filter((p) => p && p.active && (!hideOutOfStock || p.stock > 0));
  if (active.length === 0) return [];

  const rawLimit = Math.max(1, Math.min(24, section.maxItems || 6));
  const isBestSellersSection =
    section.type === 'best_sellers' || section.id === 'sec_best_sellers';
  const limit = isBestSellersSection
    ? Math.min(rawLimit, HOMEPAGE_BEST_SELLERS_MAX_ITEMS)
    : rawLimit;

  // Strict manual selection: return ONLY explicitly selected active products (empty stays hidden on storefront)
  if (section.selectionMode === 'manual') {
    if (!Array.isArray(section.productIds) || section.productIds.length === 0) {
      return [];
    }
    const byId = new Map(active.map((p) => [p.id, p]));
    const picked: Product[] = [];
    for (const id of section.productIds) {
      const found = byId.get(id);
      if (found) picked.push(found);
    }
    const sorted =
      section.sortBy && section.sortBy !== 'default' && section.sortBy !== 'manual_order'
        ? applyExplicitSort(picked, section.sortBy)
        : picked;
    return sorted.slice(0, limit);
  }

  // Optional category scope (expands main categories to include subcategories)
  let pool = active;
  if (Array.isArray(section.categoryIds) && section.categoryIds.length > 0) {
    const allowed = new Set<string>();
    for (const cid of section.categoryIds) {
      for (const descId of getCategoryDescendantIds(allCategories, cid)) {
        allowed.add(descId);
      }
    }
    pool = pool.filter((p) => allowed.has(p.category));
    if (pool.length === 0) return [];
  }

  // Optional brand/company/supplier scope
  if (Array.isArray(section.companyIds) && section.companyIds.length > 0) {
    const allowedCompanies = new Set(section.companyIds);
    pool = pool.filter((p) => allowedCompanies.has(p.companyId));
    if (pool.length === 0) return [];
  }

  // Strict real-data dynamic filters
  if (section.onlyInStock) {
    pool = pool.filter((p) => (p.stock || 0) > 0);
  }
  if (section.onlyDiscounted) {
    pool = pool.filter((p) => getDiscountPct(p) > 0);
  }
  if (section.onlyFeatured) {
    pool = pool.filter((p) => p.featured === true);
  }
  if (typeof section.minPrice === 'number' && Number.isFinite(section.minPrice)) {
    pool = pool.filter((p) => (p.price || 0) >= section.minPrice!);
  }
  if (typeof section.maxPrice === 'number' && Number.isFinite(section.maxPrice)) {
    pool = pool.filter((p) => (p.price || 0) <= section.maxPrice!);
  }
  if (typeof section.minRating === 'number' && Number.isFinite(section.minRating) && section.minRating > 0) {
    pool = pool.filter((p) => (p.rating || 0) >= section.minRating!);
  }
  if (typeof section.maxStock === 'number' && Number.isFinite(section.maxStock) && section.maxStock > 0) {
    pool = pool.filter((p) => (p.stock || 0) > 0 && (p.stock || 0) <= section.maxStock!);
  }
  if (
    typeof section.maxDeliveryDays === 'number' &&
    Number.isFinite(section.maxDeliveryDays) &&
    section.maxDeliveryDays > 0
  ) {
    pool = pool.filter((p) => (p.deliveryTimeDays || 99) <= section.maxDeliveryDays!);
  }

  if (pool.length === 0) return [];

  // Recently viewed always respects the visitor's real viewed product list
  if (section.type === 'recently_viewed') {
    if (!recentlyViewedIds.length) return [];
    const byId = new Map(pool.map((p) => [p.id, p]));
    const ordered: Product[] = [];
    for (const id of recentlyViewedIds) {
      const found = byId.get(id);
      if (found) ordered.push(found);
      if (ordered.length >= limit) break;
    }
    return ordered;
  }

  // If owner configured an explicit sortBy, honor it directly on the filtered real pool
  if (section.sortBy && section.sortBy !== 'default' && section.sortBy !== 'manual_order') {
    return applyExplicitSort(pool, section.sortBy).slice(0, limit);
  }

  switch (section.type) {
    case 'featured_products':
      return pool
        .slice()
        .sort((a, b) => {
          const aScore = (a.featured ? 2 : 0) + (getDiscountPct(a) > 0 ? 1 : 0);
          const bScore = (b.featured ? 2 : 0) + (getDiscountPct(b) > 0 ? 1 : 0);
          return bScore - aScore;
        })
        .slice(0, limit);

    case 'best_sellers':
    case 'trending_now':
    case 'top_picks':
      return applyExplicitSort(pool, 'rating_desc').slice(0, limit);

    case 'exclusive_deals':
    case 'flash_deals':
    case 'limited_time_offers':
    case 'price_drops': {
      const discounted = pool.filter((p) => getDiscountPct(p) > 0);
      if (discounted.length === 0) return [];
      return applyExplicitSort(discounted, 'discount_desc').slice(0, limit);
    }

    case 'new_arrivals':
      return applyExplicitSort(pool, 'newest').slice(0, limit);

    case 'back_in_stock':
      return pool
        .filter((p) => p.stock > 0)
        .sort((a, b) => b.stock - a.stock)
        .slice(0, limit);

    case 'you_may_also_like':
    case 'frequently_bought_together':
    case 'recommended_for_you':
    case 'special_collections':
    case 'custom_collection':
    default:
      return pool
        .slice()
        .sort((a, b) => (b.stock > 0 ? 1 : 0) - (a.stock > 0 ? 1 : 0))
        .slice(0, limit);
  }
}
