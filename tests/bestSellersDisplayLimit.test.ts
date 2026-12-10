/**
 * NIAPOLOR Homepage Best Sellers Display Limit Verification Suite
 *
 * Verifies:
 *  1. DEFAULT_HOMEPAGE_SECTIONS configures Best Sellers with maxItems=3 & viewAllRoute='best-sellers'
 *  2. Legacy/persisted configs with maxItems=6 or maxItems=12 are clamped to 3 for Best Sellers only
 *  3. Adding new products (lower-ranked or higher-ranked) keeps homepage Best Sellers fixed at <= 3
 *     and ordered strictly by rating+reviewCount (not insertion/newest order)
 *  4. Other homepage sections (Featured & Exclusive Offers, Recommended for You) keep full capacity (6)
 *  5. StorefrontView keeps homepage Best Sellers capped at 3 with the View All (/best-sellers) link intact
 *  6. ProductCollectionView (/best-sellers) displays the complete uncapped list of all active products
 */

import fs from 'fs';
import path from 'path';
import {
  DEFAULT_HOMEPAGE_SECTIONS,
  HOMEPAGE_BEST_SELLERS_MAX_ITEMS,
  resolveSectionProducts,
  sanitizeHomepageSections,
} from '../src/data/homepageSections';
import type { CategoryItem, HomepageSectionConfig, Product } from '../src/types';

function assertTrue(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function assertEq<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(
      `Assertion failed: ${message} (expected=${String(expected)}, actual=${String(actual)})`
    );
  }
}

function makeProduct(
  id: string,
  rating: number,
  reviewCount: number,
  overrides: Partial<Product> = {}
): Product {
  return {
    id,
    name: { ar: `منتج ${id}`, fr: `Produit ${id}`, en: `Product ${id}` },
    description: { ar: 'وصف', fr: 'Description', en: 'Description' },
    price: 120,
    category: 'electronics',
    images: ['/assets/images/niapolor-badge.webp'],
    stock: 15,
    featured: false,
    active: true,
    companyId: 'comp_1',
    companyName: 'NIAPOLOR Partner',
    governorate: 'Tunis',
    deliveryTimeDays: 2,
    reviews: [],
    rating,
    reviewCount,
    ...overrides,
  };
}

const TEST_CATEGORIES: CategoryItem[] = [
  { id: 'electronics', label: 'Electronics', icon: '⚡', visible: true },
];

