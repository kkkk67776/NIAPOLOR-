import { buildApiUrl } from './apiClient';
import { getAdminAuthHeaders, notifySessionExpired } from './security';
import type {
  CategoryItem,
  Company,
  OrderStatus,
  Product,
  SellerAccountPublic,
  SellerAccountStatus,
  SellerDashboardResponse,
  SellerFinancialsResponse,
  SellerPermissions,
  SellerScopedOrder,
  SellerTopProductStat,
  VendorLedgerEntry,
  VendorSettlementRecord,
} from '../types';

const SELLER_XRW = 'NIAPOLOR-Seller';

function sellerHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    'X-Requested-With': SELLER_XRW,
    ...(extra || {}),
  };
}

export async function loginSellerServer(identifier: string, password: string): Promise<{
  ok: boolean;
  seller?: SellerAccountPublic;
  error?: string;
}> {
  try {
    const res = await fetch(buildApiUrl('/api/seller/login'), {
      method: 'POST',
      headers: sellerHeaders({ 'Content-Type': 'application/json' }),
      credentials: 'include',
      body: JSON.stringify({ identifier, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { ok: false, error: data?.error || 'بيانات تسجيل الدخول غير صحيحة.' };
    }
    return { ok: true, seller: data.seller };
  } catch {
    return { ok: false, error: 'تعذر الاتصال بالخادم.' };
  }
}

export async function logoutSellerServer(): Promise<void> {
  try {
    await fetch(buildApiUrl('/api/seller/logout'), {
      method: 'POST',
      headers: sellerHeaders({ 'Content-Type': 'application/json' }),
      credentials: 'include',
      body: '{}',
    });
  } catch {
    // ignore
  }
}

export async function fetchSellerSessionServer(): Promise<{
  authenticated: boolean;
  seller?: SellerAccountPublic;
  company?: Company | null;
}> {
  try {
    const res = await fetch(buildApiUrl('/api/seller/me'), {
      credentials: 'include',
    });
    if (!res.ok) return { authenticated: false };
    const data = await res.json().catch(() => ({}));
    if (!data?.authenticated || !data?.seller) return { authenticated: false };
    return { authenticated: true, seller: data.seller, company: data.company || null };
  } catch {
    return { authenticated: false };
  }
}

export async function changeSellerPasswordServer(
  currentPassword: string,
  newPassword: string
): Promise<{ ok: boolean; seller?: SellerAccountPublic; error?: string }> {
  try {
    const res = await fetch(buildApiUrl('/api/seller/change-password'), {
      method: 'POST',
      headers: sellerHeaders({ 'Content-Type': 'application/json' }),
      credentials: 'include',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { ok: false, error: data?.error || 'تعذر تغيير كلمة المرور.' };
    }
    return { ok: true, seller: data.seller };
  } catch {
    return { ok: false, error: 'تعذر الاتصال بالخادم.' };
  }
}

export async function fetchSellerDashboardServer(): Promise<{
  ok: boolean;
  data?: SellerDashboardResponse;
  error?: string;
}> {
  try {
    const res = await fetch(buildApiUrl('/api/seller/dashboard'), {
      credentials: 'include',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { ok: false, error: data?.error || 'تعذر تحميل لوحة البائع.' };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, error: 'تعذر الاتصال بالخادم.' };
  }
}

export async function fetchSellerOrdersServer(): Promise<{
  ok: boolean;
  orders?: SellerScopedOrder[];
  error?: string;
}> {
  try {
    const res = await fetch(buildApiUrl('/api/seller/orders'), {
      credentials: 'include',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { ok: false, error: data?.error || 'تعذر تحميل طلبات البائع.' };
    }
    return { ok: true, orders: data.orders || [] };
  } catch {
    return { ok: false, error: 'تعذر الاتصال بالخادم.' };
  }
}

export async function updateSellerOrderStatusServer(
  orderId: string,
  status: OrderStatus,
  note?: string
): Promise<{ ok: boolean; order?: SellerScopedOrder; error?: string }> {
  try {
    const res = await fetch(buildApiUrl(`/api/seller/orders/${encodeURIComponent(orderId)}/status`), {
      method: 'PATCH',
      headers: sellerHeaders({ 'Content-Type': 'application/json' }),
      credentials: 'include',
      body: JSON.stringify({ status, ...(note ? { note } : {}) }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { ok: false, error: data?.error || 'تعذر تحديث حالة الطلب.' };
    }
    return { ok: true, order: data.order };
  } catch {
    return { ok: false, error: 'تعذر الاتصال بالخادم.' };
  }
}

export async function fetchSellerFinancialsServer(): Promise<{
  ok: boolean;
  data?: SellerFinancialsResponse;
  error?: string;
}> {
  try {
    const res = await fetch(buildApiUrl('/api/seller/financials'), {
      credentials: 'include',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { ok: false, error: data?.error || 'تعذر تحميل السجل المالي.' };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, error: 'تعذر الاتصال بالخادم.' };
  }
}

export async function fetchSellerProductsServer(): Promise<{
  ok: boolean;
  products?: Product[];
  categories?: CategoryItem[];
  error?: string;
}> {
  try {
    const res = await fetch(buildApiUrl('/api/seller/products'), {
      credentials: 'include',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { ok: false, error: data?.error || 'تعذر تحميل منتجات البائع.' };
    }
    return { ok: true, products: data.products || [], categories: data.categories || [] };
  } catch {
    return { ok: false, error: 'تعذر الاتصال بالخادم.' };
  }
}

export async function upsertSellerProductServer(
  payload: Record<string, any>,
  productId?: string
): Promise<{ ok: boolean; product?: Product; error?: string }> {
  try {
    const endpoint = productId
      ? `/api/seller/products/${encodeURIComponent(productId)}`
      : '/api/seller/products';
    const res = await fetch(buildApiUrl(endpoint), {
      method: productId ? 'PUT' : 'POST',
      headers: sellerHeaders({ 'Content-Type': 'application/json' }),
      credentials: 'include',
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { ok: false, error: data?.error || 'تعذر حفظ المنتج.' };
    }
    return { ok: true, product: data.product };
  } catch {
    return { ok: false, error: 'تعذر الاتصال بالخادم.' };
  }
}

export async function triggerSellerProductActionServer(
  productId: string,
  action: 'toggle_active' | 'request_delete',
  reason?: string
): Promise<{ ok: boolean; product?: Product; error?: string }> {
  try {
    const res = await fetch(buildApiUrl(`/api/seller/products/${encodeURIComponent(productId)}/action`), {
      method: 'POST',
      headers: sellerHeaders({ 'Content-Type': 'application/json' }),
      credentials: 'include',
      body: JSON.stringify({ action, ...(reason ? { reason } : {}) }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { ok: false, error: data?.error || 'تعذر تنفيذ الإجراء.' };
    }
    return { ok: true, product: data.product };
  } catch {
    return { ok: false, error: 'تعذر الاتصال بالخادم.' };
  }
}

export async function uploadSellerImageServer(file: File): Promise<{
  ok: boolean;
  url?: string;
  error?: string;
}> {
  try {
    const buffer = await file.arrayBuffer();
    const res = await fetch(buildApiUrl('/api/seller/media/upload'), {
      method: 'POST',
      headers: sellerHeaders({
        'Content-Type': file.type || 'application/octet-stream',
        'X-File-Name': encodeURIComponent(file.name || 'product.webp'),
      }),
      credentials: 'include',
      body: buffer,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success || !data?.url) {
      return { ok: false, error: data?.error || 'تعذر رفع الصورة.' };
    }
    return { ok: true, url: data.url };
  } catch {
    return { ok: false, error: 'تعذر الاتصال بالخادم أثناء رفع الصورة.' };
  }
}

export interface SellerReportPayload {
  seller: SellerAccountPublic;
  currency: string;
  orders: SellerScopedOrder[];
  settlements: VendorSettlementRecord[];
  ledgerEntries: VendorLedgerEntry[];
  topProducts: SellerTopProductStat[];
  summary: {
    totalOrders: number;
    completedOrders: number;
    cancelledOrReturnedOrders: number;
    grossSales: number;
    commissionDeducted: number;
    netEarnings: number;
    settledTotal: number;
    eligibleTotal: number;
    pendingTotal: number;
  };
}

export async function fetchSellerReportsServer(from?: string, to?: string): Promise<{
  ok: boolean;
  report?: SellerReportPayload;
  error?: string;
}> {
  try {
    const qs = new URLSearchParams();
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    const res = await fetch(buildApiUrl(`/api/seller/reports${qs.toString() ? `?${qs.toString()}` : ''}`), {
      credentials: 'include',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { ok: false, error: data?.error || 'تعذر تحميل التقرير.' };
    }
    return { ok: true, report: data };
  } catch {
    return { ok: false, error: 'تعذر الاتصال بالخادم.' };
  }
}

// ==========================================
// Owner Admin Seller Management API
// ==========================================

export interface EnrichedAdminSeller extends SellerAccountPublic {
  productsCount: number;
  pendingProductsCount: number;
  deletionRequestsCount: number;
  ordersCount: number;
  grossTotal: number;
  commissionTotal: number;
  netPending: number;
  netEligible: number;
  netSettled: number;
  settlements: VendorSettlementRecord[];
}

export interface AdminSellersOverviewResponse {
  sellers: EnrichedAdminSeller[];
  companies: Company[];
  pendingProducts: Product[];
  vendorSettlements: VendorSettlementRecord[];
  currency: string;
}

export async function fetchAdminSellersOverview(): Promise<{
  ok: boolean;
  data?: AdminSellersOverviewResponse;
  error?: string;
}> {
  try {
    const res = await fetch(buildApiUrl('/api/admin/sellers'), {
      headers: getAdminAuthHeaders(),
      credentials: 'include',
    });
    if (res.status === 401 || res.status === 403) {
      notifySessionExpired();
      return { ok: false, error: 'انتهت جلسة الأمان على الخادم.' };
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { ok: false, error: data?.error || 'تعذر تحميل بيانات البائعين.' };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, error: 'تعذر الاتصال بالخادم.' };
  }
}

export async function createAdminSellerServer(payload: {
  vendorId?: string;
  storeName: string;
  ownerName: string;
  email: string;
  phone: string;
  governorate: string;
  address?: string;
  logo?: string;
  password?: string;
  status?: SellerAccountStatus;
  permissions?: Partial<SellerPermissions>;
  commissionRateOverride?: number | null;
}): Promise<{
  ok: boolean;
  seller?: SellerAccountPublic;
  initialPassword?: string;
  error?: string;
}> {
  try {
    const res = await fetch(buildApiUrl('/api/admin/sellers'), {
      method: 'POST',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      credentials: 'include',
      body: JSON.stringify(payload),
    });
    if (res.status === 401 || res.status === 403) {
      notifySessionExpired();
      return { ok: false, error: 'انتهت جلسة الأمان على الخادم.' };
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { ok: false, error: data?.error || 'تعذر إنشاء حساب البائع.' };
    }
    return { ok: true, seller: data.seller, initialPassword: data.initialPassword };
  } catch {
    return { ok: false, error: 'تعذر الاتصال بالخادم.' };
  }
}

export async function updateAdminSellerServer(
  sellerId: string,
  patch: Partial<{
    storeName: string;
    ownerName: string;
    email: string;
    phone: string;
    governorate: string;
    address: string;
    logo: string;
    status: SellerAccountStatus;
    permissions: Partial<SellerPermissions>;
    commissionRateOverride: number | null;
  }>
): Promise<{ ok: boolean; seller?: SellerAccountPublic; error?: string }> {
  try {
    const res = await fetch(buildApiUrl(`/api/admin/sellers/${encodeURIComponent(sellerId)}`), {
      method: 'PUT',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      credentials: 'include',
      body: JSON.stringify(patch),
    });
    if (res.status === 401 || res.status === 403) {
      notifySessionExpired();
      return { ok: false, error: 'انتهت جلسة الأمان على الخادم.' };
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { ok: false, error: data?.error || 'تعذر تحديث حساب البائع.' };
    }
    return { ok: true, seller: data.seller };
  } catch {
    return { ok: false, error: 'تعذر الاتصال بالخادم.' };
  }
}

export async function resetAdminSellerPasswordServer(
  sellerId: string,
  newPassword?: string
): Promise<{ ok: boolean; temporaryPassword?: string; seller?: SellerAccountPublic; error?: string }> {
  try {
    const res = await fetch(buildApiUrl(`/api/admin/sellers/${encodeURIComponent(sellerId)}/reset-password`), {
      method: 'POST',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      credentials: 'include',
      body: JSON.stringify(newPassword ? { newPassword } : {}),
    });
    if (res.status === 401 || res.status === 403) {
      notifySessionExpired();
      return { ok: false, error: 'انتهت جلسة الأمان على الخادم.' };
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { ok: false, error: data?.error || 'تعذر إعادة تعيين كلمة المرور.' };
    }
    return { ok: true, temporaryPassword: data.temporaryPassword, seller: data.seller };
  } catch {
    return { ok: false, error: 'تعذر الاتصال بالخادم.' };
  }
}

export async function deleteAdminSellerServer(sellerId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(buildApiUrl(`/api/admin/sellers/${encodeURIComponent(sellerId)}`), {
      method: 'DELETE',
      headers: getAdminAuthHeaders(),
      credentials: 'include',
    });
    if (res.status === 401 || res.status === 403) {
      notifySessionExpired();
      return { ok: false, error: 'انتهت جلسة الأمان على الخادم.' };
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { ok: false, error: data?.error || 'تعذر حذف حساب البائع.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'تعذر الاتصال بالخادم.' };
  }
}

export async function reviewSellerProductServer(
  productId: string,
  decision: 'approve' | 'reject' | 'clear_delete_request'
): Promise<{ ok: boolean; product?: Product; error?: string }> {
  try {
    const res = await fetch(buildApiUrl(`/api/admin/sellers/products/${encodeURIComponent(productId)}/review`), {
      method: 'POST',
      headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
      credentials: 'include',
      body: JSON.stringify({ decision }),
    });
    if (res.status === 401 || res.status === 403) {
      notifySessionExpired();
      return { ok: false, error: 'انتهت جلسة الأمان على الخادم.' };
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) {
      return { ok: false, error: data?.error || 'تعذر حفظ قرار المراجعة.' };
    }
    return { ok: true, product: data.product };
  } catch {
    return { ok: false, error: 'تعذر الاتصال بالخادم.' };
  }
}

export function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escapeCell = (val: string | number) => {
    const s = String(val ?? '');
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const csv = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
