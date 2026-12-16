import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minimize2, Printer, Ruler } from 'lucide-react';
import {
  PAPER_PRESETS,
  buildDynamicPrintPageCss,
  clampPaperHeightMm,
  clampPaperWidthMm,
  loadSavedPaperPreferences,
  paginateInvoiceItems,
  resolveInvoiceLayoutPlan,
  savePaperPreferences,
  type InvoiceLayoutPlan,
  type PaperPreferences,
  type PaperPresetId,
} from '../../lib/invoiceLayoutEngine';
import type { Language, SignedInvoiceItem } from '../../types';

const DYNAMIC_STYLE_ELEMENT_ID = 'niapolor-dynamic-print-css';

export function useAdaptiveInvoiceLayout(options?: {
  items?: SignedInvoiceItem[];
  hasSellerSettlement?: boolean;
  hasAlertBanner?: boolean;
}) {
  const [prefs, setPrefs] = useState<PaperPreferences>(() => loadSavedPaperPreferences());
  const [stageWidthPx, setStageWidthPx] = useState<number>(820);
  const [innerHeightPx, setInnerHeightPx] = useState<number>(0);
  const [fitToScreen, setFitToScreen] = useState<boolean>(true);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    savePaperPreferences(prefs);
  }, [prefs]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const measure = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 80) {
        setStageWidthPx(next);
      }
    };
    measure();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => measure());
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const plan = useMemo<InvoiceLayoutPlan>(
    () =>
      resolveInvoiceLayoutPlan({
        ...prefs,
        detectedContainerWidthPx: stageWidthPx,
      }),
    [prefs, stageWidthPx]
  );

  const pageCount = useMemo(() => {
    if (!options?.items) return 1;
    return paginateInvoiceItems(options.items, plan, {
      hasSellerSettlement: options.hasSellerSettlement,
      hasAlertBanner: options.hasAlertBanner,
    }).length;
  }, [options?.items, options?.hasSellerSettlement, options?.hasAlertBanner, plan]);

  const rawFitScale = useMemo(() => {
    if (stageWidthPx <= 0 || plan.previewWidthPx <= 0) return 1;
    return Math.min(1, (stageWidthPx - 8) / plan.previewWidthPx);
  }, [stageWidthPx, plan.previewWidthPx]);

  const activeScale = fitToScreen ? rawFitScale : 1;

  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;

    const measureHeight = () => {
      setInnerHeightPx(Math.ceil(el.scrollHeight || el.getBoundingClientRect().height));
    };
    measureHeight();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => measureHeight());
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, [plan, pageCount, activeScale]);

  useEffect(() => {
    let styleEl = document.getElementById(DYNAMIC_STYLE_ELEMENT_ID) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = DYNAMIC_STYLE_ELEMENT_ID;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = buildDynamicPrintPageCss(plan);

    return () => {
      const existing = document.getElementById(DYNAMIC_STYLE_ELEMENT_ID);
      if (existing && existing.parentNode) {
        existing.parentNode.removeChild(existing);
      }
    };
  }, [plan]);

  const triggerAdaptivePrint = useCallback(() => {
    let styleEl = document.getElementById(DYNAMIC_STYLE_ELEMENT_ID) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = DYNAMIC_STYLE_ELEMENT_ID;
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = buildDynamicPrintPageCss(plan);

    document.body.classList.add('niapolor-printing-invoice');
    const cleanup = () => {
      document.body.classList.remove('niapolor-printing-invoice');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    window.setTimeout(cleanup, 1600);
  }, [plan]);

  return {
    prefs,
    setPrefs,
    plan,
    pageCount,
    stageRef,
    innerRef,
    activeScale,
    rawFitScale,
    innerHeightPx,
    fitToScreen,
    setFitToScreen,
    triggerAdaptivePrint,
  };
}

interface PaperLayoutControlsProps {
  language: Language;
  prefs: PaperPreferences;
  plan: InvoiceLayoutPlan;
  pageCount: number;
  rawFitScale: number;
  fitToScreen: boolean;
  onChangePrefs: (next: PaperPreferences) => void;
  onToggleFit: () => void;
}

