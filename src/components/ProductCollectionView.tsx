import React from 'react';
import { ArrowRight } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { ProductCard } from './ProductCard';

interface ProductCollectionViewProps {
  section: 'exclusive-offers' | 'best-sellers' | 'suggested';
}

export const ProductCollectionView: React.FC<ProductCollectionViewProps> = ({ section }) => {
  const { products, language, setCurrentView } = useStore();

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

      {/* 2-Column Vertical Scrollable Grid */}
      <div className="max-w-7xl mx-auto">
        {sectionProducts.length > 0 ? (
          <div className="grid grid-cols-2 gap-4 p-4">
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
