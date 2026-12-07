import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Info,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type { CategoryItem, HomepageSectionConfig, Language, Product } from '../../types';
import {
  HOMEPAGE_SECTION_TEMPLATES,
  TEMPLATE_GROUPS,
  createSectionFromTemplate,
  type HomepageSectionTemplate,
  type TemplateDataSupport,
  type TemplateGroupId,
} from '../../data/homepageSectionTemplates';
import { resolveMlText, resolveSectionProducts } from '../../data/homepageSections';

interface HomepageSectionTemplateLibraryProps {
  language: Language;
  draft: HomepageSectionConfig[];
  products: Product[];
  categories: CategoryItem[];
  recentlyViewedIds: string[];
  hideOutOfStock: boolean;
  onQuickAdd: (tpl: HomepageSectionTemplate) => void;
  onCustomizeAndAdd: (tpl: HomepageSectionTemplate) => void;
}

const SUPPORT_META: Record<
  TemplateDataSupport,
  { ar: string; fr: string; en: string; cls: string }
> = {
  live_auto: {
    ar: 'تلقائي (بيانات حقيقية)',
    fr: 'Auto (données réelles)',
    en: 'Auto (live data)',
    cls: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border-emerald-500/25',
  },
  manual_curated: {
    ar: 'تخصيص يدوي',
    fr: 'Sélection manuelle',
    en: 'Manual curated',
    cls: 'bg-sky-500/12 text-sky-700 dark:text-sky-400 border-sky-500/25',
  },
  requires_telemetry: {
    ar: 'يتطلب بيانات تتبع إضافية',
    fr: 'Nécessite des stats avancées',
    en: 'Needs extra analytics',
    cls: 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border-amber-500/25',
  },
};

