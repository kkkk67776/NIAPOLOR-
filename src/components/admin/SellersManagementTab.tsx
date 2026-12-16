import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  CheckCircle2,
  Copy,
  Download,
  Edit,
  KeyRound,
  PackageCheck,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  Store,
  Trash2,
  Upload,
  UserCheck,
  UserX,
  Wallet,
  X,
} from 'lucide-react';
import { TUNISIAN_GOVERNORATES, getGovernorateName } from '../../data/governorates';
import { handleStoreImageError } from '../../lib/imageFallback';
import { formatAmount } from '../../lib/currency';
import { uploadProductImageToCloud } from '../../lib/mediaUpload';
import {
  AdminPaymentOverviewResponse,
  fetchAdminPaymentOverview,
  settleAdminVendorPayout,
} from '../../lib/payments';
import {
  AdminSellersOverviewResponse,
  createAdminSellerServer,
  deleteAdminSellerServer,
  downloadCsvFile,
  EnrichedAdminSeller,
  fetchAdminSellersOverview,
  resetAdminSellerPasswordServer,
  reviewSellerProductServer,
  updateAdminSellerServer,
} from '../../lib/sellerApi';
import type {
  Language,
  Product,
  SellerAccountStatus,
  SellerPermissions,
  SiteSettings,
  VendorSettlementRecord,
} from '../../types';

interface SellersManagementTabProps {
  language: Language;
  siteSettings?: SiteSettings;
  onRefreshCatalog: () => Promise<unknown> | void;
  onDeleteProduct?: (productId: string) => Promise<{ ok: boolean; error?: string }>;
}

type SubTab = 'accounts' | 'approvals' | 'settlements' | 'reports';

const DEFAULT_PERMS: SellerPermissions = {
  canAddProducts: true,
  canEditProducts: true,
  canDeleteProducts: false,
  canUpdateOrderStatus: true,
  requiresProductApproval: false,
};

