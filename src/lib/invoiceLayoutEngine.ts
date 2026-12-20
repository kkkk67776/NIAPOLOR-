import type { Language, SignedInvoiceItem } from '../types';

export type PaperPresetId =
  | 'auto'
  | 'a4_portrait'
  | 'a4_landscape'
  | 'a5_portrait'
  | 'a5_landscape'
  | 'a3_portrait'
  | 'a3_landscape'
  | 'letter_portrait'
  | 'thermal_80'
  | 'thermal_58'
  | 'thermal_110'
  | 'custom';

export type PaperOrientation = 'portrait' | 'landscape';

export type LayoutTier =
  | 'thermal_narrow'
  | 'thermal_wide'
  | 'compact'
  | 'standard'
  | 'large';

export interface PaperPresetDefinition {
  id: PaperPresetId;
  category: 'auto' | 'sheet' | 'thermal' | 'custom';
  label: Record<Language, string>;
  shortLabel: string;
  widthMm: number;
  heightMm: number | null;
  orientation: PaperOrientation;
  isContinuousRoll: boolean;
}

export interface PaperPreferences {
  presetId: PaperPresetId;
  customWidthMm?: number;
  customHeightMm?: number | null;
  customContinuous?: boolean;
  detectedContainerWidthPx?: number;
}

export interface InvoiceLayoutTopology {
  headerMode: 'stacked_centered' | 'split_compact' | 'split_wide';
  metaColumns: 1 | 2 | 4;
  partiesColumns: 1 | 2 | 3;
  itemsDisplay:
    | 'stacked_cards'
    | 'compact_3col'
    | 'table_4col'
    | 'table_5col'
    | 'table_6col';
  footerMode: 'stacked' | 'split_5_7' | 'unified_3zone';
  cryptoGridColumns: 1 | 2;
  showSideWaves: boolean;
}

export interface InvoiceLayoutMetrics {
  baseFontPx: number;
  headingFontPx: number;
  brandTitlePx: number;
  tableFontPx: number;
  smallFontPx: number;
  microStripPx: number;
  padXMm: number;
  padYMm: number;
  sectionGapPx: number;
  emblemSizePx: number;
  watermarkRingPx: number;
  watermarkEmblemPx: number;
  sealSizePx: number;
  qrSizePx: number;
  rosetteSizePx: number;
  borderRadiusPx: number;
}

export interface InvoiceLayoutPlan {
  presetId: PaperPresetId;
  label: Record<Language, string>;
  shortLabel: string;
  tier: LayoutTier;
  widthMm: number;
  heightMm: number | null;
  isContinuousRoll: boolean;
  compactVertical: boolean;
  marginMm: number;
  contentWidthMm: number;
  contentHeightMm: number | null;
  previewWidthPx: number;
  previewMinHeightPx: number | null;
  topology: InvoiceLayoutTopology;
  metrics: InvoiceLayoutMetrics;
  cssPageSizeValue: string;
}

export interface PaginatedInvoicePage {
  pageNumber: number;
  totalPages: number;
  isFirstPage: boolean;
  isLastPage: boolean;
  startIndex: number;
  items: SignedInvoiceItem[];
}

export const MM_TO_PX = 96 / 25.4; // CSS reference 96 DPI (~3.7795 px/mm)
export const PAPER_PREF_STORAGE_KEY = 'niapolor_invoice_paper_pref_v1';

