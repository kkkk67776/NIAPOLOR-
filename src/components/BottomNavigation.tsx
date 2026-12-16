import React, { useState, useRef, useEffect } from 'react';
import { Home, LayoutGrid, Search, ShoppingBag, X, ChevronLeft, ArrowRight, Sparkles, TrendingUp, Star } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { Product } from '../types';
import { verifyAccessCodeServer } from '../lib/security';
import { handleStoreImageError } from '../lib/imageFallback';
import { formatAmount } from '../lib/currency';

interface BottomNavigationProps {
  onOpenVault?: () => void;
}

export const BottomNavigation: React.FC<BottomNavigationProps> = ({ onOpenVault }) => {
  const { 
    currentView, 
    setCurrentView, 
    cart, 
    setIsCartOpen, 
    selectedCategory, 
    setSelectedCategory,
    setSelectedProductId,
    t,
    language,
    products,
    companies,
    searchQuery,
    setSearchQuery,
    categories: storeCategories,
    activeFloatingPanel,
    openFloatingPanel,
    closeFloatingPanel,
    setIsBottomNavVisible,
  } = useStore();

  const isCategoriesSheetOpen = activeFloatingPanel === 'categories_sheet';
  const isSearchModalOpen = activeFloatingPanel === 'search_modal';
  const [localSearchInput, setLocalSearchInput] = useState('');
  const [searchResults, setSearchResults] = useState<Product[]>([]);
  const [searchServiceNotice, setSearchServiceNotice] = useState<string | null>(null);
  const [isNavVisible, setIsNavVisible] = useState(true);
  const accessCheckTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightCodeRef = useRef<string | null>(null);
  const lastScrollYRef = useRef<number>(0);
  const scrollRafRef = useRef<number | null>(null);

  useEffect(() => {
    setIsBottomNavVisible(isNavVisible || isSearchModalOpen || isCategoriesSheetOpen);
  }, [isNavVisible, isSearchModalOpen, isCategoriesSheetOpen, setIsBottomNavVisible]);

  useEffect(() => {
    const handleOpenSearch = () => {
      openFloatingPanel('search_modal');
    };
    window.addEventListener('open_echox_search', handleOpenSearch);
    return () => {
      window.removeEventListener('open_echox_search', handleOpenSearch);
      if (accessCheckTimerRef.current) clearTimeout(accessCheckTimerRef.current);
    };
  }, []);

  // Smart Scroll Hide/Show: smoothly hide on scroll down, reappear on scroll up or near bottom
  useEffect(() => {
    if (typeof window === 'undefined') return;
    lastScrollYRef.current = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);

    const onScroll = () => {
      if (scrollRafRef.current !== null) return;
      scrollRafRef.current = window.requestAnimationFrame(() => {
        scrollRafRef.current = null;
        const currentY = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
        const delta = currentY - lastScrollYRef.current;

        if (Math.abs(delta) < 8) {
          return;
        }

        const docHeight = document.documentElement.scrollHeight;
        const nearBottom = window.innerHeight + currentY >= docHeight - 80;

        if (currentY <= 48 || nearBottom || delta < 0) {
          setIsNavVisible(true);
        } else if (currentY > 72 && delta > 0) {
          setIsNavVisible(false);
        }

        lastScrollYRef.current = currentY;
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  const totalCartItems = cart.reduce((sum, item) => sum + item.quantity, 0);

  const hasMatchingProductsForTerm = (rawTerm: string): boolean => {
    const term = rawTerm.toLowerCase().trim();
    if (!term) return false;
    return products.some((item) => {
      const hay = [
        item.name?.ar,
        item.name?.fr,
        item.name?.en,
        item.description?.ar,
        item.description?.fr,
        item.description?.en,
        typeof (item as any).name === 'string' ? (item as any).name : '',
        typeof (item as any).description === 'string' ? (item as any).description : '',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(term);
    });
  };

  const runAccessCodeVerification = async (candidate: string, explicitSubmit: boolean = false) => {
    const clean = candidate.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    if (clean.length < 4) return;
    if (!explicitSubmit && !(clean.startsWith('#') && clean.length >= 5)) return;
    if (hasMatchingProductsForTerm(clean)) return;
    if (inFlightCodeRef.current === clean) return;

    inFlightCodeRef.current = clean;
    setSearchServiceNotice(null);
    try {
      const check = await verifyAccessCodeServer(clean);
      if (check.success) {
        setLocalSearchInput('');
        setSearchQuery('');
        setSearchResults([]);
        setSearchServiceNotice(null);
        closeFloatingPanel('search_modal');
        if (onOpenVault) onOpenVault();
        window.dispatchEvent(new CustomEvent('open_echox_vault'));
      } else if (
        explicitSubmit &&
        (check.httpStatus === 0 ||
          check.httpStatus === 502 ||
          check.httpStatus === 503 ||
          check.httpStatus === 504)
      ) {
        // Neutral, non-leaking availability notice on explicit submit when backend is degraded/offline.
        // Wrong codes (401) and rate limits (429) remain completely silent.
        setSearchServiceNotice(
          language === 'fr'
            ? 'Service temporairement indisponible. Veuillez réessayer plus tard.'
            : language === 'en'
            ? 'Service temporarily unavailable. Please try again later.'
            : 'الخدمة غير متوفرة مؤقتاً. يرجى المحاولة لاحقاً.'
        );
      }
    } catch {
      if (explicitSubmit) {
        setSearchServiceNotice(
          language === 'fr'
            ? 'Impossible de joindre le serveur. Veuillez réessayer.'
            : language === 'en'
            ? 'Unable to reach the server. Please try again.'
            : 'تعذر الاتصال بالخادم. يرجى المحاولة لاحقاً.'
        );
      }
    } finally {
      if (inFlightCodeRef.current === clean) {
        inFlightCodeRef.current = null;
      }
    }
  };

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setLocalSearchInput(val);
    setSearchQuery(val);
    if (searchServiceNotice) setSearchServiceNotice(null);

    if (accessCheckTimerRef.current) clearTimeout(accessCheckTimerRef.current);

    if (val.trim().length > 0) {
      const trimmed = val.trim();
      if (trimmed.startsWith('#') && trimmed.length >= 5) {
        accessCheckTimerRef.current = setTimeout(() => {
          void runAccessCodeVerification(trimmed, false);
        }, 1000);
      }

      // البحث عن المنتجات
      const term = val.toLowerCase().trim();
      const filtered = products.filter(item => {
        const nameAr = item.name?.ar?.toLowerCase() || '';
        const nameFr = item.name?.fr?.toLowerCase() || '';
        const nameEn = item.name?.en?.toLowerCase() || '';
        const descAr = item.description?.ar?.toLowerCase() || '';
        const descFr = item.description?.fr?.toLowerCase() || '';
        const descEn = item.description?.en?.toLowerCase() || '';
        const flatName = typeof (item as any).name === 'string' ? (item as any).name.toLowerCase() : '';
        const flatDesc = typeof (item as any).description === 'string' ? (item as any).description.toLowerCase() : '';
        const linkedPartner = companies.find((c) => c.id === item.companyId);
        const compName = (linkedPartner?.name || item.sellerName || item.companyName || '').toLowerCase();

        return (
          nameAr.includes(term) ||
          nameFr.includes(term) ||
          nameEn.includes(term) ||
          descAr.includes(term) ||
          descFr.includes(term) ||
          descEn.includes(term) ||
          flatName.includes(term) ||
          flatDesc.includes(term) ||
          compName.includes(term)
        );
      });
      setSearchResults(filtered);
    } else {
      setSearchResults([]);
    }
  };

  const handleQuickTagClick = (tag: string) => {
    setLocalSearchInput(tag);
    setSearchQuery(tag);
    const term = tag.toLowerCase().trim();
    const filtered = products.filter(item => {
      const nameAr = item.name?.ar?.toLowerCase() || '';
      const nameFr = item.name?.fr?.toLowerCase() || '';
      const nameEn = item.name?.en?.toLowerCase() || '';
      const descAr = item.description?.ar?.toLowerCase() || '';
      const descFr = item.description?.fr?.toLowerCase() || '';
      const descEn = item.description?.en?.toLowerCase() || '';
      const cat = item.category?.toLowerCase() || '';
      return (
        nameAr.includes(term) ||
        nameFr.includes(term) ||
        nameEn.includes(term) ||
        descAr.includes(term) ||
        descFr.includes(term) ||
        descEn.includes(term) ||
        cat.includes(term)
      );
    });
    setSearchResults(filtered);
  };

  const handleSelectProduct = (product: Product) => {
    setSelectedProductId(product.id);
    closeFloatingPanel('search_modal');
  };

  const defaultCatDescs: Record<string, { ar: string; fr: string; en: string }> = {
    all: {
      ar: 'استكشف جميع الفئات والمنتجات المختارة',
      fr: 'Explorez toutes les catégories et nouveautés',
      en: 'Explore all curated departments & arrivals',
    },
    power_tools: {
      ar: 'معدات عالية الأداء وتجهيزات متنوعة',
      fr: 'Équipements performants et outillage moderne',
      en: 'High-performance tools and utility equipment',
    },
    auto_parts: {
      ar: 'إكسسوارات السيارات ومكونات التنقل',
      fr: 'Accessoires auto, éclairage et mobilité',
      en: 'Automotive lighting, components & accessories',
    },
    electronics: {
      ar: 'أجهزة ذكية، إلكترونيات وتقنيات حديثة',
      fr: 'Appareils électroniques, audio et mesure',
      en: 'Electronics, smart tech & precision devices',
    },
    industrial: {
      ar: 'حلول وتجهيزات احترافية للأعمال والشركات',
      fr: 'Solutions et équipements professionnels',
      en: 'Professional solutions & business hardware',
    },
    smart_home: {
      ar: 'تقنيات المنزل العصري، الحماية والإكسسوارات',
      fr: 'Maison connectée, sécurité et accessoires',
      en: 'Smart living, security & lifestyle accessories',
    },
  };

  const categories = (
    storeCategories && storeCategories.length > 0
      ? storeCategories
      : [
          { id: 'all', label: t.categories.all, icon: '✦', desc: defaultCatDescs.all[language] },
          { id: 'electronics', label: t.categories.electronics, icon: '◈', desc: defaultCatDescs.electronics[language] },
          { id: 'auto_parts', label: t.categories.auto_parts, icon: '◇', desc: defaultCatDescs.auto_parts[language] },
          { id: 'power_tools', label: t.categories.power_tools, icon: '▣', desc: defaultCatDescs.power_tools[language] },
          { id: 'smart_home', label: t.categories.smart_home, icon: '◎', desc: defaultCatDescs.smart_home[language] },
          { id: 'industrial', label: t.categories.industrial, icon: '◆', desc: defaultCatDescs.industrial[language] },
        ]
  ).map((c) => ({
    ...c,
    desc: defaultCatDescs[c.id]?.[language] || c.desc || '',
  }));

  const handleTabClick = (tab: 'home' | 'categories' | 'search' | 'cart') => {
    if (tab === 'home') {
      setSelectedCategory('all');
      setSearchQuery('');
      if (currentView !== 'store' && currentView !== '/') {
        setCurrentView('store');
      }
      closeFloatingPanel();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (tab === 'categories') {
      openFloatingPanel('categories_sheet');
    } else if (tab === 'search') {
      openFloatingPanel('search_modal');
    } else if (tab === 'cart') {
      closeFloatingPanel();
      setIsCartOpen(true);
    }
  };

  const handleSelectCategory = (catId: string) => {
    setSelectedCategory(catId);
    if (currentView !== 'store' && currentView !== '/') {
      setCurrentView('store');
    }
    closeFloatingPanel('categories_sheet');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const isHomeActive = (currentView === 'store' || currentView === '/') && !isCategoriesSheetOpen && !isSearchModalOpen;
  const isCategoriesActive = isCategoriesSheetOpen;
  const isSearchActive = isSearchModalOpen;

  const popularTags =
    language === 'ar'
      ? ['LED', 'FLUKE', 'TITAN', 'إلكترونيات', 'سيارات', '20V']
      : language === 'fr'
      ? ['LED', 'FLUKE', 'TITAN', 'Électronique', 'Auto', '20V']
      : ['LED', 'FLUKE', 'TITAN', 'Electronics', 'Auto', '20V'];

  return (
    <>
      {/* 1. نافذة البحث الموحدة (تفتح من شريط الرأس أو تبويب البحث السفلي وتحتفظ بآلية البحث الآمنة) */}
      {isSearchModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#FAF9F7] dark:bg-[#0B0B0D] flex flex-col animate-fadeIn select-none text-[#111113] dark:text-[#F7F6F3]">
          {/* Top Bar for Search */}
          <div className="p-3 sm:p-4 border-b border-[#E6E2D8] dark:border-[#23232C] bg-white dark:bg-[#131317] flex items-center gap-2.5 max-w-5xl w-full mx-auto">
            <button
              type="button"
              onClick={() => {
                closeFloatingPanel('search_modal');
                setLocalSearchInput('');
                setSearchResults([]);
              }}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl hover:bg-[#F3F1EC] dark:hover:bg-[#1D1D24] text-[#111113] dark:text-[#F7F6F3] transition-colors cursor-pointer shrink-0"
              title={(t.header as any).backLabel || 'Back'}
              aria-label={(t.header as any).backLabel || 'Back'}
            >
              <ArrowRight className={`w-5 h-5 ${language !== 'ar' ? 'rotate-180' : ''}`} />
            </button>

            {/* حقل البحث */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (accessCheckTimerRef.current) clearTimeout(accessCheckTimerRef.current);
                void runAccessCodeVerification(localSearchInput, true);
              }}
              className="flex-1 relative flex items-center min-h-[44px] bg-[#FAF9F7] dark:bg-[#18181E] border border-[#E6E2D8] dark:border-[#2C2C35] focus-within:border-[#FF6B00] dark:focus-within:border-[#FF6B00] focus-within:bg-white dark:focus-within:bg-[#131317] rounded-xl px-3 transition-all"
            >
              <Search className="w-4 h-4 text-[#FF6B00] mx-1.5 shrink-0" />
              <input
                type="search"
                enterKeyHint="search"
                value={localSearchInput}
                onChange={handleSearchChange}
                autoFocus
                placeholder={t.bottomNav?.searchPlaceholder}
                className="w-full py-2.5 bg-transparent text-xs sm:text-sm text-[#111113] dark:text-[#F7F6F3] placeholder-[#8A857C] dark:placeholder-[#6E6A63] outline-none"
              />
              <button type="submit" className="sr-only" tabIndex={-1} aria-hidden="true" />
              {localSearchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setLocalSearchInput('');
                    setSearchQuery('');
                    setSearchResults([]);
                    setSearchServiceNotice(null);
                  }}
                  aria-label={(t.header as any).clearSearchLabel || 'Clear search'}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#7A756D] hover:text-[#111113] dark:hover:text-white rounded-lg cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </form>
          </div>

          {/* Search Content */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6 max-w-5xl w-full mx-auto">

            {/* عندما لا يوجد نص بحث: اعرض الاقتراحات الشائعة */}
            {!localSearchInput.trim() && (
              <div className="space-y-6">
                <div>
                  <div className="flex items-center gap-2 text-xs font-black tracking-wide text-[#111113] dark:text-[#F7F6F3] mb-3">
                    <TrendingUp className="w-4 h-4 text-[#FF6B00]" />
                    <span>{language === 'ar' ? 'عمليات البحث الرائجة' : language === 'fr' ? 'Recherches populaires' : 'Trending Searches'}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {popularTags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => handleQuickTagClick(tag)}
                        className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#23232C] hover:border-[#FF6B00] text-xs font-bold text-[#3D3A35] dark:text-[#D5D1C8] hover:text-[#FF6B00] transition-colors cursor-pointer inline-flex items-center"
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-4 border-t border-[#E6E2D8] dark:border-[#27272E]">
                  <div className="flex items-center gap-2 text-xs font-black tracking-wide text-[#111113] dark:text-[#F7F6F3] mb-3">
                    <Sparkles className="w-4 h-4 text-[#FF6B00]" />
                    <span>{t.bottomNav?.browseByCat || 'تصفح حسب القسم'}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {categories.slice(1).map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          handleSelectCategory(cat.id);
                          closeFloatingPanel('search_modal');
                        }}
                        className="min-h-[48px] p-3 rounded-xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#27272E] hover:border-[#FF6B00] flex items-center gap-3 text-start cursor-pointer transition-colors"
                      >
                        <span className="text-lg w-8 h-8 rounded-lg bg-[#FAF9F7] dark:bg-[#1C1C22] flex items-center justify-center">{cat.icon}</span>
                        <span className="text-xs font-bold text-[#111113] dark:text-[#F7F6F3] truncate">
                          {(t.categories as Record<string, string>)[cat.id] || cat.label}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* نتائج البحث المباشرة */}
            {localSearchInput.trim() && searchResults.length > 0 && (
              <div className="space-y-2.5">
                <span className="text-xs font-bold text-[#6B665F] dark:text-[#A19E97] block mb-2">
                  {t.bottomNav?.foundMatches || 'عثرنا على'} ({searchResults.length}) {t.bottomNav?.matchingProductsSuffix || 'منتج مطابق:'}
                </span>
                {searchResults.map((product) => {
                  const prodName = product.name[language] || product.name.ar;
                  const linkedPartner = companies.find((c) => c.id === product.companyId);
                  const displayCompanyName = linkedPartner?.name || product.sellerName || product.companyName;
                  return (
                    <div
                      key={product.id}
                      onClick={() => handleSelectProduct(product)}
                      className="p-3 rounded-xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#27272E] hover:border-[#FF6B00] flex items-center justify-between gap-3 cursor-pointer group transition-all"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-24 aspect-[4/3] sm:w-28 rounded-xl bg-[#F5F3EE] dark:bg-[#0D0D10] border border-[#E6E2D8] dark:border-[#27272E] shrink-0 overflow-hidden">
                          <img
                            src={product.images[0] || '/assets/images/niapolor-badge.webp'}
                            alt={prodName}
                            referrerPolicy="no-referrer"
                            onError={handleStoreImageError}
                            className="w-full h-full object-cover object-center block"
                          />
                        </div>
                        <div className="min-w-0">
                          <h4 className="text-xs sm:text-sm font-bold text-[#111113] dark:text-[#F7F6F3] truncate group-hover:text-[#FF6B00] transition-colors">
                            {prodName}
                          </h4>
                          <span className="text-[10px] text-[#6B665F] dark:text-[#A19E97] block truncate">{displayCompanyName}</span>
                          <div className="flex items-center gap-1 text-[10px] text-[#C8A25A] mt-0.5">
                            <Star className="w-3 h-3 fill-[#FF6B00] text-[#FF6B00]" />
                            <span className="font-bold text-[#111113] dark:text-[#F7F6F3]">{product.rating || '4.9'}</span>
                          </div>
                        </div>
                      </div>

                      <div className="text-end shrink-0">
                        <span className="text-xs sm:text-sm font-black text-[#FF6B00] tabular-nums font-mono block">
                          {formatAmount(product.price)}
                        </span>
                        <span className="text-[9px] text-[#6B665F] dark:text-[#A19E97] font-bold">{t.cart.currency}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {localSearchInput.trim() && searchResults.length === 0 && (
              <div className="py-12 text-center text-[#6B665F] dark:text-[#A19E97] space-y-2">
                <Search className="w-10 h-10 text-[#C8C3B9] dark:text-[#3A3A44] mx-auto" />
                <h4 className="text-sm font-bold text-[#111113] dark:text-[#F7F6F3]">{t.bottomNav?.noMatches || 'لا توجد نتائج مطابقة لبحثك'}</h4>
                <p className="text-xs">{t.bottomNav?.noMatchesTip || 'جرب كلمات بحث مختلفة أو تصفح الأقسام'}</p>
                {searchServiceNotice && (
                  <p role="status" className="text-xs font-medium text-[#B45309] dark:text-[#F59E0B] pt-2">
                    {searchServiceNotice}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. نافذة الأقسام المنبثقة من الأسفل */}
      {isCategoriesSheetOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs animate-fadeIn">
          <div className="w-full sm:max-w-md bg-white dark:bg-[#121216] rounded-t-3xl sm:rounded-2xl border border-[#E6E2D8] dark:border-[#27272E] shadow-2xl p-5 space-y-4 max-h-[85vh] overflow-y-auto animate-slideUp text-[#111113] dark:text-[#F7F6F3]">
            
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-[#E6E2D8] dark:border-[#27272E]">
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl bg-[#FF6B00]/12 flex items-center justify-center text-[#FF6B00]">
                  <LayoutGrid className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm font-black text-[#111113] dark:text-[#F7F6F3] leading-tight">
                    {t.bottomNav?.categoriesSheetTitle || 'تصفح أقسام NIAPOLOR'}
                  </h3>
                  <p className="text-[10px] text-[#6B665F] dark:text-[#A19E97]">
                    {t.bottomNav?.categoriesSheetSubtitle || 'اختر القسم لفلترة المنتجات فوراً'}
                  </p>
                </div>
              </div>
              <button 
                type="button"
                onClick={() => closeFloatingPanel('categories_sheet')}
                aria-label={t.header.close}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-[#FAF9F7] dark:bg-[#1C1C22] text-[#6B665F] dark:text-[#A19E97] hover:text-[#111113] dark:hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Categories List */}
            <div className="space-y-2">
              {categories.map((cat) => {
                const count = cat.id === 'all' 
                  ? products.length 
                  : products.filter(p => p.category === cat.id).length;
                const isSelected = selectedCategory === cat.id;

                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => handleSelectCategory(cat.id)}
                    className={`w-full min-h-[52px] p-3 rounded-xl border transition-all flex items-center justify-between text-start cursor-pointer active:scale-98 ${
                      isSelected
                        ? 'bg-[#FF6B00]/10 border-[#FF6B00] text-[#111113] dark:text-white'
                        : 'bg-[#FAF9F7] dark:bg-[#18181D] border-[#E6E2D8] dark:border-[#27272E] hover:border-[#FF6B00]/50 text-[#111113] dark:text-[#F7F6F3]'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-lg w-8 h-8 rounded-lg bg-white dark:bg-[#121216] flex items-center justify-center border border-[#E6E2D8] dark:border-[#27272E]">
                        {cat.icon}
                      </span>
                      <div>
                        <span className="text-xs font-black block leading-tight">
                          {(t.categories as Record<string, string>)[cat.id] || cat.label}
                        </span>
                        <span className="text-[10px] text-[#6B665F] dark:text-[#A19E97] block leading-tight">{cat.desc}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white dark:bg-[#121216] border border-[#E6E2D8] dark:border-[#27272E] text-[#5A5854] dark:text-[#A19E97]">
                        {count} {t.bottomNav?.itemsCountSuffix || (language === 'ar' ? 'منتج' : language === 'fr' ? 'articles' : 'products')}
                      </span>
                      <ChevronLeft className={`w-4 h-4 text-[#8A857C] ${language !== 'ar' ? 'rotate-180' : ''}`} />
                    </div>
                  </button>
                );
              })}
            </div>

          </div>
          <div className="fixed inset-0 -z-10 cursor-pointer" onClick={() => closeFloatingPanel('categories_sheet')}></div>
        </div>
      )}

      {/* 3. شريط التنقل السفلي الذكي (إخفاء تلقائي سلس عند التمرير للأسفل وإظهار عند الصعود، مع الحفاظ التام على العناصر والأيقونات والترتيب والوظائف) */}
      <nav 
        className={`fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#0B0B0D]/95 backdrop-blur-md border-t border-[#E6E2D8] dark:border-[#222228] shadow-[0_-8px_28px_rgba(0,0,0,0.08)] dark:shadow-[0_-8px_28px_rgba(0,0,0,0.45)] px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom,0px))] transition-transform duration-300 ease-out will-change-transform select-none ${
          isNavVisible || isSearchModalOpen || isCategoriesSheetOpen
            ? 'translate-y-0'
            : 'translate-y-[115%] pointer-events-none'
        }`}
        aria-label="التنقل السفلي"
      >
        <div className="max-w-md mx-auto grid grid-cols-4 gap-1">
          
          {/* Tab 1: الرئيسية (Home) */}
          <button
            type="button"
            onClick={() => handleTabClick('home')}
            className="flex flex-col items-center justify-center py-1 min-h-[44px] group cursor-pointer active:scale-95"
          >
            <div 
              className={`px-4 py-1 rounded-xl transition-all flex items-center justify-center ${
                isHomeActive 
                  ? 'bg-[#FF6B00]/14 text-[#FF6B00]' 
                  : 'text-[#6B665F] dark:text-[#9A958E] group-hover:text-[#111113] dark:group-hover:text-white'
              }`}
            >
              <Home className={`w-5 h-5 ${isHomeActive ? 'stroke-[2.4]' : 'stroke-[1.75]'}`} />
            </div>
            <span className={`text-[10px] mt-0.5 font-bold ${isHomeActive ? 'text-[#FF6B00]' : 'text-[#6B665F] dark:text-[#9A958E]'}`}>
              {t.bottomNav?.home || t.nav.store}
            </span>
          </button>

          {/* Tab 2: الأقسام (Categories) */}
          <button
            type="button"
            onClick={() => handleTabClick('categories')}
            className="flex flex-col items-center justify-center py-1 min-h-[44px] group cursor-pointer active:scale-95"
          >
            <div 
              className={`px-4 py-1 rounded-xl transition-all flex items-center justify-center ${
                isCategoriesActive 
                  ? 'bg-[#FF6B00]/14 text-[#FF6B00]' 
                  : 'text-[#6B665F] dark:text-[#9A958E] group-hover:text-[#111113] dark:group-hover:text-white'
              }`}
            >
              <LayoutGrid className={`w-5 h-5 ${isCategoriesActive ? 'stroke-[2.4]' : 'stroke-[1.75]'}`} />
            </div>
            <span className={`text-[10px] mt-0.5 font-bold ${isCategoriesActive ? 'text-[#FF6B00]' : 'text-[#6B665F] dark:text-[#9A958E]'}`}>
              {t.bottomNav?.categories || t.nav.categories}
            </span>
          </button>

          {/* Tab 3: البحث (Search) - يفتح البحث المخصص */}
          <button
            type="button"
            onClick={() => handleTabClick('search')}
            className="flex flex-col items-center justify-center py-1 min-h-[44px] group cursor-pointer active:scale-95"
          >
            <div 
              className={`px-4 py-1 rounded-xl transition-all flex items-center justify-center ${
                isSearchActive 
                  ? 'bg-[#FF6B00]/14 text-[#FF6B00]' 
                  : 'text-[#6B665F] dark:text-[#9A958E] group-hover:text-[#111113] dark:group-hover:text-white'
              }`}
            >
              <Search className={`w-5 h-5 ${isSearchActive ? 'stroke-[2.4]' : 'stroke-[1.75]'}`} />
            </div>
            <span className={`text-[10px] mt-0.5 font-bold ${isSearchActive ? 'text-[#FF6B00]' : 'text-[#6B665F] dark:text-[#9A958E]'}`}>
              {t.bottomNav?.search || t.nav.search}
            </span>
          </button>

          {/* Tab 4: السلة (Cart) */}
          <button
            type="button"
            onClick={() => handleTabClick('cart')}
            className="flex flex-col items-center justify-center py-1 min-h-[44px] group cursor-pointer active:scale-95 relative"
          >
            <div className="px-4 py-1 rounded-xl text-[#6B665F] dark:text-[#9A958E] group-hover:text-[#111113] dark:group-hover:text-white transition-all flex items-center justify-center relative">
              <ShoppingBag className="w-5 h-5 stroke-[1.75]" />
              {totalCartItems > 0 && (
                <span className="absolute -top-0.5 right-2.5 bg-[#FF6B00] text-white text-[10px] font-black w-4 h-4 rounded-full flex items-center justify-center shadow-xs">
                  {totalCartItems}
                </span>
              )}
            </div>
            <span className="text-[10px] mt-0.5 font-bold text-[#6B665F] dark:text-[#9A958E]">
              {t.bottomNav?.cart || t.nav.cart}
            </span>
          </button>

        </div>
      </nav>
    </>
  );
};
