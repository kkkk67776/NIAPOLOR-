import React, { useState, useEffect } from 'react';
import { useStore } from '../context/StoreContext';
import { 
  X, 
  Star, 
  ShoppingBag, 
  Truck, 
  ShieldCheck, 
  Building2, 
  MapPin, 
  Heart, 
  Share2, 
  CheckCircle,
  Plus,
  Minus,
  MessageSquare,
  Phone,
  ZoomIn,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import { getGovernorateName } from '../data/governorates';
import { handleStoreImageError, handleStoreImageLoad } from '../lib/imageFallback';
import { formatAmount } from '../lib/currency';

export const ProductDetailModal: React.FC = () => {
  const { 
    selectedProductId, 
    setSelectedProductId, 
    products, 
    companies,
    language, 
    t, 
    addToCart, 
    wishlist, 
    toggleWishlist, 
    addProductReview,
    setIsCartOpen,
    isOnline,
    siteSettings
  } = useStore();

  const product = products.find(p => p.id === selectedProductId);

  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [reviewAuthor, setReviewAuthor] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [orderTrackingNumber, setOrderTrackingNumber] = useState('');
  const [orderPhone, setOrderPhone] = useState('');
  const [showVerifyFields, setShowVerifyFields] = useState(false);
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [showReviewSuccess, setShowReviewSuccess] = useState(false);
  const [reviewSavedVerified, setReviewSavedVerified] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [isZoomed, setIsZoomed] = useState(false);
  const [zoomOrigin, setZoomOrigin] = useState({ x: 50, y: 50 });
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);

  useEffect(() => {
    setActiveImageIndex(0);
    setQuantity(1);
    setShareCopied(false);
    setReviewError('');
    setShowReviewSuccess(false);
    setIsZoomed(false);
    setIsLightboxOpen(false);
  }, [selectedProductId]);

  useEffect(() => {
    if (!selectedProductId) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isLightboxOpen) {
          setIsLightboxOpen(false);
        } else {
          setSelectedProductId(null);
        }
      } else if (isLightboxOpen && product && product.images.length > 1) {
        if (e.key === 'ArrowRight') {
          setActiveImageIndex((prev) => (prev + 1) % product.images.length);
        } else if (e.key === 'ArrowLeft') {
          setActiveImageIndex((prev) => (prev - 1 + product.images.length) % product.images.length);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedProductId, isLightboxOpen, product, setSelectedProductId]);

  if (!product) return null;

  const linkedPartner = companies.find((c) => c.id === product.companyId);
  const displaySellerType = product.sellerType || linkedPartner?.sellerType || 'company';
  const displaySellerName = linkedPartner?.name || product.sellerName || product.companyName;
  const displayGov = linkedPartner?.governorate || product.sellerGovernorate || product.governorate;
  const displayDelegation = linkedPartner?.delegation || product.delegation || '';
  const displayIsPhonePublic =
    typeof product.isPhonePublic === 'boolean'
      ? product.isPhonePublic
      : Boolean(linkedPartner?.isPhonePublic);
  const displayPhone = displayIsPhonePublic
    ? (linkedPartner?.phone || product.sellerPhone || '')
    : '';
  const displayDeliveryBy = product.deliveryBy || linkedPartner?.deliveryBy;
  const displayDeliveryCost =
    typeof product.deliveryCost === 'number'
      ? product.deliveryCost
      : linkedPartner?.deliveryCost;

  const sellerTypeLabel =
    displaySellerType === 'citizen'
      ? language === 'ar' ? 'بائع مواطن' : language === 'fr' ? 'Vendeur particulier' : 'Private Seller'
      : displaySellerType === 'store'
      ? language === 'ar' ? 'متجر' : language === 'fr' ? 'Boutique' : 'Store'
      : displaySellerType === 'distributor'
      ? language === 'ar' ? 'موزع' : language === 'fr' ? 'Distributeur' : 'Distributor'
      : '';

  const deliveryByLabel =
    displayDeliveryBy === 'seller'
      ? language === 'ar' ? 'توصيل عبر البائع' : language === 'fr' ? 'Livraison par le vendeur' : 'Seller delivery'
      : displayDeliveryBy === 'niapolor'
      ? language === 'ar' ? 'توصيل NIAPOLOR' : language === 'fr' ? 'Livraison NIAPOLOR' : 'NIAPOLOR delivery'
      : '';

  const isWishlisted = wishlist.includes(product.id);
  const discountPercent = product.originalPrice 
    ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
    : 0;

  const relatedProducts = products
    .filter(p => p.id !== product.id && p.category === product.category)
    .slice(0, 3);

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline || reviewSubmitting) return;
    setReviewError('');
    setShowReviewSuccess(false);

    const author = reviewAuthor.trim();
    const comment = reviewComment.trim();
    if (!author || !comment) return;
    if (/[<>]/.test(author) || /[<>]/.test(comment)) {
      setReviewError((t.product as any).reviewErrorHtml || 'يرجى كتابة تقييم نصي سليم خالٍ من وسوم HTML.');
      return;
    }

    setReviewSubmitting(true);
    const res = await addProductReview(product.id, {
      authorName: author,
      rating: reviewRating,
      comment,
      ...(orderTrackingNumber.trim() ? { orderTrackingNumber: orderTrackingNumber.trim() } : {}),
      ...(orderPhone.trim() ? { orderPhone: orderPhone.trim() } : {}),
    });
    setReviewSubmitting(false);

    if (!res.ok) {
      setReviewError(res.error || 'تعذر حفظ التقييم على الخادم.');
      return;
    }

    setReviewAuthor('');
    setReviewComment('');
    setOrderTrackingNumber('');
    setOrderPhone('');
    setReviewSavedVerified(Boolean(res.verifiedPurchase));
    setShowReviewSuccess(true);
    setTimeout(() => setShowReviewSuccess(false), 4500);
  };

  const handleBuyNow = () => {
    addToCart(product, quantity);
    setSelectedProductId(null);
    setIsCartOpen(true);
  };

  return (
    <div
      className="fixed inset-0 z-[55] overflow-y-auto bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 animate-fadeIn"
      onClick={() => setSelectedProductId(null)}
    >
      <div 
        className="bg-white dark:bg-[#0B0B0D] w-full max-w-5xl rounded-3xl shadow-2xl border border-[#E6E2D8] dark:border-[#23232C] overflow-hidden relative my-auto max-h-[92vh] flex flex-col text-[#111113] dark:text-[#F7F6F3]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close Button */}
        <button
          onClick={() => setSelectedProductId(null)}
          aria-label="Close modal"
          className="absolute top-3.5 left-3.5 sm:top-5 sm:left-5 z-20 w-11 h-11 rounded-full bg-white/95 dark:bg-[#131317]/95 hover:bg-white dark:hover:bg-[#1D1D24] border border-[#E6E2D8] dark:border-[#23232C] text-[#5A5854] dark:text-[#B5B0A8] hover:text-[#111113] dark:hover:text-[#F7F6F3] flex items-center justify-center shadow-md transition-all cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Modal Scrollable Body */}
        <div className="overflow-y-auto p-5 sm:p-8 space-y-8">
          
          {/* Main 2-Column Product Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            
            {/* Column 1: Multi-Image Gallery (7 cols on desktop) */}
            <div className="lg:col-span-7 space-y-4">
              <div
                onClick={() => setIsLightboxOpen(true)}
                onMouseEnter={() => setIsZoomed(true)}
                onMouseLeave={() => {
                  setIsZoomed(false);
                  setZoomOrigin({ x: 50, y: 50 });
                }}
                onMouseMove={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const x = Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100));
                  const y = Math.min(100, Math.max(0, ((e.clientY - rect.top) / rect.height) * 100));
                  setZoomOrigin({ x, y });
                }}
                className="group relative aspect-4/3 rounded-2xl bg-[#FAF9F7] dark:bg-[#131317] overflow-hidden border border-[#E6E2D8] dark:border-[#23232C] cursor-zoom-in"
              >
                <img 
                  src={product.images[activeImageIndex] || product.images[0] || '/assets/images/niapolor-badge.webp'} 
                  alt={product.name[language]}
                  referrerPolicy="no-referrer"
                  onError={handleStoreImageError}
                  onLoad={handleStoreImageLoad}
                  style={{ transformOrigin: `${zoomOrigin.x}% ${zoomOrigin.y}%` }}
                  className={`w-full h-full object-cover object-center transition-transform duration-200 ${
                    isZoomed ? 'lg:scale-150' : 'scale-100'
                  }`}
                />

                {discountPercent > 0 && (
                  <span className={`absolute top-4 ${language === 'ar' ? 'right-4' : 'left-4'} bg-[#FF6B00] text-white text-xs font-black px-3 py-1.5 rounded-lg shadow-sm tabular-nums pointer-events-none`}>
                    <span dir="ltr" className="inline-block">-{discountPercent}%</span> {t.product.discountOff}
                  </span>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsLightboxOpen(true);
                  }}
                  aria-label={language === 'ar' ? 'تكبير الصورة' : language === 'fr' ? 'Agrandir l’image' : 'Expand image'}
                  className={`absolute bottom-3 ${language === 'ar' ? 'left-3' : 'right-3'} min-w-[40px] min-h-[40px] px-2.5 rounded-xl bg-black/60 hover:bg-[#FF6B00] text-white text-[11px] font-bold inline-flex items-center gap-1.5 backdrop-blur-xs transition-colors cursor-pointer`}
                >
                  <ZoomIn className="w-4 h-4" />
                  <span className="hidden sm:inline">
                    {language === 'ar' ? 'تكبير' : language === 'fr' ? 'Zoomer' : 'Zoom'}
                  </span>
                </button>
              </div>

              {/* Thumbnails row */}
              {product.images.length > 1 && (
                <div className="flex items-center gap-3 overflow-x-auto pb-2">
                  {product.images.map((img, idx) => (
                    <button
                      key={idx}
                      onClick={() => setActiveImageIndex(idx)}
                      className={`relative w-20 h-20 rounded-xl overflow-hidden border-2 transition-all shrink-0 ${
                        activeImageIndex === idx ? 'border-[#FF6B00] ring-2 ring-[#FF6B00]/20' : 'border-[#E6E2D8] dark:border-[#32323C] opacity-70 hover:opacity-100'
                      }`}
                    >
                      <img 
                        src={img} 
                        alt="Thumbnail" 
                        referrerPolicy="no-referrer" 
                        onError={handleStoreImageError}
                        onLoad={handleStoreImageLoad}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}

              {/* Trust Badges Strip */}
              <div className="grid grid-cols-3 gap-3 pt-3 border-t border-[#E6E2D8] dark:border-[#23232C] text-center">
                <div className="p-3 bg-[#F3F1EC] dark:bg-[#18181E] rounded-xl text-xs space-y-1 border border-[#E6E2D8] dark:border-[#23232C]">
                  <ShieldCheck className="w-5 h-5 text-[#FF6B00] mx-auto" />
                  <p className="font-bold text-[#111113] dark:text-[#F7F6F3]">
                    {language === 'ar' ? 'ضمان أصلي 100%' : language === 'fr' ? 'Garantie 100% authentique' : '100% Authentic Warranty'}
                  </p>
                  <p className="text-[#7A756D] dark:text-[#8E8980] text-[11px]">
                    {language === 'ar' ? 'جودة مفحوصة ومعتمدة' : language === 'fr' ? 'Qualité vérifiée & certifiée' : 'Verified & certified quality'}
                  </p>
                </div>
                <div className="p-3 bg-[#F3F1EC] dark:bg-[#18181E] rounded-xl text-xs space-y-1 border border-[#E6E2D8] dark:border-[#23232C]">
                  <Truck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 mx-auto" />
                  <p className="font-bold text-[#111113] dark:text-[#F7F6F3]">
                    {language === 'ar' ? 'توصيل لكافة الولايات' : language === 'fr' ? 'Livraison 24 gouvernorats' : '24-Governorate Delivery'}
                  </p>
                  <p className="text-[#7A756D] dark:text-[#8E8980] text-[11px]">
                    {language === 'ar' ? 'شحن سريع خلال 24-48 ساعة' : language === 'fr' ? 'Expédition sous 24-48h' : 'Fast 24-48h dispatch'}
                  </p>
                </div>
                <div className="p-3 bg-[#F3F1EC] dark:bg-[#18181E] rounded-xl text-xs space-y-1 border border-[#E6E2D8] dark:border-[#23232C]">
                  <CheckCircle className="w-5 h-5 text-blue-600 dark:text-blue-400 mx-auto" />
                  <p className="font-bold text-[#111113] dark:text-[#F7F6F3]">
                    {language === 'ar' ? 'معاينة قبل الدفع' : language === 'fr' ? 'Vérification à la livraison' : 'Inspect Before Payment'}
                  </p>
                  <p className="text-[#7A756D] dark:text-[#8E8980] text-[11px]">
                    {language === 'ar' ? 'دفع آمن إلكترونياً أو نقداً' : language === 'fr' ? 'Paiement en ligne ou à la réception' : 'Online or cash on delivery'}
                  </p>
                </div>
              </div>
            </div>

            {/* Column 2: Product Purchase Module (5 cols on desktop) */}
            <div className="lg:col-span-5 space-y-6">
              
              {/* Company & Governorate meta */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#7A756D] dark:text-[#8E8980]">
                  <span className="flex items-center gap-1.5 font-semibold text-[#FF6B00]">
                    {linkedPartner?.logo ? (
                      <img
                        src={linkedPartner.logo}
                        alt={displaySellerName}
                        referrerPolicy="no-referrer"
                        onError={handleStoreImageError}
                        className="w-5 h-5 rounded-md object-contain bg-white dark:bg-[#18181E] border border-[#E6E2D8] dark:border-[#23232C] shrink-0"
                      />
                    ) : (
                      <Building2 className="w-3.5 h-3.5" />
                    )}
                    <span>{displaySellerName}</span>
                  </span>
                  {sellerTypeLabel && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-[#5A5854] dark:text-[#B5B0A8]">{sellerTypeLabel}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    <span>
                      {getGovernorateName(displayGov, language)}
                      {displayDelegation ? ` - ${displayDelegation}` : ''}
                    </span>
                  </span>
                </div>

                {(displayPhone || deliveryByLabel || typeof displayDeliveryCost === 'number') && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5A5854] dark:text-[#B5B0A8]">
                    {displayPhone && (
                      <a
                        href={`tel:${displayPhone.replace(/\s+/g, '')}`}
                        dir="ltr"
                        className="inline-flex items-center gap-1 font-semibold text-[#111113] dark:text-[#F7F6F3] hover:text-[#FF6B00] transition-colors"
                      >
                        <Phone className="w-3.5 h-3.5 text-[#FF6B00]" />
                        <span>{displayPhone}</span>
                      </a>
                    )}
                    {displayPhone && (deliveryByLabel || typeof displayDeliveryCost === 'number') && (
                      <span aria-hidden="true" className="text-[#7A756D] dark:text-[#8E8980]">·</span>
                    )}
                    {(deliveryByLabel || typeof displayDeliveryCost === 'number') && (
                      <span className="inline-flex items-center gap-1">
                        <Truck className="w-3.5 h-3.5 text-[#FF6B00]" />
                        <span>
                          {deliveryByLabel || (language === 'ar' ? 'التوصيل' : language === 'fr' ? 'Livraison' : 'Delivery')}
                          {typeof displayDeliveryCost === 'number'
                            ? ` (${formatAmount(displayDeliveryCost)} ${t.cart.currency})`
                            : ''}
                        </span>
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Title */}
              <h1 className="text-xl sm:text-2xl font-black text-[#111113] dark:text-[#F7F6F3] leading-snug">
                {product.name[language]}
              </h1>

              {/* Ratings and Reviews count */}
              <div className="flex items-center gap-2 text-sm">
                <div className="flex items-center text-amber-500">
                  {[...Array(5)].map((_, i) => (
                    <Star 
                      key={i} 
                      className={`w-4 h-4 ${i < Math.floor(product.rating) ? 'fill-amber-500' : 'text-[#D6D0C4] dark:text-[#32323C]'}`} 
                    />
                  ))}
                </div>
                <span className="font-bold text-[#111113] dark:text-[#F7F6F3]">{product.rating}</span>
                <span className="text-[#7A756D] dark:text-[#8E8980]">({product.reviewCount} {t.product.reviewSingular})</span>
              </div>

              {/* Price Block */}
              <div className="p-4 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181E] border border-[#E6E2D8] dark:border-[#23232C] space-y-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl sm:text-3xl font-black text-[#111113] dark:text-[#F7F6F3] tabular-nums">
                    {formatAmount(product.price)}
                  </span>
                  <span className="text-sm font-bold text-[#5A5854] dark:text-[#B5B0A8]">{t.cart.currency}</span>
                  
                  {product.originalPrice && product.originalPrice > product.price && (
                    <span className="text-sm text-[#7A756D] dark:text-[#8E8980] line-through tabular-nums ms-2">
                      {formatAmount(product.originalPrice)} {t.cart.currency}
                    </span>
                  )}
                </div>
                <p className={`text-xs font-bold ${product.stock > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                  {product.stock > 0 
                    ? `✓ ${t.product.inStock} (${product.stock} ${t.product.inStockCount || (language === 'ar' ? 'قطع متاحة' : language === 'fr' ? 'en stock' : 'available')})` 
                    : `✕ ${t.product.outOfStock}`}
                </p>

                {/* Unboxed typographic condition, negotiability, dispatch & free shipping metadata */}
                {(() => {
                  const metaItems: string[] = [];
                  if (product.productCondition === 'used') {
                    metaItems.push(language === 'ar' ? 'الحالة: مستعمل' : language === 'fr' ? 'État : Occasion' : 'Condition: Used');
                  } else if (product.productCondition === 'new') {
                    metaItems.push(language === 'ar' ? 'الحالة: جديد' : language === 'fr' ? 'État : Neuf' : 'Condition: New');
                  }
                  if (product.isNegotiable) {
                    metaItems.push(language === 'ar' ? 'قابل للتفاوض' : language === 'fr' ? 'Négociable' : 'Negotiable');
                  }
                  if (product.deliveryTime && product.deliveryTime.trim()) {
                    metaItems.push(product.deliveryTime.trim());
                  } else if (product.deliveryTimeDays > 0) {
                    metaItems.push(
                      language === 'ar'
                        ? `التجهيز خلال ${product.deliveryTimeDays} ${product.deliveryTimeDays === 1 ? 'يوم' : 'أيام'}`
                        : language === 'fr'
                        ? `Expédition sous ${product.deliveryTimeDays}j`
                        : `Ships in ${product.deliveryTimeDays}d`
                    );
                  }
                  const freeThreshold =
                    typeof product.freeDeliveryThreshold === 'number' && product.freeDeliveryThreshold > 0
                      ? product.freeDeliveryThreshold
                      : typeof siteSettings?.freeShippingThreshold === 'number' && siteSettings.freeShippingThreshold > 0
                      ? siteSettings.freeShippingThreshold
                      : 0;
                  if (freeThreshold > 0 && product.price >= freeThreshold) {
                    metaItems.push(
                      language === 'ar' ? 'مؤهل للشحن المجاني' : language === 'fr' ? 'Livraison gratuite éligible' : 'Free Shipping Eligible'
                    );
                  }
                  if (metaItems.length === 0) return null;
                  return (
                    <div className="pt-1.5 border-t border-[#E6E2D8]/80 dark:border-[#23232C] flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-semibold text-[#5A5854] dark:text-[#B5B0A8]">
                      {metaItems.map((item, idx) => (
                        <React.Fragment key={item}>
                          {idx > 0 && <span aria-hidden="true" className="text-[#7A756D] dark:text-[#8E8980]">·</span>}
                          <span>{item}</span>
                        </React.Fragment>
                      ))}
                    </div>
                  );
                })()}
              </div>

              {/* Quantity Stepper & Actions */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-xs font-bold text-[#5A5854] dark:text-[#B5B0A8]">{t.product.quantity}</span>
                  <div className="flex items-center border border-[#D6D0C4] dark:border-[#32323C] rounded-xl overflow-hidden bg-white dark:bg-[#131317]">
                    <button
                      onClick={() => setQuantity(Math.max(1, quantity - 1))}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#5A5854] dark:text-[#B5B0A8] hover:bg-[#F3F1EC] dark:hover:bg-[#1D1D24] transition-colors cursor-pointer"
                      aria-label="Decrease quantity"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="px-3 text-sm font-bold tabular-nums text-[#111113] dark:text-[#F7F6F3]">{quantity}</span>
                    <button
                      onClick={() => setQuantity(Math.min(product.stock, quantity + 1))}
                      className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#5A5854] dark:text-[#B5B0A8] hover:bg-[#F3F1EC] dark:hover:bg-[#1D1D24] transition-colors cursor-pointer"
                      aria-label="Increase quantity"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Wishlist Button */}
                  <button
                    onClick={() => toggleWishlist(product.id)}
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-[#E6E2D8] dark:border-[#32323C] text-[#5A5854] dark:text-[#B5B0A8] hover:text-red-500 transition-colors cursor-pointer"
                    aria-label="Wishlist"
                  >
                    <Heart className={`w-5 h-5 ${isWishlisted ? 'fill-red-500 text-red-500' : ''}`} />
                  </button>

                  {/* Share Clean SEO Product URL Button */}
                  <button
                    onClick={async () => {
                      const shareUrl = `${window.location.origin}/?product=${encodeURIComponent(product.id)}`;
                      try {
                        if (navigator.share) {
                          await navigator.share({ title: product.name[language], url: shareUrl });
                        } else if (navigator.clipboard) {
                          await navigator.clipboard.writeText(shareUrl);
                        }
                      } catch {
                        // User canceled or clipboard fallback
                      }
                      setShareCopied(true);
                      setTimeout(() => setShareCopied(false), 2000);
                    }}
                    className="min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#32323C] text-[#5A5854] dark:text-[#B5B0A8] hover:text-[#FF6B00] hover:border-[#FF6B00] transition-colors flex items-center gap-1.5 text-xs font-bold cursor-pointer"
                    aria-label="Share product link"
                  >
                    <Share2 className="w-4 h-4" />
                    <span>{shareCopied ? (language === 'ar' ? 'تم النسخ' : language === 'fr' ? 'Copié' : 'Copied') : (language === 'ar' ? 'مشاركة' : language === 'fr' ? 'Partager' : 'Share')}</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2">
                  <button
                    onClick={() => addToCart(product, quantity)}
                    disabled={product.stock <= 0}
                    className="min-h-[48px] py-3 px-4 rounded-xl bg-[#111113] dark:bg-[#18181E] hover:bg-[#23232C] dark:hover:bg-[#23232C] border border-transparent dark:border-[#32323C] text-white font-bold text-sm flex items-center justify-center gap-2 transition-all shadow-sm cursor-pointer disabled:opacity-45"
                  >
                    <ShoppingBag className="w-4 h-4" />
                    <span>{t.product.addToCart}</span>
                  </button>
                  <button
                    onClick={handleBuyNow}
                    disabled={product.stock <= 0}
                    className="min-h-[48px] py-3 px-4 rounded-xl bg-[#FF6B00] hover:bg-[#e05e00] text-white font-bold text-sm flex items-center justify-center gap-2 transition-all shadow-sm cursor-pointer disabled:opacity-45"
                  >
                    <span>{t.product.buyNow}</span>
                  </button>
                </div>
              </div>

              {/* Specs Table */}
              {product.specs && product.specs.length > 0 && (
                <div className="border border-[#E6E2D8] dark:border-[#23232C] rounded-2xl overflow-hidden text-xs">
                  <div className="bg-[#F3F1EC] dark:bg-[#18181E] px-4 py-2 font-bold text-[#111113] dark:text-[#F7F6F3]">
                    {t.product.specs}
                  </div>
                  <div className="divide-y divide-[#E6E2D8] dark:divide-[#23232C] bg-white dark:bg-[#131317]">
                    {product.specs.map((spec, i) => (
                      <div key={i} className="grid grid-cols-2 px-4 py-2.5">
                        <span className="text-[#7A756D] dark:text-[#8E8980] font-medium">{spec.key[language]}</span>
                        <span className="font-semibold text-[#111113] dark:text-[#F7F6F3]">{spec.value[language]}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            </div>
          </div>

          {/* Description Section */}
          <div className="pt-6 border-t border-[#E6E2D8] dark:border-[#23232C] space-y-3">
            <h2 className="text-lg font-bold text-[#111113] dark:text-[#F7F6F3]">{t.product.description}</h2>
            <p className="text-sm sm:text-base text-[#5A5854] dark:text-[#B5B0A8] leading-relaxed max-w-3xl">
              {product.description[language]}
            </p>
          </div>

          {/* Customer Reviews & Add Review Section */}
          <div className="pt-6 border-t border-[#E6E2D8] dark:border-[#23232C] space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#111113] dark:text-[#F7F6F3] flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-[#FF6B00]" />
                <span>{t.product.reviews}</span>
              </h2>
              <span className="text-xs text-[#7A756D] dark:text-[#8E8980]">
                {product.reviews.length} {t.product.reviewSingular}
              </span>
            </div>

            {/* Real Customer Rating Distribution Summary (strictly computed from actual reviews) */}
            {product.reviews.length > 0 && (
              <div className="p-4 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181E] border border-[#E6E2D8] dark:border-[#23232C] grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                <div className="sm:col-span-4 text-center sm:border-e border-[#E6E2D8] dark:border-[#23232C] sm:pe-4 space-y-1">
                  <div className="text-3xl font-black text-[#111113] dark:text-[#F7F6F3] tabular-nums">
                    {Number(product.rating || 0).toFixed(1)}
                  </div>
                  <div className="flex items-center justify-center gap-0.5 text-amber-500">
                    {[...Array(5)].map((_, i) => (
                      <Star
                        key={i}
                        className={`w-4 h-4 ${i < Math.round(product.rating) ? 'fill-amber-500' : 'text-[#D6D0C4] dark:text-[#32323C]'}`}
                      />
                    ))}
                  </div>
                  <p className="text-[11px] font-semibold text-[#7A756D] dark:text-[#8E8980] tabular-nums">
                    {product.reviews.length} {t.product.reviewSingular}
                  </p>
                </div>

                <div className="sm:col-span-8 space-y-1.5">
                  {[5, 4, 3, 2, 1].map((stars) => {
                    const count = product.reviews.filter((r) => Math.round(r.rating) === stars).length;
                    const pct = Math.round((count / product.reviews.length) * 100);
                    return (
                      <div key={stars} className="flex items-center gap-2.5 text-xs">
                        <span className="w-8 font-bold text-[#5A5854] dark:text-[#B5B0A8] tabular-nums shrink-0 flex items-center gap-0.5">
                          <span>{stars}</span>
                          <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                        </span>
                        <div className="flex-1 h-2 rounded-full bg-[#E6E2D8] dark:bg-[#23232C] overflow-hidden">
                          <div
                            className="h-full bg-amber-500 rounded-full transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="w-10 text-end text-[11px] font-mono tabular-nums text-[#7A756D] dark:text-[#8E8980] shrink-0">
                          {pct}%
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Existing Reviews List */}
            <div className="space-y-3">
              {product.reviews.length === 0 ? (
                <p className="text-sm text-[#7A756D] dark:text-[#8E8980] py-3">{t.product.noReviewsYet}</p>
              ) : (
                product.reviews.map(rev => (
                  <div key={rev.id} className="p-4 rounded-xl bg-[#FAF9F7] dark:bg-[#18181E] border border-[#E6E2D8] dark:border-[#23232C] space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-[#111113] dark:text-[#F7F6F3]">{rev.authorName}</span>
                        {rev.verifiedPurchase ? (
                          <span className="text-[11px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 rounded-md font-semibold">
                            {t.product.verifiedPurchase}
                          </span>
                        ) : (
                          <span className="text-[11px] bg-[#F3F1EC] dark:bg-[#23232C] text-[#7A756D] dark:text-[#9A958E] px-2 py-0.5 rounded-md font-semibold">
                            {(t.product as any).unverifiedReviewBadge}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center text-amber-500">
                        {[...Array(5)].map((_, i) => (
                          <Star 
                            key={i} 
                            className={`w-3.5 h-3.5 ${i < rev.rating ? 'fill-amber-500' : 'text-[#D6D0C4] dark:text-[#32323C]'}`} 
                          />
                        ))}
                      </div>
                    </div>
                    <p className="text-xs sm:text-sm text-[#5A5854] dark:text-[#B5B0A8]">{rev.comment}</p>
                    <span className="text-[11px] text-[#7A756D] dark:text-[#8E8980] block">{rev.date}</span>
                  </div>
                ))
              )}
            </div>

            {/* Add Review Form */}
            <div className="p-5 rounded-2xl bg-[#FAF9F7] dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#23232C] space-y-4">
              <h3 className="text-sm font-bold text-[#111113] dark:text-[#F7F6F3]">{t.product.addReviewTitle}</h3>
              {showReviewSuccess && (
                <div className="p-3 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-800 dark:text-emerald-300 rounded-xl text-xs font-bold flex items-center justify-between gap-2 flex-wrap">
                  <span>{t.product.reviewSubmitted}</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-md bg-white/80 dark:bg-black/25">
                    {reviewSavedVerified ? t.product.verifiedPurchase : (t.product as any).unverifiedReviewBadge}
                  </span>
                </div>
              )}
              {reviewError && (
                <div className="p-3 bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-300 rounded-xl text-xs font-bold">
                  {reviewError}
                </div>
              )}
              <form onSubmit={handleReviewSubmit} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#5A5854] dark:text-[#B5B0A8] mb-1">{t.product.yourName}</label>
                    <input 
                      type="text" 
                      required 
                      value={reviewAuthor} 
                      onChange={e => setReviewAuthor(e.target.value)} 
                      placeholder={t.product.namePlaceholder} 
                      className="w-full px-3 py-2 text-xs rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#18181E] text-[#111113] dark:text-[#F7F6F3] focus:outline-hidden focus:border-[#FF6B00]" 
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#5A5854] dark:text-[#B5B0A8] mb-1">{t.product.yourRating}</label>
                    <select 
                      value={reviewRating} 
                      onChange={e => setReviewRating(Number(e.target.value))}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#18181E] text-[#111113] dark:text-[#F7F6F3] focus:outline-hidden focus:border-[#FF6B00]"
                    >
                      <option value="5">{t.product.rating5}</option>
                      <option value="4">{t.product.rating4}</option>
                      <option value="3">{t.product.rating3}</option>
                      <option value="2">{t.product.rating2}</option>
                      <option value="1">{t.product.rating1}</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#5A5854] dark:text-[#B5B0A8] mb-1">{t.product.yourComment}</label>
                  <textarea 
                    required 
                    rows={2} 
                    value={reviewComment} 
                    onChange={e => setReviewComment(e.target.value)} 
                    placeholder={t.product.commentPlaceholder} 
                    className="w-full px-3 py-2 text-xs rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#18181E] text-[#111113] dark:text-[#F7F6F3] focus:outline-hidden focus:border-[#FF6B00]" 
                  />
                </div>

                {/* Optional server-side purchase verification inputs */}
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setShowVerifyFields((prev) => !prev)}
                    className="min-h-[44px] inline-flex items-center text-xs font-bold text-[#FF6B00] hover:underline cursor-pointer"
                  >
                    {(t.product as any).verifyPurchaseOptional}
                  </button>
                  {showVerifyFields && (
                    <div className="mt-2 p-3 rounded-xl bg-white dark:bg-[#18181E] border border-[#E6E2D8] dark:border-[#23232C] space-y-2.5">
                      <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980] leading-relaxed">
                        {(t.product as any).verifyPurchaseHint}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          value={orderTrackingNumber}
                          onChange={(e) => setOrderTrackingNumber(e.target.value)}
                          placeholder={(t.product as any).orderTrackingPlaceholder}
                          dir="ltr"
                          className="w-full min-h-[44px] px-3 py-2 text-xs rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-[#FAF9F7] dark:bg-[#131317] font-mono focus:outline-hidden focus:border-[#FF6B00]"
                        />
                        <input
                          type="tel"
                          value={orderPhone}
                          onChange={(e) => setOrderPhone(e.target.value)}
                          placeholder={(t.product as any).orderPhonePlaceholder}
                          dir="ltr"
                          className="w-full min-h-[44px] px-3 py-2 text-xs rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-[#FAF9F7] dark:bg-[#131317] font-mono focus:outline-hidden focus:border-[#FF6B00]"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {!isOnline && (
                  <p className="text-[11px] font-bold text-[#FF6B00]">
                    {t.offline.serverActionDisabled}
                  </p>
                )}
                <button 
                  type="submit" 
                  disabled={!isOnline || reviewSubmitting}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#111113] dark:bg-[#FF6B00] hover:bg-[#FF6B00] dark:hover:bg-[#E05E00] text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {t.product.submitReview}
                </button>
              </form>
            </div>
          </div>

          {/* Related Products */}
          {relatedProducts.length > 0 && (
            <div className="pt-6 border-t border-[#E6E2D8] dark:border-[#23232C] space-y-4">
              <h2 className="text-base font-bold text-[#111113] dark:text-[#F7F6F3]">{t.product.relatedProducts}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {relatedProducts.map(rel => (
                  <div 
                    key={rel.id} 
                    onClick={() => {
                      setSelectedProductId(rel.id);
                      setActiveImageIndex(0);
                    }}
                    className="p-3 rounded-xl border border-[#E6E2D8] dark:border-[#23232C] hover:border-[#FF6B00] bg-[#FAF9F7] dark:bg-[#18181E] cursor-pointer transition-all flex items-center gap-3"
                  >
                    <img 
                      src={rel.images[0] || '/assets/images/niapolor-badge.webp'} 
                      alt={rel.name[language]} 
                      referrerPolicy="no-referrer"
                      onError={handleStoreImageError}
                      className="w-28 aspect-[4/3] sm:w-24 lg:w-28 rounded-xl object-cover object-center bg-[#F5F3EE] dark:bg-[#131317] shrink-0" 
                    />
                    <div className="overflow-hidden">
                      <p className="text-xs font-bold text-[#111113] dark:text-[#F7F6F3] truncate">{rel.name[language]}</p>
                      <p className="text-xs font-black text-[#FF6B00] tabular-nums">{formatAmount(rel.price)} {t.cart.currency}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>
      </div>

      {/* Fullscreen Image Lightbox */}
      {isLightboxOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/92 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn"
          onClick={(e) => {
            e.stopPropagation();
            setIsLightboxOpen(false);
          }}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsLightboxOpen(false);
            }}
            aria-label={language === 'ar' ? 'إغلاق العرض المكبر' : language === 'fr' ? 'Fermer' : 'Close lightbox'}
            className="fixed top-4 right-4 z-10 w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          {product.images.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveImageIndex((prev) => (prev - 1 + product.images.length) % product.images.length);
                }}
                aria-label="Previous image"
                className="fixed left-3 sm:left-6 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveImageIndex((prev) => (prev + 1) % product.images.length);
                }}
                aria-label="Next image"
                className="fixed right-3 sm:right-6 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            </>
          )}

          <div
            className="relative max-w-5xl max-h-[88vh] flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={product.images[activeImageIndex] || product.images[0] || '/assets/images/niapolor-badge.webp'}
              alt={product.name[language]}
              referrerPolicy="no-referrer"
              onError={handleStoreImageError}
              className="max-w-full max-h-[82vh] object-contain rounded-2xl select-none"
            />
            {product.images.length > 1 && (
              <span className="text-xs font-mono font-bold text-white/80 tabular-nums">
                {activeImageIndex + 1} / {product.images.length}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
