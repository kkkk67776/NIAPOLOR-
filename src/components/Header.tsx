import React, { useEffect, useState } from 'react';
import {
  Menu,
  X,
  Search,
  ShoppingBag,
  Bell,
  BellRing,
  BellOff,
  CheckCircle2,
  Sparkles,
  Sun,
  Moon,
  Heart,
  HeartHandshake,
  Download,
  Smartphone,
  User,
  Store,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { Product } from '../types';
import {
  fetchPublicNotifications,
  getDeferredInstallPrompt,
  getExistingPushSubscription,
  getSavedPublicEndpoint,
  isIosDevice,
  isStandalonePWA,
  PublicStoreAnnouncement,
  subscribePublicPushClient,
  triggerPwaInstallPrompt,
  unsubscribePublicPushClient,
} from '../lib/notifications';

interface HeaderProps {
  onOpenVault?: () => void;
  productsList?: Product[];
  onSelectProduct?: (product: Product) => void;
}

export default function Header(_props: HeaderProps) {
  const {
    language,
    setLanguage,
    t,
    currentView,
    setCurrentView,
    setSelectedProductId,
    cart,
    setIsCartOpen,
    wishlist,
    setSelectedCategory,
    isDarkMode,
    toggleDarkMode,
    setIsSupportModalOpen,
    isOnline,
    currentUser,
    activeFloatingPanel,
    openFloatingPanel,
    toggleFloatingPanel,
    closeFloatingPanel,
    siteSettings,
  } = useStore();

  const isMenuOpen = activeFloatingPanel === 'menu';
  const isNotificationsOpen = activeFloatingPanel === 'notifications';
  const [announcements, setAnnouncements] = useState<PublicStoreAnnouncement[]>([]);
  const [isPushEnabled, setIsPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);
  const [canInstallPwa, setCanInstallPwa] = useState(false);
  const [showIosInstallTip, setShowIosInstallTip] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchPublicNotifications().then((res) => {
      if (active) setAnnouncements(res.announcements || []);
    });
    void getExistingPushSubscription().then((sub) => {
      if (active && sub && getSavedPublicEndpoint() && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        setIsPushEnabled(true);
      }
    });

    const refreshInstallState = () => {
      if (!active) return;
      setCanInstallPwa(!isStandalonePWA() && (Boolean(getDeferredInstallPrompt()) || isIosDevice()));
    };
    refreshInstallState();
    window.addEventListener('echox_pwa_install_ready', refreshInstallState);
    window.addEventListener('echox_pwa_installed', refreshInstallState);
    return () => {
      active = false;
      window.removeEventListener('echox_pwa_install_ready', refreshInstallState);
      window.removeEventListener('echox_pwa_installed', refreshInstallState);
    };
  }, []);

  useEffect(() => {
    if (!isNotificationsOpen) return;
    let active = true;
    void fetchPublicNotifications().then((res) => {
      if (active) setAnnouncements(res.announcements || []);
    });
    return () => {
      active = false;
    };
  }, [isNotificationsOpen]);

  const handleToggleStorePush = async () => {
    if (!isOnline) {
      setPushFeedback(t.offline.serverActionDisabled);
      return;
    }
    setPushBusy(true);
    setPushFeedback(null);
    if (isPushEnabled) {
      await unsubscribePublicPushClient();
      setIsPushEnabled(false);
      setPushFeedback((t.header as any).pushDisabledFeedback);
    } else {
      const res = await subscribePublicPushClient();
      if (res.ok) {
        setIsPushEnabled(true);
        setPushFeedback((t.header as any).pushEnabledFeedback);
      } else {
        setPushFeedback(res.error || (t.header as any).pushErrorFeedback);
      }
    }
    setPushBusy(false);
  };

  const handleInstallPwa = async () => {
    if (getDeferredInstallPrompt()) {
      const outcome = await triggerPwaInstallPrompt();
      if (outcome === 'accepted') {
        setCanInstallPwa(false);
        closeFloatingPanel('menu');
      }
    } else if (isIosDevice()) {
      setShowIosInstallTip((prev) => !prev);
    }
  };

  const totalCartItems = cart.reduce((sum, item) => sum + item.quantity, 0);
  const wishlistCount = wishlist ? wishlist.length : 0;

  const handleNavClick = (view: string) => {
    if (view === 'store') {
      setSelectedCategory('all');
    }
    setCurrentView(view);
    closeFloatingPanel();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openUnifiedSearch = () => {
    openFloatingPanel('search_modal');
  };

  const logoSrc =
    typeof siteSettings.logoUrl === 'string' && siteSettings.logoUrl.trim()
      ? siteSettings.logoUrl.trim()
      : '/assets/images/niapolor-emblem.webp';

  const cycleLanguage = () => {
    const configured =
      Array.isArray(siteSettings.supportedLanguages) && siteSettings.supportedLanguages.length > 0
        ? siteSettings.supportedLanguages
        : (['ar', 'en', 'fr'] as const);
    if (configured.length === 1) {
      setLanguage(configured[0]);
      return;
    }
    const idx = configured.indexOf(language);
    const next = configured[(idx + 1) % configured.length];
    setLanguage(next);
  };

  const defaultDesktopNavItems = [
    { id: 'store', label: t.nav.store },
    { id: 'companies', label: t.nav.companies },
    { id: 'my_orders', label: t.nav.myOrders },
    { id: 'promise', label: t.nav.promise },
    { id: 'contact', label: language === 'ar' ? 'اتصل بنا' : language === 'fr' ? 'Contact' : 'Contact' },
  ];

  const configuredHeaderItems = siteSettings.navigation?.headerItems;
  const desktopNavItems =
    Array.isArray(configuredHeaderItems) && configuredHeaderItems.length > 0
      ? configuredHeaderItems
          .filter((item) => item && item.enabled !== false && item.route)
          .slice()
          .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
          .map((item) => ({
            id: item.route,
            label:
              item.labels?.[language]?.trim() ||
              item.labels?.ar?.trim() ||
              item.labels?.fr?.trim() ||
              item.labels?.en?.trim() ||
              defaultDesktopNavItems.find((d) => d.id === item.route)?.label ||
              item.route,
          }))
      : defaultDesktopNavItems;

  return (
    <>
    <header className="w-full bg-white/90 dark:bg-[#0B0B0D]/90 backdrop-blur-xl border-b border-[#E6E2D8] dark:border-[#1E1E26] text-[#111113] dark:text-[#F7F6F3] sticky top-0 z-40 transition-colors select-none">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
        {/* Start: Drawer trigger + Official NIAPOLOR Emblem & Lockup */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => toggleFloatingPanel('menu')}
            aria-expanded={isMenuOpen}
            className="p-2 rounded-xl hover:bg-[#F3F1EC] dark:hover:bg-[#18181E] text-[#111113] dark:text-[#F7F6F3] transition-colors cursor-pointer shrink-0"
            title={(t.header as any).menuLabel || 'Menu'}
            aria-label={(t.header as any).menuLabel || 'Menu'}
          >
            <Menu className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => handleNavClick('store')}
            className="flex items-center gap-2.5 cursor-pointer group shrink-0 text-start"
            aria-label="NIAPOLOR Home"
          >
            <img
              src={logoSrc}
              alt={siteSettings.storeName || 'NIAPOLOR'}
              width={36}
              height={36}
              data-echox-logo="header"
              className="w-8 h-8 sm:w-9 sm:h-9 object-contain group-hover:scale-105 transition-transform shrink-0"
            />
            <div className="flex flex-col leading-none" dir="ltr">
              <span className="font-black tracking-[0.14em] text-sm sm:text-base text-[#111113] dark:text-[#F7F6F3] whitespace-nowrap">
                NIAPOL<span className="text-[#FF6B00]">O</span>R
              </span>
              <span className="text-[7px] font-bold tracking-[0.16em] text-[#7A756D] dark:text-[#8E8980] uppercase mt-0.5 hidden sm:block whitespace-nowrap">
                YOUR WORLD. ONE STORE.
              </span>
            </div>
          </button>
        </div>

        {/* Center: Clean Editorial Desktop Navigation */}
        <nav className="hidden lg:flex items-center gap-6" aria-label="Primary Navigation">
          {desktopNavItems.map((item) => {
            const isActive =
              currentView === item.id || (item.id === 'store' && (currentView === 'store' || currentView === '/'));
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`relative py-2 text-xs font-bold uppercase tracking-[0.08em] whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isActive
                    ? 'text-[#111113] dark:text-[#F7F6F3]'
                    : 'text-[#6B665F] dark:text-[#9A958E] hover:text-[#FF6B00] dark:hover:text-[#FF6B00]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span className="absolute bottom-0 inset-x-0 h-[2px] bg-[#FF6B00] rounded-full" />
                )}
              </button>
            );
          })}
        </nav>

        {/* End: Compact Luxury Utility Controls */}
        <div className="flex items-center gap-1 sm:gap-1.5 relative shrink-0">
          {/* Quick Search Trigger (synced with Search Modal + # vault access) */}
          <button
            type="button"
            onClick={openUnifiedSearch}
            className="hidden sm:inline-flex items-center justify-center gap-2 px-3 py-1.5 rounded-full border border-[#E6E2D8] dark:border-[#23232C] bg-[#FAF9F7] dark:bg-[#131317] hover:border-[#FF6B00]/60 text-xs text-[#6B665F] dark:text-[#9A958E] hover:text-[#111113] dark:hover:text-[#F7F6F3] transition-colors cursor-pointer"
            title={t.nav.search}
            aria-label={t.nav.search}
          >
            <Search className="w-3.5 h-3.5 text-[#FF6B00] shrink-0" />
            <span className="hidden xl:inline font-semibold text-[11px]">{t.nav.search}</span>
          </button>

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={toggleDarkMode}
            className="p-2 inline-flex items-center justify-center leading-none rounded-xl hover:bg-[#F3F1EC] dark:hover:bg-[#18181E] text-[#111113] dark:text-[#C8A25A] transition-colors cursor-pointer"
            title={isDarkMode ? t.header.lightMode : t.header.darkMode}
            aria-label="Toggle Theme"
          >
            {isDarkMode ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
          </button>

          {/* Language Switcher */}
          <button
            type="button"
            onClick={cycleLanguage}
            className="px-2.5 py-1 inline-flex items-center justify-center rounded-full border border-[#E6E2D8] dark:border-[#23232C] bg-[#FAF9F7] dark:bg-[#131317] text-[11px] font-extrabold text-[#111113] dark:text-[#F7F6F3] hover:border-[#FF6B00] transition-colors cursor-pointer uppercase leading-none"
            title={t.header.language}
            aria-label={t.header.language}
          >
            {language}
          </button>

          {/* Notifications Bell */}
          <button
            type="button"
            onClick={() => toggleFloatingPanel('notifications')}
            aria-expanded={isNotificationsOpen}
            aria-haspopup="dialog"
            className={`relative p-2 inline-flex items-center justify-center leading-none rounded-xl transition-colors cursor-pointer ${
              isNotificationsOpen
                ? 'bg-[#FF6B00]/12 text-[#FF6B00]'
                : 'hover:bg-[#F3F1EC] dark:hover:bg-[#18181E] text-[#111113] dark:text-[#F7F6F3]'
            }`}
            title={t.header.notifications}
            aria-label={t.header.notifications}
          >
            <span className="relative inline-flex items-center justify-center leading-none">
              <Bell className="w-[18px] h-[18px]" />
              <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-[#FF6B00] pointer-events-none" />
            </span>
          </button>

          {/* Customer Account / Sign In */}
          <button
            type="button"
            onClick={() => handleNavClick('account')}
            className={`relative p-2 hidden sm:inline-flex items-center justify-center rounded-xl hover:bg-[#F3F1EC] dark:hover:bg-[#18181E] transition-colors cursor-pointer ${
              currentView === 'account' || currentUser ? 'text-[#FF6B00]' : 'text-[#111113] dark:text-[#F7F6F3]'
            }`}
            title={currentUser ? currentUser.fullName : t.nav.account}
            aria-label={t.nav.account}
          >
            <User className="w-[18px] h-[18px]" />
          </button>

          {/* Wishlist Heart with fiery-orange badge */}
          <button
            type="button"
            onClick={() => handleNavClick('wishlist')}
            className="relative p-2 hidden sm:inline-flex items-center justify-center rounded-xl hover:bg-[#F3F1EC] dark:hover:bg-[#18181E] text-[#111113] dark:text-[#F7F6F3] transition-colors cursor-pointer"
            title={t.nav.wishlist}
            aria-label={t.nav.wishlist}
          >
            <span className="relative inline-flex items-center justify-center">
              <Heart className={`w-[18px] h-[18px] ${wishlistCount > 0 ? 'text-[#FF6B00]' : ''}`} />
              {wishlistCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 bg-[#FF6B00] text-white text-[9px] font-black min-w-[16px] h-4 px-1 rounded-full flex items-center justify-center tabular-nums">
                  {wishlistCount}
                </span>
              )}
            </span>
          </button>

          {/* Shopping Bag with fiery-orange badge */}
          <button
            type="button"
            onClick={() => setIsCartOpen(true)}
            className="relative p-2 flex items-center justify-center rounded-xl hover:bg-[#F3F1EC] dark:hover:bg-[#18181E] text-[#111113] dark:text-[#F7F6F3] transition-colors cursor-pointer"
            title={t.nav.cart}
            aria-label={t.nav.cart}
          >
            <span className="relative inline-flex items-center justify-center">
              <ShoppingBag className="w-[18px] h-[18px]" />
              {totalCartItems > 0 && (
                <span className="absolute -top-1.5 -right-1.5 bg-[#FF6B00] text-white text-[9px] font-black min-w-[16px] h-4 px-1 rounded-full flex items-center justify-center tabular-nums">
                  {totalCartItems}
                </span>
              )}
            </span>
          </button>

        </div>
      </div>
    </header>

    {/* Viewport-safe Store Notifications Popover (rendered outside sticky backdrop-blur header) */}
    {isNotificationsOpen && (
      <>
        <div
          className="fixed inset-0 z-[45] bg-black/25 dark:bg-black/50 backdrop-blur-[1px] animate-fadeIn"
          onClick={() => closeFloatingPanel('notifications')}
          aria-hidden="true"
        />
        <div
          className="fixed inset-x-0 top-[60px] sm:top-[68px] z-50 pointer-events-none select-none"
          role="dialog"
          aria-modal="true"
          aria-label={t.header.notifications}
        >
          <div className="max-w-7xl mx-auto px-3 sm:px-6 flex justify-center sm:justify-end">
            <div
              className="pointer-events-auto w-full max-w-[380px] sm:w-[356px] max-h-[calc(100dvh-148px)] sm:max-h-[480px] bg-white dark:bg-[#131317] rounded-2xl border border-[#E6E2D8] dark:border-[#25252F] shadow-[0_20px_54px_rgba(17,17,19,0.18)] dark:shadow-[0_24px_60px_rgba(0,0,0,0.72)] overflow-hidden flex flex-col animate-scaleUp text-[#111113] dark:text-[#F7F6F3]"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Popover Header */}
              <div className="px-4 py-2.5 bg-[#FAF9F7] dark:bg-[#17171D] border-b border-[#EFECE6] dark:border-[#22222B] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-8 h-8 rounded-xl bg-[#FF6B00]/12 border border-[#FF6B00]/20 text-[#FF6B00] flex items-center justify-center shrink-0">
                    <BellRing className="w-4 h-4" />
                  </span>
                  <span className="text-xs font-extrabold text-[#111113] dark:text-[#F7F6F3] truncate">
                    {t.header.notifications}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => closeFloatingPanel('notifications')}
                  aria-label={t.header.close}
                  className="text-[#7A756D] hover:text-[#111113] dark:text-[#9A958E] dark:hover:text-white min-w-[44px] min-h-[44px] -me-1.5 flex items-center justify-center rounded-xl hover:bg-[#EFECE6] dark:hover:bg-[#23232C] transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Mobile Push Alerts Control */}
              <div className="px-4 py-3 bg-[#FAF9F7]/70 dark:bg-[#16161C] border-b border-[#EFECE6] dark:border-[#22222B] space-y-2 shrink-0">
                <div className="flex items-center gap-2 text-[11px] font-bold text-[#3D3A35] dark:text-[#D5D1C8]">
                  <Smartphone className="w-3.5 h-3.5 text-[#FF6B00] shrink-0" />
                  <span className="truncate">{(t.header as any).pushAlertsTitle}</span>
                </div>
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={handleToggleStorePush}
                  className={`w-full min-h-[44px] py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 ${
                    isPushEnabled
                      ? 'bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25'
                      : 'bg-[#FF6B00] hover:bg-[#E05E00] text-white shadow-xs'
                  }`}
                >
                  {isPushEnabled ? (
                    <>
                      <BellOff className="w-4 h-4 shrink-0" />
                      <span>{(t.header as any).pushEnabledBtn}</span>
                    </>
                  ) : (
                    <>
                      <BellRing className="w-4 h-4 shrink-0" />
                      <span>{pushBusy ? (t.header as any).pushEnablingBtn : (t.header as any).pushEnableBtn}</span>
                    </>
                  )}
                </button>
                {pushFeedback && (
                  <p className="text-[11px] font-semibold text-[#5A5854] dark:text-[#A9A49B] leading-relaxed">
                    {pushFeedback}
                  </p>
                )}
              </div>

              {/* Store Announcements & Highlights */}
              <div className="p-3 space-y-2 text-xs overflow-y-auto flex-1">
                {announcements.length > 0 &&
                  announcements.map((ann) => (
                    <button
                      key={ann.id}
                      type="button"
                      onClick={() => {
                        if (ann.url && ann.url.includes('product=')) {
                          try {
                            const u = new URL(ann.url, window.location.origin);
                            const pid = u.searchParams.get('product');
                            if (pid) setSelectedProductId(pid);
                          } catch {}
                        }
                        closeFloatingPanel('notifications');
                      }}
                      className="w-full text-start p-3 rounded-xl bg-[#FAF9F7] dark:bg-[#18181F] border border-[#EAE5DC] dark:border-[#262630] hover:border-[#FF6B00]/50 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-[#FF6B00] font-bold text-[11px] mb-1">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <Sparkles className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{ann.tag || (t.header as any).storeUpdateTag}</span>
                        </span>
                        <span className="text-[10px] text-[#7A756D] dark:text-[#8E8980] font-mono shrink-0">
                          {new Date(ann.createdAt).toLocaleDateString(
                            language === 'fr' ? 'fr-TN' : language === 'en' ? 'en-GB' : 'ar-TN'
                          )}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-[#111113] dark:text-[#F7F6F3] leading-snug">{ann.title}</p>
                      <p className="text-[11px] text-[#5A5854] dark:text-[#A9A49B] mt-0.5 leading-relaxed">{ann.body}</p>
                    </button>
                  ))}

                <div className="p-3 rounded-xl bg-[#FAF9F7] dark:bg-[#18181F] border border-[#EAE5DC] dark:border-[#262630]">
                  <div className="flex items-center gap-1.5 text-[#FF6B00] font-bold text-[11px] mb-1">
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span>{t.storefront?.defaultBannerTag}</span>
                  </div>
                  <p className="text-[11px] text-[#5A5854] dark:text-[#A9A49B] leading-relaxed">
                    {t.header.notificationPromo}
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-[#FAF9F7] dark:bg-[#18181F] border border-[#EAE5DC] dark:border-[#262630]">
                  <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-bold text-[11px] mb-1">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{t.storefront?.trustGenuine}</span>
                  </div>
                  <p className="text-[11px] text-[#5A5854] dark:text-[#A9A49B] leading-relaxed">
                    {t.header.notificationCod}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </>
    )}

    {/* Solid Opaque Side Drawer rendered outside sticky backdrop-blur header so fixed inset-0 covers full viewport */}
    {isMenuOpen && (
      <div
        className="fixed inset-0 z-50 flex justify-start bg-[rgba(0,0,0,0.55)] animate-fadeIn select-none"
        role="dialog"
        aria-modal="true"
        aria-label={(t.header as any).menuLabel || 'Menu'}
      >
        <div
          className="relative z-10 w-4/5 max-w-xs h-full overflow-y-auto bg-[#FFFFFF] dark:bg-[#121212] border-e border-[#E5E0D5] dark:border-[#2A2A32] p-5 flex flex-col justify-between text-[#111113] dark:text-[#F7F6F3] shadow-[0_20px_50px_rgba(0,0,0,0.28)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.75)] animate-slideIn"
          onClick={(e) => e.stopPropagation()}
        >
          <div>
            <div className="flex items-center justify-between mb-5 pb-4 border-b border-[#E5E0D5] dark:border-[#2A2A32]">
              <div className="flex items-center gap-2.5">
                <img
                  src={logoSrc}
                  alt={siteSettings.storeName || 'NIAPOLOR'}
                  width={30}
                  height={30}
                  data-echox-logo="drawer"
                  className="w-7.5 h-7.5 object-contain shrink-0"
                />
                <div className="flex flex-col leading-none" dir="ltr">
                  <span className="font-black text-sm tracking-[0.14em] text-[#111113] dark:text-[#F7F6F3]">
                    NIAPOL<span className="text-[#FF6B00]">O</span>R
                  </span>
                  <span className="text-[6.5px] font-bold tracking-[0.14em] text-[#7A756D] dark:text-[#9A958E] uppercase mt-0.5 whitespace-nowrap">
                    YOUR WORLD. ONE STORE.
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => closeFloatingPanel('menu')}
                aria-label={(t.header as any).closeMenuLabel || 'Close menu'}
                className="text-[#4B4741] hover:text-[#111113] dark:text-[#B5B0A8] dark:hover:text-white min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-[#F5F3EE] dark:bg-[#1E1E22] border border-[#E5E0D5] dark:border-[#2E2E36] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <nav className="space-y-1 text-xs font-bold text-[#272521] dark:text-[#E5E2DC]">
              <button
                type="button"
                onClick={() => handleNavClick('store')}
                className="w-full text-start flex items-center min-h-[44px] px-3 py-2 rounded-xl bg-transparent hover:bg-[#F5F3EE] dark:hover:bg-[#1E1E22] hover:text-[#FF6B00] transition-colors cursor-pointer"
              >
                {t.nav.store}
              </button>
              <button
                type="button"
                onClick={openUnifiedSearch}
                className="w-full text-start flex items-center justify-between min-h-[44px] px-3 py-2 rounded-xl bg-transparent hover:bg-[#F5F3EE] dark:hover:bg-[#1E1E22] hover:text-[#FF6B00] transition-colors cursor-pointer sm:hidden"
              >
                <span>{t.nav.search}</span>
                <Search className="w-4 h-4 text-[#FF6B00]" />
              </button>
              <button
                type="button"
                onClick={() => handleNavClick('companies')}
                className="w-full text-start flex items-center min-h-[44px] px-3 py-2 rounded-xl bg-transparent hover:bg-[#F5F3EE] dark:hover:bg-[#1E1E22] hover:text-[#FF6B00] transition-colors cursor-pointer"
              >
                {t.nav.companies}
              </button>
              <button
                type="button"
                onClick={() => handleNavClick('promise')}
                className="w-full text-start flex items-center min-h-[44px] px-3 py-2 rounded-xl bg-transparent hover:bg-[#F5F3EE] dark:hover:bg-[#1E1E22] hover:text-[#FF6B00] transition-colors cursor-pointer"
              >
                {t.nav.promise}
              </button>
              <button
                type="button"
                onClick={() => handleNavClick('my_orders')}
                className="w-full text-start flex items-center min-h-[44px] px-3 py-2 rounded-xl bg-transparent hover:bg-[#F5F3EE] dark:hover:bg-[#1E1E22] hover:text-[#FF6B00] transition-colors cursor-pointer"
              >
                {t.nav.myOrders}
              </button>
              <button
                type="button"
                onClick={() => handleNavClick('account')}
                className="w-full text-start flex items-center justify-between min-h-[44px] px-3 py-2 rounded-xl bg-transparent hover:bg-[#F5F3EE] dark:hover:bg-[#1E1E22] hover:text-[#FF6B00] transition-colors cursor-pointer"
              >
                <span>{currentUser ? `${t.nav.account} (${currentUser.fullName})` : `${t.nav.account} · ${(t as any).customerAuth?.signInTab || ''}`}</span>
                <User className="w-4 h-4 text-[#FF6B00] shrink-0" />
              </button>
              <button
                type="button"
                onClick={() => handleNavClick('seller')}
                className="w-full text-start flex items-center justify-between min-h-[44px] px-3 py-2 rounded-xl bg-transparent hover:bg-[#F5F3EE] dark:hover:bg-[#1E1E22] hover:text-[#FF6B00] transition-colors cursor-pointer"
              >
                <span>
                  {language === 'ar' ? 'بوابة البائع المستقلة' : language === 'fr' ? 'Portail Vendeur' : 'Seller Portal'}
                </span>
                <Store className="w-4 h-4 text-[#FF6B00] shrink-0" />
              </button>
              <button
                type="button"
                onClick={() => handleNavClick('wishlist')}
                className="w-full text-start flex items-center min-h-[44px] px-3 py-2 rounded-xl bg-transparent hover:bg-[#F5F3EE] dark:hover:bg-[#1E1E22] hover:text-[#FF6B00] transition-colors cursor-pointer"
              >
                {t.nav.wishlist} ({wishlistCount})
              </button>
              <button
                type="button"
                onClick={() => handleNavClick('contact')}
                className="w-full text-start flex items-center min-h-[44px] px-3 py-2 rounded-xl bg-transparent hover:bg-[#F5F3EE] dark:hover:bg-[#1E1E22] hover:text-[#FF6B00] transition-colors cursor-pointer"
              >
                {language === 'ar' ? 'اتصل بنا' : language === 'fr' ? 'Contactez-nous' : 'Contact Us'}
              </button>

              <div className="pt-2 mt-2 border-t border-[#E5E0D5] dark:border-[#2A2A32] space-y-1">
                <button
                  type="button"
                  onClick={() => handleNavClick('about')}
                  className="w-full text-start flex items-center min-h-[44px] px-3 py-2 rounded-xl bg-transparent hover:bg-[#F5F3EE] dark:hover:bg-[#1E1E22] hover:text-[#FF6B00] transition-colors cursor-pointer"
                >
                  {t.nav.about}
                </button>
                <button
                  type="button"
                  onClick={() => handleNavClick('shipping')}
                  className="w-full text-start flex items-center min-h-[44px] px-3 py-2 rounded-xl bg-transparent hover:bg-[#F5F3EE] dark:hover:bg-[#1E1E22] hover:text-[#FF6B00] transition-colors cursor-pointer"
                >
                  {t.nav.shipping}
                </button>
                <button
                  type="button"
                  onClick={() => handleNavClick('returns')}
                  className="w-full text-start flex items-center min-h-[44px] px-3 py-2 rounded-xl bg-transparent hover:bg-[#F5F3EE] dark:hover:bg-[#1E1E22] hover:text-[#FF6B00] transition-colors cursor-pointer"
                >
                  {t.nav.returns}
                </button>
                <button
                  type="button"
                  onClick={() => handleNavClick('faq')}
                  className="w-full text-start flex items-center min-h-[44px] px-3 py-2 rounded-xl bg-transparent hover:bg-[#F5F3EE] dark:hover:bg-[#1E1E22] hover:text-[#FF6B00] transition-colors cursor-pointer"
                >
                  {t.nav.faq}
                </button>
                <button
                  type="button"
                  onClick={() => handleNavClick('privacy')}
                  className="w-full text-start flex items-center min-h-[44px] px-3 py-2 rounded-xl bg-transparent hover:bg-[#F5F3EE] dark:hover:bg-[#1E1E22] hover:text-[#FF6B00] transition-colors cursor-pointer"
                >
                  {t.footer.privacyPolicy}
                </button>
                <button
                  type="button"
                  onClick={() => handleNavClick('terms')}
                  className="w-full text-start flex items-center min-h-[44px] px-3 py-2 rounded-xl bg-transparent hover:bg-[#F5F3EE] dark:hover:bg-[#1E1E22] hover:text-[#FF6B00] transition-colors cursor-pointer"
                >
                  {t.footer.termsOfService}
                </button>
                <button
                  type="button"
                  onClick={() => handleNavClick('legal')}
                  className="w-full text-start flex items-center min-h-[44px] px-3 py-2 rounded-xl bg-transparent hover:bg-[#F5F3EE] dark:hover:bg-[#1E1E22] hover:text-[#FF6B00] transition-colors cursor-pointer"
                >
                  {(t.nav as any).legalNotice}
                </button>
                <button
                  type="button"
                  onClick={() => handleNavClick('seller_terms')}
                  className="w-full text-start flex items-center min-h-[44px] px-3 py-2 rounded-xl bg-transparent hover:bg-[#F5F3EE] dark:hover:bg-[#1E1E22] hover:text-[#FF6B00] transition-colors cursor-pointer"
                >
                  {(t.nav as any).sellerTerms}
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  closeFloatingPanel('menu');
                  setIsSupportModalOpen(true);
                }}
                className="w-full text-start flex items-center gap-2 min-h-[44px] px-3 py-2.5 rounded-xl bg-[#FFF3EA] dark:bg-[#241912] border border-[#FF6B00]/25 text-[#FF6B00] hover:bg-[#FFE6D3] dark:hover:bg-[#2F1F15] transition-colors cursor-pointer mt-3"
              >
                <HeartHandshake className="w-4 h-4 shrink-0" />
                <span>{t.supportEchox.navLabel}</span>
              </button>

              {canInstallPwa && (
                <div className="pt-2 space-y-2">
                  <button
                    type="button"
                    onClick={handleInstallPwa}
                    className="w-full text-start flex items-center gap-2.5 min-h-[44px] px-3 py-2.5 rounded-xl bg-[#111113] dark:bg-[#1E1E22] text-white border border-[#27272E] hover:border-[#FF6B00] transition-colors cursor-pointer"
                  >
                    <img
                      src="/pwa-any-192-v3.png"
                      alt=""
                      width={24}
                      height={24}
                      className="w-6 h-6 rounded-lg object-cover shrink-0 border border-[#FF6B00]/30"
                    />
                    <span className="flex-1">{(t.header as any).pwaInstallLabel}</span>
                    <Download className="w-4 h-4 text-[#FF6B00] shrink-0" />
                  </button>
                  {showIosInstallTip && (
                    <div className="p-2.5 rounded-xl bg-[#FFFBEB] dark:bg-[#261D0B] border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
                      {language === 'ar'
                        ? 'على متصفح Safari: اضغط على أيقونة المشاركة (Share) بالأسفل ثم اختر إضافة إلى الشاشة الرئيسية (Add to Home Screen).'
                        : language === 'fr'
                        ? 'Sur Safari : appuyez sur Partager puis choisissez « Sur l’écran d’accueil ».'
                        : 'In Safari: tap Share at the bottom, then choose Add to Home Screen.'}
                    </div>
                  )}
                </div>
              )}
            </nav>
          </div>

          <div className="pt-4 mt-6 border-t border-[#E5E0D5] dark:border-[#2A2A32] text-[11px] text-[#7A756D] dark:text-[#9A958E] text-center font-medium">
            NIAPOLOR © 2026 — {language === 'ar' ? 'تونس' : language === 'fr' ? 'Tunisie' : 'Tunisia'}
          </div>
        </div>
        <div
          className="flex-1 h-full cursor-pointer"
          onClick={() => closeFloatingPanel('menu')}
          aria-hidden="true"
        />
      </div>
    )}
    </>
  );
}

export { Header };
