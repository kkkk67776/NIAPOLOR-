import React, { useState } from 'react';
import { ArrowRight, WifiOff, RefreshCw } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import {
  MARKETPLACE_MAIN_CATEGORIES,
  templateToCategoryItem,
  resolveCategoryLabel,
  sortCategories,
  getCategoryDescendantIds,
} from '../data/marketplaceCategories';

export const AllCategoriesView: React.FC = () => {
  const {
    categories,
    products,
    language,
    t,
    setSelectedCategory,
    setCurrentView,
    isStoreLoading,
    storeError,
    isReconnecting,
    retryConnection,
  } = useStore();

  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const activeProducts = products.filter((p) => p.active);
  const tCategoriesMap = t.categories as Record<string, string>;

  const rawCategories = Array.isArray(categories) ? categories : [];
  const visibleBackend = rawCategories.filter((c) => c.id !== 'all' && c.visible !== false);
  const effectiveCategories =
    visibleBackend.length > 0
      ? visibleBackend
      : !isStoreLoading && !storeError
      ? MARKETPLACE_MAIN_CATEGORIES.map((tpl) => templateToCategoryItem(tpl))
      : [];

  const visibleIdSet = new Set(effectiveCategories.map((c) => c.id));
  const mainCategories = sortCategories(
    effectiveCategories.filter((c) => !c.parentId || !visibleIdSet.has(c.parentId))
  );

  const categoryList = mainCategories.map((c) => {
    const descendantIds = getCategoryDescendantIds(rawCategories, c.id);
    const count = activeProducts.filter((p) => descendantIds.has(p.category)).length;
    const imageUrl = typeof c.imageUrl === 'string' ? c.imageUrl.trim() : '';
    return {
      ...c,
      label: resolveCategoryLabel(c, language, tCategoriesMap),
      icon: c.icon || '📦',
      imageUrl,
      count,
    };
  });

  const formatProductCount = (count: number) => {
    if (language === 'ar') {
      if (count === 2) return '2 منتجان';
      if (count >= 3 && count <= 10) return `${count} منتجات`;
      return `${count} منتج`;
    }
    if (language === 'fr') {
      return `${count} ${count <= 1 ? 'produit' : 'produits'}`;
    }
    return `${count} ${count === 1 ? 'product' : 'products'}`;
  };

  const handleBackHome = () => {
    setCurrentView('store');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectCategory = (catId: string) => {
    setSelectedCategory(catId);
    setCurrentView('store');
    setTimeout(() => {
      const el = document.getElementById('niapolor-catalog');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 80);
  };

  const pageTitle =
    language === 'ar'
      ? 'جميع الأقسام'
      : language === 'fr'
      ? 'Toutes les catégories'
      : 'All Categories';

  const backLabel =
    language === 'ar'
      ? 'العودة للرئيسية'
      : language === 'fr'
      ? "Retour à l'accueil"
      : 'Back to Home';

  return (
    <div
      dir={language === 'ar' ? 'rtl' : 'ltr'}
      className="min-h-[70vh] pb-24 bg-[#FAF9F7] dark:bg-[#0B0B0D] transition-colors"
    >
      {/* Simple Page Header */}
      <div className="max-w-7xl mx-auto px-4 pt-5 pb-2 border-b border-[#E6E2D8] dark:border-[#23232C]">
        <div className="flex items-center justify-between gap-3">
          <a
            href="/"
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              handleBackHome();
            }}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-2.5 py-1.5 rounded-xl text-xs font-extrabold text-[#FF6B00] hover:bg-[#FF6B00]/10 active:scale-95 transition-all cursor-pointer shrink-0"
          >
            <ArrowRight className={`w-4 h-4 ${language !== 'ar' ? 'rotate-180' : ''}`} />
            <span>{backLabel}</span>
          </a>

          <h1 className="text-base sm:text-xl font-black tracking-tight text-[#111113] dark:text-[#F7F6F3] truncate">
            {pageTitle}
          </h1>

          <span className="text-[11px] font-bold text-[#6B665F] dark:text-[#9A958E] tabular-nums shrink-0">
            {categoryList.length}
          </span>
        </div>
      </div>

      {/* 2-Column Vertical Scrollable Grid */}
      <div className="max-w-7xl mx-auto">
        {isStoreLoading && categoryList.length === 0 ? (
          <div className="grid grid-cols-2 gap-4 p-4">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="aspect-[4/3] rounded-2xl bg-[#ECE8DF] dark:bg-[#1F1F28] animate-pulse"
              />
            ))}
          </div>
        ) : storeError && categoryList.length === 0 ? (
          <div role="alert" className="max-w-md mx-auto p-8 text-center space-y-4">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[#FF6B00]/12 text-[#FF6B00] flex items-center justify-center">
              <WifiOff className="w-6 h-6" />
            </div>
            <p className="text-sm font-extrabold text-[#111113] dark:text-[#F7F6F3]">{storeError}</p>
            <button
              type="button"
              disabled={isReconnecting}
              onClick={() => {
                void retryConnection();
              }}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isReconnecting ? 'animate-spin' : ''}`} />
              <span>{isReconnecting ? 'جارٍ إعادة المحاولة...' : 'إعادة المحاولة'}</span>
            </button>
          </div>
        ) : (
        <div className="grid grid-cols-2 gap-4 p-4">
          {categoryList.map((cat) => {
            const hasImage = Boolean(cat.imageUrl && !failedImages[`${cat.id}:${cat.imageUrl}`]);
            return (
              <button
                key={cat.id}
                type="button"
                title={cat.label}
                onClick={() => handleSelectCategory(cat.id)}
                className="group relative aspect-[4/3] rounded-2xl overflow-hidden bg-[#131317] border border-[#E6E2D8] dark:border-[#23232C] hover:border-[#FF6B00]/75 shadow-sm hover:shadow-[0_16px_36px_-12px_rgba(255,107,0,0.22)] hover:scale-[1.02] active:scale-95 transition-all duration-200 cursor-pointer"
              >
                {hasImage ? (
                  <>
                    <img
                      src={cat.imageUrl}
                      alt={cat.label}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedImages((prev) => ({
                          ...prev,
                          [`${cat.id}:${cat.imageUrl}`]: true,
                        }))
                      }
                      className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 ease-out"
                    />
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-gradient-to-t from-[#0B0B0D]/95 via-[#0B0B0D]/40 to-transparent"
                    />
                    <div className="relative z-10 h-full w-full p-3.5 flex flex-col items-center justify-end text-center">
                      <h2 className="text-xs sm:text-sm font-black text-white leading-snug line-clamp-2 group-hover:text-[#FF8A33] transition-colors">
                        {cat.label}
                      </h2>
                      <span className="text-[10px] sm:text-[11px] font-semibold text-[#B5B0A8] tabular-nums mt-0.5 block">
                        {formatProductCount(cat.count)}
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="relative z-10 h-full w-full p-3.5 flex flex-col items-center justify-center gap-1.5 text-center bg-[#131317]">
                    <span className="text-3xl sm:text-4xl leading-none" aria-hidden="true">
                      {cat.icon}
                    </span>
                    <h2 className="text-xs sm:text-sm font-black text-white leading-snug line-clamp-2 group-hover:text-[#FF8A33] transition-colors mt-1">
                      {cat.label}
                    </h2>
                    <span className="text-[10px] sm:text-[11px] font-semibold text-[#B5B0A8] tabular-nums block">
                      {formatProductCount(cat.count)}
                    </span>
                  </div>
                )}
              </button>
            );
          })}
        </div>
        )}
      </div>
    </div>
  );
};
