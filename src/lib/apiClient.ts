export const PRODUCTION_API_ORIGIN = 'https://echoxstore-production.up.railway.app';
export const SECONDARY_RAILWAY_API_ORIGIN = PRODUCTION_API_ORIGIN;

export const STORE_FETCH_ERROR_MESSAGE = 'تعذر الاتصال بالخادم. يرجى المحاولة لاحقاً.';

export interface BackendHealthResult {
  origin: string;
  healthy: boolean;
  status: string;
  securityReady: boolean;
  durablePersistence: boolean;
  hostingPlatform?: string;
  hostingRole?: string;
  checkedAtMs: number;
  error?: string;
}

export interface SelectedBackendResult {
  ok: boolean;
  baseUrl: string | null;
  role: 'primary' | 'secondary' | 'none';
  health: BackendHealthResult | null;
  reason?: string;
}

const HEALTH_CACHE_TTL_MS = 15_000;
const backendHealthCache = new Map<string, BackendHealthResult>();

function sanitizeConfiguredOrigin(raw: unknown): string {
  const cleaned = String(raw || '').trim().replace(/\/+$/, '');
  if (!cleaned) return '';
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    const host = parsed.hostname.toLowerCase();
    if (host === 'echoxstore.onrender.com' || host === 'echox-store.onrender.com') {
      return '';
    }
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return '';
  }
}

export function getConfiguredSecondaryApiOrigin(): string {
  const configured =
    typeof import.meta !== 'undefined'
      ? (import.meta as any).env?.VITE_SECONDARY_API_ORIGIN
      : '';
  return sanitizeConfiguredOrigin(configured);
}

/**
 * Resolves the authoritative API URL for storefront requests.
 * - Uses VITE_API_BASE_URL when explicitly configured.
 * - Uses same-origin `/api/*` on Vercel primary hosting (`*.vercel.app`), Railway secondary hosting,
 *   Cloudflare Pages (`niapolor.pages.dev`), custom production domains, Render, and localhost.
 * - Defaults directly to the live Railway backend origin from any other host (e.g. preview iframes).
 */
