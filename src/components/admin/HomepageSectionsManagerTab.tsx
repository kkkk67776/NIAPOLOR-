import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Eye,
  EyeOff,
  GripVertical,
  Layers,
  Pencil,
  Plus,
  Power,
  RotateCcw,
  Save,
  Search,
  Trash2,
  X,
  AlertCircle,
  BookOpen,
  Info,
  MonitorPlay,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type {
  HomepageSectionConfig,
  HomepageSectionLayout,
  HomepageSectionSortBy,
  HomepageSectionType,
  HomepageSectionViewAllRoute,
} from '../../types';
import {
  DEFAULT_HOMEPAGE_SECTIONS,
  HOMEPAGE_SECTION_TYPES,
  HOMEPAGE_SECTION_TYPE_MAP,
  resolveMlText,
  resolveSectionProducts,
  sortHomepageSections,
} from '../../data/homepageSections';
import {
  HOMEPAGE_SECTION_TEMPLATES,
  HOMEPAGE_SECTION_TEMPLATE_MAP,
  createSectionFromTemplate,
  type HomepageSectionTemplate,
} from '../../data/homepageSectionTemplates';
import { HomepageSectionTemplateLibrary } from './HomepageSectionTemplateLibrary';
import { formatAmount } from '../../lib/currency';
import { resolveCategoryLabel, sortCategories } from '../../data/marketplaceCategories';

const LAYOUT_LABELS: Record<HomepageSectionLayout, string> = {
  category_strip: 'شريط فئات أفقي',
  carousel: 'شريط منتجات أفقي (كبير)',
  ranked_grid: 'شبكة مرتّبة بالأرقام (01, 02...)',
  compact_carousel: 'شريط منتجات مدمج',
  product_grid: 'شبكة بطاقات منتجات كاملة',
};

const VIEW_ALL_LABELS: Record<HomepageSectionViewAllRoute, string> = {
  none: 'بدون زر عرض الكل',
  categories: 'صفحة جميع الأقسام (/categories)',
  'exclusive-offers': 'صفحة العروض الحصرية (/exclusive-offers)',
  'best-sellers': 'صفحة الأكثر مبيعاً (/best-sellers)',
  suggested: 'صفحة مقترحة لك (/suggested)',
  catalog: 'النزول إلى الكاتالوج الكامل',
};

const SORT_LABELS: Record<HomepageSectionSortBy, string> = {
  default: 'افتراضي حسب نوع القسم',
  newest: 'الأحدث إضافة أولاً',
  price_asc: 'السعر: من الأقل إلى الأعلى',
  price_desc: 'السعر: من الأعلى إلى الأقل',
  rating_desc: 'الأعلى تقييماً ومراجعة',
  discount_desc: 'الأعلى نسبة خصم',
  stock_asc: 'الأقل مخزوناً أولاً (أوشك على النفاد)',
  stock_desc: 'الأكثر توفراً في المخزون',
  delivery_asc: 'الأسرع توصيلاً',
  manual_order: 'الترتيب اليدوي المحدد',
};

