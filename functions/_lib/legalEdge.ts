import { INITIAL_SITE_SETTINGS } from '../../src/data/initialData';
import {
  CURRENT_LEGAL_POLICY_VERSION,
  getLegalConsentErrorMessage,
  resolveLegalDisclosures,
} from '../../src/lib/legal';
import type {
  Language,
  LegalConsentAuditEntry,
  LegalConsentRecord,
  SiteSettings,
} from '../../src/types/index';
import {
  checkEdgeSlidingWindowLimit,
  EdgeEnv,
  getEdgeClientIp,
  jsonResponse,
  loadEdgeDocWithMeta,
  mutateEdgeDocWithRetry,
  randomHex,
} from './firestoreEdge';

export const CLOUD_LEGAL_CONSENTS_KEY = 'echox:legal_consents';
const CLOUD_STORE_KEY = 'echox:storefront_state';
const MAX_AUDIT_ENTRIES = 2000;

interface LegalConsentsDatabase {
  entries: LegalConsentAuditEntry[];
  updatedAt: string;
}

export function maskEdgeIpForAudit(ip?: string): string | undefined {
  const raw = String(ip || '').trim();
  if (!raw) return undefined;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(raw)) {
    const parts = raw.split('.');
    return `${parts[0]}.${parts[1]}.${parts[2]}.0`;
  }
  if (raw.includes(':')) {
    const parts = raw.split(':').filter(Boolean);
    return `${parts.slice(0, 3).join(':')}::`;
  }
  return undefined;
}

function normalizeLanguage(raw?: unknown): Language {
  return raw === 'fr' || raw === 'en' ? raw : 'ar';
}

export async function getEdgeLegalStoreMeta(env: EdgeEnv): Promise<{
  policyVersion: string;
  effectiveDate: string;
  retractionDays: number;
  returnWindowDays: number;
  siteSettings: SiteSettings;
}> {
  const loaded = await loadEdgeDocWithMeta<{ siteSettings?: SiteSettings }>(env, CLOUD_STORE_KEY).catch(
    () => ({ ok: false, exists: false, data: null })
  );
  const baseLegalProfile = INITIAL_SITE_SETTINGS.legalProfile;
  const loadedLegalProfile = loaded.data?.siteSettings?.legalProfile;
  const siteSettings: SiteSettings = {
    ...INITIAL_SITE_SETTINGS,
    ...(loaded.data?.siteSettings || {}),
    legalProfile: baseLegalProfile || loadedLegalProfile
      ? {
          legalForm: '',
          rneNumber: '',
          taxId: '',
          shareCapital: '',
          publicationDirector: '',
          dpoEmail: '',
          dpoPhone: '',
          hostingProvider: '',
          hostingAddress: '',
          policyVersion: CURRENT_LEGAL_POLICY_VERSION,
          effectiveDate: '2026-01-01',
          retractionDays: 10,
          mediationContact: '',
          ...(baseLegalProfile || {}),
          ...(loadedLegalProfile || {}),
        }
      : undefined,
  };
  const lp = siteSettings.legalProfile;
  return {
    policyVersion: lp?.policyVersion?.trim() || CURRENT_LEGAL_POLICY_VERSION,
    effectiveDate: lp?.effectiveDate?.trim() || '2026-01-01',
    retractionDays:
      typeof lp?.retractionDays === 'number' && lp.retractionDays > 0
        ? Math.round(lp.retractionDays)
        : 10,
    returnWindowDays:
      typeof siteSettings.returnWindowDays === 'number' && siteSettings.returnWindowDays > 0
        ? Math.round(siteSettings.returnWindowDays)
        : 7,
    siteSettings,
  };
}

export function validateEdgeExplicitConsentPayload(
  rawConsent: unknown,
  fallbackLang: Language,
  opts: {
    source: 'customer_registration' | 'checkout_order';
    policyVersion?: string;
    requireReturns?: boolean;
  }
): { ok: true; record: LegalConsentRecord } | { ok: false; statusCode: number; error: string } {
  const kind = opts.source === 'checkout_order' ? 'checkout' : 'register';
  if (!rawConsent || typeof rawConsent !== 'object') {
    return {
      ok: false,
      statusCode: 400,
      error: getLegalConsentErrorMessage(fallbackLang, kind),
    };
  }
  const obj = rawConsent as Record<string, unknown>;
  const lang: Language =
    obj.language === 'fr' || obj.language === 'en' || obj.language === 'ar'
      ? obj.language
      : fallbackLang;

  const termsAccepted = obj.termsAccepted === true;
  const privacyAccepted = obj.privacyAccepted === true;
  const returnsAccepted = opts.requireReturns ? obj.returnsAccepted !== false : undefined;

  if (!termsAccepted || !privacyAccepted || (opts.requireReturns && returnsAccepted === false)) {
    return {
      ok: false,
      statusCode: 400,
      error: getLegalConsentErrorMessage(lang, kind),
    };
  }

  const version =
    typeof opts.policyVersion === 'string' && opts.policyVersion.trim()
      ? opts.policyVersion.trim().slice(0, 32)
      : CURRENT_LEGAL_POLICY_VERSION;

  const clientTermsVersion =
    typeof obj.termsVersion === 'string' && obj.termsVersion.trim()
      ? obj.termsVersion.trim().slice(0, 32)
      : version;
  const clientPrivacyVersion =
    typeof obj.privacyVersion === 'string' && obj.privacyVersion.trim()
      ? obj.privacyVersion.trim().slice(0, 32)
      : version;

  const record: LegalConsentRecord = {
    termsAccepted: true,
    privacyAccepted: true,
    ...(opts.requireReturns ? { returnsAccepted: true } : {}),
    termsVersion: clientTermsVersion,
    privacyVersion: clientPrivacyVersion,
    acceptedAt: new Date().toISOString(),
    language: lang,
    source: opts.source,
  };

  return { ok: true, record };
}