export const PAPER_PRESETS: PaperPresetDefinition[] = [
  {
    id: 'auto',
    category: 'auto',
    label: {
      ar: 'تلقائي (كشف المقاس تلقائياً)',
      fr: 'Automatique (Détection adaptative)',
      en: 'Auto (Adaptive Detection)',
    },
    shortLabel: 'AUTO',
    widthMm: 210,
    heightMm: 297,
    orientation: 'portrait',
    isContinuousRoll: false,
  },
  {
    id: 'a4_portrait',
    category: 'sheet',
    label: {
      ar: 'A4 عمودي (210 × 297 مم)',
      fr: 'A4 Portrait (210 × 297 mm)',
      en: 'A4 Portrait (210 × 297 mm)',
    },
    shortLabel: 'A4',
    widthMm: 210,
    heightMm: 297,
    orientation: 'portrait',
    isContinuousRoll: false,
  },
  {
    id: 'a4_landscape',
    category: 'sheet',
    label: {
      ar: 'A4 أفقي (297 × 210 مم)',
      fr: 'A4 Paysage (297 × 210 mm)',
      en: 'A4 Landscape (297 × 210 mm)',
    },
    shortLabel: 'A4 L',
    widthMm: 297,
    heightMm: 210,
    orientation: 'landscape',
    isContinuousRoll: false,
  },
  {
    id: 'a5_portrait',
    category: 'sheet',
    label: {
      ar: 'A5 عمودي مدمج (148 × 210 مم)',
      fr: 'A5 Portrait (148 × 210 mm)',
      en: 'A5 Portrait (148 × 210 mm)',
    },
    shortLabel: 'A5',
    widthMm: 148,
    heightMm: 210,
    orientation: 'portrait',
    isContinuousRoll: false,
  },
  {
    id: 'a5_landscape',
    category: 'sheet',
    label: {
      ar: 'A5 أفقي (210 × 148 مم)',
      fr: 'A5 Paysage (210 × 148 mm)',
      en: 'A5 Landscape (210 × 148 mm)',
    },
    shortLabel: 'A5 L',
    widthMm: 210,
    heightMm: 148,
    orientation: 'landscape',
    isContinuousRoll: false,
  },
  {
    id: 'a3_portrait',
    category: 'sheet',
    label: {
      ar: 'A3 عمودي واسع (297 × 420 مم)',
      fr: 'A3 Portrait (297 × 420 mm)',
      en: 'A3 Portrait (297 × 420 mm)',
    },
    shortLabel: 'A3',
    widthMm: 297,
    heightMm: 420,
    orientation: 'portrait',
    isContinuousRoll: false,
  },
  {
    id: 'a3_landscape',
    category: 'sheet',
    label: {
      ar: 'A3 أفقي تنفيذي (420 × 297 مم)',
      fr: 'A3 Paysage (420 × 297 mm)',
      en: 'A3 Landscape (420 × 297 mm)',
    },
    shortLabel: 'A3 L',
    widthMm: 420,
    heightMm: 297,
    orientation: 'landscape',
    isContinuousRoll: false,
  },
  {
    id: 'letter_portrait',
    category: 'sheet',
    label: {
      ar: 'US Letter (215.9 × 279.4 مم)',
      fr: 'US Letter (215,9 × 279,4 mm)',
      en: 'US Letter (215.9 × 279.4 mm)',
    },
    shortLabel: 'Letter',
    widthMm: 215.9,
    heightMm: 279.4,
    orientation: 'portrait',
    isContinuousRoll: false,
  },
  {
    id: 'thermal_80',
    category: 'thermal',
    label: {
      ar: 'ورق حراري 80 مم (POS قياسي)',
      fr: 'Thermique 80 mm (Ticket POS)',
      en: 'Thermal Roll 80 mm (POS)',
    },
    shortLabel: '80mm',
    widthMm: 80,
    heightMm: null,
    orientation: 'portrait',
    isContinuousRoll: true,
  },
  {
    id: 'thermal_58',
    category: 'thermal',
    label: {
      ar: 'ورق حراري 58 مم (محمول ضيق)',
      fr: 'Thermique 58 mm (Compact)',
      en: 'Thermal Roll 58 mm (Narrow)',
    },
    shortLabel: '58mm',
    widthMm: 58,
    heightMm: null,
    orientation: 'portrait',
    isContinuousRoll: true,
  },
  {
    id: 'thermal_110',
    category: 'thermal',
    label: {
      ar: 'ورق حراري / بوليصة 110 مم',
      fr: 'Thermique / Étiquette 110 mm',
      en: 'Thermal / Waybill 110 mm',
    },
    shortLabel: '110mm',
    widthMm: 110,
    heightMm: null,
    orientation: 'portrait',
    isContinuousRoll: true,
  },
  {
    id: 'custom',
    category: 'custom',
    label: {
      ar: 'مقاس مخصص (مم)',
      fr: 'Format personnalisé (mm)',
      en: 'Custom Dimensions (mm)',
    },
    shortLabel: 'Custom',
    widthMm: 210,
    heightMm: 297,
    orientation: 'portrait',
    isContinuousRoll: false,
  },
];

