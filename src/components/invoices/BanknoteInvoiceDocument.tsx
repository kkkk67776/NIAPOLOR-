import React, { useEffect, useMemo, useState } from 'react';
import { ShieldCheck, AlertTriangle, Lock } from 'lucide-react';
import { getGovernorateName } from '../../data/governorates';
import { formatCurrency } from '../../lib/currency';
import { buildInvoiceQrDataUrl, buildPublicVerifyUrl } from '../../lib/invoiceApi';
import {
  paginateInvoiceItems,
  resolveInvoiceLayoutPlan,
  type InvoiceLayoutPlan,
} from '../../lib/invoiceLayoutEngine';
import type {
  AuthorizedInvoiceBundle,
  InvoiceDocumentKind,
  Language,
  SignedInvoiceRecord,
  SiteSettings,
} from '../../types';

export interface SellerSettlementSection {
  vendorId: string;
  storeName: string;
  ownerName: string;
  phone: string;
  governorate: string;
  address?: string;
  subOrderId: string;
  commissionRate: number;
  sellerGrossTotal: number;
  commissionAmount: number;
  netVendorAmount: number;
  payoutStatus: 'pending' | 'eligible' | 'settled' | 'reversed';
  mode: 'customer_invoice' | 'seller_settlement';
}

interface BanknoteInvoiceDocumentProps {
  bundle: AuthorizedInvoiceBundle;
  record?: SignedInvoiceRecord;
  language: Language;
  siteSettings?: SiteSettings;
  sellerSettlement?: SellerSettlementSection;
  layoutPlan?: InvoiceLayoutPlan;
  id?: string;
}

const DOC_KIND_LABELS: Record<InvoiceDocumentKind, Record<Language, string>> = {
  proforma_order: {
    ar: 'بيان طلب مبدئي (غير مسدد بعد)',
    fr: 'Bon de Commande Proforma (Non acquitté)',
    en: 'Proforma Order Statement (Unpaid)',
  },
  confirmed_invoice: {
    ar: 'فاتورة إلكترونية رسمية',
    fr: 'Facture Électronique Officielle',
    en: 'Official Electronic Invoice',
  },
  delivery_in_progress: {
    ar: 'فاتورة شحن وتسليم جارية',
    fr: 'Facture & Bordereau de Livraison',
    en: 'Delivery & Dispatch Invoice',
  },
  final_receipt: {
    ar: 'فاتورة ووصل خلاص نهائي',
    fr: 'Facture Acquittée & Reçu Final',
    en: 'Final Paid Invoice & Receipt',
  },
  cancellation_notice: {
    ar: 'إشعار إلغاء / إرجاع مالي (ملغاة)',
    fr: 'Avis d’Annulation / Avoir (Annulée)',
    en: 'Cancellation / Credit Notice (VOID)',
  },
};

const ORDER_STATUS_LABELS: Record<string, Record<Language, string>> = {
  new: { ar: 'جديد', fr: 'Nouvelle', en: 'New' },
  under_confirmation: { ar: 'قيد التأكيد', fr: 'En confirmation', en: 'Confirming' },
  confirmed: { ar: 'مؤكد', fr: 'Confirmée', en: 'Confirmed' },
  preparing: { ar: 'قيد التجهيز', fr: 'En préparation', en: 'Preparing' },
  ready_to_ship: { ar: 'جاهز للشحن', fr: 'Prête à expédier', en: 'Ready to Ship' },
  shipped: { ar: 'تم الشحن', fr: 'Expédiée', en: 'Shipped' },
  out_for_delivery: { ar: 'خرج للتوصيل', fr: 'En cours de livraison', en: 'Out for Delivery' },
  delivered: { ar: 'تم التسليم', fr: 'Livrée', en: 'Delivered' },
  completed: { ar: 'مكتمل', fr: 'Terminée', en: 'Completed' },
  cancelled: { ar: 'ملغى', fr: 'Annulée', en: 'Cancelled' },
  returned: { ar: 'مرتجع', fr: 'Retournée', en: 'Returned' },
};

const PAYMENT_STATUS_LABELS: Record<string, Record<Language, string>> = {
  Paid: { ar: 'مدفوع ومؤكد', fr: 'Payé & Confirmé', en: 'Paid & Confirmed' },
  paid: { ar: 'مدفوع ومؤكد', fr: 'Payé & Confirmé', en: 'Paid & Confirmed' },
  'Cash on Delivery': {
    ar: 'الدفع عند الاستلام',
    fr: 'Paiement à la livraison',
    en: 'Cash on Delivery',
  },
  'Pending Payment': { ar: 'بانتظار الدفع', fr: 'En attente de paiement', en: 'Pending Payment' },
  'Awaiting Bank Transfer': {
    ar: 'بانتظار التحويل البنكي / CCP',
    fr: 'Attente virement bancaire / CCP',
    en: 'Awaiting Bank / CCP Transfer',
  },
  'Payment Verification': {
    ar: 'قيد التحقق من الدفع',
    fr: 'Vérification du paiement',
    en: 'Verifying Payment',
  },
  'Payment Failed': { ar: 'تعذر الدفع', fr: 'Paiement échoué', en: 'Payment Failed' },
  Cancelled: { ar: 'ملغى', fr: 'Annulé', en: 'Cancelled' },
  Refunded: { ar: 'مسترجع', fr: 'Remboursé', en: 'Refunded' },
};

const PAYMENT_METHOD_LABELS: Record<string, Record<Language, string>> = {
  cod: { ar: 'الدفع عند الاستلام (COD)', fr: 'Paiement à la livraison', en: 'Cash on Delivery' },
  poste_ccp: {
    ar: 'البريد التونسي / CCP',
    fr: 'Poste Tunisienne / CCP',
    en: 'Poste Tunisienne / CCP',
  },
  bank_transfer: { ar: 'تحويل بنكي (RIB)', fr: 'Virement bancaire (RIB)', en: 'Bank Transfer (RIB)' },
  online_payment: { ar: 'دفع إلكتروني آمن', fr: 'Paiement en ligne', en: 'Online Payment' },
  konnect: { ar: 'دفع إلكتروني Konnect', fr: 'Paiement Konnect', en: 'Konnect Online' },
  flouci: { ar: 'دفع إلكتروني Flouci', fr: 'Paiement Flouci', en: 'Flouci Online' },
};

