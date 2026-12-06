import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Database,
  Download,
  Globe,
  History,
  LayoutTemplate,
  Navigation,
  Palette,
  RotateCcw,
  Save,
  Search,
  Settings2,
  ShoppingBag,
  Upload,
  X,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type { Language, NavigationItemConfig, SiteSettings, StoreStatusMode } from '../../types';
import { DEFAULT_HEADER_NAV_ITEMS } from '../../data/homepageSections';
import { uploadProductImageToCloud } from '../../lib/mediaUpload';

interface SiteSettingsManagerTabProps {
  onJumpToTab: (tab: string) => void;
}

type SettingsSubTab = 'general' | 'appearance' | 'navigation' | 'products_cx' | 'seo' | 'operations';

export const SiteSettingsManagerTab: React.FC<SiteSettingsManagerTabProps> = ({ onJumpToTab }) => {
  const {
    siteSettings,
    homepageSections,
    updateSiteSettings,
    saveHomepageSections,
    rollbackSiteConfigRevision,
    persistenceStatus,
    refreshAdminStoreState,
  } = useStore();

  const [subTab, setSubTab] = useState<SettingsSubTab>('general');
  const [form, setForm] = useState<SiteSettings>(() => ({ ...siteSettings }));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingOg, setUploadingOg] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!dirty) {
      setForm({ ...siteSettings });
    }
  }, [siteSettings, dirty]);

  const patchForm = (updater: (prev: SiteSettings) => SiteSettings) => {
    setForm((prev) => updater(prev));
    setDirty(true);
    setFeedback(null);
  };

  const navItems: NavigationItemConfig[] =
    form.navigation?.headerItems && form.navigation.headerItems.length > 0
      ? form.navigation.headerItems
      : DEFAULT_HEADER_NAV_ITEMS;

  const setNavItems = (items: NavigationItemConfig[]) => {
    patchForm((prev) => ({
      ...prev,
      navigation: {
        ...(prev.navigation || {}),
        headerItems: items.map((it, idx) => ({ ...it, order: idx + 1 })),
      },
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    const res = await updateSiteSettings(form);
    setSaving(false);
    if (!res.ok) {
      setFeedback({ type: 'err', text: res.error || 'تعذر حفظ إعدادات الموقع على الخادم.' });
      return;
    }
    setDirty(false);
    setFeedback({
      type: 'ok',
      text: 'تم حفظ إعدادات الموقع في قاعدة البيانات الإنتاجية وتأكيد القراءة بنجاح.',
    });
  };

  const handleUploadImage = async (file: File, target: 'logo' | 'og') => {
    if (target === 'logo') setUploadingLogo(true);
    else setUploadingOg(true);
    setFeedback(null);
    try {
      const uploaded = await uploadProductImageToCloud(file);
      if (target === 'logo') {
        patchForm((prev) => ({ ...prev, logoUrl: uploaded.url }));
      } else {
        patchForm((prev) => ({
          ...prev,
          seo: { ...(prev.seo || {}), ogImageUrl: uploaded.url },
        }));
      }
      setFeedback({ type: 'ok', text: 'تم رفع الصورة سحابياً بنجاح. اضغط "حفظ الإعدادات" لاعتمادها.' });
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error)?.message || 'فشل رفع الصورة.' });
    } finally {
      if (target === 'logo') setUploadingLogo(false);
      else setUploadingOg(false);
    }
  };

  const handleExportConfigJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      configVersion: siteSettings.configVersion || 1,
      homepageSections,
      siteSettings: {
        ...siteSettings,
        configHistory: undefined,
      },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `niapolor-site-config-v${siteSettings.configVersion || 1}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportConfigJson = async (file: File) => {
    setFeedback(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object' || !parsed.siteSettings) {
        setFeedback({ type: 'err', text: 'ملف النسخة الاحتياطية غير صالح.' });
        return;
      }
      setSaving(true);
      const sRes = await updateSiteSettings(parsed.siteSettings);
      if (!sRes.ok) {
        setSaving(false);
        setFeedback({ type: 'err', text: sRes.error || 'فشل استيراد إعدادات الموقع.' });
        return;
      }
      if (Array.isArray(parsed.homepageSections)) {
        const hRes = await saveHomepageSections(parsed.homepageSections, 'استيراد نسخة احتياطية JSON');
        if (!hRes.ok) {
          setSaving(false);
          setFeedback({ type: 'err', text: hRes.error || 'تم حفظ الإعدادات لكن فشل استيراد أقسام الرئيسية.' });
          return;
        }
      }
      setSaving(false);
      setDirty(false);
      setFeedback({ type: 'ok', text: 'تم استيراد وحفظ النسخة الاحتياطية للإعدادات بنجاح.' });
    } catch {
      setFeedback({ type: 'err', text: 'تعذر قراءة ملف JSON. تحقق من سلامة الملف.' });
    }
  };

  const handleRollback = async (version: number) => {
    setSaving(true);
    setFeedback(null);
    const res = await rollbackSiteConfigRevision(version);
    setSaving(false);
    if (!res.ok) {
      setFeedback({ type: 'err', text: res.error || 'تعذر استعادة النسخة السابقة.' });
      return;
    }
    setDirty(false);
    setFeedback({ type: 'ok', text: `تمت استعادة النسخة v${version} وحفظها في قاعدة البيانات بنجاح.` });
  };

  const supportedLangs: Language[] =
    form.supportedLanguages && form.supportedLanguages.length > 0
      ? form.supportedLanguages
      : ['ar', 'fr', 'en'];

  const toggleSupportedLang = (lang: Language) => {
    const exists = supportedLangs.includes(lang);
    if (exists && supportedLangs.length === 1) return; // keep at least 1 language
    const next = exists ? supportedLangs.filter((l) => l !== lang) : [...supportedLangs, lang];
    patchForm((prev) => ({
      ...prev,
      supportedLanguages: next,
      defaultLanguage: next.includes(prev.defaultLanguage || 'ar') ? prev.defaultLanguage : next[0],
    }));
  };

  const subTabs: Array<{ id: SettingsSubTab; label: string; icon: React.ReactNode }> = [
    { id: 'general', label: 'عام والهوية', icon: <Globe className="w-3.5 h-3.5" /> },
    { id: 'appearance', label: 'المظهر والتخطيط', icon: <Palette className="w-3.5 h-3.5" /> },
    { id: 'navigation', label: 'القوائم والتنقل', icon: <Navigation className="w-3.5 h-3.5" /> },
    { id: 'products_cx', label: 'المنتجات وتجربة العميل', icon: <ShoppingBag className="w-3.5 h-3.5" /> },
    { id: 'seo', label: 'SEO والبيانات الوصفية', icon: <Search className="w-3.5 h-3.5" /> },
    { id: 'operations', label: 'التشغيل والنسخ الاحتياطي', icon: <Database className="w-3.5 h-3.5" /> },
  ];

  const appearance = form.appearance || {};
  const pd = form.productDisplay || {};
  const cx = form.customerExperience || {};
  const seo = form.seo || {};
  const history = Array.isArray(siteSettings.configHistory) ? siteSettings.configHistory : [];

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="bg-white dark:bg-[#141418] rounded-2xl border border-[#E6E2D8] dark:border-[#252530] p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Settings2 className="w-5 h-5 text-[#FF6B00]" />
            <h2 className="text-base sm:text-lg font-black text-[#111113] dark:text-[#F7F6F3]">
              إعدادات الموقع المركزية
            </h2>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#F3F1EC] dark:bg-[#23232C]">
              v{siteSettings.configVersion || 1}
            </span>
            {dirty && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/15 text-blue-600 dark:text-blue-400">
                تغييرات غير محفوظة
              </span>
            )}
          </div>
          <p className="text-xs text-[#6B665F] dark:text-[#9A958E]">
            كل خيار هنا فعّال ومربوط مباشرةً بقاعدة البيانات الإنتاجية ويُؤكّد حفظه بالقراءة الفورية.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {dirty && (
            <button
              type="button"
              onClick={() => {
                setForm({ ...siteSettings });
                setDirty(false);
                setFeedback(null);
              }}
              className="px-3 py-2 rounded-xl border border-red-500/40 text-red-600 dark:text-red-400 text-xs font-bold cursor-pointer"
            >
              تجاهل
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="px-4 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] disabled:opacity-60 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'جارٍ الحفظ والتأكيد...' : 'حفظ الإعدادات'}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center justify-between gap-3 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
        {subTabs.map((st) => (
          <button
            key={st.id}
            type="button"
            onClick={() => setSubTab(st.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold shrink-0 flex items-center gap-1.5 cursor-pointer transition-colors ${
              subTab === st.id
                ? 'bg-[#111113] dark:bg-[#FF6B00] text-white'
                : 'bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#252530] text-[#5A5854] dark:text-[#B5B0A8] hover:border-[#FF6B00]'
            }`}
          >
            {st.icon}
            <span>{st.label}</span>
          </button>
        ))}
      </div>

      {/* GENERAL */}
      {subTab === 'general' && (
        <div className="bg-white dark:bg-[#141418] rounded-2xl border border-[#E6E2D8] dark:border-[#252530] p-5 space-y-5 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="space-y-1 block">
              <span className="font-bold">اسم المتجر / العلامة التجارية</span>
              <input
                type="text"
                value={form.storeName || ''}
                onChange={(e) => patchForm((p) => ({ ...p, storeName: e.target.value }))}
                className="w-full px-3 py-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13] font-bold"
              />
            </label>

            <div className="space-y-1">
              <span className="font-bold block">شعار المتجر المخصّص (رفع سحابي دائم)</span>
              <div className="flex items-center gap-2">
                <img
                  src={form.logoUrl || '/assets/images/niapolor-emblem.webp'}
                  alt="Logo"
                  className="w-10 h-10 rounded-xl object-contain bg-[#0B0B0D] p-1 border border-[#2C2C36]"
                />
                <label className="px-3 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#1D1D25] border border-[#E6E2D8] dark:border-[#2E2E38] font-bold cursor-pointer hover:border-[#FF6B00] inline-flex items-center gap-1.5">
                  <Upload className="w-3.5 h-3.5 text-[#FF6B00]" />
                  <span>{uploadingLogo ? 'جارٍ الرفع...' : 'رفع شعار جديد'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    disabled={uploadingLogo}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadImage(f, 'logo');
                      e.target.value = '';
                    }}
                  />
                </label>
                {form.logoUrl && (
                  <button
                    type="button"
                    onClick={() => patchForm((p) => ({ ...p, logoUrl: '' }))}
                    className="px-2.5 py-2 rounded-xl text-red-500 hover:bg-red-500/10 font-bold cursor-pointer"
                  >
                    استعادة الافتراضي
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Store Status */}
          <div className="space-y-2 pt-3 border-t border-[#E6E2D8] dark:border-[#252530]">
            <span className="font-black block">حالة المتجر</span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {(
                [
                  { id: 'open', label: 'مفتوح للعملاء', desc: 'المتجر يعمل ويستقبل الطلبات بشكل طبيعي' },
                  { id: 'closed', label: 'مغلق مؤقتاً', desc: 'تظهر رسالة إغلاق مؤقت للزوار (لوحة المالك تبقى متاحة)' },
                  { id: 'maintenance', label: 'وضع الصيانة', desc: 'تظهر شاشة صيانة احترافية للزوار' },
                ] as Array<{ id: StoreStatusMode; label: string; desc: string }>
              ).map((mode) => {
                const active = (form.storeStatus || 'open') === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => patchForm((p) => ({ ...p, storeStatus: mode.id }))}
                    className={`p-3 rounded-xl border text-start cursor-pointer transition-all ${
                      active
                        ? 'border-[#FF6B00] bg-[#FF6B00]/10'
                        : 'border-[#E6E2D8] dark:border-[#2C2C36] hover:border-[#FF6B00]/50'
                    }`}
                  >
                    <div className="font-black">{mode.label}</div>
                    <div className="text-[11px] text-[#6B665F] dark:text-[#9A958E] mt-0.5">{mode.desc}</div>
                  </button>
                );
              })}
            </div>
            {(form.storeStatus === 'closed' || form.storeStatus === 'maintenance') && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                {(['ar', 'fr', 'en'] as Language[]).map((lng) => (
                  <label key={lng} className="space-y-1 block">
                    <span className="font-bold">رسالة الإغلاق/الصيانة ({lng.toUpperCase()})</span>
                    <input
                      type="text"
                      dir={lng === 'ar' ? 'rtl' : 'ltr'}
                      value={form.maintenanceMessage?.[lng] || ''}
                      onChange={(e) =>
                        patchForm((p) => ({
                          ...p,
                          maintenanceMessage: {
                            ar: p.maintenanceMessage?.ar || '',
                            fr: p.maintenanceMessage?.fr || '',
                            en: p.maintenanceMessage?.en || '',
                            [lng]: e.target.value,
                          },
                        }))
                      }
                      placeholder={lng === 'ar' ? 'نعود قريباً بتحديثات جديدة...' : 'Back soon...'}
                      className="w-full px-3 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13]"
                    />
                  </label>
                ))}
              </div>
            )}
          </div>

          {/* Announcement Bar */}
          <div className="space-y-2.5 pt-3 border-t border-[#E6E2D8] dark:border-[#252530]">
            <label className="inline-flex items-center gap-2 font-black cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(form.showAnnouncement)}
                onChange={(e) => patchForm((p) => ({ ...p, showAnnouncement: e.target.checked }))}
                className="accent-[#FF6B00] w-4 h-4"
              />
              <span>إظهار شريط الإعلانات العلوي (Announcement Bar)</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(['ar', 'fr', 'en'] as Language[]).map((lng) => (
                <label key={lng} className="space-y-1 block">
                  <span className="font-bold">نص الإعلان ({lng.toUpperCase()})</span>
                  <input
                    type="text"
                    dir={lng === 'ar' ? 'rtl' : 'ltr'}
                    value={form.announcementText?.[lng] || ''}
                    onChange={(e) =>
                      patchForm((p) => ({
                        ...p,
                        announcementText: { ...p.announcementText, [lng]: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13]"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Languages */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#E6E2D8] dark:border-[#252530]">
            <div className="space-y-2">
              <span className="font-black block">اللغات المفعّلة في المتجر</span>
              <div className="flex flex-wrap gap-2">
                {(['ar', 'fr', 'en'] as Language[]).map((lng) => {
                  const active = supportedLangs.includes(lng);
                  return (
                    <button
                      key={lng}
                      type="button"
                      onClick={() => toggleSupportedLang(lng)}
                      className={`px-3 py-1.5 rounded-xl border font-bold cursor-pointer ${
                        active
                          ? 'bg-[#FF6B00] text-white border-[#FF6B00]'
                          : 'bg-[#FAF9F7] dark:bg-[#0F0F13] border-[#E6E2D8] dark:border-[#2C2C36]'
                      }`}
                    >
                      {lng === 'ar' ? 'العربية (AR)' : lng === 'fr' ? 'Français (FR)' : 'English (EN)'}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="space-y-1 block">
              <span className="font-black">اللغة الافتراضية للزوار الجدد</span>
              <select
                value={form.defaultLanguage || 'ar'}
                onChange={(e) => patchForm((p) => ({ ...p, defaultLanguage: e.target.value as Language }))}
                className="w-full px-3 py-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13] font-bold"
              >
                {supportedLangs.map((lng) => (
                  <option key={lng} value={lng}>
                    {lng === 'ar' ? 'العربية (AR)' : lng === 'fr' ? 'Français (FR)' : 'English (EN)'}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      )}

      {/* APPEARANCE */}
      {subTab === 'appearance' && (
        <div className="bg-white dark:bg-[#141418] rounded-2xl border border-[#E6E2D8] dark:border-[#252530] p-5 space-y-5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1 block">
              <span className="font-black">المظهر الافتراضي للزوار الجدد</span>
              <select
                value={appearance.defaultTheme || 'dark'}
                onChange={(e) =>
                  patchForm((p) => ({
                    ...p,
                    appearance: { ...(p.appearance || {}), defaultTheme: e.target.value as 'dark' | 'light' },
                  }))
                }
                className="w-full px-3 py-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13] font-bold"
              >
                <option value="dark">الوضع الداكن (NIAPOLOR الافتراضي)</option>
                <option value="light">الوضع الفاتح</option>
              </select>
            </label>

            <div className="space-y-1">
              <span className="font-black block">اللون المميّز (Accent Color)</span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={appearance.accentColor || '#FF6B00'}
                  onChange={(e) =>
                    patchForm((p) => ({
                      ...p,
                      appearance: { ...(p.appearance || {}), accentColor: e.target.value },
                    }))
                  }
                  className="w-11 h-10 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] cursor-pointer"
                />
                <span className="font-mono font-bold">{appearance.accentColor || '#FF6B00'}</span>
                {appearance.accentColor && appearance.accentColor.toUpperCase() !== '#FF6B00' && (
                  <button
                    type="button"
                    onClick={() =>
                      patchForm((p) => ({
                        ...p,
                        appearance: { ...(p.appearance || {}), accentColor: '#FF6B00' },
                      }))
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-[#F3F1EC] dark:bg-[#1D1D25] font-bold cursor-pointer"
                  >
                    إعادة #FF6B00
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-2.5 pt-3 border-t border-[#E6E2D8] dark:border-[#252530]">
            <span className="font-black block">إظهار / إخفاء العناصر الأساسية للصفحة</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(
                [
                  { key: 'showHero', label: 'البانر الرئيسي (Hero Banner)' },
                  { key: 'showPromoBanners', label: 'شريط العروض الترويجية البرتقالي' },
                  { key: 'showFullCatalog', label: 'قسم الكاتالوج الكامل مع الفلاتر' },
                  { key: 'showTrustStrip', label: 'شريط الثقة ومزايا المنصة أسفل الرئيسية' },
                  { key: 'showMobileBottomNav', label: 'شريط التنقل السفلي على الهاتف' },
                  { key: 'compactSpacing', label: 'تباعد عمودي مدمج بين الأقسام', defaultOff: true },
                ] as Array<{ key: keyof NonNullable<SiteSettings['appearance']>; label: string; defaultOff?: boolean }>
              ).map((item) => {
                const checked = item.defaultOff
                  ? Boolean(appearance[item.key])
                  : appearance[item.key] !== false;
                return (
                  <label
                    key={item.key}
                    className="flex items-center justify-between gap-2 p-3 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] cursor-pointer"
                  >
                    <span className="font-bold">{item.label}</span>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        patchForm((p) => ({
                          ...p,
                          appearance: { ...(p.appearance || {}), [item.key]: e.target.checked },
                        }))
                      }
                      className="accent-[#FF6B00] w-4 h-4"
                    />
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* NAVIGATION */}
      {subTab === 'navigation' && (
        <div className="bg-white dark:bg-[#141418] rounded-2xl border border-[#E6E2D8] dark:border-[#252530] p-5 space-y-4 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-black text-sm">روابط القائمة الرئيسية (Header)</h3>
              <p className="text-[11px] text-[#6B665F] dark:text-[#9A958E]">
                تحكّم في تفعيل، ترتيب، وترجمة روابط التنقل بالعربية والفرنسية والإنجليزية.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setNavItems(DEFAULT_HEADER_NAV_ITEMS.map((i) => ({ ...i, labels: { ...i.labels } })))}
              className="px-3 py-1.5 rounded-xl bg-[#F3F1EC] dark:bg-[#1D1D25] font-bold flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>استعادة الافتراضي</span>
            </button>
          </div>

          <div className="space-y-2.5">
            {navItems.map((item, idx) => (
              <div
                key={item.id}
                className="p-3 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] grid grid-cols-1 md:grid-cols-12 gap-2 items-center"
              >
                <div className="md:col-span-2 flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    onChange={(e) => {
                      const next = navItems.slice();
                      next[idx] = { ...item, enabled: e.target.checked };
                      setNavItems(next);
                    }}
                    className="accent-[#FF6B00] w-4 h-4"
                  />
                  <span className="font-mono text-[10px] text-[#8A857C]">/{item.route}</span>
                </div>
                {(['ar', 'fr', 'en'] as Language[]).map((lng) => (
                  <input
                    key={lng}
                    type="text"
                    dir={lng === 'ar' ? 'rtl' : 'ltr'}
                    value={item.labels[lng] || ''}
                    onChange={(e) => {
                      const next = navItems.slice();
                      next[idx] = { ...item, labels: { ...item.labels, [lng]: e.target.value } };
                      setNavItems(next);
                    }}
                    placeholder={lng.toUpperCase()}
                    className="md:col-span-3 px-2.5 py-1.5 rounded-lg border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13]"
                  />
                ))}
                <div className="md:col-span-1 flex items-center justify-end gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => {
                      const next = navItems.slice();
                      const [m] = next.splice(idx, 1);
                      next.splice(idx - 1, 0, m);
                      setNavItems(next);
                    }}
                    className="p-1 rounded-lg border border-[#E6E2D8] dark:border-[#2C2C36] disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === navItems.length - 1}
                    onClick={() => {
                      const next = navItems.slice();
                      const [m] = next.splice(idx, 1);
                      next.splice(idx + 1, 0, m);
                      setNavItems(next);
                    }}
                    className="p-1 rounded-lg border border-[#E6E2D8] dark:border-[#2C2C36] disabled:opacity-30 cursor-pointer"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PRODUCTS & CUSTOMER EXPERIENCE */}
      {subTab === 'products_cx' && (
        <div className="bg-white dark:bg-[#141418] rounded-2xl border border-[#E6E2D8] dark:border-[#252530] p-5 space-y-5 text-xs">
          <div className="space-y-2.5">
            <h3 className="font-black text-sm">إعدادات عرض بطاقات المنتجات والكاتالوج</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(
                [
                  { key: 'showDiscountBadge', label: 'إظهار شارة نسبة الخصم (-XX%)' },
                  { key: 'showFeaturedBadge', label: 'إظهار شارة "حصري" للمنتجات المميزة' },
                  { key: 'showCompanyName', label: 'إظهار اسم الشريك / البائع على البطاقة' },
                  { key: 'showRatings', label: 'إظهار التقييم وعدد المراجعات' },
                  { key: 'showQuickAdd', label: 'إظهار زر "أضف إلى السلة"' },
                  { key: 'showStockStatus', label: 'إظهار تنبيه انخفاض المخزون', defaultOff: true },
                  { key: 'hideOutOfStock', label: 'إخفاء المنتجات غير المتوفرة تلقائياً', defaultOff: true },
                ] as Array<{ key: keyof NonNullable<SiteSettings['productDisplay']>; label: string; defaultOff?: boolean }>
              ).map((opt) => {
                const checked = opt.defaultOff ? Boolean(pd[opt.key]) : pd[opt.key] !== false;
                return (
                  <label
                    key={opt.key}
                    className="flex items-center justify-between gap-2 p-3 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] cursor-pointer"
                  >
                    <span className="font-bold">{opt.label}</span>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        patchForm((p) => ({
                          ...p,
                          productDisplay: { ...(p.productDisplay || {}), [opt.key]: e.target.checked },
                        }))
                      }
                      className="accent-[#FF6B00] w-4 h-4"
                    />
                  </label>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <label className="space-y-1 block">
                <span className="font-bold">الترتيب الافتراضي للكاتالوج</span>
                <select
                  value={pd.defaultSort || 'default'}
                  onChange={(e) =>
                    patchForm((p) => ({
                      ...p,
                      productDisplay: { ...(p.productDisplay || {}), defaultSort: e.target.value as any },
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13] font-bold"
                >
                  <option value="default">الافتراضي</option>
                  <option value="featured">المميز أولاً</option>
                  <option value="newest">الأحدث أولاً</option>
                  <option value="rating">الأعلى تقييماً</option>
                  <option value="price_asc">السعر: من الأقل للأعلى</option>
                  <option value="price_desc">السعر: من الأعلى للأقل</option>
                </select>
              </label>

              <label className="space-y-1 block">
                <span className="font-bold">حد تنبيه انخفاض المخزون (Low Stock Threshold)</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={pd.lowStockThreshold ?? 5}
                  onChange={(e) =>
                    patchForm((p) => ({
                      ...p,
                      productDisplay: {
                        ...(p.productDisplay || {}),
                        lowStockThreshold: Math.max(1, Math.min(100, Number(e.target.value) || 5)),
                      },
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13] tabular-nums"
                />
              </label>
            </div>
          </div>

          <div className="space-y-2.5 pt-3 border-t border-[#E6E2D8] dark:border-[#252530]">
            <h3 className="font-black text-sm">تجربة العميل (Customer Experience)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(
                [
                  { key: 'enableWishlist', label: 'تفعيل قائمة المفضلة (Wishlist)' },
                  { key: 'enableRecentlyViewed', label: 'تتبع المنتجات المشاهدة مؤخراً' },
                  { key: 'enableRelatedProducts', label: 'إظهار المنتجات المشابهة' },
                  { key: 'enableSupportChat', label: 'تفعيل شات الدعم المباشر' },
                ] as Array<{ key: keyof NonNullable<SiteSettings['customerExperience']>; label: string }>
              ).map((opt) => (
                <label
                  key={opt.key}
                  className="flex items-center justify-between gap-2 p-3 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] cursor-pointer"
                >
                  <span className="font-bold">{opt.label}</span>
                  <input
                    type="checkbox"
                    checked={cx[opt.key] !== false}
                    onChange={(e) =>
                      patchForm((p) => ({
                        ...p,
                        customerExperience: { ...(p.customerExperience || {}), [opt.key]: e.target.checked },
                      }))
                    }
                    className="accent-[#FF6B00] w-4 h-4"
                  />
                </label>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SEO */}
      {subTab === 'seo' && (
        <div className="bg-white dark:bg-[#141418] rounded-2xl border border-[#E6E2D8] dark:border-[#252530] p-5 space-y-4 text-xs">
          <p className="text-[11px] text-[#6B665F] dark:text-[#9A958E]">
            تُطبَّق هذه القيم فوراً على عنوان الصفحة <code>&lt;title&gt;</code> ووسوم الوصف وـ Open Graph للصفحة الرئيسية. اترك أي حقل فارغاً لاستخدام النص الافتراضي.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {(['ar', 'fr', 'en'] as Language[]).map((lng) => (
              <label key={lng} className="space-y-1 block">
                <span className="font-bold">عنوان الصفحة الرئيسية ({lng.toUpperCase()})</span>
                <input
                  type="text"
                  dir={lng === 'ar' ? 'rtl' : 'ltr'}
                  value={seo.homeTitle?.[lng] || ''}
                  onChange={(e) =>
                    patchForm((p) => ({
                      ...p,
                      seo: {
                        ...(p.seo || {}),
                        homeTitle: {
                          ar: p.seo?.homeTitle?.ar || '',
                          fr: p.seo?.homeTitle?.fr || '',
                          en: p.seo?.homeTitle?.en || '',
                          [lng]: e.target.value,
                        },
                      },
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13]"
                />
              </label>
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {(['ar', 'fr', 'en'] as Language[]).map((lng) => (
              <label key={lng} className="space-y-1 block">
                <span className="font-bold">الوصف Meta Description ({lng.toUpperCase()})</span>
                <textarea
                  rows={3}
                  dir={lng === 'ar' ? 'rtl' : 'ltr'}
                  value={seo.homeDescription?.[lng] || ''}
                  onChange={(e) =>
                    patchForm((p) => ({
                      ...p,
                      seo: {
                        ...(p.seo || {}),
                        homeDescription: {
                          ar: p.seo?.homeDescription?.ar || '',
                          fr: p.seo?.homeDescription?.fr || '',
                          en: p.seo?.homeDescription?.en || '',
                          [lng]: e.target.value,
                        },
                      },
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13]"
                />
              </label>
            ))}
          </div>
          <div className="space-y-1.5 pt-2 border-t border-[#E6E2D8] dark:border-[#252530]">
            <span className="font-bold block">صورة المشاركة الاجتماعية (Open Graph Image)</span>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                dir="ltr"
                value={seo.ogImageUrl || ''}
                onChange={(e) =>
                  patchForm((p) => ({ ...p, seo: { ...(p.seo || {}), ogImageUrl: e.target.value } }))
                }
                placeholder="https://..."
                className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13]"
              />
              <label className="px-3 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#1D1D25] border border-[#E6E2D8] dark:border-[#2E2E38] font-bold cursor-pointer hover:border-[#FF6B00] inline-flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5 text-[#FF6B00]" />
                <span>{uploadingOg ? 'جارٍ الرفع...' : 'رفع صورة'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  disabled={uploadingOg}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadImage(f, 'og');
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {/* OPERATIONS, PERSISTENCE & BACKUP */}
      {subTab === 'operations' && (
        <div className="space-y-4 text-xs">
          {/* Live persistence health */}
          <div className="bg-white dark:bg-[#141418] rounded-2xl border border-[#E6E2D8] dark:border-[#252530] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-black text-sm flex items-center gap-2">
                <Database className="w-4 h-4 text-[#FF6B00]" />
                <span>حالة قاعدة البيانات الإنتاجية (Persistence Status)</span>
              </h3>
              <button
                type="button"
                onClick={() => void refreshAdminStoreState()}
                className="px-3 py-1.5 rounded-xl bg-[#F3F1EC] dark:bg-[#1D1D25] font-bold cursor-pointer hover:border-[#FF6B00]"
              >
                تحديث الحالة
              </button>
            </div>
            {persistenceStatus ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-[#FAF9F7] dark:bg-[#0F0F13] border border-[#E6E2D8] dark:border-[#252530]">
                  <div className="text-[10px] text-[#7A756D]">المزوّد (Provider)</div>
                  <div className="font-black font-mono mt-0.5">{persistenceStatus.provider}</div>
                </div>
                <div className="p-3 rounded-xl bg-[#FAF9F7] dark:bg-[#0F0F13] border border-[#E6E2D8] dark:border-[#252530]">
                  <div className="text-[10px] text-[#7A756D]">دائم (Durable)</div>
                  <div className={`font-black mt-0.5 ${persistenceStatus.durable ? 'text-emerald-500' : 'text-red-500'}`}>
                    {persistenceStatus.durable ? 'نعم — محمي' : 'لا — مؤقت!'}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[#FAF9F7] dark:bg-[#0F0F13] border border-[#E6E2D8] dark:border-[#252530]">
                  <div className="text-[10px] text-[#7A756D]">Firestore DB</div>
                  <div className="font-mono text-[10px] truncate mt-0.5" title={persistenceStatus.firestoreDatabaseId}>
                    {persistenceStatus.firestoreDatabaseId || '—'}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[#FAF9F7] dark:bg-[#0F0F13] border border-[#E6E2D8] dark:border-[#252530]">
                  <div className="text-[10px] text-[#7A756D]">آخر حفظ سحابي</div>
                  <div className="font-mono text-[10px] mt-0.5">
                    {persistenceStatus.lastCloudWriteAt
                      ? new Date(persistenceStatus.lastCloudWriteAt).toLocaleString()
                      : '—'}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-[#7A756D]">اضغط &quot;تحديث الحالة&quot; لجلب بيانات المزوّد المباشرة من الخادم.</p>
            )}
          </div>

          {/* Export / Import Config JSON */}
          <div className="bg-white dark:bg-[#141418] rounded-2xl border border-[#E6E2D8] dark:border-[#252530] p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-black text-sm">النسخ الاحتياطي للإعدادات وأقسام الرئيسية</h3>
              <p className="text-[11px] text-[#6B665F] dark:text-[#9A958E]">
                صدّر نسخة JSON كاملة أو استعد إعداداتك السابقة بأمان.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportConfigJson}
                className="px-3.5 py-2 rounded-xl bg-[#111113] dark:bg-[#23232C] text-white font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تصدير JSON</span>
              </button>
              <label className="px-3.5 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#1D1D25] border border-[#E6E2D8] dark:border-[#2E2E38] font-bold flex items-center gap-1.5 cursor-pointer hover:border-[#FF6B00]">
                <Upload className="w-3.5 h-3.5 text-[#FF6B00]" />
                <span>استيراد JSON</span>
                <input
                  type="file"
                  accept="application/json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleImportConfigJson(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>

          {/* Revision Rollback */}
          <div className="bg-white dark:bg-[#141418] rounded-2xl border border-[#E6E2D8] dark:border-[#252530] p-5 space-y-3">
            <h3 className="font-black text-sm flex items-center gap-2">
              <History className="w-4 h-4 text-[#FF6B00]" />
              <span>سجل النسخ والاسترجاع السريع (آخر 5 تعديلات)</span>
            </h3>
            {history.length === 0 ? (
              <p className="text-[11px] text-[#6B665F] dark:text-[#9A958E]">
                سيُحفظ سجل تلقائي هنا عند أول حفظ لإعدادات الموقع أو أقسام الرئيسية.
              </p>
            ) : (
              <div className="space-y-2">
                {history.map((rev) => (
                  <div
                    key={`${rev.version}-${rev.savedAt}`}
                    className="p-3 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] flex items-center justify-between gap-3"
                  >
                    <div>
                      <span className="font-mono font-black text-[#FF6B00]">v{rev.version}</span>{' '}
                      <span className="font-bold">{rev.note || 'نسخة محفوظة'}</span>
                      <div className="text-[10px] text-[#7A756D]">
                        {new Date(rev.savedAt).toLocaleString()} • أقسام:{' '}
                        {rev.homepageSections ? rev.homepageSections.length : 'افتراضي'}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleRollback(rev.version)}
                      className="px-3 py-1.5 rounded-xl border border-[#FF6B00]/50 text-[#FF6B00] hover:bg-[#FF6B00] hover:text-white font-bold cursor-pointer transition-colors"
                    >
                      استعادة
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Quick links to existing real Admin modules */}
          <div className="bg-white dark:bg-[#141418] rounded-2xl border border-[#E6E2D8] dark:border-[#252530] p-5 space-y-2.5">
            <h3 className="font-black text-sm flex items-center gap-2">
              <LayoutTemplate className="w-4 h-4 text-[#FF6B00]" />
              <span>أقسام الإدارة المرتبطة</span>
            </h3>
            <div className="flex flex-wrap gap-2">
              {[
                { tab: 'homepage_sections', label: 'أقسام الرئيسية' },
                { tab: 'payment_management', label: 'الدفع والشحن والكوبونات' },
                { tab: 'categories', label: 'الأقسام والفئات الفرعية' },
                { tab: 'banners', label: 'البانرات والعروض' },
                { tab: 'footer_info', label: 'بيانات الاتصال والشبكات والتذييل' },
                { tab: 'support_chat', label: 'شات الدعم المباشر' },
                { tab: 'legal_compliance', label: 'الامتثال القانوني والخصوصية' },
              ].map((link) => (
                <button
                  key={link.tab}
                  type="button"
                  onClick={() => onJumpToTab(link.tab)}
                  className="px-3 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#1D1D25] hover:bg-[#FF6B00] hover:text-white font-bold cursor-pointer transition-colors"
                >
                  {link.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
