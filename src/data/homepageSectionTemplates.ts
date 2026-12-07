import type {
  HomepageSectionConfig,
  HomepageSectionLayout,
  HomepageSectionSortBy,
  HomepageSectionType,
  HomepageSectionViewAllRoute,
  MultilingualText,
} from '../types';

export type TemplateGroupId =
  | 'sales_popularity'
  | 'recommendations_discovery'
  | 'new_products'
  | 'deals_discounts'
  | 'featured_picks'
  | 'shop_by_need'
  | 'seasons_occasions'
  | 'price_value'
  | 'status_stock'
  | 'custom_commercial';

export type TemplateDataSupport = 'live_auto' | 'manual_curated' | 'requires_telemetry';

export interface HomepageSectionTemplateGroup {
  id: TemplateGroupId;
  icon: string;
  label: MultilingualText;
}

export interface HomepageSectionTemplate {
  number: number; // 1..100
  id: string;
  groupId: TemplateGroupId;
  icon: string;
  title: MultilingualText;
  subtitle: MultilingualText;
  type: HomepageSectionType;
  defaultLayout: HomepageSectionLayout;
  defaultViewAllRoute: HomepageSectionViewAllRoute;
  defaultMaxItems: number;
  defaultSelectionMode: 'auto' | 'manual';
  defaultSortBy: HomepageSectionSortBy;
  dataSupport: TemplateDataSupport;
  dataNotice?: MultilingualText;
  rules?: {
    minPrice?: number;
    maxPrice?: number;
    minRating?: number;
    maxStock?: number;
    maxDeliveryDays?: number;
    onlyDiscounted?: boolean;
    onlyInStock?: boolean;
    onlyFeatured?: boolean;
  };
}

export const TEMPLATE_GROUPS: HomepageSectionTemplateGroup[] = [
  {
    id: 'sales_popularity',
    icon: '🏆',
    label: { ar: 'المبيعات والشعبية', fr: 'Ventes & popularité', en: 'Sales & Popularity' },
  },
  {
    id: 'recommendations_discovery',
    icon: '🎯',
    label: { ar: 'التوصيات والاكتشاف', fr: 'Recommandations & découverte', en: 'Recommendations & Discovery' },
  },
  {
    id: 'new_products',
    icon: '🆕',
    label: { ar: 'المنتجات الجديدة', fr: 'Nouveautés', en: 'New Products' },
  },
  {
    id: 'deals_discounts',
    icon: '⚡',
    label: { ar: 'العروض والتخفيضات', fr: 'Offres & promotions', en: 'Deals & Discounts' },
  },
  {
    id: 'featured_picks',
    icon: '✨',
    label: { ar: 'الاختيارات المميزة', fr: 'Sélections vedettes', en: 'Featured Picks' },
  },
  {
    id: 'shop_by_need',
    icon: '🧭',
    label: { ar: 'التسوق حسب الاحتياج', fr: 'Acheter par besoin', en: 'Shop by Need' },
  },
  {
    id: 'seasons_occasions',
    icon: '🌙',
    label: { ar: 'المواسم والمناسبات', fr: 'Saisons & occasions', en: 'Seasons & Occasions' },
  },
  {
    id: 'price_value',
    icon: '💰',
    label: { ar: 'السعر والقيمة', fr: 'Prix & valeur', en: 'Price & Value' },
  },
  {
    id: 'status_stock',
    icon: '📦',
    label: { ar: 'الحالة والمخزون', fr: 'Statut & stock', en: 'Status & Stock' },
  },
  {
    id: 'custom_commercial',
    icon: '🧩',
    label: { ar: 'أقسام مخصصة وتجارية', fr: 'Sur mesure & commercial', en: 'Custom & Commercial' },
  },
];

const NOTICE_ORDER_METRICS: MultilingualText = {
  ar: 'عدّاد الطلبات والمبيعات لكل منتج غير مفعّل بعد في قاعدة البيانات؛ اختر المنتجات يدوياً أو بدّل للوضع التلقائي بالاعتماد على التقييم والمراجعات الحقيقية.',
  fr: 'Le compteur de ventes par produit n’est pas encore suivi ; sélectionnez les produits manuellement ou triez par note réelle.',
  en: 'Per-product sales/order counters are not yet tracked in the database; pick products manually or use auto mode sorted by real ratings.',
};

const NOTICE_BEHAVIOR_METRICS: MultilingualText = {
  ar: 'يتطلب هذا القالب بيانات سلوك حقيقية (مشاهدات / سلة / مفضلة / اهتمامات) غير متوفرة حالياً في النظام؛ اختر المنتجات يدوياً بدلاً من عرض بيانات غير حقيقية.',
  fr: 'Ce modèle nécessite des statistiques comportementales (vues, panier, favoris) non encore disponibles ; sélectionnez les produits manuellement.',
  en: 'This template needs behavioral analytics (views, cart, wishlist, co-purchase) not yet tracked; curate products manually rather than faking data.',
};

const NOTICE_MANUAL_CURATED: MultilingualText = {
  ar: 'قسم تحريري/موسمي: اختر المنتجات يدوياً أو حدّد فئات معينة لتظهر فقط المنتجات المناسبة الحقيقية.',
  fr: 'Section éditoriale/saisonnière : choisissez les produits manuellement ou filtrez par catégorie.',
  en: 'Editorial/seasonal collection: select products manually or scope by specific categories.',
};

const NOTICE_RESTOCK_HISTORY: MultilingualText = {
  ar: 'لا يوجد سجل تاريخي لإعادة التوفير حالياً؛ يعرض الوضع التلقائي المنتجات المتوفرة فعلياً في المخزون، أو يمكنك تحديدها يدوياً.',
  fr: 'Aucun historique de réapprovisionnement pour le moment ; sélectionnez manuellement ou affichez les articles en stock.',
  en: 'Restock history timestamps are not tracked yet; auto mode shows verified in-stock items, or pick products manually.',
};

type CompactSpec = [
  number,
  string,
  TemplateGroupId,
  string,
  string, // en title
  string, // ar title
  string, // fr title
  string, // ar subtitle
  string, // fr subtitle
  string, // en subtitle
  HomepageSectionType,
  HomepageSectionLayout,
  HomepageSectionViewAllRoute,
  'auto' | 'manual',
  HomepageSectionSortBy,
  TemplateDataSupport,
  MultilingualText?,
  HomepageSectionTemplate['rules']?
];