export const HomepageSectionsManagerTab: React.FC = () => {
  const {
    homepageSections,
    hasCustomHomepageSections,
    saveHomepageSections,
    products,
    companies,
    categories,
    recentlyViewedIds,
    siteSettings,
    language,
    t,
  } = useStore();

  const [activeSubTab, setActiveSubTab] = useState<'sections' | 'library'>('sections');

  const [draft, setDraft] = useState<HomepageSectionConfig[]>(() =>
    sortHomepageSections(homepageSections)
  );
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);

  // Add / Edit modal state
  const [editingSection, setEditingSection] = useState<HomepageSectionConfig | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [productSearch, setProductSearch] = useState('');

  // Confirm delete modal
  const [confirmDeleteSection, setConfirmDeleteSection] = useState<HomepageSectionConfig | null>(null);

  // Live preview modal
  const [showPreview, setShowPreview] = useState(false);

  useEffect(() => {
    if (!dirty) {
      setDraft(sortHomepageSections(homepageSections));
    }
  }, [homepageSections, dirty]);

  const sortedCategories = useMemo(() => sortCategories(categories || []), [categories]);
  const mainCategories = useMemo(
    () => sortedCategories.filter((c) => c.id !== 'all' && !c.parentId),
    [sortedCategories]
  );

  const reindex = (list: HomepageSectionConfig[]): HomepageSectionConfig[] =>
    list.map((sec, idx) => ({ ...sec, order: idx + 1 }));

  const mutateDraft = (updater: (prev: HomepageSectionConfig[]) => HomepageSectionConfig[]) => {
    setDraft((prev) => reindex(updater(prev)));
    setDirty(true);
    setFeedback(null);
  };

  const handleMove = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= draft.length) return;
    mutateDraft((prev) => {
      const next = prev.slice();
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleDropOn = (targetId: string) => {
    if (!draggedId || draggedId === targetId) {
      setDraggedId(null);
      return;
    }
    mutateDraft((prev) => {
      const fromIdx = prev.findIndex((s) => s.id === draggedId);
      const toIdx = prev.findIndex((s) => s.id === targetId);
      if (fromIdx < 0 || toIdx < 0) return prev;
      const next = prev.slice();
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
    setDraggedId(null);
  };

  const openCreateModal = (presetType: HomepageSectionType = 'new_arrivals') => {
    const meta = HOMEPAGE_SECTION_TYPE_MAP[presetType];
    setIsCreating(true);
    setProductSearch('');
    setEditingSection({
      id: `sec_${presetType}_${Date.now().toString(36)}`,
      type: presetType,
      title: { ...meta.defaultTitle },
      subtitle: { ...meta.defaultSubtitle },
      enabled: true,
      visible: true,
      order: draft.length + 1,
      layout: meta.defaultLayout,
      maxItems: presetType === 'shop_by_category' ? 12 : 6,
      selectionMode: presetType === 'custom_collection' ? 'manual' : 'auto',
      productIds: [],
      categoryIds: [],
      companyIds: [],
      sortBy: presetType === 'custom_collection' ? 'manual_order' : 'default',
      viewAllRoute: meta.defaultViewAllRoute,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleQuickAddTemplate = (tpl: HomepageSectionTemplate) => {
    const newSec = createSectionFromTemplate(tpl, draft.length + 1);
    mutateDraft((prev) => [...prev, newSec]);
    setFeedback({
      type: 'ok',
      text: `تمت إضافة القالب #${tpl.number} "${resolveMlText(tpl.title, language)}" إلى المسودة. اضغط "حفظ ونشر" لحفظه في قاعدة بيانات الإنتاج.`,
    });
  };

  const handleCustomizeTemplate = (tpl: HomepageSectionTemplate) => {
    setIsCreating(true);
    setProductSearch('');
    setEditingSection(createSectionFromTemplate(tpl, draft.length + 1));
  };

  const openEditModal = (section: HomepageSectionConfig) => {
    setIsCreating(false);
    setProductSearch('');
    setEditingSection({
      ...section,
      title: { ar: section.title?.ar || '', fr: section.title?.fr || '', en: section.title?.en || '' },
      subtitle: {
        ar: section.subtitle?.ar || '',
        fr: section.subtitle?.fr || '',
        en: section.subtitle?.en || '',
      },
      sortBy: section.sortBy || (section.selectionMode === 'manual' ? 'manual_order' : 'default'),
      productIds: Array.isArray(section.productIds) ? [...section.productIds] : [],
      categoryIds: Array.isArray(section.categoryIds) ? [...section.categoryIds] : [],
      companyIds: Array.isArray(section.companyIds) ? [...section.companyIds] : [],
    });
  };

  const handleTypeChangeInModal = (newType: HomepageSectionType) => {
    if (!editingSection) return;
    const prevMeta = HOMEPAGE_SECTION_TYPE_MAP[editingSection.type];
    const nextMeta = HOMEPAGE_SECTION_TYPE_MAP[newType];
    const isDefaultAr = !editingSection.title.ar.trim() || editingSection.title.ar === prevMeta?.defaultTitle.ar;
    setEditingSection({
      ...editingSection,
      type: newType,
      layout: newType === 'shop_by_category' ? 'category_strip' : nextMeta.defaultLayout,
      viewAllRoute: nextMeta.defaultViewAllRoute,
      title: isDefaultAr ? { ...nextMeta.defaultTitle } : editingSection.title,
      subtitle: isDefaultAr ? { ...nextMeta.defaultSubtitle } : editingSection.subtitle,
    });
  };

  const commitModalToDraft = () => {
    if (!editingSection) return;
    if (!editingSection.title.ar.trim() && !editingSection.title.en.trim() && !editingSection.title.fr.trim()) {
      setFeedback({ type: 'err', text: 'يرجى إدخال عنوان القسم بلغة واحدة على الأقل.' });
      return;
    }
    const updated: HomepageSectionConfig = {
      ...editingSection,
      updatedAt: new Date().toISOString(),
    };
    mutateDraft((prev) => {
      if (isCreating) return [...prev, updated];
      return prev.map((s) => (s.id === updated.id ? updated : s));
    });
    setEditingSection(null);
  };

  const handleConfirmDelete = () => {
    if (!confirmDeleteSection) return;
    const targetId = confirmDeleteSection.id;
    mutateDraft((prev) => prev.filter((s) => s.id !== targetId));
    setConfirmDeleteSection(null);
  };

  const handlePublish = async () => {
    setSaving(true);
    setFeedback(null);
    const res = await saveHomepageSections(draft, `نشر ${draft.length} أقسام في الصفحة الرئيسية`);
    setSaving(false);
    if (!res.ok) {
      setFeedback({ type: 'err', text: res.error || 'تعذر حفظ أقسام الصفحة الرئيسية على الخادم.' });
      return;
    }
    setDirty(false);
    setFeedback({
      type: 'ok',
      text: 'تم حفظ ونشر أقسام الصفحة الرئيسية في قاعدة البيانات الإنتاجية وتأكيد القراءة بنجاح.',
    });
  };

  const handleResetDefaults = () => {
    mutateDraft(() => DEFAULT_HOMEPAGE_SECTIONS.map((s) => ({ ...s, title: { ...s.title }, subtitle: s.subtitle ? { ...s.subtitle } : undefined })));
  };

  const filteredModalProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return (products || []).filter((p) => {
      if (!q) return true;
      return (
        p.name.ar?.toLowerCase().includes(q) ||
        p.name.fr?.toLowerCase().includes(q) ||
        p.name.en?.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
      );
    });
  }, [products, productSearch]);

  const tCategoriesMap = t.categories as Record<string, string>;

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="bg-white dark:bg-[#141418] rounded-2xl border border-[#E6E2D8] dark:border-[#252530] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Layers className="w-5 h-5 text-[#FF6B00]" />
            <h2 className="text-base sm:text-lg font-black text-[#111113] dark:text-[#F7F6F3]">
              إدارة أقسام الصفحة الرئيسية
            </h2>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FF6B00]/12 text-[#FF6B00]">
              {draft.length} قسم
            </span>
            {!hasCustomHomepageSections && !dirty && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400">
                الترتيب الافتراضي (غير مخصّص بعد)
              </span>
            )}
            {dirty && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/15 text-blue-600 dark:text-blue-400">
                تغييرات غير منشورة
              </span>
            )}
          </div>
          <p className="text-xs text-[#6B665F] dark:text-[#9A958E]">
            أضف، عدّل، أخفِ، فعّل أو أعد ترتيب أقسام الرئيسية بالسحب والإفلات. حذف أي قسم لا يحذف منتجاته أو تصنيفاته أبداً.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openCreateModal('custom_collection')}
            className="px-3.5 py-2 rounded-xl bg-[#111113] dark:bg-[#23232C] hover:bg-[#FF6B00] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>+ قسم مخصص</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab(activeSubTab === 'library' ? 'sections' : 'library')}
            className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
              activeSubTab === 'library'
                ? 'bg-[#FF6B00]/15 border-[#FF6B00] text-[#FF6B00]'
                : 'bg-[#F3F1EC] dark:bg-[#1B1B22] border-[#E6E2D8] dark:border-[#2E2E38] hover:border-[#FF6B00]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 text-[#FF6B00]" />
            <span>مكتبة القوالب ({HOMEPAGE_SECTION_TEMPLATES.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setShowPreview(true)}
            className="px-3.5 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#1B1B22] border border-[#E6E2D8] dark:border-[#2E2E38] hover:border-[#FF6B00] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <MonitorPlay className="w-3.5 h-3.5 text-[#FF6B00]" />
            <span>معاينة قبل النشر</span>
          </button>

          <button
            type="button"
            onClick={handleResetDefaults}
            className="px-3 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#1B1B22] border border-[#E6E2D8] dark:border-[#2E2E38] text-xs font-bold flex items-center gap-1.5 cursor-pointer hover:border-amber-500"
            title="استعادة الأقسام الافتراضية الأربعة في المسودة"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>الافتراضي</span>
          </button>

          {dirty && (
            <button
              type="button"
              onClick={() => {
                setDraft(sortHomepageSections(homepageSections));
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
            onClick={() => void handlePublish()}
            className="px-4 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] disabled:opacity-60 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'جارٍ الحفظ والتأكيد...' : 'حفظ ونشر'}</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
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
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Sub-tab switcher: Active Homepage Sections vs 100-Template Library */}
      <div className="flex items-center gap-2 border-b border-[#E6E2D8] dark:border-[#252530] pb-2">
        <button
          type="button"
          onClick={() => setActiveSubTab('sections')}
          className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer transition-colors ${
            activeSubTab === 'sections'
              ? 'bg-[#FF6B00] text-white shadow-xs'
              : 'bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#252530] hover:border-[#FF6B00]'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>أقسام الصفحة الرئيسية ({draft.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSubTab('library')}
          className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer transition-colors ${
            activeSubTab === 'library'
              ? 'bg-[#FF6B00] text-white shadow-xs'
              : 'bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#252530] hover:border-[#FF6B00]'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>مكتبة القوالب الجاهزة ({HOMEPAGE_SECTION_TEMPLATES.length} قالب)</span>
        </button>
      </div>

      {activeSubTab === 'library' ? (
        <HomepageSectionTemplateLibrary
          language={language}
          draft={draft}
          products={products}
          categories={categories}
          recentlyViewedIds={recentlyViewedIds}
          hideOutOfStock={Boolean(siteSettings.productDisplay?.hideOutOfStock)}
          onQuickAdd={handleQuickAddTemplate}
          onCustomizeAndAdd={handleCustomizeTemplate}
        />
      ) : (
        <>
          {/* Sections List */}
          {draft.length === 0 ? (
        <div className="p-10 text-center bg-white dark:bg-[#141418] rounded-2xl border border-dashed border-[#D6D0C4] dark:border-[#2E2E38] space-y-3">
          <p className="text-sm font-bold text-[#111113] dark:text-[#F7F6F3]">
            لا توجد أقسام مضافة حالياً في الصفحة الرئيسية.
          </p>
          <p className="text-xs text-[#6B665F] dark:text-[#9A958E]">
            اضغط &quot;+ قسم جديد&quot; لإضافة قسم، أو &quot;الافتراضي&quot; لاستعادة الأقسام الأربعة القياسية. (منتجاتك وتصنيفاتك محفوظة بالكامل.)
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {draft.map((sec, idx) => {
            const meta = HOMEPAGE_SECTION_TYPE_MAP[sec.type];
            const previewCount =
              sec.type === 'shop_by_category'
                ? mainCategories.filter((c) => c.visible !== false).length
                : resolveSectionProducts(
                    sec,
                    products,
                    categories,
                    recentlyViewedIds,
                    Boolean(siteSettings.productDisplay?.hideOutOfStock)
                  ).length;

            const isLive = sec.enabled && sec.visible;

            return (
              <div
                key={sec.id}
                draggable
                onDragStart={() => setDraggedId(sec.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => handleDropOn(sec.id)}
                onDragEnd={() => setDraggedId(null)}
                className={`p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#141418] border transition-all flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                  draggedId === sec.id
                    ? 'border-[#FF6B00] opacity-60'
                    : isLive
                    ? 'border-[#E6E2D8] dark:border-[#252530]'
                    : 'border-dashed border-[#CFC9BE] dark:border-[#32323D] opacity-75'
                }`}
              >
                <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                  <div
                    className="p-1.5 rounded-lg bg-[#F3F1EC] dark:bg-[#1D1D25] text-[#7A756D] cursor-grab active:cursor-grabbing shrink-0"
                    title="اسحب لإعادة الترتيب"
                  >
                    <GripVertical className="w-4 h-4" />
                  </div>

                  <span className="w-7 h-7 rounded-lg bg-[#FF6B00]/12 text-[#FF6B00] text-xs font-black flex items-center justify-center shrink-0 tabular-nums">
                    {idx + 1}
                  </span>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span aria-hidden="true">{meta?.icon || '🧩'}</span>
                      <h3 className="text-sm font-black text-[#111113] dark:text-[#F7F6F3] truncate">
                        {sec.title.ar || sec.title.en || sec.title.fr}
                      </h3>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          isLive
                            ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                            : !sec.enabled
                            ? 'bg-zinc-500/15 text-zinc-500'
                            : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {isLive ? 'ظاهر ومفعّل' : !sec.enabled ? 'معطّل' : 'مخفي مؤقتاً'}
                      </span>
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#F3F1EC] dark:bg-[#1D1D25] text-[#5A5854] dark:text-[#B5B0A8]">
                        {LAYOUT_LABELS[sec.layout]}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#6B665F] dark:text-[#9A958E]">
                      <span>FR: {sec.title.fr || '—'}</span>
                      <span>EN: {sec.title.en || '—'}</span>
                      <span>
                        • {sec.selectionMode === 'manual' ? `يدوي (${sec.productIds?.length || 0})` : 'تلقائي'}
                      </span>
                      {sec.sortBy && sec.sortBy !== 'default' && (
                        <span>• الترتيب: {SORT_LABELS[sec.sortBy]}</span>
                      )}
                      <span>• الحد: {sec.maxItems}</span>
                      <span
                        className={
                          previewCount === 0 && sec.type !== 'shop_by_category'
                            ? 'text-amber-600 dark:text-amber-400 font-bold'
                            : 'font-semibold'
                        }
                      >
                        • المطابق حالياً: {previewCount}
                        {previewCount === 0 && sec.type !== 'shop_by_category' ? ' (سيُخفى تلقائياً حتى تتوفر منتجات)' : ''}
                      </span>
                      {sec.onlyDiscounted && <span>• خصم فعلي</span>}
                      {sec.maxPrice !== undefined && <span>• ≤ {sec.maxPrice} TND</span>}
                      {sec.minPrice !== undefined && <span>• ≥ {sec.minPrice} TND</span>}
                      {sec.minRating !== undefined && <span>• ≥ {sec.minRating}★</span>}
                      {sec.maxStock !== undefined && <span>• مخزون ≤ {sec.maxStock}</span>}
                      {sec.maxDeliveryDays !== undefined && <span>• توصيل ≤ {sec.maxDeliveryDays} يوم</span>}
                    </div>
                  </div>
                </div>

                {/* Controls */}
                <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleMove(idx, -1)}
                    className="p-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] disabled:opacity-30 hover:border-[#FF6B00] cursor-pointer"
                    title="تحريك للأعلى"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === draft.length - 1}
                    onClick={() => handleMove(idx, 1)}
                    className="p-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] disabled:opacity-30 hover:border-[#FF6B00] cursor-pointer"
                    title="تحريك للأسفل"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      mutateDraft((prev) =>
                        prev.map((s) => (s.id === sec.id ? { ...s, visible: !s.visible } : s))
                      )
                    }
                    className={`p-2 rounded-xl border cursor-pointer ${
                      sec.visible
                        ? 'border-[#E6E2D8] dark:border-[#2C2C36] text-[#111113] dark:text-[#F7F6F3]'
                        : 'border-amber-500/50 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                    }`}
                    title={sec.visible ? 'إخفاء مؤقت بدون حذف' : 'إظهار القسم'}
                  >
                    {sec.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      mutateDraft((prev) =>
                        prev.map((s) => (s.id === sec.id ? { ...s, enabled: !s.enabled } : s))
                      )
                    }
                    className={`p-2 rounded-xl border cursor-pointer ${
                      sec.enabled
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : 'border-zinc-400/40 text-zinc-500'
                    }`}
                    title={sec.enabled ? 'تعطيل القسم' : 'تفعيل القسم'}
                  >
                    <Power className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(sec)}
                    className="px-3 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#1D1D25] hover:bg-[#FF6B00] hover:text-white text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>تعديل</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteSection(sec)}
                    className="p-2 rounded-xl border border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                    title="حذف القسم (لا يحذف المنتجات)"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
        </>
      )}

      {/* Add / Edit Section Modal */}
      {editingSection && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-white dark:bg-[#141418] rounded-3xl border border-[#E6E2D8] dark:border-[#2C2C36] shadow-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E6E2D8] dark:border-[#252530] flex items-center justify-between">
              <h3 className="text-base font-black text-[#111113] dark:text-[#F7F6F3]">
                {isCreating ? 'إضافة قسم جديد للرئيسية' : 'تعديل إعدادات القسم'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingSection(null)}
                className="p-1.5 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {/* Type & Layout */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="font-bold text-[#5A5854] dark:text-[#B5B0A8]">نوع القسم</span>
                  <select
                    value={editingSection.type}
                    onChange={(e) => handleTypeChangeInModal(e.target.value as HomepageSectionType)}
                    className="w-full px-3 py-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13] font-bold"
                  >
                    {HOMEPAGE_SECTION_TYPES.map((m) => (
                      <option key={m.type} value={m.type}>
                        {m.icon} {m.defaultTitle.ar} ({m.defaultTitle.en})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 block">
                  <span className="font-bold text-[#5A5854] dark:text-[#B5B0A8]">طريقة العرض (التخطيط)</span>
                  <select
                    value={editingSection.layout}
                    disabled={editingSection.type === 'shop_by_category'}
                    onChange={(e) =>
                      setEditingSection({
                        ...editingSection,
                        layout: e.target.value as HomepageSectionLayout,
                      })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13] font-bold disabled:opacity-60"
                  >
                    {editingSection.type === 'shop_by_category' ? (
                      <option value="category_strip">{LAYOUT_LABELS.category_strip}</option>
                    ) : (
                      (['carousel', 'ranked_grid', 'compact_carousel', 'product_grid'] as HomepageSectionLayout[]).map(
                        (lay) => (
                          <option key={lay} value={lay}>
                            {LAYOUT_LABELS[lay]}
                          </option>
                        )
                      )
                    )}
                  </select>
                </label>
              </div>

              {/* Titles AR / FR / EN */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1 block">
                  <span className="font-bold">العنوان (العربية) *</span>
                  <input
                    type="text"
                    value={editingSection.title.ar}
                    onChange={(e) =>
                      setEditingSection({
                        ...editingSection,
                        title: { ...editingSection.title, ar: e.target.value },
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13]"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-bold">Titre (Français)</span>
                  <input
                    type="text"
                    dir="ltr"
                    value={editingSection.title.fr}
                    onChange={(e) =>
                      setEditingSection({
                        ...editingSection,
                        title: { ...editingSection.title, fr: e.target.value },
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13]"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-bold">Title (English)</span>
                  <input
                    type="text"
                    dir="ltr"
                    value={editingSection.title.en}
                    onChange={(e) =>
                      setEditingSection({
                        ...editingSection,
                        title: { ...editingSection.title, en: e.target.value },
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13]"
                  />
                </label>
              </div>

              {/* Subtitles AR / FR / EN */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1 block">
                  <span className="font-bold text-[#6B665F] dark:text-[#9A958E]">الوصف الفرعي (عربي)</span>
                  <input
                    type="text"
                    value={editingSection.subtitle?.ar || ''}
                    onChange={(e) =>
                      setEditingSection({
                        ...editingSection,
                        subtitle: {
                          ar: e.target.value,
                          fr: editingSection.subtitle?.fr || '',
                          en: editingSection.subtitle?.en || '',
                        },
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13]"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-bold text-[#6B665F] dark:text-[#9A958E]">Sous-titre (FR)</span>
                  <input
                    type="text"
                    dir="ltr"
                    value={editingSection.subtitle?.fr || ''}
                    onChange={(e) =>
                      setEditingSection({
                        ...editingSection,
                        subtitle: {
                          ar: editingSection.subtitle?.ar || '',
                          fr: e.target.value,
                          en: editingSection.subtitle?.en || '',
                        },
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13]"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="font-bold text-[#6B665F] dark:text-[#9A958E]">Subtitle (EN)</span>
                  <input
                    type="text"
                    dir="ltr"
                    value={editingSection.subtitle?.en || ''}
                    onChange={(e) =>
                      setEditingSection({
                        ...editingSection,
                        subtitle: {
                          ar: editingSection.subtitle?.ar || '',
                          fr: editingSection.subtitle?.fr || '',
                          en: e.target.value,
                        },
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13]"
                  />
                </label>
              </div>

              {/* Max items + View All Route + Status */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1 block">
                  <span className="font-bold">عدد العناصر المعروضة (1–24)</span>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    value={editingSection.maxItems}
                    onChange={(e) =>
                      setEditingSection({
                        ...editingSection,
                        maxItems: Math.max(1, Math.min(24, Number(e.target.value) || 6)),
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13] tabular-nums"
                  />
                </label>

                <label className="space-y-1 block sm:col-span-2">
                  <span className="font-bold">وجهة زر &quot;عرض الكل&quot;</span>
                  <select
                    value={editingSection.viewAllRoute || 'none'}
                    onChange={(e) =>
                      setEditingSection({
                        ...editingSection,
                        viewAllRoute: e.target.value as HomepageSectionViewAllRoute,
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13] font-bold"
                  >
                    {(Object.keys(VIEW_ALL_LABELS) as HomepageSectionViewAllRoute[]).map((rt) => (
                      <option key={rt} value={rt}>
                        {VIEW_ALL_LABELS[rt]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Enabled & Visible checkboxes */}
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingSection.enabled}
                    onChange={(e) => setEditingSection({ ...editingSection, enabled: e.target.checked })}
                    className="accent-[#FF6B00] w-4 h-4"
                  />
                  <span>القسم مفعّل</span>
                </label>
                <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingSection.visible}
                    onChange={(e) => setEditingSection({ ...editingSection, visible: e.target.checked })}
                    className="accent-[#FF6B00] w-4 h-4"
                  />
                  <span>ظاهر في الصفحة الرئيسية</span>
                </label>
              </div>

              {/* Category scoping OR manual product selection */}
              {editingSection.type !== 'shop_by_category' ? (
                <div className="space-y-3 pt-2 border-t border-[#E6E2D8] dark:border-[#252530]">
                  <div className="flex items-center gap-2">
                    <span className="font-bold">مصدر المنتجات:</span>
                    <button
                      type="button"
                      onClick={() => setEditingSection({ ...editingSection, selectionMode: 'auto' })}
                      className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                        editingSection.selectionMode === 'auto'
                          ? 'bg-[#FF6B00] text-white'
                          : 'bg-[#F3F1EC] dark:bg-[#1D1D25]'
                      }`}
                    >
                      تلقائي حسب النوع / الفئة
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingSection({ ...editingSection, selectionMode: 'manual' })}
                      className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
                        editingSection.selectionMode === 'manual'
                          ? 'bg-[#FF6B00] text-white'
                          : 'bg-[#F3F1EC] dark:bg-[#1D1D25]'
                      }`}
                    >
                      اختيار يدوي ({editingSection.productIds?.length || 0})
                    </button>
                  </div>

                  {/* Template telemetry honesty notice */}
                  {editingSection.templateId &&
                    HOMEPAGE_SECTION_TEMPLATE_MAP[editingSection.templateId]?.dataNotice && (
                      <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-700 dark:text-amber-300 flex items-start gap-2">
                        <Info className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>
                          {resolveMlText(
                            HOMEPAGE_SECTION_TEMPLATE_MAP[editingSection.templateId].dataNotice,
                            language
                          )}
                        </span>
                      </div>
                    )}

                  {/* Sort Order + Live real match counter */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                    <label className="space-y-1 block">
                      <span className="font-bold">ترتيب المنتجات داخل القسم</span>
                      <select
                        value={editingSection.sortBy || 'default'}
                        onChange={(e) =>
                          setEditingSection({
                            ...editingSection,
                            sortBy: e.target.value as HomepageSectionSortBy,
                          })
                        }
                        className="w-full px-3 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13] font-bold"
                      >
                        {(Object.keys(SORT_LABELS) as HomepageSectionSortBy[]).map((sb) => (
                          <option key={sb} value={sb}>
                            {SORT_LABELS[sb]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="px-3 py-2 rounded-xl bg-[#F3F1EC] dark:bg-[#1B1B22] border border-[#E6E2D8] dark:border-[#2C2C36] text-[11px] font-bold flex items-center justify-between">
                      <span>المنتجات الفعلية المطابقة الآن:</span>
                      <span className="text-[#FF6B00] font-black tabular-nums">
                        {
                          resolveSectionProducts(
                            editingSection,
                            products,
                            categories,
                            recentlyViewedIds,
                            Boolean(siteSettings.productDisplay?.hideOutOfStock)
                          ).length
                        }
                      </span>
                    </div>
                  </div>

                  {editingSection.selectionMode === 'auto' ? (
                    <div className="space-y-3">
                      {/* Dynamic Real-Data Filters */}
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                        <label className="space-y-1 block">
                          <span className="text-[10px] font-bold text-[#6B665F] dark:text-[#9A958E]">أدنى سعر (TND)</span>
                          <input
                            type="number"
                            min={0}
                            step="1"
                            placeholder="—"
                            value={editingSection.minPrice ?? ''}
                            onChange={(e) =>
                              setEditingSection({
                                ...editingSection,
                                minPrice: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)),
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13] tabular-nums"
                          />
                        </label>
                        <label className="space-y-1 block">
                          <span className="text-[10px] font-bold text-[#6B665F] dark:text-[#9A958E]">أقصى سعر (TND)</span>
                          <input
                            type="number"
                            min={0}
                            step="1"
                            placeholder="—"
                            value={editingSection.maxPrice ?? ''}
                            onChange={(e) =>
                              setEditingSection({
                                ...editingSection,
                                maxPrice: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)),
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13] tabular-nums"
                          />
                        </label>
                        <label className="space-y-1 block">
                          <span className="text-[10px] font-bold text-[#6B665F] dark:text-[#9A958E]">أدنى تقييم (0-5)</span>
                          <input
                            type="number"
                            min={0}
                            max={5}
                            step="0.5"
                            placeholder="—"
                            value={editingSection.minRating ?? ''}
                            onChange={(e) =>
                              setEditingSection({
                                ...editingSection,
                                minRating:
                                  e.target.value === '' ? undefined : Math.max(0, Math.min(5, Number(e.target.value))),
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13] tabular-nums"
                          />
                        </label>
                        <label className="space-y-1 block">
                          <span className="text-[10px] font-bold text-[#6B665F] dark:text-[#9A958E]">أقصى مخزون</span>
                          <input
                            type="number"
                            min={1}
                            step="1"
                            placeholder="—"
                            value={editingSection.maxStock ?? ''}
                            onChange={(e) =>
                              setEditingSection({
                                ...editingSection,
                                maxStock: e.target.value === '' ? undefined : Math.max(1, Math.round(Number(e.target.value))),
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13] tabular-nums"
                          />
                        </label>
                        <label className="space-y-1 block">
                          <span className="text-[10px] font-bold text-[#6B665F] dark:text-[#9A958E]">توصيل ≤ (يوم)</span>
                          <input
                            type="number"
                            min={1}
                            max={90}
                            step="1"
                            placeholder="—"
                            value={editingSection.maxDeliveryDays ?? ''}
                            onChange={(e) =>
                              setEditingSection({
                                ...editingSection,
                                maxDeliveryDays:
                                  e.target.value === '' ? undefined : Math.max(1, Math.min(90, Math.round(Number(e.target.value)))),
                              })
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13] tabular-nums"
                          />
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-[11px]">
                        <label className="inline-flex items-center gap-1.5 font-bold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(editingSection.onlyDiscounted)}
                            onChange={(e) =>
                              setEditingSection({ ...editingSection, onlyDiscounted: e.target.checked || undefined })
                            }
                            className="accent-[#FF6B00]"
                          />
                          <span>المخفّضة فقط (خصم فعلي)</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 font-bold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(editingSection.onlyInStock)}
                            onChange={(e) =>
                              setEditingSection({ ...editingSection, onlyInStock: e.target.checked || undefined })
                            }
                            className="accent-[#FF6B00]"
                          />
                          <span>المتوفر في المخزون فقط</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 font-bold cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(editingSection.onlyFeatured)}
                            onChange={(e) =>
                              setEditingSection({ ...editingSection, onlyFeatured: e.target.checked || undefined })
                            }
                            className="accent-[#FF6B00]"
                          />
                          <span>المنتجات المميزة فقط</span>
                        </label>
                      </div>

                      <div className="space-y-1.5">
                        <span className="text-[11px] text-[#6B665F] dark:text-[#9A958E] block">
                          تصفية حسب فئات محددة (اختياري — اتركه فارغاً ليشمل كل الفئات):
                        </span>
                        <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13]">
                          {mainCategories.map((cat) => {
                            const picked = (editingSection.categoryIds || []).includes(cat.id);
                            return (
                              <button
                                key={cat.id}
                                type="button"
                                onClick={() => {
                                  const cur = editingSection.categoryIds || [];
                                  const next = picked ? cur.filter((x) => x !== cat.id) : [...cur, cat.id];
                                  setEditingSection({ ...editingSection, categoryIds: next });
                                }}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer border ${
                                  picked
                                    ? 'bg-[#FF6B00] text-white border-[#FF6B00]'
                                    : 'bg-white dark:bg-[#18181F] border-[#E6E2D8] dark:border-[#2E2E38]'
                                }`}
                              >
                                {cat.icon || '📦'} {resolveCategoryLabel(cat, language, tCategoriesMap)}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {companies && companies.length > 0 && (
                        <div className="space-y-1.5">
                          <span className="text-[11px] text-[#6B665F] dark:text-[#9A958E] block">
                            تصفية حسب العلامة التجارية / المورّد (اختياري):
                          </span>
                          <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13]">
                            {companies.map((comp) => {
                              const picked = (editingSection.companyIds || []).includes(comp.id);
                              return (
                                <button
                                  key={comp.id}
                                  type="button"
                                  onClick={() => {
                                    const cur = editingSection.companyIds || [];
                                    const next = picked ? cur.filter((x) => x !== comp.id) : [...cur, comp.id];
                                    setEditingSection({ ...editingSection, companyIds: next });
                                  }}
                                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer border ${
                                    picked
                                      ? 'bg-[#FF6B00] text-white border-[#FF6B00]'
                                      : 'bg-white dark:bg-[#18181F] border-[#E6E2D8] dark:border-[#2E2E38]'
                                  }`}
                                >
                                  🏢 {comp.name}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {(editingSection.productIds || []).length > 0 && (
                        <div className="space-y-1 p-2 rounded-xl border border-[#FF6B00]/30 bg-[#FF6B00]/5">
                          <span className="text-[10px] font-black text-[#FF6B00] block">
                            المنتجات المختارة بالترتيب ({editingSection.productIds!.length}):
                          </span>
                          <div className="space-y-1 max-h-32 overflow-y-auto">
                            {editingSection.productIds!.map((pid, pIdx) => {
                              const prod = products.find((x) => x.id === pid);
                              return (
                                <div
                                  key={pid}
                                  className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-white dark:bg-[#141418] text-[11px]"
                                >
                                  <span className="truncate font-bold">
                                    {pIdx + 1}. {prod ? prod.name[language] || prod.name.ar || prod.name.en : pid}
                                  </span>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      disabled={pIdx === 0}
                                      onClick={() => {
                                        const arr = [...(editingSection.productIds || [])];
                                        [arr[pIdx - 1], arr[pIdx]] = [arr[pIdx], arr[pIdx - 1]];
                                        setEditingSection({ ...editingSection, productIds: arr });
                                      }}
                                      className="p-1 rounded border border-[#E6E2D8] dark:border-[#2C2C36] disabled:opacity-30 cursor-pointer"
                                    >
                                      <ArrowUp className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={pIdx === editingSection.productIds!.length - 1}
                                      onClick={() => {
                                        const arr = [...(editingSection.productIds || [])];
                                        [arr[pIdx + 1], arr[pIdx]] = [arr[pIdx], arr[pIdx + 1]];
                                        setEditingSection({ ...editingSection, productIds: arr });
                                      }}
                                      className="p-1 rounded border border-[#E6E2D8] dark:border-[#2C2C36] disabled:opacity-30 cursor-pointer"
                                    >
                                      <ArrowDown className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditingSection({
                                          ...editingSection,
                                          productIds: (editingSection.productIds || []).filter((x) => x !== pid),
                                        })
                                      }
                                      className="p-1 rounded text-red-500 hover:bg-red-500/10 cursor-pointer"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 absolute top-1/2 -translate-y-1/2 right-3 text-[#8A857C]" />
                        <input
                          type="text"
                          value={productSearch}
                          onChange={(e) => setProductSearch(e.target.value)}
                          placeholder="ابحث عن منتج لإضافته..."
                          className="w-full pr-9 pl-3 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13]"
                        />
                      </div>
                      <div className="max-h-48 overflow-y-auto space-y-1 p-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13]">
                        {filteredModalProducts.length === 0 ? (
                          <p className="text-center py-4 text-[#8A857C]">لا توجد منتجات مطابقة.</p>
                        ) : (
                          filteredModalProducts.map((p) => {
                            const checked = (editingSection.productIds || []).includes(p.id);
                            return (
                              <label
                                key={p.id}
                                className={`flex items-center justify-between gap-2 p-2 rounded-lg cursor-pointer ${
                                  checked ? 'bg-[#FF6B00]/12 border border-[#FF6B00]/40' : 'hover:bg-black/5 dark:hover:bg-white/5'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      const cur = editingSection.productIds || [];
                                      const next = checked ? cur.filter((x) => x !== p.id) : [...cur, p.id];
                                      setEditingSection({ ...editingSection, productIds: next });
                                    }}
                                    className="accent-[#FF6B00]"
                                  />
                                  <span className="truncate font-bold">{p.name.ar || p.name.en}</span>
                                </div>
                                <span className="text-[10px] font-mono text-[#FF6B00] shrink-0">
                                  {formatAmount(p.price)} TND
                                </span>
                              </label>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5 pt-2 border-t border-[#E6E2D8] dark:border-[#252530]">
                  <span className="font-bold block">الفئات المعروضة (اختياري — اتركه فارغاً لعرض كل الفئات الرئيسية):</span>
                  <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] bg-[#FAF9F7] dark:bg-[#0F0F13]">
                    {mainCategories.map((cat) => {
                      const picked = (editingSection.categoryIds || []).includes(cat.id);
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => {
                            const cur = editingSection.categoryIds || [];
                            const next = picked ? cur.filter((x) => x !== cat.id) : [...cur, cat.id];
                            setEditingSection({ ...editingSection, categoryIds: next });
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer border ${
                            picked
                              ? 'bg-[#FF6B00] text-white border-[#FF6B00]'
                              : 'bg-white dark:bg-[#18181F] border-[#E6E2D8] dark:border-[#2E2E38]'
                          }`}
                        >
                          {cat.icon || '📦'} {resolveCategoryLabel(cat, language, tCategoriesMap)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-[#E6E2D8] dark:border-[#252530] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingSection(null)}
                className="px-4 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={commitModalToDraft}
                className="px-5 py-2 rounded-xl bg-[#FF6B00] hover:bg-[#E05E00] text-white text-xs font-black cursor-pointer"
              >
                {isCreating ? 'إضافة إلى المسودة' : 'تطبيق في المسودة'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {confirmDeleteSection && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#141418] rounded-3xl border border-red-500/40 p-6 space-y-4">
            <h3 className="text-base font-black text-red-600 dark:text-red-400">
              تأكيد حذف القسم من الرئيسية
            </h3>
            <p className="text-xs leading-relaxed text-[#5A5854] dark:text-[#B5B0A8]">
              سيتم حذف إعدادات القسم{' '}
              <strong className="text-[#111113] dark:text-white">
                &quot;{confirmDeleteSection.title.ar || confirmDeleteSection.title.en}&quot;
              </strong>{' '}
              من الصفحة الرئيسية فقط. لن يتم حذف أي منتج أو تصنيف أو صورة أو طلب من قاعدة البيانات.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteSection(null)}
                className="px-4 py-2 rounded-xl border border-[#E6E2D8] dark:border-[#2C2C36] text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-black cursor-pointer"
              >
                حذف القسم (اضغط حفظ ونشر للتأكيد)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Preview Modal */}
      {showPreview && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
          <div className="w-full max-w-4xl bg-[#FAF9F7] dark:bg-[#0B0B0D] rounded-3xl border border-[#E6E2D8] dark:border-[#2C2C36] max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 bg-white dark:bg-[#141418] border-b border-[#E6E2D8] dark:border-[#252530] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MonitorPlay className="w-4 h-4 text-[#FF6B00]" />
                <span className="text-sm font-black">معاينة ترتيب ومحتوى أقسام الرئيسية (قبل النشر)</span>
              </div>
              <button
                type="button"
                onClick={() => setShowPreview(false)}
                className="p-1.5 rounded-xl hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              {draft.filter((s) => s.enabled && s.visible).length === 0 ? (
                <p className="text-center text-xs text-[#6B665F] py-10">
                  لا توجد أقسام مفعّلة وظاهرة في هذه المعاينة.
                </p>
              ) : (
                draft
                  .filter((s) => s.enabled && s.visible)
                  .map((sec) => {
                    const secTitle = resolveMlText(sec.title, language);
                    const secSub = resolveMlText(sec.subtitle, language);
                    const resolvedProds =
                      sec.type === 'shop_by_category'
                        ? []
                        : resolveSectionProducts(
                            sec,
                            products,
                            categories,
                            recentlyViewedIds,
                            Boolean(siteSettings.productDisplay?.hideOutOfStock)
                          );
                    return (
                      <div
                        key={sec.id}
                        className="p-4 rounded-2xl bg-white dark:bg-[#141418] border border-[#E6E2D8] dark:border-[#252530] space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h4 className="text-sm font-black text-[#111113] dark:text-[#F7F6F3]">
                              {secTitle}
                            </h4>
                            {secSub && (
                              <p className="text-[11px] text-[#6B665F] dark:text-[#9A958E]">{secSub}</p>
                            )}
                          </div>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-[#FF6B00]/12 text-[#FF6B00]">
                            {LAYOUT_LABELS[sec.layout]}
                          </span>
                        </div>
                        {sec.type === 'shop_by_category' ? (
                          <div className="flex gap-2 overflow-x-auto pb-1">
                            {mainCategories.slice(0, sec.maxItems).map((c) => (
                              <div
                                key={c.id}
                                className="px-3 py-2 rounded-xl bg-[#131317] text-white text-[11px] font-bold shrink-0"
                              >
                                {c.icon || '📦'} {resolveCategoryLabel(c, language, tCategoriesMap)}
                              </div>
                            ))}
                          </div>
                        ) : resolvedProds.length === 0 ? (
                          <p className="text-[11px] text-amber-600 dark:text-amber-400">
                            (سيُخفى تلقائياً على الواجهة حتى تتوفر منتجات مطابقة لهذا القسم)
                          </p>
                        ) : (
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {resolvedProds.slice(0, 4).map((p) => (
                              <div
                                key={p.id}
                                className="p-2 rounded-xl border border-[#E6E2D8] dark:border-[#252530] text-[11px]"
                              >
                                <div className="font-bold truncate">{p.name[language] || p.name.ar}</div>
                                <div className="text-[#FF6B00] font-black tabular-nums">
                                  {formatAmount(p.price)} TND
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