export function resolveApiBaseUrl(): string {
  const configured =
    typeof import.meta !== 'undefined'
      ? (import.meta as any).env?.VITE_API_BASE_URL
      : '';
  const sanitized = sanitizeConfiguredOrigin(configured);
  if (sanitized) {
    return sanitized;
  }

  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    if (
      host === 'niapolor.vercel.app' ||
      host.endsWith('.vercel.app') ||
      host === 'echoxstore-production.up.railway.app' ||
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

export function buildApiUrl(path: string, baseOverride?: string | null): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const base = baseOverride !== undefined && baseOverride !== null ? baseOverride : resolveApiBaseUrl();
  return base ? `${base.replace(/\/+$/, '')}${normalized}` : normalized;
}

export function clearBackendHealthCache(): void {
  backendHealthCache.clear();
}

/**
 * Verifies that a backend origin responds with a genuine NIAPOLOR API health JSON payload.
 * HTML error pages, 5xx errors, timeouts, or mismatched services are treated as unhealthy.
 */
export async function probeBackendHealth(
  origin: string,
  options?: { timeoutMs?: number; force?: boolean; requireDurable?: boolean }
): Promise<BackendHealthResult> {
  const normalized = origin.trim().replace(/\/+$/, '');
  const now = Date.now();
  const cached = backendHealthCache.get(normalized);
  if (!options?.force && cached && now - cached.checkedAtMs < HEALTH_CACHE_TTL_MS) {
    return cached;
  }

  const controller = new AbortController();
  const timeoutMs = Math.max(1000, Math.min(options?.timeoutMs ?? 4000, 10000));
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = normalized ? `${normalized}/api/health` : '/api/health';
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.toLowerCase().includes('application/json')) {
      const result: BackendHealthResult = {
        origin: normalized,
        healthy: false,
        status: `http_${res.status}`,
        securityReady: false,
        durablePersistence: false,
        checkedAtMs: now,
        error: `Unexpected health response (${res.status})`,
      };
      backendHealthCache.set(normalized, result);
      return result;
    }
    const payload = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    const isNiapolorApi =
      Boolean(payload) &&
      payload?.service === 'echox-store-api' &&
      typeof payload?.status === 'string';
    const durablePersistence = Boolean(payload?.durablePersistence);
    const securityReady = Boolean(payload?.securityReady);
    const healthy = isNiapolorApi && (!options?.requireDurable || durablePersistence);
    const result: BackendHealthResult = {
      origin: normalized,
      healthy,
      status: isNiapolorApi ? String(payload?.status) : 'invalid_payload',
      securityReady,
      durablePersistence,
      hostingPlatform: typeof payload?.hostingPlatform === 'string' ? payload.hostingPlatform : undefined,
      hostingRole: typeof payload?.hostingRole === 'string' ? payload.hostingRole : undefined,
      checkedAtMs: now,
      ...(healthy ? {} : { error: isNiapolorApi ? 'Backend durability check failed' : 'Unrecognized API payload' }),
    };
    backendHealthCache.set(normalized, result);
    return result;
  } catch (err) {
    const result: BackendHealthResult = {
      origin: normalized,
      healthy: false,
      status: 'unreachable',
      securityReady: false,
      durablePersistence: false,
      checkedAtMs: now,
      error: (err as Error)?.message || 'Network error',
    };
    backendHealthCache.set(normalized, result);
    return result;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Safe dual-hosting backend selector:
 * 1. Probes the primary backend (same-origin on Vercel/Railway/Cloudflare Pages, or VITE_API_BASE_URL).
 * 2. Only if primary fails health check AND a distinct secondary origin is configured, probes secondary.
 * 3. Never returns an unverified or unhealthy backend.
 */
export async function selectHealthyApiBaseUrl(options?: {
  timeoutMs?: number;
  force?: boolean;
  requireDurable?: boolean;
  primaryOrigin?: string;
  secondaryOrigin?: string;
}): Promise<SelectedBackendResult> {
  const primaryOrigin =
    options?.primaryOrigin !== undefined
      ? sanitizeConfiguredOrigin(options.primaryOrigin)
      : resolveApiBaseUrl();
  const primaryHealth = await probeBackendHealth(primaryOrigin, options);
  if (primaryHealth.healthy) {
    return {
      ok: true,
      baseUrl: primaryOrigin,
      role: 'primary',
      health: primaryHealth,
    };
  }

  const secondaryCandidate =
    options?.secondaryOrigin !== undefined
      ? sanitizeConfiguredOrigin(options.secondaryOrigin)
      : getConfiguredSecondaryApiOrigin();

  const currentOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin.replace(/\/+$/, '')
      : '';
  const isDistinctSecondary =
    Boolean(secondaryCandidate) &&
    secondaryCandidate !== primaryOrigin &&
    !(primaryOrigin === '' && currentOrigin && secondaryCandidate === currentOrigin);

  if (isDistinctSecondary) {
    const secondaryHealth = await probeBackendHealth(secondaryCandidate, options);
    if (secondaryHealth.healthy) {
      return {
        ok: true,
        baseUrl: secondaryCandidate,
        role: 'secondary',
        health: secondaryHealth,
      };
    }
  }

  return {
    ok: false,
    baseUrl: null,
    role: 'none',
    health: primaryHealth,
    reason: 'NO_HEALTHY_BACKEND',
  };
}

/**
 * Executes an API request only against a health-verified backend.
 * Safe idempotent reads (GET/HEAD) may fall back to a healthy secondary backend if configured.
 * Mutating requests (POST/PUT/PATCH/DELETE) never replay automatically across backends.
 */
export async function fetchWithVerifiedBackend(
  path: string,
  init: RequestInit = {},
  options?: {
    timeoutMs?: number;
    forceHealth?: boolean;
    requireDurable?: boolean;
    primaryOrigin?: string;
    secondaryOrigin?: string;
  }
): Promise<Response> {
  const selected = await selectHealthyApiBaseUrl({
    timeoutMs: options?.timeoutMs,
    force: options?.forceHealth,
    requireDurable: options?.requireDurable,
    primaryOrigin: options?.primaryOrigin,
    secondaryOrigin: options?.secondaryOrigin,
  });
  if (!selected.ok || selected.baseUrl === null) {
    throw new Error(STORE_FETCH_ERROR_MESSAGE);
  }
  const method = (init.method || 'GET').toUpperCase();
  const isIdempotentRead = method === 'GET' || method === 'HEAD';
  const targetUrl = buildApiUrl(path, selected.baseUrl);
  try {
    return await fetch(targetUrl, init);
  } catch (primaryErr) {
    if (!isIdempotentRead || selected.role === 'secondary') {
      throw primaryErr;
    }
    const secondaryCandidate =
      options?.secondaryOrigin !== undefined
        ? sanitizeConfiguredOrigin(options.secondaryOrigin)
        : getConfiguredSecondaryApiOrigin();
    if (!secondaryCandidate || secondaryCandidate === selected.baseUrl) {
      throw primaryErr;
    }
    const secondaryHealth = await probeBackendHealth(secondaryCandidate, {
      timeoutMs: options?.timeoutMs,
      force: true,
      requireDurable: options?.requireDurable,
    });
    if (!secondaryHealth.healthy) {
      throw primaryErr;
    }
    return fetch(buildApiUrl(path, secondaryCandidate), init);
  }
}
