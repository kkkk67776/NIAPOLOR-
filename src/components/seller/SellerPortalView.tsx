import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Download,
  Edit,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  MapPin,
  Package,
  Phone,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Store,
  Trash2,
  TrendingUp,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { getGovernorateName } from '../../data/governorates';
import { resolveCategoryLabel } from '../../data/marketplaceCategories';
import { handleStoreImageError } from '../../lib/imageFallback';
import { canOrderShipClient } from '../../lib/payments';
import { formatAmount, parseCurrencyInput } from '../../lib/currency';
import {
  changeSellerPasswordServer,
  downloadCsvFile,
  fetchSellerDashboardServer,
  fetchSellerFinancialsServer,
  fetchSellerOrdersServer,
  fetchSellerProductsServer,
  fetchSellerReportsServer,
  fetchSellerSessionServer,
  loginSellerServer,
  logoutSellerServer,
  triggerSellerProductActionServer,
  updateSellerOrderStatusServer,
  uploadSellerImageServer,
  upsertSellerProductServer,
  type SellerReportPayload,
} from '../../lib/sellerApi';
import type {
  CategoryItem,
  OrderStatus,
  Product,
  SellerAccountPublic,
  SellerDashboardResponse,
  SellerFinancialsResponse,
  SellerScopedOrder,
} from '../../types';
import { SellerInvoiceModal } from './SellerInvoiceModal';

type SellerTab = 'overview' | 'orders' | 'financials' | 'products' | 'reports';

const SELLER_ORDER_STATUSES: OrderStatus[] = [
  'new',
  'under_confirmation',
  'confirmed',
  'preparing',
  'ready_to_ship',
  'shipped',
  'out_for_delivery',
  'delivered',
  'completed',
  'cancelled',
  'returned',
];

const SHIPPING_STATUS_SET = new Set<OrderStatus>([
  'preparing',
  'ready_to_ship',
  'shipped',
  'out_for_delivery',
  'delivered',
  'completed',
]);