export const HomepageSectionTemplateLibrary: React.FC<HomepageSectionTemplateLibraryProps> = ({
  language,
  draft,
  products,
  categories,
  recentlyViewedIds,
  hideOutOfStock,
  onQuickAdd,
  onCustomizeAndAdd,
}) => {
  const [search, setSearch] = useState('');
  const [activeGroup, setActiveGroup] = useState<TemplateGroupId | 'all'>('all');
  const [supportFilter, setSupportFilter] = useState<TemplateDataSupport | 'all'>('all');
  const [recentlyAddedId, setRecentlyAddedId] = useState<string | null>(null);

  const isRtl = language === 'ar';

  const addedCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const sec of draft) {
      if (sec.templateId) {
        counts.set(sec.templateId, (counts.get(sec.templateId) || 0) + 1);
      }
    }
    return counts;
  }, [draft]);

  const groupCounts = useMemo(() => {
    const map = new Map<TemplateGroupId, number>();
    for (const tpl of HOMEPAGE_SECTION_TEMPLATES) {
      map.set(tpl.groupId, (map.get(tpl.groupId) || 0) + 1);
    }
    return map;
  }, []);

  const filteredTemplates = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/^#/, '');
    return HOMEPAGE_SECTION_TEMPLATES.filter((tpl) => {
      if (activeGroup !== 'all' && tpl.groupId !== activeGroup) return false;
      if (supportFilter !== 'all' && tpl.dataSupport !== supportFilter) return false;
      if (!q) return true;
      return (
        String(tpl.number) === q ||
        tpl.id.toLowerCase().includes(q) ||
        tpl.title.ar.toLowerCase().includes(q) ||
        tpl.title.fr.toLowerCase().includes(q) ||
        tpl.title.en.toLowerCase().includes(q) ||
        tpl.subtitle.ar.toLowerCase().includes(q) ||
        tpl.subtitle.fr.toLowerCase().includes(q) ||
        tpl.subtitle.en.toLowerCase().includes(q)
      );
    });
  }, [search, activeGroup, supportFilter]);

  const handleInstantAdd = (tpl: HomepageSectionTemplate) => {
    onQuickAdd(tpl);
    setRecentlyAddedId(tpl.id);
    window.setTimeout(() => {
      setRecentlyAddedId((cur) => (cur === tpl.id ? null : cur));
    }, 1600);
  };

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="space-y-4">
      {/* Info notice */}
      <div className="p-3.5 rounded-2xl bg-[#FF6B00]/8 border border-[#FF6B00]/25 text-xs flex items-start gap-2.5">
        <Sparkles className="w-4 h-4 text-[#FF6B00] shrink-0 mt-0.5" />
        <div className="space-y-0.5 text-[#111113] dark:text-[#F7F6F3]">
          <p className="font-black">
            {language === 'ar'
              ? 'مكتبة تضم 100 قالب جاهز لأقسام الصفحة الرئيسية — لا تظهر تلقائياً في المتجر.'
              : language === 'fr'
              ? 'Bibliothèque de 100 modèles prêts à l’emploi — jamais publiés automatiquement.'
              : 'Library of 100 ready-made homepage section templates — never shown automatically on the store.'}
          </p>
          <p className="text-[11px] text-[#5A5854] dark:text-[#B5B0A8]">
            {language === 'ar'
              ? 'اختر أي قالب لإضافته إلى مسودة الرئيسية بنقرة واحدة أو خصّصه أولاً، ثم اضغط «حفظ ونشر» لتخزينه في قاعدة بيانات الإنتاج. الأقسام التي لا تحتوي على منتجات حقيقية تُخفى تلقائياً في الواجهة.'
              : language === 'fr'
              ? 'Ajoutez un modèle en un clic ou personnalisez-le, puis cliquez sur « Enregistrer & publier ». Les sections sans produits réels restent masquées.'
              : 'Add any template with one click or customize it first, then click « Save & Publish » to store it in the production database. Empty sections stay hidden on the storefront.'}
          </p>
        </div>
      </div>

      {/* Search & Support filter bar */}
      <div className="bg-white dark:bg-[#141418] rounded-2xl border border-[#E6E2D8] dark:border-[#252530] p-3.5 space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search
              className={`w-4 h-4 absolute top-1/2 -translate-y-1/2 text-[#8A857C] ${
                isRtl ? 'right-3' : 'left-3'
              }`}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                language === 'ar'
                  ? 'ابحث بالاسم (عربي / فرنسي / إنجليزي) أو رقم القالب (#1 - #100)...'
                  : language === 'fr'
                  ? 'Rechercher par nom (AR / FR / EN) ou numéro (#1 - #100)...'
                  : 'Search by title (AR / FR / EN) or template number (#1 - #100)...'
              }
              className={`w-full py-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13] text-xs font-medium ${
                isRtl ? 'pr-9 pl-8' : 'pl-9 pr-8'
              }`}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className={`absolute top-1/2 -translate-y-1/2 text-[#8A857C] hover:text-[#FF6B00] cursor-pointer ${
                  isRtl ? 'left-2.5' : 'right-2.5'
                }`}
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={supportFilter}
            onChange={(e) => setSupportFilter(e.target.value as TemplateDataSupport | 'all')}
            className="px-3 py-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13] text-xs font-bold shrink-0"
          >
            <option value="all">
              {language === 'ar'
                ? 'كل أنواع البيانات (100)'
                : language === 'fr'
                ? 'Tous les modes (100)'
                : 'All data modes (100)'}
            </option>
            <option value="live_auto">{SUPPORT_META.live_auto[language]}</option>
            <option value="manual_curated">{SUPPORT_META.manual_curated[language]}</option>
            <option value="requires_telemetry">{SUPPORT_META.requires_telemetry[language]}</option>
          </select>
        </div>

        {/* 10 Category group chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
          <button
            type="button"
            onClick={() => setActiveGroup('all')}
            className={`px-3 py-1.5 rounded-xl text-[11px] font-bold shrink-0 border cursor-pointer transition-colors ${
              activeGroup === 'all'
                ? 'bg-[#FF6B00] text-white border-[#FF6B00]'
                : 'bg-[#FAF9F7] dark:bg-[#0F0F13] border-[#E6E2D8] dark:border-[#2C2C36] hover:border-[#FF6B00]'
            }`}
          >
            {language === 'ar' ? 'الكل' : language === 'fr' ? 'Tous' : 'All'} (100)
          </button>
          {TEMPLATE_GROUPS.map((grp) => (
            <button
              key={grp.id}
              type="button"
              onClick={() => setActiveGroup(grp.id)}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-bold shrink-0 border cursor-pointer transition-colors ${
                activeGroup === grp.id
                  ? 'bg-[#FF6B00] text-white border-[#FF6B00]'
                  : 'bg-[#FAF9F7] dark:bg-[#0F0F13] border-[#E6E2D8] dark:border-[#2C2C36] hover:border-[#FF6B00]'
              }`}
            >
              {grp.icon} {grp.label[language]} ({groupCounts.get(grp.id) || 0})
            </button>
          ))}
        </div>
      </div>

      {/* Results count */}
      <div className="flex items-center justify-between text-[11px] text-[#6B665F] dark:text-[#9A958E] px-1">
        <span>
          {language === 'ar'
            ? `عرض ${filteredTemplates.length} من أصل 100 قالب`
            : language === 'fr'
            ? `${filteredTemplates.length} sur 100 modèles affichés`
            : `Showing ${filteredTemplates.length} of 100 templates`}
        </span>
        {(search || activeGroup !== 'all' || supportFilter !== 'all') && (
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setActiveGroup('all');
              setSupportFilter('all');
            }}
            className="text-[#FF6B00] font-bold hover:underline cursor-pointer"
          >
            {language === 'ar' ? 'إعادة ضبط الفلاتر' : language === 'fr' ? 'Réinitialiser' : 'Reset filters'}
          </button>
        )}
      </div>

      {/* Template Grid */}
      {filteredTemplates.length === 0 ? (
        <div className="p-8 text-center bg-white dark:bg-[#141418] rounded-2xl border border-dashed border-[#D6D0C4] dark:border-[#2E2E38] text-xs text-[#6B665F] dark:text-[#9A958E]">
          {language === 'ar'
            ? 'لا توجد قوالب مطابقة للبحث الحالي.'
            : language === 'fr'
            ? 'Aucun modèle ne correspond à votre recherche.'
            : 'No templates match your search.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {filteredTemplates.map((tpl) => {
            const countInDraft = addedCounts.get(tpl.id) || 0;
            const justAdded = recentlyAddedId === tpl.id;
            const sup = SUPPORT_META[tpl.dataSupport];
            const liveMatches =
              tpl.type === 'shop_by_category'
                ? categories.filter((c) => c.id !== 'all' && !c.parentId && c.visible !== false).length
                : tpl.defaultSelectionMode === 'auto'
                ? resolveSectionProducts(
                    createSectionFromTemplate(tpl, 1),
                    products,
                    categories,
                    recentlyViewedIds,
                    hideOutOfStock
                  ).length
                : null;

            return (
              <div
                key={tpl.id}
                className="p-3.5 rounded-2xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#252530] hover:border-[#FF6B00]/60 transition-all flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-1.5 py-0.5 rounded-md bg-[#F3F1EC] dark:bg-[#1D1D25] text-[10px] font-mono font-bold text-[#6B665F] dark:text-[#9A958E] shrink-0">
                        #{tpl.number}
                      </span>
                      <span aria-hidden="true" className="text-base shrink-0">
                        {tpl.icon}
                      </span>
                      <h4 className="text-xs sm:text-sm font-black text-[#111113] dark:text-[#F7F6F3] truncate">
                        {resolveMlText(tpl.title, language)}
                      </h4>
                    </div>
                    {countInDraft > 0 && (
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 shrink-0">
                        {language === 'ar' ? `مضاف ×${countInDraft}` : `×${countInDraft}`}
                      </span>
                    )}
                  </div>

                  <div className="text-[10px] text-[#7A756D] dark:text-[#9A958E] space-y-0.5">
                    <p className="truncate" dir="ltr">
                      {language === 'ar'
                        ? `${tpl.title.en} · ${tpl.title.fr}`
                        : `${tpl.title.ar} · ${language === 'fr' ? tpl.title.en : tpl.title.fr}`}
                    </p>
                    <p className="line-clamp-2 text-[11px] text-[#5A5854] dark:text-[#B5B0A8]">
                      {resolveMlText(tpl.subtitle, language)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${sup.cls}`}>
                      {sup[language]}
                    </span>
                    {tpl.rules?.maxPrice !== undefined && (
                      <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-[#F3F1EC] dark:bg-[#1D1D25] tabular-nums">
                        ≤ {tpl.rules.maxPrice} TND
                      </span>
                    )}
                    {tpl.rules?.onlyDiscounted && (
                      <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-[#F3F1EC] dark:bg-[#1D1D25]">
                        {language === 'ar' ? 'خصم فعلي' : 'Discount'}
                      </span>
                    )}
                    {tpl.rules?.maxStock !== undefined && (
                      <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-[#F3F1EC] dark:bg-[#1D1D25] tabular-nums">
                        {language === 'ar' ? `مخزون ≤ ${tpl.rules.maxStock}` : `Stock ≤ ${tpl.rules.maxStock}`}
                      </span>
                    )}
                    {tpl.rules?.minRating !== undefined && (
                      <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-[#F3F1EC] dark:bg-[#1D1D25] tabular-nums">
                        ≥ {tpl.rules.minRating}★
                      </span>
                    )}
                    {tpl.rules?.maxDeliveryDays !== undefined && (
                      <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-[#F3F1EC] dark:bg-[#1D1D25] tabular-nums">
                        ≤ {tpl.rules.maxDeliveryDays}d
                      </span>
                    )}
                    {liveMatches !== null && (
                      <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-[#FF6B00]/10 text-[#FF6B00] tabular-nums">
                        {language === 'ar' ? `مطابق: ${liveMatches}` : `Matches: ${liveMatches}`}
                      </span>
                    )}
                  </div>

                  {tpl.dataSupport === 'requires_telemetry' && tpl.dataNotice && (
                    <p className="text-[10px] leading-snug text-amber-700 dark:text-amber-300 bg-amber-500/8 border border-amber-500/20 rounded-xl p-2 flex items-start gap-1.5">
                      <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{resolveMlText(tpl.dataNotice, language)}</span>
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 pt-1 border-t border-[#F0EDE6] dark:border-[#20202A]">
                  <button
                    type="button"
                    onClick={() => handleInstantAdd(tpl)}
                    className={`flex-1 py-2 px-2.5 rounded-xl text-[11px] font-black flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                      justAdded
                        ? 'bg-emerald-600 text-white'
                        : 'bg-[#FF6B00] hover:bg-[#E05E00] text-white'
                    }`}
                  >
                    {justAdded ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{language === 'ar' ? 'أُضيف للمسودة' : 'Added'}</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5" />
                        <span>
                          {language === 'ar'
                            ? 'إضافة إلى الصفحة الرئيسية'
                            : language === 'fr'
                            ? 'Ajouter à l’accueil'
                            : 'Add to Homepage'}
                        </span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onCustomizeAndAdd(tpl)}
                    className="py-2 px-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] hover:border-[#FF6B00] text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                    title={language === 'ar' ? 'تخصيص الإعدادات قبل الإضافة' : 'Customize before adding'}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>{language === 'ar' ? 'تخصيص' : language === 'fr' ? 'Éditer' : 'Edit'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
