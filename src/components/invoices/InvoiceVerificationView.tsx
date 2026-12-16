import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  Search,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Lock,
  KeyRound,
  History,
  FileWarning,
  ArrowLeft,
  EyeOff,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { formatCurrency, parseCurrencyInput } from '../../lib/currency';
import {
  fetchPublicInvoiceKeyInfo,
  verifyInvoiceByRef,
  verifyInvoiceManual,
} from '../../lib/invoiceApi';
import type {
  InvoiceSignaturePublicInfo,
  InvoiceVerificationResult,
  InvoiceVerificationStatus,
  Language,
} from '../../types';

function readUrlVerificationParams(): {
  refFromPath: string;
  digestPrefix: string;
  sigPrefix: string;
  amount: string;
  serial: string;
} {
  if (typeof window === 'undefined') {
    return { refFromPath: '', digestPrefix: '', sigPrefix: '', amount: '', serial: '' };
  }
  const path = window.location.pathname.replace(/\/+$/, '');
  const prefix = '/verify-invoice/';
  let refFromPath = '';
  if (path.toLowerCase().startsWith(prefix)) {
    refFromPath = decodeURIComponent(path.slice(prefix.length)).trim();
  }
  const sp = new URLSearchParams(window.location.search);
  return {
    refFromPath: refFromPath || (sp.get('ref') || '').trim(),
    digestPrefix: (sp.get('h') || '').trim(),
    sigPrefix: (sp.get('s') || '').trim(),
    amount: (sp.get('amount') || '').trim(),
    serial: (sp.get('serial') || '').trim(),
  };
}