export const BanknoteInvoiceDocument: React.FC<BanknoteInvoiceDocumentProps> = ({
  bundle,
  record,
  language,
  siteSettings,
  sellerSettlement,
  layoutPlan,
  id = 'niapolor-printable-invoice',
}) => {
  const active = record || bundle.activeInvoice;
  const payload = active.payload;
  const isRtl = language === 'ar';
  const currency = payload.currency || 'TND';
  const customLogo = siteSettings?.logoUrl?.trim();
  const emblemSrc =
    customLogo && !customLogo.endsWith('niapolor-emblem.webp')
      ? customLogo
      : '/assets/images/niapolor-emblem.png';

  const verifyUrl = buildPublicVerifyUrl(active.invoiceNumber, active.payloadHash);
  const displayVerifyUrl = `${
    typeof window !== 'undefined' ? window.location.origin : 'https://niapolor.pages.dev'
  }/verify-invoice/${encodeURIComponent(active.invoiceNumber)}`;
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const plan = useMemo(
    () => layoutPlan || resolveInvoiceLayoutPlan({ presetId: 'a4_portrait' }),
    [layoutPlan]
  );

  useEffect(() => {
    let mounted = true;
    void buildInvoiceQrDataUrl(verifyUrl).then((url) => {
      if (mounted && url) setQrDataUrl(url);
    });
    return () => {
      mounted = false;
    };
  }, [verifyUrl]);

  const copy = {
    ar: {
      issuerLabel: 'منصة NIAPOLOR للتجارة الإلكترونية — تونس',
      invoiceNoLabel: 'رقم الفاتورة',
      serialLabel: 'الرقم التسلسلي',
      orderNoLabel: 'رقم التتبع',
      issuedAtLabel: 'تاريخ الإصدار',
      docKindLabel: 'نوع الوثيقة',
      orderStatusLabel: 'حالة الطلب',
      paymentStatusLabel: 'حالة الدفع',
      paymentMethodLabel: 'طريقة الدفع',
      carrierLabel: 'شركة التوصيل',
      issuerSection: 'بيانات المنصة والبائع',
      customerSection: 'بيانات العميل والتوصيل',
      logisticsSection: 'تفاصيل الشحن والدفع',
      maskedNotice: 'حماية خصوصية',
      productCol: 'المنتج والوصف',
      skuCol: 'SKU',
      qtyCol: 'الكمية',
      unitCol: 'سعر الوحدة',
      totalCol: 'الإجمالي',
      subtotal: 'المجموع الفرعي',
      discount: 'الخصم',
      tax: 'الضريبة / TVA',
      shipping: 'مصاريف التوصيل',
      totalAmount: 'المجموع النهائي',
      amountPaid: 'المبلغ المدفوع',
      amountDue: 'المبلغ المتبقي',
      voidAmountNote: 'فاتورة ملغاة',
      sealTitle: 'ختم الأصالة',
      voidTitle: 'فاتورة ملغاة — VOID',
      verifiableBadge: 'وثيقة أصلية قابلة للتحقق',
      officialSerialLabel: 'الرقم التسلسلي',
      verifyPortalLabel: 'رابط التحقق الرسمي',
      verifyHint:
        'امسح رمز QR أو افتح رابط التحقق الرسمي لـ NIAPOLOR للتأكد من أصالة الفاتورة وسلامة بياناتها.',
      supersededBanner: `ملاحظة: الإصدار (v${active.version}) مستبدل بنسخة أحدث (${active.supersededByInvoiceNumber || ''}).`,
      voidBanner:
        'إشعار رسمي: تم إلغاء هذه الفاتورة أو إرجاع الطلب المرتبط بها — تبقى التفاصيل محفوظة للسجل المحاسبي.',
      sellerSettlementHeading: 'كشف مستحقات البائع الداخلي (غير ضريبي)',
      sellerNotice:
        'كشف عمولات ومستحقات داخلي خاص ببوابة البائع في NIAPOLOR.',
      sellerGross: 'إجمالي منتجات البائع',
      sellerComm: 'عمولة المنصة',
      sellerNet: 'صافي مستحقات البائع',
      payoutStatus: 'حالة الصرف',
      continuationNote: 'تابع جدول المنتجات',
      pageWord: 'صفحة',
      ofWord: 'من',
      payoutLabels: {
        pending: 'معلّق',
        eligible: 'مؤهل للصرف',
        settled: 'تمت التسوية',
        reversed: 'ملغى / معكوس',
      },
    },
    fr: {
      issuerLabel: 'Plateforme E-Commerce NIAPOLOR — Tunisie',
      invoiceNoLabel: 'N° Facture',
      serialLabel: 'N° de Série',
      orderNoLabel: 'Suivi commande',
      issuedAtLabel: 'Date d’émission',
      docKindLabel: 'Type document',
      orderStatusLabel: 'Statut commande',
      paymentStatusLabel: 'Statut paiement',
      paymentMethodLabel: 'Méthode paiement',
      carrierLabel: 'Transporteur',
      issuerSection: 'Émetteur & Vendeur',
      customerSection: 'Client & Livraison',
      logisticsSection: 'Expédition & Paiement',
      maskedNotice: 'Données protégées',
      productCol: 'Produit & Description',
      skuCol: 'SKU',
      qtyCol: 'Qté',
      unitCol: 'Prix unit.',
      totalCol: 'Total',
      subtotal: 'Sous-total',
      discount: 'Remise',
      tax: 'TVA / Taxes',
      shipping: 'Frais de livraison',
      totalAmount: 'Total Général',
      amountPaid: 'Montant payé',
      amountDue: 'Reste à payer',
      voidAmountNote: 'Facture annulée',
      sealTitle: 'Sceau d’authenticité',
      voidTitle: 'ANNULÉE — VOID',
      verifiableBadge: 'وثيقة أصلية قابلة للتحقق · Document original vérifiable',
      officialSerialLabel: 'N° de Série',
      verifyPortalLabel: 'Lien officiel de vérification',
      verifyHint:
        'Scannez le code QR ou ouvrez le portail officiel NIAPOLOR pour vérifier l’authenticité de ce document.',
      supersededBanner: `Note : la version v${active.version} a été remplacée par (${active.supersededByInvoiceNumber || ''}).`,
      voidBanner:
        'Avis officiel : facture annulée ou commande retournée — montants conservés pour archive.',
      sellerSettlementHeading: 'Relevé Vendeur Interne (Non fiscal)',
      sellerNotice:
        'Relevé interne de commission et revenu net vendeur NIAPOLOR.',
      sellerGross: 'Total brut vendeur',
      sellerComm: 'Commission plateforme',
      sellerNet: 'Revenu net vendeur',
      payoutStatus: 'Statut versement',
      continuationNote: 'Suite des articles',
      pageWord: 'Page',
      ofWord: 'sur',
      payoutLabels: {
        pending: 'En attente',
        eligible: 'Éligible',
        settled: 'Réglé',
        reversed: 'Annulé',
      },
    },
    en: {
      issuerLabel: 'NIAPOLOR E-Commerce Marketplace — Tunisia',
      invoiceNoLabel: 'Invoice No.',
      serialLabel: 'Serial No.',
      orderNoLabel: 'Tracking Ref.',
      issuedAtLabel: 'Issued Date',
      docKindLabel: 'Document Type',
      orderStatusLabel: 'Order Status',
      paymentStatusLabel: 'Payment Status',
      paymentMethodLabel: 'Payment Method',
      carrierLabel: 'Delivery Carrier',
      issuerSection: 'Issuer & Seller',
      customerSection: 'Customer & Delivery',
      logisticsSection: 'Shipping & Payment',
      maskedNotice: 'Privacy protected',
      productCol: 'Product & Description',
      skuCol: 'SKU',
      qtyCol: 'Qty',
      unitCol: 'Unit Price',
      totalCol: 'Total',
      subtotal: 'Subtotal',
      discount: 'Discount',
      tax: 'Tax / VAT',
      shipping: 'Shipping Fee',
      totalAmount: 'Grand Total',
      amountPaid: 'Amount Paid',
      amountDue: 'Remaining Balance',
      voidAmountNote: 'Voided Invoice',
      sealTitle: 'Authenticity Seal',
      voidTitle: 'VOID — CANCELLED',
      verifiableBadge: 'Verifiable Authentic Document · وثيقة أصلية قابلة للتحقق',
      officialSerialLabel: 'Serial No.',
      verifyPortalLabel: 'Official Verification Link',
      verifyHint:
        'Scan the QR code or open the official NIAPOLOR verification link to confirm authenticity.',
      supersededBanner: `Note: Version v${active.version} has been superseded by ${active.supersededByInvoiceNumber || ''}.`,
      voidBanner:
        'Official Notice: Invoice/order cancelled or returned — totals are retained for accounting records.',
      sellerSettlementHeading: 'Internal Seller Settlement (Non-Tax)',
      sellerNotice:
        'Internal commission and net payout statement for the NIAPOLOR Seller Portal.',
      sellerGross: 'Seller Gross Total',
      sellerComm: 'Platform Commission',
      sellerNet: 'Net Seller Payout',
      payoutStatus: 'Payout Status',
      continuationNote: 'Continuation of items',
      pageWord: 'Page',
      ofWord: 'of',
      payoutLabels: {
        pending: 'Pending',
        eligible: 'Eligible',
        settled: 'Settled',
        reversed: 'Reversed',
      },
    },
  }[language];

  const isVoid =
    payload.documentKind === 'cancellation_notice' ||
    payload.orderStatus === 'cancelled' ||
    payload.orderStatus === 'returned' ||
    payload.paymentStatus === 'Cancelled' ||
    payload.paymentStatus === 'Refunded';

  const dateText = new Date(payload.issuedAt).toLocaleString(
    language === 'fr' ? 'fr-TN' : language === 'en' ? 'en-GB' : 'ar-TN'
  );

  const docKindText = DOC_KIND_LABELS[payload.documentKind]?.[language] || payload.documentKind;
  const orderStatusText = ORDER_STATUS_LABELS[payload.orderStatus]?.[language] || payload.orderStatus;
  const paymentStatusText = PAYMENT_STATUS_LABELS[payload.paymentStatus]?.[language] || payload.paymentStatus;
  const paymentMethodText = PAYMENT_METHOD_LABELS[payload.paymentMethod]?.[language] || payload.paymentMethod;

  // Consistent financial breakdown (Amount Paid + Remaining Balance === Total unless voided)
  const totalMillimes = Number(payload.totalAmountMillimes ?? Math.round(payload.totalAmount * 1000));
  const dueMillimes = isVoid
    ? 0
    : payload.isPaid || payload.amountDueMillimes === 0
    ? 0
    : Math.max(0, Number(payload.amountDueMillimes ?? Math.round(payload.amountDue * 1000)));
  const paidMillimes = isVoid
    ? 0
    : Math.max(0, totalMillimes - dueMillimes);

  const paidAmount = paidMillimes / 1000;
  const remainingAmount = dueMillimes / 1000;

  const isThermal = plan.tier === 'thermal_narrow' || plan.tier === 'thermal_wide';
  const isThermalNarrow = plan.tier === 'thermal_narrow';
  const showSellerPanel = Boolean(sellerSettlement && sellerSettlement.mode === 'seller_settlement');

  const pages = useMemo(
    () =>
      paginateInvoiceItems(payload.items, plan, {
        hasSellerSettlement: showSellerPanel,
        hasAlertBanner: !active.isActive || isVoid,
      }),
    [payload.items, plan, showSellerPanel, active.isActive, isVoid]
  );

  const renderTotalsBox = () => (
    <div
      className="border border-[#E5E7EB] bg-[#F9FAFB]"
      style={{
        padding: isThermalNarrow ? '8px 9px' : '12px 14px',
        borderRadius: `${Math.max(6, plan.metrics.borderRadiusPx - 2)}px`,
        fontSize: `${plan.metrics.baseFontPx}px`,
      }}
    >
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[#4B5563] font-medium">{copy.subtotal}</span>
          <span className="font-mono font-semibold tabular-nums text-[#111113]" dir="ltr">
            {formatCurrency(payload.subtotal, currency, language)}
          </span>
        </div>

        {payload.discount > 0 && (
          <div className="flex items-center justify-between gap-2 text-emerald-700">
            <span className="font-medium">
              {copy.discount} {payload.couponCode ? `(${payload.couponCode})` : ''}
            </span>
            <span className="font-mono font-semibold tabular-nums" dir="ltr">
              -{formatCurrency(payload.discount, currency, language)}
            </span>
          </div>
        )}

        {payload.taxAmount > 0 && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#4B5563] font-medium">{copy.tax}</span>
            <span className="font-mono font-semibold tabular-nums text-[#111113]" dir="ltr">
              {formatCurrency(payload.taxAmount, currency, language)}
            </span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <span className="text-[#4B5563] font-medium">{copy.shipping}</span>
          <span className="font-mono font-semibold tabular-nums text-[#111113]" dir="ltr">
            {formatCurrency(payload.shippingFee, currency, language)}
          </span>
        </div>

        <div
          className="pt-2 mt-1 border-t border-[#D1D5DB] flex items-center justify-between gap-2 font-black text-[#111113]"
          style={{ fontSize: `${plan.metrics.headingFontPx}px` }}
        >
          <span>{copy.totalAmount}</span>
          <span className="font-mono tabular-nums" dir="ltr">
            {formatCurrency(payload.totalAmount, currency, language)}
          </span>
        </div>

        <div
          className="pt-1.5 border-t border-dashed border-[#E5E7EB] space-y-1"
          style={{ fontSize: `${plan.metrics.smallFontPx}px` }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#4B5563] font-medium">{copy.amountPaid}</span>
            <span
              className={`font-mono font-bold tabular-nums ${
                paidMillimes > 0 && !isVoid ? 'text-emerald-700' : 'text-[#374151]'
              }`}
              dir="ltr"
            >
              {formatCurrency(paidAmount, currency, language)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[#4B5563] font-medium">{copy.amountDue}</span>
            <span
              className={`font-mono font-bold tabular-nums ${
                isVoid
                  ? 'text-[#6B7280]'
                  : dueMillimes === 0
                  ? 'text-emerald-700'
                  : 'text-[#C2410C]'
              }`}
              dir="ltr"
            >
              {isVoid
                ? copy.voidAmountNote
                : formatCurrency(remainingAmount, currency, language)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="text-[#6B7280] font-medium">{copy.paymentStatusLabel}</span>
            <span
              className={`font-bold ${
                isVoid
                  ? 'text-red-700'
                  : dueMillimes === 0
                  ? 'text-emerald-700'
                  : 'text-[#C2410C]'
              }`}
            >
              {paymentStatusText}
            </span>
          </div>
        </div>
      </div>
    </div>
  );

  const renderOfficialSeal = (compactLayout = false) => {
    const badgeRingPx = Math.max(36, Math.round(plan.metrics.sealSizePx * 0.56));
    const emblemInsidePx = Math.round(badgeRingPx * 0.68);
    return (
      <div
        className={`border border-[#E5E7EB] bg-[#FAFAFA] flex ${
          compactLayout ? 'flex-col items-center text-center gap-2' : 'items-center gap-3'
        }`}
        style={{
          padding: isThermalNarrow ? '8px' : '10px 12px',
          borderRadius: `${Math.max(6, plan.metrics.borderRadiusPx - 2)}px`,
        }}
      >
        <div
          className={`relative shrink-0 rounded-full border flex items-center justify-center bg-transparent ${
            isVoid ? 'border-red-400' : 'border-[#FF6B00]/55'
          }`}
          style={{ width: `${badgeRingPx}px`, height: `${badgeRingPx}px` }}
        >
          <div
            className={`absolute inset-[3px] rounded-full border border-dashed ${
              isVoid ? 'border-red-300' : 'border-[#D1D5DB]'
            }`}
          />
          <img
            src={emblemSrc}
            alt="NIAPOLOR"
            className="object-contain bg-transparent"
            style={{ width: `${emblemInsidePx}px`, height: `${emblemInsidePx}px` }}
          />
        </div>

        <div className="space-y-0.5 min-w-0">
          <div className={`flex items-center gap-1 ${compactLayout ? 'justify-center' : ''}`}>
            <ShieldCheck
              className={`w-3.5 h-3.5 shrink-0 ${isVoid ? 'text-red-600' : 'text-[#FF6B00]'}`}
            />
            <p
              className="font-bold text-[#111113]"
              style={{ fontSize: `${plan.metrics.baseFontPx}px` }}
            >
              {isVoid ? copy.voidTitle : copy.sealTitle}
            </p>
          </div>
          <p
            className="font-mono font-bold text-[#374151] break-all"
            style={{ fontSize: `${plan.metrics.smallFontPx}px` }}
            dir="ltr"
          >
            {active.serialNumber}
          </p>
          <p
            className="text-[#6B7280] font-medium"
            style={{ fontSize: `${Math.max(7.25, plan.metrics.smallFontPx - 0.5)}px` }}
          >
            {copy.verifiableBadge}
          </p>
        </div>
      </div>
    );
  };

  const renderQrProofBlock = (stackedMode: boolean) => (
    <div
      className="border border-[#E5E7EB] bg-[#F9FAFB]"
      style={{
        padding: isThermalNarrow ? '8px' : '10px 13px',
        borderRadius: `${Math.max(6, plan.metrics.borderRadiusPx - 2)}px`,
      }}
    >
      <div
        className={
          stackedMode
            ? 'flex flex-col items-center text-center gap-2.5'
            : 'flex items-center gap-3.5'
        }
      >
        <div className="shrink-0 flex flex-col items-center justify-center bg-white p-2 rounded-lg border border-[#E5E7EB]">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`QR ${active.invoiceNumber}`}
              className="object-contain block"
              style={{
                width: `${plan.metrics.qrSizePx}px`,
                height: `${plan.metrics.qrSizePx}px`,
              }}
            />
          ) : (
            <div
              className="flex items-center justify-center font-mono text-[#6B7280]"
              style={{
                width: `${plan.metrics.qrSizePx}px`,
                height: `${plan.metrics.qrSizePx}px`,
                fontSize: `${plan.metrics.smallFontPx}px`,
              }}
            >
              QR...
            </div>
          )}
          <span
            className="mt-1 font-mono font-bold text-[#111113]"
            style={{ fontSize: `${Math.max(7.5, plan.metrics.smallFontPx - 0.5)}px` }}
            dir="ltr"
          >
            {active.invoiceNumber}
          </span>
        </div>

        <div
          className={`${stackedMode ? 'w-full text-center' : 'flex-1 text-start'} space-y-2 min-w-0`}
          style={{ fontSize: `${plan.metrics.smallFontPx}px` }}
        >
          <div
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-[#E5E7EB] text-[#111113] font-bold ${
              stackedMode ? 'mx-auto' : ''
            }`}
            style={{ fontSize: `${Math.max(8, plan.metrics.smallFontPx - 0.25)}px` }}
          >
            <img
              src={emblemSrc}
              alt=""
              className="w-4 h-4 object-contain bg-transparent shrink-0"
            />
            <Lock className="w-3 h-3 text-[#FF6B00] shrink-0" />
            <span>{copy.verifiableBadge}</span>
          </div>

          <div
            className={`pt-1.5 border-t border-[#E5E7EB] space-y-1 ${
              stackedMode ? 'text-center' : 'text-start'
            }`}
          >
            <div>
              <span className="text-[#6B7280] font-medium">{copy.officialSerialLabel}: </span>
              <strong className="font-mono font-bold text-[#111113] tracking-wide" dir="ltr">
                {active.serialNumber}
              </strong>
            </div>

            <p className="text-[#4B5563] leading-snug">{copy.verifyHint}</p>

            <div className="pt-0.5">
              <span className="text-[#6B7280] font-medium">{copy.verifyPortalLabel}: </span>
              <a
                href={verifyUrl}
                className="font-mono font-semibold text-[#FF6B00] underline decoration-[#FF6B00]/60 underline-offset-2 break-all"
                style={{ fontSize: `${Math.max(7.5, plan.metrics.smallFontPx - 0.5)}px` }}
                dir="ltr"
              >
                {displayVerifyUrl}
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  const renderSellerSettlementBox = () =>
    showSellerPanel && sellerSettlement ? (
      <div
        className="niapolor-print-avoid-break border border-[#FF6B00]/45 bg-[#FFF7ED] space-y-1.5"
        style={{
          padding: isThermalNarrow ? '8px' : '10px 12px',
          borderRadius: `${Math.max(6, plan.metrics.borderRadiusPx - 2)}px`,
          fontSize: `${plan.metrics.smallFontPx}px`,
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <h3 className="font-bold text-[#111113]">{copy.sellerSettlementHeading}</h3>
          <span className="font-mono font-bold text-[#C2410C]" dir="ltr">
            {sellerSettlement.subOrderId}
          </span>
        </div>
        <div className={`grid ${isThermal ? 'grid-cols-1' : 'grid-cols-3'} gap-2`}>
          <div className="p-2 rounded-lg bg-white border border-[#FED7AA]">
            <p className="text-[#6B7280]">{copy.sellerGross}</p>
            <p className="font-mono font-bold text-[#111113]" style={{ fontSize: `${plan.metrics.baseFontPx}px` }} dir="ltr">
              {formatCurrency(sellerSettlement.sellerGrossTotal, currency, language)}
            </p>
          </div>
          <div className="p-2 rounded-lg bg-white border border-[#FED7AA]">
            <p className="text-[#6B7280]">
              {copy.sellerComm} ({sellerSettlement.commissionRate}%)
            </p>
            <p
              className="font-mono font-bold text-red-700"
              style={{ fontSize: `${plan.metrics.baseFontPx}px` }}
              dir="ltr"
            >
              -{formatCurrency(sellerSettlement.commissionAmount, currency, language)}
            </p>
          </div>
          <div className="p-2 rounded-lg bg-white border border-emerald-200">
            <p className="text-[#6B7280]">{copy.sellerNet}</p>
            <p
              className="font-mono font-bold text-emerald-700"
              style={{ fontSize: `${plan.metrics.baseFontPx}px` }}
              dir="ltr"
            >
              {formatCurrency(sellerSettlement.netVendorAmount, currency, language)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <span>
            {copy.payoutStatus}:{' '}
            <strong className="text-[#C2410C]">{copy.payoutLabels[sellerSettlement.payoutStatus]}</strong>
          </span>
          <span className="text-[#9A3412]">{copy.sellerNotice}</span>
        </div>
      </div>
    ) : null;

  const renderItemsBlock = (pageItems: typeof payload.items, startIndex: number) => {
    if (pageItems.length === 0) return null;
    const mode = plan.topology.itemsDisplay;

    // 58mm narrow thermal: clean stacked item rows so ZERO text clips
    if (mode === 'stacked_cards') {
      return (
        <div className="space-y-1.5" style={{ fontSize: `${plan.metrics.tableFontPx}px` }}>
          <div className="px-2 py-1.5 bg-[#F3F4F6] text-[#111113] border border-[#E5E7EB] font-bold rounded-md flex items-center justify-between">
            <span>{copy.productCol}</span>
            <span>{copy.totalCol}</span>
          </div>
          {pageItems.map((item, idx) => {
            const title =
              item.productName?.[language] ||
              item.productName?.ar ||
              item.productName?.fr ||
              item.productName?.en ||
              item.productId;
            return (
              <div
                key={`${item.productId}-${startIndex + idx}`}
                className="niapolor-print-avoid-break p-1.5 rounded-md border border-[#E5E7EB] bg-white space-y-0.5"
              >
                <p className="font-bold text-[#111113] leading-snug">
                  <span className="font-mono text-[#6B7280] me-1">#{startIndex + idx + 1}</span>
                  {title}
                </p>
                <div className="flex items-center justify-between gap-2 text-[#4B5563] font-mono">
                  <span dir="ltr">
                    {item.quantity} × {formatCurrency(item.unitPrice, currency, language)}
                  </span>
                  <strong className="text-[#111113]" dir="ltr">
                    {formatCurrency(item.totalPrice, currency, language)}
                  </strong>
                </div>
                {(item.sku || item.companyName) && (
                  <p className="text-[#6B7280] font-mono" style={{ fontSize: `${plan.metrics.smallFontPx - 0.5}px` }}>
                    {[item.sku, item.companyName].filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      );
    }

    // 80mm / 110mm compact 3-column table
    if (mode === 'compact_3col') {
      return (
        <div className="border border-[#E5E7EB] rounded-lg overflow-hidden bg-white">
          <table
            className="w-full text-start border-collapse"
            style={{ fontSize: `${plan.metrics.tableFontPx}px` }}
          >
            <thead>
              <tr className="bg-[#F3F4F6] text-[#111113] border-b border-[#E5E7EB] font-bold">
                <th className="py-1.5 px-2 text-start">{copy.productCol}</th>
                <th className="py-1.5 px-1.5 text-center">{copy.qtyCol}</th>
                <th className="py-1.5 px-2 text-end">{copy.totalCol}</th>
              </tr>
            </thead>
            <tbody>
              {pageItems.map((item, idx) => {
                const title =
                  item.productName?.[language] ||
                  item.productName?.ar ||
                  item.productName?.fr ||
                  item.productName?.en ||
                  item.productId;
                return (
                  <tr
                    key={`${item.productId}-${startIndex + idx}`}
                    className="border-t border-[#E5E7EB] even:bg-[#FAFAFA]"
                  >
                    <td className="py-1.5 px-2 font-semibold text-[#111113]">
                      <div>
                        <span className="font-mono text-[#6B7280] me-1">#{startIndex + idx + 1}</span>
                        {title}
                      </div>
                      <div
                        className="font-mono font-normal text-[#6B7280]"
                        style={{ fontSize: `${Math.max(7, plan.metrics.smallFontPx - 0.75)}px` }}
                        dir="ltr"
                      >
                        {formatCurrency(item.unitPrice, currency, language)}
                        {item.sku ? ` · ${item.sku}` : ''}
                      </div>
                    </td>
                    <td className="py-1.5 px-1.5 text-center font-mono font-semibold">{item.quantity}</td>
                    <td className="py-1.5 px-2 text-end font-mono font-bold tabular-nums" dir="ltr">
                      {formatCurrency(item.totalPrice, currency, language)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    }

    // Standard / Compact / Large multi-column clean e-commerce tables:
    // A5 portrait: 4-col (#/Product+SKU, Qty, Unit, Total)
    // A4 / Letter / A5-L / A3: full 6-col (#, Product & Desc, SKU, Qty, Unit Price, Total)
    const showDedicatedSkuCol = mode === 'table_5col' || mode === 'table_6col';
    return (
      <div
        className="border border-[#E5E7EB] overflow-hidden bg-white"
        style={{ borderRadius: `${Math.max(6, plan.metrics.borderRadiusPx - 2)}px` }}
      >
        <table
          className="w-full text-start border-collapse"
          style={{ fontSize: `${plan.metrics.tableFontPx}px` }}
        >
          <thead>
            <tr className="bg-[#F3F4F6] text-[#111113] border-b border-[#E5E7EB] font-bold">
              <th className="py-2 px-2.5 text-center w-9 text-[#6B7280]">#</th>
              <th className="py-2 px-3 text-start">{copy.productCol}</th>
              {showDedicatedSkuCol && <th className="py-2 px-2.5 text-start">{copy.skuCol}</th>}
              <th className="py-2 px-2 text-center">{copy.qtyCol}</th>
              <th className="py-2 px-3 text-end">{copy.unitCol}</th>
              <th className="py-2 px-3 text-end">{copy.totalCol}</th>
            </tr>
          </thead>
          <tbody>
            {pageItems.map((item, idx) => {
              const title =
                item.productName?.[language] ||
                item.productName?.ar ||
                item.productName?.fr ||
                item.productName?.en ||
                item.productId;
              const padY = plan.compactVertical ? 'py-1.5' : 'py-2';
              return (
                <tr
                  key={`${item.productId}-${startIndex + idx}`}
                  className="border-t border-[#E5E7EB] even:bg-[#FAFAFA]"
                >
                  <td className={`${padY} px-2.5 text-center font-mono text-[#6B7280]`}>
                    {startIndex + idx + 1}
                  </td>
                  <td className={`${padY} px-3 font-semibold text-[#111113]`}>
                    <div>{title}</div>
                    {mode === 'table_4col' && (item.sku || item.companyName) && (
                      <div
                        className="font-mono font-normal text-[#6B7280]"
                        style={{ fontSize: `${Math.max(7.5, plan.metrics.smallFontPx - 0.75)}px` }}
                      >
                        {[item.sku, item.companyName].filter(Boolean).join(' · ')}
                      </div>
                    )}
                    {showDedicatedSkuCol && item.companyName && (
                      <div
                        className="font-normal text-[#6B7280]"
                        style={{ fontSize: `${Math.max(7.5, plan.metrics.smallFontPx - 0.75)}px` }}
                      >
                        {item.companyName}
                      </div>
                    )}
                  </td>
                  {showDedicatedSkuCol && (
                    <td className={`${padY} px-2.5 font-mono text-[#4B5563]`}>
                      {item.sku || item.productId}
                    </td>
                  )}
                  <td className={`${padY} px-2 text-center font-mono font-semibold text-[#111113]`}>
                    {item.quantity}
                  </td>
                  <td className={`${padY} px-3 text-end font-mono tabular-nums text-[#374151]`} dir="ltr">
                    {formatCurrency(item.unitPrice, currency, language)}
                  </td>
                  <td className={`${padY} px-3 text-end font-mono font-bold tabular-nums text-[#111113]`} dir="ltr">
                    {formatCurrency(item.totalPrice, currency, language)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div
      id={id}
      dir={isRtl ? 'rtl' : 'ltr'}
      data-paper-preset={plan.presetId}
      data-layout-tier={plan.tier}
      className="flex flex-col items-center gap-4 select-text font-sans"
      style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}
    >
      {pages.map((page) => (
        <React.Fragment key={`page-${page.pageNumber}`}>
          {pages.length > 1 && (
            <div className="niapolor-no-print w-full flex items-center justify-center">
              <span className="px-3 py-0.5 rounded-full bg-[#111113]/80 text-white text-[10px] font-mono font-bold">
                {copy.pageWord} {page.pageNumber} {copy.ofWord} {page.totalPages} ·{' '}
                {plan.widthMm}
                {plan.heightMm ? ` × ${plan.heightMm} mm` : ' mm Roll'}
              </span>
            </div>
          )}

          <article
            data-invoice-page={page.pageNumber}
            className={`niapolor-invoice-page relative w-full bg-white text-[#111113] border border-[#E5E7EB] shadow-[0_12px_32px_rgba(17,17,19,0.07)] overflow-hidden flex flex-col justify-between ${
              !page.isLastPage ? 'niapolor-invoice-page-break' : ''
            }`}
            style={{
              width: '100%',
              maxWidth: `${plan.previewWidthPx}px`,
              minHeight:
                !plan.isContinuousRoll && plan.previewMinHeightPx
                  ? `${plan.previewMinHeightPx}px`
                  : undefined,
              borderRadius: isThermal ? '6px' : '12px',
              fontSize: `${plan.metrics.baseFontPx}px`,
              printColorAdjust: 'exact',
              WebkitPrintColorAdjust: 'exact',
            }}
          >
            {/* Subtle top NIAPOLOR orange brand accent stripe */}
            <div aria-hidden="true" className="h-[3px] w-full bg-[#FF6B00] shrink-0 z-10" />

            {/* Light Transparent NIAPOLOR Watermark (Zero box background, does not impair legibility) */}
            <div
              aria-hidden="true"
              className="niapolor-print-watermark-layer pointer-events-none absolute inset-0 flex flex-col items-center justify-around z-0 overflow-hidden"
            >
              {Array.from({
                length:
                  plan.isContinuousRoll && page.items.length > 10
                    ? Math.min(4, Math.ceil(page.items.length / 8))
                    : 1,
              }).map((_, wmIdx) => (
                <div
                  key={wmIdx}
                  className="relative flex items-center justify-center select-none my-4"
                >
                  <img
                    src={emblemSrc}
                    alt=""
                    className="object-contain bg-transparent opacity-[0.045]"
                    style={{
                      width: `${plan.metrics.watermarkEmblemPx}px`,
                      height: `${plan.metrics.watermarkEmblemPx}px`,
                    }}
                  />
                </div>
              ))}
            </div>

            {/* Diagonal VOID Stamp if Cancelled/Returned */}
            {isVoid && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center z-20 overflow-hidden"
              >
                <div
                  className={`border-2 border-red-500/60 bg-red-50/40 rounded-xl -rotate-18 ${
                    isThermalNarrow ? 'px-3 py-1.5' : 'px-6 py-2'
                  }`}
                >
                  <p
                    className="font-black tracking-[0.16em] text-red-700/80 uppercase text-center"
                    style={{
                      fontSize: isThermalNarrow
                        ? '12px'
                        : isThermal
                        ? '16px'
                        : `${Math.round(plan.metrics.brandTitlePx * 1.1)}px`,
                    }}
                  >
                    {copy.voidTitle}
                  </p>
                </div>
              </div>
            )}

            {/* Main Page Body */}
            <div
              className="relative z-10 flex-1 flex flex-col justify-between"
              style={{
                padding: `${plan.metrics.padYMm}mm ${plan.metrics.padXMm}mm`,
                gap: `${plan.metrics.sectionGapPx}px`,
              }}
            >
              <div className="flex flex-col" style={{ gap: `${plan.metrics.sectionGapPx}px` }}>
                {page.isFirstPage ? (
                  <>
                    {/* Status Alerts */}
                    {!active.isActive && (
                      <div
                        className="niapolor-print-avoid-break px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-950 font-semibold flex items-center gap-2"
                        style={{ fontSize: `${plan.metrics.smallFontPx}px` }}
                      >
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-700" />
                        <span>{copy.supersededBanner}</span>
                      </div>
                    )}
                    {isVoid && (
                      <div
                        className="niapolor-print-avoid-break px-3 py-2 rounded-lg border border-red-300 bg-red-50 text-red-900 font-semibold flex items-center gap-2"
                        style={{ fontSize: `${plan.metrics.smallFontPx}px` }}
                      >
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-red-600" />
                        <span>{copy.voidBanner}</span>
                      </div>
                    )}

                    {/* Clean Modern Header (Transparent NIAPOLOR logo directly on paper — ZERO box/background) */}
                    <div
                      className={`niapolor-print-avoid-break pb-3 border-b border-[#E5E7EB] flex ${
                        plan.topology.headerMode === 'stacked_centered'
                          ? 'flex-col items-center text-center gap-2.5'
                          : 'flex-wrap items-start justify-between gap-3'
                      }`}
                    >
                      <div
                        className={`flex ${
                          plan.topology.headerMode === 'stacked_centered'
                            ? 'flex-col items-center gap-1.5'
                            : 'items-center gap-3'
                        }`}
                      >
                        <img
                          src={emblemSrc}
                          alt="NIAPOLOR"
                          className="object-contain bg-transparent shrink-0"
                          style={{
                            width: `${plan.metrics.emblemSizePx}px`,
                            height: `${plan.metrics.emblemSizePx}px`,
                          }}
                        />
                        <div className="space-y-0.5">
                          <div
                            className={`flex items-center gap-1.5 ${
                              plan.topology.headerMode === 'stacked_centered'
                                ? 'justify-center'
                                : ''
                            }`}
                          >
                            <h1
                              className="font-black tracking-[0.14em] text-[#111113]"
                              style={{ fontSize: `${plan.metrics.brandTitlePx}px` }}
                              dir="ltr"
                            >
                              NIAPOL<span className="text-[#FF6B00]">O</span>R
                            </h1>
                            <span
                              className="px-1.5 py-0.5 font-mono font-semibold bg-[#F3F4F6] text-[#374151] border border-[#E5E7EB] rounded"
                              style={{
                                fontSize: `${Math.max(7, plan.metrics.smallFontPx - 1)}px`,
                              }}
                            >
                              v{active.version}
                            </span>
                          </div>
                          <p
                            className="font-semibold text-[#374151]"
                            style={{ fontSize: `${plan.metrics.smallFontPx}px` }}
                          >
                            {payload.issuerMeta.legalEntity || 'NIAPOLOR Distribution Tunisie'}
                          </p>
                          {!isThermalNarrow && (
                            <p
                              className="text-[#6B7280]"
                              style={{
                                fontSize: `${Math.max(7.25, plan.metrics.smallFontPx - 1)}px`,
                              }}
                            >
                              {copy.issuerLabel}
                              {payload.issuerMeta.rneNumber
                                ? ` · RNE: ${payload.issuerMeta.rneNumber}`
                                : ''}
                              {payload.issuerMeta.taxId ? ` · MF: ${payload.issuerMeta.taxId}` : ''}
                            </p>
                          )}
                        </div>
                      </div>

                      <div
                        className={`bg-[#F9FAFB] border border-[#E5E7EB] space-y-1 ${
                          plan.topology.headerMode === 'stacked_centered' ? 'w-full' : ''
                        }`}
                        style={{
                          padding: isThermalNarrow ? '7px 8px' : '9px 12px',
                          borderRadius: `${Math.max(6, plan.metrics.borderRadiusPx - 3)}px`,
                          fontSize: `${plan.metrics.smallFontPx}px`,
                          minWidth:
                            plan.topology.headerMode === 'split_wide'
                              ? '225px'
                              : plan.topology.headerMode === 'split_compact'
                              ? '190px'
                              : undefined,
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#6B7280] font-medium">
                            {copy.invoiceNoLabel}:
                          </span>
                          <strong className="font-mono font-bold text-[#111113]" dir="ltr">
                            {active.invoiceNumber}
                          </strong>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#6B7280] font-medium">
                            {copy.serialLabel}:
                          </span>
                          <strong
                            className="font-mono font-bold text-[#FF6B00] tracking-wide"
                            dir="ltr"
                          >
                            {active.serialNumber}
                          </strong>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#6B7280] font-medium">
                            {copy.orderNoLabel}:
                          </span>
                          <strong className="font-mono font-semibold text-[#374151]" dir="ltr">
                            {active.trackingNumber}
                          </strong>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#6B7280] font-medium">
                            {copy.issuedAtLabel}:
                          </span>
                          <span className="font-medium text-[#374151]">{dateText}</span>
                        </div>
                      </div>
                    </div>

                    {/* Lifecycle & Payment Status Metadata Strip (Reflows 1 / 2 / 4 columns) */}
                    <div
                      className={`niapolor-print-avoid-break grid gap-1.5 ${
                        plan.topology.metaColumns === 4
                          ? 'grid-cols-4'
                          : plan.topology.metaColumns === 2
                          ? 'grid-cols-2'
                          : 'grid-cols-1'
                      }`}
                      style={{ fontSize: `${plan.metrics.smallFontPx}px` }}
                    >
                      <div className="p-2 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB]">
                        <p
                          className="font-semibold text-[#6B7280]"
                          style={{
                            fontSize: `${Math.max(6.75, plan.metrics.smallFontPx - 1.2)}px`,
                          }}
                        >
                          {copy.docKindLabel}
                        </p>
                        <p className="font-bold text-[#111113] mt-0.5">{docKindText}</p>
                      </div>
                      <div className="p-2 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB]">
                        <p
                          className="font-semibold text-[#6B7280]"
                          style={{
                            fontSize: `${Math.max(6.75, plan.metrics.smallFontPx - 1.2)}px`,
                          }}
                        >
                          {copy.orderStatusLabel}
                        </p>
                        <p className="font-bold text-[#111113] mt-0.5">{orderStatusText}</p>
                      </div>
                      <div className="p-2 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB]">
                        <p
                          className="font-semibold text-[#6B7280]"
                          style={{
                            fontSize: `${Math.max(6.75, plan.metrics.smallFontPx - 1.2)}px`,
                          }}
                        >
                          {copy.paymentStatusLabel}
                        </p>
                        <p
                          className={`font-bold mt-0.5 ${
                            isVoid
                              ? 'text-red-700'
                              : dueMillimes === 0
                              ? 'text-emerald-700'
                              : 'text-[#C2410C]'
                          }`}
                        >
                          {paymentStatusText}
                        </p>
                      </div>
                      <div className="p-2 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB]">
                        <p
                          className="font-semibold text-[#6B7280]"
                          style={{
                            fontSize: `${Math.max(6.75, plan.metrics.smallFontPx - 1.2)}px`,
                          }}
                        >
                          {copy.paymentMethodLabel}
                        </p>
                        <p className="font-bold text-[#111113] mt-0.5">{paymentMethodText}</p>
                      </div>
                    </div>

                    {/* Parties Section (Reflows 1 / 2 / 3 columns across small rolls, A4, and wide A3) */}
                    <div
                      className={`niapolor-print-avoid-break grid gap-2.5 ${
                        plan.topology.partiesColumns === 3
                          ? 'grid-cols-3'
                          : plan.topology.partiesColumns === 2
                          ? 'grid-cols-2'
                          : 'grid-cols-1'
                      }`}
                      style={{ fontSize: `${plan.metrics.baseFontPx}px` }}
                    >
                      <div
                        className="border border-[#E5E7EB] bg-white space-y-0.5"
                        style={{
                          padding: isThermalNarrow ? '7px 8px' : '10px 12px',
                          borderRadius: `${Math.max(6, plan.metrics.borderRadiusPx - 3)}px`,
                        }}
                      >
                        <h2
                          className="font-bold text-[#FF6B00]"
                          style={{ fontSize: `${plan.metrics.smallFontPx}px` }}
                        >
                          {copy.issuerSection}
                        </h2>
                        {sellerSettlement ? (
                          <>
                            <p className="font-bold text-[#111113]">{sellerSettlement.storeName}</p>
                            <p className="text-[#4B5563]">{sellerSettlement.ownerName}</p>
                            <p className="font-mono text-[#4B5563]" dir="ltr">
                              {sellerSettlement.phone}
                            </p>
                            <p className="text-[#4B5563]">
                              {getGovernorateName(sellerSettlement.governorate, language)}
                              {sellerSettlement.address ? ` — ${sellerSettlement.address}` : ''}
                            </p>
                          </>
                        ) : (
                          <>
                            <p className="font-bold text-[#111113]">
                              {payload.issuerMeta.legalEntity || 'NIAPOLOR Distribution Tunisie'}
                            </p>
                            <p className="text-[#374151]">
                              {payload.sellerEntities.map((s) => s.vendorName).join(' · ')}
                            </p>
                            {plan.topology.partiesColumns < 3 && (
                              <>
                                <p className="text-[#4B5563]">
                                  {copy.carrierLabel}:{' '}
                                  <strong className="text-[#111113]">{payload.carrierName}</strong>
                                </p>
                                {payload.paymentReference && (
                                  <p
                                    className="font-mono text-[#6B7280]"
                                    style={{ fontSize: `${plan.metrics.smallFontPx}px` }}
                                    dir="ltr"
                                  >
                                    Ref: {payload.paymentReference}
                                  </p>
                                )}
                              </>
                            )}
                          </>
                        )}
                      </div>

                      <div
                        className="border border-[#E5E7EB] bg-white space-y-0.5"
                        style={{
                          padding: isThermalNarrow ? '7px 8px' : '10px 12px',
                          borderRadius: `${Math.max(6, plan.metrics.borderRadiusPx - 3)}px`,
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <h2
                            className="font-bold text-[#111113]"
                            style={{ fontSize: `${plan.metrics.smallFontPx}px` }}
                          >
                            {copy.customerSection}
                          </h2>
                          {bundle.customerDisplay.piiMasked && (
                            <span
                              className="font-medium text-[#6B7280]"
                              style={{
                                fontSize: `${Math.max(7, plan.metrics.smallFontPx - 1)}px`,
                              }}
                            >
                              {copy.maskedNotice}
                            </span>
                          )}
                        </div>
                        <p className="font-bold text-[#111113]">
                          {bundle.customerDisplay.customerName}
                        </p>
                        <p className="font-mono text-[#4B5563]" dir="ltr">
                          {bundle.customerDisplay.customerPhone}
                        </p>
                        <p className="text-[#4B5563]">
                          {getGovernorateName(bundle.customerDisplay.governorate, language)}
                          {bundle.customerDisplay.delegation
                            ? ` — ${bundle.customerDisplay.delegation}`
                            : ''}
                        </p>
                        {bundle.customerDisplay.street && (
                          <p className="text-[#4B5563]">{bundle.customerDisplay.street}</p>
                        )}
                      </div>

                      {plan.topology.partiesColumns === 3 && (
                        <div
                          className="border border-[#E5E7EB] bg-white space-y-0.5"
                          style={{
                            padding: '10px 12px',
                            borderRadius: `${Math.max(6, plan.metrics.borderRadiusPx - 3)}px`,
                          }}
                        >
                          <h2
                            className="font-bold text-[#FF6B00]"
                            style={{ fontSize: `${plan.metrics.smallFontPx}px` }}
                          >
                            {copy.logisticsSection}
                          </h2>
                          <p className="text-[#4B5563]">
                            {copy.carrierLabel}:{' '}
                            <strong className="text-[#111113]">{payload.carrierName}</strong>
                          </p>
                          <p className="text-[#4B5563]">
                            {copy.paymentMethodLabel}:{' '}
                            <strong className="text-[#111113]">{paymentMethodText}</strong>
                          </p>
                          {payload.paymentReference && (
                            <p
                              className="font-mono text-[#6B7280]"
                              style={{ fontSize: `${plan.metrics.smallFontPx}px` }}
                              dir="ltr"
                            >
                              Ref: {payload.paymentReference}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  /* Clean Continuation Header on Pages 2..N with transparent NIAPOLOR logo */
                  <div className="niapolor-print-avoid-break pb-2.5 border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <img
                        src={emblemSrc}
                        alt="NIAPOLOR"
                        className="object-contain bg-transparent shrink-0"
                        style={{
                          width: `${Math.round(plan.metrics.emblemSizePx * 0.65)}px`,
                          height: `${Math.round(plan.metrics.emblemSizePx * 0.65)}px`,
                        }}
                      />
                      <div>
                        <span
                          className="font-black tracking-[0.14em] text-[#111113]"
                          style={{ fontSize: `${Math.round(plan.metrics.brandTitlePx * 0.72)}px` }}
                          dir="ltr"
                        >
                          NIAPOL<span className="text-[#FF6B00]">O</span>R
                        </span>
                        <span
                          className="ms-2 font-medium text-[#6B7280]"
                          style={{ fontSize: `${plan.metrics.smallFontPx}px` }}
                        >
                          {copy.continuationNote}
                        </span>
                      </div>
                    </div>
                    <div
                      className="font-mono font-semibold text-[#111113] flex items-center gap-3"
                      style={{ fontSize: `${plan.metrics.smallFontPx}px` }}
                      dir="ltr"
                    >
                      <span>{active.invoiceNumber}</span>
                      <span className="text-[#FF6B00]">{active.serialNumber}</span>
                      <span className="px-2 py-0.5 rounded bg-[#F3F4F6] text-[#111113] border border-[#E5E7EB]">
                        {page.pageNumber} / {page.totalPages}
                      </span>
                    </div>
                  </div>
                )}

                {/* Product Line Items Section */}
                {renderItemsBlock(page.items, page.startIndex)}
              </div>

              {/* Final Page Footer Zones (Financial Summary + Sleek Seal + Seller Settlement + Clean QR Verification) */}
              {page.isLastPage && (
                <div className="flex flex-col" style={{ gap: `${plan.metrics.sectionGapPx}px` }}>
                  {plan.topology.footerMode === 'unified_3zone' ? (
                    <>
                      {renderSellerSettlementBox()}
                      <div className="niapolor-print-avoid-break grid grid-cols-12 gap-3 items-stretch">
                        <div className="col-span-3 flex flex-col justify-center">
                          {renderOfficialSeal(true)}
                        </div>
                        <div className="col-span-4">{renderTotalsBox()}</div>
                        <div className="col-span-5">{renderQrProofBlock(false)}</div>
                      </div>
                    </>
                  ) : plan.topology.footerMode === 'split_5_7' ? (
                    <>
                      <div className="niapolor-print-avoid-break grid grid-cols-12 gap-3 items-stretch">
                        <div className="col-span-5">{renderOfficialSeal(false)}</div>
                        <div className="col-span-7">{renderTotalsBox()}</div>
                      </div>
                      {renderSellerSettlementBox()}
                      <div className="niapolor-print-avoid-break">{renderQrProofBlock(false)}</div>
                    </>
                  ) : (
                    /* Thermal Narrow / Wide Stacked Footer Topology */
                    <div className="flex flex-col" style={{ gap: `${plan.metrics.sectionGapPx}px` }}>
                      <div className="niapolor-print-avoid-break">{renderTotalsBox()}</div>
                      {renderSellerSettlementBox()}
                      <div className="niapolor-print-avoid-break">
                        {renderOfficialSeal(isThermalNarrow)}
                      </div>
                      <div className="niapolor-print-avoid-break">
                        {renderQrProofBlock(isThermal)}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </article>
        </React.Fragment>
      ))}
    </div>
  );
};
