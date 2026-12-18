import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BanknoteInvoiceDocument } from '../src/components/invoices/BanknoteInvoiceDocument';
import {
  buildDynamicPrintPageCss,
  clampPaperHeightMm,
  clampPaperWidthMm,
  detectLayoutTier,
  paginateInvoiceItems,
  resolveInvoiceLayoutPlan,
} from '../src/lib/invoiceLayoutEngine';
import type { AuthorizedInvoiceBundle, SignedInvoiceItem, SignedInvoiceRecord } from '../src/types';

function makeItems(count: number, longTitle = false): SignedInvoiceItem[] {
  return Array.from({ length: count }, (_, idx) => {
    const i = idx + 1;
    const baseName = longTitle
      ? `آلة دهان احترافية متعددة الاستخدامات موديل صناعي رقم ${i} مع ملحقات التبخير والضغط العالي`
      : `منتج ديكور نيابولور رقم ${i}`;
    return {
      productId: `PROD-${i}`,
      sku: `SKU-${1000 + i}`,
      productName: {
        ar: baseName,
        fr: `Article NIAPOLOR #${i}`,
        en: `NIAPOLOR Item #${i}`,
      },
      quantity: (i % 3) + 1,
      unitPrice: 120.5,
      unitPriceMillimes: 120500,
      totalPrice: ((i % 3) + 1) * 120.5,
      totalPriceMillimes: ((i % 3) + 1) * 120500,
      vendorId: `V-${(i % 2) + 1}`,
      vendorName: `Partner ${(i % 2) + 1}`,
      companyName: `شركة الشريك ${(i % 2) + 1}`,
    };
  });
}

