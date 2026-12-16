import React, { useEffect, useState } from 'react';
import {
  Printer,
  X,
  FileText,
  Receipt,
  ShieldCheck,
  ExternalLink,
  RefreshCw,
  AlertCircle,
  History,
} from 'lucide-react';
import { fetchAuthorizedInvoice } from '../../lib/invoiceApi';
import {
  BanknoteInvoiceDocument,
  type SellerSettlementSection,
} from '../invoices/BanknoteInvoiceDocument';
import {
  PaperLayoutControls,
  useAdaptiveInvoiceLayout,
} from '../invoices/PaperLayoutControls';
import type {
  AuthorizedInvoiceBundle,
  Language,
  SellerAccountPublic,
  SellerScopedOrder,
  SiteSettings,
} from '../../types';

interface SellerInvoiceModalProps {
  order: SellerScopedOrder;
  seller: SellerAccountPublic;
  currency: string;
  language: Language;
  siteSettings?: SiteSettings;
  initialMode?: 'customer_invoice' | 'seller_settlement';
  onClose: () => void;
}

export const SellerInvoiceModal: React.FC<SellerInvoiceModalProps> = ({
  order,
  seller,
  language,
  siteSettings,
  initialMode = 'customer_invoice',
  onClose,
}) => {
  const [mode, setMode] = useState<'customer_invoice' | 'seller_settlement'>(initialMode);
  const [docLang, setDocLang] = useState<Language>(language);
  const [bundle, setBundle] = useState<AuthorizedInvoiceBundle | null>(null);
  const [selectedVersion, setSelectedVersion] = useState<number | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');
  const isRtl = docLang === 'ar';

  const loadBundle = async () => {
    setLoading(true);
    setError('');
    const res = await fetchAuthorizedInvoice(order.id);
    if (!res.ok || !res.invoiceBundle) {
      setError(res.error || 'تعذر تحميل الفاتورة المختومة للطلب.');
      setLoading(false);
      return;
    }
    setBundle(res.invoiceBundle);
    setSelectedVersion(res.invoiceBundle.activeInvoice.version);
    setLoading(false);
  };

  useEffect(() => {
    void loadBundle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.id]);

  const activeRecord =
    bundle && selectedVersion !== null
      ? bundle.versions.find((v) => v.version === selectedVersion) || bundle.activeInvoice
      : bundle?.activeInvoice;

  const isVoid = Boolean(
    activeRecord &&
      (activeRecord.payload.documentKind === 'cancellation_notice' ||
        activeRecord.payload.orderStatus === 'cancelled' ||
        activeRecord.payload.orderStatus === 'returned' ||
        activeRecord.payload.paymentStatus === 'Cancelled' ||
        activeRecord.payload.paymentStatus === 'Refunded')
  );

  const {
    prefs,
    setPrefs,
    plan,
    pageCount,
    stageRef,
    innerRef,
    activeScale,
    rawFitScale,
    innerHeightPx,
    fitToScreen,
    setFitToScreen,
    triggerAdaptivePrint,
  } = useAdaptiveInvoiceLayout({
    items: activeRecord?.payload.items,
    hasSellerSettlement: mode === 'seller_settlement',
    hasAlertBanner: Boolean(activeRecord && (!activeRecord.isActive || isVoid)),
  });

  const sellerSettlement: SellerSettlementSection = {
    vendorId: seller.vendorId,
    storeName: seller.storeName,
    ownerName: seller.ownerName,
    phone: seller.phone,
    governorate: seller.governorate,
    address: seller.address,
    subOrderId: order.subOrderId,
    commissionRate: order.commissionRate,
    sellerGrossTotal: order.sellerGrossTotal,
    commissionAmount: order.commissionAmount,
    netVendorAmount: order.netVendorAmount,
    payoutStatus: order.payoutStatus,
    mode,
  };

  const copy = {
    ar: {
      customerTab: 'فاتورة العميل المختومة (QR)',
      settlementTab: 'كشف مستحقات البائع (غير ضريبي)',
      printBtn: `طباعة / PDF (${plan.shortLabel})`,
      verifyBtn: 'فتح صفحة التحقق',
      versionsLabel: 'سجل الإصدارات',
      loading: 'جارٍ جلب الوثيقة المختومة وتوليد رمز QR...',
      retry: 'إعادة المحاولة',
      close: 'إغلاق',
    },
    fr: {
      customerTab: 'Facture Client Certifiée (QR)',
      settlementTab: 'Relevé Vendeur (Non fiscal)',
      printBtn: `Imprimer / PDF (${plan.shortLabel})`,
      verifyBtn: 'Vérifier l’authenticité',
      versionsLabel: 'Historique versions',
      loading: 'Chargement du document officiel...',
      retry: 'Réessayer',
      close: 'Fermer',
    },
    en: {
      customerTab: 'Certified Customer Invoice (QR)',
      settlementTab: 'Seller Settlement Statement (Non-Tax)',
      printBtn: `Print / PDF (${plan.shortLabel})`,
      verifyBtn: 'Verify Authenticity',
      versionsLabel: 'Version Chain',
      loading: 'Loading official verifiable document...',
      retry: 'Retry',
      close: 'Close',
    },
  }[docLang];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-start justify-center p-2 sm:p-5 overflow-y-auto"
      dir={isRtl ? 'rtl' : 'ltr'}
      onClick={onClose}
    >
      <div
        className={`w-full ${
          plan.widthMm > 240 ? 'max-w-6xl' : 'max-w-4xl'
        } bg-white dark:bg-[#131317] rounded-3xl border border-[#E6E2D8] dark:border-[#262630] shadow-2xl overflow-hidden my-4 transition-[max-width] duration-200`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Action Bar (Hidden in Print) */}
        <div className="niapolor-no-print px-4 sm:px-6 py-3.5 bg-[#FAF9F7] dark:bg-[#18181F] border-b border-[#E6E2D8] dark:border-[#262630] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setMode('customer_invoice')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                mode === 'customer_invoice'
                  ? 'bg-[#FF6B00] text-white'
                  : 'bg-white dark:bg-[#131317] text-[#5A5854] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#2B2B35]'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              <span>{copy.customerTab}</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('seller_settlement')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                mode === 'seller_settlement'
                  ? 'bg-[#111113] dark:bg-[#F7F6F3] text-white dark:text-[#111113]'
                  : 'bg-white dark:bg-[#131317] text-[#5A5854] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#2B2B35]'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{copy.settlementTab}</span>
            </button>

            <div className="inline-flex rounded-xl border border-[#E6E2D8] dark:border-[#2B2B35] overflow-hidden bg-white dark:bg-[#131317]">
              {(['ar', 'fr', 'en'] as Language[]).map((langOpt) => (
                <button
                  key={langOpt}
                  type="button"
                  onClick={() => setDocLang(langOpt)}
                  className={`px-2.5 py-1 text-[11px] font-black uppercase cursor-pointer transition-colors ${
                    docLang === langOpt
                      ? 'bg-[#111113] text-white dark:bg-[#FF6B00]'
                      : 'text-[#5A5854] dark:text-[#B5B0A8] hover:text-[#111113] dark:hover:text-white'
                  }`}
                >
                  {langOpt}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {activeRecord && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const verifyPath = `/verify-invoice/${encodeURIComponent(
                      activeRecord.invoiceNumber
                    )}?h=${encodeURIComponent(activeRecord.payloadHash.slice(0, 16))}`;
                    window.history.pushState({}, '', verifyPath);
                    window.dispatchEvent(new PopStateEvent('popstate'));
                    onClose();
                  }}
                  className="px-3 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2B2B35] bg-white dark:bg-[#131317] text-[#111113] dark:text-[#F7F6F3] text-xs font-bold flex items-center gap-1.5 cursor-pointer hover:border-[#FF6B00]"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#FF6B00]" />
                  <span>{copy.verifyBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={triggerAdaptivePrint}
                  className="px-4 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Printer className="w-4 h-4" />
                  <span>{copy.printBtn}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={copy.close}
              className="p-2 rounded-xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#2B2B35] text-[#5A5854] dark:text-[#B5B0A8] hover:text-[#111113] dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Adaptive Paper Selector Bar */}
        <PaperLayoutControls
          language={docLang}
          prefs={prefs}
          plan={plan}
          pageCount={pageCount}
          rawFitScale={rawFitScale}
          fitToScreen={fitToScreen}
          onChangePrefs={setPrefs}
          onToggleFit={() => setFitToScreen((prev) => !prev)}
        />

        {/* Version History Bar */}
        {bundle && bundle.versions.length > 1 && (
          <div className="niapolor-no-print px-4 sm:px-6 py-2.5 bg-[#F5F2EA] dark:bg-[#14141A] border-b border-[#E6E2D8] dark:border-[#262630] flex flex-wrap items-center gap-2 text-[11px]">
            <span className="font-bold text-[#6E675C] dark:text-[#A19E97] inline-flex items-center gap-1">
              <History className="w-3.5 h-3.5" />
              <span>{copy.versionsLabel}:</span>
            </span>
            {bundle.versions.map((ver) => (
              <button
                key={ver.id}
                type="button"
                onClick={() => setSelectedVersion(ver.version)}
                className={`px-2.5 py-1 rounded-lg font-mono font-bold cursor-pointer border transition-colors ${
                  activeRecord?.version === ver.version
                    ? 'bg-[#111113] text-white border-[#111113] dark:bg-[#FF6B00] dark:border-[#FF6B00]'
                    : 'bg-white dark:bg-[#1D1D24] text-[#5A5854] dark:text-[#B5B0A8] border-[#D8CEB8] dark:border-[#2B2B35]'
                }`}
              >
                v{ver.version} · {ver.serialNumber} {ver.isActive ? '✓' : ''}
              </button>
            ))}
          </div>
        )}

        {/* Preview Stage Body */}
        <div ref={stageRef} className="p-3 sm:p-6 bg-[#F1F3F5] dark:bg-[#0B0B0D]">
          {loading && (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-xs font-bold text-[#5A5854] dark:text-[#B5B0A8]">
              <RefreshCw className="w-6 h-6 animate-spin text-[#FF6B00]" />
              <span>{copy.loading}</span>
            </div>
          )}

          {!loading && error && (
            <div className="py-12 px-4 text-center space-y-3">
              <AlertCircle className="w-8 h-8 text-red-500 mx-auto" />
              <p className="text-xs font-bold text-red-700 dark:text-red-300">{error}</p>
              <button
                type="button"
                onClick={() => void loadBundle()}
                className="px-4 py-2 rounded-xl bg-[#FF6B00] text-white text-xs font-bold cursor-pointer"
              >
                {copy.retry}
              </button>
            </div>
          )}

          {!loading && !error && bundle && activeRecord && (
            <div className="space-y-3">
              <div className="niapolor-no-print px-3 py-2 rounded-xl bg-[#FAF9F7] dark:bg-[#18181F] border border-[#E6E2D8] dark:border-[#262630] flex items-center gap-2 text-[11px] font-bold text-[#5A5854] dark:text-[#B5B0A8]">
                <ShieldCheck className="w-4 h-4 text-[#FF6B00] shrink-0" />
                <span>
                  {activeRecord.invoiceNumber} · {activeRecord.serialNumber}
                </span>
              </div>

              <div
                className={`niapolor-screen-fit-stage ${
                  fitToScreen && rawFitScale < 0.999
                    ? 'overflow-hidden flex justify-center'
                    : 'overflow-x-auto w-full'
                }`}
                style={
                  fitToScreen && rawFitScale < 0.999 && innerHeightPx > 0
                    ? { height: `${Math.ceil(innerHeightPx * activeScale) + 6}px` }
                    : undefined
                }
              >
                <div
                  ref={innerRef}
                  className="niapolor-screen-fit-inner mx-auto shrink-0"
                  style={{
                    width: `${plan.previewWidthPx}px`,
                    maxWidth: fitToScreen && rawFitScale >= 0.999 ? '100%' : undefined,
                    transform:
                      fitToScreen && activeScale < 0.999
                        ? `scale(${activeScale})`
                        : undefined,
                    transformOrigin: 'top center',
                  }}
                >
                  <BanknoteInvoiceDocument
                    bundle={bundle}
                    record={activeRecord}
                    language={docLang}
                    siteSettings={siteSettings}
                    sellerSettlement={sellerSettlement}
                    layoutPlan={plan}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
