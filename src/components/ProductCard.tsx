import React from 'react';
import { Product } from '../types';
import { useStore } from '../context/StoreContext';
import { Heart, ShoppingBag, Star, Check } from 'lucide-react';
import { getGovernorateName } from '../data/governorates';
import { handleStoreImageError, handleStoreImageLoad } from '../lib/imageFallback';

interface ProductCardProps {
  product: Product;
  rankNumber?: number;
  onSelectProduct?: (product: Product) => void;
}

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  rankNumber,
  onSelectProduct,
}) => {
  const {
    language,
    t,
    setSelectedProductId,
    addToCart,
    wishlist,
    toggleWishlist,
    siteSettings,
  } = useStore();

  const [isAddedRecently, setIsAddedRecently] = React.useState(false);
  const isWishlisted = wishlist.includes(product.id);
  const discountPercent = product.originalPrice && product.originalPrice > product.price
    ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
    : 0;

  const display = siteSettings.productDisplay;
  const showDiscountBadge = display?.showDiscountBadge !== false;
  const showFeaturedBadge = display?.showFeaturedBadge !== false;
  const showCompanyName = display?.showCompanyName !== false;
  const showRatings = display?.showRatings !== false;
  const showQuickAdd = display?.showQuickAdd !== false;
  const showStockStatus = display?.showStockStatus === true;
  const lowStockThreshold = typeof display?.lowStockThreshold === 'number' ? display.lowStockThreshold : 5;
  const enableWishlist = siteSettings.customerExperience?.enableWishlist !== false;

  const handleOpenProduct = () => {
    if (onSelectProduct) {
      onSelectProduct(product);
    } else {
      setSelectedProductId(product.id);
    }
  };

  const handleAddToCart = (e: React.MouseEvent) => {
    e.stopPropagation();
    addToCart(product, 1);
    setIsAddedRecently(true);
    setTimeout(() => setIsAddedRecently(false), 1200);
  };

  const prodName =
    product.name?.[language] ||
    (typeof (product as any).name === 'string' ? (product as any).name : product.name?.ar);

  return (
    <article className="group h-full bg-white dark:bg-[#131317] rounded-2xl border border-[#E6E2D8] dark:border-[#23232C] hover:border-[#FF6B00]/65 flex flex-col justify-between transition-all duration-200 hover:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.35)] dark:hover:shadow-[0_18px_40px_-14px_rgba(255,107,0,0.16)] overflow-hidden">
      <div>
        {/* Image-First Studio Presentation */}
        <div
          onClick={handleOpenProduct}
          className="relative w-full aspect-[4/3] bg-[#F5F3EE] dark:bg-[#0D0D10] overflow-hidden cursor-pointer border-b border-[#ECE8DF] dark:border-[#1E1E26]"
        >
          <img
            src={product.images[0] || '/assets/images/niapolor-badge.webp'}
            alt={prodName}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={handleStoreImageError}
            onLoad={handleStoreImageLoad}
            className="w-full h-full object-cover object-center block group-hover:scale-105 transition-transform duration-300 ease-out"
          />

          {/* Single Clean Corner Highlight (Discount OR Featured, never stacked) */}
          {showDiscountBadge && discountPercent > 0 ? (
            <span
              dir="ltr"
              className={`absolute top-2.5 ${language === 'ar' ? 'right-2.5' : 'left-2.5'} bg-[#FF6B00] text-white text-[11px] font-black tracking-wide px-2.5 py-0.5 rounded-md tabular-nums inline-block`}
            >
              -{discountPercent}%
            </span>
          ) : showFeaturedBadge && product.featured ? (
            <span
              className={`absolute top-2.5 ${language === 'ar' ? 'right-2.5' : 'left-2.5'} bg-[#111113]/85 dark:bg-[#18181E]/90 border border-white/10 backdrop-blur-xs text-white text-[10px] font-extrabold uppercase tracking-[0.14em] px-2.5 py-0.5 rounded-md`}
            >
              {language === 'ar' ? 'حصري' : language === 'fr' ? 'Exclusif' : 'Featured'}
            </span>
          ) : null}

          {/* Wishlist Heart Button */}
          {enableWishlist && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleWishlist(product.id);
              }}
              aria-label="Toggle Wishlist"
              className={`absolute top-2.5 ${language === 'ar' ? 'left-2.5' : 'right-2.5'} w-11 h-11 rounded-full bg-white/95 dark:bg-[#18181E]/90 border border-[#E6E2D8] dark:border-[#2C2C36] flex items-center justify-center transition-all cursor-pointer shadow-xs ${
                isWishlisted ? 'text-red-500 border-red-500/40' : 'text-[#7A756D] dark:text-[#9A958E] hover:text-red-500'
              }`}
            >
              <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-red-500' : ''}`} />
            </button>
          )}
        </div>

        {/* Clean Unboxed Product Info */}
        <div className="p-4 pb-2 space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-[#7A756D] dark:text-[#8E8980] font-semibold min-w-0">
            {rankNumber !== undefined && (
              <>
                <span className="font-black text-[#C8A25A] tabular-nums shrink-0">
                  #{rankNumber < 10 ? `0${rankNumber}` : rankNumber}
                </span>
                <span aria-hidden="true" className="shrink-0">·</span>
              </>
            )}
            {showCompanyName && (
              <>
                <span className="text-[#FF6B00] truncate" title={product.companyName}>
                  {product.companyName}
                </span>
                <span aria-hidden="true" className="shrink-0">·</span>
              </>
            )}
            <span className="shrink-0 truncate" title={getGovernorateName(product.governorate, language)}>
              {getGovernorateName(product.governorate, language)}
            </span>
          </div>

          <h3
            onClick={handleOpenProduct}
            className="text-sm sm:text-[15px] font-bold text-[#111113] dark:text-[#F7F6F3] group-hover:text-[#FF6B00] transition-colors line-clamp-2 min-h-[2.5rem] leading-snug cursor-pointer"
            title={prodName}
          >
            {prodName}
          </h3>

          <div className="flex items-center justify-between pt-1 gap-2">
            <div className="flex items-baseline gap-1.5 flex-wrap">
              <span className="text-base sm:text-lg font-black text-[#111113] dark:text-[#F7F6F3] tabular-nums">
                {product.price.toFixed(3)}
              </span>
              <span className="text-xs font-bold text-[#FF6B00]">
                {t.cart.currency}
              </span>
              {product.originalPrice && product.originalPrice > product.price && (
                <span className="text-xs text-[#8A857C] dark:text-[#6E6A63] line-through tabular-nums">
                  {product.originalPrice.toFixed(3)}
                </span>
              )}
            </div>

            {showRatings && (
              <div className="flex items-center gap-1 text-xs shrink-0">
                <Star className="w-3.5 h-3.5 fill-[#FF6B00] text-[#FF6B00]" />
                <span className="font-bold text-[#111113] dark:text-[#F7F6F3] tabular-nums">{product.rating || '4.9'}</span>
                <span className="text-[11px] text-[#8A857C] dark:text-[#6E6A63] tabular-nums">
                  ({product.reviewCount || 12})
                </span>
              </div>
            )}
          </div>

          {showStockStatus && (
            <p
              className={`text-[11px] font-bold ${
                product.stock <= 0
                  ? 'text-red-500'
                  : product.stock <= lowStockThreshold
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {product.stock <= 0
                ? t.product.outOfStock
                : product.stock <= lowStockThreshold
                ? language === 'fr'
                  ? `Plus que ${product.stock} en stock`
                  : language === 'en'
                  ? `Only ${product.stock} left`
                  : `متبقي ${product.stock} فقط`
                : language === 'fr'
                ? 'En stock'
                : language === 'en'
                ? 'In stock'
                : 'متوفر في المخزون'}
            </p>
          )}
        </div>
      </div>

      {/* Crisp Action Footer */}
      {showQuickAdd && (
        <div className="p-4 pt-2.5 mt-auto">
          <button
            type="button"
            onClick={handleAddToCart}
            disabled={product.stock <= 0}
            className={`w-full min-h-[46px] py-3 rounded-xl text-[13px] font-extrabold tracking-wide flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed ${
              isAddedRecently
                ? 'bg-emerald-600 text-white'
                : 'bg-[#FF6B00] hover:bg-[#E05E00] text-white'
            }`}
          >
            {isAddedRecently ? (
              <>
                <Check className="w-4 h-4" />
                <span>{t.product.addedToCart}</span>
              </>
            ) : (
              <>
                <ShoppingBag className="w-4 h-4" />
                <span>{product.stock > 0 ? t.product.addToCart : t.product.outOfStock}</span>
              </>
            )}
          </button>
        </div>
      )}
    </article>
  );
};