export function clampPaperWidthMm(raw: unknown, fallback = 210): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(45, Math.min(600, Math.round(n * 10) / 10));
}

export function clampPaperHeightMm(raw: unknown, fallback = 297): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(60, Math.min(2000, Math.round(n * 10) / 10));
}

export function detectLayoutTier(widthMm: number): LayoutTier {
  if (widthMm < 72) return 'thermal_narrow';
  if (widthMm < 126) return 'thermal_wide';
  if (widthMm < 185) return 'compact';
  if (widthMm < 265) return 'standard';
  return 'large';
}

function resolveAutoWidthMm(detectedContainerWidthPx?: number): {
  widthMm: number;
  heightMm: number | null;
  isContinuousRoll: boolean;
} {
  if (!detectedContainerWidthPx || !Number.isFinite(detectedContainerWidthPx)) {
    return { widthMm: 210, heightMm: 297, isContinuousRoll: false };
  }
  // Translate measured container width smoothly into realistic paper width bands
  if (detectedContainerWidthPx < 300) {
    return { widthMm: 58, heightMm: null, isContinuousRoll: true };
  }
  if (detectedContainerWidthPx < 410) {
    return { widthMm: 80, heightMm: null, isContinuousRoll: true };
  }
  if (detectedContainerWidthPx < 640) {
    return { widthMm: 148, heightMm: 210, isContinuousRoll: false };
  }
  if (detectedContainerWidthPx < 980) {
    return { widthMm: 210, heightMm: 297, isContinuousRoll: false };
  }
  return { widthMm: 297, heightMm: 210, isContinuousRoll: false };
}

