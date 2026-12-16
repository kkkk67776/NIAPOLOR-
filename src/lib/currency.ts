import type { Language } from '../types';

/**
 * Exact integer-millimes arithmetic (1 TND = 1,000 millimes)
 * Prevents IEEE-754 floating-point drift and guarantees consistent totals
 * across database records, checkout calculations, and printed invoices.
 */

export function toMillimes(value: unknown): number {
  const n = typeof value === 'number' ? value : parseCurrencyInput(String(value ?? 0));
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1000);
}

export function fromMillimes(millimes: number): number {
  if (!Number.isFinite(millimes)) return 0;
  return Math.round(millimes) / 1000;
}

export function roundCurrency(value: unknown): number {
  return fromMillimes(toMillimes(value));
}

export function addCurrency(...amounts: Array<number | undefined | null>): number {
  let totalMillimes = 0;
  for (const amt of amounts) {
    totalMillimes += toMillimes(amt ?? 0);
  }
  return fromMillimes(totalMillimes);
}

export function subtractCurrency(a: number, b: number): number {
  return fromMillimes(toMillimes(a) - toMillimes(b));
}

export function subtractMillimes(aMillimes: number, bMillimes: number): number {
  return Math.round(Number(aMillimes) || 0) - Math.round(Number(bMillimes) || 0);
}

export function multiplyCurrency(unitPrice: number, quantity: number): number {
  const safeQty = Math.max(0, Math.round(Number(quantity) || 0));
  return fromMillimes(toMillimes(unitPrice) * safeQty);
}

/**
 * Normalizes multilingual user input into an exact decimal number without
 * collapsing 1400 into 1.400 when commas/spaces are used as thousands separators.
 */
export function parseCurrencyInput(raw: string | number): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? roundCurrency(raw) : 0;
  }
  let s = String(raw || '').trim();
  if (!s) return 0;

  // Normalize Eastern Arabic / Persian digits & separators
  const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
  const persianDigits = '۰۱۲۳۴۵۶۷۸۹';
  s = s
    .replace(/[٠-٩]/g, (d) => String(arabicDigits.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(persianDigits.indexOf(d)))
    .replace(/٬/g, ',')
    .replace(/٫/g, '.')
    .replace(/[\s\u00A0_']/g, '');

  // Keep only digits, sign, comma, dot
  s = s.replace(/[^\d.,-]/g, '');
  if (!s) return 0;

  // If both comma and dot exist (e.g. 1,400.000), commas are thousands separators
  if (s.includes(',') && s.includes('.')) {
    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');
    if (lastDot > lastComma) {
      s = s.replace(/,/g, '');
    } else {
      // European style 1.400,500
      s = s.replace(/\./g, '').replace(',', '.');
    }
  } else if (s.includes(',')) {
    // Only comma(s) present: treat "1,400" (3 digits after comma) as thousands separator -> 1400
    // Treat "12,5" or "12,50" (1-2 digits after single comma) as decimal -> 12.5
    const parts = s.split(',');
    if (parts.length === 2 && parts[1].length !== 3) {
      s = `${parts[0]}.${parts[1]}`;
    } else {
      s = parts.join('');
    }
  }

  const parsed = Number(s);
  return Number.isFinite(parsed) ? roundCurrency(parsed) : 0;
}

export function getCurrencySymbol(currency: string = 'TND', language: Language = 'ar'): string {
  const upper = String(currency || 'TND').trim().toUpperCase();
  if (upper === 'TND' || upper === 'DT' || currency === 'د.ت') {
    return language === 'ar' ? 'د.ت' : 'TND';
  }
  if (upper === 'EUR') return '€';
  if (upper === 'USD') return '$';
  return currency || (language === 'ar' ? 'د.ت' : 'TND');
}

/**
 * Formats an amount with standard US/international thousands grouping `,` and `.` decimal
 * (e.g. 1400 -> "1,400.000", 7 -> "7.000", 1407 -> "1,407.000") so 1,400 TND never reads as 1.400.
 */
export function formatAmount(amount: unknown, decimals = 3): string {
  const safe = Number.isFinite(Number(amount)) ? roundCurrency(Number(amount)) : 0;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: true,
  }).format(safe);
}

export function formatCurrency(
  amount: unknown,
  currency: string = 'TND',
  language: Language = 'ar',
  decimals = 3
): string {
  const numStr = formatAmount(amount, decimals);
  const symbol = getCurrencySymbol(currency, language);
  return `${numStr} ${symbol}`;
}
