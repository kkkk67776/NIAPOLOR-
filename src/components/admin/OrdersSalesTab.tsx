import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Download,
  Eye,
  FileText,
  History,
  Mail,
  MapPin,
  Package,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShoppingBag,
  Trash2,
  Truck,
  User,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import type { Language, Order, OrderStatus, PaymentMethodType, SiteSettings } from '../../types';
import { getGovernorateName } from '../../data/governorates';
import { canOrderShipClient, getPaymentStatusTone } from '../../lib/payments';
import { handleStoreImageError } from '../../lib/imageFallback';

interface OrdersSalesTabProps {
  orders: Order[];
  language: Language;
  t: any;
  siteSettings?: SiteSettings;
  ordersSyncing: boolean;
  ordersSyncError: string | null;
  lastOrdersSyncAt: string | null;
  onSyncOrders: () => void;
  onOpenManualOrderModal: () => void;
  onExportCsv: () => void;
  onUpdateOrderStatus: (
    orderId: string,
    status: OrderStatus,
    note?: string,
    reason?: string
  ) => Promise<{ ok: boolean; order?: Order; error?: string }>;
  onRequestDeleteOrder: (order: Order) => void;
  onNavigateToPayments: () => void;
}

const ORDER_STATUS_META: Record<
  OrderStatus,
  {
    label: string;
    shortLabel: string;
    tone: string;
    stepIndex: number;
  }
> = {
  new: {
    label: 'طلب جديد',
    shortLabel: 'جديد',
    tone: 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30',
    stepIndex: 0,
  },
  under_confirmation: {
    label: 'قيد التأكيد الهاتفي',
    shortLabel: 'قيد التأكيد',
    tone: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30',
    stepIndex: 1,
  },
  preparing: {
    label: 'قيد التحضير والشحن',
    shortLabel: 'قيد التحضير',
    tone: 'bg-orange-500/10 text-[#FF6B00] border-[#FF6B00]/30',
    stepIndex: 2,
  },
  out_for_delivery: {
    label: 'خرج للتسليم',
    shortLabel: 'خرج للتسليم',
    tone: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
    stepIndex: 3,
  },
  delivered: {
    label: 'تم التسليم بنجاح',
    shortLabel: 'تم التسليم',
    tone: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    stepIndex: 4,
  },
  cancelled: {
    label: 'ملغى',
    shortLabel: 'ملغى',
    tone: 'bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/30',
    stepIndex: -1,
  },
};

const SEQUENTIAL_STEPS: OrderStatus[] = [
  'new',
  'under_confirmation',
  'preparing',
  'out_for_delivery',
  'delivered',
];

function getPaymentMethodLabel(method: PaymentMethodType | string | undefined): string {
  switch (method) {
    case 'cod':
      return 'الدفع عند الاستلام (COD)';
    case 'bank_transfer':
      return 'تحويل بنكي / بريدي';
    case 'poste_ccp':
      return 'البريد التونسي (CCP)';
    case 'online_payment':
      return 'دفع إلكتروني';
    case 'konnect':
      return 'دفع إلكتروني (Konnect)';
    case 'flouci':
      return 'دفع إلكتروني (Flouci)';
    default:
      return method || 'غير محدد';
  }
}

function getOrderItemsCount(order: Order): number {
  if (!Array.isArray(order.items) || order.items.length === 0) return 0;
  return order.items.reduce((sum, item) => sum + (Number(item.quantity) || 1), 0);
}

function resolveItemTitle(productName: Order['items'][number]['productName'], fallbackId: string): string {
  if (typeof productName === 'string') return productName;
  return productName?.ar || productName?.fr || productName?.en || fallbackId;
}