export const SellerPortalView: React.FC = () => {
  const { language, t, siteSettings, refreshStoreState } = useStore();
  const isRtl = language === 'ar';

  const [checkingSession, setCheckingSession] = useState(true);
  const [seller, setSeller] = useState<SellerAccountPublic | null>(null);
  const [activeTab, setActiveTab] = useState<SellerTab>('overview');

  // Login form
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');

  // Portal Data
  const [dashboard, setDashboard] = useState<SellerDashboardResponse | null>(null);
  const [orders, setOrders] = useState<SellerScopedOrder[]>([]);
  const [financials, setFinancials] = useState<SellerFinancialsResponse | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [reportData, setReportData] = useState<SellerReportPayload | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [actionBanner, setActionBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Filters
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');
  const [reportFrom, setReportFrom] = useState('');
  const [reportTo, setReportTo] = useState('');
  const [reportType, setReportType] = useState<
    'sales' | 'orders' | 'commissions' | 'payouts' | 'top_products'
  >('sales');

  // Modals
  const [invoiceState, setInvoiceState] = useState<{
    order: SellerScopedOrder;
    mode: 'customer_invoice' | 'seller_settlement';
  } | null>(null);
  const [showPwdModal, setShowPwdModal] = useState(false);
  const [curPwd, setCurPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdError, setPwdError] = useState('');

  // Product Form Modal
  const [showProdModal, setShowProdModal] = useState(false);
  const [editingProd, setEditingProd] = useState<Product | null>(null);
  const [prodNameAr, setProdNameAr] = useState('');
  const [prodNameFr, setProdNameFr] = useState('');
  const [prodDescAr, setProdDescAr] = useState('');
  const [prodPrice, setProdPrice] = useState('');
  const [prodOrigPrice, setProdOrigPrice] = useState('');
  const [prodStock, setProdStock] = useState('1');
  const [prodCategory, setProdCategory] = useState('other');
  const [prodSku, setProdSku] = useState('');
  const [prodImagesText, setProdImagesText] = useState('');
  const [prodActive, setProdActive] = useState(true);
  const [prodSaving, setProdSaving] = useState(false);
  const [prodUploading, setProdUploading] = useState(false);
  const [prodModalError, setProdModalError] = useState('');

  const copy = useMemo(
    () =>
      ({
        ar: {
          portalTitle: 'بوابة البائع المستقلة — NIAPOLOR',
          portalSubtitle: 'تابع مبيعاتك، طلباتك، فواتيرك، عمولاتك، ومستحقاتك المالية في مساحة آمنة ومعزولة بالكامل.',
          loginBtn: 'تسجيل الدخول كبائع',
          identifierLabel: 'البريد الإلكتروني أو رقم الهاتف',
          passwordLabel: 'كلمة المرور',
          provisionNote:
            'يتم إنشاء وتفعيل حسابات البائعين والشركاء بواسطة إدارة NIAPOLOR لضمان موثوقية المتجر.',
          signOut: 'تسجيل الخروج',
          changePwd: 'تغيير كلمة المرور',
          refresh: 'تحديث البيانات',
          mustChangePwd:
            'تستخدم حالياً كلمة مرور مؤقتة — يُنصح بتغيير كلمة المرور لحسابك الآن.',
          tabs: {
            overview: 'ملخص المبيعات',
            orders: 'الطلبات والمبيعات',
            financials: 'المستحقات والتسويات',
            products: 'المنتجات والمخزون',
            reports: 'التقارير والتصدير',
          },
          kpis: {
            daily: 'مبيعات اليوم',
            weekly: 'مبيعات 7 أيام',
            monthly: 'مبيعات 30 يوماً',
            grossSold: 'إجمالي المنتجات المباعة',
            commission: 'عمولات NIAPOLOR المقتطعة',
            netEarnings: 'صافي مستحقات البائع',
            pending: 'مبالغ معلقة (غير مؤكد)',
            eligible: 'مؤهل للصرف',
            settled: 'مبالغ مسواة ومدفوعة',
            ordersTotal: 'إجمالي الطلبات',
            ordersNew: 'جديد',
            ordersProgress: 'جاري التنفيذ',
            ordersDone: 'مكتمل / مسلّم',
            ordersCancelled: 'ملغى / مرتجع',
          },
          recentOrders: 'أحدث الطلبات المرتبطة بمنتجاتك',
          topProducts: 'المنتجات الأكثر مبيعاً',
          recentActivity: 'سجل النشاط الأخير',
          allOrders: 'الكل',
          searchPlaceholder: 'بحث برقم التتبع، اسم العميل أو الهاتف...',
          invoiceCustomer: 'فاتورة العميل',
          invoiceSettlement: 'كشف مستحقات',
          printReport: 'طباعة / PDF التقرير',
          exportCsv: 'تصدير CSV',
          addProduct: 'إضافة منتج جديد',
          editProduct: 'تعديل',
          hideProduct: 'إخفاء',
          showProduct: 'إظهار',
          requestDelete: 'طلب حذف',
          pendingApprovalBadge: 'بانتظار مراجعة الإدارة',
          deletionRequestedBadge: 'تم إرسال طلب الحذف',
          permissionLocked: 'مقيد بصلاحيات الإدارة',
        },
        fr: {
          portalTitle: 'Portail Vendeur Indépendant — NIAPOLOR',
          portalSubtitle:
            'Suivez vos ventes, commandes, factures, commissions et règlements financiers dans un espace sécurisé.',
          loginBtn: 'Connexion Vendeur',
          identifierLabel: 'E-mail ou téléphone',
          passwordLabel: 'Mot de passe',
          provisionNote:
            'Les comptes vendeurs sont créés et activés par l’administration NIAPOLOR.',
          signOut: 'Déconnexion',
          changePwd: 'Mot de passe',
          refresh: 'Actualiser',
          mustChangePwd:
            'Vous utilisez un mot de passe temporaire — veuillez le modifier dès maintenant.',
          tabs: {
            overview: 'Tableau de bord',
            orders: 'Commandes & Ventes',
            financials: 'Finances & Versements',
            products: 'Produits & Stock',
            reports: 'Rapports & Export',
          },
          kpis: {
            daily: 'Ventes du jour',
            weekly: 'Ventes 7 jours',
            monthly: 'Ventes 30 jours',
            grossSold: 'Total brut vendu',
            commission: 'Commission NIAPOLOR',
            netEarnings: 'Revenu net vendeur',
            pending: 'En attente',
            eligible: 'Éligible au virement',
            settled: 'Montant réglé & payé',
            ordersTotal: 'Total commandes',
            ordersNew: 'Nouvelles',
            ordersProgress: 'En cours',
            ordersDone: 'Terminées',
            ordersCancelled: 'Annulées / Retournées',
          },
          recentOrders: 'Dernières commandes',
          topProducts: 'Produits les plus vendus',
          recentActivity: 'Activité récente',
          allOrders: 'Toutes',
          searchPlaceholder: 'Rechercher par N° suivi, nom client ou téléphone...',
          invoiceCustomer: 'Facture Client',
          invoiceSettlement: 'Relevé Vendeur',
          printReport: 'Imprimer / PDF',
          exportCsv: 'Exporter CSV',
          addProduct: 'Ajouter un produit',
          editProduct: 'Modifier',
          hideProduct: 'Masquer',
          showProduct: 'Afficher',
          requestDelete: 'Demander suppression',
          pendingApprovalBadge: 'En attente de validation',
          deletionRequestedBadge: 'Suppression demandée',
          permissionLocked: 'Restreint par l’administration',
        },
        en: {
          portalTitle: 'Independent Seller Portal — NIAPOLOR',
          portalSubtitle:
            'Track your sales, orders, invoices, platform commissions, and payouts in a strictly isolated workspace.',
          loginBtn: 'Seller Sign In',
          identifierLabel: 'Email or Phone Number',
          passwordLabel: 'Password',
          provisionNote:
            'Seller accounts are provisioned and activated by NIAPOLOR Management.',
          signOut: 'Sign Out',
          changePwd: 'Password',
          refresh: 'Refresh',
          mustChangePwd:
            'You are currently using a temporary password — please update it now.',
          tabs: {
            overview: 'Sales Overview',
            orders: 'Orders & Sales',
            financials: 'Finances & Payouts',
            products: 'Products & Stock',
            reports: 'Reports & Export',
          },
          kpis: {
            daily: "Today's Sales",
            weekly: '7-Day Sales',
            monthly: '30-Day Sales',
            grossSold: 'Gross Products Sold',
            commission: 'NIAPOLOR Commission',
            netEarnings: 'Net Seller Earnings',
            pending: 'Pending Balance',
            eligible: 'Eligible for Payout',
            settled: 'Settled / Paid',
            ordersTotal: 'Total Orders',
            ordersNew: 'New',
            ordersProgress: 'In Progress',
            ordersDone: 'Completed',
            ordersCancelled: 'Cancelled / Returned',
          },
          recentOrders: 'Recent Orders',
          topProducts: 'Top-Selling Products',
          recentActivity: 'Recent Activity',
          allOrders: 'All',
          searchPlaceholder: 'Search by tracking #, customer name, or phone...',
          invoiceCustomer: 'Customer Invoice',
          invoiceSettlement: 'Seller Statement',
          printReport: 'Print / PDF',
          exportCsv: 'Export CSV',
          addProduct: 'Add Product',
          editProduct: 'Edit',
          hideProduct: 'Hide',
          showProduct: 'Publish',
          requestDelete: 'Request Removal',
          pendingApprovalBadge: 'Pending Admin Approval',
          deletionRequestedBadge: 'Deletion Requested',
          permissionLocked: 'Restricted by Admin',
        },
      })[language],
    [language]
  );

  const showToast = (type: 'ok' | 'err', text: string) => {
    setActionBanner({ type, text });
    window.setTimeout(() => setActionBanner(null), 5000);
  };

  const loadAllPortalData = useCallback(async () => {
    setLoadingData(true);
    const [dashRes, ordRes, finRes, prodRes, repRes] = await Promise.all([
      fetchSellerDashboardServer(),
      fetchSellerOrdersServer(),
      fetchSellerFinancialsServer(),
      fetchSellerProductsServer(),
      fetchSellerReportsServer(reportFrom || undefined, reportTo || undefined),
    ]);
    if (dashRes.ok && dashRes.data) {
      setDashboard(dashRes.data);
      setSeller(dashRes.data.seller);
    }
    if (ordRes.ok && ordRes.orders) setOrders(ordRes.orders);
    if (finRes.ok && finRes.data) setFinancials(finRes.data);
    if (prodRes.ok) {
      setProducts(prodRes.products || []);
      setCategories(prodRes.categories || []);
    }
    if (repRes.ok && repRes.report) setReportData(repRes.report);
    setLoadingData(false);
  }, [reportFrom, reportTo]);

  useEffect(() => {
    let active = true;
    void fetchSellerSessionServer().then((res) => {
      if (!active) return;
      if (res.authenticated && res.seller) {
        setSeller(res.seller);
        void loadAllPortalData();
      }
      setCheckingSession(false);
    });
    return () => {
      active = false;
    };
  }, [loadAllPortalData]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setLoginBusy(true);
    const res = await loginSellerServer(identifier, password);
    setLoginBusy(false);
    if (!res.ok || !res.seller) {
      setLoginError(res.error || 'تعذر تسجيل الدخول.');
      return;
    }
    setSeller(res.seller);
    setPassword('');
    await loadAllPortalData();
  };

  const handleLogout = async () => {
    await logoutSellerServer();
    setSeller(null);
    setDashboard(null);
    setOrders([]);
    setFinancials(null);
    setProducts([]);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError('');
    setPwdBusy(true);
    const res = await changeSellerPasswordServer(curPwd, newPwd);
    setPwdBusy(false);
    if (!res.ok || !res.seller) {
      setPwdError(res.error || 'تعذر تحديث كلمة المرور.');
      return;
    }
    setSeller(res.seller);
    setShowPwdModal(false);
    setCurPwd('');
    setNewPwd('');
    showToast('ok', 'تم تحديث كلمة المرور بنجاح ✓');
  };

  const handleStatusChange = async (order: SellerScopedOrder, nextStatus: OrderStatus) => {
    if (SHIPPING_STATUS_SET.has(nextStatus) && !canOrderShipClient(order as any)) {
      showToast('err', t.payments.shippingBlockedUnpaid);
      return;
    }
    const res = await updateSellerOrderStatusServer(order.id, nextStatus);
    if (!res.ok || !res.order) {
      showToast('err', res.error || 'تعذر تحديث حالة الطلب.');
      return;
    }
    setOrders((prev) => prev.map((o) => (o.id === order.id ? res.order! : o)));
    showToast('ok', `تم تحديث حالة الطلب ${order.trackingNumber} ✓`);
    void loadAllPortalData();
  };

  const openProductModal = (prod?: Product) => {
    setProdModalError('');
    if (prod) {
      setEditingProd(prod);
      setProdNameAr(prod.name.ar);
      setProdNameFr(prod.name.fr || prod.name.ar);
      setProdDescAr(prod.description.ar);
      setProdPrice(String(prod.price));
      setProdOrigPrice(prod.originalPrice ? String(prod.originalPrice) : '');
      setProdStock(String(prod.stock));
      setProdCategory(prod.category || 'other');
      setProdSku(prod.sku || '');
      setProdImagesText((prod.images || []).join('\n'));
      setProdActive(prod.active !== false);
    } else {
      setEditingProd(null);
      setProdNameAr('');
      setProdNameFr('');
      setProdDescAr('');
      setProdPrice('');
      setProdOrigPrice('');
      setProdStock('10');
      setProdCategory(categories.find((c) => c.id !== 'all')?.id || 'other');
      setProdSku('');
      setProdImagesText('');
      setProdActive(true);
    }
    setShowProdModal(true);
  };

  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProdModalError('');
    setProdUploading(true);
    const res = await uploadSellerImageServer(file);
    setProdUploading(false);
    e.target.value = '';
    if (!res.ok || !res.url) {
      setProdModalError(res.error || 'تعذر رفع الصورة.');
      return;
    }
    setProdImagesText((prev) => (prev.trim() ? `${prev.trim()}\n${res.url}` : res.url!));
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setProdModalError('');
    setProdSaving(true);
    const imgs = prodImagesText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await upsertSellerProductServer(
      {
        name: { ar: prodNameAr, fr: prodNameFr || prodNameAr, en: prodNameAr },
        description: { ar: prodDescAr, fr: prodDescAr, en: prodDescAr },
        price: parseCurrencyInput(prodPrice),
        ...(prodOrigPrice.trim() ? { originalPrice: parseCurrencyInput(prodOrigPrice) } : {}),
        stock: parseInt(prodStock, 10) || 0,
        category: prodCategory,
        sku: prodSku,
        images: imgs.length > 0 ? imgs : ['/assets/images/niapolor-badge.webp'],
        active: prodActive,
      },
      editingProd?.id
    );
    setProdSaving(false);
    if (!res.ok || !res.product) {
      setProdModalError(res.error || 'تعذر حفظ المنتج.');
      return;
    }
    setShowProdModal(false);
    showToast('ok', editingProd ? 'تم تحديث المنتج ✓' : 'تمت إضافة المنتج بنجاح ✓');
    await loadAllPortalData();
    void refreshStoreState();
  };

  const handleProductAction = async (
    product: Product,
    action: 'toggle_active' | 'request_delete'
  ) => {
    const res = await triggerSellerProductActionServer(product.id, action);
    if (!res.ok) {
      showToast('err', res.error || 'تعذر تنفيذ الإجراء.');
      return;
    }
    showToast(
      'ok',
      action === 'request_delete'
        ? 'تم إرسال طلب حذف المنتج للمراجعة وإخفاؤه مؤقتاً ✓'
        : 'تم تحديث حالة ظهور المنتج ✓'
    );
    await loadAllPortalData();
    void refreshStoreState();
  };

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (orderStatusFilter !== 'all' && o.status !== orderStatusFilter) return false;
      if (!q) return true;
      return (
        o.trackingNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.toLowerCase().includes(q)
      );
    });
  }, [orders, orderSearch, orderStatusFilter]);

  const currency = dashboard?.currency || financials?.currency || 'TND';

  const triggerReportPrint = () => {
    document.body.classList.add('niapolor-printing-invoice');
    const cleanup = () => {
      document.body.classList.remove('niapolor-printing-invoice');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    window.setTimeout(cleanup, 1500);
  };

  const handleExportReportCsv = () => {
    const rep = reportData;
    if (!rep) return;
    if (reportType === 'payouts') {
      downloadCsvFile(
        `niapolor-seller-payouts-${seller?.vendorId || 'seller'}.csv`,
        ['Settlement #', 'Date', 'Orders', 'Amount', 'Currency', 'Settled By', 'Note'],
        rep.settlements.map((s) => [
          s.settlementNumber,
          s.settledAt,
          s.ordersCount,
          s.amount.toFixed(3),
          s.currency,
          s.settledBy,
          s.note || '',
        ])
      );
    } else if (reportType === 'top_products') {
      downloadCsvFile(
        `niapolor-seller-top-products-${seller?.vendorId || 'seller'}.csv`,
        ['Product ID', 'Name', 'Units Sold', 'Revenue', 'Current Stock'],
        rep.topProducts.map((tp) => [
          tp.productId,
          tp.productName?.[language] || tp.productName?.ar || tp.productId,
          tp.unitsSold,
          tp.grossRevenue.toFixed(3),
          tp.currentStock,
        ])
      );
    } else {
      downloadCsvFile(
        `niapolor-seller-${reportType}-${seller?.vendorId || 'seller'}.csv`,
        [
          'Order #',
          'Date',
          'Customer',
          'Phone',
          'Status',
          'Payment',
          'Gross',
          'Commission %',
          'Commission',
          'Net Seller',
          'Payout Status',
        ],
        rep.orders.map((o) => [
          o.trackingNumber,
          o.createdAt,
          o.customerName,
          o.customerPhone,
          o.status,
          o.paymentStatus,
          o.sellerGrossTotal.toFixed(3),
          o.commissionRate,
          o.commissionAmount.toFixed(3),
          o.netVendorAmount.toFixed(3),
          o.payoutStatus,
        ])
      );
    }
  };

  if (checkingSession) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <RefreshCw className="w-7 h-7 animate-spin text-[#FF6B00]" />
      </div>
    );
  }

  // ==========================================
  // Unauthenticated Seller Login View
  // ==========================================
  if (!seller) {
    return (
      <section
        dir={isRtl ? 'rtl' : 'ltr'}
        className="max-w-lg mx-auto px-4 py-10 sm:py-16 animate-fadeIn"
      >
        <div className="bg-white dark:bg-[#131317] rounded-3xl border border-[#E6E2D8] dark:border-[#25252F] p-6 sm:p-8 shadow-sm space-y-6">
          <div className="text-center space-y-2">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#FF6B00]/12 border border-[#FF6B00]/25 text-[#FF6B00] flex items-center justify-center">
              <Store className="w-7 h-7" />
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-[#111113] dark:text-[#F7F6F3]">
              {copy.portalTitle}
            </h1>
            <p className="text-xs text-[#6B665F] dark:text-[#9A958E] leading-relaxed">
              {copy.portalSubtitle}
            </p>
          </div>

          {loginError && (
            <div className="p-3 rounded-2xl bg-red-500/10 border border-red-500/25 text-xs font-bold text-red-600 dark:text-red-400 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{loginError}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#3D3A35] dark:text-[#D5D1C8] block">
                {copy.identifierLabel}
              </label>
              <input
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="seller@company.tn / 21511162"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#FAF9F7] dark:bg-[#1A1A22] border border-[#E6E2D8] dark:border-[#2C2C36] text-xs font-medium focus:outline-none focus:border-[#FF6B00]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#3D3A35] dark:text-[#D5D1C8] block">
                {copy.passwordLabel}
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#FAF9F7] dark:bg-[#1A1A22] border border-[#E6E2D8] dark:border-[#2C2C36] text-xs font-medium focus:outline-none focus:border-[#FF6B00]"
              />
            </div>

            <button
              type="submit"
              disabled={loginBusy}
              className="w-full py-3 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-black flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-60"
            >
              <Lock className="w-4 h-4" />
              <span>{loginBusy ? '...' : copy.loginBtn}</span>
            </button>
          </form>

          <div className="p-3.5 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181F] border border-[#E6E2D8] dark:border-[#262630] text-[11px] text-[#6B665F] dark:text-[#9A958E] flex items-start gap-2 leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-[#FF6B00] shrink-0 mt-0.5" />
            <span>{copy.provisionNote}</span>
          </div>
        </div>
      </section>
    );
  }

  // ==========================================
  // Authenticated Seller Portal Workspace
  // ==========================================
  return (
    <section
      dir={isRtl ? 'rtl' : 'ltr'}
      className="max-w-7xl mx-auto px-3 sm:px-6 py-6 sm:py-8 space-y-6 animate-fadeIn"
    >
      {/* Top Seller Header Bar */}
      <div className="bg-white dark:bg-[#131317] rounded-3xl border border-[#E6E2D8] dark:border-[#25252F] p-4 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xs">
        <div className="flex items-center gap-3.5">
          <img
            src={seller.logo || '/assets/images/niapolor-badge.webp'}
            alt={seller.storeName}
            onError={handleStoreImageError}
            className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl object-cover border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#1A1A22] shrink-0"
          />
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-base sm:text-xl font-black text-[#111113] dark:text-[#F7F6F3]">
                {seller.storeName}
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                {seller.status === 'active' ? 'ACTIVE' : 'SUSPENDED'}
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#FF6B00]/10 text-[#FF6B00] border border-[#FF6B00]/25">
                {dashboard?.commissionRatePercent ?? seller.commissionRateOverride ?? 10}% COM
              </span>
            </div>
            <div className="flex items-center gap-3 flex-wrap text-[11px] text-[#6B665F] dark:text-[#9A958E]">
              <span>{seller.ownerName}</span>
              <span className="font-mono" dir="ltr">
                {seller.email}
              </span>
              <span className="flex items-center gap-1">
                <MapPin className="w-3 h-3 text-[#FF6B00]" />
                {getGovernorateName(seller.governorate, language)}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => void loadAllPortalData()}
            disabled={loadingData}
            className="px-3 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#1C1C24] border border-[#E6E2D8] dark:border-[#2B2B36] text-xs font-bold flex items-center gap-1.5 cursor-pointer hover:border-[#FF6B00]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
            <span>{copy.refresh}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowPwdModal(true)}
            className="px-3 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#1C1C24] border border-[#E6E2D8] dark:border-[#2B2B36] text-xs font-bold flex items-center gap-1.5 cursor-pointer hover:border-[#FF6B00]"
          >
            <KeyRound className="w-3.5 h-3.5 text-[#FF6B00]" />
            <span>{copy.changePwd}</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="px-3 py-2 rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/25 text-xs font-bold flex items-center gap-1.5 cursor-pointer hover:bg-red-500/15"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{copy.signOut}</span>
          </button>
        </div>
      </div>

      {seller.mustChangePassword && (
        <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{copy.mustChangePwd}</span>
          </div>
          <button
            type="button"
            onClick={() => setShowPwdModal(true)}
            className="px-3 py-1.5 rounded-xl bg-amber-600 text-white text-[11px] font-bold cursor-pointer"
          >
            {copy.changePwd}
          </button>
        </div>
      )}

      {actionBanner && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center justify-between gap-3 ${
            actionBanner.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
              : 'bg-red-500/10 border-red-500/25 text-red-700 dark:text-red-300'
          }`}
        >
          <span>{actionBanner.text}</span>
          <button type="button" onClick={() => setActionBanner(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
        {(
          [
            { id: 'overview', icon: LayoutDashboard, label: copy.tabs.overview },
            { id: 'orders', icon: ShoppingBag, label: `${copy.tabs.orders} (${orders.length})` },
            { id: 'financials', icon: Wallet, label: copy.tabs.financials },
            { id: 'products', icon: Package, label: `${copy.tabs.products} (${products.length})` },
            { id: 'reports', icon: BarChart3, label: copy.tabs.reports },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-2.5 rounded-full text-xs font-bold shrink-0 flex items-center gap-1.5 cursor-pointer transition-all ${
                active
                  ? 'bg-[#FF6B00] text-white shadow-xs'
                  : 'bg-white dark:bg-[#131317] text-[#5A5854] dark:text-[#B5B0A8] border border-[#E6E2D8] dark:border-[#262630] hover:border-[#FF6B00]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && dashboard && (
        <div className="space-y-6">
          {/* Financial & Period KPIs */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: copy.kpis.daily, value: dashboard.salesStats.dailySales, tone: 'text-[#111113] dark:text-[#F7F6F3]' },
              { label: copy.kpis.weekly, value: dashboard.salesStats.weeklySales, tone: 'text-[#111113] dark:text-[#F7F6F3]' },
              { label: copy.kpis.monthly, value: dashboard.salesStats.monthlySales, tone: 'text-[#111113] dark:text-[#F7F6F3]' },
              { label: copy.kpis.grossSold, value: dashboard.salesStats.grossProductsSold, tone: 'text-sky-600 dark:text-sky-400' },
              { label: copy.kpis.commission, value: dashboard.salesStats.totalCommissionDeducted, tone: 'text-[#FF6B00]' },
              { label: copy.kpis.netEarnings, value: dashboard.salesStats.netSellerEarnings, tone: 'text-emerald-600 dark:text-emerald-400' },
            ].map((kpi, idx) => (
              <div
                key={idx}
                className="p-4 rounded-2xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#25252F] space-y-1.5"
              >
                <span className="text-[11px] font-bold text-[#7A756D] dark:text-[#9A958E] block">
                  {kpi.label}
                </span>
                <strong className={`text-base sm:text-lg font-black font-mono tabular-nums block ${kpi.tone}`}>
                  {formatAmount(kpi.value)} {currency}
                </strong>
              </div>
            ))}
          </div>

          {/* Payout Balances & Order Counts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="p-5 rounded-3xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#25252F] space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-black flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-[#FF6B00]" />
                  <span>{copy.tabs.financials}</span>
                </h2>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20">
                  <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300 block">
                    {copy.kpis.pending}
                  </span>
                  <strong className="text-sm font-black font-mono tabular-nums text-amber-700 dark:text-amber-300">
                    {formatAmount(dashboard.salesStats.pendingBalance)} {currency}
                  </strong>
                </div>
                <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20">
                  <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 block">
                    {copy.kpis.eligible}
                  </span>
                  <strong className="text-sm font-black font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                    {formatAmount(dashboard.salesStats.eligibleBalance)} {currency}
                  </strong>
                </div>
                <div className="p-3 rounded-2xl bg-sky-500/10 border border-sky-500/20">
                  <span className="text-[10px] font-bold text-sky-700 dark:text-sky-300 block">
                    {copy.kpis.settled}
                  </span>
                  <strong className="text-sm font-black font-mono tabular-nums text-sky-700 dark:text-sky-300">
                    {formatAmount(dashboard.salesStats.settledBalance)} {currency}
                  </strong>
                </div>
              </div>
            </div>

            <div className="p-5 rounded-3xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#25252F] space-y-4">
              <h2 className="text-sm font-black flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-[#FF6B00]" />
                <span>{copy.kpis.ordersTotal}: {dashboard.orderCounts.total}</span>
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                <div className="p-3 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181F] border border-[#E6E2D8] dark:border-[#262630]">
                  <span className="text-[10px] text-[#6B665F] dark:text-[#9A958E] block">{copy.kpis.ordersNew}</span>
                  <strong className="text-lg font-black font-mono text-sky-600">{dashboard.orderCounts.new}</strong>
                </div>
                <div className="p-3 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181F] border border-[#E6E2D8] dark:border-[#262630]">
                  <span className="text-[10px] text-[#6B665F] dark:text-[#9A958E] block">{copy.kpis.ordersProgress}</span>
                  <strong className="text-lg font-black font-mono text-[#FF6B00]">{dashboard.orderCounts.inProgress}</strong>
                </div>
                <div className="p-3 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181F] border border-[#E6E2D8] dark:border-[#262630]">
                  <span className="text-[10px] text-[#6B665F] dark:text-[#9A958E] block">{copy.kpis.ordersDone}</span>
                  <strong className="text-lg font-black font-mono text-emerald-600">{dashboard.orderCounts.completed}</strong>
                </div>
                <div className="p-3 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181F] border border-[#E6E2D8] dark:border-[#262630]">
                  <span className="text-[10px] text-[#6B665F] dark:text-[#9A958E] block">{copy.kpis.ordersCancelled}</span>
                  <strong className="text-lg font-black font-mono text-red-500">{dashboard.orderCounts.cancelledOrReturned}</strong>
                </div>
              </div>
            </div>
          </div>

          {/* Top Products & Recent Activities */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="p-5 rounded-3xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#25252F] space-y-3">
              <h3 className="text-sm font-black flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#FF6B00]" />
                <span>{copy.topProducts}</span>
              </h3>
              {dashboard.topProducts.length === 0 ? (
                <p className="text-xs text-[#7A756D] py-6 text-center">—</p>
              ) : (
                <div className="space-y-2">
                  {dashboard.topProducts.map((tp) => (
                    <div
                      key={tp.productId}
                      className="p-2.5 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181F] border border-[#E6E2D8] dark:border-[#262630] flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={tp.productImage || '/assets/images/niapolor-badge.webp'}
                          alt=""
                          onError={handleStoreImageError}
                          className="w-10 h-10 rounded-xl object-cover shrink-0 bg-white"
                        />
                        <div className="min-w-0">
                          <p className="font-bold truncate">
                            {tp.productName?.[language] || tp.productName?.ar || tp.productId}
                          </p>
                          <span className="text-[10px] text-[#7A756D] font-mono">
                            Stock: {tp.currentStock} · Sold: {tp.unitsSold}
                          </span>
                        </div>
                      </div>
                      <strong className="font-mono font-black tabular-nums text-emerald-600 shrink-0">
                        {formatAmount(tp.grossRevenue)} {currency}
                      </strong>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="p-5 rounded-3xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#25252F] space-y-3">
              <h3 className="text-sm font-black">{copy.recentActivity}</h3>
              {dashboard.recentActivities.length === 0 ? (
                <p className="text-xs text-[#7A756D] py-6 text-center">—</p>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto">
                  {dashboard.recentActivities.map((act) => (
                    <div
                      key={act.id}
                      className="p-2.5 rounded-xl bg-[#FAF9F7] dark:bg-[#18181F] border border-[#E6E2D8] dark:border-[#262630] text-xs flex items-center justify-between gap-2"
                    >
                      <span className="font-medium">{act.details}</span>
                      <span className="text-[10px] font-mono text-[#7A756D] shrink-0">
                        {new Date(act.timestamp).toLocaleDateString(
                          language === 'fr' ? 'fr-TN' : language === 'en' ? 'en-GB' : 'ar-TN'
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SELLER SCOPED ORDERS */}
      {activeTab === 'orders' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#7A756D] absolute top-1/2 -translate-y-1/2 start-3.5" />
              <input
                type="text"
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                placeholder={copy.searchPlaceholder}
                className="w-full ps-10 pe-4 py-2.5 rounded-xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#25252F] text-xs focus:outline-none focus:border-[#FF6B00]"
              />
            </div>
            <select
              value={orderStatusFilter}
              onChange={(e) => setOrderStatusFilter(e.target.value)}
              className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#25252F] text-xs font-bold focus:outline-none focus:border-[#FF6B00]"
            >
              <option value="all">{copy.allOrders}</option>
              {SELLER_ORDER_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {(t.orderStatus as Record<string, string>)[st] || st}
                </option>
              ))}
            </select>
          </div>

          {filteredOrders.length === 0 ? (
            <div className="p-10 text-center rounded-3xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#25252F] text-xs text-[#7A756D]">
              لا توجد طلبات مطابقة حالياً.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredOrders.map((order) => {
                const shipAllowed = canOrderShipClient(order as any);
                const isTerminal = order.status === 'cancelled' || order.status === 'returned';
                return (
                  <div
                    key={order.id}
                    className="p-4 sm:p-5 rounded-3xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#25252F] space-y-4 shadow-2xs"
                  >
                    {/* Order Header */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#EFECE6] dark:border-[#23232C]">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="font-mono font-black text-sm text-[#FF6B00]">
                          {order.trackingNumber}
                        </span>
                        <span className="text-[11px] font-mono text-[#7A756D]">
                          {new Date(order.createdAt).toLocaleString(
                            language === 'fr' ? 'fr-TN' : language === 'en' ? 'en-GB' : 'ar-TN'
                          )}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#FAF9F7] dark:bg-[#1B1B23] border border-[#E6E2D8] dark:border-[#2C2C36]">
                          {(t.orderStatus as Record<string, string>)[order.status] || order.status}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/20">
                          {order.paymentStatus}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setInvoiceState({ order, mode: 'customer_invoice' })}
                          className="px-3 py-1.5 rounded-xl bg-[#FAF9F7] dark:bg-[#1B1B23] border border-[#E6E2D8] dark:border-[#2C2C36] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer hover:border-[#FF6B00]"
                        >
                          <Receipt className="w-3.5 h-3.5 text-[#FF6B00]" />
                          <span>{copy.invoiceCustomer}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setInvoiceState({ order, mode: 'seller_settlement' })}
                          className="px-3 py-1.5 rounded-xl bg-[#111113] dark:bg-[#F7F6F3] text-white dark:text-[#111113] text-[11px] font-bold flex items-center gap-1.5 cursor-pointer hover:bg-[#FF6B00] hover:text-white"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>{copy.invoiceSettlement}</span>
                        </button>
                      </div>
                    </div>

                    {/* Customer & Seller Items */}
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
                      <div className="p-3.5 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181F] border border-[#E6E2D8] dark:border-[#262630] space-y-1">
                        <p className="font-black text-sm">{order.customerName}</p>
                        <p className="font-mono flex items-center gap-1.5 text-[#4B4741] dark:text-[#B5B0A8]" dir="ltr">
                          <Phone className="w-3.5 h-3.5 text-[#FF6B00]" />
                          {order.customerPhone}
                        </p>
                        <p className="text-[#4B4741] dark:text-[#B5B0A8] flex items-start gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#FF6B00] shrink-0 mt-0.5" />
                          <span>
                            {getGovernorateName(order.shippingAddress?.governorate || '', language)}
                            {order.shippingAddress?.delegation ? ` — ${order.shippingAddress.delegation}` : ''}
                            {order.shippingAddress?.street ? ` (${order.shippingAddress.street})` : ''}
                          </span>
                        </p>
                      </div>

                      <div className="lg:col-span-2 space-y-2">
                        {order.sellerItems.map((it, i) => (
                          <div
                            key={`${it.productId}-${i}`}
                            className="p-2.5 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181F] border border-[#E6E2D8] dark:border-[#262630] flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <img
                                src={it.productImage || '/assets/images/niapolor-badge.webp'}
                                alt=""
                                onError={handleStoreImageError}
                                className="w-11 h-11 rounded-xl object-cover shrink-0 bg-white"
                              />
                              <div className="min-w-0">
                                <p className="font-bold truncate">
                                  {it.productName?.[language] || it.productName?.ar || it.productId}
                                </p>
                                <p className="text-[11px] font-mono tabular-nums text-[#7A756D]">
                                  {it.quantity} × {formatAmount(it.unitPrice)} {currency}
                                </p>
                              </div>
                            </div>
                            <strong className="font-mono font-black tabular-nums shrink-0">
                              {formatAmount(it.totalPrice)} {currency}
                            </strong>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Financial Summary & Status Control */}
                    <div className="pt-3 border-t border-[#EFECE6] dark:border-[#23232C] flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-4 flex-wrap">
                        <span>
                          {copy.kpis.grossSold}:{' '}
                          <strong className="font-mono tabular-nums">{formatAmount(order.sellerGrossTotal)} {currency}</strong>
                        </span>
                        <span className="text-[#FF6B00]">
                          {copy.kpis.commission} ({order.commissionRate}%):{' '}
                          <strong className="font-mono tabular-nums">-{formatAmount(order.commissionAmount)} {currency}</strong>
                        </span>
                        <span className="text-emerald-600 dark:text-emerald-400">
                          {copy.kpis.netEarnings}:{' '}
                          <strong className="font-mono tabular-nums">{formatAmount(order.netVendorAmount)} {currency}</strong>
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {seller.permissions.canUpdateOrderStatus && !isTerminal ? (
                          <select
                            value={order.status}
                            onChange={(e) => void handleStatusChange(order, e.target.value as OrderStatus)}
                            className="px-3 py-1.5 rounded-xl bg-[#FAF9F7] dark:bg-[#1A1A22] border border-[#E6E2D8] dark:border-[#2C2C36] text-xs font-bold cursor-pointer focus:border-[#FF6B00]"
                          >
                            {SELLER_ORDER_STATUSES.map((st) => (
                              <option
                                key={st}
                                value={st}
                                disabled={SHIPPING_STATUS_SET.has(st) && !shipAllowed}
                              >
                                {(t.orderStatus as Record<string, string>)[st] || st}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-[11px] font-bold text-[#7A756D]">
                            {isTerminal
                              ? (t.orderStatus as Record<string, string>)[order.status]
                              : copy.permissionLocked}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: FINANCIAL LEDGER & SETTLEMENTS */}
      {activeTab === 'financials' && financials && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: copy.kpis.grossSold, val: financials.grossTotal, cls: 'text-[#111113] dark:text-[#F7F6F3]' },
              { label: copy.kpis.commission, val: financials.commissionTotal, cls: 'text-[#FF6B00]' },
              { label: copy.kpis.pending, val: financials.netPending, cls: 'text-amber-600' },
              { label: copy.kpis.eligible, val: financials.netEligible, cls: 'text-emerald-600' },
              { label: copy.kpis.settled, val: financials.netSettled, cls: 'text-sky-600' },
              { label: copy.kpis.ordersCancelled, val: financials.netReversed, cls: 'text-red-500' },
            ].map((c, idx) => (
              <div
                key={idx}
                className="p-4 rounded-2xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#25252F]"
              >
                <span className="text-[10px] font-bold text-[#7A756D] block mb-1">{c.label}</span>
                <strong className={`text-sm sm:text-base font-black font-mono tabular-nums ${c.cls}`}>
                  {formatAmount(c.val)} {currency}
                </strong>
              </div>
            ))}
          </div>

          {/* Payouts / Settlements History */}
          <div className="p-5 rounded-3xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#25252F] space-y-3">
            <h3 className="text-sm font-black">سجل التسويات والتحويلات المدفوعة</h3>
            {financials.settlements.length === 0 ? (
              <p className="text-xs text-[#7A756D] py-4">لا توجد تسويات منصرفة مسجلة بعد.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-start">
                  <thead>
                    <tr className="border-b border-[#E6E2D8] dark:border-[#262630] text-[#7A756D]">
                      <th className="py-2 px-3 text-start">رقم التسوية</th>
                      <th className="py-2 px-3 text-start">التاريخ</th>
                      <th className="py-2 px-3 text-center">الطلبات</th>
                      <th className="py-2 px-3 text-end">المبلغ المحوّل</th>
                      <th className="py-2 px-3 text-start">ملاحظة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {financials.settlements.map((st) => (
                      <tr key={st.id} className="border-b border-[#EFECE6] dark:border-[#202028]">
                        <td className="py-2.5 px-3 font-mono font-bold text-[#FF6B00]">{st.settlementNumber}</td>
                        <td className="py-2.5 px-3 font-mono">{new Date(st.settledAt).toLocaleString()}</td>
                        <td className="py-2.5 px-3 text-center font-mono">{st.ordersCount}</td>
                        <td className="py-2.5 px-3 text-end font-mono tabular-nums font-black text-emerald-600">
                          {formatAmount(st.amount)} {st.currency}
                        </td>
                        <td className="py-2.5 px-3 text-[#6B665F] dark:text-[#9A958E]">{st.note || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Per-order Ledger Entries */}
          <div className="p-5 rounded-3xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#25252F] space-y-3">
            <h3 className="text-sm font-black">دفتر القيود المالية التفصيلي ({financials.ledgerEntries.length})</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead>
                  <tr className="border-b border-[#E6E2D8] dark:border-[#262630] text-[#7A756D]">
                    <th className="py-2 px-3 text-start">رقم الطلب</th>
                    <th className="py-2 px-3 text-end">المبيعات</th>
                    <th className="py-2 px-3 text-end">العمولة</th>
                    <th className="py-2 px-3 text-end">الصافي</th>
                    <th className="py-2 px-3 text-center">الدفع</th>
                    <th className="py-2 px-3 text-center">حالة المستحقات</th>
                  </tr>
                </thead>
                <tbody>
                  {financials.ledgerEntries.map((le) => (
                    <tr key={le.id} className="border-b border-[#EFECE6] dark:border-[#202028]">
                      <td className="py-2.5 px-3 font-mono font-bold">{le.trackingNumber}</td>
                      <td className="py-2.5 px-3 text-end font-mono tabular-nums">{formatAmount(le.grossAmount)}</td>
                      <td className="py-2.5 px-3 text-end font-mono tabular-nums text-[#FF6B00]">-{formatAmount(le.commissionAmount)}</td>
                      <td className="py-2.5 px-3 text-end font-mono tabular-nums font-bold text-emerald-600">{formatAmount(le.netAmount)}</td>
                      <td className="py-2.5 px-3 text-center">{le.paymentStatus}</td>
                      <td className="py-2.5 px-3 text-center font-bold">{le.payoutStatus}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: SELLER PRODUCTS & INVENTORY */}
      {activeTab === 'products' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="text-sm font-black">
              {copy.tabs.products} ({products.length})
            </h2>
            {seller.permissions.canAddProducts ? (
              <button
                type="button"
                onClick={() => openProductModal()}
                className="px-4 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{copy.addProduct}</span>
              </button>
            ) : (
              <span className="text-xs font-bold text-[#7A756D]">{copy.permissionLocked}</span>
            )}
          </div>

          {products.length === 0 ? (
            <div className="p-10 text-center rounded-3xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#25252F] text-xs text-[#7A756D]">
              لا توجد منتجات مسجلة لحسابك بعد.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {products.map((p) => (
                <div
                  key={p.id}
                  className="p-4 rounded-3xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#25252F] space-y-3 flex flex-col justify-between"
                >
                  <div className="flex items-start gap-3">
                    <img
                      src={p.images?.[0] || '/assets/images/niapolor-badge.webp'}
                      alt=""
                      onError={handleStoreImageError}
                      className="w-16 h-16 rounded-2xl object-cover shrink-0 bg-[#FAF9F7]"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <h3 className="text-xs font-black truncate">
                        {p.name?.[language] || p.name?.ar}
                      </h3>
                      <p className="text-sm font-black font-mono tabular-nums text-[#FF6B00]">
                        {formatAmount(p.price)} {currency}
                      </p>
                      <div className="flex items-center gap-1.5 flex-wrap text-[10px] font-bold">
                        <span className="px-2 py-0.5 rounded-full bg-[#FAF9F7] dark:bg-[#1B1B23] border border-[#E6E2D8] dark:border-[#2C2C36]">
                          Stock: {p.stock}
                        </span>
                        {p.sellerApprovalStatus === 'pending_review' && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300">
                            {copy.pendingApprovalBadge}
                          </span>
                        )}
                        {p.sellerDeletionRequested && (
                          <span className="px-2 py-0.5 rounded-full bg-red-500/15 text-red-600">
                            {copy.deletionRequestedBadge}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-[#EFECE6] dark:border-[#23232C] flex items-center justify-between gap-2 text-[11px] font-bold">
                    <div className="flex items-center gap-1.5">
                      {seller.permissions.canEditProducts && (
                        <>
                          <button
                            type="button"
                            onClick={() => openProductModal(p)}
                            className="px-2.5 py-1.5 rounded-xl bg-[#FAF9F7] dark:bg-[#1B1B23] border border-[#E6E2D8] dark:border-[#2C2C36] flex items-center gap-1 cursor-pointer hover:border-[#FF6B00]"
                          >
                            <Edit className="w-3 h-3" />
                            <span>{copy.editProduct}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleProductAction(p, 'toggle_active')}
                            className="px-2.5 py-1.5 rounded-xl bg-[#FAF9F7] dark:bg-[#1B1B23] border border-[#E6E2D8] dark:border-[#2C2C36] flex items-center gap-1 cursor-pointer hover:border-[#FF6B00]"
                          >
                            {p.active === false ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                            <span>{p.active === false ? copy.showProduct : copy.hideProduct}</span>
                          </button>
                        </>
                      )}
                    </div>
                    {seller.permissions.canDeleteProducts && !p.sellerDeletionRequested && (
                      <button
                        type="button"
                        onClick={() => void handleProductAction(p, 'request_delete')}
                        className="px-2.5 py-1.5 rounded-xl bg-red-500/10 text-red-600 flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>{copy.requestDelete}</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: FINANCIAL REPORTS & EXPORT */}
      {activeTab === 'reports' && reportData && (
        <div className="space-y-4">
          <div className="niapolor-no-print p-4 rounded-3xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#25252F] flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="text-[11px] font-bold block mb-1">نوع التقرير</label>
                <select
                  value={reportType}
                  onChange={(e) => setReportType(e.target.value as any)}
                  className="px-3 py-2 rounded-xl bg-[#FAF9F7] dark:bg-[#1A1A22] border border-[#E6E2D8] dark:border-[#2C2C36] text-xs font-bold"
                >
                  <option value="sales">تقرير المبيعات والأرباح</option>
                  <option value="orders">تقرير الطلبات المكتملة والملغاة</option>
                  <option value="commissions">تقرير العمولات المقتطعة</option>
                  <option value="payouts">تقرير المدفوعات والتسويات</option>
                  <option value="top_products">تقرير المنتجات الأكثر مبيعاً</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold block mb-1">من تاريخ</label>
                <input
                  type="date"
                  value={reportFrom}
                  onChange={(e) => setReportFrom(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-[#FAF9F7] dark:bg-[#1A1A22] border border-[#E6E2D8] dark:border-[#2C2C36] text-xs font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold block mb-1">إلى تاريخ</label>
                <input
                  type="date"
                  value={reportTo}
                  onChange={(e) => setReportTo(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-[#FAF9F7] dark:bg-[#1A1A22] border border-[#E6E2D8] dark:border-[#2C2C36] text-xs font-mono"
                />
              </div>
              <button
                type="button"
                onClick={() => void loadAllPortalData()}
                className="px-3.5 py-2 rounded-xl bg-[#111113] dark:bg-[#F7F6F3] text-white dark:text-[#111113] text-xs font-bold cursor-pointer"
              >
                تطبيق
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportReportCsv}
                className="px-3.5 py-2 rounded-xl bg-[#FAF9F7] dark:bg-[#1A1A22] border border-[#E6E2D8] dark:border-[#2C2C36] text-xs font-bold flex items-center gap-1.5 cursor-pointer hover:border-[#FF6B00]"
              >
                <Download className="w-3.5 h-3.5 text-[#FF6B00]" />
                <span>{copy.exportCsv}</span>
              </button>
              <button
                type="button"
                onClick={triggerReportPrint}
                className="px-4 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{copy.printReport}</span>
              </button>
            </div>
          </div>

          <div
            id="niapolor-printable-invoice"
            className="p-6 rounded-3xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#25252F] space-y-5"
          >
            <div className="flex items-center justify-between border-b border-[#E6E2D8] dark:border-[#25252F] pb-4">
              <div>
                <h3 className="text-base font-black">{seller.storeName} — NIAPOLOR Report</h3>
                <p className="text-[11px] text-[#7A756D]">
                  {reportFrom || 'Start'} → {reportTo || 'Now'}
                </p>
              </div>
              <div className="text-end text-xs">
                <strong className="font-mono tabular-nums">{formatAmount(reportData.summary.netEarnings)} {currency}</strong>
                <span className="block text-[10px] text-[#7A756D]">{copy.kpis.netEarnings}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181F]">
                <span className="text-[10px] text-[#7A756D] block">{copy.kpis.grossSold}</span>
                <strong className="font-mono tabular-nums">{formatAmount(reportData.summary.grossSales)} {currency}</strong>
              </div>
              <div className="p-3 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181F]">
                <span className="text-[10px] text-[#7A756D] block">{copy.kpis.commission}</span>
                <strong className="font-mono tabular-nums text-[#FF6B00]">-{formatAmount(reportData.summary.commissionDeducted)} {currency}</strong>
              </div>
              <div className="p-3 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181F]">
                <span className="text-[10px] text-[#7A756D] block">{copy.kpis.ordersDone}</span>
                <strong className="font-mono text-emerald-600">{reportData.summary.completedOrders}</strong>
              </div>
              <div className="p-3 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181F]">
                <span className="text-[10px] text-[#7A756D] block">{copy.kpis.ordersCancelled}</span>
                <strong className="font-mono text-red-500">{reportData.summary.cancelledOrReturnedOrders}</strong>
              </div>
            </div>

            <div className="overflow-x-auto">
              {reportType === 'payouts' ? (
                <table className="w-full text-xs text-start">
                  <thead>
                    <tr className="border-b border-[#E6E2D8] dark:border-[#262630] text-[#7A756D]">
                      <th className="py-2 px-3 text-start">رقم التسوية</th>
                      <th className="py-2 px-3 text-start">التاريخ</th>
                      <th className="py-2 px-3 text-end">المبلغ</th>
                      <th className="py-2 px-3 text-start">ملاحظة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportData.settlements.map((s) => (
                      <tr key={s.id} className="border-b border-[#EFECE6] dark:border-[#202028]">
                        <td className="py-2 px-3 font-mono font-bold">{s.settlementNumber}</td>
                        <td className="py-2 px-3 font-mono">{new Date(s.settledAt).toLocaleDateString()}</td>
                        <td className="py-2 px-3 text-end font-mono tabular-nums font-bold">{formatAmount(s.amount)} {s.currency}</td>
                        <td className="py-2 px-3">{s.note || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : reportType === 'top_products' ? (
                <table className="w-full text-xs text-start">
                  <thead>
                    <tr className="border-b border-[#E6E2D8] dark:border-[#262630] text-[#7A756D]">
                      <th className="py-2 px-3 text-start">المنتج</th>
                      <th className="py-2 px-3 text-center">الكمية المباعة</th>
                      <th className="py-2 px-3 text-end">إجمالي الإيرادات</th>
                      <th className="py-2 px-3 text-center">المخزون المتبقي</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportData.topProducts.map((tp) => (
                      <tr key={tp.productId} className="border-b border-[#EFECE6] dark:border-[#202028]">
                        <td className="py-2 px-3 font-bold">{tp.productName?.[language] || tp.productName?.ar}</td>
                        <td className="py-2 px-3 text-center font-mono">{tp.unitsSold}</td>
                        <td className="py-2 px-3 text-end font-mono tabular-nums font-bold">{formatAmount(tp.grossRevenue)} {currency}</td>
                        <td className="py-2 px-3 text-center font-mono">{tp.currentStock}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-xs text-start">
                  <thead>
                    <tr className="border-b border-[#E6E2D8] dark:border-[#262630] text-[#7A756D]">
                      <th className="py-2 px-3 text-start">الطلب</th>
                      <th className="py-2 px-3 text-start">العميل</th>
                      <th className="py-2 px-3 text-center">الحالة</th>
                      <th className="py-2 px-3 text-end">الإجمالي</th>
                      <th className="py-2 px-3 text-end">العمولة</th>
                      <th className="py-2 px-3 text-end">الصافي</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportData.orders.map((o) => (
                      <tr key={o.id} className="border-b border-[#EFECE6] dark:border-[#202028]">
                        <td className="py-2 px-3 font-mono font-bold">{o.trackingNumber}</td>
                        <td className="py-2 px-3">{o.customerName}</td>
                        <td className="py-2 px-3 text-center">{(t.orderStatus as Record<string, string>)[o.status] || o.status}</td>
                        <td className="py-2 px-3 text-end font-mono tabular-nums">{formatAmount(o.sellerGrossTotal)}</td>
                        <td className="py-2 px-3 text-end font-mono tabular-nums text-[#FF6B00]">-{formatAmount(o.commissionAmount)}</td>
                        <td className="py-2 px-3 text-end font-mono tabular-nums font-bold text-emerald-600">{formatAmount(o.netVendorAmount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Printable Invoice Modal */}
      {invoiceState && (
        <SellerInvoiceModal
          order={invoiceState.order}
          seller={seller}
          currency={currency}
          language={language}
          siteSettings={siteSettings}
          initialMode={invoiceState.mode}
          onClose={() => setInvoiceState(null)}
        />
      )}

      {/* Change Password Modal */}
      {showPwdModal && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
          onClick={() => setShowPwdModal(false)}
        >
          <form
            onSubmit={handleChangePassword}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#131317] rounded-3xl border border-[#E6E2D8] dark:border-[#25252F] p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black">{copy.changePwd}</h3>
              <button type="button" onClick={() => setShowPwdModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            {pwdError && <p className="text-xs font-bold text-red-600">{pwdError}</p>}
            <input
              type="password"
              required
              value={curPwd}
              onChange={(e) => setCurPwd(e.target.value)}
              placeholder="كلمة المرور الحالية"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#FAF9F7] dark:bg-[#1A1A22] border border-[#E6E2D8] dark:border-[#2C2C36] text-xs"
            />
            <input
              type="password"
              required
              minLength={8}
              value={newPwd}
              onChange={(e) => setNewPwd(e.target.value)}
              placeholder="كلمة المرور الجديدة (8 أحرف على الأقل)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#FAF9F7] dark:bg-[#1A1A22] border border-[#E6E2D8] dark:border-[#2C2C36] text-xs"
            />
            <button
              type="submit"
              disabled={pwdBusy}
              className="w-full py-2.5 rounded-xl bg-[#FF6B00] text-white text-xs font-black cursor-pointer"
            >
              {pwdBusy ? '...' : 'حفظ كلمة المرور الجديدة'}
            </button>
          </form>
        </div>
      )}

      {/* Add / Edit Seller Product Modal */}
      {showProdModal && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setShowProdModal(false)}
        >
          <form
            onSubmit={handleSaveProduct}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl bg-white dark:bg-[#131317] rounded-3xl border border-[#E6E2D8] dark:border-[#25252F] p-6 space-y-4 my-6"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black">
                {editingProd ? copy.editProduct : copy.addProduct}
              </h3>
              <button type="button" onClick={() => setShowProdModal(false)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            {prodModalError && <p className="text-xs font-bold text-red-600">{prodModalError}</p>}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-bold block mb-1">اسم المنتج (عربي) *</label>
                <input
                  type="text"
                  required
                  value={prodNameAr}
                  onChange={(e) => setProdNameAr(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#FAF9F7] dark:bg-[#1A1A22] border border-[#E6E2D8] dark:border-[#2C2C36]"
                />
              </div>
              <div>
                <label className="font-bold block mb-1">Nom (FR)</label>
                <input
                  type="text"
                  value={prodNameFr}
                  onChange={(e) => setProdNameFr(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#FAF9F7] dark:bg-[#1A1A22] border border-[#E6E2D8] dark:border-[#2C2C36]"
                />
              </div>
              <div>
                <label className="font-bold block mb-1">السعر ({currency}) *</label>
                <input
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  required
                  value={prodPrice}
                  onChange={(e) => setProdPrice(e.target.value)}
                  placeholder="1400.000"
                  className="w-full px-3 py-2 rounded-xl bg-[#FAF9F7] dark:bg-[#1A1A22] border border-[#E6E2D8] dark:border-[#2C2C36] font-mono tabular-nums"
                />
                {prodPrice.trim() !== '' && (
                  <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums block mt-0.5">
                    المعاينة: {formatAmount(parseCurrencyInput(prodPrice))} {currency}
                  </span>
                )}
              </div>
              <div>
                <label className="font-bold block mb-1">السعر قبل التخفيض</label>
                <input
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  value={prodOrigPrice}
                  onChange={(e) => setProdOrigPrice(e.target.value)}
                  placeholder="1650.000"
                  className="w-full px-3 py-2 rounded-xl bg-[#FAF9F7] dark:bg-[#1A1A22] border border-[#E6E2D8] dark:border-[#2C2C36] font-mono tabular-nums"
                />
                {prodOrigPrice.trim() !== '' && (
                  <span className="text-[10px] font-bold text-[#7A756D] font-mono tabular-nums block mt-0.5">
                    المعاينة: {formatAmount(parseCurrencyInput(prodOrigPrice))} {currency}
                  </span>
                )}
              </div>
              <div>
                <label className="font-bold block mb-1">المخزون *</label>
                <input
                  type="number"
                  min="0"
                  required
                  value={prodStock}
                  onChange={(e) => setProdStock(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#FAF9F7] dark:bg-[#1A1A22] border border-[#E6E2D8] dark:border-[#2C2C36]"
                />
              </div>
              <div>
                <label className="font-bold block mb-1">القسم</label>
                <select
                  value={prodCategory}
                  onChange={(e) => setProdCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#FAF9F7] dark:bg-[#1A1A22] border border-[#E6E2D8] dark:border-[#2C2C36]"
                >
                  {categories
                    .filter((c) => c.id !== 'all')
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {resolveCategoryLabel(c, language)}
                      </option>
                    ))}
                  {!categories.some((c) => c.id === prodCategory) && (
                    <option value={prodCategory}>{prodCategory}</option>
                  )}
                </select>
              </div>
            </div>

            <div className="text-xs">
              <label className="font-bold block mb-1">وصف المنتج</label>
              <textarea
                rows={3}
                value={prodDescAr}
                onChange={(e) => setProdDescAr(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#FAF9F7] dark:bg-[#1A1A22] border border-[#E6E2D8] dark:border-[#2C2C36]"
              />
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <label className="font-bold">صور المنتج (رابط في كل سطر أو رفع مباشر)</label>
                <label className="px-3 py-1.5 rounded-xl bg-[#FF6B00]/12 text-[#FF6B00] font-bold flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{prodUploading ? '...' : 'رفع صورة'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleUploadImage}
                    className="hidden"
                  />
                </label>
              </div>
              <textarea
                rows={2}
                value={prodImagesText}
                onChange={(e) => setProdImagesText(e.target.value)}
                placeholder="https://..."
                className="w-full px-3 py-2 rounded-xl bg-[#FAF9F7] dark:bg-[#1A1A22] border border-[#E6E2D8] dark:border-[#2C2C36] font-mono text-[11px]"
              />
            </div>

            <div className="flex items-center justify-between text-xs">
              <label className="flex items-center gap-2 font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={prodActive}
                  onChange={(e) => setProdActive(e.target.checked)}
                />
                <span>متاح للعرض في المتجر</span>
              </label>
              {seller.permissions.requiresProductApproval && (
                <span className="text-[10px] text-amber-600 font-bold">
                  يخضع لمراجعة المالك قبل النشر
                </span>
              )}
            </div>

            <button
              type="submit"
              disabled={prodSaving}
              className="w-full py-2.5 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-black cursor-pointer"
            >
              {prodSaving ? '...' : 'حفظ المنتج'}
            </button>
          </form>
        </div>
      )}
    </section>
  );
};