export function resolveInvoiceLayoutPlan(prefs?: Partial<PaperPreferences>): InvoiceLayoutPlan {
  const presetId: PaperPresetId = prefs?.presetId || 'auto';
  const preset = PAPER_PRESETS.find((p) => p.id === presetId) || PAPER_PRESETS[0];

  let widthMm = preset.widthMm;
  let heightMm = preset.heightMm;
  let isContinuousRoll = preset.isContinuousRoll;

  if (presetId === 'auto') {
    const detected = resolveAutoWidthMm(prefs?.detectedContainerWidthPx);
    widthMm = detected.widthMm;
    heightMm = detected.heightMm;
    isContinuousRoll = detected.isContinuousRoll;
  } else if (presetId === 'custom') {
    widthMm = clampPaperWidthMm(prefs?.customWidthMm, 210);
    isContinuousRoll = Boolean(prefs?.customContinuous);
    heightMm = isContinuousRoll ? null : clampPaperHeightMm(prefs?.customHeightMm, 297);
  }

  const tier = detectLayoutTier(widthMm);

  const marginMm =
    tier === 'thermal_narrow'
      ? 2
      : tier === 'thermal_wide'
      ? widthMm >= 100
        ? 4
        : 3
      : tier === 'compact'
      ? 5.5
      : tier === 'standard'
      ? 8.5
      : 11.5;

  const contentWidthMm = Math.max(40, widthMm - marginMm * 2);
  const contentHeightMm =
    heightMm !== null ? Math.max(50, heightMm - marginMm * 2) : null;
  const compactVertical = heightMm !== null && heightMm <= 165;

  const topology: InvoiceLayoutTopology =
    tier === 'thermal_narrow'
      ? {
          headerMode: 'stacked_centered',
          metaColumns: 1,
          partiesColumns: 1,
          itemsDisplay: 'stacked_cards',
          footerMode: 'stacked',
          cryptoGridColumns: 1,
          showSideWaves: false,
        }
      : tier === 'thermal_wide'
      ? {
          headerMode: widthMm >= 100 ? 'split_compact' : 'stacked_centered',
          metaColumns: 2,
          partiesColumns: widthMm >= 100 ? 2 : 1,
          itemsDisplay: 'compact_3col',
          footerMode: 'stacked',
          cryptoGridColumns: widthMm >= 100 ? 2 : 1,
          showSideWaves: widthMm >= 95,
        }
      : tier === 'compact'
      ? {
          headerMode: 'split_compact',
          metaColumns: 2,
          partiesColumns: 2,
          itemsDisplay: 'table_4col',
          footerMode: 'split_5_7',
          cryptoGridColumns: 1,
          showSideWaves: true,
        }
      : tier === 'standard'
      ? {
          headerMode: 'split_wide',
          metaColumns: 4,
          partiesColumns: 2,
          itemsDisplay: 'table_5col',
          footerMode: compactVertical ? 'unified_3zone' : 'split_5_7',
          cryptoGridColumns: 2,
          showSideWaves: true,
        }
      : {
          headerMode: 'split_wide',
          metaColumns: 4,
          partiesColumns: 3,
          itemsDisplay: 'table_6col',
          footerMode: 'unified_3zone',
          cryptoGridColumns: 2,
          showSideWaves: true,
        };

  const metrics: InvoiceLayoutMetrics =
    tier === 'thermal_narrow'
      ? {
          baseFontPx: 8.75,
          headingFontPx: 10.5,
          brandTitlePx: 13.5,
          tableFontPx: 8.5,
          smallFontPx: 7.75,
          microStripPx: 5.5,
          padXMm: 2.2,
          padYMm: 2.5,
          sectionGapPx: 7,
          emblemSizePx: 28,
          watermarkRingPx: 145,
          watermarkEmblemPx: 155,
          sealSizePx: 62,
          qrSizePx: 116,
          rosetteSizePx: 18,
          borderRadiusPx: 6,
        }
      : tier === 'thermal_wide'
      ? {
          baseFontPx: widthMm >= 100 ? 10 : 9.5,
          headingFontPx: 12,
          brandTitlePx: widthMm >= 100 ? 16 : 14.5,
          tableFontPx: widthMm >= 100 ? 9.5 : 8.8,
          smallFontPx: 8.25,
          microStripPx: 6.2,
          padXMm: widthMm >= 100 ? 4 : 3,
          padYMm: widthMm >= 100 ? 4 : 3,
          sectionGapPx: widthMm >= 100 ? 11 : 9,
          emblemSizePx: widthMm >= 100 ? 40 : 34,
          watermarkRingPx: widthMm >= 100 ? 250 : 195,
          watermarkEmblemPx: widthMm >= 100 ? 290 : 210,
          sealSizePx: widthMm >= 100 ? 78 : 68,
          qrSizePx: widthMm >= 100 ? 130 : 120,
          rosetteSizePx: 22,
          borderRadiusPx: 8,
        }
      : tier === 'compact'
      ? {
          baseFontPx: 10,
          headingFontPx: 12.5,
          brandTitlePx: 17,
          tableFontPx: 9.75,
          smallFontPx: 8.5,
          microStripPx: 6.8,
          padXMm: 5.2,
          padYMm: 4.8,
          sectionGapPx: 12,
          emblemSizePx: 44,
          watermarkRingPx: 330,
          watermarkEmblemPx: 390,
          sealSizePx: 82,
          qrSizePx: 118,
          rosetteSizePx: 26,
          borderRadiusPx: 10,
        }
      : tier === 'standard'
      ? {
          baseFontPx: compactVertical ? 10.5 : 11.5,
          headingFontPx: compactVertical ? 13 : 14,
          brandTitlePx: compactVertical ? 19 : 21,
          tableFontPx: compactVertical ? 10.2 : 11,
          smallFontPx: 9.5,
          microStripPx: 7.4,
          padXMm: 7.5,
          padYMm: compactVertical ? 4.5 : 6.5,
          sectionGapPx: compactVertical ? 11 : 16,
          emblemSizePx: compactVertical ? 46 : 54,
          watermarkRingPx: compactVertical ? 330 : 440,
          watermarkEmblemPx: compactVertical ? 380 : 540,
          sealSizePx: compactVertical ? 84 : 96,
          qrSizePx: compactVertical ? 116 : 138,
          rosetteSizePx: 32,
          borderRadiusPx: 12,
        }
      : {
          baseFontPx: widthMm >= 360 ? 13.5 : 12.25,
          headingFontPx: widthMm >= 360 ? 16 : 14.5,
          brandTitlePx: widthMm >= 360 ? 26 : 23,
          tableFontPx: widthMm >= 360 ? 12.5 : 11.5,
          smallFontPx: 10.25,
          microStripPx: 8.2,
          padXMm: 10,
          padYMm: compactVertical ? 6 : 8.5,
          sectionGapPx: compactVertical ? 14 : 20,
          emblemSizePx: widthMm >= 360 ? 64 : 58,
          watermarkRingPx: compactVertical ? 430 : 540,
          watermarkEmblemPx: compactVertical ? 540 : 720,
          sealSizePx: widthMm >= 360 ? 106 : 98,
          qrSizePx: widthMm >= 360 ? 156 : 142,
          rosetteSizePx: 38,
          borderRadiusPx: 14,
        };

  let cssPageSizeValue = `${widthMm}mm ${heightMm ?? 'auto'}`;
  if (presetId === 'auto') {
    cssPageSizeValue = 'auto';
  } else if (presetId === 'a4_portrait') {
    cssPageSizeValue = 'A4 portrait';
  } else if (presetId === 'a4_landscape') {
    cssPageSizeValue = 'A4 landscape';
  } else if (presetId === 'a5_portrait') {
    cssPageSizeValue = 'A5 portrait';
  } else if (presetId === 'a5_landscape') {
    cssPageSizeValue = 'A5 landscape';
  } else if (presetId === 'a3_portrait') {
    cssPageSizeValue = 'A3 portrait';
  } else if (presetId === 'a3_landscape') {
    cssPageSizeValue = 'A3 landscape';
  } else if (presetId === 'letter_portrait') {
    cssPageSizeValue = 'letter portrait';
  } else if (isContinuousRoll) {
    // Set tall virtual roll sheet height when printer requires explicit 2D dimension, or <width>mm auto
    cssPageSizeValue = `${widthMm}mm auto`;
  }

  const label: Record<Language, string> =
    presetId === 'custom'
      ? {
          ar: `مخصص (${widthMm} × ${heightMm ? `${heightMm} مم` : 'رول مستمر'})`,
          fr: `Personnalisé (${widthMm} × ${heightMm ? `${heightMm} mm` : 'Rouleau'})`,
          en: `Custom (${widthMm} × ${heightMm ? `${heightMm} mm` : 'Continuous Roll'})`,
        }
      : preset.label;

  return {
    presetId,
    label,
    shortLabel:
      presetId === 'custom'
        ? `${widthMm}×${heightMm ?? '∞'}`
        : presetId === 'auto'
        ? `AUTO · ${Math.round(widthMm)}mm`
        : preset.shortLabel,
    tier,
    widthMm,
    heightMm,
    isContinuousRoll,
    compactVertical,
    marginMm,
    contentWidthMm,
    contentHeightMm,
    previewWidthPx: Math.round(contentWidthMm * MM_TO_PX),
    previewMinHeightPx:
      contentHeightMm !== null ? Math.round(contentHeightMm * MM_TO_PX) : null,
    topology,
    metrics,
    cssPageSizeValue,
  };
}