function formatDateTime(iso: string | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toLocaleDateString('ar-TN')} · ${d.toLocaleTimeString('ar-TN', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

export const OrdersSalesTab: React.FC<OrdersSalesTabProps> = ({
  orders,
  language,
  t,
  siteSettings,
  ordersSyncing,
  ordersSyncError,
  lastOrdersSyncAt,
  onSyncOrders,
  onOpenManualOrderModal,
  onExportCsv,
  onUpdateOrderStatus,
  onRequestDeleteOrder,
  onNavigateToPayments,
}) => {
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('all');
  const [orderPaymentFilter, setOrderPaymentFilter] = useState<string>('all');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [printingOrderId, setPrintingOrderId] = useState<string | null>(null);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [orderStatusSuccess, setOrderStatusSuccess] = useState<string | null>(null);
  const [orderStatusError, setOrderStatusError] = useState<string | null>(null);
  const [copiedTracking, setCopiedTracking] = useState<string | null>(null);
  const [cancelOrderPrompt, setCancelOrderPrompt] = useState<{
    orderId: string;
    trackingNumber: string;
  } | null>(null);
  const [cancelReasonInput, setCancelReasonInput] = useState('');

  // Real-data KPI calculations strictly derived from actual orders
  const stats = useMemo(() => {
    let totalOrders = orders.length;
    let newOrders = 0;
    let inProgressOrders = 0;
    let deliveredOrders = 0;
    let cancelledOrders = 0;
    let totalSales = 0;
    let paidAmount = 0;
    let uncollectedAmount = 0;

    for (const o of orders) {
      const amt = Number(o.totalAmount) || 0;
      if (o.status === 'new') newOrders += 1;
      else if (
        o.status === 'under_confirmation' ||
        o.status === 'preparing' ||
        o.status === 'out_for_delivery'
      ) {
        inProgressOrders += 1;
      } else if (o.status === 'delivered') {
        deliveredOrders += 1;
      } else if (o.status === 'cancelled') {
        cancelledOrders += 1;
      }

      if (o.status !== 'cancelled') {
        totalSales += amt;
        const isPaid = o.paymentStatus === 'Paid' || o.paymentStatus === 'paid';
        const isClosedPayment =
          o.paymentStatus === 'Refunded' || o.paymentStatus === 'Cancelled';
        if (isPaid) {
          paidAmount += amt;
        } else if (!isClosedPayment) {
          uncollectedAmount += amt;
        }
      }
    }

    return {
      totalOrders,
      newOrders,
      inProgressOrders,
      deliveredOrders,
      cancelledOrders,
      totalSales,
      paidAmount,
      uncollectedAmount,
    };
  }, [orders]);

  // Fast client-side filtering & newest-first ordering
  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders
      .filter((o) => {
        const matchSearch =
          !q ||
          o.trackingNumber.toLowerCase().includes(q) ||
          o.customerName.toLowerCase().includes(q) ||
          o.customerPhone.toLowerCase().includes(q) ||
          (o.paymentReference && o.paymentReference.toLowerCase().includes(q)) ||
          (Array.isArray(o.items) &&
            o.items.some((it) =>
              resolveItemTitle(it.productName, it.productId).toLowerCase().includes(q)
            ));

        const matchStatus =
          orderStatusFilter === 'all'
            ? true
            : orderStatusFilter === 'in_progress'
            ? o.status === 'under_confirmation' ||
              o.status === 'preparing' ||
              o.status === 'out_for_delivery'
            : o.status === orderStatusFilter;

        const matchPayment =
          orderPaymentFilter === 'all' || o.paymentStatus === orderPaymentFilter;

        return matchSearch && matchStatus && matchPayment;
      })
      .slice()
      .sort((a, b) => {
        const ta = new Date(a.createdAt || 0).getTime();
        const tb = new Date(b.createdAt || 0).getTime();
        return tb - ta;
      });
  }, [orders, orderSearch, orderStatusFilter, orderPaymentFilter]);

  const selectedOrder = useMemo(
    () => (selectedOrderId ? orders.find((o) => o.id === selectedOrderId) || null : null),
    [orders, selectedOrderId]
  );

  const printingOrder = useMemo(
    () => (printingOrderId ? orders.find((o) => o.id === printingOrderId) || null : null),
    [orders, printingOrderId]
  );

  useEffect(() => {
    document.body.classList.toggle('niapolor-printing-invoice', Boolean(printingOrder));
    return () => {
      document.body.classList.remove('niapolor-printing-invoice');
    };
  }, [printingOrder]);

  const handleStatusChange = async (order: Order, targetStatus: OrderStatus) => {
    setOrderStatusError(null);
    setOrderStatusSuccess(null);

    if (targetStatus === order.status) return;

    if (targetStatus === 'cancelled' && order.status !== 'cancelled') {
      setCancelReasonInput('');
      setCancelOrderPrompt({ orderId: order.id, trackingNumber: order.trackingNumber });
      return;
    }

    setUpdatingOrderId(order.id);
    const res = await onUpdateOrderStatus(order.id, targetStatus);
    setUpdatingOrderId(null);

    if (!res.ok) {
      setOrderStatusError(res.error || t.payments.shippingBlockedUnpaid);
    } else {
      const label = ORDER_STATUS_META[targetStatus]?.label || targetStatus;
      setOrderStatusSuccess(`تم تحديث حالة الطلب ${order.trackingNumber} إلى «${label}»`);
    }
  };

  const handleCopyTracking = async (code: string) => {
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(code);
        setCopiedTracking(code);
        setTimeout(() => setCopiedTracking((prev) => (prev === code ? null : prev)), 1800);
      }
    } catch {
      // Clipboard unsupported
    }
  };

  const statusTabs = [
    { id: 'all', label: 'الكل', count: stats.totalOrders },
    { id: 'new', label: 'جديد', count: stats.newOrders },
    { id: 'under_confirmation', label: 'قيد التأكيد', count: orders.filter((o) => o.status === 'under_confirmation').length },
    { id: 'preparing', label: 'قيد التحضير', count: orders.filter((o) => o.status === 'preparing').length },
    { id: 'out_for_delivery', label: 'خرج للتسليم', count: orders.filter((o) => o.status === 'out_for_delivery').length },
    { id: 'delivered', label: 'تم التسليم', count: stats.deliveredOrders },
    { id: 'cancelled', label: 'ملغى', count: stats.cancelledOrders },
  ];

  const hasActiveFilters =
    Boolean(orderSearch.trim()) ||
    orderStatusFilter !== 'all' ||
    orderPaymentFilter !== 'all';

  return (
    <div className="space-y-5 pb-12">
      {/* 1. Section Header & Primary Administrative Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#23232A] rounded-2xl p-4 sm:p-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-base sm:text-lg font-black text-[#111113] dark:text-[#F7F6F3] tracking-tight">
              إدارة الطلبات والمبيعات
            </h2>
            {lastOrdersSyncAt && !ordersSyncError && (
              <span className="text-[11px] text-[#7A756D] dark:text-[#8E8980] font-medium">
                · آخر مزامنة{' '}
                <span className="font-mono tabular-nums">
                  {new Date(lastOrdersSyncAt).toLocaleTimeString('ar-TN', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </span>
            )}
          </div>
          <p className="text-xs text-[#6B665F] dark:text-[#9A958E]">
            متابعة دورة التنفيذ والتحصيل المالي ومراجعة تفاصيل الشحن لجميع الطلبات الفعلية.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onSyncOrders}
            disabled={ordersSyncing}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] text-[#111113] dark:text-[#F7F6F3] hover:border-[#FF6B00] text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#FF6B00] ${ordersSyncing ? 'animate-spin' : ''}`} />
            <span>{ordersSyncing ? 'جارٍ المزامنة...' : 'تحديث'}</span>
          </button>

          <button
            type="button"
            onClick={onExportCsv}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] text-[#111113] dark:text-[#F7F6F3] hover:border-[#FF6B00] text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#7A756D] dark:text-[#8E8980]" />
            <span>تصدير CSV</span>
          </button>

          <button
            type="button"
            onClick={onOpenManualOrderModal}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer active:scale-95"
          >
            <Plus className="w-4 h-4" />
            <span>تسجيل طلب يدوي</span>
          </button>
        </div>
      </div>

      {/* Sync Error Notice */}
      {ordersSyncError && (
        <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs font-bold text-amber-700 dark:text-amber-300 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{ordersSyncError}</span>
          </div>
          <button
            type="button"
            onClick={onSyncOrders}
            className="underline cursor-pointer shrink-0 whitespace-nowrap"
          >
            إعادة المحاولة
          </button>
        </div>
      )}

      {/* 2. Real-Time Orders & Sales KPI Strip (2 balanced rows x 4 columns on desktop) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setOrderStatusFilter('all')}
          className={`text-start p-4 rounded-2xl bg-white dark:bg-[#131317] border transition-colors cursor-pointer ${
            orderStatusFilter === 'all'
              ? 'border-[#FF6B00]/60'
              : 'border-[#E6E2D8] dark:border-[#23232A] hover:border-[#FF6B00]/40'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#7A756D] dark:text-[#8E8980]">
            <span>إجمالي الطلبات</span>
            <ShoppingBag className="w-3.5 h-3.5 text-[#FF6B00]" />
          </div>
          <p className="text-xl sm:text-2xl font-black text-[#111113] dark:text-[#F7F6F3] font-mono tabular-nums mt-1.5">
            {stats.totalOrders}
          </p>
          <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980] mt-0.5">
            كافة الطلبات المسجلة
          </p>
        </button>

        <button
          type="button"
          onClick={() => setOrderStatusFilter('new')}
          className={`text-start p-4 rounded-2xl bg-white dark:bg-[#131317] border transition-colors cursor-pointer ${
            orderStatusFilter === 'new'
              ? 'border-sky-500/60'
              : 'border-[#E6E2D8] dark:border-[#23232A] hover:border-sky-500/40'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#7A756D] dark:text-[#8E8980]">
            <span>الطلبات الجديدة</span>
            <Clock className="w-3.5 h-3.5 text-sky-500" />
          </div>
          <p className="text-xl sm:text-2xl font-black text-sky-600 dark:text-sky-400 font-mono tabular-nums mt-1.5">
            {stats.newOrders}
          </p>
          <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980] mt-0.5">
            بانتظار التأكيد الأولي
          </p>
        </button>

        <button
          type="button"
          onClick={() => setOrderStatusFilter('in_progress')}
          className={`text-start p-4 rounded-2xl bg-white dark:bg-[#131317] border transition-colors cursor-pointer ${
            orderStatusFilter === 'in_progress'
              ? 'border-[#FF6B00]/60'
              : 'border-[#E6E2D8] dark:border-[#23232A] hover:border-[#FF6B00]/40'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#7A756D] dark:text-[#8E8980]">
            <span>قيد التنفيذ</span>
            <Truck className="w-3.5 h-3.5 text-[#FF6B00]" />
          </div>
          <p className="text-xl sm:text-2xl font-black text-[#FF6B00] font-mono tabular-nums mt-1.5">
            {stats.inProgressOrders}
          </p>
          <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980] mt-0.5">
            تأكيد · تحضير · توصيل
          </p>
        </button>

        <button
          type="button"
          onClick={() => setOrderStatusFilter('delivered')}
          className={`text-start p-4 rounded-2xl bg-white dark:bg-[#131317] border transition-colors cursor-pointer ${
            orderStatusFilter === 'delivered'
              ? 'border-emerald-500/60'
              : 'border-[#E6E2D8] dark:border-[#23232A] hover:border-emerald-500/40'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#7A756D] dark:text-[#8E8980]">
            <span>الطلبات المسلّمة</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
          </div>
          <p className="text-xl sm:text-2xl font-black text-emerald-600 dark:text-emerald-400 font-mono tabular-nums mt-1.5">
            {stats.deliveredOrders}
          </p>
          <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980] mt-0.5">
            مكتملة بنجاح
          </p>
        </button>

        <button
          type="button"
          onClick={() => setOrderStatusFilter('cancelled')}
          className={`text-start p-4 rounded-2xl bg-white dark:bg-[#131317] border transition-colors cursor-pointer ${
            orderStatusFilter === 'cancelled'
              ? 'border-red-500/60'
              : 'border-[#E6E2D8] dark:border-[#23232A] hover:border-red-500/40'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#7A756D] dark:text-[#8E8980]">
            <span>الطلبات الملغاة</span>
            <XCircle className="w-3.5 h-3.5 text-red-500" />
          </div>
          <p className="text-xl sm:text-2xl font-black text-red-600 dark:text-red-400 font-mono tabular-nums mt-1.5">
            {stats.cancelledOrders}
          </p>
          <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980] mt-0.5">
            مستبعدة من المبيعات
          </p>
        </button>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#23232A]">
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#7A756D] dark:text-[#8E8980]">
            <span>إجمالي المبيعات</span>
            <Banknote className="w-3.5 h-3.5 text-[#FF6B00]" />
          </div>
          <p className="text-lg sm:text-xl font-black text-[#111113] dark:text-[#F7F6F3] font-mono tabular-nums mt-1.5">
            {stats.totalSales.toFixed(3)}{' '}
            <span className="text-[11px] font-bold text-[#FF6B00]">د.ت</span>
          </p>
          <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980] mt-0.5">
            صافي الطلبات غير الملغاة
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#23232A]">
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#7A756D] dark:text-[#8E8980]">
            <span>المبالغ المدفوعة</span>
            <Wallet className="w-3.5 h-3.5 text-emerald-500" />
          </div>
          <p className="text-lg sm:text-xl font-black text-emerald-600 dark:text-emerald-400 font-mono tabular-nums mt-1.5">
            {stats.paidAmount.toFixed(3)}{' '}
            <span className="text-[11px] font-bold">د.ت</span>
          </p>
          <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980] mt-0.5">
            محصّلة ومؤكدة فعلياً
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#23232A]">
          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#7A756D] dark:text-[#8E8980]">
            <span>المبالغ غير المحصلة</span>
            <CreditCard className="w-3.5 h-3.5 text-amber-500" />
          </div>
          <p className="text-lg sm:text-xl font-black text-amber-600 dark:text-amber-400 font-mono tabular-nums mt-1.5">
            {stats.uncollectedAmount.toFixed(3)}{' '}
            <span className="text-[11px] font-bold">د.ت</span>
          </p>
          <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980] mt-0.5">
            عند الاستلام أو بانتظار التحويل
          </p>
        </div>
      </div>

      {/* 3. Search & Multi-Faceted Filter Bar */}
      <div className="bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#23232A] rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#7A756D] dark:text-[#8E8980] absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="ابحث برقم الطلب، اسم المشتري، رقم الهاتف، مرجع الدفع أو اسم المنتج..."
              value={orderSearch}
              onChange={(e) => setOrderSearch(e.target.value)}
              className="w-full min-h-[42px] text-xs py-2 ps-10 pe-8 rounded-xl border border-[#E6E2D8] dark:border-[#23232A] bg-[#FAF9F7] dark:bg-[#18181D] text-[#111113] dark:text-[#F7F6F3] outline-none focus:border-[#FF6B00] transition-colors"
            />
            {orderSearch && (
              <button
                type="button"
                onClick={() => setOrderSearch('')}
                aria-label="مسح البحث"
                className="absolute end-2.5 top-1/2 -translate-y-1/2 p-1 text-[#7A756D] hover:text-[#111113] dark:hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <select
              value={orderPaymentFilter}
              onChange={(e) => setOrderPaymentFilter(e.target.value)}
              aria-label="تصفية حسب حالة الدفع"
              className="min-h-[42px] text-xs py-2 px-3 rounded-xl border border-[#E6E2D8] dark:border-[#23232A] bg-[#FAF9F7] dark:bg-[#18181D] text-[#111113] dark:text-[#F7F6F3] font-bold outline-none focus:border-[#FF6B00] cursor-pointer flex-1 md:flex-none"
            >
              <option value="all">كل حالات الدفع</option>
              <option value="Paid">مدفوع (Paid)</option>
              <option value="Cash on Delivery">الدفع عند الاستلام</option>
              <option value="Awaiting Bank Transfer">بانتظار التحويل</option>
              <option value="Payment Verification">قيد مراجعة الوصل</option>
              <option value="Pending Payment">بانتظار الدفع</option>
              <option value="Payment Failed">فشل الدفع</option>
              <option value="Cancelled">ملغى (Cancelled)</option>
              <option value="Refunded">مسترجع (Refunded)</option>
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setOrderSearch('');
                  setOrderStatusFilter('all');
                  setOrderPaymentFilter('all');
                }}
                className="min-h-[42px] px-3 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#23232A] text-xs font-bold text-[#FF6B00] hover:bg-[#FF6B00]/10 whitespace-nowrap shrink-0 cursor-pointer"
              >
                إعادة ضبط
              </button>
            )}
          </div>
        </div>

        {/* Sequential Order Status Segmented Filter Bar */}
        <div className="flex items-center justify-between gap-3 pt-1 border-t border-[#E6E2D8] dark:border-[#23232A]">
          <div className="flex items-center gap-1.5 overflow-x-auto py-1 scrollbar-none">
            {statusTabs.map((st) => {
              const active = orderStatusFilter === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setOrderStatusFilter(st.id)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer flex items-center gap-1.5 ${
                    active
                      ? 'bg-[#FF6B00] text-white'
                      : 'bg-[#FAF9F7] dark:bg-[#18181D] text-[#5A5854] dark:text-[#B5B0A8] hover:text-[#111113] dark:hover:text-white border border-[#E6E2D8] dark:border-[#23232A]'
                  }`}
                >
                  <span>{st.label}</span>
                  <span
                    className={`text-[10px] font-mono tabular-nums ${
                      active ? 'text-white/90' : 'text-[#7A756D] dark:text-[#8E8980]'
                    }`}
                  >
                    ({st.count})
                  </span>
                </button>
              );
            })}
          </div>

          <span className="hidden sm:inline text-[11px] font-semibold text-[#7A756D] dark:text-[#8E8980] whitespace-nowrap shrink-0 tabular-nums">
            المعروض: {filteredOrders.length} من {orders.length}
          </span>
        </div>
      </div>

      {/* Feedback Banners */}
      {orderStatusSuccess && (
        <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{orderStatusSuccess}</span>
          </div>
          <button
            type="button"
            onClick={() => setOrderStatusSuccess(null)}
            className="text-[#7A756D] dark:text-[#8E8980] hover:text-[#111113] dark:hover:text-[#F7F6F3] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {orderStatusError && (
        <div className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/30 text-xs font-bold text-red-600 dark:text-red-400 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{orderStatusError}</span>
          </div>
          <button
            type="button"
            onClick={() => setOrderStatusError(null)}
            className="text-[#7A756D] dark:text-[#8E8980] hover:text-[#111113] dark:hover:text-[#F7F6F3] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 4. Empty State vs Orders Workspace */}
      {filteredOrders.length === 0 ? (
        <div className="p-10 text-center bg-white dark:bg-[#131317] rounded-2xl border border-[#E6E2D8] dark:border-[#23232A] space-y-3">
          <ShoppingBag className="w-9 h-9 text-[#8E8980] mx-auto opacity-70" />
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-[#111113] dark:text-[#F7F6F3]">
              لا توجد طلبات مطابقة للمعايير المحددة
            </h3>
            <p className="text-xs text-[#7A756D] dark:text-[#8E8980]">
              {hasActiveFilters
                ? 'جرّب تعديل كلمات البحث أو إعادة ضبط فلاتر الحالة والدفع.'
                : 'ستظهر جميع الطلبات الواردة من المتجر أو المسجلة يدوياً هنا فورياً.'}
            </p>
          </div>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={() => {
                setOrderSearch('');
                setOrderStatusFilter('all');
                setOrderPaymentFilter('all');
              }}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FF6B00] text-white text-xs font-bold cursor-pointer"
            >
              عرض كافة الطلبات
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenManualOrderModal}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FF6B00] text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>تسجيل طلب يدوي</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Desktop High-Density Enterprise Data Table */}
          <div className="hidden lg:block bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#23232A] rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-start border-collapse">
                <thead>
                  <tr className="border-b border-[#E6E2D8] dark:border-[#23232A] bg-[#FAF9F7] dark:bg-[#18181D] text-[11px] font-bold text-[#7A756D] dark:text-[#8E8980]">
                    <th className="py-3 px-4 text-start whitespace-nowrap">رقم الطلب والتاريخ</th>
                    <th className="py-3 px-3 text-start whitespace-nowrap">المشتري</th>
                    <th className="py-3 px-3 text-start whitespace-nowrap">المنتجات</th>
                    <th className="py-3 px-3 text-start whitespace-nowrap">الدفع والتحصيل</th>
                    <th className="py-3 px-3 text-start whitespace-nowrap">الشحن والتسليم</th>
                    <th className="py-3 px-3 text-end whitespace-nowrap">الإجمالي</th>
                    <th className="py-3 px-3 text-start whitespace-nowrap">حالة الطلب</th>
                    <th className="py-3 px-4 text-end whitespace-nowrap">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E2D8] dark:divide-[#23232A] text-xs">
                  {filteredOrders.map((o) => {
                    const shipAllowed = canOrderShipClient(o);
                    const itemsCount = getOrderItemsCount(o);
                    const firstItemTitle =
                      Array.isArray(o.items) && o.items.length > 0
                        ? resolveItemTitle(o.items[0].productName, o.items[0].productId)
                        : 'طلب يدوي / مباشر';
                    const paymentLabel =
                      (t.payments.statuses as Record<string, string>)[o.paymentStatus] ||
                      o.paymentStatus;
                    const govLabel = o.shippingAddress?.governorate
                      ? getGovernorateName(o.shippingAddress.governorate, language)
                      : '—';
                    const isUpdating = updatingOrderId === o.id;

                    return (
                      <tr
                        key={o.id}
                        className="hover:bg-[#FAF9F7]/80 dark:hover:bg-[#18181D]/80 transition-colors align-middle"
                      >
                        {/* Order # & Date */}
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedOrderId(o.id)}
                            className="font-mono font-black text-[#111113] dark:text-[#F7F6F3] hover:text-[#FF6B00] transition-colors cursor-pointer block text-start"
                          >
                            {o.trackingNumber}
                          </button>
                          <span className="text-[11px] text-[#7A756D] dark:text-[#8E8980] font-mono tabular-nums block mt-0.5">
                            {formatDateTime(o.createdAt)}
                          </span>
                        </td>

                        {/* Buyer */}
                        <td className="py-3.5 px-3 max-w-[190px]">
                          <div className="font-bold text-[#111113] dark:text-[#F7F6F3] truncate" title={o.customerName}>
                            {o.customerName}
                          </div>
                          <a
                            href={`tel:${o.customerPhone}`}
                            dir="ltr"
                            className="text-[11px] font-mono text-[#FF6B00] hover:underline inline-block mt-0.5"
                          >
                            {o.customerPhone}
                          </a>
                        </td>

                        {/* Products Count & Preview */}
                        <td className="py-3.5 px-3 max-w-[200px]">
                          <div className="font-bold text-[#111113] dark:text-[#F7F6F3] tabular-nums">
                            {itemsCount > 0 ? `${itemsCount} ${itemsCount === 1 ? 'قطعة' : 'قطع'}` : '1 طلب'}
                          </div>
                          <div
                            className="text-[11px] text-[#7A756D] dark:text-[#8E8980] truncate mt-0.5"
                            title={firstItemTitle}
                          >
                            {firstItemTitle}
                            {Array.isArray(o.items) && o.items.length > 1
                              ? ` +${o.items.length - 1}`
                              : ''}
                          </div>
                        </td>

                        {/* Payment Status (Strictly separated from Order Status) + Method */}
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center text-[11px] font-bold px-2 py-0.5 rounded-md border ${getPaymentStatusTone(
                              o.paymentStatus
                            )}`}
                          >
                            {paymentLabel}
                          </span>
                          <div className="text-[11px] text-[#7A756D] dark:text-[#8E8980] mt-1">
                            {getPaymentMethodLabel(o.paymentMethod)}
                          </div>
                        </td>

                        {/* Shipping & Delivery */}
                        <td className="py-3.5 px-3 max-w-[180px]">
                          <div className="font-semibold text-[#111113] dark:text-[#F7F6F3] truncate">
                            {govLabel}
                            {o.shippingAddress?.delegation || o.shippingAddress?.city
                              ? ` · ${o.shippingAddress.delegation || o.shippingAddress.city}`
                              : ''}
                          </div>
                          <div className="text-[11px] text-[#7A756D] dark:text-[#8E8980] truncate mt-0.5">
                            {o.carrierName || 'NIAPOLOR Delivery'}
                          </div>
                        </td>

                        {/* Total */}
                        <td className="py-3.5 px-3 text-end whitespace-nowrap">
                          <span className="text-sm font-black text-[#FF6B00] font-mono tabular-nums">
                            {(Number(o.totalAmount) || 0).toFixed(3)}
                          </span>
                          <span className="text-[10px] font-bold text-[#7A756D] dark:text-[#8E8980] ms-1">
                            {o.currency || 'د.ت'}
                          </span>
                        </td>

                        {/* Order Status Control (Strictly separated from Payment) */}
                        <td className="py-3.5 px-3 whitespace-nowrap">
                          <select
                            value={o.status}
                            disabled={isUpdating}
                            onChange={(e) => void handleStatusChange(o, e.target.value as OrderStatus)}
                            aria-label={`تغيير حالة الطلب ${o.trackingNumber}`}
                            className={`min-h-[36px] text-xs py-1.5 px-2.5 rounded-lg border font-bold cursor-pointer outline-none focus:border-[#FF6B00] bg-white dark:bg-[#18181D] text-[#111113] dark:text-[#F7F6F3] disabled:opacity-50 ${
                              o.status === 'cancelled'
                                ? 'border-red-500/40'
                                : o.status === 'delivered'
                                ? 'border-emerald-500/40'
                                : 'border-[#D6D0C4] dark:border-[#32323C]'
                            }`}
                          >
                            <option value="new">طلب جديد</option>
                            <option value="under_confirmation">قيد التأكيد الهاتفي</option>
                            <option value="preparing" disabled={!shipAllowed}>
                              قيد التحضير والشحن
                            </option>
                            <option value="out_for_delivery" disabled={!shipAllowed}>
                              خرج للتسليم
                            </option>
                            <option value="delivered" disabled={!shipAllowed}>
                              تم التسليم بنجاح
                            </option>
                            <option value="cancelled">ملغى</option>
                          </select>
                          {!shipAllowed && (
                            <button
                              type="button"
                              onClick={onNavigateToPayments}
                              className="block text-[10px] font-bold text-amber-600 dark:text-amber-400 hover:underline mt-1 cursor-pointer"
                            >
                              تأكيد الدفع للشحن ←
                            </button>
                          )}
                        </td>

                        {/* Actions */}
                        <td className="py-3.5 px-4 text-end whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedOrderId(o.id)}
                              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#FAF9F7] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] hover:border-[#FF6B00] text-[#111113] dark:text-[#F7F6F3] text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5 text-[#FF6B00]" />
                              <span>التفاصيل</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setPrintingOrderId(o.id)}
                              aria-label={`طباعة فاتورة الطلب ${o.trackingNumber}`}
                              title="طباعة الفاتورة / وصل التسليم"
                              className="min-h-[36px] min-w-[36px] p-2 rounded-lg text-[#7A756D] dark:text-[#8E8980] hover:text-[#FF6B00] hover:bg-[#FF6B00]/10 inline-flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onRequestDeleteOrder(o)}
                              aria-label={`حذف الطلب ${o.trackingNumber}`}
                              title="حذف هذا الطلب نهائياً"
                              className="min-h-[36px] min-w-[36px] p-2 rounded-lg text-[#7A756D] dark:text-[#8E8980] hover:text-red-600 hover:bg-red-500/10 inline-flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile & Tablet Structured Administrative Cards */}
          <div className="lg:hidden space-y-3">
            {filteredOrders.map((o) => {
              const shipAllowed = canOrderShipClient(o);
              const itemsCount = getOrderItemsCount(o);
              const statusMeta = ORDER_STATUS_META[o.status] || ORDER_STATUS_META.new;
              const paymentLabel =
                (t.payments.statuses as Record<string, string>)[o.paymentStatus] ||
                o.paymentStatus;
              const govLabel = o.shippingAddress?.governorate
                ? getGovernorateName(o.shippingAddress.governorate, language)
                : '';
              const isUpdating = updatingOrderId === o.id;

              return (
                <article
                  key={o.id}
                  className="rounded-2xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#23232A] overflow-hidden"
                >
                  {/* Card Top Bar: Tracking #, Date, and Amount */}
                  <div className="p-4 pb-3 flex items-start justify-between gap-3 border-b border-[#E6E2D8] dark:border-[#23232A]">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setSelectedOrderId(o.id)}
                          className="text-sm font-black font-mono text-[#111113] dark:text-[#F7F6F3] hover:text-[#FF6B00] cursor-pointer"
                        >
                          {o.trackingNumber}
                        </button>
                        <span className="text-[11px] font-semibold text-[#7A756D] dark:text-[#8E8980]">
                          · {statusMeta.shortLabel}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980] font-mono tabular-nums mt-0.5">
                        {formatDateTime(o.createdAt)}
                      </p>
                    </div>

                    <div className="text-end shrink-0">
                      <span className="text-base font-black text-[#FF6B00] font-mono tabular-nums block leading-tight">
                        {(Number(o.totalAmount) || 0).toFixed(3)}{' '}
                        <span className="text-[11px] font-bold">{o.currency || 'د.ت'}</span>
                      </span>
                      <span className="text-[11px] text-[#7A756D] dark:text-[#8E8980] tabular-nums">
                        {itemsCount > 0 ? `${itemsCount} ${itemsCount === 1 ? 'منتج' : 'منتجات'}` : '1 طلب'}
                      </span>
                    </div>
                  </div>

                  {/* Card Middle: Buyer, Shipping, and Payment Info (Separated & Clean) */}
                  <div className="p-4 py-3 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <User className="w-3.5 h-3.5 text-[#7A756D] dark:text-[#8E8980] shrink-0" />
                        <span className="font-bold text-[#111113] dark:text-[#F7F6F3] truncate">
                          {o.customerName}
                        </span>
                      </div>
                      <a
                        href={`tel:${o.customerPhone}`}
                        dir="ltr"
                        className="font-mono font-bold text-[#FF6B00] hover:underline shrink-0"
                      >
                        {o.customerPhone}
                      </a>
                    </div>

                    <div className="flex items-start gap-2 text-[11px] text-[#6B665F] dark:text-[#9A958E]">
                      <MapPin className="w-3.5 h-3.5 text-[#7A756D] dark:text-[#8E8980] shrink-0 mt-0.5" />
                      <span>
                        {govLabel ? `ولاية ${govLabel}` : 'غير محدد'}
                        {o.shippingAddress?.delegation || o.shippingAddress?.city
                          ? ` · ${o.shippingAddress.delegation || o.shippingAddress.city}`
                          : ''}
                        {' · '}
                        {o.carrierName || 'NIAPOLOR Delivery'}
                      </span>
                    </div>

                    {/* Separated Payment Row */}
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E6E2D8]/70 dark:border-[#23232A]/70">
                      <span className="text-[11px] text-[#6B665F] dark:text-[#9A958E]">
                        {getPaymentMethodLabel(o.paymentMethod)}
                      </span>
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${getPaymentStatusTone(
                          o.paymentStatus
                        )}`}
                      >
                        {paymentLabel}
                      </span>
                    </div>

                    {Array.isArray(o.items) && o.items.length > 0 && (
                      <p className="text-[11px] text-[#5A5854] dark:text-[#B5B0A8] line-clamp-2 pt-1">
                        {o.items
                          .map((it) => `${it.quantity}× ${resolveItemTitle(it.productName, it.productId)}`)
                          .join('، ')}
                      </p>
                    )}

                    {!shipAllowed && (
                      <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-700 dark:text-amber-300 flex items-center justify-between gap-2">
                        <span>{t.payments.shippingBlockedUnpaid}</span>
                        <button
                          type="button"
                          onClick={onNavigateToPayments}
                          className="font-black text-[#FF6B00] hover:underline shrink-0 cursor-pointer"
                        >
                          تأكيد الدفع ←
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Card Footer: Order Status Select + Details Button + Delete */}
                  <div className="px-4 py-3 bg-[#FAF9F7] dark:bg-[#18181D] border-t border-[#E6E2D8] dark:border-[#23232A] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-1 min-w-[170px]">
                      <span className="text-[11px] font-bold text-[#7A756D] dark:text-[#8E8980] shrink-0">
                        حالة الطلب:
                      </span>
                      <select
                        value={o.status}
                        disabled={isUpdating}
                        onChange={(e) => void handleStatusChange(o, e.target.value as OrderStatus)}
                        aria-label={`حالة الطلب ${o.trackingNumber}`}
                        className="flex-1 min-h-[40px] text-xs py-1.5 px-2.5 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#131317] font-bold text-[#111113] dark:text-[#F7F6F3] cursor-pointer outline-none focus:border-[#FF6B00]"
                      >
                        <option value="new">طلب جديد</option>
                        <option value="under_confirmation">قيد التأكيد الهاتفي</option>
                        <option value="preparing" disabled={!shipAllowed}>
                          قيد التحضير والشحن
                        </option>
                        <option value="out_for_delivery" disabled={!shipAllowed}>
                          خرج للتسليم
                        </option>
                        <option value="delivered" disabled={!shipAllowed}>
                          تم التسليم بنجاح
                        </option>
                        <option value="cancelled">ملغى</option>
                      </select>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setSelectedOrderId(o.id)}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#111113] dark:bg-[#23232C] hover:bg-[#FF6B00] dark:hover:bg-[#FF6B00] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>التفاصيل</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onRequestDeleteOrder(o)}
                        aria-label={`حذف الطلب ${o.trackingNumber}`}
                        className="min-h-[40px] min-w-[40px] p-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] text-[#7A756D] dark:text-[#8E8980] hover:text-red-600 hover:border-red-500/40 inline-flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      {/* 5. Comprehensive Order Details Modal */}
      {selectedOrder && (() => {
        const shipAllowed = canOrderShipClient(selectedOrder);
        const statusMeta = ORDER_STATUS_META[selectedOrder.status] || ORDER_STATUS_META.new;
        const paymentLabel =
          (t.payments.statuses as Record<string, string>)[selectedOrder.paymentStatus] ||
          selectedOrder.paymentStatus;
        const currency = selectedOrder.currency || 'د.ت';
        const isUpdating = updatingOrderId === selectedOrder.id;

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/70 backdrop-blur-xs overflow-y-auto"
            onClick={() => setSelectedOrderId(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-3xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#23232A] rounded-3xl shadow-2xl overflow-hidden my-auto max-h-[90vh] flex flex-col text-[#111113] dark:text-[#F7F6F3]"
            >
              {/* Modal Header */}
              <div className="px-5 sm:px-6 py-4 bg-[#FAF9F7] dark:bg-[#18181D] border-b border-[#E6E2D8] dark:border-[#23232A] flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base sm:text-lg font-black font-mono text-[#111113] dark:text-[#F7F6F3]">
                      {selectedOrder.trackingNumber}
                    </h3>
                    <button
                      type="button"
                      onClick={() => void handleCopyTracking(selectedOrder.trackingNumber)}
                      title="نسخ رقم الطلب"
                      className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 text-[#7A756D] dark:text-[#8E8980] hover:text-[#FF6B00] transition-colors cursor-pointer"
                    >
                      {copiedTracking === selectedOrder.trackingNumber ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-md border ${statusMeta.tone}`}>
                      {statusMeta.label}
                    </span>
                    <span
                      className={`text-[11px] font-bold px-2.5 py-0.5 rounded-md border ${getPaymentStatusTone(
                        selectedOrder.paymentStatus
                      )}`}
                    >
                      {paymentLabel}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#7A756D] dark:text-[#8E8980]">
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                      <Calendar className="w-3.5 h-3.5" />
                      <span>أُنشئ: {formatDateTime(selectedOrder.createdAt)}</span>
                    </span>
                    {selectedOrder.updatedAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          آخر تحديث: {formatDateTime(selectedOrder.updatedAt)}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedOrderId(null)}
                  aria-label="إغلاق تفاصيل الطلب"
                  className="min-w-[40px] min-h-[40px] rounded-xl bg-white dark:bg-[#131317] border border-[#E6E2D8] dark:border-[#23232A] text-[#7A756D] dark:text-[#8E8980] hover:text-[#111113] dark:hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="overflow-y-auto p-5 sm:p-6 space-y-6">
                {/* Sequential Order Workflow Bar */}
                {selectedOrder.status === 'cancelled' ? (
                  <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/30 flex items-start gap-3 text-xs">
                    <XCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-black text-red-600 dark:text-red-400">
                        تم إلغاء هذا الطلب
                      </p>
                      {selectedOrder.cancelReason && (
                        <p className="text-[#5A5854] dark:text-[#B5B0A8]">
                          السبب: {selectedOrder.cancelReason}
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <span className="text-xs font-bold text-[#7A756D] dark:text-[#8E8980] block">
                      مسار تنفيذ الطلب
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      {SEQUENTIAL_STEPS.map((stKey, idx) => {
                        const meta = ORDER_STATUS_META[stKey];
                        const currentIdx = statusMeta.stepIndex;
                        const isCompleted = currentIdx >= idx;
                        const isCurrent = selectedOrder.status === stKey;
                        return (
                          <div
                            key={stKey}
                            className={`p-2.5 rounded-xl border text-center transition-colors ${
                              isCurrent
                                ? 'bg-[#FF6B00]/12 border-[#FF6B00] text-[#FF6B00]'
                                : isCompleted
                                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                                : 'bg-[#FAF9F7] dark:bg-[#18181D] border-[#E6E2D8] dark:border-[#23232A] text-[#7A756D] dark:text-[#8E8980]'
                            }`}
                          >
                            <span className="text-[10px] font-mono font-bold block opacity-75">
                              0{idx + 1}
                            </span>
                            <span className="text-[11px] font-bold block mt-0.5 truncate">
                              {meta.shortLabel}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {!shipAllowed && (
                  <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span className="font-bold">{t.payments.shippingBlockedUnpaid}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedOrderId(null);
                        onNavigateToPayments();
                      }}
                      className="font-black text-[#FF6B00] hover:underline cursor-pointer"
                    >
                      مراجعة وتأكيد الدفع ←
                    </button>
                  </div>
                )}

                {/* 2-Column Buyer/Shipping & Payment Summary */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Customer & Delivery Address */}
                  <div className="p-4 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] space-y-3">
                    <h4 className="text-xs font-black text-[#111113] dark:text-[#F7F6F3] flex items-center gap-2 pb-2 border-b border-[#E6E2D8] dark:border-[#23232A]">
                      <User className="w-4 h-4 text-[#FF6B00]" />
                      <span>بيانات المشتري وعنوان التسليم</span>
                    </h4>
                    <div className="space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#7A756D] dark:text-[#8E8980]">الاسم الكامل</span>
                        <span className="font-bold text-[#111113] dark:text-[#F7F6F3]">
                          {selectedOrder.customerName}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#7A756D] dark:text-[#8E8980]">رقم الهاتف</span>
                        <a
                          href={`tel:${selectedOrder.customerPhone}`}
                          dir="ltr"
                          className="font-mono font-bold text-[#FF6B00] hover:underline inline-flex items-center gap-1"
                        >
                          <Phone className="w-3 h-3" />
                          <span>{selectedOrder.customerPhone}</span>
                        </a>
                      </div>
                      {selectedOrder.customerEmail && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#7A756D] dark:text-[#8E8980]">البريد الإلكتروني</span>
                          <span className="font-mono text-[#111113] dark:text-[#F7F6F3] inline-flex items-center gap-1 truncate max-w-[200px]">
                            <Mail className="w-3 h-3 text-[#7A756D] shrink-0" />
                            <span className="truncate">{selectedOrder.customerEmail}</span>
                          </span>
                        </div>
                      )}
                      <div className="pt-2 border-t border-[#E6E2D8] dark:border-[#23232A] space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-[#7A756D] dark:text-[#8E8980] shrink-0">الولاية والمعتمدية</span>
                          <span className="font-bold text-end">
                            {selectedOrder.shippingAddress?.governorate
                              ? getGovernorateName(selectedOrder.shippingAddress.governorate, language)
                              : '—'}
                            {selectedOrder.shippingAddress?.delegation || selectedOrder.shippingAddress?.city
                              ? ` · ${
                                  selectedOrder.shippingAddress.delegation ||
                                  selectedOrder.shippingAddress.city
                                }`
                              : ''}
                          </span>
                        </div>
                        {selectedOrder.shippingAddress?.street && (
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-[#7A756D] dark:text-[#8E8980] shrink-0">العنوان</span>
                            <span className="text-end text-[#5A5854] dark:text-[#B5B0A8]">
                              {selectedOrder.shippingAddress.street}
                            </span>
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#7A756D] dark:text-[#8E8980]">شركة التوصيل</span>
                          <span className="font-semibold">
                            {selectedOrder.carrierName || 'NIAPOLOR Delivery'}
                          </span>
                        </div>
                        {selectedOrder.estimatedDelivery && (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[#7A756D] dark:text-[#8E8980]">المدة المقدرة</span>
                            <span className="font-semibold">{selectedOrder.estimatedDelivery}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Payment & Verification Info */}
                  <div className="p-4 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] space-y-3">
                    <h4 className="text-xs font-black text-[#111113] dark:text-[#F7F6F3] flex items-center gap-2 pb-2 border-b border-[#E6E2D8] dark:border-[#23232A]">
                      <CreditCard className="w-4 h-4 text-[#FF6B00]" />
                      <span>معلومات الدفع والفوترة</span>
                    </h4>
                    <div className="space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#7A756D] dark:text-[#8E8980]">وسيلة الدفع</span>
                        <span className="font-bold">
                          {getPaymentMethodLabel(selectedOrder.paymentMethod)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#7A756D] dark:text-[#8E8980]">حالة الدفع</span>
                        <span
                          className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${getPaymentStatusTone(
                            selectedOrder.paymentStatus
                          )}`}
                        >
                          {paymentLabel}
                        </span>
                      </div>
                      {selectedOrder.paymentReference && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#7A756D] dark:text-[#8E8980]">المرجع المالي</span>
                          <span className="font-mono font-bold text-[#111113] dark:text-[#F7F6F3]">
                            {selectedOrder.paymentReference}
                          </span>
                        </div>
                      )}
                      {selectedOrder.transactionId && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#7A756D] dark:text-[#8E8980]">معرّف المعاملة</span>
                          <span className="font-mono text-[11px]">
                            {selectedOrder.transactionId}
                          </span>
                        </div>
                      )}
                      {selectedOrder.couponCode && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#7A756D] dark:text-[#8E8980]">كود الخصم</span>
                          <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                            {selectedOrder.couponCode}
                          </span>
                        </div>
                      )}

                      {selectedOrder.transferProof && (
                        <div className="pt-2 border-t border-[#E6E2D8] dark:border-[#23232A] space-y-1.5">
                          <span className="text-[11px] font-bold text-[#FF6B00] block">
                            إثبات التحويل المرفق
                          </span>
                          <p className="text-[11px] text-[#5A5854] dark:text-[#B5B0A8]">
                            المرسل: <strong>{selectedOrder.transferProof.senderName}</strong> · المرجع:{' '}
                            <strong className="font-mono">
                              {selectedOrder.transferProof.referenceNumber}
                            </strong>
                          </p>
                          {selectedOrder.transferProof.receiptImageDataUrl && (
                            <a
                              href={selectedOrder.transferProof.receiptImageDataUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#FF6B00] hover:underline"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>عرض صورة وصل التحويل</span>
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Products & Pricing Breakdown */}
                <div className="border border-[#E6E2D8] dark:border-[#23232A] rounded-2xl overflow-hidden">
                  <div className="px-4 py-3 bg-[#FAF9F7] dark:bg-[#18181D] border-b border-[#E6E2D8] dark:border-[#23232A] flex items-center justify-between">
                    <h4 className="text-xs font-black flex items-center gap-2">
                      <Package className="w-4 h-4 text-[#FF6B00]" />
                      <span>المنتجات والكميات ({getOrderItemsCount(selectedOrder)})</span>
                    </h4>
                  </div>

                  {Array.isArray(selectedOrder.items) && selectedOrder.items.length > 0 ? (
                    <div className="divide-y divide-[#E6E2D8] dark:divide-[#23232A]">
                      {selectedOrder.items.map((item, idx) => (
                        <div
                          key={`${item.productId}-${idx}`}
                          className="p-3.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <img
                              src={item.productImage || '/assets/images/niapolor-badge.webp'}
                              alt={resolveItemTitle(item.productName, item.productId)}
                              referrerPolicy="no-referrer"
                              onError={handleStoreImageError}
                              className="w-12 h-12 rounded-xl object-cover bg-[#FAF9F7] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="font-bold text-[#111113] dark:text-[#F7F6F3] truncate">
                                {resolveItemTitle(item.productName, item.productId)}
                              </p>
                              <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980] mt-0.5 font-mono tabular-nums">
                                {(Number(item.unitPrice) || 0).toFixed(3)} {currency} × {item.quantity}
                                {item.companyName ? ` · ${item.companyName}` : ''}
                              </p>
                            </div>
                          </div>
                          <div className="text-end font-mono font-black tabular-nums shrink-0">
                            {(Number(item.totalPrice) || (Number(item.unitPrice) || 0) * (Number(item.quantity) || 1)).toFixed(3)}{' '}
                            <span className="text-[10px] font-bold text-[#7A756D] dark:text-[#8E8980]">
                              {currency}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-4 text-xs text-[#7A756D] dark:text-[#8E8980]">
                      طلب يدوي مباشر مسجل بالمبلغ الإجمالي دون بنود كتالوج محددة.
                    </div>
                  )}

                  {/* Pricing Totals Footer */}
                  <div className="p-4 bg-[#FAF9F7] dark:bg-[#18181D] border-t border-[#E6E2D8] dark:border-[#23232A] space-y-1.5 text-xs">
                    <div className="flex items-center justify-between text-[#5A5854] dark:text-[#B5B0A8]">
                      <span>المجموع الفرعي</span>
                      <span className="font-mono tabular-nums">
                        {(Number(selectedOrder.subtotal) || 0).toFixed(3)} {currency}
                      </span>
                    </div>
                    {(Number(selectedOrder.discount) || 0) > 0 && (
                      <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400">
                        <span>التخفيض</span>
                        <span className="font-mono tabular-nums">
                          -{(Number(selectedOrder.discount) || 0).toFixed(3)} {currency}
                        </span>
                      </div>
                    )}
                    {(Number(selectedOrder.taxAmount) || 0) > 0 && (
                      <div className="flex items-center justify-between text-[#5A5854] dark:text-[#B5B0A8]">
                        <span>الضرائب</span>
                        <span className="font-mono tabular-nums">
                          {(Number(selectedOrder.taxAmount) || 0).toFixed(3)} {currency}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between text-[#5A5854] dark:text-[#B5B0A8]">
                      <span>رسوم الشحن</span>
                      <span className="font-mono tabular-nums">
                        {(Number(selectedOrder.shippingFee) || 0).toFixed(3)} {currency}
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-[#E6E2D8] dark:border-[#23232A] text-sm font-black">
                      <span>المجموع النهائي</span>
                      <span className="text-[#FF6B00] font-mono tabular-nums">
                        {(Number(selectedOrder.totalAmount) || 0).toFixed(3)} {currency}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Order Notes & Status History Timeline */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Status History */}
                  <div className="p-4 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] space-y-3">
                    <h4 className="text-xs font-black flex items-center gap-2 pb-2 border-b border-[#E6E2D8] dark:border-[#23232A]">
                      <History className="w-4 h-4 text-[#FF6B00]" />
                      <span>سجل تطور حالة الطلب</span>
                    </h4>
                    {Array.isArray(selectedOrder.statusHistory) &&
                    selectedOrder.statusHistory.length > 0 ? (
                      <div className="space-y-2.5 text-xs">
                        {selectedOrder.statusHistory
                          .slice()
                          .reverse()
                          .map((entry, idx) => {
                            const meta = ORDER_STATUS_META[entry.status] || ORDER_STATUS_META.new;
                            return (
                              <div
                                key={`${entry.status}-${entry.timestamp}-${idx}`}
                                className="flex items-start justify-between gap-2 pb-2 border-b last:border-b-0 last:pb-0 border-[#E6E2D8]/60 dark:border-[#23232A]/60"
                              >
                                <div className="space-y-0.5">
                                  <span className="font-bold text-[#111113] dark:text-[#F7F6F3] block">
                                    {meta.label}
                                  </span>
                                  {entry.note && (
                                    <span className="text-[11px] text-[#7A756D] dark:text-[#8E8980] block">
                                      {entry.note}
                                    </span>
                                  )}
                                </div>
                                <span className="text-[10px] font-mono tabular-nums text-[#7A756D] dark:text-[#8E8980] shrink-0">
                                  {formatDateTime(entry.timestamp)}
                                </span>
                              </div>
                            );
                          })}
                      </div>
                    ) : (
                      <p className="text-[11px] text-[#7A756D] dark:text-[#8E8980]">
                        لا تتوفر تغييرات مسجلة للحالة بعد.
                      </p>
                    )}
                  </div>

                  {/* Notes */}
                  <div className="p-4 rounded-2xl bg-[#FAF9F7] dark:bg-[#18181D] border border-[#E6E2D8] dark:border-[#23232A] space-y-3">
                    <h4 className="text-xs font-black flex items-center gap-2 pb-2 border-b border-[#E6E2D8] dark:border-[#23232A]">
                      <FileText className="w-4 h-4 text-[#FF6B00]" />
                      <span>ملاحظات الطلب</span>
                    </h4>
                    <p className="text-xs text-[#5A5854] dark:text-[#B5B0A8] leading-relaxed">
                      {selectedOrder.notes?.trim() || 'لا توجد ملاحظات إضافية مسجلة على هذا الطلب.'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Modal Sticky Administrative Footer */}
              <div className="px-5 sm:px-6 py-3.5 bg-[#FAF9F7] dark:bg-[#18181D] border-t border-[#E6E2D8] dark:border-[#23232A] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                  <span className="text-xs font-bold text-[#7A756D] dark:text-[#8E8980] shrink-0">
                    تحديث الحالة:
                  </span>
                  <select
                    value={selectedOrder.status}
                    disabled={isUpdating}
                    onChange={(e) =>
                      void handleStatusChange(selectedOrder, e.target.value as OrderStatus)
                    }
                    className="flex-1 max-w-xs min-h-[40px] text-xs py-1.5 px-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-white dark:bg-[#131317] font-bold text-[#111113] dark:text-[#F7F6F3] cursor-pointer outline-none focus:border-[#FF6B00]"
                  >
                    <option value="new">طلب جديد</option>
                    <option value="under_confirmation">قيد التأكيد الهاتفي</option>
                    <option value="preparing" disabled={!shipAllowed}>
                      قيد التحضير والشحن
                    </option>
                    <option value="out_for_delivery" disabled={!shipAllowed}>
                      خرج للتسليم
                    </option>
                    <option value="delivered" disabled={!shipAllowed}>
                      تم التسليم بنجاح
                    </option>
                    <option value="cancelled">تم إلغاء الطلب</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPrintingOrderId(selectedOrder.id)}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#131317] border border-[#D6D0C4] dark:border-[#32323C] hover:border-[#FF6B00] text-[#111113] dark:text-[#F7F6F3] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Printer className="w-3.5 h-3.5 text-[#FF6B00]" />
                    <span>طباعة الفاتورة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedOrder;
                      setSelectedOrderId(null);
                      onRequestDeleteOrder(target);
                    }}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 border border-red-500/30 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف الطلب</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedOrderId(null)}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-[#111113] dark:bg-[#23232C] hover:bg-[#FF6B00] dark:hover:bg-[#FF6B00] text-white text-xs font-bold cursor-pointer transition-colors"
                  >
                    إغلاق
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 6. Cancel Order & Stock Restoration Confirmation Dialog */}
      {cancelOrderPrompt && (
        <div
          className="fixed inset-0 z-[55] flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
          onClick={() => setCancelOrderPrompt(null)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#23232A] p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="text-sm font-black">
              تأكيد إلغاء الطلب ({cancelOrderPrompt.trackingNumber})
            </h4>
            <p className="text-xs text-[#5A5854] dark:text-[#B5B0A8] leading-relaxed">
              سيتم إلغاء الطلب وإرجاع الكميات المخصومة إلى المخزون تلقائياً لمرة واحدة وتسجيل ذلك في سجل المخزون.
            </p>
            <textarea
              rows={3}
              value={cancelReasonInput}
              onChange={(e) => setCancelReasonInput(e.target.value)}
              placeholder="سبب الإلغاء (اختياري)..."
              className="w-full text-xs p-3 rounded-xl border border-[#D6D0C4] dark:border-[#32323C] bg-transparent outline-none focus:border-[#FF6B00]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelOrderPrompt(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#18181D] text-xs font-bold cursor-pointer"
              >
                تراجع
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = cancelOrderPrompt;
                  const reason = cancelReasonInput.trim() || 'Cancelled by admin';
                  setCancelOrderPrompt(null);
                  setUpdatingOrderId(target.orderId);
                  const res = await onUpdateOrderStatus(target.orderId, 'cancelled', reason, reason);
                  setUpdatingOrderId(null);
                  if (!res.ok) {
                    setOrderStatusError(res.error || 'تعذر إلغاء الطلب');
                  } else {
                    setOrderStatusSuccess(
                      `تم إلغاء الطلب ${target.trackingNumber} وإرجاع المخزون بنجاح ✓`
                    );
                  }
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
              >
                تأكيد الإلغاء وإرجاع المخزون
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 7. Official A4 Printable Invoice & Packing Slip Modal */}
      {printingOrder && (() => {
        const currency = printingOrder.currency || 'د.ت';
        const statusMeta = ORDER_STATUS_META[printingOrder.status] || ORDER_STATUS_META.new;
        const paymentLabel =
          (t.payments.statuses as Record<string, string>)[printingOrder.paymentStatus] ||
          printingOrder.paymentStatus;
        const storeName = siteSettings?.storeName || 'NIAPOLOR';
        const legalEntity = siteSettings?.legalEntityName;
        const rneOrReg =
          siteSettings?.legalProfile?.rneNumber || siteSettings?.commercialRegisterId;
        const taxId = siteSettings?.legalProfile?.taxId;
        const govName = printingOrder.shippingAddress?.governorate
          ? getGovernorateName(printingOrder.shippingAddress.governorate, 'ar')
          : '—';

        return (
          <div
            className="fixed inset-0 z-[65] flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-xs overflow-y-auto"
            onClick={() => setPrintingOrderId(null)}
          >
            <div
              id="niapolor-printable-invoice"
              onClick={(e) => e.stopPropagation()}
              dir="rtl"
              className="w-full max-w-3xl bg-white text-[#111113] rounded-2xl shadow-2xl border border-[#E6E2D8] overflow-hidden my-auto max-h-[92vh] flex flex-col"
            >
              {/* Screen Action Toolbar (Hidden during printing) */}
              <div className="niapolor-no-print px-5 py-3.5 bg-[#FAF9F7] border-b border-[#E6E2D8] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-black text-[#111113]">
                  <Printer className="w-4 h-4 text-[#FF6B00]" />
                  <span>معاينة الفاتورة الرسمية / وصل التسليم — {printingOrder.trackingNumber}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>طباعة / حفظ PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintingOrderId(null)}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white border border-[#D6D0C4] hover:border-[#111113] text-[#111113] text-xs font-bold cursor-pointer"
                  >
                    إغلاق
                  </button>
                </div>
              </div>

              {/* A4 Printable Sheet Content */}
              <div className="overflow-y-auto p-6 sm:p-8 space-y-6 bg-white text-[#111113]">
                {/* Invoice Header: Brand & Document Metadata */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b-2 border-[#111113]">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2.5">
                      {siteSettings?.logoUrl && (
                        <img
                          src={siteSettings.logoUrl}
                          alt={storeName}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-lg object-contain border border-[#E6E2D8]"
                        />
                      )}
                      <div>
                        <h2 className="text-xl font-black tracking-tight text-[#111113]">
                          {storeName}
                        </h2>
                        {legalEntity && (
                          <p className="text-[11px] font-semibold text-[#5A5854]">{legalEntity}</p>
                        )}
                      </div>
                    </div>
                    <div className="text-[11px] text-[#5A5854] space-y-0.5">
                      {siteSettings?.address && <p>{siteSettings.address}</p>}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                        {siteSettings?.supportPhone && (
                          <span dir="ltr" className="font-mono">Tel: {siteSettings.supportPhone}</span>
                        )}
                        {siteSettings?.officialEmail && (
                          <span dir="ltr" className="font-mono">{siteSettings.officialEmail}</span>
                        )}
                      </div>
                      {(rneOrReg || taxId) && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono">
                          {rneOrReg && <span>RNE/RC: {rneOrReg}</span>}
                          {taxId && <span>MF: {taxId}</span>}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="sm:text-end space-y-1">
                    <span className="inline-block text-[11px] font-black uppercase tracking-wider px-2.5 py-1 rounded bg-[#111113] text-white">
                      فاتورة طلب رسمية · FACTURE
                    </span>
                    <p className="text-base font-black font-mono text-[#111113] pt-1">
                      {printingOrder.trackingNumber}
                    </p>
                    <p className="text-[11px] text-[#5A5854] font-mono tabular-nums">
                      التاريخ: {formatDateTime(printingOrder.createdAt)}
                    </p>
                    <p className="text-[11px] font-bold text-[#111113]">
                      حالة الطلب: {statusMeta.label}
                    </p>
                  </div>
                </div>

                {/* Buyer & Payment Meta Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div className="p-4 rounded-xl border border-[#D6D0C4] bg-[#FAF9F7] space-y-1.5">
                    <h3 className="text-[11px] font-black uppercase tracking-wide text-[#5A5854] pb-1 border-b border-[#E6E2D8]">
                      بيانات العميل والتسليم
                    </h3>
                    <p className="font-black text-sm text-[#111113]">{printingOrder.customerName}</p>
                    <p dir="ltr" className="font-mono font-bold text-[#111113] w-fit">
                      {printingOrder.customerPhone}
                    </p>
                    {printingOrder.customerEmail && (
                      <p dir="ltr" className="font-mono text-[11px] text-[#5A5854] w-fit">
                        {printingOrder.customerEmail}
                      </p>
                    )}
                    <p className="text-[#111113] pt-1">
                      ولاية {govName}
                      {printingOrder.shippingAddress?.delegation || printingOrder.shippingAddress?.city
                        ? ` — ${printingOrder.shippingAddress.delegation || printingOrder.shippingAddress.city}`
                        : ''}
                    </p>
                    {printingOrder.shippingAddress?.street && (
                      <p className="text-[#5A5854]">{printingOrder.shippingAddress.street}</p>
                    )}
                  </div>

                  <div className="p-4 rounded-xl border border-[#D6D0C4] bg-[#FAF9F7] space-y-1.5">
                    <h3 className="text-[11px] font-black uppercase tracking-wide text-[#5A5854] pb-1 border-b border-[#E6E2D8]">
                      بيانات الدفع والشحن
                    </h3>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#5A5854]">وسيلة الدفع:</span>
                      <span className="font-bold">{getPaymentMethodLabel(printingOrder.paymentMethod)}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#5A5854]">حالة الدفع:</span>
                      <span className="font-bold">{paymentLabel}</span>
                    </div>
                    {printingOrder.paymentReference && (
                      <div className="flex justify-between gap-2">
                        <span className="text-[#5A5854]">المرجع المالي:</span>
                        <span className="font-mono font-bold">{printingOrder.paymentReference}</span>
                      </div>
                    )}
                    <div className="flex justify-between gap-2">
                      <span className="text-[#5A5854]">شركة التوصيل:</span>
                      <span className="font-bold">{printingOrder.carrierName || 'NIAPOLOR Delivery'}</span>
                    </div>
                    {printingOrder.estimatedDelivery && (
                      <div className="flex justify-between gap-2">
                        <span className="text-[#5A5854]">التوصيل المتوقع:</span>
                        <span className="font-semibold">{printingOrder.estimatedDelivery}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Line Items Table */}
                <div className="border border-[#D6D0C4] rounded-xl overflow-hidden">
                  <table className="w-full text-start border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#F3F1EC] border-b border-[#D6D0C4] text-[11px] font-black text-[#111113]">
                        <th className="py-2.5 px-3 text-start">#</th>
                        <th className="py-2.5 px-3 text-start">المنتج / البيان</th>
                        <th className="py-2.5 px-3 text-center">الكمية</th>
                        <th className="py-2.5 px-3 text-end">سعر الوحدة</th>
                        <th className="py-2.5 px-3 text-end">الإجمالي</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6E2D8]">
                      {Array.isArray(printingOrder.items) && printingOrder.items.length > 0 ? (
                        printingOrder.items.map((item, idx) => {
                          const unitPrice = Number(item.unitPrice) || 0;
                          const qty = Number(item.quantity) || 1;
                          const lineTotal = Number(item.totalPrice) || unitPrice * qty;
                          return (
                            <tr key={`${item.productId}-${idx}`}>
                              <td className="py-2.5 px-3 font-mono tabular-nums text-[#5A5854]">
                                {idx + 1}
                              </td>
                              <td className="py-2.5 px-3">
                                <p className="font-bold text-[#111113]">
                                  {resolveItemTitle(item.productName, item.productId)}
                                </p>
                                {(item.sku || item.companyName) && (
                                  <p className="text-[10px] text-[#5A5854] font-mono">
                                    {[item.sku ? `SKU: ${item.sku}` : '', item.companyName || '']
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </p>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono font-bold tabular-nums">
                                {qty}
                              </td>
                              <td className="py-2.5 px-3 text-end font-mono tabular-nums">
                                {unitPrice.toFixed(3)} {currency}
                              </td>
                              <td className="py-2.5 px-3 text-end font-mono font-black tabular-nums">
                                {lineTotal.toFixed(3)} {currency}
                              </td>
                            </tr>
                          );
                        })
                      ) : (
                        <tr>
                          <td colSpan={5} className="py-4 px-3 text-center text-[#5A5854]">
                            طلب مباشر مسجل بالمبلغ الإجمالي ({(Number(printingOrder.totalAmount) || 0).toFixed(3)} {currency})
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Totals Summary Box */}
                <div className="flex flex-col sm:flex-row justify-between items-start gap-4">
                  <div className="text-[11px] text-[#5A5854] space-y-1 max-w-sm">
                    {printingOrder.notes?.trim() && (
                      <p>
                        <strong className="text-[#111113]">ملاحظات الطلب:</strong> {printingOrder.notes}
                      </p>
                    )}
                    <p>يرجى التحقق من سلامة الطرد ومطابقة المنتجات عند الاستلام.</p>
                  </div>

                  <div className="w-full sm:w-72 p-4 rounded-xl border border-[#D6D0C4] bg-[#FAF9F7] space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-[#5A5854]">المجموع الفرعي</span>
                      <span className="font-mono tabular-nums font-semibold">
                        {(Number(printingOrder.subtotal) || 0).toFixed(3)} {currency}
                      </span>
                    </div>
                    {(Number(printingOrder.discount) || 0) > 0 && (
                      <div className="flex justify-between text-emerald-700">
                        <span>التخفيض</span>
                        <span className="font-mono tabular-nums font-semibold">
                          -{(Number(printingOrder.discount) || 0).toFixed(3)} {currency}
                        </span>
                      </div>
                    )}
                    {(Number(printingOrder.taxAmount) || 0) > 0 && (
                      <div className="flex justify-between">
                        <span className="text-[#5A5854]">الضرائب (TVA)</span>
                        <span className="font-mono tabular-nums font-semibold">
                          {(Number(printingOrder.taxAmount) || 0).toFixed(3)} {currency}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-[#5A5854]">رسوم التوصيل</span>
                      <span className="font-mono tabular-nums font-semibold">
                        {(Number(printingOrder.shippingFee) || 0).toFixed(3)} {currency}
                      </span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-[#D6D0C4] text-sm font-black text-[#111113]">
                      <span>المجموع الصافي للدفع</span>
                      <span className="font-mono tabular-nums">
                        {(Number(printingOrder.totalAmount) || 0).toFixed(3)} {currency}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Official Footer Stamp Line */}
                <div className="pt-4 border-t border-[#E6E2D8] flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#7A756D]">
                  <span>{storeName} · وثيقة طلب صادرة إلكترونياً من النظام الإداري</span>
                  <span className="font-mono">{printingOrder.trackingNumber}</span>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