export const InvoiceVerificationView: React.FC = () => {
  const { language, setCurrentView, siteSettings } = useStore();
  const isRtl = language === 'ar';

  const [refInput, setRefInput] = useState<string>('');
  const [printedAmountInput, setPrintedAmountInput] = useState<string>('');
  const [printedSerialInput, setPrintedSerialInput] = useState<string>('');
  const [qrHashPrefix, setQrHashPrefix] = useState<string>('');
  const [qrSigPrefix, setQrSigPrefix] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [result, setResult] = useState<InvoiceVerificationResult | null>(null);
  const [publicKeyInfo, setPublicKeyInfo] = useState<InvoiceSignaturePublicInfo | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [showPem, setShowPem] = useState<boolean>(false);

  useEffect(() => {
    void fetchPublicInvoiceKeyInfo().then((info) => {
      if (info) setPublicKeyInfo(info);
    });

    const urlData = readUrlVerificationParams();
    if (urlData.digestPrefix) setQrHashPrefix(urlData.digestPrefix);
    if (urlData.sigPrefix) setQrSigPrefix(urlData.sigPrefix);
    if (urlData.amount) setPrintedAmountInput(urlData.amount);
    if (urlData.serial) setPrintedSerialInput(urlData.serial);

    if (urlData.refFromPath) {
      setRefInput(urlData.refFromPath);
      setLoading(true);
      void verifyInvoiceByRef(urlData.refFromPath, {
        digestPrefix: urlData.digestPrefix || undefined,
        sigPrefix: urlData.sigPrefix || undefined,
        checkAmount: urlData.amount || undefined,
        printedSerial: urlData.serial || undefined,
      }).then((res) => {
        setLoading(false);
        if (res.ok && res.verification) {
          setResult(res.verification);
        } else if (res.error) {
          setErrorMsg(res.error);
        }
      });
    }
  }, []);

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanRef = refInput.trim();
    if (!cleanRef) return;

    setErrorMsg('');
    setLoading(true);

    const parsedAmt = printedAmountInput.trim() ? parseCurrencyInput(printedAmountInput) : NaN;
    const checkAmountPayload =
      printedAmountInput.trim() && Number.isFinite(parsedAmt)
        ? String(parsedAmt)
        : printedAmountInput.trim() || undefined;

    const urlTarget = `/verify-invoice/${encodeURIComponent(cleanRef)}${
      qrHashPrefix ? `?h=${encodeURIComponent(qrHashPrefix)}` : ''
    }`;
    window.history.replaceState({}, '', urlTarget);

    const res = await verifyInvoiceManual({
      ref: cleanRef,
      digestPrefix: qrHashPrefix || undefined,
      sigPrefix: qrSigPrefix || undefined,
      checkAmount: checkAmountPayload,
      printedSerial: printedSerialInput.trim() || undefined,
    });

    setLoading(false);
    if (res.ok && res.verification) {
      setResult(res.verification);
    } else {
      setErrorMsg(res.error || 'تعذر إجراء التحقق.');
    }
  };

  const copy = {
    ar: {
      backStore: 'العودة إلى المتجر',
      title: 'بوابة التحقق المستقلة من أصالة الفواتير',
      subtitle:
        'نظام فحص تشفيري رسمي يعتمد على التوقيع الرقمي Ed25519 وسجل الإصدارات المتسلسل لكشف أي تزوير أو تعديل في الفواتير أو مبالغها.',
      refLabel: 'رقم الفاتورة أو الرقم التسلسلي أو مرجع التتبع',
      refPlaceholder: 'مثال: INV-2026-000001 أو NP-2026-000001 أو ECH-TN-...',
      amountLabel: 'مطابقة الإجمالي المطبوع في الورقة / PDF (اختياري لكشف التعديل)',
      amountPlaceholder: 'مثال: 1407.000 أو 1,407.000',
      serialLabel: 'الرقم التسلسلي المطبوع (اختياري)',
      serialPlaceholder: 'مثال: NP-2026-000001',
      verifyBtn: 'فحص الأصالة التشفيرية الآن',
      checking: 'جارٍ فحص التوقيع التشفيري وسلسلة التجزئة...',
      piiBadge: 'حماية الخصوصية: لا تعرض صفحة التحقق العامة اسم المشتري أو رقم هاتفه أو عنوانه.',
      verdicts: {
        authentic: {
          title: 'وثيقة أصلية وموثّقة تشفيرياً ✓',
          desc: 'التوقيع الرقمي Ed25519 وبصمة SHA-256 وسلسلة السجل والطلب الحي متطابقة تماماً دون أي تلاعب.',
        },
        cancelled: {
          title: 'فاتورة ملغاة / إشعار إرجاع رسمي',
          desc: 'الوثيقة صادرة وموقّعة رسمياً من NIAPOLOR ولكنها تعود لطلب ملغى أو مسترجع — غير صالحة كفاتورة مدفوعة سارية.',
        },
        superseded: {
          title: 'إصدار سابق تم استبداله بنسخة أحدث',
          desc: 'هذا الإصدار أصلي تاريخياً لكن تم إصدار نسخة أحدث محيّنة متسلسلة عنه.',
        },
        tampered: {
          title: 'تحذير أمني: تم اكتشاف تلاعب أو عدم تطابق في البيانات!',
          desc: 'توجد اختلافات بين النسخة المفحوصة والسجل الرسمي المختوم أو الطلب الحي في الخادم.',
        },
        forged: {
          title: 'تحذير حرج: وثيقة مزوّرة أو توقيع غير معترف به!',
          desc: 'التوقيع الرقمي أو معرّف المفتاح لا يتبع المفاتيح الرسمية المعتمدة لمنصة NIAPOLOR.',
        },
        not_found: {
          title: 'الوثيقة غير مسجلة في سجل NIAPOLOR',
          desc: 'لا توجد فاتورة صادرة بهذا المرجع في السجل الرسمي — تحقق من الرقم أو اعتبر المستند غير موثوق.',
        },
      } as Record<InvoiceVerificationStatus, { title: string; desc: string }>,
      checksTitle: 'نتائج الفحوصات التشفيرية المستقلة',
      checkLabels: {
        recordFound: 'وجود السجل الرسمي في خادم الفواتير',
        digestMatches: 'سلامة بصمة SHA-256 لجميع بنود الفاتورة',
        ed25519SignatureValid: 'صحة التوقيع الرقمي Ed25519',
        keyTrusted: 'اعتماد معرّف المفتاح العمومي لدى NIAPOLOR',
        hashChainValid: 'سلامة ربط الإصدارات المتسلسل (Hash Chain)',
        orderParityValid: 'تطابق المبالغ والحالة مع سجل الطلب الحي',
        qrDigestMatches: 'تطابق بصمة رمز QR الممسوح',
        printedAmountMatches: 'مطابقة المبلغ المطبوع للمبلغ الرسمي',
        printedSerialMatches: 'مطابقة الرقم التسلسلي المطبوع',
      },
      factsTitle: 'البيانات الموثّقة رسمياً (بدون كشف هوية العميل)',
      invoiceNo: 'رقم الفاتورة',
      serialNo: 'الرقم التسلسلي',
      trackingNo: 'مرجع الطلب',
      issuedAt: 'تاريخ الإصدار',
      docKind: 'نوع الوثيقة',
      orderStatus: 'حالة الطلب',
      paymentStatus: 'حالة الدفع',
      subtotal: 'المجموع الفرعي',
      discount: 'الخصم',
      tax: 'الضريبة',
      shipping: 'رسوم التوصيل',
      totalAmount: 'الإجمالي الرسمي النهائي',
      amountDue: 'المبلغ المستحق للدفع',
      paidSettled: 'مسددة بالكامل (0.000)',
      keyTitle: 'معلومات المفتاح العمومي وحفظ المفاتيح (Key Custody)',
      showPemBtn: 'عرض / إخفاء المفتاح العمومي (PEM)',
      chainTitle: 'سلسلة إصدارات هذه الفاتورة',
    },
    fr: {
      backStore: 'Retour à la boutique',
      title: 'Portail Indépendant de Vérification des Factures',
      subtitle:
        'Contrôle cryptographique officiel par signature Ed25519 et registre chaîné pour détecter toute falsification ou modification de montant.',
      refLabel: 'N° Facture, N° Série ou Référence de suivi',
      refPlaceholder: 'Ex : INV-2026-000001 ou NP-2026-000001 ou ECH-TN-...',
      amountLabel: 'Contrôler le montant imprimé sur papier / PDF (Optionnel)',
      amountPlaceholder: 'Ex : 1407.000 ou 1,407.000',
      serialLabel: 'N° de série imprimé (Optionnel)',
      serialPlaceholder: 'Ex : NP-2026-000001',
      verifyBtn: 'Vérifier l’authenticité maintenant',
      checking: 'Vérification Ed25519 et chaîne de hachage en cours...',
      piiBadge: 'Confidentialité : la vérification publique ne divulgue jamais le nom, téléphone ou adresse du client.',
      verdicts: {
        authentic: {
          title: 'Document Authentique & Certifié ✓',
          desc: 'La signature Ed25519, l’empreinte SHA-256, la chaîne de versions et les totaux serveur concordent intégralement.',
        },
        cancelled: {
          title: 'Facture Annulée / Avis d’Avoir Officiel',
          desc: 'Document officiellement signé par NIAPOLOR indiquant une commande annulée ou retournée.',
        },
        superseded: {
          title: 'Ancienne Version Remplacée',
          desc: 'Ce document est authentique mais a été remplacé par une version ultérieure dans le registre.',
        },
        tampered: {
          title: 'ALERTE ALTÉRATION : Données ou montant modifiés !',
          desc: 'Une divergence a été détectée entre la copie inspectée et le registre cryptographique ou la commande.',
        },
        forged: {
          title: 'ALERTE CONTREFAÇON : Signature ou clé non reconnue !',
          desc: 'La signature numérique ne correspond à aucune clé publique officielle NIAPOLOR.',
        },
        not_found: {
          title: 'Document Introuvable dans le Registre Officiel',
          desc: 'Aucune facture officielle ne correspond à cette référence — considérez ce document comme non vérifié.',
        },
      },
      checksTitle: 'Contrôles Cryptographiques Détaillés',
      checkLabels: {
        recordFound: 'Enregistrement présent dans le registre officiel',
        digestMatches: 'Intégrité du condensat SHA-256',
        ed25519SignatureValid: 'Validité de la signature Ed25519',
        keyTrusted: 'Clé de signature reconnue par NIAPOLOR',
        hashChainValid: 'Intégrité de la chaîne de versions',
        orderParityValid: 'Cohérence avec la commande serveur en direct',
        qrDigestMatches: 'Correspondance de l’empreinte QR',
        printedAmountMatches: 'Concordance du montant imprimé',
        printedSerialMatches: 'Concordance du N° de série imprimé',
      },
      factsTitle: 'Données Officielles Certifiées (Sans PII client)',
      invoiceNo: 'N° Facture',
      serialNo: 'N° Série',
      trackingNo: 'N° Commande',
      issuedAt: 'Date d’émission',
      docKind: 'Type',
      orderStatus: 'Statut commande',
      paymentStatus: 'Statut paiement',
      subtotal: 'Sous-total',
      discount: 'Remise',
      tax: 'Taxes',
      shipping: 'Livraison',
      totalAmount: 'Total Officiel',
      amountDue: 'Reste à payer',
      paidSettled: 'Acquitté (0.000)',
      keyTitle: 'Clé Publique & Garde des Clés (Key Custody)',
      showPemBtn: 'Afficher / Masquer la clé publique PEM',
      chainTitle: 'Chaîne des versions de cette facture',
    },
    en: {
      backStore: 'Back to Store',
      title: 'Independent Digital Invoice Verification Portal',
      subtitle:
        'Public cryptographic verification powered by Ed25519 digital signatures and hash-chained registry parity to detect any forgery or tampering.',
      refLabel: 'Invoice No., Serial No., or Order Tracking Ref',
      refPlaceholder: 'e.g. INV-2026-000001 or NP-2026-000001 or ECH-TN-...',
      amountLabel: 'Cross-Check Printed Paper / PDF Total (Optional Anti-Tamper Check)',
      amountPlaceholder: 'e.g. 1407.000 or 1,407.000',
      serialLabel: 'Printed Serial Number (Optional)',
      serialPlaceholder: 'e.g. NP-2026-000001',
      verifyBtn: 'Verify Cryptographic Authenticity',
      checking: 'Verifying Ed25519 signature and hash chain...',
      piiBadge: 'Privacy Shield: Public verification never exposes customer name, phone number, email, or street address.',
      verdicts: {
        authentic: {
          title: 'Authentic Cryptographically Certified Document ✓',
          desc: 'Ed25519 signature, canonical SHA-256 digest, version hash chain, and live order parity are 100% valid.',
        },
        cancelled: {
          title: 'Certified Cancelled / Voided Invoice',
          desc: 'This document is legitimately signed by NIAPOLOR as a cancellation or refund notice.',
        },
        superseded: {
          title: 'Historical Version Superseded',
          desc: 'Cryptographically valid historical version; a newer chained version is active.',
        },
        tampered: {
          title: 'SECURITY ALERT: Data or Amount Tampering Detected!',
          desc: 'A mismatch was found between the checked document/amount and the sealed ledger or live order.',
        },
        forged: {
          title: 'CRITICAL FORGERY ALERT: Invalid Signature or Untrusted Key!',
          desc: 'Signature verification failed or used an untrusted signing key not recognized by NIAPOLOR.',
        },
        not_found: {
          title: 'Invoice Not Found in Official NIAPOLOR Registry',
          desc: 'No record exists for this reference. Do not trust unverified documents.',
        },
      },
      checksTitle: 'Granular Cryptographic Verification Checks',
      checkLabels: {
        recordFound: 'Record present in append-only registry',
        digestMatches: 'SHA-256 canonical payload integrity',
        ed25519SignatureValid: 'Ed25519 cryptographic signature validity',
        keyTrusted: 'Signing key trusted by NIAPOLOR verifier',
        hashChainValid: 'Multi-version hash chain unbroken',
        orderParityValid: 'Live order totals & status parity match',
        qrDigestMatches: 'Scanned QR digest matches signed hash',
        printedAmountMatches: 'Printed paper/PDF total matches ledger',
        printedSerialMatches: 'Printed serial number matches ledger',
      },
      factsTitle: 'Verified Ledger Facts (Zero Customer PII)',
      invoiceNo: 'Invoice No.',
      serialNo: 'Serial No.',
      trackingNo: 'Order Tracking',
      issuedAt: 'Issued At',
      docKind: 'Document Kind',
      orderStatus: 'Order Status',
      paymentStatus: 'Payment Status',
      subtotal: 'Subtotal',
      discount: 'Discount',
      tax: 'Tax / VAT',
      shipping: 'Shipping Fee',
      totalAmount: 'Official Grand Total',
      amountDue: 'Amount Due',
      paidSettled: 'Settled in Full (0.000)',
      keyTitle: 'Public Key & Custody Boundary Info',
      showPemBtn: 'Show / Hide Ed25519 Public Key PEM',
      chainTitle: 'Invoice Version Lineage',
    },
  }[language as Language];

  const secInfo = result?.publicSecurityInfo || publicKeyInfo;

  const verdictStyle = (st: InvoiceVerificationStatus) => {
    switch (st) {
      case 'authentic':
        return 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-400 dark:border-emerald-500/40 text-emerald-900 dark:text-emerald-200';
      case 'cancelled':
      case 'superseded':
        return 'bg-amber-50 dark:bg-amber-500/10 border-amber-400 dark:border-amber-500/40 text-amber-950 dark:text-amber-200';
      case 'tampered':
      case 'forged':
      case 'not_found':
      default:
        return 'bg-red-50 dark:bg-red-500/10 border-red-500/60 dark:border-red-500/50 text-red-900 dark:text-red-200';
    }
  };

  const renderCheckPill = (label: string, val: boolean | null) => {
    if (val === null) return null;
    return (
      <div
        className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-xs ${
          val
            ? 'bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-900 dark:text-emerald-200'
            : 'bg-red-50/80 dark:bg-red-500/10 border-red-300 dark:border-red-500/40 text-red-900 dark:text-red-200 font-bold'
        }`}
      >
        <span>{label}</span>
        {val ? (
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
        ) : (
          <XCircle className="w-4 h-4 text-red-600 shrink-0" />
        )}
      </div>
    );
  };

  return (
    <section
      dir={isRtl ? 'rtl' : 'ltr'}
      className="max-w-4xl mx-auto px-3 sm:px-6 py-8 sm:py-12 space-y-6"
    >
      {/* Back + Hero Banknote Header */}
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => {
            window.history.pushState({}, '', '/');
            setCurrentView('store');
          }}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#6B665F] dark:text-[#A19E97] hover:text-[#FF6B00] cursor-pointer"
        >
          <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} />
          <span>{copy.backStore}</span>
        </button>

        <div className="relative overflow-hidden rounded-3xl border-2 border-[#8D733E] bg-[#FDFCF8] dark:bg-[#131317] p-5 sm:p-8 shadow-lg">
          <div className="flex flex-wrap items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-[#111113] border border-[#8D733E] p-2 flex items-center justify-center shrink-0">
              <img
                src={siteSettings.logoUrl?.trim() || '/assets/images/niapolor-emblem.webp'}
                alt="NIAPOLOR"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="space-y-1 flex-1 min-w-[220px]">
              <h1 className="text-lg sm:text-2xl font-black text-[#111113] dark:text-[#F7F6F3]">
                {copy.title}
              </h1>
              <p className="text-xs text-[#5A5854] dark:text-[#B5B0A8] leading-relaxed">
                {copy.subtitle}
              </p>
            </div>
          </div>

          <div className="mt-4 px-3 py-2 rounded-xl bg-[#F6F2E7] dark:bg-[#1A1A22] border border-[#D8CEB8] dark:border-[#2C2C38] flex items-center gap-2 text-[11px] font-semibold text-[#5A5854] dark:text-[#B5B0A8]">
            <EyeOff className="w-4 h-4 text-[#FF6B00] shrink-0" />
            <span>{copy.piiBadge}</span>
          </div>
        </div>
      </div>

      {/* Verification Search / Manual Anti-Tamper Cross-Check Form */}
      <form
        onSubmit={handleManualSubmit}
        className="rounded-3xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#262630] p-5 sm:p-6 space-y-4 shadow-sm"
      >
        <div className="space-y-1.5">
          <label className="block text-xs font-extrabold text-[#111113] dark:text-[#F7F6F3]">
            {copy.refLabel}
          </label>
          <input
            type="text"
            value={refInput}
            onChange={(e) => setRefInput(e.target.value)}
            placeholder={copy.refPlaceholder}
            dir="ltr"
            required
            className="w-full px-4 py-3 rounded-2xl bg-[#FAF9F7] dark:bg-[#1A1A22] border border-[#D6D0C4] dark:border-[#2C2C38] text-sm font-mono text-[#111113] dark:text-[#F7F6F3] focus:outline-none focus:border-[#FF6B00]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold text-[#5A5854] dark:text-[#B5B0A8]">
              {copy.amountLabel}
            </label>
            <input
              type="text"
              inputMode="decimal"
              dir="ltr"
              value={printedAmountInput}
              onChange={(e) => setPrintedAmountInput(e.target.value)}
              placeholder={copy.amountPlaceholder}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#FAF9F7] dark:bg-[#1A1A22] border border-[#D6D0C4] dark:border-[#2C2C38] text-xs font-mono text-[#111113] dark:text-[#F7F6F3] focus:outline-none focus:border-[#FF6B00]"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold text-[#5A5854] dark:text-[#B5B0A8]">
              {copy.serialLabel}
            </label>
            <input
              type="text"
              dir="ltr"
              value={printedSerialInput}
              onChange={(e) => setPrintedSerialInput(e.target.value)}
              placeholder={copy.serialPlaceholder}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#FAF9F7] dark:bg-[#1A1A22] border border-[#D6D0C4] dark:border-[#2C2C38] text-xs font-mono text-[#111113] dark:text-[#F7F6F3] focus:outline-none focus:border-[#FF6B00]"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full sm:w-auto px-6 py-3 rounded-2xl bg-[#FF6B00] hover:bg-[#E05E00] disabled:opacity-60 text-white text-xs font-black flex items-center justify-center gap-2 cursor-pointer transition-colors"
        >
          <Search className="w-4 h-4" />
          <span>{loading ? copy.checking : copy.verifyBtn}</span>
        </button>

        {errorMsg && (
          <p className="text-xs font-bold text-red-600 dark:text-red-400">{errorMsg}</p>
        )}
      </form>

      {/* Verification Output */}
      {result && (
        <div className="space-y-5 animate-fadeIn">
          {/* Verdict Banner */}
          <div className={`rounded-3xl border-2 p-5 sm:p-6 space-y-2 ${verdictStyle(result.status)}`}>
            <div className="flex items-start gap-3">
              {result.status === 'authentic' ? (
                <ShieldCheck className="w-7 h-7 text-emerald-600 shrink-0 mt-0.5" />
              ) : result.status === 'cancelled' || result.status === 'superseded' ? (
                <AlertTriangle className="w-7 h-7 text-amber-600 shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="w-7 h-7 text-red-600 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1">
                <h2 className="text-base sm:text-lg font-black">
                  {copy.verdicts[result.status]?.title}
                </h2>
                <p className="text-xs leading-relaxed opacity-90">
                  {copy.verdicts[result.status]?.desc}
                </p>
              </div>
            </div>

            {result.reasons.length > 0 && (
              <ul className="mt-3 pt-3 border-t border-current/15 space-y-1 text-xs font-semibold">
                {result.reasons.map((r, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <FileWarning className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{r}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Cryptographic Checks Grid */}
          <div className="rounded-3xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#262630] p-5 space-y-3">
            <h3 className="text-xs font-black uppercase tracking-wider text-[#FF6B00] flex items-center gap-1.5">
              <Lock className="w-4 h-4" />
              <span>{copy.checksTitle}</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {renderCheckPill(copy.checkLabels.recordFound, result.checks.recordFound)}
              {renderCheckPill(copy.checkLabels.digestMatches, result.checks.digestMatches)}
              {renderCheckPill(copy.checkLabels.ed25519SignatureValid, result.checks.ed25519SignatureValid)}
              {renderCheckPill(copy.checkLabels.keyTrusted, result.checks.keyTrusted)}
              {renderCheckPill(copy.checkLabels.hashChainValid, result.checks.hashChainValid)}
              {renderCheckPill(copy.checkLabels.orderParityValid, result.checks.orderParityValid)}
              {renderCheckPill(copy.checkLabels.qrDigestMatches, result.checks.qrDigestMatches)}
              {renderCheckPill(copy.checkLabels.printedAmountMatches, result.checks.printedAmountMatches)}
              {renderCheckPill(copy.checkLabels.printedSerialMatches, result.checks.printedSerialMatches)}
            </div>
          </div>

          {/* Certified Financial Snapshot (Zero PII) */}
          {result.checks.recordFound && result.invoiceNumber && (
            <div className="rounded-3xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#262630] p-5 space-y-4">
              <h3 className="text-xs font-black uppercase tracking-wider text-[#111113] dark:text-[#F7F6F3]">
                {copy.factsTitle}
              </h3>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-2xl bg-[#FAF9F7] dark:bg-[#1A1A22]">
                  <p className="text-[10px] text-[#7A756D]">{copy.invoiceNo}</p>
                  <p className="font-mono font-black mt-0.5" dir="ltr">{result.invoiceNumber}</p>
                </div>
                <div className="p-3 rounded-2xl bg-[#FAF9F7] dark:bg-[#1A1A22]">
                  <p className="text-[10px] text-[#7A756D]">{copy.serialNo}</p>
                  <p className="font-mono font-black text-[#8B2500] dark:text-[#FF8A3D] mt-0.5" dir="ltr">
                    {result.serialNumber}
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-[#FAF9F7] dark:bg-[#1A1A22]">
                  <p className="text-[10px] text-[#7A756D]">{copy.trackingNo}</p>
                  <p className="font-mono font-bold mt-0.5" dir="ltr">{result.trackingNumber}</p>
                </div>
                <div className="p-3 rounded-2xl bg-[#FAF9F7] dark:bg-[#1A1A22]">
                  <p className="text-[10px] text-[#7A756D]">{copy.issuedAt}</p>
                  <p className="font-semibold mt-0.5">
                    {result.issuedAt
                      ? new Date(result.issuedAt).toLocaleString(
                          language === 'fr' ? 'fr-TN' : language === 'en' ? 'en-GB' : 'ar-TN'
                        )
                      : '-'}
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-[#FAF9F7] dark:bg-[#1A1A22]">
                  <p className="text-[10px] text-[#7A756D]">{copy.orderStatus}</p>
                  <p className="font-bold mt-0.5">{result.orderStatus}</p>
                </div>
                <div className="p-3 rounded-2xl bg-[#FAF9F7] dark:bg-[#1A1A22]">
                  <p className="text-[10px] text-[#7A756D]">{copy.paymentStatus}</p>
                  <p className="font-bold mt-0.5">{result.paymentStatus}</p>
                </div>
              </div>

              {typeof result.totalAmount === 'number' && (
                <div className="p-4 rounded-2xl border border-[#8D733E]/45 bg-[#FDFCF8] dark:bg-[#18181E] grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                  <div>
                    <p className="text-[10px] text-[#7A756D]">{copy.subtotal}</p>
                    <p className="font-mono font-bold" dir="ltr">
                      {formatCurrency(result.subtotal || 0, result.currency || 'TND', language)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[#7A756D]">{copy.discount}</p>
                    <p className="font-mono font-bold" dir="ltr">
                      -{formatCurrency(result.discount || 0, result.currency || 'TND', language)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[#7A756D]">{copy.shipping}</p>
                    <p className="font-mono font-bold" dir="ltr">
                      {formatCurrency(result.shippingFee || 0, result.currency || 'TND', language)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[#7A756D]">{copy.totalAmount}</p>
                    <p className="font-mono font-black text-sm text-[#FF6B00]" dir="ltr">
                      {formatCurrency(result.totalAmount, result.currency || 'TND', language)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[#7A756D]">{copy.amountDue}</p>
                    <p className="font-mono font-black" dir="ltr">
                      {result.amountDue === 0
                        ? copy.paidSettled
                        : formatCurrency(result.amountDue || 0, result.currency || 'TND', language)}
                    </p>
                  </div>
                </div>
              )}

              {/* Version Lineage */}
              {result.versionHistory.length > 0 && (
                <div className="space-y-2 pt-2">
                  <p className="text-[11px] font-black text-[#5A5854] dark:text-[#B5B0A8] flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-[#FF6B00]" />
                    <span>{copy.chainTitle}</span>
                  </p>
                  <div className="space-y-1.5">
                    {result.versionHistory.map((vh) => (
                      <div
                        key={vh.invoiceNumber}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#FAF9F7] dark:bg-[#1A1A22] text-[11px] font-mono"
                        dir="ltr"
                      >
                        <span className="font-bold">
                          v{vh.version} · {vh.invoiceNumber} ({vh.serialNumber})
                        </span>
                        <span className="text-[#6E675C]">SHA256: {vh.payloadHashPrefix}…</span>
                        <span
                          className={`font-sans font-bold ${
                            vh.isActive ? 'text-emerald-600' : 'text-[#7A756D]'
                          }`}
                        >
                          {vh.isActive ? 'ACTIVE ✓' : 'SUPERSEDED'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Public Key & Custody Transparency Box */}
      {secInfo && (
        <div className="rounded-3xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#262630] p-5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-black text-[#111113] dark:text-[#F7F6F3] flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 text-[#FF6B00]" />
              <span>{copy.keyTitle}</span>
            </h3>
            <span className="px-2.5 py-0.5 rounded-lg bg-[#111113] text-white font-mono text-[10px]" dir="ltr">
              {secInfo.algorithm} · {secInfo.trustLevel}
            </span>
          </div>

          <p className="text-[#5A5854] dark:text-[#B5B0A8] leading-relaxed">
            {secInfo.keyCustodyNotice[language] || secInfo.keyCustodyNotice.ar}
          </p>

          <div className="flex flex-wrap gap-4 font-mono text-[11px]" dir="ltr">
            <span>Key ID: <strong>{secInfo.keyId}</strong></span>
            <span>Fingerprint: <strong>{secInfo.publicKeyFingerprint}</strong></span>
          </div>

          <button
            type="button"
            onClick={() => setShowPem((p) => !p)}
            className="text-[11px] font-bold text-[#FF6B00] hover:underline cursor-pointer"
          >
            {copy.showPemBtn}
          </button>

          {showPem && (
            <pre
              dir="ltr"
              className="p-3 rounded-xl bg-[#0B0B0D] text-[#E6D4A7] text-[10px] font-mono overflow-x-auto select-all"
            >
              {secInfo.publicKeyPem}
            </pre>
          )}
        </div>
      )}
    </section>
  );
};