function estimateItemHeightMm(
  item: SignedInvoiceItem,
  plan: InvoiceLayoutPlan
): number {
  const title =
    item.productName?.ar ||
    item.productName?.fr ||
    item.productName?.en ||
    item.productId ||
    '';
  const charsPerLine =
    plan.tier === 'compact'
      ? 24
      : plan.tier === 'standard'
      ? 36
      : 54;
  const titleLines = Math.max(1, Math.ceil(title.length / charsPerLine));
  const hasSub = Boolean(item.companyName || (plan.topology.itemsDisplay === 'table_4col' && item.sku));
  const rowBase = plan.metrics.tableFontPx * 0.264583 * 1.45;
  const rowPadMm = plan.compactVertical ? 3.2 : 4.2;
  const lineExtra = (titleLines - 1) * rowBase + (hasSub ? 3.2 : 0);
  return Math.max(7.8, rowBase + rowPadMm + lineExtra);
}

/**
 * Splits items cleanly into self-contained banknote pages when printing/exporting
 * discrete sheets (A5, A4, A3, Letter, custom fixed height). Continuous thermal
 * rolls always stay as 1 continuous banknote strip.
 */
export function paginateInvoiceItems(
  items: SignedInvoiceItem[],
  plan: InvoiceLayoutPlan,
  options?: {
    hasSellerSettlement?: boolean;
    hasAlertBanner?: boolean;
  }
): PaginatedInvoicePage[] {
  const list = Array.isArray(items) ? items : [];

  if (plan.isContinuousRoll || plan.contentHeightMm === null) {
    return [
      {
        pageNumber: 1,
        totalPages: 1,
        isFirstPage: true,
        isLastPage: true,
        startIndex: 0,
        items: list,
      },
    ];
  }

  const pageHeightMm = plan.contentHeightMm;
  const microTracksMm = 3;
  const innerPadMm = plan.metrics.padYMm * 2;
  const alertMm = options?.hasAlertBanner ? 11 : 0;

  // Overhead estimates (mm) per page zone
  const firstPageTopMm =
    (plan.tier === 'compact'
      ? 72
      : plan.tier === 'standard'
      ? plan.compactVertical
        ? 58
        : 76
      : plan.compactVertical
      ? 62
      : 74) + alertMm;

  const contPageTopMm = plan.compactVertical ? 15 : 19;
  const tableHeaderMm = 8.5;

  const baseFooterMm =
    plan.topology.footerMode === 'unified_3zone'
      ? 66
      : plan.tier === 'compact'
      ? 82
      : 90;
  const sellerExtraMm = options?.hasSellerSettlement ? 28 : 0;
  const fullFooterMm = baseFooterMm + sellerExtraMm;

  const firstPageBodyBudgetMm = Math.max(
    40,
    pageHeightMm - microTracksMm - innerPadMm - firstPageTopMm - tableHeaderMm - 6
  );
  const contPageBodyBudgetMm = Math.max(
    60,
    pageHeightMm - microTracksMm - innerPadMm - contPageTopMm - tableHeaderMm - 6
  );

  // Fast check: can all items + footer fit comfortably on Page 1?
  const allItemsHeightMm = list.reduce(
    (sum, item) => sum + estimateItemHeightMm(item, plan),
    0
  );

  if (allItemsHeightMm + fullFooterMm <= firstPageBodyBudgetMm) {
    return [
      {
        pageNumber: 1,
        totalPages: 1,
        isFirstPage: true,
        isLastPage: true,
        startIndex: 0,
        items: list,
      },
    ];
  }

  const pagesDraft: Array<{ startIndex: number; items: SignedInvoiceItem[] }> = [];
  let cursor = 0;

  while (cursor < list.length) {
    const isFirst = pagesDraft.length === 0;
    const budgetMm = isFirst ? firstPageBodyBudgetMm : contPageBodyBudgetMm;
    const batch: SignedInvoiceItem[] = [];
    let usedMm = 0;
    const startIdx = cursor;

    while (cursor < list.length) {
      const nextH = estimateItemHeightMm(list[cursor], plan);
      const remainingAfterThis = list
        .slice(cursor + 1)
        .reduce((s, it) => s + estimateItemHeightMm(it, plan), 0);

      // If this item fits AND adding more leaves room or spills cleanly:
      if (batch.length > 0 && usedMm + nextH > budgetMm) {
        break;
      }

      batch.push(list[cursor]);
      usedMm += nextH;
      cursor += 1;

      // If this was the last item, verify whether footer also fits on this page
      if (cursor === list.length && remainingAfterThis === 0) {
        if (usedMm + fullFooterMm > budgetMm && batch.length > 1) {
          // Move last item to next page along with footer so footer isn't lonely!
          batch.pop();
          cursor -= 1;
        }
        break;
      }
    }

    pagesDraft.push({ startIndex: startIdx, items: batch });
  }

  // Verify the last draft page actually has room for fullFooterMm; if not, append a dedicated seal/totals page
  const lastDraft = pagesDraft[pagesDraft.length - 1];
  const lastBudgetMm =
    pagesDraft.length === 1 ? firstPageBodyBudgetMm : contPageBodyBudgetMm;
  const lastUsedMm = lastDraft
    ? lastDraft.items.reduce((s, it) => s + estimateItemHeightMm(it, plan), 0)
    : 0;

  if (lastUsedMm + fullFooterMm > lastBudgetMm) {
    pagesDraft.push({ startIndex: list.length, items: [] });
  }

  const totalPages = pagesDraft.length;
  return pagesDraft.map((p, idx) => ({
    pageNumber: idx + 1,
    totalPages,
    isFirstPage: idx === 0,
    isLastPage: idx === totalPages - 1,
    startIndex: p.startIndex,
    items: p.items,
  }));
}