export async function recordEdgeLegalConsentEvent(
  env: EdgeEnv,
  input: Omit<LegalConsentAuditEntry, 'id' | 'acceptedAt'> & { acceptedAt?: string }
): Promise<{ ok: boolean; entry?: LegalConsentAuditEntry }> {
  const entry: LegalConsentAuditEntry = {
    id: `leg_${Date.now()}_${randomHex(4)}`,
    source: input.source,
    actorType: input.actorType,
    ...(input.actorId ? { actorId: String(input.actorId).slice(0, 120) } : {}),
    ...(input.actorLabel ? { actorLabel: String(input.actorLabel).slice(0, 140) } : {}),
    ...(input.trackingNumber ? { trackingNumber: String(input.trackingNumber).slice(0, 60) } : {}),
    termsAccepted: Boolean(input.termsAccepted),
    privacyAccepted: Boolean(input.privacyAccepted),
    ...(input.returnsAccepted !== undefined ? { returnsAccepted: Boolean(input.returnsAccepted) } : {}),
    ...(input.partnerAgreementAccepted !== undefined
      ? { partnerAgreementAccepted: Boolean(input.partnerAgreementAccepted) }
      : {}),
    ...(input.cookieConsentChoice ? { cookieConsentChoice: input.cookieConsentChoice } : {}),
    ...(input.requestType ? { requestType: input.requestType } : {}),
    ...(input.requestDetails ? { requestDetails: String(input.requestDetails).trim().slice(0, 800) } : {}),
    ...(input.requestStatus ? { requestStatus: input.requestStatus } : {}),
    termsVersion: String(input.termsVersion || CURRENT_LEGAL_POLICY_VERSION).slice(0, 32),
    privacyVersion: String(input.privacyVersion || CURRENT_LEGAL_POLICY_VERSION).slice(0, 32),
    language: normalizeLanguage(input.language),
    ...(input.ipMasked ? { ipMasked: input.ipMasked } : {}),
    acceptedAt: input.acceptedAt || new Date().toISOString(),
  };

  const mut = await mutateEdgeDocWithRetry<LegalConsentsDatabase, LegalConsentAuditEntry>(
    env,
    CLOUD_LEGAL_CONSENTS_KEY,
    async (raw) => {
      const prevEntries = Array.isArray(raw?.entries) ? raw!.entries : [];
      const nextDb: LegalConsentsDatabase = {
        entries: [entry, ...prevEntries].slice(0, MAX_AUDIT_ENTRIES),
        updatedAt: new Date().toISOString(),
      };
      return { nextDoc: nextDb, result: entry };
    }
  );

  return mut.ok && mut.result ? { ok: true, entry: mut.result } : { ok: false };
}

export async function handleEdgeLegalRoute(
  request: Request,
  env: EdgeEnv,
  pathname: string
): Promise<Response | null> {
  const method = request.method.toUpperCase();

  if (method === 'GET' && pathname === '/api/legal/info') {
    const url = new URL(request.url);
    const rawLang = (url.searchParams.get('lang') || request.headers.get('accept-language') || '').toLowerCase();
    const lang: Language = rawLang.startsWith('fr') ? 'fr' : rawLang.startsWith('en') ? 'en' : 'ar';
    const meta = await getEdgeLegalStoreMeta(env);
    const disclosures = resolveLegalDisclosures(meta.siteSettings, lang);
    return jsonResponse({
      success: true,
      disclosures,
      policyMeta: {
        policyVersion: meta.policyVersion,
        effectiveDate: meta.effectiveDate,
        retractionDays: meta.retractionDays,
        returnWindowDays: meta.returnWindowDays,
      },
    });
  }

  if (method === 'POST' && pathname === '/api/legal/cookie-consent') {
    const ip = getEdgeClientIp(request);
    const rate = checkEdgeSlidingWindowLimit('cookieConsent', ip, 30, 60_000);
    if (!rate.allowed) {
      return jsonResponse({ success: false, error: 'Too many requests.' }, 429);
    }
    const body = (await request.json().catch(() => ({}))) as { choice?: unknown; lang?: unknown };
    const choice = body?.choice;
    if (choice !== 'essential_only' && choice !== 'all_preferences') {
      return jsonResponse({ success: false, error: 'Invalid cookie preference choice.' }, 400);
    }
    const rawLang = String(body?.lang || request.headers.get('accept-language') || '').toLowerCase();
    const lang: Language = rawLang.startsWith('fr') ? 'fr' : rawLang.startsWith('en') ? 'en' : 'ar';
    const meta = await getEdgeLegalStoreMeta(env);
    const saved = await recordEdgeLegalConsentEvent(env, {
      source: 'cookie_preferences',
      actorType: 'visitor',
      termsAccepted: false,
      privacyAccepted: true,
      cookieConsentChoice: choice,
      termsVersion: meta.policyVersion,
      privacyVersion: meta.policyVersion,
      language: lang,
      ipMasked: maskEdgeIpForAudit(ip),
    });
    return jsonResponse({ success: saved.ok, entry: saved.entry });
  }

  return null;
}