export const SellersManagementTab: React.FC<SellersManagementTabProps> = ({
  language,
  siteSettings,
  onRefreshCatalog,
  onDeleteProduct,
}) => {
  const [subTab, setSubTab] = useState<SubTab>('accounts');
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<AdminSellersOverviewResponse | null>(null);
  const [paymentOverview, setPaymentOverview] = useState<AdminPaymentOverviewResponse | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Revealed temporary credentials after creation/reset (never cached permanently)
  const [credentialReveal, setCredentialReveal] = useState<{
    title: string;
    identifier: string;
    password: string;
    storeName: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Add / Edit Seller Modal
  const [showSellerModal, setShowSellerModal] = useState(false);
  const [editingSeller, setEditingSeller] = useState<EnrichedAdminSeller | null>(null);
  const [linkMode, setLinkMode] = useState<'existing' | 'new'>('existing');
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [storeName, setStoreName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [governorate, setGovernorate] = useState('tunis');
  const [address, setAddress] = useState('');
  const [logo, setLogo] = useState('');
  const [logoUploading, setLogoUploading] = useState(false);
  const [initialPassword, setInitialPassword] = useState('');
  const [status, setStatus] = useState<SellerAccountStatus>('active');
  const [commissionOverride, setCommissionOverride] = useState('');
  const [permissions, setPermissions] = useState<SellerPermissions>(DEFAULT_PERMS);
  const [savingSeller, setSavingSeller] = useState(false);
  const [modalError, setModalError] = useState('');

  // Reset Password Modal
  const [resetTarget, setResetTarget] = useState<EnrichedAdminSeller | null>(null);
  const [resetCustomPwd, setResetCustomPwd] = useState('');
  const [resetBusy, setResetBusy] = useState(false);

  // Settle Payout Modal
  const [settleTarget, setSettleTarget] = useState<EnrichedAdminSeller | null>(null);
  const [settleNote, setSettleNote] = useState('');
  const [settleBusy, setSettleBusy] = useState(false);

  // Delete Seller Modal
  const [deleteTarget, setDeleteTarget] = useState<EnrichedAdminSeller | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Product review busy
  const [reviewBusyId, setReviewBusyId] = useState<string | null>(null);

  // Owner Financial Reports Filters & Print state
  const [reportFrom, setReportFrom] = useState('');
  const [reportTo, setReportTo] = useState('');
  const [reportVendorId, setReportVendorId] = useState('all');
  const [printingMode, setPrintingMode] = useState<'none' | 'report' | 'settlement'>('none');
  const [printingSettlement, setPrintingSettlement] = useState<VendorSettlementRecord | null>(null);

  const currency = overview?.currency || paymentOverview?.config?.currency || 'TND';

  const notify = (type: 'ok' | 'err', text: string) => {
    setBanner({ type, text });
    window.setTimeout(() => setBanner(null), 5500);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    const [sellersRes, payRes] = await Promise.all([
      fetchAdminSellersOverview(),
      fetchAdminPaymentOverview().catch(() => null),
    ]);
    if (sellersRes.ok && sellersRes.data) {
      setOverview(sellersRes.data);
    } else if (sellersRes.error) {
      setBanner({ type: 'err', text: sellersRes.error });
    }
    if (payRes) {
      setPaymentOverview(payRes);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const onAfterPrint = () => {
      document.body.classList.remove('niapolor-printing-invoice');
      setPrintingMode('none');
      setPrintingSettlement(null);
    };
    window.addEventListener('afterprint', onAfterPrint);
    return () => {
      window.removeEventListener('afterprint', onAfterPrint);
      document.body.classList.remove('niapolor-printing-invoice');
    };
  }, []);

  const triggerA4Print = (mode: 'report' | 'settlement', settlement?: VendorSettlementRecord) => {
    setPrintingMode(mode);
    setPrintingSettlement(settlement || null);
    document.body.classList.add('niapolor-printing-invoice');
    window.setTimeout(() => {
      window.print();
    }, 80);
  };

  const copyText = async (key: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const companies = overview?.companies || [];
  const sellers = overview?.sellers || [];
  const pendingProducts = overview?.pendingProducts || [];
  const vendorSettlements = overview?.vendorSettlements || [];

  const linkedCompanyIds = useMemo(() => new Set(sellers.map((s) => s.vendorId)), [sellers]);
  const unlinkedCompanies = useMemo(
    () => companies.filter((c) => !linkedCompanyIds.has(c.id)),
    [companies, linkedCompanyIds]
  );

  const openCreateModal = () => {
    setEditingSeller(null);
    setModalError('');
    const firstAvail = unlinkedCompanies[0] || companies[0];
    if (firstAvail && !linkedCompanyIds.has(firstAvail.id)) {
      setLinkMode('existing');
      setSelectedCompanyId(firstAvail.id);
      setStoreName(firstAvail.name);
      setOwnerName(firstAvail.name);
      setEmail(firstAvail.email || '');
      setPhone(firstAvail.phone || '');
      setGovernorate(firstAvail.governorate || 'tunis');
      setAddress(firstAvail.address || '');
      setLogo(firstAvail.logo || '');
    } else {
      setLinkMode('new');
      setSelectedCompanyId('');
      setStoreName('');
      setOwnerName('');
      setEmail('');
      setPhone('');
      setGovernorate('tunis');
      setAddress('');
      setLogo('');
    }
    setInitialPassword('');
    setStatus('active');
    setCommissionOverride('');
    setPermissions({ ...DEFAULT_PERMS });
    setShowSellerModal(true);
  };

  const openEditModal = (seller: EnrichedAdminSeller) => {
    setEditingSeller(seller);
    setModalError('');
    setStoreName(seller.storeName);
    setOwnerName(seller.ownerName);
    setEmail(seller.email);
    setPhone(seller.phone);
    setGovernorate(seller.governorate || 'tunis');
    setAddress(seller.address || '');
    setLogo(seller.logo || '');
    setStatus(seller.status);
    setCommissionOverride(
      typeof seller.commissionRateOverride === 'number' ? String(seller.commissionRateOverride) : ''
    );
    setPermissions({ ...seller.permissions });
    setShowSellerModal(true);
  };

  const handleSelectExistingCompany = (companyId: string) => {
    setSelectedCompanyId(companyId);
    const comp = companies.find((c) => c.id === companyId);
    if (comp) {
      setStoreName(comp.name);
      setOwnerName((prev) => prev || comp.name);
      setEmail(comp.email || '');
      setPhone(comp.phone || '');
      setGovernorate(comp.governorate || 'tunis');
      setAddress(comp.address || '');
      setLogo(comp.logo || '');
    }
  };

  const handleUploadSellerLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLogoUploading(true);
    setModalError('');
    try {
      const uploaded = await uploadProductImageToCloud(file);
      setLogo(uploaded.url);
    } catch (err: any) {
      setModalError(err?.message || 'فشل رفع شعار البائع.');
    } finally {
      setLogoUploading(false);
    }
  };

  const handleSaveSeller = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');
    if (!storeName.trim() || !ownerName.trim() || !email.trim() || !phone.trim()) {
      setModalError('يرجى إدخال اسم المتجر واسم المسؤول والبريد الإلكتروني ورقم الهاتف.');
      return;
    }

    const parsedComm =
      commissionOverride.trim() === '' ? null : Number(commissionOverride.trim());
    if (
      parsedComm !== null &&
      (!Number.isFinite(parsedComm) || parsedComm < 0 || parsedComm > 60)
    ) {
      setModalError('نسبة العمولة يجب أن تكون بين 0% و 60%.');
      return;
    }

    setSavingSeller(true);
    if (editingSeller) {
      const res = await updateAdminSellerServer(editingSeller.id, {
        storeName: storeName.trim(),
        ownerName: ownerName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        governorate,
        address: address.trim(),
        logo: logo.trim(),
        status,
        permissions,
        commissionRateOverride: parsedComm,
      });
      setSavingSeller(false);
      if (!res.ok) {
        setModalError(res.error || 'تعذر تحديث بيانات البائع.');
        return;
      }
      setShowSellerModal(false);
      notify('ok', `تم تحديث حساب البائع «${storeName.trim()}» وصلاحياته بنجاح ✓`);
      await Promise.all([loadData(), onRefreshCatalog()]);
    } else {
      const res = await createAdminSellerServer({
        ...(linkMode === 'existing' && selectedCompanyId ? { vendorId: selectedCompanyId } : {}),
        storeName: storeName.trim(),
        ownerName: ownerName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        governorate,
        address: address.trim(),
        logo: logo.trim(),
        ...(initialPassword.trim() ? { password: initialPassword.trim() } : {}),
        status,
        permissions,
        commissionRateOverride: parsedComm,
      });
      setSavingSeller(false);
      if (!res.ok || !res.seller) {
        setModalError(res.error || 'تعذر إنشاء حساب البائع.');
        return;
      }
      setShowSellerModal(false);
      if (res.initialPassword) {
        setCredentialReveal({
          title: 'تم إنشاء حساب البائع بنجاح',
          identifier: res.seller.email,
          password: res.initialPassword,
          storeName: res.seller.storeName,
        });
      }
      notify('ok', `تم تفعيل حساب البائع «${res.seller.storeName}» في بوابة البائعين ✓`);
      await Promise.all([loadData(), onRefreshCatalog()]);
    }
  };

  const handleToggleSellerStatus = async (seller: EnrichedAdminSeller) => {
    const nextStatus: SellerAccountStatus = seller.status === 'active' ? 'suspended' : 'active';
    const res = await updateAdminSellerServer(seller.id, { status: nextStatus });
    if (!res.ok) {
      notify('err', res.error || 'تعذر تغيير حالة الحساب.');
      return;
    }
    notify(
      'ok',
      nextStatus === 'active'
        ? `تم تفعيل حساب «${seller.storeName}» ✓`
        : `تم تعليق حساب «${seller.storeName}» وإلغاء جلساته.`
    );
    await loadData();
  };

  const handleResetPasswordConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetBusy(true);
    const res = await resetAdminSellerPasswordServer(
      resetTarget.id,
      resetCustomPwd.trim() || undefined
    );
    setResetBusy(false);
    if (!res.ok || !res.temporaryPassword) {
      notify('err', res.error || 'تعذر إعادة تعيين كلمة المرور.');
      return;
    }
    setCredentialReveal({
      title: 'تم تعيين كلمة مرور جديدة للبائع',
      identifier: resetTarget.email,
      password: res.temporaryPassword,
      storeName: resetTarget.storeName,
    });
    setResetTarget(null);
    setResetCustomPwd('');
    await loadData();
  };

  const handleSettlePayoutConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleTarget) return;
    setSettleBusy(true);
    const res = await settleAdminVendorPayout(
      settleTarget.vendorId,
      settleNote.trim() || `تسوية مستحقات البائع ${settleTarget.storeName} من لوحة الإدارة`
    );
    setSettleBusy(false);
    if (!res.ok) {
      notify('err', res.error || 'تعذر تسجيل تسوية البائع.');
      return;
    }
    notify(
      'ok',
      `تم صرف وتسوية ${formatAmount(res.settledTotal || 0)} ${currency} لصالح «${settleTarget.storeName}» ✓`
    );
    setSettleTarget(null);
    setSettleNote('');
    await loadData();
  };

  const handleDeleteSellerConfirm = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    const res = await deleteAdminSellerServer(deleteTarget.id);
    setDeleteBusy(false);
    if (!res.ok) {
      notify('err', res.error || 'تعذر حذف حساب البائع.');
      return;
    }
    notify('ok', `تم حذف حساب البائع «${deleteTarget.storeName}» مع الاحتفاظ بسجلات الطلبات المحاسبية.`);
    setDeleteTarget(null);
    await loadData();
  };

  const handleReviewProduct = async (
    product: Product,
    decision: 'approve' | 'reject' | 'clear_delete_request'
  ) => {
    setReviewBusyId(product.id);
    const res = await reviewSellerProductServer(product.id, decision);
    setReviewBusyId(null);
    if (!res.ok) {
      notify('err', res.error || 'تعذر تنفيذ قرار المراجعة.');
      return;
    }
    notify(
      'ok',
      decision === 'approve'
        ? `تم اعتماد ونشر المنتج «${product.name.ar}» بالمتجر ✓`
        : decision === 'reject'
        ? `تم رفض نشر المنتج «${product.name.ar}».`
        : `تم رفض طلب حذف المنتج «${product.name.ar}» وإبقاؤه بالكاتالوج.`
    );
    await Promise.all([loadData(), onRefreshCatalog()]);
  };

  const handleApproveDeleteProduct = async (product: Product) => {
    if (!onDeleteProduct) return;
    setReviewBusyId(product.id);
    const res = await onDeleteProduct(product.id);
    setReviewBusyId(null);
    if (!res.ok) {
      notify('err', res.error || 'تعذر حذف المنتج.');
      return;
    }
    notify('ok', `تمت الموافقة على حذف المنتج «${product.name.ar}» نهائياً ✓`);
    await Promise.all([loadData(), onRefreshCatalog()]);
  };

  const filteredSellers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sellers;
    return sellers.filter(
      (s) =>
        s.storeName.toLowerCase().includes(q) ||
        s.ownerName.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q) ||
        s.vendorId.toLowerCase().includes(q)
    );
  }, [sellers, searchQuery]);

  const kpis = useMemo(() => {
    const activeCount = sellers.filter((s) => s.status === 'active').length;
    const grossTotal = sellers.reduce((sum, s) => sum + s.grossTotal, 0);
    const commissionTotal = sellers.reduce((sum, s) => sum + s.commissionTotal, 0);
    const netEligible = sellers.reduce((sum, s) => sum + s.netEligible, 0);
    const netSettled = sellers.reduce((sum, s) => sum + s.netSettled, 0);
    return { activeCount, grossTotal, commissionTotal, netEligible, netSettled };
  }, [sellers]);

  // Multi-Vendor Financial Reports computation from live server ledger & orders
  const reportRows = useMemo(() => {
    const fromMs = reportFrom ? new Date(`${reportFrom}T00:00:00.000Z`).getTime() : 0;
    const toMs = reportTo ? new Date(`${reportTo}T23:59:59.999Z`).getTime() : Number.MAX_SAFE_INTEGER;
    const ledgers = paymentOverview?.vendorLedgers || [];
    const filteredLedgers = ledgers.filter((entry) => {
      if (reportVendorId !== 'all' && entry.vendorId !== reportVendorId) return false;
      const ts = new Date(entry.createdAt).getTime();
      return ts >= fromMs && ts <= toMs;
    });

    const grouped = new Map<
      string,
      {
        vendorId: string;
        vendorName: string;
        ordersSet: Set<string>;
        gross: number;
        commission: number;
        netTotal: number;
        pending: number;
        eligible: number;
        settled: number;
      }
    >();

    for (const s of sellers) {
      if (reportVendorId !== 'all' && s.vendorId !== reportVendorId) continue;
      grouped.set(s.vendorId, {
        vendorId: s.vendorId,
        vendorName: s.storeName,
        ordersSet: new Set<string>(),
        gross: 0,
        commission: 0,
        netTotal: 0,
        pending: 0,
        eligible: 0,
        settled: 0,
      });
    }

    for (const entry of filteredLedgers) {
      if (entry.payoutStatus === 'reversed') continue;
      const row = grouped.get(entry.vendorId) || {
        vendorId: entry.vendorId,
        vendorName: entry.vendorName,
        ordersSet: new Set<string>(),
        gross: 0,
        commission: 0,
        netTotal: 0,
        pending: 0,
        eligible: 0,
        settled: 0,
      };
      row.ordersSet.add(entry.orderId);
      row.gross += entry.grossAmount;
      row.commission += entry.commissionAmount;
      row.netTotal += entry.netAmount;
      if (entry.payoutStatus === 'pending') row.pending += entry.netAmount;
      if (entry.payoutStatus === 'eligible') row.eligible += entry.netAmount;
      if (entry.payoutStatus === 'settled') row.settled += entry.netAmount;
      grouped.set(entry.vendorId, row);
    }

    return Array.from(grouped.values()).sort((a, b) => b.gross - a.gross);
  }, [paymentOverview, sellers, reportFrom, reportTo, reportVendorId]);

  const settlementAmountsMap = useMemo(() => {
    const ledgerById = new Map((paymentOverview?.vendorLedgers || []).map((l) => [l.id, l]));
    const map = new Map<string, { grossAmount: number; commissionAmount: number }>();
    for (const st of vendorSettlements) {
      let grossAmount = 0;
      let commissionAmount = 0;
      for (const lid of st.ledgerIds || []) {
        const entry = ledgerById.get(lid);
        if (entry) {
          grossAmount += entry.grossAmount;
          commissionAmount += entry.commissionAmount;
        }
      }
      if (grossAmount === 0) {
        grossAmount = st.amount;
      }
      map.set(st.id, { grossAmount, commissionAmount });
    }
    return map;
  }, [paymentOverview, vendorSettlements]);

  const reportTotals = useMemo(() => {
    return reportRows.reduce(
      (acc, r) => {
        acc.orders += r.ordersSet.size;
        acc.gross += r.gross;
        acc.commission += r.commission;
        acc.netTotal += r.netTotal;
        acc.pending += r.pending;
        acc.eligible += r.eligible;
        acc.settled += r.settled;
        return acc;
      },
      { orders: 0, gross: 0, commission: 0, netTotal: 0, pending: 0, eligible: 0, settled: 0 }
    );
  }, [reportRows]);

  const handleExportOwnerReportCsv = () => {
    downloadCsvFile(
      `niapolor-vendors-report-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Vendor ID',
        'Vendor / Store Name',
        'Orders Count',
        `Gross Sales (${currency})`,
        `Platform Commission (${currency})`,
        `Net Earnings (${currency})`,
        `Pending (${currency})`,
        `Eligible (${currency})`,
        `Settled (${currency})`,
      ],
      reportRows.map((r) => [
        r.vendorId,
        r.vendorName,
        r.ordersSet.size,
        r.gross.toFixed(3),
        r.commission.toFixed(3),
        r.netTotal.toFixed(3),
        r.pending.toFixed(3),
        r.eligible.toFixed(3),
        r.settled.toFixed(3),
      ])
    );
  };

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="p-4 sm:p-5 rounded-3xl bg-[#F3F1EC] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Store className="w-5 h-5 text-[#FF6B00]" />
            <h2 className="text-base sm:text-lg font-black">إدارة البائعين وحسابات بوابة الشركاء</h2>
          </div>
          <p className="text-xs text-[#6B665F] dark:text-[#9A958E]">
            إنشاء وتفعيل حسابات البائعين المستقلة (<span className="font-mono" dir="ltr">/seller</span>)، تحديد الصلاحيات والعمولة، مراجعة المنتجات، وتسوية المستحقات المالية.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#FF6B00] ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer active:scale-95"
          >
            <Plus className="w-4 h-4" />
            <span>إنشاء حساب بائع جديد</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {banner && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 ${
            banner.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button type="button" onClick={() => setBanner(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* One-time Password Reveal Card */}
      {credentialReveal && (
        <div className="p-4 sm:p-5 rounded-3xl bg-emerald-500/10 border border-emerald-500/40 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-black text-sm">
              <KeyRound className="w-5 h-5 shrink-0" />
              <span>{credentialReveal.title} — {credentialReveal.storeName}</span>
            </div>
            <button
              type="button"
              onClick={() => setCredentialReveal(null)}
              className="p-1 rounded-lg hover:bg-black/5 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs text-[#5A5854] dark:text-[#B5B0A8]">
            احفظ كلمة المرور المؤقتة الآن وشاركها بأمان مع البائع — لا يعرض النظام كلمة المرور مرة أخرى بعد إغلاق هذه البطاقة.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            <div className="p-3 rounded-2xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C]">
              <span className="text-[10px] text-[#7A756D] block">رابط بوابة البائع</span>
              <div className="flex items-center justify-between gap-2 mt-1">
                <span className="font-mono font-bold truncate" dir="ltr">
                  {typeof window !== 'undefined' ? `${window.location.origin}/seller` : '/seller'}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    void copyText(
                      'url',
                      typeof window !== 'undefined' ? `${window.location.origin}/seller` : '/seller'
                    )
                  }
                  className="text-[#FF6B00] font-bold shrink-0 cursor-pointer"
                >
                  {copiedKey === 'url' ? 'تم ✓' : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C]">
              <span className="text-[10px] text-[#7A756D] block">البريد الإلكتروني للدخول</span>
              <div className="flex items-center justify-between gap-2 mt-1">
                <span className="font-mono font-bold truncate" dir="ltr">
                  {credentialReveal.identifier}
                </span>
                <button
                  type="button"
                  onClick={() => void copyText('id', credentialReveal.identifier)}
                  className="text-[#FF6B00] font-bold shrink-0 cursor-pointer"
                >
                  {copiedKey === 'id' ? 'تم ✓' : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C]">
              <span className="text-[10px] text-[#7A756D] block">كلمة المرور المؤقتة</span>
              <div className="flex items-center justify-between gap-2 mt-1">
                <span className="font-mono font-black text-[#FF6B00] truncate" dir="ltr">
                  {credentialReveal.password}
                </span>
                <button
                  type="button"
                  onClick={() => void copyText('pwd', credentialReveal.password)}
                  className="text-[#FF6B00] font-bold shrink-0 cursor-pointer"
                >
                  {copiedKey === 'pwd' ? 'تم ✓' : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
        <div className="p-3.5 rounded-2xl bg-[#F3F1EC] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A]">
          <span className="text-[11px] font-bold text-[#7A756D] block">البائعون النشطون</span>
          <span className="text-lg font-black font-mono tabular-nums mt-1 block">
            {kpis.activeCount} <span className="text-xs font-semibold text-[#7A756D]">/ {sellers.length}</span>
          </span>
        </div>

        <div className="p-3.5 rounded-2xl bg-[#F3F1EC] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A]">
          <span className="text-[11px] font-bold text-[#7A756D] block">مبيعات البائعين</span>
          <span className="text-lg font-black font-mono tabular-nums mt-1 block">
            {formatAmount(kpis.grossTotal)} <span className="text-xs">{currency}</span>
          </span>
        </div>

        <div className="p-3.5 rounded-2xl bg-[#F3F1EC] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A]">
          <span className="text-[11px] font-bold text-[#7A756D] block">عمولة NIAPOLOR</span>
          <span className="text-lg font-black font-mono tabular-nums text-[#FF6B00] mt-1 block">
            {formatAmount(kpis.commissionTotal)} <span className="text-xs">{currency}</span>
          </span>
        </div>

        <div className="p-3.5 rounded-2xl bg-[#F3F1EC] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A]">
          <span className="text-[11px] font-bold text-[#7A756D] block">مستحقات جاهزة للصرف</span>
          <span className="text-lg font-black font-mono tabular-nums text-emerald-600 mt-1 block">
            {formatAmount(kpis.netEligible)} <span className="text-xs">{currency}</span>
          </span>
        </div>

        <div className="p-3.5 rounded-2xl bg-[#F3F1EC] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A]">
          <span className="text-[11px] font-bold text-[#7A756D] block">إجمالي ما تم صرفه</span>
          <span className="text-lg font-black font-mono tabular-nums text-blue-600 mt-1 block">
            {formatAmount(kpis.netSettled)} <span className="text-xs">{currency}</span>
          </span>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-2 border-b border-[#E6E2D8] dark:border-[#23232A] scrollbar-none">
        {[
          { id: 'accounts' as SubTab, label: `حسابات البائعين (${sellers.length})`, icon: Building2 },
          { id: 'approvals' as SubTab, label: `مراجعة المنتجات وطلبات الحذف (${pendingProducts.length})`, icon: PackageCheck },
          { id: 'settlements' as SubTab, label: `سجل التسويات المالية (${vendorSettlements.length})`, icon: Wallet },
          { id: 'reports' as SubTab, label: 'التقارير المالية الشاملة (PDF / CSV)', icon: BarChart3 },
        ].map((item) => {
          const Icon = item.icon;
          const active = subTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id)}
              className={`px-3.5 py-2 rounded-full text-xs font-bold shrink-0 flex items-center gap-1.5 cursor-pointer transition-colors ${
                active
                  ? 'bg-[#111113] dark:bg-[#F7F6F3] text-white dark:text-[#111113]'
                  : 'bg-[#F3F1EC] dark:bg-[#18181D] text-[#5A5854] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#32323C] hover:border-[#FF6B00]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* SUB-TAB 1: SELLER ACCOUNTS */}
      {subTab === 'accounts' && (
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-[#8E8980] absolute start-3 top-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث باسم المتجر، البائع، البريد، أو الهاتف..."
              className="w-full text-xs py-2.5 ps-9 pe-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] outline-none focus:border-[#FF6B00]"
            />
          </div>

          {filteredSellers.length === 0 ? (
            <div className="p-8 text-center rounded-3xl bg-[#F3F1EC] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] space-y-3">
              <p className="text-xs font-bold text-[#7A756D]">
                {sellers.length === 0
                  ? 'لم يتم إنشاء أي حساب بائع لبوابة البائعين بعد.'
                  : 'لا توجد نتائج مطابقة للبحث.'}
              </p>
              {sellers.length === 0 && (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="px-4 py-2 rounded-xl bg-[#FF6B00] text-white text-xs font-bold cursor-pointer"
                >
                  + إنشاء أول حساب بائع الآن
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              {filteredSellers.map((s) => (
                <div
                  key={s.id}
                  className="p-4 rounded-3xl bg-[#F3F1EC] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] space-y-3.5"
                >
                  {/* Top Info */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={s.logo || '/assets/images/niapolor-badge.webp'}
                        alt={s.storeName}
                        onError={handleStoreImageError}
                        className="w-12 h-12 rounded-2xl object-contain bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C] p-1 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-black truncate">{s.storeName}</h3>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                              s.status === 'active'
                                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                : 'bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/30'
                            }`}
                          >
                            {s.status === 'active' ? 'مفعل' : 'معلّق'}
                          </span>
                          {s.mustChangePassword && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                              كلمة مرور مؤقتة
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#5A5854] dark:text-[#B5B0A8] truncate mt-0.5">
                          المسؤول: <strong>{s.ownerName}</strong> · {getGovernorateName(s.governorate, language)}
                        </p>
                        <p className="text-[11px] font-mono text-[#7A756D] truncate" dir="ltr">
                          {s.email} · {s.phone} · ID: {s.vendorId}
                        </p>
                      </div>
                    </div>

                    <div className="text-end shrink-0 text-[11px]">
                      <span className="font-bold text-[#7A756D] block">العمولة</span>
                      <span className="font-mono font-black text-[#FF6B00]">
                        {typeof s.commissionRateOverride === 'number'
                          ? `${s.commissionRateOverride}%`
                          : 'افتراضية'}
                      </span>
                    </div>
                  </div>

                  {/* Financial & Operations Grid */}
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 text-xs">
                    <div className="p-2 rounded-xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C]">
                      <span className="text-[10px] text-[#7A756D] block">المنتجات</span>
                      <strong className="font-mono">{s.productsCount}</strong>
                    </div>
                    <div className="p-2 rounded-xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C]">
                      <span className="text-[10px] text-[#7A756D] block">الطلبات</span>
                      <strong className="font-mono">{s.ordersCount}</strong>
                    </div>
                    <div className="p-2 rounded-xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C]">
                      <span className="text-[10px] text-[#7A756D] block">المبيعات</span>
                      <strong className="font-mono tabular-nums">{formatAmount(s.grossTotal)}</strong>
                    </div>
                    <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
                      <span className="text-[10px] text-emerald-700 dark:text-emerald-300 block">مؤهل للصرف</span>
                      <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                        {formatAmount(s.netEligible)}
                      </strong>
                    </div>
                    <div className="p-2 rounded-xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C]">
                      <span className="text-[10px] text-[#7A756D] block">تم صرفه</span>
                      <strong className="font-mono tabular-nums text-blue-600">{formatAmount(s.netSettled)}</strong>
                    </div>
                  </div>

                  {/* Permissions summary */}
                  <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                    <span className="px-2 py-0.5 rounded-lg bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C]">
                      إضافة منتجات: {s.permissions.canAddProducts ? '✓' : '✕'}
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C]">
                      تعديل منتجات: {s.permissions.canEditProducts ? '✓' : '✕'}
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C]">
                      تحديث الطلبات: {s.permissions.canUpdateOrderStatus ? '✓' : '✕'}
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#32323C]">
                      موافقة الإدارة للنشر: {s.permissions.requiresProductApproval ? 'مطلوبة' : 'مباشر'}
                    </span>
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E6E2D8] dark:border-[#23232A]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(s)}
                        className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#141418] border border-[#D6D0C4] dark:border-[#32323C] hover:border-[#FF6B00] text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Edit className="w-3.5 h-3.5 text-[#FF6B00]" />
                        <span>تعديل الصلاحيات</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setResetTarget(s);
                          setResetCustomPwd('');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#141418] border border-[#D6D0C4] dark:border-[#32323C] hover:border-[#FF6B00] text-xs font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                        <span>تعيين كلمة مرور</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleToggleSellerStatus(s)}
                        className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1 cursor-pointer ${
                          s.status === 'active'
                            ? 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                            : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        {s.status === 'active' ? (
                          <>
                            <UserX className="w-3.5 h-3.5" />
                            <span>تعليق</span>
                          </>
                        ) : (
                          <>
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>تفعيل</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {s.netEligible > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setSettleTarget(s);
                            setSettleNote('');
                          }}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Wallet className="w-3.5 h-3.5" />
                          <span>صرف ({formatAmount(s.netEligible)})</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(s)}
                        className="p-2 rounded-xl bg-red-500/10 text-red-600 hover:bg-red-500/20 cursor-pointer"
                        title="حذف حساب البائع"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: PENDING APPROVALS & DELETION REQUESTS */}
      {subTab === 'approvals' && (
        <div className="space-y-3">
          {pendingProducts.length === 0 ? (
            <div className="p-8 text-center rounded-3xl bg-[#F3F1EC] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] text-xs text-[#7A756D]">
              لا توجد منتجات بانتظار المراجعة أو طلبات حذف من البائعين حالياً.
            </div>
          ) : (
            pendingProducts.map((p) => {
              const busy = reviewBusyId === p.id;
              return (
                <div
                  key={p.id}
                  className="p-4 rounded-2xl bg-[#F3F1EC] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={p.images?.[0] || '/assets/images/niapolor-badge.webp'}
                      alt={p.name.ar}
                      onError={handleStoreImageError}
                      className="w-12 h-12 rounded-xl object-cover bg-white border border-[#E6E2D8] shrink-0"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <strong className="text-sm font-black truncate">{p.name.ar}</strong>
                        {p.sellerApprovalStatus === 'pending_review' && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 border border-amber-500/30 text-[10px] font-bold">
                            منتج جديد بانتظار الموافقة
                          </span>
                        )}
                        {p.sellerDeletionRequested && (
                          <span className="px-2 py-0.5 rounded-full bg-red-500/10 text-red-700 border border-red-500/30 text-[10px] font-bold">
                            طلب حذف من البائع
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#7A756D]">
                        البائع: <strong>{p.companyName}</strong> · السعر:{' '}
                        <span className="font-mono font-bold text-[#FF6B00]">
                          {formatAmount(p.price)} {currency}
                        </span>{' '}
                        · المخزون: <span className="font-mono">{p.stock}</span>
                      </p>
                      {p.sellerDeletionReason && (
                        <p className="text-[11px] text-red-600 dark:text-red-400">
                          سبب الحذف: {p.sellerDeletionReason}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {p.sellerApprovalStatus === 'pending_review' && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReviewProduct(p, 'approve')}
                          className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
                        >
                          اعتماد ونشر
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReviewProduct(p, 'reject')}
                          className="px-3 py-1.5 rounded-xl bg-red-500/10 text-red-600 border border-red-500/30 font-bold cursor-pointer disabled:opacity-50"
                        >
                          رفض النشر
                        </button>
                      </>
                    )}
                    {p.sellerDeletionRequested && (
                      <>
                        {onDeleteProduct && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleApproveDeleteProduct(p)}
                            className="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold cursor-pointer disabled:opacity-50"
                          >
                            حذف نهائي
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReviewProduct(p, 'clear_delete_request')}
                          className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#141418] border border-[#D6D0C4] dark:border-[#32323C] font-bold cursor-pointer disabled:opacity-50"
                        >
                          إلغاء طلب الحذف
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* SUB-TAB 3: VENDOR SETTLEMENTS HISTORY */}
      {subTab === 'settlements' && (
        <div className="space-y-3">
          {vendorSettlements.length === 0 ? (
            <div className="p-8 text-center rounded-3xl bg-[#F3F1EC] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] text-xs text-[#7A756D]">
              لا توجد عمليات تسوية مسجلة حتى الآن.
            </div>
          ) : (
            <div className="space-y-2.5">
              {vendorSettlements.map((st) => {
                const sums = settlementAmountsMap.get(st.id) || { grossAmount: st.amount, commissionAmount: 0 };
                return (
                <div
                  key={st.id}
                  className="p-4 rounded-2xl bg-[#F3F1EC] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-black text-[#FF6B00]">{st.settlementNumber}</span>
                      <strong>{st.vendorName}</strong>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 border border-emerald-500/30 text-[10px] font-bold">
                        تم الصرف ({st.ordersCount || st.ledgerIds.length} طلبات)
                      </span>
                    </div>
                    <p className="text-[11px] text-[#7A756D]">
                      الإجمالي: <strong className="font-mono tabular-nums">{formatAmount(sums.grossAmount)}</strong> · العمولة:{' '}
                      <strong className="font-mono tabular-nums text-[#FF6B00]">{formatAmount(sums.commissionAmount)}</strong> · الصافي:{' '}
                      <strong className="font-mono tabular-nums text-emerald-600">{formatAmount(st.amount)} {st.currency}</strong>
                    </p>
                    <p className="text-[11px] text-[#7A756D]">
                      بتاريخ: <span className="font-mono">{new Date(st.settledAt).toLocaleString('ar-TN')}</span>
                      {st.note ? ` · ${st.note}` : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => triggerA4Print('settlement', st)}
                    className="px-3.5 py-2 rounded-xl bg-white dark:bg-[#141418] border border-[#D6D0C4] dark:border-[#32323C] hover:border-[#FF6B00] text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Printer className="w-3.5 h-3.5 text-[#FF6B00]" />
                    <span>طباعة وصل التسوية (PDF)</span>
                  </button>
                </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 4: COMPREHENSIVE FINANCIAL REPORTS */}
      {subTab === 'reports' && (
        <div className="space-y-4">
          <div className="p-4 rounded-3xl bg-[#F3F1EC] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] flex flex-wrap items-end justify-between gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 flex-1">
              <div>
                <label className="text-[11px] font-bold block mb-1">البائع / الشريك</label>
                <select
                  value={reportVendorId}
                  onChange={(e) => setReportVendorId(e.target.value)}
                  className="w-full text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] font-bold"
                >
                  <option value="all">جميع البائعين</option>
                  {sellers.map((s) => (
                    <option key={s.vendorId} value={s.vendorId}>
                      {s.storeName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold block mb-1">من تاريخ</label>
                <input
                  type="date"
                  value={reportFrom}
                  onChange={(e) => setReportFrom(e.target.value)}
                  className="w-full text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold block mb-1">إلى تاريخ</label>
                <input
                  type="date"
                  value={reportTo}
                  onChange={(e) => setReportTo(e.target.value)}
                  className="w-full text-xs py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] font-mono"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExportOwnerReportCsv}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#141418] border border-[#D6D0C4] dark:border-[#32323C] hover:border-[#FF6B00] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#FF6B00]" />
                <span>تصدير CSV</span>
              </button>
              <button
                type="button"
                onClick={() => triggerA4Print('report')}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>طباعة / تنزيل PDF</span>
              </button>
            </div>
          </div>

          {/* Report Table */}
          <div className="rounded-3xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#23232A] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#FAF9F7] dark:bg-[#18181D] border-b border-[#E6E2D8] dark:border-[#23232A] text-[#7A756D]">
                  <tr>
                    <th className="py-3 px-4 text-start font-bold">البائع / المتجر</th>
                    <th className="py-3 px-3 text-center font-bold">الطلبات</th>
                    <th className="py-3 px-3 text-end font-bold">إجمالي المبيعات</th>
                    <th className="py-3 px-3 text-end font-bold">عمولة NIAPOLOR</th>
                    <th className="py-3 px-3 text-end font-bold">صافي البائع</th>
                    <th className="py-3 px-3 text-end font-bold">معلّق</th>
                    <th className="py-3 px-3 text-end font-bold">مؤهل للصرف</th>
                    <th className="py-3 px-4 text-end font-bold">تم صرفه</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E2D8] dark:divide-[#23232A]">
                  {reportRows.map((row) => (
                    <tr key={row.vendorId} className="hover:bg-[#FAF9F7]/60 dark:hover:bg-[#18181D]/60">
                      <td className="py-3 px-4">
                        <strong className="block">{row.vendorName}</strong>
                        <span className="text-[10px] font-mono text-[#7A756D]">{row.vendorId}</span>
                      </td>
                      <td className="py-3 px-3 text-center font-mono font-bold">{row.ordersSet.size}</td>
                      <td className="py-3 px-3 text-end font-mono tabular-nums font-bold">{formatAmount(row.gross)}</td>
                      <td className="py-3 px-3 text-end font-mono tabular-nums font-bold text-[#FF6B00]">{formatAmount(row.commission)}</td>
                      <td className="py-3 px-3 text-end font-mono tabular-nums font-bold">{formatAmount(row.netTotal)}</td>
                      <td className="py-3 px-3 text-end font-mono tabular-nums text-amber-600">{formatAmount(row.pending)}</td>
                      <td className="py-3 px-3 text-end font-mono tabular-nums font-bold text-emerald-600">{formatAmount(row.eligible)}</td>
                      <td className="py-3 px-4 text-end font-mono tabular-nums font-bold text-blue-600">{formatAmount(row.settled)}</td>
                    </tr>
                  ))}
                  {reportRows.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-[#7A756D]">
                        لا توجد بيانات مالية مطابقة للفترة المحددة.
                      </td>
                    </tr>
                  )}
                </tbody>
                {reportRows.length > 0 && (
                  <tfoot className="bg-[#FAF9F7] dark:bg-[#18181D] border-t border-[#E6E2D8] dark:border-[#23232A] font-black">
                    <tr>
                      <td className="py-3 px-4">الإجمالي ({currency})</td>
                      <td className="py-3 px-3 text-center font-mono">{reportTotals.orders}</td>
                      <td className="py-3 px-3 text-end font-mono tabular-nums">{formatAmount(reportTotals.gross)}</td>
                      <td className="py-3 px-3 text-end font-mono tabular-nums text-[#FF6B00]">{formatAmount(reportTotals.commission)}</td>
                      <td className="py-3 px-3 text-end font-mono tabular-nums">{formatAmount(reportTotals.netTotal)}</td>
                      <td className="py-3 px-3 text-end font-mono tabular-nums text-amber-600">{formatAmount(reportTotals.pending)}</td>
                      <td className="py-3 px-3 text-end font-mono tabular-nums text-emerald-600">{formatAmount(reportTotals.eligible)}</td>
                      <td className="py-3 px-4 text-end font-mono tabular-nums text-blue-600">{formatAmount(reportTotals.settled)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </div>
      )}

      {/* A4 PRINTABLE VIEWPORT FOR OWNER REPORTS OR SETTLEMENT VOUCHER */}
      {printingMode !== 'none' && (
        <div
          id="niapolor-printable-invoice"
          className="hidden print:block bg-white text-[#111113] p-6 space-y-5 text-xs"
          dir="rtl"
        >
          <div className="flex items-start justify-between border-b-2 border-[#111113] pb-4">
            <div>
              <h1 className="text-xl font-black tracking-wider">NIAPOLOR</h1>
              <p className="text-[11px] text-[#5A5854]">
                {siteSettings?.legalEntityName || 'NIAPOLOR Tunisia Marketplace'}
                {siteSettings?.commercialRegisterId ? ` — RNE: ${siteSettings.commercialRegisterId}` : ''}
              </p>
            </div>
            <div className="text-end">
              <p className="text-sm font-black text-[#FF6B00]">
                {printingMode === 'settlement'
                  ? 'وصل تسوية مستحقات بائع (وثيقة داخلية غير ضريبية)'
                  : 'تقرير المبيعات والعمولات والمستحقات متعدد البائعين'}
              </p>
              <p className="text-[11px] font-mono">
                {new Date().toLocaleString('ar-TN')}
              </p>
            </div>
          </div>

          {printingMode === 'settlement' && printingSettlement ? (() => {
            const printSums = settlementAmountsMap.get(printingSettlement.id) || {
              grossAmount: printingSettlement.amount,
              commissionAmount: 0,
            };
            return (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 p-4 border border-[#D6D0C4] rounded-xl">
                <div>
                  <span className="text-[#7A756D] block">المرجع:</span>
                  <strong className="font-mono text-sm">{printingSettlement.settlementNumber}</strong>
                </div>
                <div>
                  <span className="text-[#7A756D] block">البائع / المتجر:</span>
                  <strong className="text-sm">{printingSettlement.vendorName}</strong>
                </div>
                <div>
                  <span className="text-[#7A756D] block">تاريخ الصرف:</span>
                  <strong className="font-mono">{new Date(printingSettlement.settledAt).toLocaleString('ar-TN')}</strong>
                </div>
                <div>
                  <span className="text-[#7A756D] block">عدد الطلبات / البنود المسواة:</span>
                  <strong className="font-mono">
                    {printingSettlement.ordersCount || printingSettlement.ledgerIds.length} ({printingSettlement.ledgerIds.length} بنود)
                  </strong>
                </div>
              </div>

              <table className="w-full border-collapse border border-[#D6D0C4]">
                <tbody>
                  <tr className="border-b border-[#D6D0C4]">
                    <td className="p-2.5 font-bold">إجمالي المبيعات المشمولة</td>
                    <td className="p-2.5 text-end font-mono font-bold">
                      {formatAmount(printSums.grossAmount)} {printingSettlement.currency}
                    </td>
                  </tr>
                  <tr className="border-b border-[#D6D0C4]">
                    <td className="p-2.5 font-bold">عمولة منصة NIAPOLOR المقتطعة</td>
                    <td className="p-2.5 text-end font-mono font-bold text-[#FF6B00]">
                      -{formatAmount(printSums.commissionAmount)} {printingSettlement.currency}
                    </td>
                  </tr>
                  <tr className="bg-[#FAF9F7]">
                    <td className="p-3 font-black text-sm">صافي المبلغ المصروف للبائع</td>
                    <td className="p-3 text-end font-mono font-black text-sm">
                      {formatAmount(printingSettlement.amount)} {printingSettlement.currency}
                    </td>
                  </tr>
                </tbody>
              </table>
              {printingSettlement.note && (
                <p className="text-[11px] text-[#5A5854]">ملاحظة التسوية: {printingSettlement.note}</p>
              )}
            </div>
            );
          })() : (
            <div className="space-y-4">
              <p className="text-[11px] text-[#5A5854]">
                الفترة: {reportFrom || 'البداية'} ← {reportTo || 'الآن'} · العملة: {currency}
              </p>
              <table className="w-full border-collapse border border-[#D6D0C4] text-[11px]">
                <thead>
                  <tr className="bg-[#FAF9F7] border-b border-[#D6D0C4]">
                    <th className="p-2 text-start">البائع</th>
                    <th className="p-2 text-center">الطلبات</th>
                    <th className="p-2 text-end">المبيعات</th>
                    <th className="p-2 text-end">العمولة</th>
                    <th className="p-2 text-end">الصافي</th>
                    <th className="p-2 text-end">مؤهل للصرف</th>
                    <th className="p-2 text-end">تم صرفه</th>
                  </tr>
                </thead>
                <tbody>
                  {reportRows.map((r) => (
                    <tr key={r.vendorId} className="border-b border-[#E6E2D8]">
                      <td className="p-2 font-bold">{r.vendorName}</td>
                      <td className="p-2 text-center font-mono">{r.ordersSet.size}</td>
                      <td className="p-2 text-end font-mono tabular-nums">{formatAmount(r.gross)}</td>
                      <td className="p-2 text-end font-mono tabular-nums">{formatAmount(r.commission)}</td>
                      <td className="p-2 text-end font-mono tabular-nums">{formatAmount(r.netTotal)}</td>
                      <td className="p-2 text-end font-mono tabular-nums">{formatAmount(r.eligible)}</td>
                      <td className="p-2 text-end font-mono tabular-nums">{formatAmount(r.settled)}</td>
                    </tr>
                  ))}
                  <tr className="bg-[#FAF9F7] font-black">
                    <td className="p-2">الإجمالي العام ({currency})</td>
                    <td className="p-2 text-center font-mono">{reportTotals.orders}</td>
                    <td className="p-2 text-end font-mono tabular-nums">{formatAmount(reportTotals.gross)}</td>
                    <td className="p-2 text-end font-mono tabular-nums">{formatAmount(reportTotals.commission)}</td>
                    <td className="p-2 text-end font-mono tabular-nums">{formatAmount(reportTotals.netTotal)}</td>
                    <td className="p-2 text-end font-mono tabular-nums">{formatAmount(reportTotals.eligible)}</td>
                    <td className="p-2 text-end font-mono tabular-nums">{formatAmount(reportTotals.settled)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* MODAL: CREATE / EDIT SELLER ACCOUNT */}
      {showSellerModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/70 backdrop-blur-xs overflow-y-auto"
          onClick={() => !savingSeller && setShowSellerModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl bg-white dark:bg-[#141418] rounded-3xl p-5 border border-[#E6E2D8] dark:border-[#23232A] shadow-2xl space-y-4 my-auto max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#E6E2D8] dark:border-[#23232A]">
              <h3 className="text-sm font-black flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#FF6B00]" />
                <span>{editingSeller ? `تعديل حساب البائع: ${editingSeller.storeName}` : 'إنشاء حساب بائع مستقل'}</span>
              </h3>
              <button
                type="button"
                disabled={savingSeller}
                onClick={() => setShowSellerModal(false)}
                className="p-1.5 rounded-full hover:bg-black/5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSeller} className="space-y-3.5 text-xs">
              {!editingSeller && (
                <div className="p-3 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] space-y-2">
                  <div className="flex items-center gap-3 font-bold">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        checked={linkMode === 'existing'}
                        onChange={() => setLinkMode('existing')}
                        className="accent-[#FF6B00]"
                      />
                      <span>ربط بشريك/علامة موجودة ({unlinkedCompanies.length})</span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="radio"
                        checked={linkMode === 'new'}
                        onChange={() => {
                          setLinkMode('new');
                          setSelectedCompanyId('');
                        }}
                        className="accent-[#FF6B00]"
                      />
                      <span>إنشاء بائع وشريك جديد</span>
                    </label>
                  </div>

                  {linkMode === 'existing' && (
                    <select
                      value={selectedCompanyId}
                      onChange={(e) => handleSelectExistingCompany(e.target.value)}
                      className="w-full py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] font-bold"
                    >
                      {companies.map((c) => (
                        <option key={c.id} value={c.id} disabled={linkedCompanyIds.has(c.id)}>
                          {c.name} {linkedCompanyIds.has(c.id) ? '(مربوط بحساب)' : ''}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold block mb-1">اسم المتجر / الشركة *</label>
                  <input
                    type="text"
                    required
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    className="w-full py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent"
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">اسم المسؤول / البائع *</label>
                  <input
                    type="text"
                    required
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    className="w-full py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent"
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">البريد الإلكتروني للدخول *</label>
                  <input
                    type="email"
                    required
                    dir="ltr"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono"
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">رقم الهاتف *</label>
                  <input
                    type="text"
                    required
                    dir="ltr"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono"
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">الولاية</label>
                  <select
                    value={governorate}
                    onChange={(e) => setGovernorate(e.target.value)}
                    className="w-full py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] font-bold"
                  >
                    {TUNISIAN_GOVERNORATES.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.nameAr}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold block mb-1">العنوان</label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-bold block mb-1">الحالة</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as SellerAccountStatus)}
                    className="w-full py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#141418] font-bold"
                  >
                    <option value="active">نشط (Active)</option>
                    <option value="suspended">معلق (Suspended)</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold block mb-1">عمولة مخصصة (%)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="60"
                    dir="ltr"
                    placeholder="افتراضي"
                    value={commissionOverride}
                    onChange={(e) => setCommissionOverride(e.target.value)}
                    className="w-full py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono"
                  />
                </div>
                {!editingSeller && (
                  <div>
                    <label className="font-bold block mb-1">كلمة مرور (اختياري)</label>
                    <input
                      type="text"
                      dir="ltr"
                      placeholder="توليد تلقائي إذا فارغة"
                      value={initialPassword}
                      onChange={(e) => setInitialPassword(e.target.value)}
                      className="w-full py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono"
                    />
                  </div>
                )}
              </div>

              {/* Logo URL + Upload */}
              <div className="space-y-1.5">
                <label className="font-bold block">شعار البائع / الصورة</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    dir="ltr"
                    value={logo}
                    onChange={(e) => setLogo(e.target.value)}
                    placeholder="https://... أو ارفع صورة"
                    className="flex-1 py-2 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono"
                  />
                  <label className="px-3 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#18181D] border border-[#D6D0C4] dark:border-[#32323C] font-bold flex items-center gap-1.5 cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5 text-[#FF6B00]" />
                    <span>{logoUploading ? 'جارٍ الرفع...' : 'رفع شعار'}</span>
                    <input type="file" accept="image/*" onChange={handleUploadSellerLogo} className="hidden" />
                  </label>
                </div>
              </div>

              {/* Permissions Grid */}
              <div className="p-3.5 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] space-y-2">
                <span className="font-black block">صلاحيات البائع داخل البوابة</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-bold">
                  {[
                    { key: 'canAddProducts' as const, label: 'السماح بإضافة منتجات جديدة' },
                    { key: 'canEditProducts' as const, label: 'السماح بتعديل منتجاته وأسعاره ومخزونه' },
                    { key: 'canDeleteProducts' as const, label: 'السماح بطلب حذف أو إخفاء منتجاته' },
                    { key: 'canUpdateOrderStatus' as const, label: 'السماح بتحديث حالة تجهيز طلباته' },
                    { key: 'requiresProductApproval' as const, label: 'يتطلب موافقة الإدارة قبل نشر المنتجات الجديدة' },
                  ].map((perm) => (
                    <label key={perm.key} className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={permissions[perm.key]}
                        onChange={(e) =>
                          setPermissions((prev) => ({ ...prev, [perm.key]: e.target.checked }))
                        }
                        className="accent-[#FF6B00] w-4 h-4 shrink-0"
                      />
                      <span>{perm.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {modalError && (
                <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-red-600 font-bold">
                  {modalError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={savingSeller}
                  onClick={() => setShowSellerModal(false)}
                  className="px-4 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#18181D] font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingSeller || logoUploading}
                  className="px-5 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white font-black cursor-pointer disabled:opacity-50"
                >
                  {savingSeller ? 'جارٍ الحفظ...' : editingSeller ? 'حفظ التعديلات' : 'إنشاء وتفعيل الحساب'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: RESET SELLER PASSWORD */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs"
          onClick={() => !resetBusy && setResetTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#141418] rounded-3xl p-5 border border-[#E6E2D8] dark:border-[#23232A] space-y-4 text-xs"
          >
            <h4 className="text-sm font-black flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#FF6B00]" />
              <span>إعادة تعيين كلمة مرور البائع: {resetTarget.storeName}</span>
            </h4>
            <form onSubmit={handleResetPasswordConfirm} className="space-y-3">
              <input
                type="text"
                dir="ltr"
                value={resetCustomPwd}
                onChange={(e) => setResetCustomPwd(e.target.value)}
                placeholder="اتركه فارغاً لتوليد كلمة مرور عشوائية آمنة..."
                className="w-full py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent font-mono"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={resetBusy}
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#18181D] font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={resetBusy}
                  className="px-4 py-2 rounded-xl bg-[#FF6B00] text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {resetBusy ? 'جارٍ التعيين...' : 'تأكيد وتعيين'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: SETTLE PAYOUT */}
      {settleTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs"
          onClick={() => !settleBusy && setSettleTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#141418] rounded-3xl p-5 border border-[#E6E2D8] dark:border-[#23232A] space-y-4 text-xs"
          >
            <h4 className="text-sm font-black flex items-center gap-2">
              <Wallet className="w-4 h-4 text-emerald-600" />
              <span>تأكيد صرف وتسوية مستحقات البائع</span>
            </h4>
            <p className="text-[#5A5854] dark:text-[#B5B0A8] leading-relaxed">
              تسجيل تحويل وصرف مبلغ{' '}
              <strong className="font-mono text-emerald-600">
                {formatAmount(settleTarget.netEligible)} {currency}
              </strong>{' '}
              إلى <strong>{settleTarget.storeName}</strong> وإنشاء سجل تسوية رسمي؟
            </p>
            <form onSubmit={handleSettlePayoutConfirm} className="space-y-3">
              <input
                type="text"
                value={settleNote}
                onChange={(e) => setSettleNote(e.target.value)}
                placeholder="مرجع التحويل البنكي / البريدي أو ملاحظة الصرف..."
                className="w-full py-2.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={settleBusy}
                  onClick={() => setSettleTarget(null)}
                  className="px-4 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#18181D] font-bold cursor-pointer"
                >
                  تراجع
                </button>
                <button
                  type="submit"
                  disabled={settleBusy}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {settleBusy ? 'جارٍ التسوية...' : 'تأكيد الصرف والتسوية'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: DELETE SELLER */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs"
          onClick={() => !deleteBusy && setDeleteTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#141418] rounded-3xl p-5 border border-red-500/40 space-y-4 text-xs"
          >
            <h4 className="text-sm font-black text-red-600 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>حذف حساب البائع: {deleteTarget.storeName}</span>
            </h4>
            <p className="text-[#5A5854] dark:text-[#B5B0A8] leading-relaxed">
              سيتم إلغاء دخول البائع وإزالة بيانات الدخول نهائياً مع الإبقاء على سجلات الطلبات والفواتير التاريخية.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#18181D] font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => void handleDeleteSellerConfirm()}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {deleteBusy ? 'جارٍ الحذف...' : 'نعم، حذف الحساب'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