const RAW_100_TEMPLATES: CompactSpec[] = [
  // 1. أولًا: المبيعات والشعبية (1–10)
  [1, 'best_sellers', 'sales_popularity', '🏆', 'Best Sellers', 'الأكثر مبيعًا', 'Meilleures ventes',
    'المنتجات الأعلى تقييماً وطلباً من عملائنا', 'Les articles les plus appréciés par nos clients', 'Top-rated and most popular items',
    'best_sellers', 'ranked_grid', 'best-sellers', 'auto', 'rating_desc', 'requires_telemetry', NOTICE_ORDER_METRICS],
  [2, 'top_selling_products', 'sales_popularity', '📈', 'Top Selling Products', 'المنتجات الأعلى مبيعًا', 'Produits les plus vendus',
    'قائمة المنتجات الأكثر إقبالاً وجودة', 'Nos meilleures performances produit', 'Highest performing products in store',
    'best_sellers', 'carousel', 'best-sellers', 'manual', 'manual_order', 'requires_telemetry', NOTICE_ORDER_METRICS],
  [3, 'trending_products', 'sales_popularity', '🔥', 'Trending Products', 'المنتجات الرائجة', 'Produits tendance',
    'ما يختاره المتسوقون حالياً', 'Les articles en vogue en ce moment', 'What shoppers are loving right now',
    'trending_now', 'carousel', 'best-sellers', 'auto', 'rating_desc', 'requires_telemetry', NOTICE_BEHAVIOR_METRICS],
  [4, 'popular_products', 'sales_popularity', '🌟', 'Popular Products', 'المنتجات الأكثر شعبية', 'Produits populaires',
    'الأكثر تقييماً وثقة في المتجر', 'Les références les plus populaires', 'Popular picks backed by customer reviews',
    'top_picks', 'product_grid', 'best-sellers', 'auto', 'rating_desc', 'live_auto'],
  [5, 'most_viewed', 'sales_popularity', '👁️', 'Most Viewed', 'الأكثر مشاهدة', 'Les plus consultés',
    'المنتجات التي تحظى بأكبر اهتمام', 'Les articles les plus regardés', 'Products attracting the most attention',
    'trending_now', 'compact_carousel', 'catalog', 'manual', 'manual_order', 'requires_telemetry', NOTICE_BEHAVIOR_METRICS],
  [6, 'most_ordered', 'sales_popularity', '🛒', 'Most Ordered', 'الأكثر طلبًا', 'Les plus commandés',
    'منتجات يطلبها العملاء باستمرار', 'Articles les plus commandés', 'Frequently ordered items',
    'best_sellers', 'ranked_grid', 'best-sellers', 'manual', 'manual_order', 'requires_telemetry', NOTICE_ORDER_METRICS],
  [7, 'most_added_to_cart', 'sales_popularity', '🧺', 'Most Added to Cart', 'الأكثر إضافة إلى السلة', 'Les plus ajoutés au panier',
    'اختيارات سريعة يضيفها المتسوقون', 'Souvent ajoutés au panier', 'Most added items to shopping carts',
    'trending_now', 'compact_carousel', 'catalog', 'manual', 'manual_order', 'requires_telemetry', NOTICE_BEHAVIOR_METRICS],
  [8, 'most_wishlisted', 'sales_popularity', '❤️', 'Most Wishlisted', 'الأكثر إضافة إلى المفضلة', 'Les plus enregistrés en favoris',
    'المنتجات المحفوظة في قوائم الأمنيات', 'Les articles favoris des visiteurs', 'Most saved items on wishlists',
    'top_picks', 'compact_carousel', 'suggested', 'manual', 'manual_order', 'requires_telemetry', NOTICE_BEHAVIOR_METRICS],
  [9, 'highest_rated', 'sales_popularity', '⭐', 'Highest Rated', 'الأعلى تقييمًا', 'Les mieux notés',
    'منتجات حاصلة على تقييم 4 نجوم فأكثر', 'Produits notés 4 étoiles et plus', 'Verified top-rated items (4★ and above)',
    'top_picks', 'ranked_grid', 'best-sellers', 'auto', 'rating_desc', 'live_auto', undefined, { minRating: 4 }],
  [10, 'customer_favorites', 'sales_popularity', '👏', 'Customer Favorites', 'المفضلة لدى العملاء', 'Préférés des clients',
    'المنتجات التي نالت رضا العملاء', 'Plébiscités par nos acheteurs', 'Beloved picks rated highly by buyers',
    'top_picks', 'carousel', 'best-sellers', 'auto', 'rating_desc', 'live_auto', undefined, { minRating: 4 }],

  // 2. ثانيًا: التوصيات والاكتشاف (11–20)
  [11, 'recommended_for_you', 'recommendations_discovery', '🎯', 'Recommended for You', 'مقترحة لك', 'Recommandé pour vous',
    'تشكيلة مختارة بعناية من مختلف الأقسام', 'Une sélection variée issue de nos rayons', 'A curated mix across store categories',
    'recommended_for_you', 'compact_carousel', 'suggested', 'auto', 'rating_desc', 'live_auto'],
  [12, 'you_may_also_like', 'recommendations_discovery', '💡', 'You May Also Like', 'قد تعجبك أيضًا', 'Vous aimerez aussi',
    'اقتراحات إضافية بجودة مضمونة', 'D’autres idées sélectionnées pour vous', 'More quality picks you might love',
    'you_may_also_like', 'compact_carousel', 'suggested', 'auto', 'default', 'live_auto'],
  [13, 'just_for_you', 'recommendations_discovery', '🎁', 'Just for You', 'مختارة لك', 'Rien que pour vous',
    'مجموعة منتقاة بعناية لتصفحك', 'Choisis spécialement pour vous', 'Selected just for your shopping style',
    'recommended_for_you', 'carousel', 'suggested', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [14, 'personalized_picks', 'recommendations_discovery', '🧠', 'Personalized Picks', 'اختيارات تناسبك', 'Sélections personnalisées',
    'ترشيحات مخصصة حسب تفضيلاتك', 'Suggestions adaptées à vos goûts', 'Tailored suggestions picked for you',
    'recommended_for_you', 'compact_carousel', 'suggested', 'manual', 'manual_order', 'requires_telemetry', NOTICE_BEHAVIOR_METRICS],
  [15, 'similar_products', 'recommendations_discovery', '🔁', 'Similar Products', 'منتجات مشابهة', 'Produits similaires',
    'بدائل قريبة ومقترحة ضمن نفس الفئة', 'Alternatives proches à découvrir', 'Close alternatives in the same category',
    'you_may_also_like', 'compact_carousel', 'catalog', 'auto', 'price_asc', 'live_auto'],
  [16, 'customers_also_bought', 'recommendations_discovery', '🤝', 'Customers Also Bought', 'اشترى العملاء أيضًا', 'Les clients ont aussi acheté',
    'منتجات يختارها العملاء مع طلباتهم', 'Souvent achetés par les mêmes clients', 'Products shoppers also purchase',
    'frequently_bought_together', 'compact_carousel', 'catalog', 'manual', 'manual_order', 'requires_telemetry', NOTICE_BEHAVIOR_METRICS],
  [17, 'frequently_bought_together', 'recommendations_discovery', '🛍️', 'Frequently Bought Together', 'تُشترى معًا غالبًا', 'Fréquemment achetés ensemble',
    'منتجات متكاملة يطلبها العملاء معاً', 'Articles complémentaires achetés ensemble', 'Complementary items paired together',
    'frequently_bought_together', 'compact_carousel', 'catalog', 'manual', 'manual_order', 'requires_telemetry', NOTICE_BEHAVIOR_METRICS],
  [18, 'complete_your_collection', 'recommendations_discovery', '🧩', 'Complete Your Collection', 'أكمل مجموعتك', 'Complétez votre collection',
    'قطع متناسقة لإكمال تجهيزك', 'Des pièces assorties pour tout compléter', 'Matching items to complete your set',
    'special_collections', 'product_grid', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [19, 'discover_more', 'recommendations_discovery', '🔭', 'Discover More', 'اكتشف المزيد', 'Découvrir plus',
    'تصفّح المزيد من المنتجات المتوفرة', 'Explorez davantage notre catalogue', 'Explore more available items in store',
    'recommended_for_you', 'product_grid', 'catalog', 'auto', 'newest', 'live_auto', undefined, { onlyInStock: true }],
  [20, 'based_on_your_interests', 'recommendations_discovery', '📌', 'Based on Your Interests', 'حسب اهتماماتك', 'Selon vos centres d’intérêt',
    'منتجات قريبة مما تبحث عنه', 'Basé sur ce qui vous intéresse', 'Curated around what you browse',
    'recently_viewed', 'compact_carousel', 'suggested', 'auto', 'default', 'requires_telemetry', NOTICE_BEHAVIOR_METRICS],

  // 3. ثالثًا: المنتجات الجديدة (21–30)
  [21, 'new_arrivals', 'new_products', '🆕', 'New Arrivals', 'وصل حديثًا', 'Nouveautés',
    'أحدث المنتجات المضافة إلى المتجر', 'Les derniers articles ajoutés au catalogue', 'The latest products added to our store',
    'new_arrivals', 'carousel', 'catalog', 'auto', 'newest', 'live_auto'],
  [22, 'latest_products', 'new_products', '🕒', 'Latest Products', 'أحدث المنتجات', 'Derniers produits',
    'تعرّف على آخر ما أُضيف حديثاً', 'Découvrez nos tout derniers produits', 'Check out our newest listings',
    'new_arrivals', 'product_grid', 'catalog', 'auto', 'newest', 'live_auto'],
  [23, 'just_launched', 'new_products', '🚀', 'Just Launched', 'أُطلقت حديثًا', 'Tout juste lancés',
    'إطلاقات جديدة متاحة للطلب الآن', 'Nouveaux lancements disponibles dès maintenant', 'Brand-new launches ready to explore',
    'new_arrivals', 'carousel', 'catalog', 'auto', 'newest', 'live_auto'],
  [24, 'fresh_finds', 'new_products', '🌿', 'Fresh Finds', 'اكتشافات جديدة', 'Nouvelles trouvailles',
    'منتجات جديدة تستحق التجربة', 'Des nouveautés à découvrir', 'Fresh additions picked for you',
    'new_arrivals', 'compact_carousel', 'catalog', 'auto', 'newest', 'live_auto'],
  [25, 'new_this_week', 'new_products', '📅', 'New This Week', 'جديد هذا الأسبوع', 'Nouveau cette semaine',
    'إضافات جديدة وصلت هذا الأسبوع', 'Les arrivages de la semaine', 'Latest additions this week',
    'new_arrivals', 'carousel', 'catalog', 'auto', 'newest', 'live_auto'],
  [26, 'recently_added', 'new_products', '➕', 'Recently Added', 'أُضيفت مؤخرًا', 'Ajoutés récemment',
    'آخر المنتجات المدرجة في الكاتالوج', 'Récemment mis en ligne', 'Most recently added to our catalog',
    'new_arrivals', 'compact_carousel', 'catalog', 'auto', 'newest', 'live_auto'],
  [27, 'upcoming_products', 'new_products', '📣', 'Upcoming Products', 'منتجات قادمة', 'Produits à venir',
    'إصدارات ومنتجات تتوفر قريباً', 'Bientôt disponibles sur NIAPOLOR', 'Coming soon to NIAPOLOR',
    'special_collections', 'compact_carousel', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [28, 'new_season_collection', 'new_products', '🍂', 'New Season Collection', 'تشكيلة الموسم الجديد', 'Nouvelle collection de saison',
    'اختيارات الموسم الجديد بأناقة وجودة', 'Les pièces phares de la nouvelle saison', 'Fresh styles for the new season',
    'special_collections', 'product_grid', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [29, 'latest_releases', 'new_products', '🏷️', 'Latest Releases', 'أحدث الإصدارات', 'Dernières sorties',
    'أحدث الموديلات والإصدارات المتوفرة', 'Les toutes dernières éditions', 'Newest models and releases',
    'new_arrivals', 'carousel', 'catalog', 'auto', 'newest', 'live_auto'],
  [30, 'first_to_discover', 'new_products', '✨', 'First to Discover', 'كن أول من يكتشف', 'Soyez le premier à découvrir',
    'اكتشف جديدنا قبل الجميع', 'Découvrez nos nouveautés en avant-première', 'Be the first to explore new drops',
    'new_arrivals', 'compact_carousel', 'catalog', 'auto', 'newest', 'live_auto'],

  // 4. رابعًا: العروض والتخفيضات (31–40)
  [31, 'exclusive_deals', 'deals_discounts', '💎', 'Exclusive Deals', 'عروض حصرية', 'Offres exclusives',
    'تخفيضات خاصة متوفرة على NIAPOLOR فقط', 'Remises spéciales en exclusivité', 'Special discounts exclusively on NIAPOLOR',
    'exclusive_deals', 'carousel', 'exclusive-offers', 'auto', 'discount_desc', 'live_auto', undefined, { onlyDiscounted: true }],
  [32, 'limited_time_offers', 'deals_discounts', '⏳', 'Limited-Time Offers', 'عروض لفترة محدودة', 'Offres à durée limitée',
    'اغتنم التخفيضات قبل انتهاء العرض', 'Profitez-en avant la fin de l’offre', 'Grab real discounts before they end',
    'limited_time_offers', 'compact_carousel', 'exclusive-offers', 'auto', 'discount_desc', 'live_auto', undefined, { onlyDiscounted: true }],
  [33, 'todays_deals', 'deals_discounts', '☀️', "Today's Deals", 'عروض اليوم', 'Offres du jour',
    'أفضل التخفيضات النشطة اليوم', 'Les meilleures promotions du jour', 'Top active discounts today',
    'exclusive_deals', 'carousel', 'exclusive-offers', 'auto', 'discount_desc', 'live_auto', undefined, { onlyDiscounted: true }],
  [34, 'flash_deals', 'deals_discounts', '⚡', 'Flash Deals', 'عروض خاطفة', 'Ventes flash',
    'أقوى نسب الخصم المتاحة حالياً', 'Nos plus fortes réductions actuelles', 'Biggest percentage discounts right now',
    'flash_deals', 'carousel', 'exclusive-offers', 'auto', 'discount_desc', 'live_auto', undefined, { onlyDiscounted: true }],
  [35, 'special_discounts', 'deals_discounts', '🏷️', 'Special Discounts', 'تخفيضات خاصة', 'Réductions spéciales',
    'أسعار مخفضة على منتجات مختارة', 'Prix réduits sur une sélection d’articles', 'Reduced prices on selected items',
    'exclusive_deals', 'product_grid', 'exclusive-offers', 'auto', 'discount_desc', 'live_auto', undefined, { onlyDiscounted: true }],
  [36, 'price_drops', 'deals_discounts', '📉', 'Price Drops', 'منتجات انخفض سعرها', 'Baisses de prix',
    'منتجات انخفض سعرها عن السعر الأصلي', 'Articles proposés à prix réduit', 'Products reduced below original price',
    'price_drops', 'carousel', 'exclusive-offers', 'auto', 'discount_desc', 'live_auto', undefined, { onlyDiscounted: true }],
  [37, 'clearance_sale', 'deals_discounts', '🧹', 'Clearance Sale', 'تصفية المخزون', 'Liquidation de stock',
    'آخر القطع المخفّضة في التصفية', 'Dernières pièces en déstockage', 'Discounted low-stock clearance items',
    'flash_deals', 'product_grid', 'exclusive-offers', 'auto', 'discount_desc', 'live_auto', undefined, { onlyDiscounted: true, maxStock: 10 }],
  [38, 'weekend_offers', 'deals_discounts', '🎉', 'Weekend Offers', 'عروض نهاية الأسبوع', 'Offres du week-end',
    'تخفيضات خاصة لعطلة نهاية الأسبوع', 'Promotions spéciales du week-end', 'Special weekend savings',
    'limited_time_offers', 'carousel', 'exclusive-offers', 'auto', 'discount_desc', 'live_auto', undefined, { onlyDiscounted: true }],
  [39, 'best_deals', 'deals_discounts', '🔥', 'Best Deals', 'أفضل الصفقات', 'Meilleures affaires',
    'أعلى توفير حقيقي في المتجر', 'Les plus belles économies du moment', 'Best verified savings across the store',
    'exclusive_deals', 'ranked_grid', 'exclusive-offers', 'auto', 'discount_desc', 'live_auto', undefined, { onlyDiscounted: true }],
  [40, 'unmissable_offers', 'deals_discounts', '🎯', 'Unmissable Offers', 'عروض لا تفوّت', 'Offres immanquables',
    'خصومات مميزة لفترة قصيرة', 'Des réductions à ne pas manquer', 'Discounts you should not miss',
    'flash_deals', 'compact_carousel', 'exclusive-offers', 'auto', 'discount_desc', 'live_auto', undefined, { onlyDiscounted: true }],

  // 5. خامسًا: الاختيارات المميزة (41–50)
  [41, 'featured_products', 'featured_picks', '✨', 'Featured Products', 'منتجات مميزة', 'Produits vedettes',
    'المنتجات المحدّدة كمميزة في لوحة التحكم', 'Nos produits mis en avant', 'Products marked as featured',
    'featured_products', 'carousel', 'exclusive-offers', 'auto', 'default', 'live_auto', undefined, { onlyFeatured: true }],
  [42, 'niapolor_picks', 'featured_picks', '🏅', 'NIAPOLOR Picks', 'اختيارات NIAPOLOR', 'Sélection NIAPOLOR',
    'اختياراتنا الموثوقة بأعلى معايير الجودة', 'Nos recommandations de confiance', 'Our trusted flagship picks',
    'featured_products', 'carousel', 'best-sellers', 'auto', 'rating_desc', 'live_auto', undefined, { onlyFeatured: true }],
  [43, 'editors_picks', 'featured_picks', '🖋️', "Editor's Picks", 'اختيارات المحررين', 'Choix de la rédaction',
    'مختارات تحريرية بعناية فائقة', 'Sélectionnés avec soin par notre équipe', 'Carefully curated editorial highlights',
    'top_picks', 'product_grid', 'suggested', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [44, 'staff_favorites', 'featured_picks', '💼', 'Staff Favorites', 'المفضلة لدى فريقنا', 'Coups de cœur de l’équipe',
    'منتجات ينصح بها فريق NIAPOLOR', 'Les articles recommandés par notre équipe', 'Products our team genuinely loves',
    'top_picks', 'compact_carousel', 'suggested', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [45, 'top_picks', 'featured_picks', '⭐', 'Top Picks', 'اختيارات مميزة', 'Nos meilleurs choix',
    'أفضل المنتجات الموثوقة وتقييماً', 'Nos meilleures références fiables', 'Top trusted selections',
    'top_picks', 'product_grid', 'best-sellers', 'auto', 'rating_desc', 'live_auto'],
  [46, 'must_have_products', 'featured_picks', '💯', 'Must-Have Products', 'منتجات لا غنى عنها', 'Indispensables',
    'قطع أساسية مطلوبة لكل يوم', 'Les essentiels à avoir absolument', 'Essential products worth owning',
    'featured_products', 'carousel', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [47, 'hidden_gems', 'featured_picks', '💠', 'Hidden Gems', 'منتجات تستحق الاكتشاف', 'Pépites à découvrir',
    'منتجات عالية الجودة تستحق الاهتمام', 'Des pépites de qualité à explorer', 'High-quality finds worth discovering',
    'special_collections', 'compact_carousel', 'suggested', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [48, 'premium_selection', 'featured_picks', '👑', 'Premium Selection', 'تشكيلة راقية', 'Sélection premium',
    'أرقى المنتجات بجودة فائقة', 'Des articles haut de gamme', 'Elevated quality and refined picks',
    'featured_products', 'carousel', 'catalog', 'auto', 'price_desc', 'live_auto'],
  [49, 'recommended_essentials', 'featured_picks', '✅', 'Recommended Essentials', 'أساسيات موصى بها', 'Essentiels recommandés',
    'أساسيات مختارة بعناية وجودة عالية', 'Des basiques recommandés', 'Reliable essentials we recommend',
    'recommended_for_you', 'compact_carousel', 'suggested', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [50, 'special_collections', 'featured_picks', '🎀', 'Special Collections', 'مجموعات خاصة', 'Collections spéciales',
    'مجموعات منسّقة لتناسب احتياجاتك', 'Des collections pensées pour vous', 'Curated specialty collections',
    'special_collections', 'product_grid', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],

  // 6. سادسًا: التسوق حسب الاحتياج (51–60)
  [51, 'everyday_essentials', 'shop_by_need', '☀️', 'Everyday Essentials', 'أساسيات يومية', 'Essentiels du quotidien',
    'كل ما تحتاجه للاستخدام اليومي', 'Tout pour faciliter votre quotidien', 'Practical staples for daily life',
    'special_collections', 'product_grid', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [52, 'home_essentials', 'shop_by_need', '🏠', 'Home Essentials', 'أساسيات المنزل', 'Essentiels de la maison',
    'مستلزمات عملية لمنزل مريح ومنظّم', 'Pour une maison pratique et accueillante', 'Essentials for a comfortable home',
    'special_collections', 'carousel', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [53, 'work_essentials', 'shop_by_need', '💻', 'Work Essentials', 'مستلزمات العمل', 'Essentiels de travail',
    'أدوات وتجهيزات لرفع الإنتاجية', 'Équipements pour travailler efficacement', 'Gear built for productive workdays',
    'special_collections', 'carousel', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [54, 'travel_essentials', 'shop_by_need', '🧳', 'Travel Essentials', 'مستلزمات السفر', 'Essentiels de voyage',
    'تجهيزات عملية لرحلاتك وتنقّلك', 'Indispensables pour vos déplacements', 'Smart picks for every trip',
    'special_collections', 'compact_carousel', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [55, 'gift_ideas', 'shop_by_need', '🎁', 'Gift Ideas', 'أفكار هدايا', 'Idées cadeaux',
    'هدايا أنيقة تناسب جميع الأذواق', 'Des cadeaux pour toutes les occasions', 'Thoughtful gifts for everyone',
    'special_collections', 'product_grid', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [56, 'products_for_families', 'shop_by_need', '👨‍👩‍👧‍👦', 'Products for Families', 'منتجات للعائلات', 'Produits pour la famille',
    'اختيارات عملية تناسب كل أفراد العائلة', 'Pensés pour toute la famille', 'Practical products for the whole family',
    'special_collections', 'product_grid', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [57, 'smart_living', 'shop_by_need', '🔌', 'Smart Living', 'حياة ذكية', 'Vie connectée',
    'حلول ذكية وعصرية لحياتك اليومية', 'Des solutions intelligentes au quotidien', 'Modern smart solutions for everyday living',
    'special_collections', 'carousel', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [58, 'practical_solutions', 'shop_by_need', '🛠️', 'Practical Solutions', 'حلول عملية', 'Solutions pratiques',
    'منتجات ذكية توفر الوقت والجهد', 'Des produits astucieux qui gagnent du temps', 'Clever products that save time and effort',
    'special_collections', 'compact_carousel', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [59, 'must_have_accessories', 'shop_by_need', '🎧', 'Must-Have Accessories', 'إكسسوارات أساسية', 'Accessoires indispensables',
    'إكسسوارات عملية بجودة عالية', 'Les accessoires essentiels au quotidien', 'Key accessories built to last',
    'special_collections', 'compact_carousel', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [60, 'lifestyle_products', 'shop_by_need', '🌿', 'Lifestyle Products', 'منتجات نمط الحياة', 'Art de vivre',
    'منتجات تضيف لمسة أناقة ليومك', 'Pour enrichir votre style de vie', 'Curated picks for modern lifestyles',
    'special_collections', 'product_grid', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],

  // 7. سابعًا: المواسم والمناسبات (61–70)
  [61, 'ramadan_collection', 'seasons_occasions', '🌙', 'Ramadan Collection', 'تشكيلة رمضان', 'Collection Ramadan',
    'مستلزمات وعروض خاصة بشهر رمضان', 'Sélection spéciale pour le mois de Ramadan', 'Curated essentials for Ramadan',
    'special_collections', 'carousel', 'exclusive-offers', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [62, 'eid_special', 'seasons_occasions', '🕌', 'Eid Special', 'عروض العيد', 'Spécial Aïd',
    'اختيارات وهدايا مميزة لمناسبة العيد', 'Offres et cadeaux pour l’Aïd', 'Festive offers and gifts for Eid',
    'exclusive_deals', 'carousel', 'exclusive-offers', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [63, 'summer_collection', 'seasons_occasions', '🏖️', 'Summer Collection', 'تشكيلة الصيف', 'Collection d’été',
    'منتجات منعشة وعملية لموسم الصيف', 'Les incontournables de l’été', 'Bright essentials for summer days',
    'special_collections', 'carousel', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [64, 'winter_essentials', 'seasons_occasions', '❄️', 'Winter Essentials', 'أساسيات الشتاء', 'Essentiels d’hiver',
    'تجهيزات دافئة لموسم الشتاء', 'Restez bien équipé pour l’hiver', 'Warm essentials for winter',
    'special_collections', 'carousel', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [65, 'back_to_school', 'seasons_occasions', '🎒', 'Back to School', 'العودة إلى المدرسة', 'Rentrée scolaire',
    'مستلزمات الدراسة والمكتب للعودة المدرسية', 'Tout pour réussir la rentrée', 'Study and desk gear for back to school',
    'special_collections', 'product_grid', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [66, 'holiday_gifts', 'seasons_occasions', '🎊', 'Holiday Gifts', 'هدايا الأعياد', 'Cadeaux de fêtes',
    'أجمل أفكار الهدايا للمناسبات والأعياد', 'Des cadeaux mémorables pour les fêtes', 'Memorable gifts for the holidays',
    'special_collections', 'product_grid', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [67, 'black_friday_deals', 'seasons_occasions', '🖤', 'Black Friday Deals', 'عروض الجمعة البيضاء', 'Offres Black Friday',
    'أقوى تخفيضات الموسم الحقيقية', 'Nos plus grosses remises de l’année', 'Biggest seasonal discounts',
    'flash_deals', 'carousel', 'exclusive-offers', 'auto', 'discount_desc', 'live_auto', undefined, { onlyDiscounted: true }],
  [68, 'new_year_collection', 'seasons_occasions', '🎆', 'New Year Collection', 'تشكيلة رأس السنة', 'Collection Nouvel An',
    'بداية جديدة مع اختيارات وعروض مميزة', 'Célébrez la nouvelle année avec style', 'Ring in the new year with curated picks',
    'special_collections', 'carousel', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [69, 'wedding_gifts', 'seasons_occasions', '💍', 'Wedding Gifts', 'هدايا الزواج', 'Cadeaux de mariage',
    'هدايا وتجهيزات راقية للعرسان', 'Des présents élégants pour les mariés', 'Refined gifts for newlyweds',
    'special_collections', 'product_grid', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [70, 'seasonal_favorites', 'seasons_occasions', '🌸', 'Seasonal Favorites', 'اختيارات الموسم', 'Favoris de la saison',
    'المنتجات الأنسب لهذا الوقت من السنة', 'Nos préférés de la saison en cours', 'Top favorites for this season',
    'top_picks', 'compact_carousel', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],

  // 8. ثامنًا: السعر والقيمة (71–80)
  [71, 'budget_friendly', 'price_value', '💵', 'Budget-Friendly', 'منتجات اقتصادية', 'Petits prix',
    'أقل الأسعار المتوفرة بجودة مضمونة', 'Des prix doux pour tous les budgets', 'Smart options at the lowest prices',
    'price_drops', 'product_grid', 'catalog', 'auto', 'price_asc', 'live_auto', undefined, { onlyInStock: true }],
  [72, 'under_20_tnd', 'price_value', '🪙', 'Under 20 TND', 'أقل من 20 دينارًا', 'Moins de 20 TND',
    'منتجات بسعر لا يتجاوز 20 د.ت', 'Articles à 20 TND ou moins', 'Great finds at or under 20 TND',
    'price_drops', 'compact_carousel', 'catalog', 'auto', 'price_asc', 'live_auto', undefined, { maxPrice: 20 }],
  [73, 'under_50_tnd', 'price_value', '💳', 'Under 50 TND', 'أقل من 50 دينارًا', 'Moins de 50 TND',
    'منتجات بسعر لا يتجاوز 50 د.ت', 'Articles à 50 TND ou moins', 'Quality items at or under 50 TND',
    'price_drops', 'compact_carousel', 'catalog', 'auto', 'price_asc', 'live_auto', undefined, { maxPrice: 50 }],
  [74, 'under_100_tnd', 'price_value', '💸', 'Under 100 TND', 'أقل من 100 دينار', 'Moins de 100 TND',
    'منتجات بسعر لا يتجاوز 100 د.ت', 'Articles à 100 TND ou moins', 'Top picks at or under 100 TND',
    'price_drops', 'carousel', 'catalog', 'auto', 'price_asc', 'live_auto', undefined, { maxPrice: 100 }],
  [75, 'premium_products', 'price_value', '💎', 'Premium Products', 'منتجات فاخرة', 'Produits haut de gamme',
    'أعلى فئة من حيث الجودة والمواصفات', 'Notre gamme supérieure et premium', 'Flagship products sorted from top tier',
    'featured_products', 'carousel', 'catalog', 'auto', 'price_desc', 'live_auto'],
  [76, 'best_value', 'price_value', '⚖️', 'Best Value', 'أفضل قيمة مقابل السعر', 'Meilleur rapport qualité-prix',
    'توازن مثالي بين السعر والتقييم', 'Équilibre idéal entre prix et qualité', 'Strong quality balanced with fair pricing',
    'top_picks', 'product_grid', 'catalog', 'auto', 'rating_desc', 'live_auto', undefined, { onlyInStock: true }],
  [77, 'affordable_luxury', 'price_value', '✨', 'Affordable Luxury', 'فخامة بأسعار مناسبة', 'Luxe accessible',
    'منتجات راقية ومخفضة بأسعار مدروسة', 'Des articles raffinés à prix juste', 'Elevated picks at approachable prices',
    'exclusive_deals', 'carousel', 'exclusive-offers', 'auto', 'discount_desc', 'live_auto', undefined, { onlyDiscounted: true }],
  [78, 'great_deals_under_budget', 'price_value', '🧾', 'Great Deals Under Budget', 'عروض ضمن ميزانيتك', 'Bons plans petit budget',
    'تخفيضات حقيقية بسعر 100 د.ت أو أقل', 'Promotions à 100 TND ou moins', 'Real discounts at 100 TND or less',
    'price_drops', 'compact_carousel', 'exclusive-offers', 'auto', 'discount_desc', 'live_auto', undefined, { onlyDiscounted: true, maxPrice: 100 }],
  [79, 'price_performance_picks', 'price_value', '📊', 'Price Performance Picks', 'الأفضل مقابل السعر', 'Champions qualité-prix',
    'أداء وتقييم قوي مقابل سعر مناسب', 'Performances élevées à prix maîtrisé', 'High ratings without overspending',
    'top_picks', 'ranked_grid', 'best-sellers', 'auto', 'rating_desc', 'live_auto', undefined, { minRating: 4 }],
  [80, 'save_more', 'price_value', '🐷', 'Save More', 'وفر أكثر', 'Économisez plus',
    'منتجات مخفّضة بأعلى نسبة توفير', 'Maximisez vos économies', 'Maximize savings on discounted items',
    'exclusive_deals', 'carousel', 'exclusive-offers', 'auto', 'discount_desc', 'live_auto', undefined, { onlyDiscounted: true }],

  // 9. تاسعًا: الحالة والمخزون (81–90)
  [81, 'in_stock_now', 'status_stock', '✅', 'In Stock Now', 'متوفر الآن', 'En stock maintenant',
    'منتجات متوفرة حالياً في المخزون', 'Disponibles immédiatement en stock', 'Verified in-stock products ready now',
    'back_in_stock', 'product_grid', 'catalog', 'auto', 'stock_desc', 'live_auto', undefined, { onlyInStock: true }],
  [82, 'almost_sold_out', 'status_stock', '🚨', 'Almost Sold Out', 'أوشك على النفاد', 'Bientôt épuisé',
    'كمية محدودة جداً (5 قطع أو أقل)', 'Plus que 5 pièces ou moins', 'Very low stock (5 units or fewer left)',
    'limited_time_offers', 'compact_carousel', 'catalog', 'auto', 'stock_asc', 'live_auto', undefined, { onlyInStock: true, maxStock: 5 }],
  [83, 'back_in_stock', 'status_stock', '📦', 'Back in Stock', 'عاد إلى المخزون', 'De retour en stock',
    'منتجات متاحة للشحن الفوري الآن', 'De nouveau disponibles à la commande', 'Back and available to order',
    'back_in_stock', 'carousel', 'catalog', 'auto', 'stock_desc', 'requires_telemetry', NOTICE_RESTOCK_HISTORY, { onlyInStock: true }],
  [84, 'restocked_favorites', 'status_stock', '🔄', 'Restocked Favorites', 'المنتجات المفضلة التي أعيد توفيرها', 'Favoris réapprovisionnés',
    'المنتجات الأعلى تقييماً المتوفرة مجدداً', 'Articles appréciés de retour en stock', 'Popular picks available again',
    'back_in_stock', 'compact_carousel', 'best-sellers', 'manual', 'manual_order', 'requires_telemetry', NOTICE_RESTOCK_HISTORY, { onlyInStock: true }],
  [85, 'available_for_immediate_order', 'status_stock', '🟢', 'Available for Immediate Order', 'متاح للطلب الآن', 'Disponible immédiatement',
    'جاهز لتأكيد الطلب فوراً', 'Prêt à être commandé dès maintenant', 'Ready for immediate checkout',
    'back_in_stock', 'carousel', 'catalog', 'auto', 'stock_desc', 'live_auto', undefined, { onlyInStock: true }],
  [86, 'fast_delivery_picks', 'status_stock', '🚚', 'Fast Delivery Picks', 'منتجات سريعة التوصيل', 'Livraison rapide',
    'توصيل سريع خلال يومين أو أقل', 'Expédition rapide sous 2 jours', 'Fast delivery in 2 days or less',
    'back_in_stock', 'carousel', 'catalog', 'auto', 'delivery_asc', 'live_auto', undefined, { onlyInStock: true, maxDeliveryDays: 2 }],
  [87, 'exclusive_stock', 'status_stock', '🔐', 'Exclusive Stock', 'مخزون حصري', 'Stock exclusif',
    'تشكيلة محدودة وحصرية من شركائنا', 'Quantités exclusives sélectionnées', 'Exclusive curated stock',
    'featured_products', 'carousel', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [88, 'rare_finds', 'status_stock', '🦄', 'Rare Finds', 'منتجات نادرة', 'Trouvailles rares',
    'قطع مميزة بكميات محدودة جداً', 'Pièces rares en petites quantités', 'Unique pieces in small quantities',
    'special_collections', 'compact_carousel', 'catalog', 'auto', 'stock_asc', 'live_auto', undefined, { onlyInStock: true, maxStock: 3 }],
  [89, 'last_chance', 'status_stock', '⏰', 'Last Chance', 'الفرصة الأخيرة', 'Dernière chance',
    'آخر القطع المتبقية قبل النفاد', 'Derniers exemplaires disponibles', 'Final units left before sellout',
    'limited_time_offers', 'carousel', 'exclusive-offers', 'auto', 'stock_asc', 'live_auto', undefined, { onlyInStock: true, maxStock: 5 }],
  [90, 'limited_stock', 'status_stock', '📉', 'Limited Stock', 'كمية محدودة', 'Stock limité',
    'متبقي 10 قطع أو أقل في المخزون', '10 unités ou moins en stock', '10 units or fewer remaining',
    'limited_time_offers', 'product_grid', 'catalog', 'auto', 'stock_asc', 'live_auto', undefined, { onlyInStock: true, maxStock: 10 }],

  // 10. عاشرًا: أقسام مخصصة وتجارية (91–100)
  [91, 'shop_by_category', 'custom_commercial', '🗂️', 'Shop by Category', 'تسوق حسب التصنيف', 'Acheter par catégorie',
    'اختر الفئة المناسبة للوصول السريع', 'Parcourez nos rayons principaux', 'Browse products by main category',
    'shop_by_category', 'category_strip', 'categories', 'auto', 'default', 'live_auto'],
  [92, 'shop_by_brand', 'custom_commercial', '🏢', 'Shop by Brand', 'تسوق حسب العلامة التجارية', 'Acheter par marque',
    'حدّد علامة تجارية أو شريكاً لعرض منتجاته', 'Filtrez par marque ou partenaire', 'Filter products by brand/partner',
    'special_collections', 'carousel', 'catalog', 'auto', 'rating_desc', 'live_auto'],
  [93, 'shop_by_price', 'custom_commercial', '🏷️', 'Shop by Price', 'تسوق حسب السعر', 'Acheter par prix',
    'منتجات مرتبة من الأقل سعراً إلى الأعلى', 'Articles classés par prix croissant', 'Products sorted by price range',
    'price_drops', 'product_grid', 'catalog', 'auto', 'price_asc', 'live_auto'],
  [94, 'shop_by_rating', 'custom_commercial', '🌟', 'Shop by Rating', 'تسوق حسب التقييم', 'Acheter par note',
    'منتجات مرتبة حسب التقييمات الحقيقية', 'Classés selon les avis clients', 'Products ordered by customer rating',
    'top_picks', 'ranked_grid', 'best-sellers', 'auto', 'rating_desc', 'live_auto'],
  [95, 'shop_by_supplier', 'custom_commercial', '🤝', 'Shop by Supplier', 'تسوق حسب المورد', 'Acheter par fournisseur',
    'اعرض منتجات مورّد محدد من شركاء المتجر', 'Découvrez les produits d’un fournisseur', 'Showcase items from selected suppliers',
    'special_collections', 'product_grid', 'catalog', 'auto', 'newest', 'live_auto'],
  [96, 'buy_more_save_more', 'custom_commercial', '📦', 'Buy More Save More', 'اشترِ أكثر ووفر أكثر', 'Achetez plus, économisez plus',
    'عروض الجملة والكميات الموفّرة', 'Économies sur les achats multiples', 'Multi-buy value collections',
    'exclusive_deals', 'carousel', 'exclusive-offers', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [97, 'bundle_offers', 'custom_commercial', '🎁', 'Bundle Offers', 'عروض المجموعات', 'Offres groupées',
    'باقات ومجموعات متكاملة بسعر مميز', 'Packs et lots à prix avantageux', 'Curated bundles and value sets',
    'exclusive_deals', 'product_grid', 'exclusive-offers', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [98, 'frequently_reordered', 'custom_commercial', '🔁', 'Frequently Reordered', 'منتجات يعاد طلبها باستمرار', 'Souvent recommandés',
    'المنتجات الأكثر تكراراً في طلبات العملاء', 'Articles rachetés régulièrement', 'Products customers reorder repeatedly',
    'best_sellers', 'compact_carousel', 'best-sellers', 'manual', 'manual_order', 'requires_telemetry', NOTICE_ORDER_METRICS],
  [99, 'exclusive_marketplace_finds', 'custom_commercial', '🌍', 'Exclusive Marketplace Finds', 'اكتشافات حصرية من السوق', 'Exclusivités marketplace',
    'منتجات منتقاة حصرياً من شركاء NIAPOLOR', 'Trouvailles exclusives de nos partenaires', 'Unique picks from verified partners',
    'featured_products', 'carousel', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
  [100, 'custom_product_collection', 'custom_commercial', '🧩', 'Custom Product Collection', 'مجموعة منتجات مخصصة', 'Collection personnalisée',
    'أنشئ قسماً مخصصاً بالكامل بالاسم والمنتجات التي تختارها', 'Créez votre propre sélection sur mesure', 'Build a fully custom product showcase',
    'custom_collection', 'product_grid', 'catalog', 'manual', 'manual_order', 'manual_curated', NOTICE_MANUAL_CURATED],
];

export const HOMEPAGE_SECTION_TEMPLATES: HomepageSectionTemplate[] = RAW_100_TEMPLATES.map(
  ([
    number,
    slug,
    groupId,
    icon,
    enTitle,
    arTitle,
    frTitle,
    arSub,
    frSub,
    enSub,
    type,
    defaultLayout,
    defaultViewAllRoute,
    defaultSelectionMode,
    defaultSortBy,
    dataSupport,
    dataNotice,
    rules,
  ]) => ({
    number,
    id: `tpl_${String(number).padStart(3, '0')}_${slug}`,
    groupId,
    icon,
    title: { ar: arTitle, fr: frTitle, en: enTitle },
    subtitle: { ar: arSub, fr: frSub, en: enSub },
    type,
    defaultLayout,
    defaultViewAllRoute,
    defaultMaxItems: type === 'shop_by_category' ? 12 : 8,
    defaultSelectionMode,
    defaultSortBy,
    dataSupport,
    ...(dataNotice ? { dataNotice } : {}),
    ...(rules ? { rules } : {}),
  })
);

export const HOMEPAGE_SECTION_TEMPLATE_MAP: Record<string, HomepageSectionTemplate> =
  Object.fromEntries(HOMEPAGE_SECTION_TEMPLATES.map((tpl) => [tpl.id, tpl]));

export function createSectionFromTemplate(
  tpl: HomepageSectionTemplate,
  nextOrder: number
): HomepageSectionConfig {
  const uniqueSuffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id: `sec_${tpl.id}_${uniqueSuffix}`,
    type: tpl.type,
    templateId: tpl.id,
    title: { ...tpl.title },
    subtitle: { ...tpl.subtitle },
    enabled: true,
    visible: true,
    order: nextOrder,
    layout: tpl.defaultLayout,
    maxItems: tpl.defaultMaxItems,
    selectionMode: tpl.defaultSelectionMode,
    sortBy: tpl.defaultSortBy,
    productIds: [],
    categoryIds: [],
    companyIds: [],
    ...(tpl.rules?.minPrice !== undefined ? { minPrice: tpl.rules.minPrice } : {}),
    ...(tpl.rules?.maxPrice !== undefined ? { maxPrice: tpl.rules.maxPrice } : {}),
    ...(tpl.rules?.minRating !== undefined ? { minRating: tpl.rules.minRating } : {}),
    ...(tpl.rules?.maxStock !== undefined ? { maxStock: tpl.rules.maxStock } : {}),
    ...(tpl.rules?.maxDeliveryDays !== undefined ? { maxDeliveryDays: tpl.rules.maxDeliveryDays } : {}),
    ...(tpl.rules?.onlyDiscounted ? { onlyDiscounted: true } : {}),
    ...(tpl.rules?.onlyInStock ? { onlyInStock: true } : {}),
    ...(tpl.rules?.onlyFeatured ? { onlyFeatured: true } : {}),
    viewAllRoute: tpl.defaultViewAllRoute,
    updatedAt: new Date().toISOString(),
  };
}
