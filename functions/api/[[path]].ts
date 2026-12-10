import { handleEdgeChatRoute } from '../_lib/chatEdge';
import {
  DEFAULT_BACKEND_ORIGIN,
  EdgeContext,
  EdgeEnv,
  getEdgeClientIp,
  isAllowedEdgeOrigin,
  isEdgePersistenceConfigured,
  jsonResponse,
  resolveSharedHmacSecret,
} from '../_lib/firestoreEdge';
import { handleEdgeNotificationsRoute } from '../_lib/notificationsEdge';
import { handleEdgePaymentsRoute } from '../_lib/paymentsEdge';
import { handleEdgeStoreRoute } from '../_lib/storeEdge';
import { handleEdgeCustomerRoute } from '../_lib/customerEdge';
import { handleEdgeLegalRoute } from '../_lib/legalEdge';

const RETIRED_RENDER_HOSTNAMES = new Set(['onrender.com', 'echoxstore.onrender.com', 'echox-store.onrender.com']);
const textDecoder = new TextDecoder('utf-8', { fatal: false });

function isLegacyRenderHostname(hostname: string): boolean {
  return RETIRED_RENDER_HOSTNAMES.has(hostname.toLowerCase());
}

function resolveAuthoritativeBackendOrigin(env: EdgeEnv): string {
  const raw = (env.BACKEND_ORIGIN || DEFAULT_BACKEND_ORIGIN).trim().replace(/\/$/, '');
  try {
    const parsed = new URL(raw);
    if (isLegacyRenderHostname(parsed.hostname)) {
      return DEFAULT_BACKEND_ORIGIN;
    }
  } catch {
    return DEFAULT_BACKEND_ORIGIN;
  }
  return raw;
}

function isNullBodyStatus(status: number): boolean {
  return status === 204 || status === 205 || status === 304;
}

function isAuthoritativeSecurityRoute(pathname: string): boolean {
  return (
    pathname === '/api/health' ||
    pathname === '/api/createOwnerSession' ||
    pathname.startsWith('/api/owner/') ||
    pathname.startsWith('/api/owner-security/') ||
    pathname.startsWith('/api/security/') ||
    pathname.startsWith('/api/admin/security/')
  );
}

// Conflicting Edge owner/security/health interception intentionally removed:
// All /api/health, /api/createOwnerSession, /api/owner/*, /api/owner-security/*, /api/security/*, and /api/admin/security/*
// routes proxy directly to the authoritative Railway backend (BACKEND_ORIGIN = https://echoxstore-production.up.railway.app)
// so Stage 2 WebAuthn, session/refresh revocation, CSRF, backup/restore, fail-closed HMAC, and backend health cannot be bypassed or spoofed.