export const PaperLayoutControls: React.FC<PaperLayoutControlsProps> = ({
  language,
  prefs,
  plan,
  pageCount,
  rawFitScale,
  fitToScreen,
  onChangePrefs,
  onToggleFit,
}) => {
  const isRtl = language === 'ar';

  const copy = {
    ar: {
      paperLabel: 'مقاس الورق:',
      autoGroup: 'تكيّف ذكي',
      sheetsGroup: 'أوراق قياسية (A5 / A4 / A3 / Letter)',
      thermalGroup: 'طابعات حرارية (POS / بوليصة)',
      customGroup: 'مقاس مخصص',
      widthMm: 'العرض (مم)',
      heightMm: 'الارتفاع (مم)',
      continuousRoll: 'رول متصل (بلا قص)',
      rollTag: 'رول متصل',
      pagesSingular: 'صفحة واحدة',
      pagesPlural: `${pageCount} صفحات`,
      fitView: 'ملاءمة الشاشة',
      actualView: '100% حقيقي',
    },
    fr: {
      paperLabel: 'Format papier :',
      autoGroup: 'Adaptation intelligente',
      sheetsGroup: 'Feuilles standard (A5 / A4 / A3 / Letter)',
      thermalGroup: 'Rouleaux thermiques (POS)',
      customGroup: 'Personnalisé',
      widthMm: 'Largeur (mm)',
      heightMm: 'Hauteur (mm)',
      continuousRoll: 'Rouleau continu',
      rollTag: 'Rouleau',
      pagesSingular: '1 page',
      pagesPlural: `${pageCount} pages`,
      fitView: 'Ajuster écran',
      actualView: '100% réel',
    },
    en: {
      paperLabel: 'Paper Size:',
      autoGroup: 'Smart Adaptive',
      sheetsGroup: 'Standard Sheets (A5 / A4 / A3 / Letter)',
      thermalGroup: 'Thermal Rolls (POS)',
      customGroup: 'Custom',
      widthMm: 'Width (mm)',
      heightMm: 'Height (mm)',
      continuousRoll: 'Continuous roll',
      rollTag: 'Roll',
      pagesSingular: '1 page',
      pagesPlural: `${pageCount} pages`,
      fitView: 'Fit Screen',
      actualView: '100% Scale',
    },
  }[language];

  const autoPresets = PAPER_PRESETS.filter((p) => p.category === 'auto');
  const sheetPresets = PAPER_PRESETS.filter((p) => p.category === 'sheet');
  const thermalPresets = PAPER_PRESETS.filter((p) => p.category === 'thermal');
  const customPresets = PAPER_PRESETS.filter((p) => p.category === 'custom');

  const handlePresetChange = (nextId: PaperPresetId) => {
    onChangePrefs({
      ...prefs,
      presetId: nextId,
      customWidthMm: prefs.customWidthMm ?? plan.widthMm,
      customHeightMm:
        prefs.customHeightMm !== undefined ? prefs.customHeightMm : plan.heightMm ?? 297,
      customContinuous: prefs.customContinuous ?? false,
    });
  };

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="niapolor-no-print px-4 sm:px-6 py-2.5 bg-[#F5F2EA] dark:bg-[#14141A] border-b border-[#E6E2D8] dark:border-[#262630] flex flex-wrap items-center justify-between gap-2.5 text-xs"
    >
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 font-bold text-[#4A463F] dark:text-[#C8C3B8]">
          <Ruler className="w-3.5 h-3.5 text-[#FF6B00] shrink-0" />
          <span>{copy.paperLabel}</span>
        </label>

        <select
          value={prefs.presetId}
          onChange={(e) => handlePresetChange(e.target.value as PaperPresetId)}
          className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#1D1D24] border border-[#D8CEB8] dark:border-[#2B2B35] text-[#111113] dark:text-[#F7F6F3] font-bold text-xs outline-none focus:border-[#FF6B00] cursor-pointer"
        >
          <optgroup label={copy.autoGroup}>
            {autoPresets.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label[language]}
              </option>
            ))}
          </optgroup>
          <optgroup label={copy.sheetsGroup}>
            {sheetPresets.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label[language]}
              </option>
            ))}
          </optgroup>
          <optgroup label={copy.thermalGroup}>
            {thermalPresets.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label[language]}
              </option>
            ))}
          </optgroup>
          <optgroup label={copy.customGroup}>
            {customPresets.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label[language]}
              </option>
            ))}
          </optgroup>
        </select>

        {prefs.presetId === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 bg-white dark:bg-[#1D1D24] px-2.5 py-1 rounded-xl border border-[#D8CEB8] dark:border-[#2B2B35]">
            <label className="flex items-center gap-1 font-semibold text-[#5A5854] dark:text-[#B5B0A8]">
              <span>{copy.widthMm}:</span>
              <input
                type="number"
                min={45}
                max={600}
                step={1}
                value={prefs.customWidthMm ?? 210}
                onChange={(e) =>
                  onChangePrefs({
                    ...prefs,
                    customWidthMm: clampPaperWidthMm(e.target.value, 210),
                  })
                }
                className="w-16 px-1.5 py-0.5 rounded border border-[#D8CEB8] dark:border-[#2B2B35] bg-[#FAF9F7] dark:bg-[#131317] text-[#111113] dark:text-white font-mono text-xs"
                dir="ltr"
              />
            </label>

            {!prefs.customContinuous && (
              <label className="flex items-center gap-1 font-semibold text-[#5A5854] dark:text-[#B5B0A8]">
                <span>{copy.heightMm}:</span>
                <input
                  type="number"
                  min={60}
                  max={2000}
                  step={1}
                  value={prefs.customHeightMm ?? 297}
                  onChange={(e) =>
                    onChangePrefs({
                      ...prefs,
                      customHeightMm: clampPaperHeightMm(e.target.value, 297),
                    })
                  }
                  className="w-16 px-1.5 py-0.5 rounded border border-[#D8CEB8] dark:border-[#2B2B35] bg-[#FAF9F7] dark:bg-[#131317] text-[#111113] dark:text-white font-mono text-xs"
                  dir="ltr"
                />
              </label>
            )}

            <label className="inline-flex items-center gap-1.5 font-semibold text-[#5A5854] dark:text-[#B5B0A8] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(prefs.customContinuous)}
                onChange={(e) =>
                  onChangePrefs({
                    ...prefs,
                    customContinuous: e.target.checked,
                  })
                }
                className="accent-[#FF6B00]"
              />
              <span>{copy.continuousRoll}</span>
            </label>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span
          dir="ltr"
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-[#1D1D24] border border-[#D8CEB8] dark:border-[#2B2B35] font-mono font-bold text-[#111113] dark:text-[#F7F6F3]"
        >
          <Printer className="w-3 h-3 text-[#FF6B00]" />
          <span>
            {plan.widthMm} × {plan.heightMm ? `${plan.heightMm} mm` : copy.rollTag}
          </span>
          <span className="text-[#8D733E]">·</span>
          <span>{pageCount === 1 ? copy.pagesSingular : copy.pagesPlural}</span>
        </span>

        {rawFitScale < 0.99 && (
          <button
            type="button"
            onClick={onToggleFit}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-[#1D1D24] border border-[#D8CEB8] dark:border-[#2B2B35] font-bold text-[#4A463F] dark:text-[#C8C3B8] hover:border-[#FF6B00] cursor-pointer"
          >
            {fitToScreen ? (
              <>
                <Maximize2 className="w-3 h-3 text-[#FF6B00]" />
                <span>{copy.actualView}</span>
              </>
            ) : (
              <>
                <Minimize2 className="w-3 h-3 text-[#FF6B00]" />
                <span>{copy.fitView}</span>
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
};
