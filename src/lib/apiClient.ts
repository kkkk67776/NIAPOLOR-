export const PRODUCTION_API_ORIGIN = 'https://echox-store-final-production.up.railway.app';

export const STORE_FETCH_ERROR_MESSAGE = 'تعذر الاتصال بالخادم. يرجى المحاولة لاحقاً.';

/**
 * Resolves the authoritative API URL for storefront requests.
 * - Uses VITE_API_BASE_URL when explicitly configured.
 * - Uses same-origin `/api/*` on Railway itself, Cloudflare Pages (`niapolor.pages.dev`
 *   which proxies `/api/*` directly to Railway), custom production domains, and localhost.
 * - Defaults directly to the live Railway backend origin from any other host (e.g. preview iframes).
 */
export function resolveApiBaseUrl(): string {
  const configured = (
    (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE_URL) ||
    ''
  )
    .toString()
    .trim()
    .replace(/\/+$/, '');
  if (configured) {
    try {
      const host = new URL(configured).hostname.toLowerCase();
      if (host !== 'echoxstore.onrender.com' && host !== 'echox-store.onrender.com') {
        return configured;
      }
    } catch {
      // Ignore malformed VITE_API_BASE_URL and fall back to same-origin / Railway
    }
  }

  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    if (
      host === 'echox-store-final-production.up.railway.app' ||
      host.endsWith('.up.railway.app') ||
      host === 'echox-store-final.onrender.com' ||
      host.endsWith('.onrender.com') ||
      /^ais-(dev|pre)-[a-z0-9-]+\.([a-z0-9-]+\.)?run\.app$/i.test(host) ||
      host === 'niapolor.pages.dev' ||
      host.endsWith('.niapolor.pages.dev') ||
      host === 'niapolor.com' ||
      host === 'www.niapolor.com' ||
      host === 'niapolor.tn' ||
      host === 'www.niapolor.tn' ||
      host === 'localhost' ||
      host === '127.0.0.1'
    ) {
      return '';
    }
  }

  return PRODUCTION_API_ORIGIN;
}

export function buildApiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const base = resolveApiBaseUrl();
  return base ? `${base}${normalized}` : normalized;
}