export function buildDynamicPrintPageCss(plan: InvoiceLayoutPlan): string {
  const marginRule = `${plan.marginMm}mm`;
  const sizeRule = plan.cssPageSizeValue;

  return `
@media print {
  @page {
    size: ${sizeRule};
    margin: ${marginRule};
  }

  body.niapolor-printing-invoice #niapolor-printable-invoice {
    width: ${plan.presetId === 'auto' ? '100%' : `${plan.contentWidthMm}mm`} !important;
    max-width: 100% !important;
  }

  body.niapolor-printing-invoice .niapolor-invoice-page {
    width: ${plan.presetId === 'auto' ? '100%' : `${plan.contentWidthMm}mm`} !important;
    ${
      !plan.isContinuousRoll && plan.contentHeightMm !== null
        ? `min-height: ${Math.max(40, plan.contentHeightMm - 3)}mm !important;`
        : 'min-height: 0 !important;'
    }
    break-inside: avoid !important;
    page-break-inside: avoid !important;
  }

  body.niapolor-printing-invoice .niapolor-invoice-page-break {
    break-after: page !important;
    page-break-after: always !important;
  }
}
`.trim();
}

export function loadSavedPaperPreferences(): PaperPreferences {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { presetId: 'auto' };
    }
    const raw = window.localStorage.getItem(PAPER_PREF_STORAGE_KEY);
    if (!raw) return { presetId: 'auto' };
    const parsed = JSON.parse(raw) as Partial<PaperPreferences>;
    const validIds = new Set(PAPER_PRESETS.map((p) => p.id));
    if (!parsed.presetId || !validIds.has(parsed.presetId)) {
      return { presetId: 'auto' };
    }
    return {
      presetId: parsed.presetId,
      customWidthMm: parsed.customWidthMm,
      customHeightMm: parsed.customHeightMm,
      customContinuous: parsed.customContinuous,
    };
  } catch {
    return { presetId: 'auto' };
  }
}

export function savePaperPreferences(prefs: PaperPreferences): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      PAPER_PREF_STORAGE_KEY,
      JSON.stringify({
        presetId: prefs.presetId,
        customWidthMm: prefs.customWidthMm,
        customHeightMm: prefs.customHeightMm,
        customContinuous: prefs.customContinuous,
      })
    );
  } catch {
    // Ignore storage quota / privacy mode restrictions
  }
}
