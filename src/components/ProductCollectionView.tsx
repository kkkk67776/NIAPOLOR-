import React from 'react';
import { ArrowRight, WifiOff, RefreshCw } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ProductCard } from './ProductCard';

interface ProductCollectionViewProps {
  section: 'exclusive-offers' | 'best-sellers' | 'suggested';
}

export const ProductCollectionView: React.FC<ProductCollectionViewProps> = ({ section }) => {
  const {
    products,
    language,
    setCurrentView,
    isStoreLoading,
    storeError,
    isReconnecting,
    retryConnection,
  } = useStore();

  const activeProducts = products.filter((p) => p.active);

  const sectionProducts =
    section === 'exclusive-offers'
      ? activeProducts.slice().sort((a, b) => {
          const aScore =
            (a.featured ? 2 : 0) + (a.originalPrice && a.originalPrice > a.price ? 1 : 0);
          const bScore =
            (b.featured ? 2 : 0) + (b.originalPrice && b.originalPrice > b.price ? 1 : 0);
          return bScore - aScore;
        })
      : section === 'best-sellers'
      ? activeProducts
          .slice()
          .sort(
            (a, b) =>
              b.rating * 10 + (b.reviewCount || 0) - (a.rating * 10 + (a.reviewCount || 0))
          )
      : activeProducts
          .slice()
          .sort((a, b) => (b.stock > 0 ? 1 : 0) - (a.stock > 0 ? 1 : 0));

  const pageTitle =
    section === 'exclusive-offers'
      ? language === 'ar'
        ? 'منتجات مميزة وعروض حصرية'
        : language === 'fr'
        ? 'Produits vedettes & Offres exclusives'
        : 'Featured & Exclusive Offers'
      : section === 'best-sellers'
      ? language === 'ar'
        ? 'الأكثر مبيعاً'
        : language === 'fr'
        ? 'Meilleures ventes'
        : 'Best Sellers'
      : language === 'ar'
      ? 'مقترحة لك'
      : language === 'fr'
      ? 'Suggérés pour vous'
      : 'Suggested for You';

  const backLabel =
    language === 'ar' ? 'العودة' : language === 'fr' ? 'Retour' : 'Back';

  const emptyLabel =
    language === 'ar'
      ? 'لا توجد منتجات متاحة في هذا القسم حالياً.'
      : language === 'fr'
      ? 'Aucun produit disponible dans cette section pour le moment.'
      : 'No products available in this section right now.';

  const handleBackHome = () => {
    setCurrentView('store');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  return (
    <div
      dir={language === 'ar' ? 'rtl' : 'ltr'}
      className="min-h-[70vh] pb-24 bg-[#FAF9F7] dark:bg-[#0B0B0D] transition-colors"
    >
      {/* Sticky Page Header */}
      <div className="sticky top-0 z-20 bg-[#FAF9F7]/95 dark:bg-[#0B0B0D]/95 backdrop-blur-sm border-b border-[#E6E2D8] dark:border-[#23232C]">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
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
            {sectionProducts.length}
          </span>
        </div>
      </div>

      {/* Responsive Product Grid (1 comfortable card per row on mobile) */}
      <div className="max-w-7xl mx-auto">
        {isStoreLoading && sectionProducts.length === 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5 p-4 sm:px-6">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="rounded-2xl overflow-hidden bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#23232C] animate-pulse"
              >
                <div className="aspect-[4/3] w-full bg-[#ECE8DF] dark:bg-[#1F1F28]" />
                <div className="p-4 space-y-2.5">
                  <div className="h-3.5 w-4/5 rounded bg-[#ECE8DF] dark:bg-[#1F1F28]" />
                  <div className="h-4 w-2/5 rounded bg-[#FF6B00]/20" />
                </div>
              </div>
            ))}
          </div>
        ) : storeError && sectionProducts.length === 0 ? (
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
        ) : sectionProducts.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5 p-4 sm:px-6">
            {sectionProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        ) : (
          <div className="p-10 text-center text-xs font-semibold text-[#6B665F] dark:text-[#9A958E]">
            {emptyLabel}
          </div>
        )}
      </div>
    </div>
  );
};