function runTests() {
  // 1. Auto-detection tier thresholds across container widths
  const autoNarrow = resolveInvoiceLayoutPlan({ presetId: 'auto', detectedContainerWidthPx: 260 });
  assert.equal(autoNarrow.widthMm, 58);
  assert.equal(autoNarrow.tier, 'thermal_narrow');
  assert.equal(autoNarrow.isContinuousRoll, true);

  const autoPos80 = resolveInvoiceLayoutPlan({ presetId: 'auto', detectedContainerWidthPx: 360 });
  assert.equal(autoPos80.widthMm, 80);
  assert.equal(autoPos80.tier, 'thermal_wide');

  const autoA5 = resolveInvoiceLayoutPlan({ presetId: 'auto', detectedContainerWidthPx: 520 });
  assert.equal(autoA5.widthMm, 148);
  assert.equal(autoA5.tier, 'compact');

  const autoA4 = resolveInvoiceLayoutPlan({ presetId: 'auto', detectedContainerWidthPx: 820 });
  assert.equal(autoA4.widthMm, 210);
  assert.equal(autoA4.tier, 'standard');

  const autoWide = resolveInvoiceLayoutPlan({ presetId: 'auto', detectedContainerWidthPx: 1200 });
  assert.equal(autoWide.widthMm, 297);
  assert.equal(autoWide.tier, 'large');

  // 2. Structural topology assertions (reflow rather than naive scaling)
  const p58 = resolveInvoiceLayoutPlan({ presetId: 'thermal_58' });
  assert.equal(p58.topology.headerMode, 'stacked_centered');
  assert.equal(p58.topology.metaColumns, 1);
  assert.equal(p58.topology.partiesColumns, 1);
  assert.equal(p58.topology.itemsDisplay, 'stacked_cards');
  assert.equal(p58.topology.footerMode, 'stacked');
  assert.equal(p58.topology.showSideWaves, false);
  assert.ok(p58.metrics.qrSizePx >= 112, 'QR on 58mm roll must remain large and scannable (>=112px)');

  const p80 = resolveInvoiceLayoutPlan({ presetId: 'thermal_80' });
  assert.equal(p80.topology.itemsDisplay, 'compact_3col');
  assert.equal(p80.topology.showSideWaves, false);
  assert.equal(p80.isContinuousRoll, true);
  assert.ok(p80.metrics.qrSizePx >= 120);

  const p110 = resolveInvoiceLayoutPlan({ presetId: 'thermal_110' });
  assert.equal(p110.topology.headerMode, 'split_compact');
  assert.equal(p110.topology.partiesColumns, 2);
  assert.equal(p110.topology.showSideWaves, true);
  assert.ok(p110.metrics.qrSizePx >= 128);

  const pA5P = resolveInvoiceLayoutPlan({ presetId: 'a5_portrait' });
  assert.equal(pA5P.tier, 'compact');
  assert.equal(pA5P.topology.itemsDisplay, 'table_4col');
  assert.equal(pA5P.marginMm, 5.5);
  assert.ok(pA5P.metrics.qrSizePx >= 116);

  const pA5L = resolveInvoiceLayoutPlan({ presetId: 'a5_landscape' });
  assert.equal(pA5L.compactVertical, true);
  assert.equal(pA5L.topology.footerMode, 'unified_3zone');

  const pA4P = resolveInvoiceLayoutPlan({ presetId: 'a4_portrait' });
  assert.equal(pA4P.topology.itemsDisplay, 'table_5col');
  assert.equal(pA4P.topology.footerMode, 'split_5_7');
  assert.ok(pA4P.metrics.qrSizePx >= 134);

  const pA3P = resolveInvoiceLayoutPlan({ presetId: 'a3_portrait' });
  const pA3L = resolveInvoiceLayoutPlan({ presetId: 'a3_landscape' });
  assert.equal(pA3P.topology.partiesColumns, 3);
  assert.equal(pA3P.topology.itemsDisplay, 'table_6col');
  assert.equal(pA3L.topology.partiesColumns, 3);
  assert.equal(pA3L.topology.itemsDisplay, 'table_6col');
  assert.equal(pA3L.topology.footerMode, 'unified_3zone');
  assert.ok(pA3L.metrics.qrSizePx >= 150);

  // 3. Custom clamping & continuous toggle
  assert.equal(clampPaperWidthMm(10), 45);
  assert.equal(clampPaperWidthMm(999), 600);
  assert.equal(clampPaperHeightMm(20), 60);
  assert.equal(clampPaperHeightMm(5000), 2000);
  assert.equal(detectLayoutTier(68), 'thermal_narrow');

  const customRoll = resolveInvoiceLayoutPlan({
    presetId: 'custom',
    customWidthMm: 95,
    customHeightMm: 200,
    customContinuous: true,
  });
  assert.equal(customRoll.widthMm, 95);
  assert.equal(customRoll.heightMm, null);
  assert.equal(customRoll.isContinuousRoll, true);
  assert.equal(customRoll.cssPageSizeValue, '95mm auto');

  // 4. Pagination invariants across sizes
  const smallOrder = makeItems(2);
  const a4Short = paginateInvoiceItems(smallOrder, pA4P);
  assert.equal(a4Short.length, 1);
  assert.equal(a4Short[0].isFirstPage, true);
  assert.equal(a4Short[0].isLastPage, true);
  assert.equal(a4Short[0].items.length, 2);

  const manyItems = makeItems(20, true);
  const a4Long = paginateInvoiceItems(manyItems, pA4P);
  assert.ok(a4Long.length >= 2, '20 long items on A4 should paginate across >=2 pages');
  const flattenedA4 = a4Long.flatMap((p) => p.items);
  assert.equal(flattenedA4.length, 20, 'Pagination must preserve every item without loss/dup');
  assert.deepEqual(
    flattenedA4.map((it) => it.productId),
    manyItems.map((it) => it.productId)
  );
  a4Long.forEach((p, idx) => {
    assert.equal(p.pageNumber, idx + 1);
    assert.equal(p.totalPages, a4Long.length);
    assert.equal(p.isFirstPage, idx === 0);
    assert.equal(p.isLastPage, idx === a4Long.length - 1);
  });

  // 6 items fits on A3 portrait (1 page) whereas A5 portrait splits across >= 2 pages
  const sixItems = makeItems(6, true);
  const a5Six = paginateInvoiceItems(sixItems, pA5P, { hasSellerSettlement: true });
  const a3Six = paginateInvoiceItems(sixItems, pA3P, { hasSellerSettlement: true });
  assert.ok(a5Six.length >= 2, '6 long items + seller settlement should paginate on compact A5');
  assert.equal(a3Six.length, 1, '6 items + seller settlement should fit cleanly on 1 A3 page');

  // Continuous 80mm thermal roll NEVER paginates even with 25 items
  const rollItems = makeItems(25);
  const rollPages = paginateInvoiceItems(rollItems, p80);
  assert.equal(rollPages.length, 1);
  assert.equal(rollPages[0].items.length, 25);

  // 5. Dynamic @page CSS checks
  const cssA5 = buildDynamicPrintPageCss(pA5P);
  assert.match(cssA5, /size:\s*A5 portrait;/);
  assert.match(cssA5, /margin:\s*5\.5mm;/);

  const css58 = buildDynamicPrintPageCss(p58);
  assert.match(css58, /size:\s*58mm auto;/);
  assert.match(css58, /margin:\s*2mm;/);

  const cssA3L = buildDynamicPrintPageCss(pA3L);
  assert.match(cssA3L, /size:\s*A3 landscape;/);
  assert.match(cssA3L, /margin:\s*11\.5mm;/);

  const cssAuto = buildDynamicPrintPageCss(autoA4);
  assert.match(cssAuto, /size:\s*auto;/);

  // 6. Rendered DOM check: QR section simplified (no technical crypto hashes/keys on PDF face),
  // required verifiable badge + serial + official portal link present across paper tiers & languages
  const mockRecord: SignedInvoiceRecord = {
    id: 'REC-TEST-1',
    invoiceNumber: 'INV-2026-000123',
    serialNumber: 'NP-2026-000123',
    orderId: 'ORD-1',
    trackingNumber: 'NP-TN-000123',
    version: 1,
    isActive: true,
    previousVersionHash: null,
    payloadHash: 'a3f89012bcde44556677889900112233445566778899aabbccddeeff11223344',
    signature: 'ED25519SIGMOCK99887766554433221100AABBCCDDEEFF',
    signatureAlgorithm: 'Ed25519',
    keyId: 'key-prod-v1',
    publicKeyFingerprint: 'FP-TEST-123456',
    trustLevel: 'ephemeral_preview',
    signerModeLabel: 'Test Signer',
    reason: 'order_confirmed',
    actor: 'system',
    supersededByInvoiceNumber: undefined,
    payload: {
      schemaVersion: '1.0',
      invoiceNumber: 'INV-2026-000123',
      serialNumber: 'NP-2026-000123',
      orderId: 'ORD-1',
      trackingNumber: 'NP-TN-000123',
      version: 1,
      issuedAt: '2026-12-16T00:00:00.000Z',
      previousVersionHash: null,
      currency: 'TND',
      documentKind: 'confirmed_invoice',
      orderStatus: 'confirmed',
      paymentStatus: 'Paid',
      paymentMethod: 'konnect',
      isPaid: true,
      carrierName: 'Aramex',
      customerBindingHash: 'CUST-HASH-TEST',
      items: makeItems(3),
      subtotal: 361.5,
      subtotalMillimes: 361500,
      discount: 0,
      discountMillimes: 0,
      taxAmount: 0,
      taxAmountMillimes: 0,
      shippingFee: 7,
      shippingFeeMillimes: 7000,
      totalAmount: 368.5,
      totalAmountMillimes: 368500,
      amountDue: 0,
      amountDueMillimes: 0,
      issuerMeta: {
        platformName: 'NIAPOLOR',
        domain: 'niapolor.pages.dev',
        legalEntity: 'NIAPOLOR Distribution Tunisie',
      },
      sellerEntities: [{ vendorId: 'V-1', vendorName: 'Partner 1' }],
    },
  };

  const mockBundle: AuthorizedInvoiceBundle = {
    activeInvoice: mockRecord,
    versions: [mockRecord],
    verificationUrlPath: '/verify-invoice/INV-2026-000123?h=a3f89012bcde4455',
    auditEvents: [],
    customerDisplay: {
      customerName: 'Amine Test',
      customerPhone: '+216 20 000 000',
      governorate: 'Tunis',
      street: '10 Avenue Habib Bourguiba',
      piiMasked: false,
    },
  };

  for (const [planToTest, lang, expectedPhrase, paidLabel] of [
    [p58, 'ar', 'وثيقة أصلية قابلة للتحقق', 'المبلغ المدفوع'],
    [pA5P, 'fr', 'Document original vérifiable', 'Montant payé'],
    [pA4P, 'ar', 'وثيقة أصلية قابلة للتحقق', 'المبلغ المدفوع'],
    [pA3L, 'en', 'Verifiable Authentic Document', 'Amount Paid'],
  ] as const) {
    const html = renderToStaticMarkup(
      React.createElement(BanknoteInvoiceDocument, {
        bundle: mockBundle,
        record: mockRecord,
        language: lang,
        layoutPlan: planToTest,
      })
    );
    assert.ok(html.includes(expectedPhrase), `Missing verifiable label for ${planToTest.presetId}`);
    assert.ok(html.includes(paidLabel), `Missing paid amount label for ${planToTest.presetId}`);
    assert.ok(html.includes('/assets/images/niapolor-emblem.png'), 'Must use transparent PNG NIAPOLOR logo');
    assert.ok(html.includes('bg-transparent'), 'Logo & watermark must remain transparent on paper');
    assert.ok(html.includes('NP-2026-000123'), 'Official serial number must appear');
    assert.ok(html.includes('/verify-invoice/INV-2026-000123'), 'Official verify URL href must appear on QR');
    assert.ok(!html.includes('Lien officiel de vérification'), 'Verbose QR side text must be removed');
    assert.ok(!html.includes('Scannez le code QR'), 'Verbose QR side hint must be removed');
    assert.ok(!html.includes('امسح رمز QR'), 'Verbose Arabic QR side hint must be removed');
    assert.ok(html.includes('SKU-1001'), 'Product SKU must appear');
    assert.ok(!html.includes('SHA-256'), 'Must NOT display SHA-256 technical label on PDF');
    assert.ok(!html.includes('key-prod-v1'), 'Must NOT display internal keyId on PDF');
    assert.ok(!html.includes('FP-TEST-123456'), 'Must NOT display publicKeyFingerprint on PDF');
    assert.ok(!html.includes('ED25519SIGMOCK'), 'Must NOT display raw signature string on PDF');
    assert.ok(!html.includes('ephemeral_preview'), 'Must NOT display internal trustLevel on PDF');
    assert.ok(!html.includes('A3F89012BCDE'), 'Must NOT display payloadHash digest');
    assert.ok(!html.includes('#FDFCF8'), 'Must NOT use ornate banknote parchment background');
    assert.ok(!html.includes('#8D733E'), 'Must NOT use ornate banknote gold borders');
  }

  // Verify partial/COD unpaid financial balance math consistency (paid = 168.5, remaining = 200)
  const codRecord: SignedInvoiceRecord = {
    ...mockRecord,
    payload: {
      ...mockRecord.payload,
      isPaid: false,
      paymentMethod: 'cod',
      paymentStatus: 'Cash on Delivery',
      amountDue: 200,
      amountDueMillimes: 200000,
    },
  };
  const codHtml = renderToStaticMarkup(
    React.createElement(BanknoteInvoiceDocument, {
      bundle: { ...mockBundle, activeInvoice: codRecord, versions: [codRecord] },
      record: codRecord,
      language: 'en',
      layoutPlan: pA4P,
    })
  );
  assert.ok(codHtml.includes('168.500'), 'COD partial paid amount must be computed consistently');
  assert.ok(codHtml.includes('200.000'), 'COD remaining due amount must appear consistently');

  console.log('ALL_ADAPTIVE_INVOICE_LAYOUT_TESTS_PASSED');
}

runTests();
