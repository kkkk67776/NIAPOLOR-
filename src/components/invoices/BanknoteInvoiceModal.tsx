import React, { useEffect, useState } from 'react';
import {
  Printer,
  X,
  ShieldCheck,
  ExternalLink,
  RefreshCw,
  AlertCircle,
  History,
} from 'lucide-react';
import { fetchAuthorizedInvoice } from '../../lib/invoiceApi';
import type { AuthorizedInvoiceBundle, Language, SiteSettings } from '../../types';
import {
  BanknoteInvoiceDocument,
  type SellerSettlementSection,
} from './BanknoteInvoiceDocument';
import { PaperLayoutControls, useAdaptiveInvoiceLayout } from './PaperLayoutControls';

interface BanknoteInvoiceModalProps {
  orderIdOrTracking: string;
  trackingToken?: string;
  initialLanguage: Language;
  siteSettings?: SiteSettings;
  sellerSettlement?: SellerSettlementSection;
  onClose: () => void;
  onOpenVerificationPage?: (invoiceNumber: string, payloadHashPrefix: string) => void;
}

export const BanknoteInvoiceModal: React.FC<BanknoteInvoiceModalProps> = ({
  orderIdOrTracking,
  trackingToken,
  initialLanguage,
  siteSettings,
  sellerSettlement,
  onClose,
  onOpenVerificationPage,
}) => {
  const [docLang, setDocLang] = useState<Language>(initialLanguage);
  const [bundle, setBundle] = useState<AuthorizedInvoiceBundle | null>(null);
  const [selectedVersion, setSelectedVersion] = useState<number | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');

  const loadBundle = async () => {
    setLoading(true);
    setError('');
    const res = await fetchAuthorizedInvoice(orderIdOrTracking, trackingToken);
    if (!res.ok || !res.invoiceBundle) {
      setError(res.error || 'تعذر تحميل الفاتورة المختومة.');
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
  }, [orderIdOrTracking, trackingToken]);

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
    hasSellerSettlement: Boolean(sellerSettlement && sellerSettlement.mode === 'seller_settlement'),
    hasAlertBanner: Boolean(activeRecord && (!activeRecord.isActive || isVoid)),
  });

  const copy = {
    ar: {
      title: 'الفاتورة الرقمية الأصلية (NIAPOLOR Protected)',
      printBtn: `طباعة / PDF (${plan.shortLabel})`,
      verifyBtn: 'فتح صفحة التحقق من الأصالة',
      versionsLabel: 'سجل الإصدارات',
      retry: 'إعادة المحاولة',
      loading: 'جارٍ تجهيز الوثيقة الأصلية ورمز التحقق...',
      close: 'إغلاق',
    },
    fr: {
      title: 'Facture Numérique Authentique (NIAPOLOR Protected)',
      printBtn: `Imprimer / PDF (${plan.shortLabel})`,
      verifyBtn: 'Vérifier l’authenticité',
      versionsLabel: 'Historique versions',
      retry: 'Réessayer',
      loading: 'Préparation du document officiel et du QR code...',
      close: 'Fermer',
    },
    en: {
      title: 'Authentic Cryptographic Invoice (NIAPOLOR Protected)',
      printBtn: `Print / PDF (${plan.shortLabel})`,
      verifyBtn: 'Open Public Verification',
      versionsLabel: 'Version Chain',
      retry: 'Retry',
      loading: 'Preparing official verifiable invoice...',
      close: 'Close',
    },
  }[docLang];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-start justify-center p-2 sm:p-5 overflow-y-auto"
      dir={docLang === 'ar' ? 'rtl' : 'ltr'}
      onClick={onClose}
    >
      <div
        className={`w-full ${
          plan.widthMm > 240 ? 'max-w-6xl' : 'max-w-4xl'
        } bg-white dark:bg-[#131317] rounded-3xl border border-[#E6E2D8] dark:border-[#262630] shadow-2xl overflow-hidden my-3 transition-[max-width] duration-200`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Control Toolbar (Hidden on Print) */}
        <div className="niapolor-no-print px-4 sm:px-6 py-3.5 bg-[#FAF9F7] dark:bg-[#18181F] border-b border-[#E6E2D8] dark:border-[#262630] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-xs font-black text-[#111113] dark:text-[#F7F6F3]">
              <ShieldCheck className="w-4 h-4 text-[#FF6B00]" />
              <span>{copy.title}</span>
            </span>

            {/* Language Selector for Invoice Output */}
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
                    if (onOpenVerificationPage) {
                      onOpenVerificationPage(
                        activeRecord.invoiceNumber,
                        activeRecord.payloadHash.slice(0, 16)
                      );
                    } else {
                      window.history.pushState({}, '', verifyPath);
                      window.dispatchEvent(new PopStateEvent('popstate'));
                    }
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

        {/* Chained Version Selector (if order has v1, v2, ... history) */}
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
          )}
        </div>
      </div>
    </div>
  );
};