async function proxyToUpstreamBackend(
  request: Request,
  env: EdgeEnv,
  incomingUrl: URL,
  bodyBuffer?: ArrayBuffer
): Promise<Response> {
  const rawBackend = resolveAuthoritativeBackendOrigin(env);
  if (!/^https?:\/\//i.test(rawBackend)) {
    return jsonResponse({ success: false, error: 'BACKEND_ORIGIN is invalid on Cloudflare Pages.' }, 503);
  }

  const targetUrl = `${rawBackend}${incomingUrl.pathname}${incomingUrl.search}`;
  const headers = new Headers(request.headers);
  const clientIp = getEdgeClientIp(request);
  if (clientIp) {
    headers.set('cf-connecting-ip', clientIp);
    headers.set('x-forwarded-for', clientIp);
  }
  if (env.CF_PROXY_SECRET && env.CF_PROXY_SECRET.trim().length >= 16) {
    headers.set('x-edge-proxy-secret', env.CF_PROXY_SECRET.trim());
  }
  headers.set('x-forwarded-host', incomingUrl.host);
  headers.set('x-forwarded-proto', 'https');
  headers.delete('host');
  headers.delete('content-length');

  const isIdempotentRead = request.method === 'GET' || request.method === 'HEAD';
  const isRetryableAuthPost =
    request.method === 'POST' &&
    (incomingUrl.pathname === '/api/security/verifyAccessCode' ||
      incomingUrl.pathname === '/api/security/webauthn-login/options' ||
      incomingUrl.pathname === '/api/owner-security/master-key/register/options' ||
      incomingUrl.pathname === '/api/owner-security/master-key/transfer/options' ||
      incomingUrl.pathname === '/api/security/verifyPin' ||
      incomingUrl.pathname === '/api/security/verifyCode' ||
      incomingUrl.pathname === '/api/payments/verify-return' ||
      incomingUrl.pathname === '/api/orders/track');
  const canRetryUpstream = isIdempotentRead || isRetryableAuthPost;

  const buildInit = (): RequestInit => {
    const init: RequestInit = {
      method: request.method,
      headers,
      redirect: 'manual',
    };
    if (bodyBuffer) {
      init.body = bodyBuffer.slice(0);
    }
    return init;
  };

  const isColdStartStatus = (status: number) => status === 502 || status === 503 || status === 504;

  try {
    let upstream = await fetch(targetUrl, buildInit());

    const isJsonResponse = (res: Response) =>
      (res.headers.get('content-type') || '').toLowerCase().includes('application/json');

    if (canRetryUpstream && isColdStartStatus(upstream.status) && !isJsonResponse(upstream)) {
      for (const waitMs of [2500, 4000, 6000, 8000]) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        upstream = await fetch(targetUrl, buildInit());
        if (!isColdStartStatus(upstream.status) || isJsonResponse(upstream)) break;
      }
    }

    const contentType = upstream.headers.get('content-type') || '';
    if (isColdStartStatus(upstream.status) && !contentType.includes('application/json')) {
      return jsonResponse(
        {
          success: false,
          error: 'الخادم الخلفي يستيقظ الآن من وضع السكون، يرجى الانتظار بضع ثوانٍ ثم المحاولة مجدداً.',
        },
        503
      );
    }

    const responseHeaders = new Headers(upstream.headers);
    responseHeaders.set('X-Robots-Tag', 'noindex, nofollow');
    responseHeaders.set('Cache-Control', 'no-store');
    try {
      responseHeaders.set('X-Backend-Origin-Host', new URL(rawBackend).hostname);
    } catch {
      // ignore malformed URL
    }

    return new Response(isNullBodyStatus(upstream.status) ? null : upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch (err) {
    if (canRetryUpstream) {
      try {
        await new Promise((resolve) => setTimeout(resolve, 2500));
        const retryUpstream = await fetch(targetUrl, buildInit());
        const retryType = retryUpstream.headers.get('content-type') || '';
        if (!isColdStartStatus(retryUpstream.status) || retryType.includes('application/json')) {
          const responseHeaders = new Headers(retryUpstream.headers);
          responseHeaders.set('X-Robots-Tag', 'noindex, nofollow');
          responseHeaders.set('Cache-Control', 'no-store');
          try {
            responseHeaders.set('X-Backend-Origin-Host', new URL(rawBackend).hostname);
          } catch {
            // ignore malformed URL
          }
          return new Response(isNullBodyStatus(retryUpstream.status) ? null : retryUpstream.body, {
            status: retryUpstream.status,
            statusText: retryUpstream.statusText,
            headers: responseHeaders,
          });
        }
      } catch {
        // fall through to 502
      }
    }

    return jsonResponse(
      {
        success: false,
        error: 'الخادم الخلفي يستيقظ الآن من وضع السكون، يرجى الانتظار بضع ثوانٍ ثم المحاولة مجدداً.',
        detail: (err as Error)?.message || 'Upstream unavailable',
      },
      502
    );
  }
}

function applyEdgeCorsHeaders(
  request: Request,
  env: EdgeEnv,
  response: Response
): Response {
  const reqOrigin = (request.headers.get('origin') || '').trim();
  const headers = new Headers(response.headers);
  if (reqOrigin && isAllowedEdgeOrigin(reqOrigin, env)) {
    headers.set('Access-Control-Allow-Origin', reqOrigin);
    headers.set('Access-Control-Allow-Credentials', 'true');
  } else if (!reqOrigin) {
    const fallbackOrigin = (env.VITE_SITE_URL || env.SITE_URL || 'https://niapolor.pages.dev')
      .trim()
      .replace(/\/$/, '');
    headers.set('Access-Control-Allow-Origin', fallbackOrigin);
  }
  headers.set('Vary', 'Origin');
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  const urlPath = new URL(request.url).pathname;
  if (
    !urlPath.startsWith('/api/media/products/') &&
    !(urlPath.startsWith('/api/payments/receipts/') && response.status === 200)
  ) {
    headers.set('Cache-Control', 'no-store');
  }
  return new Response(isNullBodyStatus(response.status) ? null : response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function handleEdgeApiRequest(context: EdgeContext): Promise<Response> {
  const { request, env, waitUntil } = context;

  const incomingUrl = new URL(request.url);
  const pathname = incomingUrl.pathname;
  const isReadMethod = request.method === 'GET' || request.method === 'HEAD';
  const bodyBuffer = !isReadMethod ? await request.arrayBuffer() : undefined;
  const rawBodyText = bodyBuffer ? textDecoder.decode(bodyBuffer) : undefined;

  // Authoritative Owner & Security Control Plane MUST never run in Edge shadow handlers;
  // always route directly to the single authoritative Railway backend.
  if (isAuthoritativeSecurityRoute(pathname)) {
    return proxyToUpstreamBackend(request, env, incomingUrl, bodyBuffer);
  }

  if (isEdgePersistenceConfigured(env)) {
    const edgeReq = bodyBuffer
      ? new Request(request.url, {
          method: request.method,
          headers: request.headers,
          body: bodyBuffer.slice(0),
        })
      : request;

    const isSensitiveEdgePath =
      pathname.startsWith('/api/admin/') ||
      pathname.startsWith('/api/customer/') ||
      (pathname.startsWith('/api/payments/') &&
        pathname !== '/api/payments/config' &&
        !pathname.startsWith('/api/payments/track/')) ||
      pathname.startsWith('/api/support/') ||
      pathname.startsWith('/api/vendor/') ||
      pathname.startsWith('/api/chat/session/') ||
      pathname.startsWith('/api/notifications/public/');

    if (isSensitiveEdgePath && !(await resolveSharedHmacSecret(env))) {
      return jsonResponse(
        {
          success: false,
          code: 'HMAC_SECRET_NOT_CONFIGURED',
          error:
            'تعذر تشغيل الوظائف الأمنية الحساسة: متغير البيئة ECHOX_SECURITY_HMAC_SECRET غير مضبوط أو أقصر من 32 بايت.',
        },
        503
      );
    }

    if (pathname.startsWith('/api/customer/')) {
      const custResponse = await handleEdgeCustomerRoute(edgeReq, env, pathname);
      if (custResponse) return custResponse;
    }

    if (pathname.startsWith('/api/legal/')) {
      const legalResponse = await handleEdgeLegalRoute(edgeReq, env, pathname);
      if (legalResponse) return legalResponse;
    }

    if (pathname.startsWith('/api/store/') || pathname.startsWith('/api/admin/store/')) {
      const storeResponse = await handleEdgeStoreRoute(edgeReq, env, pathname, waitUntil);
      if (storeResponse) return storeResponse;
    }

    if (
      pathname.startsWith('/api/payments/') ||
      pathname.startsWith('/api/admin/payments/') ||
      pathname === '/api/admin/orders' ||
      pathname.startsWith('/api/admin/orders/') ||
      pathname.startsWith('/api/vendor/') ||
      pathname.startsWith('/api/support/') ||
      pathname.startsWith('/api/admin/support/')
    ) {
      const payResponse = await handleEdgePaymentsRoute(
        edgeReq,
        env,
        pathname,
        waitUntil,
        rawBodyText
      );
      if (payResponse) return payResponse;
    }

    if (pathname.startsWith('/api/chat/') || pathname.startsWith('/api/admin/chat/')) {
      const chatResponse = await handleEdgeChatRoute(edgeReq, env, pathname, waitUntil);
      if (chatResponse) return chatResponse;
    }

    if (pathname.startsWith('/api/notifications/') || pathname.startsWith('/api/admin/notifications')) {
      const notifResponse = await handleEdgeNotificationsRoute(edgeReq, env, pathname);
      if (notifResponse) return notifResponse;
    }
  }

  return proxyToUpstreamBackend(request, env, incomingUrl, bodyBuffer);
}

export async function onRequest(context: EdgeContext): Promise<Response> {
  const { request, env } = context;
  const reqOrigin = (request.headers.get('origin') || '').trim();

  if (request.method === 'OPTIONS') {
    if (reqOrigin && !isAllowedEdgeOrigin(reqOrigin, env)) {
      return jsonResponse({ success: false, error: 'Origin not allowed' }, 403);
    }
    const allowedOrigin =
      reqOrigin ||
      (env.VITE_SITE_URL || env.SITE_URL || 'https://niapolor.pages.dev').trim().replace(/\/$/, '');
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': allowedOrigin,
        Vary: 'Origin',
        'Access-Control-Allow-Credentials': 'true',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers':
          'Content-Type, Authorization, X-CSRF-Token, X-File-Name, X-Chat-Token, X-Tracking-Phone, X-Requested-With, X-Master-Key-Proof, X-Owner-Proof, X-Master-Key-Phone-Token',
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    });
  }

  if (reqOrigin && !isAllowedEdgeOrigin(reqOrigin, env) && !['GET', 'HEAD'].includes(request.method.toUpperCase())) {
    return jsonResponse({ success: false, error: 'Origin not allowed' }, 403);
  }

  const response = await handleEdgeApiRequest(context);
  return applyEdgeCorsHeaders(request, env, response);
}
