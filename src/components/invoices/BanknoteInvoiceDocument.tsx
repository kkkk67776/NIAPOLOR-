import React, { useEffect, useState } from 'react';
import { ShieldCheck, AlertTriangle, Lock } from 'lucide-react';
import { getGovernorateName } from '../../data/governorates';
import { formatCurrency } from '../../lib/currency';
import { buildInvoiceQrDataUrl, buildPublicVerifyUrl } from '../../lib/invoiceApi';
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
  id?: string;
}

const DOC_KIND_LABELS: Record<InvoiceDocumentKind, Record<Language, string>> = {
  proforma_order: {
    ar: 'بيان طلب مبدئي (غير مسدد بعد)',
    fr: 'Bon de Commande Proforma (Non acquitté)',
    en: 'Proforma Order Statement (Unpaid)',
  },
  confirmed_invoice: {
    ar: 'فاتورة إلكترونية مؤكدة',
    fr: 'Facture Électronique Confirmée',
    en: 'Confirmed Electronic Invoice',
  },
  delivery_in_progress: {
    ar: 'وثيقة شحن وتسليم جارية',
    fr: 'Bordereau d’Expédition & Livraison en cours',
    en: 'Active Delivery & Dispatch Invoice',
  },
  final_receipt: {
    ar: 'فاتورة ووصل خلاص نهائي معتمد',
    fr: 'Facture Acquittée & Reçu Définitif',
    en: 'Final Paid Receipt & Official Invoice',
  },
  cancellation_notice: {
    ar: 'إشعار إلغاء / إرجاع مالي معتمد (ملغاة)',
    fr: 'Avis d’Annulation / Avoir Certifié (Annulée)',
    en: 'Certified Cancellation / Credit Notice (VOID)',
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
  'Cash on Delivery': { ar: 'الدفع عند الاستلام (غير محصّل بعد)', fr: 'Paiement à la livraison (Dû)', en: 'Cash on Delivery (Due)' },
  'Pending Payment': { ar: 'بانتظار الدفع', fr: 'En attente de paiement', en: 'Pending Payment' },
  'Awaiting Bank Transfer': { ar: 'بانتظار التحويل البنكي / CCP', fr: 'Attente virement bancaire / CCP', en: 'Awaiting Bank / CCP Transfer' },
  'Payment Verification': { ar: 'قيد التحقق من الوصل', fr: 'Vérification du justificatif', en: 'Verifying Transfer Proof' },
  'Payment Failed': { ar: 'تعذر الدفع', fr: 'Paiement échoué', en: 'Payment Failed' },
  Cancelled: { ar: 'ملغى مالياً', fr: 'Annulé', en: 'Cancelled' },
  Refunded: { ar: 'مسترجع مالياً', fr: 'Remboursé', en: 'Refunded' },
};

const PAYMENT_METHOD_LABELS: Record<string, Record<Language, string>> = {
  cod: { ar: 'الدفع عند الاستلام (COD)', fr: 'Paiement à la livraison', en: 'Cash on Delivery' },
  poste_ccp: { ar: 'البريد التونسي / CCP', fr: 'Poste Tunisienne / CCP', en: 'Poste Tunisienne / CCP' },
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
  id = 'niapolor-printable-invoice',
}) => {
  const active = record || bundle.activeInvoice;
  const payload = active.payload;
  const isRtl = language === 'ar';
  const currency = payload.currency || 'TND';
  const emblemSrc = siteSettings?.logoUrl?.trim() || '/assets/images/niapolor-emblem.webp';
  const verifyUrl = buildPublicVerifyUrl(active.invoiceNumber, active.payloadHash);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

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
      issuerLabel: 'منصة NIAPOLOR للتجارة الإلكترونية — الجمهورية التونسية',
      serialLabel: 'الرقم التسلسلي الفريد',
      invoiceNoLabel: 'رقم الفاتورة الرسمي',
      orderNoLabel: 'رقم تتبع الطلب',
      issuedAtLabel: 'تاريخ الإصدار',
      versionLabel: 'الإصدار التشفيري',
      docKindLabel: 'نوع الوثيقة',
      orderStatusLabel: 'حالة الطلب',
      paymentStatusLabel: 'حالة الدفع',
      paymentMethodLabel: 'وسيلة الدفع',
      carrierLabel: 'شركة التوصيل',
      issuerSection: 'بيانات المُصدِر والشركاء',
      customerSection: 'بيانات المشتري والتسليم',
      maskedNotice: 'معروض جزئياً عبر رمز تتبع ضيف حفاظاً على الخصوصية',
      productCol: 'المنتج / التوصيف',
      skuCol: 'المرجع',
      qtyCol: 'الكمية',
      unitCol: 'سعر الوحدة',
      totalCol: 'المجموع',
      subtotal: 'المجموع الفرعي',
      discount: 'الخصم المطبّق',
      tax: 'الضريبة / TVA',
      shipping: 'رسوم التوصيل',
      totalAmount: 'الإجمالي العام',
      amountDue: 'المبلغ المستحق حالياً',
      paidSettled: 'مسدد بالكامل (0.000)',
      voidAmountNote: 'الوثيقة ملغاة (لا يوجد مبلغ مستحق)',
      sealTitle: 'ختم الأصالة الرسمي',
      voidTitle: 'وثيقة ملغاة — VOID',
      verifyHeading: 'التحقق الرقمي المستقل عبر QR',
      verifyHint: 'امسح رمز الاستجابة السريعة أو أدخل الرقم التسلسلي على صفحة التحقق الرسمية لـ NIAPOLOR لكشف أي تزوير أو تعديل.',
      cryptoHeading: 'بصمة التوقيع الرقمي (Anti-Tamper Ledger)',
      algo: 'الخوارزمية',
      keyId: 'معرّف المفتاح',
      fingerprint: 'البصمة العمومية',
      hash: 'تجزئة SHA-256',
      sig: 'توقيع Ed25519',
      prevHash: 'تجزئة الإصدار السابق',
      genesis: 'إصدار جذري أول (v1)',
      previewNotice:
        'ملاحظة أمنية صادقة: تعمل الخوادم حالياً بمفتاح معاينة مؤقت في الذاكرة؛ في بيئة الإنتاج تُحفظ المفاتيح عبر KMS خارجي أو متغيرات بيئة الخادم المعزولة.',
      kmsNotice: 'موثّق بمفتاح معزول خارجياً عن قاعدة البيانات ومستودع الكود.',
      supersededBanner: `تنبيه: هذا الإصدار (v${active.version}) مستبدل بنسخة أحدث (${active.supersededByInvoiceNumber || ''}).`,
      voidBanner: 'تنبيه رسمي: تم إلغاء هذه الفاتورة أو إرجاع الطلب المرتبط بها — تبقى المبالغ محفوظة للمطابقة والتدقيق فقط.',
      sellerSettlementHeading: 'كشف تسوية البائع الداخلي (غير ضريبي)',
      sellerNotice: 'كشف مستحقات وعمولات داخلي خاص بالبائع على منصة NIAPOLOR — لا يغني عن الفاتورة الجبائية القانونية.',
      sellerGross: 'إجمالي منتجات البائع',
      sellerComm: 'عمولة المنصة',
      sellerNet: 'صافي مستحقات البائع',
      payoutStatus: 'حالة المستحقات',
      payoutLabels: {
        pending: 'معلّق (بانتظار التأكيد)',
        eligible: 'مؤهل للصرف',
        settled: 'تمت التسوية والدفع',
        reversed: 'ملغى / معكوس مالياً',
      },
    },
    fr: {
      issuerLabel: 'Plateforme E-Commerce NIAPOLOR — République Tunisienne',
      serialLabel: 'N° de Série Unique',
      invoiceNoLabel: 'N° Facture Officiel',
      orderNoLabel: 'N° Suivi Commande',
      issuedAtLabel: 'Date d’émission',
      versionLabel: 'Version Cryptographique',
      docKindLabel: 'Type de document',
      orderStatusLabel: 'Statut commande',
      paymentStatusLabel: 'Statut paiement',
      paymentMethodLabel: 'Mode de paiement',
      carrierLabel: 'Transporteur',
      issuerSection: 'Émetteur & Partenaires',
      customerSection: 'Client & Livraison',
      maskedNotice: 'Données partiellement masquées via jeton invité',
      productCol: 'Désignation',
      skuCol: 'Réf.',
      qtyCol: 'Qté',
      unitCol: 'P.U.',
      totalCol: 'Total',
      subtotal: 'Sous-total',
      discount: 'Remise',
      tax: 'Taxes / TVA',
      shipping: 'Frais de livraison',
      totalAmount: 'Total Général',
      amountDue: 'Reste à payer',
      paidSettled: 'Acquitté intégralement',
      voidAmountNote: 'Document annulé (aucun solde dû)',
      sealTitle: 'Sceau d’Authenticité',
      voidTitle: 'DOCUMENT ANNULÉ — VOID',
      verifyHeading: 'Vérification Publique par QR',
      verifyHint: 'Scannez ce QR code ou saisissez le N° de série sur la page officielle NIAPOLOR pour détecter toute falsification.',
      cryptoHeading: 'Empreinte Cryptographique (Registre Chaîné)',
      algo: 'Algorithme',
      keyId: 'ID Clé',
      fingerprint: 'Empreinte Clé Publique',
      hash: 'Condensat SHA-256',
      sig: 'Signature Ed25519',
      prevHash: 'Hash Version Précédente',
      genesis: 'Version racine initiale (v1)',
      previewNotice:
        'Note de transparence : signature effectuée avec une clé éphémère en mémoire serveur (aperçu). En production, utilisez KMS externe ou secrets serveur isolés.',
      kmsNotice: 'Signé via clé privée isolée hors base de données et hors dépôt code.',
      supersededBanner: `Attention : cette version (v${active.version}) a été remplacée par (${active.supersededByInvoiceNumber || ''}).`,
      voidBanner: 'Avis officiel : cette facture a été annulée / avoir émis — les montants d’origine sont conservés pour traçabilité.',
      sellerSettlementHeading: 'Relevé Interne de Règlement Vendeur (Non fiscal)',
      sellerNotice: 'Relevé interne de commission et revenu net vendeur — ne constitue pas une facture fiscale officielle.',
      sellerGross: 'Total brut vendeur',
      sellerComm: 'Commission plateforme',
      sellerNet: 'Revenu net vendeur',
      payoutStatus: 'Statut versement',
      payoutLabels: {
        pending: 'En attente',
        eligible: 'Éligible au virement',
        settled: 'Réglé / Payé',
        reversed: 'Annulé / Inversé',
      },
    },
    en: {
      issuerLabel: 'NIAPOLOR E-Commerce Marketplace — Republic of Tunisia',
      serialLabel: 'Unique Serial No.',
      invoiceNoLabel: 'Official Invoice No.',
      orderNoLabel: 'Order Tracking No.',
      issuedAtLabel: 'Issued At',
      versionLabel: 'Crypto Version',
      docKindLabel: 'Document Kind',
      orderStatusLabel: 'Order Status',
      paymentStatusLabel: 'Payment Status',
      paymentMethodLabel: 'Payment Method',
      carrierLabel: 'Carrier',
      issuerSection: 'Issuer & Sellers',
      customerSection: 'Buyer & Delivery',
      maskedNotice: 'Partially masked via guest tracking token for privacy',
      productCol: 'Product Description',
      skuCol: 'SKU',
      qtyCol: 'Qty',
      unitCol: 'Unit Price',
      totalCol: 'Total',
      subtotal: 'Subtotal',
      discount: 'Discount',
      tax: 'Tax / VAT',
      shipping: 'Shipping Fee',
      totalAmount: 'Grand Total',
      amountDue: 'Amount Due',
      paidSettled: 'Settled in Full',
      voidAmountNote: 'Document voided (no balance due)',
      sealTitle: 'Official Authenticity Seal',
      voidTitle: 'VOID — CANCELLED DOCUMENT',
      verifyHeading: 'Independent QR Verification',
      verifyHint: 'Scan the QR code or verify the serial number on the official NIAPOLOR verification page to detect any forgery or alteration.',
      cryptoHeading: 'Cryptographic Integrity Proof',
      algo: 'Algorithm',
      keyId: 'Key ID',
      fingerprint: 'Public Key Fingerprint',
      hash: 'SHA-256 Digest',
      sig: 'Ed25519 Signature',
      prevHash: 'Previous Version Hash',
      genesis: 'Genesis Version (v1)',
      previewNotice:
        'Transparency Notice: Signed with an in-memory preview key. Configure external KMS or host env Ed25519 secrets for persistent production custody.',
      kmsNotice: 'Signed with hardware/env-isolated key outside source repository and database.',
      supersededBanner: `Notice: Version v${active.version} has been superseded by ${active.supersededByInvoiceNumber || ''}.`,
      voidBanner: 'Official Notice: This invoice/order was cancelled or returned — original line totals are retained for audit.',
      sellerSettlementHeading: 'Internal Seller Settlement Statement (Non-Tax)',
      sellerNotice: 'Internal commission & payout statement for NIAPOLOR seller portal — not a statutory tax invoice.',
      sellerGross: 'Seller Gross Total',
      sellerComm: 'Platform Commission',
      sellerNet: 'Net Seller Payout',
      payoutStatus: 'Payout Status',
      payoutLabels: {
        pending: 'Pending',
        eligible: 'Eligible for Payout',
        settled: 'Settled / Paid',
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

  const microStripText = `NIAPOLOR · OFFICIAL PROTECTED FINANCIAL DOCUMENT · ${active.serialNumber} · ${active.invoiceNumber} · ${active.payloadHash.slice(0, 14).toUpperCase()} · ED25519 VERIFIED · `;

  return (
    <div
      id={id}
      dir={isRtl ? 'rtl' : 'ltr'}
      className="relative bg-[#FDFCF8] text-[#111113] border-[2px] border-[#8D733E] shadow-[0_14px_45px_rgba(17,17,19,0.12)] overflow-hidden select-text font-sans"
      style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}
    >
      {/* 1. Guilloche Outer & Inner Banknote Frame Layers */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 opacity-[0.38]"
        style={{
          backgroundImage: `
            repeating-linear-gradient(45deg, rgba(141,115,62,0.06) 0px, rgba(141,115,62,0.06) 1px, transparent 1px, transparent 9px),
            repeating-linear-gradient(-45deg, rgba(17,17,19,0.035) 0px, rgba(17,17,19,0.035) 1px, transparent 1px, transparent 9px),
            radial-gradient(circle at 50% 48%, rgba(200,162,90,0.08) 0%, transparent 62%)
          `,
        }}
      />

      {/* Precision SVG Guilloche Rosette Corner Filigree */}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 w-full h-full z-0"
        preserveAspectRatio="none"
        viewBox="0 0 800 1120"
        fill="none"
      >
        <rect x="8" y="8" width="784" height="1104" stroke="#8D733E" strokeWidth="1.2" strokeDasharray="3 2" />
        <rect x="14" y="14" width="772" height="1092" stroke="#111113" strokeWidth="0.7" strokeOpacity="0.45" />
        <rect x="20" y="20" width="760" height="1080" stroke="#C8A25A" strokeWidth="0.8" strokeOpacity="0.65" />

        {/* Guilloche side wave tracks */}
        <path
          d="M 22 90 Q 10 140 22 190 T 22 290 T 22 390 T 22 490 T 22 590 T 22 690 T 22 790 T 22 890 T 22 990"
          stroke="#8D733E"
          strokeWidth="0.7"
          strokeOpacity="0.45"
        />
        <path
          d="M 778 90 Q 790 140 778 190 T 778 290 T 778 390 T 778 490 T 778 590 T 778 690 T 778 790 T 778 890 T 778 990"
          stroke="#8D733E"
          strokeWidth="0.7"
          strokeOpacity="0.45"
        />

        {/* Corner Guilloche Rosettes */}
        {[
          [32, 32],
          [768, 32],
          [32, 1088],
          [768, 1088],
        ].map(([cx, cy], idx) => (
          <g key={idx} transform={`translate(${cx}, ${cy})`} opacity="0.55">
            <circle r="18" stroke="#8D733E" strokeWidth="1" />
            <circle r="13" stroke="#FF6B00" strokeWidth="0.6" strokeDasharray="2 1.5" />
            <circle r="8" stroke="#111113" strokeWidth="0.7" />
            <path d="M -18 0 L 18 0 M 0 -18 L 0 18 M -12 -12 L 12 12 M -12 12 L 12 -12" stroke="#8D733E" strokeWidth="0.5" />
          </g>
        ))}
      </svg>

      {/* 2. Giant Full-Page Center Security Watermark (Repeats cleanly on every A4 print page) */}
      <div
        aria-hidden="true"
        className="niapolor-print-watermark-layer pointer-events-none absolute inset-0 flex items-center justify-center z-0 overflow-hidden"
      >
        <div className="relative flex flex-col items-center justify-center select-none">
          {/* Concentric Banknote Watermark Rings */}
          <svg
            viewBox="0 0 500 500"
            className="w-[430px] sm:w-[520px] h-[430px] sm:h-[520px] opacity-[0.11]"
            fill="none"
          >
            <circle cx="250" cy="250" r="240" stroke="#8D733E" strokeWidth="1.2" strokeDasharray="4 4" />
            <circle cx="250" cy="250" r="218" stroke="#111113" strokeWidth="0.8" />
            <circle cx="250" cy="250" r="196" stroke="#8D733E" strokeWidth="1.2" strokeDasharray="10 4" />
            <circle cx="250" cy="250" r="168" stroke="#FF6B00" strokeWidth="0.8" strokeOpacity="0.7" />
            <text
              x="250"
              y="46"
              textAnchor="middle"
              fill="#8D733E"
              fontSize="11"
              fontWeight="800"
              letterSpacing="5"
            >
              NIAPOLOR OFFICIAL ANTI-COUNTERFEIT DOCUMENT
            </text>
            <text
              x="250"
              y="464"
              textAnchor="middle"
              fill="#8D733E"
              fontSize="11"
              fontWeight="800"
              letterSpacing="5"
            >
              {active.serialNumber} · PROTECTED BY ED25519
            </text>
          </svg>
          {/* Giant Centered Untouched Original NIAPOLOR Emblem */}
          <img
            src={emblemSrc}
            alt=""
            className="absolute w-[250px] sm:w-[320px] h-[250px] sm:h-[320px] object-contain opacity-[0.075]"
            style={{ filter: 'grayscale(18%) contrast(1.08)' }}
          />
        </div>
      </div>

      {/* Diagonal VOID / CANCELLED Overlay Stamp when Cancelled/Returned */}
      {isVoid && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center z-20 overflow-hidden"
        >
          <div className="border-4 border-red-600/65 bg-red-50/35 px-8 py-3 rounded-xl -rotate-18 shadow-sm">
            <p className="text-xl sm:text-3xl font-black tracking-[0.22em] text-red-700/80 uppercase text-center">
              {copy.voidTitle}
            </p>
          </div>
        </div>
      )}

      {/* Top Banknote Micro-Text Track */}
      <div
        dir="ltr"
        className="relative z-10 bg-[#111113] text-[#E6D4A7] text-[7.5px] font-mono tracking-[0.16em] uppercase py-1 px-4 overflow-hidden whitespace-nowrap border-b border-[#8D733E]"
      >
        {microStripText.repeat(2)}
      </div>

      {/* Main Document Content Container */}
      <div className="relative z-10 p-5 sm:p-8 space-y-5">
        {/* Status Warnings for Void / Superseded */}
        {!active.isActive && (
          <div className="niapolor-print-avoid-break px-3.5 py-2 rounded-lg border border-amber-500/70 bg-amber-50/90 text-amber-950 text-[11px] font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
            <span>{copy.supersededBanner}</span>
          </div>
        )}
        {isVoid && (
          <div className="niapolor-print-avoid-break px-3.5 py-2 rounded-lg border border-red-500/70 bg-red-50/90 text-red-900 text-[11px] font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{copy.voidBanner}</span>
          </div>
        )}

        {/* Header Strip: Untouched Original Logo + Banknote Serial Block */}
        <div className="niapolor-print-avoid-break flex flex-wrap items-start justify-between gap-4 pb-4 border-b-2 border-[#111113]/85">
          <div className="flex items-center gap-3.5">
            <div className="w-14 h-14 rounded-xl bg-[#111113] border border-[#8D733E] p-1.5 flex items-center justify-center shrink-0">
              <img
                src={emblemSrc}
                alt="NIAPOLOR"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-black tracking-[0.18em]" dir="ltr">
                  NIAPOL<span className="text-[#FF6B00]">O</span>R
                </h1>
                <span className="px-2 py-0.5 text-[9px] font-mono font-bold uppercase tracking-wider bg-[#111113] text-[#F5EFE2] rounded">
                  v{active.version}
                </span>
              </div>
              <p className="text-[11px] font-bold text-[#4A463F]">
                {payload.issuerMeta.legalEntity || 'NIAPOLOR Distribution Tunisie'}
              </p>
              <p className="text-[10px] text-[#6E675C]">
                {copy.issuerLabel}
                {payload.issuerMeta.rneNumber ? ` · RNE: ${payload.issuerMeta.rneNumber}` : ''}
                {payload.issuerMeta.taxId ? ` · MF: ${payload.issuerMeta.taxId}` : ''}
              </p>
            </div>
          </div>

          <div className="bg-[#F6F2E7]/95 border border-[#8D733E] rounded-xl px-3.5 py-2.5 text-[11px] space-y-1 min-w-[235px]">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[#6E675C] font-semibold">{copy.serialLabel}:</span>
              <strong className="font-mono font-black text-[#8B2500] tracking-wider" dir="ltr">
                {active.serialNumber}
              </strong>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-[#6E675C] font-semibold">{copy.invoiceNoLabel}:</span>
              <strong className="font-mono font-black text-[#111113]" dir="ltr">
                {active.invoiceNumber}
              </strong>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-[#6E675C] font-semibold">{copy.orderNoLabel}:</span>
              <strong className="font-mono font-bold text-[#111113]" dir="ltr">
                {active.trackingNumber}
              </strong>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-[#6E675C] font-semibold">{copy.issuedAtLabel}:</span>
              <span className="font-semibold text-[#2E2C28]">{dateText}</span>
            </div>
          </div>
        </div>

        {/* Document Type & Separated Lifecycle Status Strip */}
        <div className="niapolor-print-avoid-break grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10.5px]">
          <div className="p-2.5 rounded-lg border border-[#D8CEB8] bg-[#F8F5EC]/90">
            <p className="text-[9.5px] font-bold text-[#6E675C] uppercase">{copy.docKindLabel}</p>
            <p className="font-black text-[#111113] mt-0.5">{docKindText}</p>
          </div>
          <div className="p-2.5 rounded-lg border border-[#D8CEB8] bg-[#F8F5EC]/90">
            <p className="text-[9.5px] font-bold text-[#6E675C] uppercase">{copy.orderStatusLabel}</p>
            <p className="font-black text-[#111113] mt-0.5">{orderStatusText}</p>
          </div>
          <div className="p-2.5 rounded-lg border border-[#D8CEB8] bg-[#F8F5EC]/90">
            <p className="text-[9.5px] font-bold text-[#6E675C] uppercase">{copy.paymentStatusLabel}</p>
            <p className={`font-black mt-0.5 ${payload.isPaid ? 'text-emerald-800' : isVoid ? 'text-red-700' : 'text-[#B24A00]'}`}>
              {paymentStatusText}
            </p>
          </div>
          <div className="p-2.5 rounded-lg border border-[#D8CEB8] bg-[#F8F5EC]/90">
            <p className="text-[9.5px] font-bold text-[#6E675C] uppercase">{copy.paymentMethodLabel}</p>
            <p className="font-black text-[#111113] mt-0.5">{paymentMethodText}</p>
          </div>
        </div>

        {/* Parties Grid: Issuer/Sellers + Customer */}
        <div className="niapolor-print-avoid-break grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
          <div className="p-3.5 rounded-xl border border-[#D8CEB8] bg-white/80 space-y-1">
            <h2 className="text-[10px] font-black uppercase tracking-wider text-[#8D733E]">
              {copy.issuerSection}
            </h2>
            {sellerSettlement ? (
              <>
                <p className="font-black text-sm text-[#111113]">{sellerSettlement.storeName}</p>
                <p className="text-[#4A463F]">{sellerSettlement.ownerName}</p>
                <p className="font-mono text-[#4A463F]" dir="ltr">{sellerSettlement.phone}</p>
                <p className="text-[#4A463F]">
                  {getGovernorateName(sellerSettlement.governorate, language)}
                  {sellerSettlement.address ? ` — ${sellerSettlement.address}` : ''}
                </p>
              </>
            ) : (
              <>
                <p className="font-black text-sm text-[#111113]">
                  {payload.issuerMeta.legalEntity || 'NIAPOLOR Distribution Tunisie'}
                </p>
                <p className="text-[#4A463F]">
                  {payload.sellerEntities.map((s) => s.vendorName).join(' · ')}
                </p>
                <p className="text-[#5C574F]">
                  {copy.carrierLabel}: <strong className="text-[#111113]">{payload.carrierName}</strong>
                </p>
                {payload.paymentReference && (
                  <p className="font-mono text-[11px] text-[#5C574F]" dir="ltr">
                    Ref: {payload.paymentReference}
                  </p>
                )}
              </>
            )}
          </div>

          <div className="p-3.5 rounded-xl border border-[#D8CEB8] bg-white/80 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[10px] font-black uppercase tracking-wider text-[#111113]">
                {copy.customerSection}
              </h2>
              {bundle.customerDisplay.piiMasked && (
                <span className="text-[9px] font-bold text-[#8D733E]">{copy.maskedNotice}</span>
              )}
            </div>
            <p className="font-black text-sm text-[#111113]">{bundle.customerDisplay.customerName}</p>
            <p className="font-mono text-[#4A463F]" dir="ltr">{bundle.customerDisplay.customerPhone}</p>
            <p className="text-[#4A463F]">
              {getGovernorateName(bundle.customerDisplay.governorate, language)}
              {bundle.customerDisplay.delegation ? ` — ${bundle.customerDisplay.delegation}` : ''}
            </p>
            {bundle.customerDisplay.street && (
              <p className="text-[#4A463F]">{bundle.customerDisplay.street}</p>
            )}
          </div>
        </div>

        {/* Line Items Table */}
        <div className="border border-[#8D733E]/60 rounded-xl overflow-hidden bg-white/85">
          <table className="w-full text-start border-collapse text-xs">
            <thead>
              <tr className="bg-[#111113] text-[#F5EFE2] text-[10.5px] font-bold">
                <th className="py-2.5 px-3 text-start">{copy.productCol}</th>
                <th className="py-2.5 px-2.5 text-start">{copy.skuCol}</th>
                <th className="py-2.5 px-2.5 text-center">{copy.qtyCol}</th>
                <th className="py-2.5 px-3 text-end">{copy.unitCol}</th>
                <th className="py-2.5 px-3 text-end">{copy.totalCol}</th>
              </tr>
            </thead>
            <tbody>
              {payload.items.map((item, idx) => {
                const title =
                  item.productName?.[language] ||
                  item.productName?.ar ||
                  item.productName?.fr ||
                  item.productName?.en ||
                  item.productId;
                return (
                  <tr
                    key={`${item.productId}-${idx}`}
                    className="border-t border-[#E6DEC8] even:bg-[#FAF7EF]/85"
                  >
                    <td className="py-2 px-3 font-bold text-[#111113]">
                      <div>{title}</div>
                      {item.companyName && (
                        <div className="text-[10px] font-normal text-[#6E675C]">{item.companyName}</div>
                      )}
                    </td>
                    <td className="py-2 px-2.5 font-mono text-[10.5px] text-[#5C574F]">
                      {item.sku || item.productId}
                    </td>
                    <td className="py-2 px-2.5 text-center font-mono font-bold">
                      {item.quantity}
                    </td>
                    <td className="py-2 px-3 text-end font-mono tabular-nums" dir="ltr">
                      {formatCurrency(item.unitPrice, currency, language)}
                    </td>
                    <td className="py-2 px-3 text-end font-mono font-bold tabular-nums" dir="ltr">
                      {formatCurrency(item.totalPrice, currency, language)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Financial Summary & Official Circular Seal */}
        <div className="niapolor-print-avoid-break grid grid-cols-1 sm:grid-cols-12 gap-4 items-stretch">
          {/* Official Circular NIAPOLOR Security Seal (5 cols) */}
          <div className="sm:col-span-5 p-3.5 rounded-xl border border-[#8D733E]/65 bg-[#F8F5EC]/90 flex items-center gap-3.5">
            <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 120 120" className="w-full h-full">
                <defs>
                  <path
                    id={`sealPath-${id}`}
                    d="M 60,60 m -44,0 a 44,44 0 1,1 88,0 a 44,44 0 1,1 -88,0"
                  />
                </defs>
                <circle
                  cx="60"
                  cy="60"
                  r="56"
                  fill="none"
                  stroke={isVoid ? '#B91C1C' : '#8D733E'}
                  strokeWidth="1.6"
                  strokeDasharray="3 2"
                />
                <circle
                  cx="60"
                  cy="60"
                  r="51"
                  fill="none"
                  stroke={isVoid ? '#B91C1C' : '#111113'}
                  strokeWidth="1.1"
                />
                <circle
                  cx="60"
                  cy="60"
                  r="33"
                  fill="#111113"
                  stroke={isVoid ? '#B91C1C' : '#FF6B00'}
                  strokeWidth="1.4"
                />
                <text
                  fill={isVoid ? '#B91C1C' : '#111113'}
                  fontSize="6.7"
                  fontWeight="800"
                  letterSpacing="1.6"
                >
                  <textPath href={`#sealPath-${id}`} startOffset="0%">
                    ★ NIAPOLOR OFFICIAL SEAL ★ VERIFIED DIGITAL INVOICE ★
                  </textPath>
                </text>
              </svg>
              {/* Untouched Original Emblem centered in official seal */}
              <img
                src={emblemSrc}
                alt="NIAPOLOR Seal"
                className="absolute w-10 h-10 object-contain"
              />
            </div>

            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className={`w-4 h-4 shrink-0 ${isVoid ? 'text-red-700' : 'text-[#8D733E]'}`} />
                <p className="text-[11px] font-black text-[#111113]">
                  {isVoid ? copy.voidTitle : copy.sealTitle}
                </p>
              </div>
              <p className="text-[10px] font-mono font-bold text-[#8B2500] truncate" dir="ltr">
                {active.serialNumber}
              </p>
              <p className="text-[9.5px] font-mono text-[#5C574F] truncate" dir="ltr">
                SIG: {active.signature.slice(0, 14)}…
              </p>
              <p className="text-[9.5px] font-mono text-[#5C574F] truncate" dir="ltr">
                KEY: {active.publicKeyFingerprint}
              </p>
            </div>
          </div>

          {/* Exact Millimes Totals Box (7 cols) */}
          <div className="sm:col-span-7 p-4 rounded-xl border-2 border-[#111113] bg-[#FBF9F2] space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[#5C574F] font-semibold">{copy.subtotal}</span>
              <span className="font-mono font-bold tabular-nums" dir="ltr">
                {formatCurrency(payload.subtotal, currency, language)}
              </span>
            </div>
            {payload.discount > 0 && (
              <div className="flex items-center justify-between text-emerald-800">
                <span className="font-semibold">
                  {copy.discount} {payload.couponCode ? `(${payload.couponCode})` : ''}
                </span>
                <span className="font-mono font-bold tabular-nums" dir="ltr">
                  -{formatCurrency(payload.discount, currency, language)}
                </span>
              </div>
            )}
            {payload.taxAmount > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-[#5C574F] font-semibold">{copy.tax}</span>
                <span className="font-mono font-bold tabular-nums" dir="ltr">
                  {formatCurrency(payload.taxAmount, currency, language)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-[#5C574F] font-semibold">{copy.shipping}</span>
              <span className="font-mono font-bold tabular-nums" dir="ltr">
                {formatCurrency(payload.shippingFee, currency, language)}
              </span>
            </div>

            <div className="pt-2 border-t border-[#8D733E]/50 flex items-center justify-between text-sm font-black">
              <span>{copy.totalAmount}</span>
              <span className="font-mono tabular-nums text-[#111113]" dir="ltr">
                {formatCurrency(payload.totalAmount, currency, language)}
              </span>
            </div>

            <div className="pt-1.5 border-t border-dashed border-[#D8CEB8] flex items-center justify-between text-[11px] font-bold">
              <span className="text-[#5C574F]">{copy.amountDue}</span>
              <span
                className={`font-mono tabular-nums ${
                  payload.amountDueMillimes === 0 ? 'text-emerald-800' : 'text-[#C2410C]'
                }`}
                dir="ltr"
              >
                {payload.amountDueMillimes === 0
                  ? isVoid
                    ? copy.voidAmountNote
                    : copy.paidSettled
                  : formatCurrency(payload.amountDue, currency, language)}
              </span>
            </div>
          </div>
        </div>

        {/* Optional Seller Settlement Statement Overlay (Explicitly Marked Non-Tax) */}
        {sellerSettlement && sellerSettlement.mode === 'seller_settlement' && (
          <div className="niapolor-print-avoid-break p-4 rounded-xl border-2 border-[#FF6B00]/60 bg-[#FFF7ED] space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-black text-[#111113]">{copy.sellerSettlementHeading}</h3>
              <span className="font-mono text-[10px] font-bold text-[#9A3412]" dir="ltr">
                {sellerSettlement.subOrderId}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              <div className="p-2 rounded-lg bg-white border border-[#FED7AA]">
                <p className="text-[10px] text-[#6E675C]">{copy.sellerGross}</p>
                <p className="font-mono font-black text-sm" dir="ltr">
                  {formatCurrency(sellerSettlement.sellerGrossTotal, currency, language)}
                </p>
              </div>
              <div className="p-2 rounded-lg bg-white border border-[#FED7AA]">
                <p className="text-[10px] text-[#6E675C]">
                  {copy.sellerComm} ({sellerSettlement.commissionRate}%)
                </p>
                <p className="font-mono font-black text-sm text-red-700" dir="ltr">
                  -{formatCurrency(sellerSettlement.commissionAmount, currency, language)}
                </p>
              </div>
              <div className="p-2 rounded-lg bg-white border border-emerald-300">
                <p className="text-[10px] text-[#6E675C]">{copy.sellerNet}</p>
                <p className="font-mono font-black text-sm text-emerald-800" dir="ltr">
                  {formatCurrency(sellerSettlement.netVendorAmount, currency, language)}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] pt-1">
              <span>
                {copy.payoutStatus}:{' '}
                <strong className="text-[#9A3412]">
                  {copy.payoutLabels[sellerSettlement.payoutStatus]}
                </strong>
              </span>
              <span className="text-[#7C2D12] font-semibold">{copy.sellerNotice}</span>
            </div>
          </div>
        )}

        {/* QR Code & Cryptographic Anti-Counterfeit Verification Block */}
        <div className="niapolor-print-avoid-break grid grid-cols-1 sm:grid-cols-12 gap-3.5 p-3.5 rounded-xl border border-[#8D733E] bg-[#F5F1E4]/95 items-center">
          <div className="sm:col-span-3 flex flex-col items-center justify-center bg-white p-2 rounded-lg border border-[#D8CEB8]">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR ${active.invoiceNumber}`}
                className="w-28 h-28 object-contain"
              />
            ) : (
              <div className="w-28 h-28 flex items-center justify-center text-[10px] font-mono text-[#6E675C]">
                QR...
              </div>
            )}
            <span className="mt-1 text-[8.5px] font-mono font-bold text-[#4A463F]" dir="ltr">
              {active.invoiceNumber}
            </span>
          </div>

          <div className="sm:col-span-9 space-y-1.5 text-[10.5px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-black text-[#111113] flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#8D733E]" />
                <span>{copy.verifyHeading}</span>
              </p>
              <span
                className="px-2 py-0.5 rounded bg-[#111113] text-[#F5EFE2] font-mono text-[9px] font-bold"
                dir="ltr"
              >
                {active.signatureAlgorithm} · {active.trustLevel}
              </span>
            </div>
            <p className="text-[#4A463F] leading-snug">{copy.verifyHint}</p>

            <div
              className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 pt-1 border-t border-[#D8CEB8] font-mono text-[9.5px] text-[#2E2C28]"
              dir="ltr"
            >
              <div className="truncate">
                <span className="text-[#6E675C]">{copy.keyId}: </span>
                <strong>{active.keyId}</strong>
              </div>
              <div className="truncate">
                <span className="text-[#6E675C]">{copy.fingerprint}: </span>
                <strong>{active.publicKeyFingerprint}</strong>
              </div>
              <div className="truncate">
                <span className="text-[#6E675C]">{copy.hash}: </span>
                <strong>{active.payloadHash.slice(0, 28)}…</strong>
              </div>
              <div className="truncate">
                <span className="text-[#6E675C]">{copy.sig}: </span>
                <strong>{active.signature.slice(0, 28)}…</strong>
              </div>
              <div className="sm:col-span-2 truncate">
                <span className="text-[#6E675C]">{copy.prevHash}: </span>
                <strong>
                  {active.previousVersionHash
                    ? `${active.previousVersionHash.slice(0, 28)}…`
                    : copy.genesis}
                </strong>
              </div>
            </div>

            <p className="text-[9px] text-[#6E675C] leading-snug pt-0.5">
              {active.trustLevel === 'ephemeral_preview' ? copy.previewNotice : copy.kmsNotice}
            </p>
          </div>
        </div>
      </div>

      {/* Bottom Banknote Micro-Text Security Track */}
      <div
        dir="ltr"
        className="relative z-10 bg-[#111113] text-[#E6D4A7] text-[7.5px] font-mono tracking-[0.16em] uppercase py-1 px-4 overflow-hidden whitespace-nowrap border-t border-[#8D733E]"
      >
        {microStripText.repeat(2)}
      </div>
    </div>
  );
};
