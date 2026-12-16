import QRCode from 'qrcode';
import { getAdminAuthHeaders } from './security';
import type {
  AuthorizedInvoiceBundle,
  InvoiceSignaturePublicInfo,
  InvoiceVerificationResult,
  SignedInvoiceRecord,
} from '../types';

export async function fetchAuthorizedInvoice(
  orderIdOrTracking: string,
  trackingToken?: string
): Promise<{
  ok: boolean;
  error?: string;
  invoiceBundle?: AuthorizedInvoiceBundle;
  publicSecurityInfo?: InvoiceSignaturePublicInfo;
}> {
  try {
    const headers: Record<string, string> = {
      ...getAdminAuthHeaders(),
    };
    if (trackingToken) {
      headers['X-Tracking-Token'] = trackingToken;
    }
    const qs = trackingToken ? `?token=${encodeURIComponent(trackingToken)}` : '';
    const res = await fetch(
      `/api/invoices/order/${encodeURIComponent(orderIdOrTracking)}${qs}`,
      {
        method: 'GET',
        credentials: 'include',
        headers,
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.invoiceBundle) {
      return {
        ok: false,
        error: data?.error || 'تعذر تحميل الفاتورة الرقمية المختومة.',
      };
    }
    return {
      ok: true,
      invoiceBundle: data.invoiceBundle,
      publicSecurityInfo: data.publicSecurityInfo,
    };
  } catch {
    return {
      ok: false,
      error: 'تعذر الاتصال بخادم التحقق من الفواتير.',
    };
  }
}

export async function verifyInvoiceByRef(
  ref: string,
  params?: {
    digestPrefix?: string;
    sigPrefix?: string;
    checkAmount?: string;
    printedSerial?: string;
  }
): Promise<{
  ok: boolean;
  error?: string;
  verification?: InvoiceVerificationResult;
}> {
  try {
    const sp = new URLSearchParams();
    if (params?.digestPrefix) sp.set('h', params.digestPrefix);
    if (params?.sigPrefix) sp.set('s', params.sigPrefix);
    if (params?.checkAmount) sp.set('amount', params.checkAmount);
    if (params?.printedSerial) sp.set('serial', params.printedSerial);
    const qs = sp.toString();
    const res = await fetch(
      `/api/invoices/verify/${encodeURIComponent(ref)}${qs ? `?${qs}` : ''}`,
      {
        method: 'GET',
        credentials: 'include',
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.verification) {
      return {
        ok: false,
        error: data?.error || 'تعذر إجراء فحص التحقق.',
      };
    }
    return {
      ok: true,
      verification: data.verification,
    };
  } catch {
    return {
      ok: false,
      error: 'تعذر الاتصال بخادم التحقق.',
    };
  }
}

export async function verifyInvoiceManual(input: {
  ref: string;
  digestPrefix?: string;
  sigPrefix?: string;
  checkAmount?: string;
  printedSerial?: string;
}): Promise<{
  ok: boolean;
  error?: string;
  verification?: InvoiceVerificationResult;
}> {
  try {
    const res = await fetch('/api/invoices/verify-manual', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.verification) {
      return {
        ok: false,
        error: data?.error || 'تعذر إجراء التحقق اليدوي.',
      };
    }
    return {
      ok: true,
      verification: data.verification,
    };
  } catch {
    return {
      ok: false,
      error: 'تعذر الاتصال بخادم التحقق.',
    };
  }
}

export async function fetchPublicInvoiceKeyInfo(): Promise<InvoiceSignaturePublicInfo | null> {
  try {
    const res = await fetch('/api/invoices/public-key', {
      method: 'GET',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.publicKeyPem) return null;
    return data as InvoiceSignaturePublicInfo;
  } catch {
    return null;
  }
}

export async function adminReissueSignedInvoice(
  orderId: string,
  reason?: string
): Promise<{ ok: boolean; error?: string; invoice?: SignedInvoiceRecord }> {
  try {
    const res = await fetch(`/api/admin/invoices/${encodeURIComponent(orderId)}/reissue`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...getAdminAuthHeaders(),
      },
      body: JSON.stringify({ reason }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.invoice) {
      return { ok: false, error: data?.error || 'تعذر إعادة إصدار نسخة موقّعة جديدة.' };
    }
    return { ok: true, invoice: data.invoice };
  } catch {
    return { ok: false, error: 'تعذر الاتصال بالخادم.' };
  }
}

export async function buildInvoiceQrDataUrl(verifyUrl: string): Promise<string> {
  try {
    return await QRCode.toDataURL(verifyUrl, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 220,
      color: {
        dark: '#111113',
        light: '#FDFCF8',
      },
    });
  } catch {
    return '';
  }
}

export function buildPublicVerifyUrl(invoiceNumber: string, payloadHash: string, origin?: string): string {
  const base =
    (origin && origin.replace(/\/$/, '')) ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://niapolor.pages.dev');
  return `${base}/verify-invoice/${encodeURIComponent(invoiceNumber)}?h=${encodeURIComponent(
    payloadHash.slice(0, 16)
  )}`;
}