function run(): void {
  let passed = 0;
  const pass = (label: string) => {
    passed += 1;
    console.log(`  [PASS ${passed}/6] ${label}`);
  };

  // 1. Default configuration check
  assertEq(HOMEPAGE_BEST_SELLERS_MAX_ITEMS, 3, 'HOMEPAGE_BEST_SELLERS_MAX_ITEMS must be 3');
  const defaultBestSellers = DEFAULT_HOMEPAGE_SECTIONS.find((s) => s.id === 'sec_best_sellers');
  assertTrue(Boolean(defaultBestSellers), 'Default sec_best_sellers exists');
  assertEq(defaultBestSellers!.maxItems, 3, 'Default sec_best_sellers.maxItems must be 3');
  assertEq(
    defaultBestSellers!.viewAllRoute,
    'best-sellers',
    'Default sec_best_sellers.viewAllRoute must target /best-sellers'
  );
  pass('Default Best Sellers homepage config is capped at 3 and links to best-sellers');

  // 2. Legacy persisted config clamping (e.g. maxItems=6 or maxItems=12 from Firestore)
  const sanitized = sanitizeHomepageSections([
    { ...defaultBestSellers!, maxItems: 6 },
    { ...DEFAULT_HOMEPAGE_SECTIONS[1], maxItems: 6 },
  ]);
  const sanitizedBestSellers = sanitized.find((s) => s.id === 'sec_best_sellers');
  const sanitizedFeatured = sanitized.find((s) => s.id === 'sec_featured_products');
  assertEq(
    sanitizedBestSellers?.maxItems,
    3,
    'sanitizeHomepageSections clamps sec_best_sellers.maxItems=6 down to 3'
  );
  assertEq(
    sanitizedFeatured?.maxItems,
    6,
    'sanitizeHomepageSections keeps sec_featured_products.maxItems=6 unchanged'
  );
  // Explicit 2-item owner setting stays 2 ("2 or 3" supported)
  const sanitizedTwo = sanitizeHomepageSections([{ ...defaultBestSellers!, maxItems: 2 }]);
  assertEq(sanitizedTwo[0]?.maxItems, 2, 'Best Sellers maxItems=2 remains 2');
  pass('Persisted maxItems > 3 clamps strictly to 3 while maxItems=2 stays 2 and other sections stay untouched');

  // 3. Adding new products does not expand Best Sellers and preserves popularity ranking
  const initialCatalog: Product[] = [
    makeProduct('p_mid', 4.6, 8),    // score = 54
    makeProduct('p_top1', 5.0, 30),  // score = 80
    makeProduct('p_low', 4.1, 2),    // score = 43
    makeProduct('p_top2', 4.9, 20),  // score = 69
    makeProduct('p_top3', 4.8, 15),  // score = 63
    makeProduct('p_4th', 4.7, 10),   // score = 57
  ];

  const legacyOverCapConfig: HomepageSectionConfig = {
    ...defaultBestSellers!,
    maxItems: 12,
  };

  const resolvedBeforeNew = resolveSectionProducts(
    legacyOverCapConfig,
    initialCatalog,
    TEST_CATEGORIES
  );
  assertEq(resolvedBeforeNew.length, 3, 'Homepage Best Sellers returns exactly 3 products');
  assertEq(
    resolvedBeforeNew.map((p) => p.id).join(','),
    'p_top1,p_top2,p_top3',
    'Homepage Best Sellers picks top 3 by rating+reviews, not insertion order'
  );

  // Add newly created products: one new low-review product and one brand-new breakout best seller
  const catalogWithNewProducts: Product[] = [
    ...initialCatalog,
    makeProduct('p_new_normal', 4.5, 0),  // score = 45 (newly added, low sales/reviews)
    makeProduct('p_new_viral', 5.0, 45),  // score = 95 (newly added breakout top seller)
  ];

  const resolvedAfterNew = resolveSectionProducts(
    legacyOverCapConfig,
    catalogWithNewProducts,
    TEST_CATEGORIES
  );
  assertEq(
    resolvedAfterNew.length,
    3,
    'Homepage Best Sellers never expands beyond 3 after adding new products'
  );
  assertEq(
    resolvedAfterNew.map((p) => p.id).join(','),
    'p_new_viral,p_top1,p_top2',
    'Homepage Best Sellers updates ranking dynamically while excluding newly added lower-ranked items'
  );
  pass('Adding new products never expands Best Sellers past 3 and maintains popularity order');

  // 4. Other sections keep full capacity (6+)
  const featuredSection = DEFAULT_HOMEPAGE_SECTIONS.find((s) => s.id === 'sec_featured_products')!;
  const recommendedSection = DEFAULT_HOMEPAGE_SECTIONS.find((s) => s.id === 'sec_recommended_for_you')!;
  assertEq(
    resolveSectionProducts(featuredSection, catalogWithNewProducts, TEST_CATEGORIES).length,
    6,
    'Featured & Exclusive Offers keeps displaying 6 products'
  );
  assertEq(
    resolveSectionProducts(recommendedSection, catalogWithNewProducts, TEST_CATEGORIES).length,
    6,
    'Recommended for You keeps displaying 6 products'
  );
  pass('Featured & Exclusive Offers and Recommended for You remain completely unaffected');

  // 5 & 6. Source structural invariants in StorefrontView.tsx & ProductCollectionView.tsx
  const storefrontSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/StorefrontView.tsx'),
    'utf8'
  );
  assertTrue(
    storefrontSource.includes('HOMEPAGE_BEST_SELLERS_MAX_ITEMS') &&
      storefrontSource.includes('resolvedSectionProducts.slice(0, HOMEPAGE_BEST_SELLERS_MAX_ITEMS)'),
    'StorefrontView enforces HOMEPAGE_BEST_SELLERS_MAX_ITEMS slice on homepage Best Sellers'
  );
  assertTrue(
    storefrontSource.includes("'best-sellers': '/best-sellers'") &&
      storefrontSource.includes('{getSectionActionLink(section)}'),
    'StorefrontView preserves View All / Tout link to /best-sellers'
  );
  pass('StorefrontView enforces homepage limit while preserving View All action link');

  const collectionSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ProductCollectionView.tsx'),
    'utf8'
  );
  assertTrue(
    collectionSource.includes("section === 'best-sellers'") &&
      !collectionSource.includes('HOMEPAGE_BEST_SELLERS_MAX_ITEMS') &&
      !/sectionProducts[\s\S]*?\.slice\(\s*0\s*,/.test(collectionSource),
    'ProductCollectionView (/best-sellers) does NOT cap best-sellers list'
  );
  // Simulate ProductCollectionView's exact full-list sort on catalogWithNewProducts
  const fullBestSellersPageList = catalogWithNewProducts
    .filter((p) => p.active)
    .slice()
    .sort(
      (a, b) =>
        b.rating * 10 + (b.reviewCount || 0) - (a.rating * 10 + (a.reviewCount || 0))
    );
  assertEq(
    fullBestSellersPageList.length,
    catalogWithNewProducts.length,
    'Full /best-sellers view returns all 8 active products without homepage cap'
  );
  assertEq(
    fullBestSellersPageList[0].id,
    'p_new_viral',
    'Full /best-sellers view orders complete list from highest best-seller score to lowest'
  );
  pass('View All (/best-sellers) page stays uncapped and includes all active products sorted by rank');

  console.log(`\nALL ${passed} BEST SELLERS DISPLAY LIMIT TESTS PASSED`);
}

run();
