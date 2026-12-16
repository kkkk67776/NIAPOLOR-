/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, Suspense, lazy } from 'react';
import { StoreProvider, useStore } from './context/StoreContext';
import { Header } from './components/Header';
import { StorefrontView } from './components/StorefrontView';
import { ProductDetailModal } from './components/ProductDetailModal';
import { CartDrawer } from './components/CartDrawer';
import { FloatingActions } from './components/FloatingActions';
import { Footer } from './components/Footer';
import { BottomNavigation } from './components/BottomNavigation';
import OwnerSecurityRoom from './components/security/OwnerSecurityRoom';
import { applySeo } from './lib/seo';
import { verifyGatewayReturnClient } from './lib/payments';
import { checkServerSession, isOwnerUnlocked } from './lib/security';
import { OfflineBanner } from './components/OfflineBanner';
import { CookieConsentBanner } from './components/CookieConsentBanner';
import { CheckCircle2, AlertCircle, X, WifiOff, RefreshCw } from 'lucide-react';

function lazyWithRetry<T extends React.ComponentType<any>>(
  loader: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    try {
      return await loader();
    } catch (firstErr) {
      await new Promise((resolve) => setTimeout(resolve, 350));
      try {
        return await loader();
      } catch {
        throw firstErr;
      }
    }
  });
}

const CheckoutModal = lazyWithRetry(() => import('./components/CheckoutModal').then(m => ({ default: m.CheckoutModal })));
const SupportEchoxModal = lazyWithRetry(() => import('./components/SupportEchoxModal').then(m => ({ default: m.SupportEchoxModal })));
const OrderTrackingView = lazy(() => import('./components/OrderTrackingView').then(m => ({ default: m.OrderTrackingView })));
const CustomerPortal = lazy(() => import('./components/CustomerPortal').then(m => ({ default: m.CustomerPortal })));
const OwnerDashboard = lazy(() => import('./components/OwnerDashboard').then(m => ({ default: m.OwnerDashboard })));
const AllCategoriesView = lazy(() => import('./components/AllCategoriesView').then(m => ({ default: m.AllCategoriesView })));
const ProductCollectionView = lazy(() => import('./components/ProductCollectionView').then(m => ({ default: m.ProductCollectionView })));
const PromiseView = lazy(() => import('./components/StaticPages').then(m => ({ default: m.PromiseView })));
const CompaniesView = lazy(() => import('./components/StaticPages').then(m => ({ default: m.CompaniesView })));
const ContactView = lazy(() => import('./components/StaticPages').then(m => ({ default: m.ContactView })));
const AboutView = lazy(() => import('./components/LegalInfoPages').then(m => ({ default: m.AboutView })));
const PrivacyView = lazy(() => import('./components/LegalInfoPages').then(m => ({ default: m.PrivacyView })));
const TermsView = lazy(() => import('./components/LegalInfoPages').then(m => ({ default: m.TermsView })));
const ReturnsView = lazy(() => import('./components/LegalInfoPages').then(m => ({ default: m.ReturnsView })));
const ShippingView = lazy(() => import('./components/LegalInfoPages').then(m => ({ default: m.ShippingView })));
const FaqView = lazy(() => import('./components/LegalInfoPages').then(m => ({ default: m.FaqView })));
const LegalNoticeView = lazy(() => import('./components/LegalInfoPages').then(m => ({ default: m.LegalNoticeView })));
const SellerTermsView = lazy(() => import('./components/LegalInfoPages').then(m => ({ default: m.SellerTermsView })));
const SellerPortalView = lazy(() => import('./components/seller/SellerPortalView').then(m => ({ default: m.SellerPortalView })));
const InvoiceVerificationView = lazy(() => import('./components/invoices/InvoiceVerificationView').then(m => ({ default: m.InvoiceVerificationView })));

