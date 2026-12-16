import React, { useState } from 'react';
import { useStore } from '../context/StoreContext';
import { ProductCard } from './ProductCard';
import {
  ArrowLeft,
  Star,
  MapPin,
  Sparkles,
  TrendingUp,
  ShieldCheck,
  Truck,
  CreditCard,
  Store,
  Check,
  Plus,
  WifiOff,
  RefreshCw,
  SlidersHorizontal,
  ArrowUpDown,
  RotateCcw,
} from 'lucide-react';
import { TUNISIAN_GOVERNORATES } from '../data/governorates';
import { CategoryItem, HomepageSectionConfig, Product } from '../types';
import { handleStoreImageError, handleStoreImageLoad } from '../lib/imageFallback';
import { formatAmount } from '../lib/currency';
import {
  MARKETPLACE_MAIN_CATEGORIES,
  MARKETPLACE_TEMPLATE_MAP,
  templateToCategoryItem,
  resolveCategoryLabel,
  sortCategories,
  getCategoryDescendantIds,
} from '../data/marketplaceCategories';
import {
  HOMEPAGE_BEST_SELLERS_MAX_ITEMS,
  resolveMlText,
  resolveSectionProducts,
  sortHomepageSections,
} from '../data/homepageSections';

export const StorefrontView: React.FC = () => {
  const {
    products,
    companies,
    categories,
    language,
    t,
    searchQuery,
    selectedCategory,
    setSelectedCategory,
    setSelectedProductId,
    setCurrentView,
    addToCart,
    banners,
    homepageSections,
    recentlyViewedIds,
    siteSettings,
    isStoreLoading,
    storeError,
    isReconnecting,
    retryConnection,
  } = useStore();

  const [selectedGovFilter, setSelectedGovFilter] = useState<string>('all');
  const [userSort, setUserSort] = useState<'default' | 'price_asc' | 'price_desc' | 'rating' | 'discount_desc' | 'newest'>('default');
  const [onlyInStockFilter, setOnlyInStockFilter] = useState<boolean>(false);
  const [onlyDiscountedFilter, setOnlyDiscountedFilter] = useState<boolean>(false);
  const [showPriceFilters, setShowPriceFilters] = useState<boolean>(false);
  const [minPriceFilter, setMinPriceFilter] = useState<string>('');
  const [maxPriceFilter, setMaxPriceFilter] = useState<string>('');
  const [addedItemIds, setAddedItemIds] = useState<Record<string, boolean>>({});
  const [failedCatImages, setFailedCatImages] = useState<Record<string, boolean>>({});

  const handleQuickAdd = (e: React.MouseEvent, product: Product) => {
    e.stopPropagation();
    addToCart(product, 1);
    setAddedItemIds((prev) => ({ ...prev, [product.id]: true }));
    setTimeout(() => {
      setAddedItemIds((prev) => ({ ...prev, [product.id]: false }));
    }, 1200);
  };

  const appearance = siteSettings.appearance;
  const showHero = appearance?.showHero !== false;
  const showPromoBanners = appearance?.showPromoBanners !== false;
  const showFullCatalog = appearance?.showFullCatalog !== false;
  const showTrustStrip = appearance?.showTrustStrip !== false;
  const compactSpacing = appearance?.compactSpacing === true;

  const productDisplay = siteSettings.productDisplay;
  const hideOutOfStock = productDisplay?.hideOutOfStock === true;
  const showDiscountBadge = productDisplay?.showDiscountBadge !== false;
  const showCompanyName = productDisplay?.showCompanyName !== false;
  const showRatings = productDisplay?.showRatings !== false;
  const showQuickAdd = productDisplay?.showQuickAdd !== false;
  const defaultSort = productDisplay?.defaultSort || 'featured';
  const enableRecentlyViewed = siteSettings.customerExperience?.enableRecentlyViewed !== false;

  const parsedMinPrice = minPriceFilter.trim() !== '' ? Number(minPriceFilter) : NaN;
  const parsedMaxPrice = maxPriceFilter.trim() !== '' ? Number(maxPriceFilter) : NaN;
  const effectiveSort = userSort !== 'default' ? userSort : defaultSort;

  const hasUserCatalogFilters =
    userSort !== 'default' ||
    onlyInStockFilter ||
    onlyDiscountedFilter ||
    minPriceFilter.trim() !== '' ||
    maxPriceFilter.trim() !== '';

  const resetAllCatalogFilters = () => {
    setSelectedCategory('all');
    setSelectedGovFilter('all');
    setUserSort('default');
    setOnlyInStockFilter(false);
    setOnlyDiscountedFilter(false);
    setMinPriceFilter('');
    setMaxPriceFilter('');
  };

  // Filter products by category, search query, active status, stock visibility, price range, discount, and governorate
  const filteredProducts = products
    .filter((product) => {
      if (!product.active) return false;
      if (hideOutOfStock && product.stock <= 0) return false;
      if (onlyInStockFilter && product.stock <= 0) return false;
      if (onlyDiscountedFilter && !(product.originalPrice && product.originalPrice > product.price)) {
        return false;
      }
      if (!Number.isNaN(parsedMinPrice) && parsedMinPrice >= 0 && product.price < parsedMinPrice) {
        return false;
      }
      if (!Number.isNaN(parsedMaxPrice) && parsedMaxPrice >= 0 && product.price > parsedMaxPrice) {
        return false;
      }

      const linkedPartner = companies.find((c) => c.id === product.companyId);
      const resolvedCompName = linkedPartner?.name || product.sellerName || product.companyName || '';
      const resolvedGov = linkedPartner?.governorate || product.sellerGovernorate || product.governorate;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchName =
          product.name[language]?.toLowerCase().includes(q) ||
          product.name.ar.toLowerCase().includes(q) ||
          product.name.fr.toLowerCase().includes(q) ||
          product.name.en?.toLowerCase().includes(q);
        const matchComp = resolvedCompName.toLowerCase().includes(q);
        const matchDesc = product.description[language]?.toLowerCase().includes(q);
        if (!matchName && !matchComp && !matchDesc) return false;
      }

      if (selectedCategory !== 'all') {
        const allowedCategoryIds = getCategoryDescendantIds(categories || [], selectedCategory);
        if (!allowedCategoryIds.has(product.category)) {
          return false;
        }
      }

      if (selectedGovFilter !== 'all' && resolvedGov !== selectedGovFilter) {
        return false;
      }

      return true;
    })
    .slice()
    .sort((a, b) => {
      if (effectiveSort === 'price_asc') return a.price - b.price;
      if (effectiveSort === 'price_desc') return b.price - a.price;
      if (effectiveSort === 'rating') return (b.rating || 0) - (a.rating || 0);
      if (effectiveSort === 'discount_desc') {
        const discA =
          a.originalPrice && a.originalPrice > a.price
            ? (a.originalPrice - a.price) / a.originalPrice
            : 0;
        const discB =
          b.originalPrice && b.originalPrice > b.price
            ? (b.originalPrice - b.price) / b.originalPrice
            : 0;
        return discB - discA;
      }
      if (effectiveSort === 'newest') {
        const bKey = String((b as unknown as Record<string, unknown>).createdAt || b.id || '');
        const aKey = String((a as unknown as Record<string, unknown>).createdAt || a.id || '');
        return bKey.localeCompare(aKey);
      }
      return 0;
    });

  const activeProducts = products.filter((p) => p.active && (!hideOutOfStock || p.stock > 0));

  const visibleHomepageSections = sortHomepageSections(homepageSections).filter(
    (s) => s.enabled && s.visible && (s.type !== 'recently_viewed' || enableRecentlyViewed)
  );

  const isBrowsingAll =
    selectedCategory === 'all' &&
    !searchQuery.trim() &&
    selectedGovFilter === 'all' &&
    !hasUserCatalogFilters;

  const tCategoriesMap = t.categories as Record<string, string>;

  // Authoritative backend categories first (preserving all admin edits & custom categories)
  const rawCategories = Array.isArray(categories) ? categories : [];
  const seenCatIds = new Set<string>();
  const allBackendCategories: CategoryItem[] = [];

  for (const c of rawCategories) {
    if (!c || typeof c.id !== 'string' || !c.id.trim()) continue;
    const id = c.id.trim();
    if (seenCatIds.has(id)) continue;
    seenCatIds.add(id);
    allBackendCategories.push({
      ...c,
      id,
      icon: c.icon || MARKETPLACE_TEMPLATE_MAP[id]?.icon || '📦',
    });
  }

  // Ensure any category referenced by live active products stays browsable (without duplicating)
  for (const p of activeProducts) {
    const id = typeof p.category === 'string' ? p.category.trim() : '';
    if (!id || id === 'all' || seenCatIds.has(id)) continue;
    seenCatIds.add(id);
    const tpl = MARKETPLACE_TEMPLATE_MAP[id];
    allBackendCategories.push({
      id,
      label: tpl?.labels.ar || tCategoriesMap[id] || id,
      ...(tpl?.labels ? { labels: { ...tpl.labels } } : {}),
      ...(tpl?.parentId ? { parentId: tpl.parentId } : {}),
      icon: tpl?.icon || '📦',
      visible: true,
    });
  }

  const visibleBackendCategories = allBackendCategories.filter(
    (c) => c.id !== 'all' && c.visible !== false
  );

  // Read-only UI navigation fallback ONLY if Firestore returned zero categories (never written to DB, zero images)
  const effectiveCategories: CategoryItem[] =
    visibleBackendCategories.length > 0
      ? visibleBackendCategories
      : MARKETPLACE_MAIN_CATEGORIES.map((tpl) => templateToCategoryItem(tpl));

  const visibleIdSet = new Set(effectiveCategories.map((c) => c.id));
  // Show main categories (!parentId) sorted by admin order; also surface orphan subcategories whose parent is missing/hidden
  const mainCategories = sortCategories(
    effectiveCategories.filter((c) => !c.parentId || !visibleIdSet.has(c.parentId))
  );

  const displayMainCategories = mainCategories.map((c) => ({
    ...c,
    label: resolveCategoryLabel(c, language, tCategoriesMap),
    icon: c.icon || '📦',
    imageUrl: typeof c.imageUrl === 'string' ? c.imageUrl.trim() : '',
  }));

  const categoryList = [
    {
      id: 'all',
      label: tCategoriesMap.all || 'الكل',
      icon: '⚡',
    },
    ...displayMainCategories,
  ];

  // Determine active main category and its visible subcategories for subtle sub-filter inside #niapolor-catalog
  const selectedCatObj =
    selectedCategory !== 'all'
      ? effectiveCategories.find((c) => c.id === selectedCategory)
      : undefined;
  const activeMainCategoryId =
    selectedCategory === 'all'
      ? 'all'
      : selectedCatObj?.parentId && visibleIdSet.has(selectedCatObj.parentId)
      ? selectedCatObj.parentId
      : selectedCategory;

  const activeSubcategories =
    activeMainCategoryId !== 'all'
      ? sortCategories(
          effectiveCategories.filter((c) => c.parentId === activeMainCategoryId)
        ).map((sub) => ({
          ...sub,
          label: resolveCategoryLabel(sub, language, tCategoriesMap),
        }))
      : [];

  // Visual category cards for "تسوّق حسب الفئة" (main categories sorted by order, counts include subcategories)
  const visualCategories = displayMainCategories.map((c) => {
    const descendantIds = getCategoryDescendantIds(allBackendCategories, c.id);
    const count = activeProducts.filter((p) => descendantIds.has(p.category)).length;
    return {
      ...c,
      count,
      icon: c.icon || '📦',
      imageUrl: c.imageUrl,
    };
  });

  const isInitialLoading = isStoreLoading && products.length === 0;
  const isBlockingError = !isStoreLoading && Boolean(storeError) && products.length === 0;

  const scrollToCatalog = () => {
    const el = document.getElementById('niapolor-catalog');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleSelectShowcaseCategory = (catId: string) => {
    setSelectedCategory(catId);
    setTimeout(scrollToCatalog, 60);
  };

  const getSectionActionLink = (section: HomepageSectionConfig) => {
    const route = section.viewAllRoute;
    if (!route || route === 'none') return null;
    if (route === 'catalog') {
      return (
        <button
          type="button"
          onClick={() => {
            if (Array.isArray(section.categoryIds) && section.categoryIds.length > 0) {
              setSelectedCategory(section.categoryIds[0]);
            }
            setTimeout(scrollToCatalog, 40);
          }}
          className="inline-flex items-center gap-1 min-h-[44px] px-1 text-xs font-extrabold text-[#FF6B00] hover:text-[#E05E00] transition-colors cursor-pointer shrink-0"
        >
          <span>{t.storefront?.more}</span>
          <ArrowLeft className={`w-3.5 h-3.5 ${language !== 'ar' ? 'rotate-180' : ''}`} />
        </button>
      );
    }
    const hrefMap: Record<string, string> = {
      categories: '/categories',
      'exclusive-offers': '/exclusive-offers',
      'best-sellers': '/best-sellers',
      suggested: '/suggested',
    };
    const href = hrefMap[route] || '/';
    const label = route === 'best-sellers' ? t.storefront?.all : t.storefront?.more;
    return (
      <a
        href={href}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
          e.preventDefault();
          setCurrentView(route);
        }}
        className="inline-flex items-center gap-1 min-h-[44px] px-1 text-xs font-extrabold text-[#FF6B00] hover:text-[#E05E00] transition-colors cursor-pointer shrink-0"
      >
        <span>{label}</span>
        <ArrowLeft className={`w-3.5 h-3.5 ${language !== 'ar' ? 'rotate-180' : ''}`} />
      </a>
    );
  };

  const renderDynamicSection = (section: HomepageSectionConfig) => {
    const heading =
      section.id === 'sec_shop_by_category'
        ? resolveMlText(section.title, language, t.storefront?.categoriesTitle || '')
        : section.id === 'sec_featured_products'
        ? resolveMlText(section.title, language, t.storefront?.featuredTitle || '')
        : section.id === 'sec_best_sellers'
        ? resolveMlText(section.title, language, t.storefront?.topTrending || '')
        : section.id === 'sec_recommended_for_you'
        ? resolveMlText(section.title, language, t.storefront?.suggestedForYou || '')
        : resolveMlText(section.title, language, '');

    const subheading =
      section.id === 'sec_shop_by_category'
        ? resolveMlText(section.subtitle, language, t.storefront?.categoriesSubtitle || '')
        : section.id === 'sec_featured_products'
        ? resolveMlText(section.subtitle, language, t.storefront?.featuredDesc || '')
        : section.id === 'sec_best_sellers'
        ? resolveMlText(section.subtitle, language, t.storefront?.topTrendingDesc || '')
        : section.id === 'sec_recommended_for_you'
        ? resolveMlText(section.subtitle, language, t.storefront?.suggestedDesc || '')
        : resolveMlText(section.subtitle, language, '');

    // 1. Category Strip Layout (or shop_by_category type)
    if (section.type === 'shop_by_category' || section.layout === 'category_strip') {
      const scopedIds =
        Array.isArray(section.categoryIds) && section.categoryIds.length > 0
          ? new Set(section.categoryIds)
          : null;
      const scopedCategories = scopedIds
        ? sortCategories(
            effectiveCategories.filter(
              (c) => scopedIds.has(c.id) || (c.parentId ? scopedIds.has(c.parentId) : false)
            )
          ).map((c) => {
            const descendantIds = getCategoryDescendantIds(allBackendCategories, c.id);
            return {
              ...c,
              label: resolveCategoryLabel(c, language, tCategoriesMap),
              icon: c.icon || '📦',
              imageUrl: typeof c.imageUrl === 'string' ? c.imageUrl.trim() : '',
              count: activeProducts.filter((p) => descendantIds.has(p.category)).length,
            };
          })
        : visualCategories;

      const listToShow = (scopedCategories.length > 0 ? scopedCategories : visualCategories).slice(
        0,
        section.maxItems || 16
      );
      if (listToShow.length === 0) return null;

      return (
        <section key={section.id} className="max-w-7xl mx-auto px-3 sm:px-6 space-y-4 w-full overflow-hidden">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-base sm:text-xl font-extrabold tracking-tight text-[#111113] dark:text-[#F7F6F3]">
                {heading}
              </h2>
              {subheading && (
                <p className="text-xs text-[#6B665F] dark:text-[#9A958E] font-normal leading-relaxed mt-1">
                  {subheading}
                </p>
              )}
            </div>
            {getSectionActionLink(section)}
          </div>

          <div
            dir={language === 'ar' ? 'rtl' : 'ltr'}
            className="flex flex-row flex-nowrap overflow-x-auto overflow-y-hidden gap-3 sm:gap-4 pb-1 scrollbar-none snap-x snap-mandatory w-full"
          >
            {listToShow.map((cat) => {
              const hasImage = Boolean(cat.imageUrl && !failedCatImages[cat.id]);
              return (
                <button
                  key={`${section.id}-${cat.id}`}
                  type="button"
                  title={cat.label}
                  onClick={() => handleSelectShowcaseCategory(cat.id)}
                  className="group relative min-w-[140px] w-[140px] sm:min-w-[176px] sm:w-[176px] aspect-[16/10] shrink-0 snap-start rounded-2xl overflow-hidden bg-[#131317] border border-[#E6E2D8] dark:border-[#23232C] hover:border-[#FF6B00]/75 hover:scale-[1.02] active:scale-95 transition-transform duration-200 cursor-pointer"
                >
                  {hasImage ? (
                    <>
                      <img
                        src={cat.imageUrl}
                        alt={cat.label}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedCatImages((prev) => ({ ...prev, [cat.id]: true }))
                        }
                        className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 ease-out"
                      />
                      <div
                        aria-hidden="true"
                        className="absolute inset-0 bg-gradient-to-t from-[#0B0B0D]/95 via-[#0B0B0D]/40 to-transparent"
                      />
                      <div className="relative z-10 h-full w-full px-2.5 pb-2.5 pt-4 flex flex-col items-center justify-end text-center">
                        <h3 className="text-xs sm:text-sm font-black text-white leading-tight line-clamp-2 group-hover:text-[#FF8A33] transition-colors">
                          {cat.label}
                        </h3>
                      </div>
                    </>
                  ) : (
                    <div className="relative z-10 h-full w-full px-2.5 py-2.5 flex flex-col items-center justify-center gap-1.5 text-center bg-[#131317]">
                      <span className="text-2xl sm:text-3xl leading-none" aria-hidden="true">
                        {cat.icon}
                      </span>
                      <h3 className="text-xs sm:text-sm font-black text-white leading-tight line-clamp-2 group-hover:text-[#FF8A33] transition-colors">
                        {cat.label}
                      </h3>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      );
    }

    // Resolve products for all product-based section types (16 types)
    const resolvedSectionProducts = resolveSectionProducts(
      section,
      products,
      allBackendCategories,
      recentlyViewedIds,
      hideOutOfStock
    );
    const isBestSellersSection =
      section.type === 'best_sellers' || section.id === 'sec_best_sellers';
    const sectionProducts = isBestSellersSection
      ? resolvedSectionProducts.slice(0, HOMEPAGE_BEST_SELLERS_MAX_ITEMS)
      : resolvedSectionProducts;
    if (sectionProducts.length === 0) return null;

    // 2. Ranked Grid Layout (e.g. Best Sellers / Trending)
    if (section.layout === 'ranked_grid') {
      return (
        <section key={section.id} className="max-w-7xl mx-auto px-3 sm:px-6 space-y-4 w-full">
          <div className="flex items-end justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-[#FF6B00]/12 flex items-center justify-center text-[#FF6B00] shrink-0">
                <TrendingUp className="w-4 h-4" />
              </span>
              <div>
                <h2 className="text-base sm:text-xl font-extrabold tracking-tight text-[#111113] dark:text-[#F7F6F3]">
                  {heading}
                </h2>
                {subheading && (
                  <p className="text-xs text-[#6B665F] dark:text-[#9A958E] font-normal leading-relaxed mt-1">
                    {subheading}
                  </p>
                )}
              </div>
            </div>
            {getSectionActionLink(section)}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {sectionProducts.map((product, index) => {
              const prodName = product.name[language] || product.name.ar;
              const isAdded = addedItemIds[product.id];
              const linkedPartner = companies.find((c) => c.id === product.companyId);
              const displayCompanyName = linkedPartner?.name || product.sellerName || product.companyName;
              return (
                <div
                  key={`${section.id}-${product.id}`}
                  onClick={() => setSelectedProductId(product.id)}
                  className="p-3 rounded-2xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#23232C] hover:border-[#FF6B00]/55 flex items-center justify-between gap-3 cursor-pointer group transition-all hover:shadow-md"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span className="w-6 text-xs font-black text-[#C8A25A] tabular-nums text-center shrink-0">
                      {index + 1 < 10 ? `0${index + 1}` : index + 1}
                    </span>

                    <div className="w-24 aspect-[4/3] sm:w-28 rounded-xl bg-[#F5F3EE] dark:bg-[#0D0D10] border border-[#ECE8DF] dark:border-[#1E1E26] shrink-0 overflow-hidden">
                      <img
                        src={product.images[0] || '/assets/images/niapolor-badge.webp'}
                        alt={prodName}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={handleStoreImageError}
                        onLoad={handleStoreImageLoad}
                        className="w-full h-full object-cover object-center block group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <h4
                        title={prodName}
                        className="text-xs sm:text-sm font-bold text-[#111113] dark:text-[#F7F6F3] line-clamp-2 leading-snug group-hover:text-[#FF6B00] transition-colors"
                      >
                        {prodName}
                      </h4>
                      <div className="flex items-center gap-1.5 text-[10px] text-[#7A756D] dark:text-[#8E8980] font-semibold min-w-0 mt-0.5">
                        {showCompanyName && (
                          <span className="text-[#FF6B00] truncate" title={displayCompanyName}>
                            {displayCompanyName}
                          </span>
                        )}
                        {showCompanyName && showRatings && (
                          <span aria-hidden="true" className="shrink-0">·</span>
                        )}
                        {showRatings && (
                          <span className="flex items-center gap-0.5 shrink-0">
                            <Star className="w-3 h-3 fill-[#FF6B00] text-[#FF6B00]" />
                            <span className="text-[#111113] dark:text-[#F7F6F3] tabular-nums">{product.rating || '4.9'}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1.5 sm:gap-2.5 shrink-0">
                    <div className="text-end">
                      <span className="text-xs sm:text-sm font-black text-[#111113] dark:text-[#F7F6F3] tabular-nums block leading-none">
                        {formatAmount(product.price)}
                      </span>
                      <span className="text-[9px] font-bold text-[#FF6B00]">{t.cart.currency}</span>
                    </div>
                    {showQuickAdd && (
                      <button
                        type="button"
                        onClick={(e) => handleQuickAdd(e, product)}
                        className={`min-w-[44px] min-h-[44px] px-3.5 py-2 rounded-xl text-[11px] font-black flex items-center justify-center transition-all cursor-pointer active:scale-95 ${
                          isAdded
                            ? 'bg-emerald-600 text-white'
                            : 'bg-[#FF6B00] hover:bg-[#E05E00] text-white'
                        }`}
                      >
                        {isAdded ? t.storefront?.quickAdded : t.storefront?.quickAdd}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      );
    }

    // 3. Compact Carousel Layout (e.g. Recommended For You)
    if (section.layout === 'compact_carousel') {
      return (
        <section key={section.id} className="max-w-7xl mx-auto px-3 sm:px-6 space-y-4 w-full overflow-hidden">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-base sm:text-xl font-extrabold tracking-tight text-[#111113] dark:text-[#F7F6F3]">
                {heading}
              </h2>
              {subheading && (
                <p className="text-xs text-[#6B665F] dark:text-[#9A958E] font-normal leading-relaxed mt-1">
                  {subheading}
                </p>
              )}
            </div>
            {getSectionActionLink(section)}
          </div>

          <div className="w-full overflow-hidden">
            <div className="flex gap-3 sm:gap-4 overflow-x-auto pb-2 scrollbar-none snap-x w-full">
              {sectionProducts.map((product) => {
                const prodName = product.name[language] || product.name.ar;
                const isAdded = addedItemIds[product.id];
                const matchedCat = allBackendCategories.find((c) => c.id === product.category);
                const catLabel = matchedCat
                  ? resolveCategoryLabel(matchedCat, language, tCategoriesMap)
                  : tCategoriesMap[product.category] || product.category;
                return (
                  <div
                    key={`${section.id}-${product.id}`}
                    onClick={() => setSelectedProductId(product.id)}
                    className="w-44 sm:w-52 shrink-0 snap-start bg-white dark:bg-[#131317] rounded-2xl border border-[#E6E2D8] dark:border-[#23232C] hover:border-[#FF6B00]/60 overflow-hidden flex flex-col justify-between cursor-pointer group transition-all hover:shadow-lg"
                  >
                    <div>
                      <div className="aspect-[4/3] w-full bg-[#F5F3EE] dark:bg-[#0D0D10] overflow-hidden border-b border-[#ECE8DF] dark:border-[#1E1E26]">
                        <img
                          src={product.images[0] || '/assets/images/niapolor-badge.webp'}
                          alt={prodName}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={handleStoreImageError}
                          onLoad={handleStoreImageLoad}
                          className="w-full h-full object-cover object-center block group-hover:scale-105 transition-transform duration-300"
                        />
                      </div>

                      <div className="px-3 pt-2.5 space-y-1">
                        <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] font-semibold block truncate">
                          {catLabel}
                        </span>
                        <h3
                          title={prodName}
                          className="text-xs font-bold text-[#111113] dark:text-[#F7F6F3] line-clamp-2 leading-snug group-hover:text-[#FF6B00] transition-colors min-h-[2rem]"
                        >
                          {prodName}
                        </h3>
                      </div>
                    </div>

                    <div className="px-3 pb-3">
                      <div className="pt-2 mt-1.5 border-t border-[#ECE8DF] dark:border-[#1E1E26] flex items-center justify-between gap-2">
                        <div>
                          <span className="text-xs sm:text-sm font-black text-[#111113] dark:text-[#F7F6F3] tabular-nums block leading-none">
                            {formatAmount(product.price)}
                          </span>
                          <span className="text-[9px] text-[#FF6B00] font-bold">{t.cart.currency}</span>
                        </div>
                        {showQuickAdd && (
                          <button
                            type="button"
                            onClick={(e) => handleQuickAdd(e, product)}
                            aria-label={t.product.addToCart}
                            className={`w-11 h-11 rounded-xl flex items-center justify-center transition-all cursor-pointer active:scale-95 ${
                              isAdded ? 'bg-emerald-600 text-white' : 'bg-[#FF6B00] hover:bg-[#E05E00] text-white'
                            }`}
                          >
                            {isAdded ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      );
    }

    // 4. Product Grid Layout (uses standard NIAPOLOR ProductCard)
    if (section.layout === 'product_grid') {
      return (
        <section key={section.id} className="max-w-7xl mx-auto px-3 sm:px-6 space-y-4 w-full">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-base sm:text-xl font-extrabold tracking-tight text-[#111113] dark:text-[#F7F6F3]">
                {heading}
              </h2>
              {subheading && (
                <p className="text-xs text-[#6B665F] dark:text-[#9A958E] font-normal leading-relaxed mt-1">
                  {subheading}
                </p>
              )}
            </div>
            {getSectionActionLink(section)}
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4 lg:gap-5">
            {sectionProducts.map((product) => (
              <ProductCard key={`${section.id}-${product.id}`} product={product} />
            ))}
          </div>
        </section>
      );
    }

    // 5. Default Carousel Layout (e.g. Featured & Exclusive Offers, Flash Deals, New Arrivals, etc.)
    return (
      <section key={section.id} className="max-w-7xl mx-auto px-3 sm:px-6 space-y-4 w-full overflow-hidden">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="text-base sm:text-xl font-extrabold tracking-tight text-[#111113] dark:text-[#F7F6F3]">
              {heading}
            </h2>
            {subheading && (
              <p className="text-xs text-[#6B665F] dark:text-[#9A958E] font-normal leading-relaxed mt-1">
                {subheading}
              </p>
            )}
          </div>
          {getSectionActionLink(section)}
        </div>

        <div className="w-full overflow-hidden">
          <div className="flex gap-3 sm:gap-4 overflow-x-auto pb-2 scrollbar-none snap-x w-full">
            {sectionProducts.map((product) => {
              const prodName = product.name[language] || product.name.ar;
              const isAdded = addedItemIds[product.id];
              const linkedPartner = companies.find((c) => c.id === product.companyId);
              const displayCompanyName = linkedPartner?.name || product.sellerName || product.companyName;
              const discountPct =
                product.originalPrice && product.originalPrice > product.price
                  ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
                  : 0;

              return (
                <div
                  key={`${section.id}-${product.id}`}
                  onClick={() => setSelectedProductId(product.id)}
                  className="w-44 sm:w-56 shrink-0 snap-start bg-white dark:bg-[#131317] rounded-2xl border border-[#E6E2D8] dark:border-[#23232C] hover:border-[#FF6B00]/65 overflow-hidden flex flex-col justify-between cursor-pointer group transition-all duration-200 hover:shadow-xl"
                >
                  <div>
                    <div className="relative aspect-[4/3] w-full bg-[#F5F3EE] dark:bg-[#0D0D10] overflow-hidden border-b border-[#ECE8DF] dark:border-[#1E1E26]">
                      <img
                        src={product.images[0] || '/assets/images/niapolor-badge.webp'}
                        alt={prodName}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={handleStoreImageError}
                        onLoad={handleStoreImageLoad}
                        className="w-full h-full object-cover object-center block group-hover:scale-105 transition-transform duration-300"
                      />
                      {showDiscountBadge && discountPct > 0 && (
                        <span
                          dir="ltr"
                          className={`absolute top-2.5 ${language === 'ar' ? 'right-2.5' : 'left-2.5'} bg-[#FF6B00] text-white text-[10px] font-black px-2 py-0.5 rounded-md tabular-nums inline-block`}
                        >
                          -{discountPct}%
                        </span>
                      )}
                    </div>

                    <div className="p-3 pb-1 space-y-1">
                      {showCompanyName && (
                        <span
                          className="text-[10px] font-semibold text-[#FF6B00] block truncate"
                          title={displayCompanyName}
                        >
                          {displayCompanyName}
                        </span>
                      )}
                      <h3
                        title={prodName}
                        className="text-xs sm:text-sm font-bold text-[#111113] dark:text-[#F7F6F3] line-clamp-2 leading-snug group-hover:text-[#FF6B00] transition-colors min-h-[2.2rem]"
                      >
                        {prodName}
                      </h3>
                      <div className="flex items-baseline gap-1.5 pt-0.5 flex-wrap">
                        <span className="text-xs sm:text-sm font-black text-[#111113] dark:text-[#F7F6F3] tabular-nums">
                          {formatAmount(product.price)} <span className="text-[#FF6B00]">{t.cart.currency}</span>
                        </span>
                        {product.originalPrice && product.originalPrice > product.price && (
                          <span className="text-[10px] text-[#8A857C] dark:text-[#6E6A63] line-through tabular-nums">
                            {formatAmount(product.originalPrice)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {showQuickAdd && (
                    <div className="p-3 pt-2">
                      <button
                        type="button"
                        onClick={(e) => handleQuickAdd(e, product)}
                        className={`w-full min-h-[44px] py-2 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1 transition-all cursor-pointer active:scale-95 ${
                          isAdded ? 'bg-emerald-600 text-white' : 'bg-[#FF6B00] hover:bg-[#E05E00] text-white'
                        }`}
                      >
                        {isAdded ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>{t.storefront?.quickAdded}</span>
                          </>
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5" />
                            <span>{t.product?.addToCart}</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>
    );
  };

  return (
    <div
      className={`${
        compactSpacing ? 'space-y-6 sm:space-y-9' : 'space-y-10 sm:space-y-14'
      } pb-24 bg-[#FAF9F7] dark:bg-[#0B0B0D] transition-colors`}
    >
      {/* 1. SIGNATURE EDITORIAL HERO — NIAPOLOR: YOUR WORLD. ONE STORE. */}
      {showHero && (
      <section
        dir="ltr"
        className="relative overflow-hidden border-b border-[#E6E2D8] dark:border-[#1E1E26] bg-[#EAE8E2] dark:bg-[#0D0D11]"
      >
        <div className="relative max-w-[1440px] mx-auto min-h-[300px] sm:min-h-[390px] lg:min-h-[470px] flex items-center">
          {/* Light Theme Studio Photography */}
          <img
            src="/assets/images/hero-niapolor-light.webp"
            alt={t.hero.title}
            referrerPolicy="no-referrer"
            className="block dark:hidden absolute inset-0 w-full h-full object-cover object-right select-none pointer-events-none"
          />

          {/* Dark Theme Studio Photography */}
          <img
            src="/assets/images/hero-niapolor-dark.webp"
            alt={t.hero.title}
            referrerPolicy="no-referrer"
            className="hidden dark:block absolute inset-0 w-full h-full object-cover object-right select-none pointer-events-none"
          />

          {/* Subtle Fiery-Orange Ambient Rim Glow */}
          <div aria-hidden="true" className="niapolor-hero-glow pointer-events-none absolute inset-0" />

          {/* Protective Directional Scrim Keeping Headline & CTAs Crisp */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#EAE8E2] via-[#EAE8E2]/88 sm:via-[#EAE8E2]/68 to-transparent dark:from-[#0B0B0D] dark:via-[#0B0B0D]/88 sm:dark:via-[#0B0B0D]/70 dark:to-transparent"
          />

          {/* Foreground Editorial Copy & Dual Action Architecture */}
          <div className="relative z-10 w-full max-w-7xl mx-auto px-5 sm:px-8 lg:px-10 py-10 sm:py-14 lg:py-20">
            <div
              dir={language === 'ar' ? 'rtl' : 'ltr'}
              className="max-w-[78%] sm:max-w-lg lg:max-w-xl pr-4 sm:pr-8 lg:pr-12 space-y-4 sm:space-y-5"
            >
              {/* Brand Eyebrow Lockup */}
              <div className="inline-flex items-center gap-2.5 text-[10px] sm:text-xs font-extrabold text-[#FF6B00]">
                <img
                  src="/assets/images/niapolor-emblem.webp"
                  alt=""
                  width={18}
                  height={18}
                  className="w-4.5 h-4.5 object-contain shrink-0"
                />
                <span className="uppercase tracking-[0.18em]">NIAPOLOR</span>
                <span className="text-[#4F4D49] dark:text-[#C8A25A] font-bold">{t.hero.badge}</span>
              </div>

              <h1 className="font-editorial text-3xl sm:text-5xl lg:text-[3.4rem] font-extrabold leading-[1.18] tracking-tight text-[#111113] dark:text-[#FFFFFF] text-balance">
                {t.hero.title}
              </h1>

              <p className="text-xs sm:text-sm lg:text-[15px] text-[#4F4D49] dark:text-[#B5B0A8] leading-relaxed sm:leading-loose max-w-lg font-normal sm:font-medium line-clamp-3 sm:line-clamp-none">
                {t.hero.subtitle}
              </p>

              {/* Dual Primary + Seller/Marketplace Actions */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={scrollToCatalog}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-6 sm:px-7 py-3 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs sm:text-sm font-black uppercase tracking-wider shadow-[0_12px_28px_-8px_rgba(255,107,0,0.55)] transition-all cursor-pointer active:scale-95"
                >
                  <span>{t.hero.shopNow}</span>
                  <ArrowLeft className={`w-4 h-4 ${language !== 'ar' ? 'rotate-180' : ''}`} />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCurrentView('companies');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 sm:px-5 py-3 rounded-xl bg-white/80 dark:bg-[#18181E]/90 hover:bg-white dark:hover:bg-[#1D1D24] border border-[#D6D0C4] dark:border-[#2C2C36] hover:border-[#FF6B00]/60 text-[#111113] dark:text-[#F7F6F3] text-xs font-extrabold transition-all cursor-pointer active:scale-95"
                >
                  <Store className="w-3.5 h-3.5 text-[#FF6B00]" />
                  <span>{t.hero.exploreSellers || t.nav.companies}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
      )}

      {/* Optional Admin Promotional Banners */}
      {showPromoBanners && banners && banners.filter((b) => b.active).length > 0 && (
        <div className="w-full max-w-7xl mx-auto px-5 sm:px-6 -mt-4 sm:-mt-6 relative z-20">
          <div className="space-y-2.5">
            {banners
              .filter((b) => b.active)
              .map((b) => {
                const displayTag =
                  b.id === 'banner_1' || b.tag === 'عروض حصرية'
                    ? t.storefront?.defaultBannerTag || b.tag
                    : b.tag || t.storefront?.defaultBannerTag;
                const displayTitle =
                  b.id === 'banner_1' ||
                  b.title === 'عروض وتخفيضات اليوم على كافة المعدات وقطع الغيار' ||
                  b.title === 'عروض وتخفيضات اليوم عبر كافة تشكيلات NIAPOLOR'
                    ? t.storefront?.defaultBannerTitle || b.title
                    : b.title;
                const displaySubtitle =
                  b.id === 'banner_1' || b.subtitle === 'توصيل سريع لكافة الـ24 ولاية والدفع عند المعاينة والاستلام'
                    ? t.storefront?.defaultBannerSubtitle || b.subtitle
                    : b.subtitle;
                return (
                  <div
                    key={b.id}
                    className={`rounded-2xl bg-gradient-to-r ${b.bgGradient || 'from-[#131317] via-[#1A1412] to-[#FF6B00]/90'} text-white px-6 sm:px-8 py-4 flex items-center justify-center overflow-hidden relative border border-[#2C2C36]`}
                  >
                    <div className="flex items-center justify-center gap-3 z-10 min-w-0 w-full">
                      <span className="w-8 h-8 rounded-xl bg-white/20 border border-white/25 flex items-center justify-center shrink-0">
                        <Sparkles className="w-4 h-4 text-white" />
                      </span>
                      <div className="min-w-0 flex-1 text-center">
                        <div className="flex items-center justify-center gap-2 flex-wrap leading-relaxed">
                          <span className="text-xs sm:text-sm font-extrabold text-white">
                            {displayTag}
                          </span>
                          <span aria-hidden="true" className="text-white/80 font-normal">|</span>
                          <span className="text-xs sm:text-sm font-bold text-white">{displayTitle}</span>
                        </div>
                        {displaySubtitle && (
                          <p className="text-[11px] text-white/90 font-normal leading-relaxed hidden sm:block mt-0.5 text-center">{displaySubtitle}</p>
                        )}
                      </div>
                      <span aria-hidden="true" className="w-8 shrink-0 hidden sm:block" />
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* Initial API Loading Skeleton State (replaces product sections while fetching) */}
      {isInitialLoading && (
        <section
          aria-busy="true"
          aria-label="جارٍ تحميل بيانات المتجر"
          className="max-w-7xl mx-auto px-3 sm:px-6 space-y-6"
        >
          <div className="flex items-center justify-center gap-3 py-1 text-xs font-bold text-[#6B665F] dark:text-[#A19E97]">
            <span className="w-4 h-4 rounded-full border-2 border-[#FF6B00]/25 border-t-[#FF6B00] animate-spin" />
            <span>
              {language === 'fr'
                ? 'Chargement des produits...'
                : language === 'en'
                ? 'Loading store catalog...'
                : 'جارٍ تحميل المنتجات...'}
            </span>
          </div>
          <div className="flex gap-3 sm:gap-4 overflow-hidden">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div
                key={`cat-sk-${idx}`}
                className="min-w-[140px] w-[140px] sm:min-w-[176px] sm:w-[176px] aspect-[16/10] shrink-0 rounded-2xl bg-[#ECE8DF] dark:bg-[#1F1F28] animate-pulse"
              />
            ))}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={`prod-sk-${idx}`}
                className="rounded-2xl overflow-hidden bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#23232C] animate-pulse"
              >
                <div className="aspect-[4/3] w-full bg-[#ECE8DF] dark:bg-[#1F1F28]" />
                <div className="p-3.5 space-y-2.5">
                  <div className="h-3.5 w-4/5 rounded bg-[#ECE8DF] dark:bg-[#1F1F28]" />
                  <div className="h-3 w-3/5 rounded bg-[#ECE8DF] dark:bg-[#1F1F28]" />
                  <div className="h-4 w-2/5 rounded bg-[#FF6B00]/20 mt-2" />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Graceful API Connection Error State */}
      {isBlockingError && (
        <section role="alert" className="max-w-xl mx-auto px-4 py-8">
          <div className="rounded-3xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#262630] p-8 text-center space-y-4 shadow-sm">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#FF6B00]/12 text-[#FF6B00] flex items-center justify-center">
              <WifiOff className="w-7 h-7" />
            </div>
            <h2 className="text-base sm:text-lg font-extrabold text-[#111113] dark:text-[#F7F6F3]">
              {storeError}
            </h2>
            <p className="text-xs sm:text-sm text-[#6B665F] dark:text-[#A19E97] leading-relaxed">
              {language === 'fr'
                ? 'Impossible de joindre le serveur pour le moment. Veuillez réessayer.'
                : language === 'en'
                ? 'Unable to reach the server right now. Please try again shortly.'
                : 'تحقق من اتصالك بالإنترنت أو أعد المحاولة بعد قليل.'}
            </p>
            <button
              type="button"
              disabled={isReconnecting}
              onClick={() => {
                void retryConnection();
              }}
              className="inline-flex items-center justify-center gap-2 min-h-[42px] px-6 py-2.5 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] disabled:opacity-60 text-white text-xs sm:text-sm font-bold transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${isReconnecting ? 'animate-spin' : ''}`} />
              <span>{isReconnecting ? 'جارٍ إعادة المحاولة...' : 'إعادة المحاولة'}</span>
            </button>
          </div>
        </section>
      )}

      {/* 2 & 3. DYNAMIC HOMEPAGE SECTIONS (MANAGED VIA ADMIN PANEL, PRESERVING EXACT NIAPOLOR DESIGN) */}
      {!isInitialLoading && !isBlockingError && isBrowsingAll && (
        <>{visibleHomepageSections.map((section) => renderDynamicSection(section))}</>
      )}

      {/* 4. INTERACTIVE FULL CATALOG WITH CLEAN SEGMENTED FILTER BAR */}
      {!isInitialLoading && !isBlockingError && (showFullCatalog || !isBrowsingAll) && (
      <section id="niapolor-catalog" className="max-w-7xl mx-auto px-3 sm:px-6 w-full scroll-mt-20 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-[#E6E2D8] dark:border-[#23232C]">
          <div className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-1 md:pb-0">
            {categoryList.map((tab) => {
              const active = activeMainCategoryId === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedCategory(tab.id)}
                  className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap transition-all cursor-pointer flex items-center ${
                    active
                      ? 'bg-[#FF6B00] text-white shadow-[0_6px_16px_-4px_rgba(255,107,0,0.45)]'
                      : 'bg-white dark:bg-[#131317] text-[#5A5854] dark:text-[#B5B0A8] hover:text-[#111113] dark:hover:text-white border border-[#E6E2D8] dark:border-[#23232C]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between md:justify-end gap-3 shrink-0">
            <span className="text-xs font-bold text-[#6B665F] dark:text-[#9A958E] tabular-nums">
              {t.storefront?.allProducts} ({filteredProducts.length})
            </span>

            <div className="flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#FF6B00] shrink-0" />
              <select
                value={selectedGovFilter}
                onChange={(e) => setSelectedGovFilter(e.target.value)}
                aria-label={t.storefront?.allGovernorates || 'Governorate'}
                className="min-h-[44px] text-xs py-2 px-3 rounded-xl border border-[#E6E2D8] dark:border-[#23232C] bg-white dark:bg-[#131317] font-bold text-[#111113] dark:text-[#F7F6F3] focus:outline-none focus:border-[#FF6B00] cursor-pointer"
              >
                <option value="all">{t.storefront?.allGovernorates}</option>
                {TUNISIAN_GOVERNORATES.map((gov) => (
                  <option key={gov.id} value={gov.id}>
                    {language === 'fr'
                      ? gov.nameFr
                      : language === 'en'
                      ? gov.nameEn
                      : `${t.storefront?.governoratePrefix || 'ولاية'} ${gov.nameAr}`}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Smart Buyer Sorting, Stock, Discount & Price Range Bar */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <ArrowUpDown className="w-3.5 h-3.5 text-[#FF6B00] shrink-0" />
                <select
                  value={userSort}
                  onChange={(e) => setUserSort(e.target.value as typeof userSort)}
                  aria-label={
                    language === 'ar' ? 'ترتيب المنتجات' : language === 'fr' ? 'Trier par' : 'Sort products'
                  }
                  className="min-h-[40px] text-xs py-1.5 px-3 rounded-xl border border-[#E6E2D8] dark:border-[#23232C] bg-white dark:bg-[#131317] font-bold text-[#111113] dark:text-[#F7F6F3] focus:outline-none focus:border-[#FF6B00] cursor-pointer"
                >
                  <option value="default">
                    {language === 'ar' ? 'الترتيب: المميز' : language === 'fr' ? 'Tri : En vedette' : 'Sort: Featured'}
                  </option>
                  <option value="price_asc">
                    {language === 'ar' ? 'السعر: من الأقل للأعلى' : language === 'fr' ? 'Prix : croissant' : 'Price: Low to High'}
                  </option>
                  <option value="price_desc">
                    {language === 'ar' ? 'السعر: من الأعلى للأقل' : language === 'fr' ? 'Prix : décroissant' : 'Price: High to Low'}
                  </option>
                  <option value="rating">
                    {language === 'ar' ? 'الأعلى تقييماً' : language === 'fr' ? 'Mieux notés' : 'Top Rated'}
                  </option>
                  <option value="discount_desc">
                    {language === 'ar' ? 'أكبر نسبة خصم' : language === 'fr' ? 'Meilleures remises' : 'Biggest Discount'}
                  </option>
                  <option value="newest">
                    {language === 'ar' ? 'الأحدث وصولاً' : language === 'fr' ? 'Nouveautés' : 'Newest Arrivals'}
                  </option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => setOnlyInStockFilter((prev) => !prev)}
                className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap border ${
                  onlyInStockFilter
                    ? 'bg-[#FF6B00]/12 text-[#FF6B00] border-[#FF6B00]/60'
                    : 'bg-white dark:bg-[#131317] text-[#5A5854] dark:text-[#B5B0A8] border-[#E6E2D8] dark:border-[#23232C] hover:border-[#FF6B00]/40'
                }`}
              >
                {language === 'ar' ? 'متوفر فقط' : language === 'fr' ? 'En stock' : 'In Stock'}
              </button>

              <button
                type="button"
                onClick={() => setOnlyDiscountedFilter((prev) => !prev)}
                className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap border ${
                  onlyDiscountedFilter
                    ? 'bg-[#FF6B00]/12 text-[#FF6B00] border-[#FF6B00]/60'
                    : 'bg-white dark:bg-[#131317] text-[#5A5854] dark:text-[#B5B0A8] border-[#E6E2D8] dark:border-[#23232C] hover:border-[#FF6B00]/40'
                }`}
              >
                {language === 'ar' ? 'عروض وتخفيضات' : language === 'fr' ? 'Promotions' : 'On Sale'}
              </button>

              <button
                type="button"
                onClick={() => setShowPriceFilters((prev) => !prev)}
                className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap border inline-flex items-center gap-1.5 ${
                  showPriceFilters || minPriceFilter.trim() !== '' || maxPriceFilter.trim() !== ''
                    ? 'bg-[#FF6B00]/12 text-[#FF6B00] border-[#FF6B00]/60'
                    : 'bg-white dark:bg-[#131317] text-[#5A5854] dark:text-[#B5B0A8] border-[#E6E2D8] dark:border-[#23232C] hover:border-[#FF6B00]/40'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>{language === 'ar' ? 'نطاق السعر' : language === 'fr' ? 'Fourchette de prix' : 'Price Range'}</span>
              </button>
            </div>

            {(selectedCategory !== 'all' || selectedGovFilter !== 'all' || hasUserCatalogFilters) && (
              <button
                type="button"
                onClick={resetAllCatalogFilters}
                className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold text-[#FF6B00] hover:bg-[#FF6B00]/10 border border-[#FF6B00]/30 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t.storefront?.resetFilters}</span>
              </button>
            )}
          </div>

          {showPriceFilters && (
            <div className="p-3 rounded-2xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#23232C] flex flex-wrap items-center gap-3">
              <span className="text-xs font-bold text-[#5A5854] dark:text-[#B5B0A8]">
                {language === 'ar' ? `السعر (${t.cart.currency}):` : language === 'fr' ? `Prix (${t.cart.currency}) :` : `Price (${t.cart.currency}):`}
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={minPriceFilter}
                  onChange={(e) => setMinPriceFilter(e.target.value)}
                  placeholder={language === 'ar' ? 'الحد الأدنى' : language === 'fr' ? 'Min' : 'Min'}
                  dir="ltr"
                  className="w-28 min-h-[40px] px-3 py-1.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-[#FAF9F7] dark:bg-[#18181E] text-xs font-bold tabular-nums text-[#111113] dark:text-[#F7F6F3] focus:outline-none focus:border-[#FF6B00]"
                />
                <span className="text-xs text-[#7A756D] dark:text-[#8E8980]">—</span>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={maxPriceFilter}
                  onChange={(e) => setMaxPriceFilter(e.target.value)}
                  placeholder={language === 'ar' ? 'الحد الأقصى' : language === 'fr' ? 'Max' : 'Max'}
                  dir="ltr"
                  className="w-28 min-h-[40px] px-3 py-1.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-[#FAF9F7] dark:bg-[#18181E] text-xs font-bold tabular-nums text-[#111113] dark:text-[#F7F6F3] focus:outline-none focus:border-[#FF6B00]"
                />
              </div>
              {(minPriceFilter.trim() !== '' || maxPriceFilter.trim() !== '') && (
                <button
                  type="button"
                  onClick={() => {
                    setMinPriceFilter('');
                    setMaxPriceFilter('');
                  }}
                  className="min-h-[36px] px-2.5 text-xs font-bold text-[#7A756D] dark:text-[#8E8980] hover:text-[#FF6B00] cursor-pointer"
                >
                  {language === 'ar' ? 'مسح السعر' : language === 'fr' ? 'Effacer' : 'Clear'}
                </button>
              )}
            </div>
          )}
        </div>

        {activeSubcategories.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategory(activeMainCategoryId)}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                selectedCategory === activeMainCategoryId
                  ? 'bg-[#FF6B00]/15 text-[#FF6B00] border border-[#FF6B00]/50'
                  : 'bg-white dark:bg-[#131317] text-[#6B665F] dark:text-[#9A958E] border border-[#E6E2D8] dark:border-[#23232C] hover:border-[#FF6B00]/40'
              }`}
            >
              {tCategoriesMap.all || 'الكل'}
            </button>
            {activeSubcategories.map((sub) => {
              const subActive = selectedCategory === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setSelectedCategory(sub.id)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                    subActive
                      ? 'bg-[#FF6B00]/15 text-[#FF6B00] border border-[#FF6B00]/50'
                      : 'bg-white dark:bg-[#131317] text-[#6B665F] dark:text-[#9A958E] border border-[#E6E2D8] dark:border-[#23232C] hover:border-[#FF6B00]/40'
                  }`}
                >
                  {sub.label}
                </button>
              );
            })}
          </div>
        )}

        {filteredProducts.length === 0 ? (
          <div className="py-12 text-center bg-white dark:bg-[#131317] rounded-2xl border border-[#E6E2D8] dark:border-[#23232C] p-6 space-y-3">
            <h3 className="text-sm font-bold text-[#111113] dark:text-[#F7F6F3]">
              {t.storefront?.noProductsFound}
            </h3>
            <p className="text-xs text-[#6B665F] dark:text-[#9A958E]">
              {t.storefront?.noProductsDesc}
            </p>
            <button
              type="button"
              onClick={resetAllCatalogFilters}
              className="min-h-[44px] px-4 inline-flex items-center text-xs font-extrabold text-[#FF6B00] hover:underline cursor-pointer"
            >
              {t.storefront?.resetFilters}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4 lg:gap-5">
            {filteredProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </section>
      )}

      {/* 5. MARKETPLACE IDENTITY & TRUST STRIP (1-LEVEL ARCHITECTURAL HAIRLINE GRID) */}
      {showTrustStrip && (
      <section className="max-w-7xl mx-auto px-3 sm:px-6 w-full pt-2">
        <div className="rounded-3xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#23232C] overflow-hidden">
          <div className="px-5 sm:px-8 py-5 sm:py-6 border-b border-[#E6E2D8] dark:border-[#23232C] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="text-[10px] font-black uppercase tracking-[0.2em] text-[#FF6B00] block">
                NIAPOLOR MARKETPLACE
              </span>
              <h2 className="text-base sm:text-lg font-black text-[#111113] dark:text-[#F7F6F3]">
                {t.storefront?.marketplaceTitle}
              </h2>
              <p className="text-xs text-[#6B665F] dark:text-[#9A958E] max-w-2xl">
                {t.storefront?.marketplaceSubtitle}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setCurrentView('companies');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#111113] dark:bg-[#1D1D24] hover:bg-[#FF6B00] dark:hover:bg-[#FF6B00] border border-transparent dark:border-[#2C2C36] text-white text-xs font-bold transition-colors cursor-pointer shrink-0"
            >
              <Store className="w-4 h-4" />
              <span>{t.storefront?.marketplaceCta}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-px bg-[#E6E2D8] dark:bg-[#23232C]">
            <div className="p-4 sm:p-5 bg-white dark:bg-[#131317] flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#FF6B00]/12 text-[#FF6B00] flex items-center justify-center shrink-0">
                <Truck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-xs font-extrabold text-[#111113] dark:text-[#F7F6F3]">
                  {t.storefront?.trustFastDelivery}
                </h3>
                <p className="text-[11px] text-[#6B665F] dark:text-[#9A958E] mt-0.5 leading-snug">
                  {t.storefront?.trustFastDeliveryDesc}
                </p>
              </div>
            </div>

            <div className="p-4 sm:p-5 bg-white dark:bg-[#131317] flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <CreditCard className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-xs font-extrabold text-[#111113] dark:text-[#F7F6F3]">
                  {t.storefront?.trustCod}
                </h3>
                <p className="text-[11px] text-[#6B665F] dark:text-[#9A958E] mt-0.5 leading-snug">
                  {t.storefront?.trustCodDesc}
                </p>
              </div>
            </div>

            <div className="p-4 sm:p-5 bg-white dark:bg-[#131317] flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#FF6B00]/12 text-[#FF6B00] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-xs font-extrabold text-[#111113] dark:text-[#F7F6F3]">
                  {t.storefront?.trustGenuine}
                </h3>
                <p className="text-[11px] text-[#6B665F] dark:text-[#9A958E] mt-0.5 leading-snug">
                  {t.storefront?.trustGenuineDesc}
                </p>
              </div>
            </div>

            <div className="p-4 sm:p-5 bg-white dark:bg-[#131317] flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#C8A25A]/15 text-[#C8A25A] flex items-center justify-center shrink-0">
                <Store className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-xs font-extrabold text-[#111113] dark:text-[#F7F6F3]">
                  {t.storefront?.trustDirectSupport}
                </h3>
                <p className="text-[11px] text-[#6B665F] dark:text-[#9A958E] mt-0.5 leading-snug">
                  {t.storefront?.trustDirectSupportDesc}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>
      )}
    </div>
  );
};