const RouteFallback: React.FC = () => {
  return (
    <div className="min-h-[56vh] flex flex-col items-center justify-center gap-5 px-4 py-12 animate-fadeIn">
      <div className="relative flex items-center justify-center w-20 h-20">
        <span className="absolute inset-0 rounded-full border-2 border-[#FF6B00]/15 border-t-[#FF6B00] animate-spin" />
        <div className="w-14 h-14 rounded-full bg-[#0B0B0D] border border-[#FF6B00]/30 flex items-center justify-center p-2 shadow-[0_8px_24px_rgba(255,107,0,0.2)]">
          <img
            src="/assets/images/niapolor-emblem.webp"
            alt="NIAPOLOR"
            width={44}
            height={44}
            className="w-full h-full object-contain"
          />
        </div>
      </div>
      <div className="text-center space-y-1" dir="ltr">
        <p className="text-sm font-black tracking-[0.26em] uppercase text-[#111113] dark:text-[#F7F6F3]">
          NIAPOL<span className="text-[#FF6B00]">O</span>R
        </p>
        <p className="text-[9px] font-bold tracking-[0.2em] uppercase text-[#7A756D] dark:text-[#9A958E]">
          YOUR WORLD. ONE STORE.
        </p>
      </div>
    </div>
  );
};

class RouteErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[50vh] flex flex-col items-center justify-center p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#FF6B00]/15 text-[#FF6B00] flex items-center justify-center">
            <WifiOff className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-sm">
            <p className="text-sm font-black text-[#111113] dark:text-[#F7F6F3]">
              تعذر عرض هذه الصفحة حالياً
            </p>
            <p className="text-xs text-[#6B665F] dark:text-[#A19E97] leading-relaxed">
              قد يكون السبب انقطاع الإنترنت عن هذه الصفحة لأول مرة. تحقق من الاتصال ثم أعد المحاولة.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>إعادة المحاولة</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const AppContent: React.FC = () => {
  const {
    currentView,
    setCurrentView,
    language,
    setLanguage,
    products,
    selectedProductId,
    setSelectedProductId,
    setSelectedCategory,
    setSearchQuery,
    updateOrderInState,
    isCheckoutOpen,
    setIsCheckoutOpen,
    isSupportModalOpen,
    siteSettings,
  } = useStore();
  const [navState, setNavState] = useState<{ challengeId?: string; devTestHint?: string }>({});
  const [vaultOpenNonce, setVaultOpenNonce] = useState(0);
  const [paymentReturnBanner, setPaymentReturnBanner] = useState<{
    status: 'paid' | 'pending' | 'failed';
    kind?: 'order' | 'support';
    tracking?: string;
    message: string;
  } | null>(null);

  const requestOpenVault = useCallback(() => {
    setVaultOpenNonce((prev) => prev + 1);
  }, []);

  useEffect(() => {
    const handleGlobalVaultEvent = () => {
      setVaultOpenNonce((prev) => prev + 1);
    };
    window.addEventListener('open_echox_vault', handleGlobalVaultEvent);
    return () => window.removeEventListener('open_echox_vault', handleGlobalVaultEvent);
  }, []);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onSwMessage = (event: MessageEvent) => {
      const payload = event.data;
      if (!payload || payload.type !== 'ECHOX_NOTIFICATION_CLICK' || typeof payload.url !== 'string') return;
      try {
        const parsed = new URL(payload.url, window.location.origin);
        const path = parsed.pathname.replace(/\/+$/, '') || '/';
        const productParam = parsed.searchParams.get('product');
        if (productParam) {
          setSelectedProductId(productParam);
        }
        if (path === '/owner/dashboard' || path === '/owner_dashboard') {
          void checkServerSession().then((ok) => {
            if (ok) {
              window.history.pushState({}, '', `${parsed.pathname}${parsed.search}`);
              setCurrentView('/owner/dashboard');
            } else {
              window.history.replaceState({}, '', '/');
              setCurrentView('store');
            }
          });
        } else {
          window.history.pushState({}, '', `${parsed.pathname}${parsed.search}`);
          setCurrentView('store');
        }
      } catch {
        // ignore invalid url
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, [setCurrentView, setSelectedProductId]);

  // Synchronize route & query parameters (?product, ?category, ?lang, ?search) with browser URL
  useEffect(() => {
    const syncRouteFromUrl = () => {
      const path = window.location.pathname.replace(/\/+$/, '') || '/';
      const params = new URLSearchParams(window.location.search);

      const urlLang = params.get('lang');
      if (urlLang === 'ar' || urlLang === 'fr' || urlLang === 'en') {
        setLanguage(urlLang);
      }

      const urlCat = params.get('category');
      if (urlCat) {
        setSelectedCategory(urlCat);
      }

      const urlProduct = params.get('product');
      if (urlProduct) {
        setSelectedProductId(urlProduct);
      }

      const urlSearch = params.get('search');
      if (urlSearch) {
        setSearchQuery(urlSearch);
      }

      const paymentReturn = params.get('payment_return');
      const trackingParam = params.get('tracking') || undefined;
      const paymentRefParam = params.get('payment_ref') || params.get('payment_id') || undefined;
      const providerParam = params.get('provider') || undefined;

      if (paymentReturn && (trackingParam || paymentRefParam)) {
        const cleanParams = new URLSearchParams(params.toString());
        ['payment_return', 'tracking', 'payment_ref', 'payment_id', 'provider'].forEach((k) => cleanParams.delete(k));
        const nextQs = cleanParams.toString();
        window.history.replaceState({}, '', `${path}${nextQs ? `?${nextQs}` : ''}`);

        void verifyGatewayReturnClient({
          tracking: trackingParam,
          paymentRef: paymentRefParam,
          provider: providerParam,
        }).then((res) => {
          if (res.ok) {
            if (res.kind === 'order' && res.order) {
              updateOrderInState(res.order);
            }
            if (res.paymentStatus === 'Paid') {
              setPaymentReturnBanner({
                status: 'paid',
                kind: res.kind,
                tracking: res.order?.trackingNumber || res.supportTransaction?.supportReference || trackingParam,
                message:
                  res.kind === 'support'
                    ? 'تم تأكيد مساهمة دعم NIAPOLOR الإلكترونية بنجاح ✓'
                    : `تم تأكيد دفع الطلب (${res.order?.trackingNumber || trackingParam}) بنجاح ✓`,
              });
            } else if (paymentReturn === 'fail' || res.paymentStatus === 'Payment Failed') {
              setPaymentReturnBanner({
                status: 'failed',
                kind: res.kind,
                tracking: trackingParam,
                message: `لم تكتمل عملية الدفع الإلكتروني للطلب (${trackingParam || ''}). يمكنك المحاولة مجدداً من صفحة التتبع.`,
              });
            } else {
              setPaymentReturnBanner({
                status: 'pending',
                kind: res.kind,
                tracking: trackingParam,
                message: `تم استلام عودتك من بوابة الدفع (${trackingParam || ''})، وبانتظار تأكيد البوابة النهائي.`,
              });
            }
          } else if (paymentReturn === 'fail') {
            setPaymentReturnBanner({
              status: 'failed',
              tracking: trackingParam,
              message: 'تم إلغاء عملية الدفع الإلكتروني أو فشل التحقق منها.',
            });
          }
        });
      }

      const recoveryParam = params.get('owner_recovery');
      const approveParam = params.get('master_key_approve');
      if (recoveryParam === '1' || approveParam === '1') {
        const cleanParams = new URLSearchParams(params.toString());
        cleanParams.delete('owner_recovery');
        cleanParams.delete('master_key_approve');
        const nextQs = cleanParams.toString();
        window.history.replaceState({}, '', `${path}${nextQs ? `?${nextQs}` : ''}`);
        window.setTimeout(() => {
          window.dispatchEvent(
            new CustomEvent(approveParam === '1' ? 'open_echox_phone_approve' : 'open_echox_recovery')
          );
        }, 80);
      }

      if (path === '/owner/dashboard' || path === '/owner_dashboard') {
        if (isOwnerUnlocked()) {
          setCurrentView('/owner/dashboard');
        } else {
          void checkServerSession().then((ok) => {
            if (ok) {
              setCurrentView('/owner/dashboard');
            } else {
              window.history.replaceState({}, '', '/');
              setCurrentView('store');
            }
          });
        }
      } else if (path === '/owner/login' || path === '/owner/lock' || path === '/owner/security-code' || path === '/owner') {
        window.history.replaceState({}, '', '/');
        setCurrentView('store');
      } else if (path === '/categories' || path === '/all-categories') {
        setCurrentView('categories');
      } else if (path === '/exclusive-offers') {
        setCurrentView('exclusive-offers');
      } else if (path === '/best-sellers') {
        setCurrentView('best-sellers');
      } else if (path === '/suggested') {
        setCurrentView('suggested');
      } else if (path === '/promise') {
        setCurrentView('promise');
      } else if (path === '/companies') {
        setCurrentView('companies');
      } else if (path === '/my_orders' || path === '/orders') {
        setCurrentView('my_orders');
      } else if (path === '/account') {
        setCurrentView('account');
      } else if (path === '/wishlist') {
        setCurrentView('wishlist');
      } else if (path === '/contact') {
        setCurrentView('contact');
      } else if (path === '/about') {
        setCurrentView('about');
      } else if (path === '/shipping') {
        setCurrentView('shipping');
      } else if (path === '/returns') {
        setCurrentView('returns');
      } else if (path === '/faq') {
        setCurrentView('faq');
      } else if (path === '/privacy') {
        setCurrentView('privacy');
      } else if (path === '/terms') {
        setCurrentView('terms');
      } else if (path === '/legal') {
        setCurrentView('legal');
      } else if (path === '/seller-terms' || path === '/seller_terms') {
        setCurrentView('seller_terms');
      } else if (path === '/seller' || path === '/seller-portal') {
        setCurrentView('seller');
      } else if (path === '/verify-invoice' || path.startsWith('/verify-invoice/')) {
        setCurrentView('verify_invoice');
      } else {
        setCurrentView('store');
      }
    };

    syncRouteFromUrl();
    window.addEventListener('popstate', syncRouteFromUrl);
    return () => window.removeEventListener('popstate', syncRouteFromUrl);
    // Run once on mount and on browser popstate navigation only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeProduct = products.find((p) => p.id === selectedProductId) || null;

  // Keep title, description, canonical, hreflang, product JSON-LD and robots tags synced
  useEffect(() => {
    applySeo(currentView, language, activeProduct);
    if (!activeProduct && (currentView === 'store' || currentView === '/') && siteSettings.seo) {
      const customTitle = siteSettings.seo.homeTitle?.[language]?.trim();
      const customDesc = siteSettings.seo.homeDescription?.[language]?.trim();
      const customOg = siteSettings.seo.ogImageUrl?.trim();
      if (customTitle) {
        document.title = customTitle;
        const ogTitle = document.querySelector('meta[property="og:title"]');
        if (ogTitle) ogTitle.setAttribute('content', customTitle);
      }
      if (customDesc) {
        const metaDesc = document.querySelector('meta[name="description"]');
        if (metaDesc) metaDesc.setAttribute('content', customDesc);
        const ogDesc = document.querySelector('meta[property="og:description"]');
        if (ogDesc) ogDesc.setAttribute('content', customDesc);
      }
      if (customOg) {
        const ogImg = document.querySelector('meta[property="og:image"]');
        if (ogImg) ogImg.setAttribute('content', customOg);
      }
    }
  }, [currentView, language, activeProduct, siteSettings.seo]);

  const handleNavigate = useCallback((route: string, state?: any) => {
    if (state) {
      setNavState(state);
    }
    const urlPath = route === 'store' ? '/' : route.startsWith('/') ? route : `/${route}`;
    if (window.location.pathname !== urlPath) {
      window.history.pushState(state || {}, '', urlPath);
    }
    setCurrentView(route);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [setCurrentView]);

  const isOwnerRoute =
    currentView === '/owner/dashboard' ||
    currentView === 'owner_dashboard';

  const announcementText =
    siteSettings.showAnnouncement
      ? (siteSettings.announcementText?.[language] ||
          siteSettings.announcementText?.ar ||
          siteSettings.announcementText?.fr ||
          siteSettings.announcementText?.en ||
          '').trim()
      : '';

  const isStoreOfflineMode =
    !isOwnerRoute &&
    (siteSettings.storeStatus === 'maintenance' || siteSettings.storeStatus === 'closed');

  const offlineMessage =
    (siteSettings.maintenanceMessage?.[language] ||
      siteSettings.maintenanceMessage?.ar ||
      siteSettings.maintenanceMessage?.fr ||
      siteSettings.maintenanceMessage?.en ||
      '').trim() ||
    (siteSettings.storeStatus === 'closed'
      ? language === 'fr'
        ? 'La boutique est temporairement fermée. Merci de revenir bientôt.'
        : language === 'en'
        ? 'The store is temporarily closed. Please check back soon.'
        : 'المتجر مغلق مؤقتاً. نعود لاستقبال طلباتكم قريباً.'
      : language === 'fr'
      ? 'Maintenance en cours pour améliorer votre expérience. À très bientôt.'
      : language === 'en'
      ? 'Scheduled maintenance is underway to improve your experience. We will be back shortly.'
      : 'الموقع في وضع الصيانة حالياً لتحسين تجربتكم. سنعود خلال وقت قصير.');

  const showMobileBottomNav = siteSettings.appearance?.showMobileBottomNav !== false;

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9F7] dark:bg-[#0B0B0D] text-[#111113] dark:text-[#F7F6F3] selection:bg-[#FF6B00] selection:text-white transition-colors overflow-x-hidden max-w-[100vw] w-full">
      {/* Optional Admin Announcement Bar */}
      {!isOwnerRoute && announcementText && (
        <div className="w-full bg-[#FF6B00] text-white text-center text-[11px] sm:text-xs font-bold px-4 py-2 leading-relaxed">
          {announcementText}
        </div>
      )}

      {/* 1. Header */}
      <Header />

      {/* Gateway Payment Return Notice */}
      {paymentReturnBanner && (
        <div className="max-w-6xl mx-auto w-full px-4 pt-3">
          <div
            className={`p-3.5 rounded-2xl border text-xs font-bold flex flex-wrap items-center justify-between gap-3 ${
              paymentReturnBanner.status === 'paid'
                ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                : paymentReturnBanner.status === 'failed'
                ? 'bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-500/30 text-red-800 dark:text-red-300'
                : 'bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-300'
            }`}
          >
            <div className="flex items-center gap-2">
              {paymentReturnBanner.status === 'paid' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{paymentReturnBanner.message}</span>
            </div>
            <div className="flex items-center gap-2">
              {paymentReturnBanner.kind === 'order' && (
                <button
                  type="button"
                  onClick={() => handleNavigate('/my_orders')}
                  className="px-3 py-1.5 rounded-xl bg-[#FF6B00] text-white text-[11px] font-bold cursor-pointer"
                >
                  عرض طلباتي
                </button>
              )}
              <button
                type="button"
                onClick={() => setPaymentReturnBanner(null)}
                className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                aria-label="Dismiss payment banner"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. Main View Router */}
      <main className="flex-1 w-full max-w-full overflow-x-hidden">
        <OfflineBanner />
        <RouteErrorBoundary>
          <Suspense fallback={<RouteFallback />}>
            {isOwnerRoute && (
              <OwnerDashboard onNavigate={handleNavigate} />
            )}

            {isStoreOfflineMode && (
              <section className="min-h-[60vh] flex items-center justify-center px-4 py-16">
                <div className="max-w-lg w-full rounded-3xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#23232C] p-8 sm:p-10 text-center space-y-4 shadow-sm">
                  <img
                    src={siteSettings.logoUrl?.trim() || '/assets/images/niapolor-emblem.webp'}
                    alt={siteSettings.storeName || 'NIAPOLOR'}
                    className="w-14 h-14 mx-auto object-contain"
                  />
                  <span className="inline-block text-[10px] font-black uppercase tracking-[0.2em] text-[#FF6B00]">
                    {siteSettings.storeStatus === 'closed'
                      ? language === 'fr'
                        ? 'BOUTIQUE FERMÉE'
                        : language === 'en'
                        ? 'STORE CLOSED'
                        : 'المتجر مغلق مؤقتاً'
                      : language === 'fr'
                      ? 'MAINTENANCE'
                      : language === 'en'
                      ? 'MAINTENANCE MODE'
                      : 'وضع الصيانة'}
                  </span>
                  <h1 className="text-xl sm:text-2xl font-extrabold text-[#111113] dark:text-[#F7F6F3]">
                    {siteSettings.storeName || 'NIAPOLOR'}
                  </h1>
                  <p className="text-xs sm:text-sm text-[#6B665F] dark:text-[#A19E97] leading-relaxed">
                    {offlineMessage}
                  </p>
                </div>
              </section>
            )}

            {!isOwnerRoute && !isStoreOfflineMode && (
              <>
                {(currentView === 'store' || currentView === '/') && <StorefrontView />}
                {currentView === 'categories' && <AllCategoriesView />}
                {currentView === 'exclusive-offers' && <ProductCollectionView section="exclusive-offers" />}
                {currentView === 'best-sellers' && <ProductCollectionView section="best-sellers" />}
                {currentView === 'suggested' && <ProductCollectionView section="suggested" />}
                {currentView === 'promise' && <PromiseView />}
                {currentView === 'companies' && <CompaniesView />}
                {currentView === 'my_orders' && <OrderTrackingView />}
                {(currentView === 'account' || currentView === 'wishlist') && <CustomerPortal />}
                {currentView === 'contact' && <ContactView />}
                {currentView === 'about' && <AboutView />}
                {currentView === 'shipping' && <ShippingView />}
                {currentView === 'returns' && <ReturnsView />}
                {currentView === 'faq' && <FaqView />}
                {currentView === 'privacy' && <PrivacyView />}
                {currentView === 'terms' && <TermsView />}
                {currentView === 'legal' && <LegalNoticeView />}
                {currentView === 'seller_terms' && <SellerTermsView />}
                {currentView === 'seller' && <SellerPortalView />}
                {currentView === 'verify_invoice' && <InvoiceVerificationView />}
              </>
            )}
          </Suspense>
        </RouteErrorBoundary>
      </main>

      {/* 3. Global Drawers & Modals */}
      <ProductDetailModal />
      <CartDrawer onOpenCheckout={() => setIsCheckoutOpen(true)} />
      <RouteErrorBoundary key={`${isCheckoutOpen}-${isSupportModalOpen}`}>
        <Suspense fallback={null}>
          {isCheckoutOpen && (
            <CheckoutModal isOpen={isCheckoutOpen} onClose={() => setIsCheckoutOpen(false)} />
          )}
          {isSupportModalOpen && <SupportEchoxModal />}
        </Suspense>
      </RouteErrorBoundary>
      <OwnerSecurityRoom
        vaultOpenNonce={vaultOpenNonce}
        onUnlockSuccess={() => handleNavigate('/owner/dashboard')}
        onNavigate={handleNavigate}
        hideFloatingBar={isOwnerRoute}
      />

      {/* 4. Floating Communication Buttons */}
      <FloatingActions />

      {/* 5. Footer */}
      <Footer />

      {/* 6. Google Play Fixed Bottom Navigation Bar */}
      {!isOwnerRoute && showMobileBottomNav && <BottomNavigation onOpenVault={requestOpenVault} />}

      {/* 7. Explicit Cookie & Storage Consent Banner */}
      {!isOwnerRoute && <CookieConsentBanner />}
    </div>
  );
};

export default function App() {
  return (
    <StoreProvider>
      <AppContent />
    </StoreProvider>
  );
}
