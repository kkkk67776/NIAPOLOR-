/**
 * Offline Regression Suite: Citizen Seller Brokerage, Privacy Isolation & Tunisian Location Picker
 * Uses isolated temp directory in os.tmpdir() — ZERO production database writes, ZERO network calls.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Product } from '../src/types/index';
import {
  getDelegationsForGovernorate,
  isValidDelegationForGovernorate,
  isValidGovernorate,
  normalizeTunisianPhone,
  TUNISIAN_GOVERNORATES,
} from '../src/data/governorates';
import { createSafeBackup, type StorageLike } from '../src/lib/safeBackup';

function assertEq<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`Assertion failed: ${message} (expected=${String(expected)}, actual=${String(actual)})`);
  }
}

function assertTrue(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function runTests(): Promise<void> {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'niapolor-brokerage-test-'));

  // Force isolated local temp disk and disable all external cloud drivers before engine imports
  process.env.DATA_DIR = tempDir;
  delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  delete process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
  delete process.env.FIREBASE_CLIENT_EMAIL;
  delete process.env.FIREBASE_PRIVATE_KEY;
  delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  process.env.ECHOX_SECURITY_HMAC_SECRET = 'test_local_hmac_secret_for_citizen_brokerage_suite_only';

  const originalFetch = globalThis.fetch;
  (globalThis as unknown as { fetch: unknown }).fetch = () => {
    throw new Error('NETWORK VIOLATION: globalThis.fetch must not be called in offline brokerage tests.');
  };

  try {
    const storeEngine = await import('../server/storeEngine');
    const paymentEngine = await import('../server/paymentEngine');
    storeEngine.initStorePaymentBridge();

    let passed = 0;
    const testCase = async (name: string, fn: () => Promise<void> | void) => {
      await fn();
      passed += 1;
      console.log(`PASS: ${name}`);
    };

    // 1. All 24 Tunisian governorates + delegations helpers
    await testCase('1. Tunisian governorates & delegations catalog integrity', () => {
      assertEq(TUNISIAN_GOVERNORATES.length, 24, 'All 24 Tunisian governorates present');
      assertTrue(isValidGovernorate('nabeul'), 'nabeul governorate valid');
      const nabeulDels = getDelegationsForGovernorate('nabeul');
      assertTrue(nabeulDels.length > 5, 'Nabeul has multiple delegations');
      assertTrue(isValidDelegationForGovernorate('nabeul', nabeulDels[0]), 'First Nabeul delegation valid');
      assertTrue(!isValidDelegationForGovernorate('nabeul', 'معتمدية غير موجودة'), 'Invalid delegation rejected');

      const ph = normalizeTunisianPhone('+216 21 511 162');
      assertTrue(ph.valid, 'Tunisian phone valid');
      assertEq(ph.normalized, '+216 21 511 162', 'Phone normalized consistently');
      assertTrue(!normalizeTunisianPhone('1234').valid, 'Short phone rejected');
    });

    const baseCitizenProduct: Product = {
      id: 'prod_citizen_test_1',
      name: { ar: 'ضاغط هواء مستعمل 50 لتر', fr: 'Compresseur 50L occasion', en: 'Used Air Compressor 50L' },
      description: {
        ar: 'حالة ممتازة، استعمال منزلي خفيف، يمكن معاينته في نابل.',
        fr: 'Excellent état, peu utilisé.',
        en: 'Excellent condition, light use.',
      },
      category: 'power_tools',
      price: 420,
      originalPrice: 650,
      stock: 1,
      companyId: 'niapolor_citizen_mediation',
      companyName: 'وساطة NIAPOLOR الموثوقة',
      governorate: 'nabeul',
      delegation: getDelegationsForGovernorate('nabeul')[0],
      images: ['/assets/images/niapolor-badge.webp'],
      featured: false,
      active: true,
      deliveryTimeDays: 3,
      rating: 5,
      reviewCount: 0,
      reviews: [],
      sellerType: 'citizen',
      condition: 'used',
      priceNegotiable: true,
      availabilityStatus: 'needs_confirmation',
      inventoryLocation: 'original_seller',
      requiresSellerConfirmation: true,
      sellerConfirmedQuantity: 1,
      deliveryInfo: {
        deliveryAvailable: true,
        directPickupAvailable: true,
        governorate: 'nabeul',
        delegation: getDelegationsForGovernorate('nabeul')[0],
        deliveryCost: 15,
        preparationTimeDays: 3,
        deliveryHandledBy: 'seller_coordinated',
      },
      privateSellerInfo: {
        sellerName: 'المواطن التونسي المختفي للاختبار',
        sellerPhone: '21511162',
        governorate: 'nabeul',
        delegation: getDelegationsForGovernorate('nabeul')[0],
        approximateAddress: 'حي السعادة نابل قرب السوق الأسبوعي',
        approvedForListing: false,
        registeredAt: '2026-12-10',
        lastAvailabilityConfirmedAt: '2026-12-10',
      },
    };

    const legacyCompanyProduct: Product = {
      id: 'prod_company_legacy_1',
      name: { ar: 'مثقاب شركة احترافي', fr: 'Perceuse Pro Société', en: 'Pro Company Drill' },
      description: { ar: 'مثقاب أصلي مع ضمان سنة.', fr: 'Garantie 1 an.', en: '1 year warranty.' },
      category: 'power_tools',
      price: 310,
      originalPrice: 360,
      stock: 12,
      companyId: 'comp_test_1',
      companyName: 'Tunisia Tools SARL',
      governorate: 'tunis',
      images: ['/assets/images/niapolor-badge.webp'],
      featured: true,
      active: true,
      deliveryTimeDays: 2,
      rating: 4.9,
      reviewCount: 4,
      reviews: [],
      specs: [{ key: { ar: 'الجهد', fr: 'Tension', en: 'Voltage' }, value: { ar: '20V', fr: '20V', en: '20V' } }],
    };

    // 2. Reject invalid citizen seller submissions
    await testCase('2. Reject citizen product missing required private seller info', async () => {
      const badPhoneRes = await storeEngine.updateAdminStoreState({
        products: [
          {
            ...baseCitizenProduct,
            privateSellerInfo: { ...baseCitizenProduct.privateSellerInfo!, sellerPhone: '999' },
          },
        ],
      });
      assertEq(badPhoneRes.ok, false, 'Invalid citizen phone rejected');

      const badDelRes = await storeEngine.updateAdminStoreState({
        products: [
          {
            ...baseCitizenProduct,
            privateSellerInfo: { ...baseCitizenProduct.privateSellerInfo!, delegation: 'معتمدية_خاطئة' },
          },
        ],
      });
      assertEq(badDelRes.ok, false, 'Mismatched citizen delegation rejected');
    });

    // 3. Save unapproved citizen product + legacy company product -> unapproved hidden from public
    await testCase('3. Unapproved citizen product kept admin-only while legacy product preserved', async () => {
      const saveRes = await storeEngine.updateAdminStoreState({
        products: [baseCitizenProduct, legacyCompanyProduct],
      });
      assertTrue(saveRes.ok, `Save failed: ${saveRes.error}`);

      const adminState = storeEngine.getAdminStoreState();
      assertEq(adminState.products.length, 2, 'Admin sees both citizen & company products');
      const adminCitizen = adminState.products.find((p) => p.id === 'prod_citizen_test_1')!;
      assertEq(adminCitizen.active, false, 'Server forces active=false when citizen has not consented');
      assertEq(adminCitizen.inventoryLocation, 'original_seller', 'Citizen stays marked as original_seller inventory');
      assertEq(adminCitizen.privateSellerInfo?.sellerPhone, '+216 21 511 162', 'Admin sees normalized seller phone');

      const publicState = storeEngine.getPublicStoreState();
      assertEq(publicState.products.length, 1, 'Public store hides unapproved citizen product');
      assertEq(publicState.products[0].id, 'prod_company_legacy_1', 'Legacy company product remains public');
      assertEq(publicState.products[0].specs?.[0]?.value.ar, '20V', 'Legacy specs preserved');
    });

    // 4. Approve citizen product & verify public privacy isolation even if companyName had personal name
    await testCase('4. Approved citizen product appears in public catalog strictly stripped of privateSellerInfo', async () => {
      const approvedProduct: Product = {
        ...baseCitizenProduct,
        active: true,
        // Deliberately inject seller name into companyName to verify sanitization guard!
        companyName: baseCitizenProduct.privateSellerInfo!.sellerName,
        privateSellerInfo: {
          ...baseCitizenProduct.privateSellerInfo!,
          approvedForListing: true,
        },
      };

      const saveRes = await storeEngine.updateAdminStoreState({
        products: [approvedProduct, legacyCompanyProduct],
      });
      assertTrue(saveRes.ok, `Approved save failed: ${saveRes.error}`);

      await paymentEngine.syncCatalogSnapshot(saveRes.state.products, { replaceAll: true });

      const publicState = storeEngine.getPublicStoreState();
      assertEq(publicState.products.length, 2, 'Approved citizen product now in public catalog');
      const pubCitizen = publicState.products.find((p) => p.id === 'prod_citizen_test_1')!;
      assertEq((pubCitizen as unknown as Record<string, unknown>).privateSellerInfo, undefined, 'privateSellerInfo MUST be stripped publicly');
      assertEq(pubCitizen.companyName, 'وساطة NIAPOLOR الموثوقة', 'Citizen personal name sanitized from public companyName');
      assertEq(pubCitizen.condition, 'used', 'Public condition preserved');
      assertEq(pubCitizen.priceNegotiable, true, 'Public priceNegotiable preserved');
      assertEq(pubCitizen.inventoryLocation, 'original_seller', 'Inventory location preserved');
    });

    // 5. Buyer checkout links privateSellerSnapshot for Admin ONLY & never leaks to buyer/tracking
    let createdOrderId = '';
    let createdTrackingNumber = '';
    let createdTrackingToken = '';
    await testCase('5. Checkout links privateSellerSnapshot strictly to Admin orders & strips buyer responses', async () => {
      const nabeulDel = getDelegationsForGovernorate('nabeul')[0];
      const checkoutRes = await paymentEngine.processServerCheckout({
        customerName: 'مشتري الاختبار',
        customerPhone: '55123456',
        shippingAddress: {
          id: 'addr_test_1',
          fullName: 'مشتري الاختبار',
          phone: '55123456',
          governorate: 'nabeul',
          delegation: nabeulDel,
          city: nabeulDel,
          street: 'شارع الحبيب بورقيبة عمارة 12',
          isDefault: true,
        },
        items: [
          {
            productId: 'prod_citizen_test_1',
            productName: { ar: 'ضاغط هواء مستعمل 50 لتر', fr: 'Compresseur 50L', en: 'Compressor 50L' },
            quantity: 1,
          },
        ],
        paymentMethod: 'cod',
      });
      assertTrue(checkoutRes.ok, `Checkout failed: ${checkoutRes.error}`);
      const buyerOrder = checkoutRes.order!;
      createdOrderId = buyerOrder.id;
      createdTrackingNumber = buyerOrder.trackingNumber;
      createdTrackingToken = checkoutRes.trackingToken!;

      // Buyer checkout response must NEVER expose seller PII
      assertEq(buyerOrder.items[0].privateSellerSnapshot, undefined, 'Checkout order hides privateSellerSnapshot from buyer');
      assertEq(buyerOrder.items[0].productGovernorate, 'nabeul', 'Order item links productGovernorate');
      assertEq(buyerOrder.items[0].condition, 'used', 'Order item links product condition');

      // Buyer tracking with token must NEVER expose seller PII
      const publicTrack = paymentEngine.trackPublicOrder(createdTrackingNumber, {
        isAdmin: false,
        trackingToken: createdTrackingToken,
      });
      assertTrue(publicTrack.ok, 'Buyer tracking works with token');
      assertEq(publicTrack.order!.items[0].privateSellerSnapshot, undefined, 'Public order tracking strips privateSellerSnapshot');

      // Admin order list & Admin tracking DO expose full private seller mediation info
      const adminOrders = paymentEngine.getAdminOrdersFiltered({});
      const adminOrder = adminOrders.find((o) => o.id === createdOrderId)!;
      assertTrue(Boolean(adminOrder), 'Order visible in admin order list');
      assertEq(
        adminOrder.items[0].privateSellerSnapshot?.sellerName,
        'المواطن التونسي المختفي للاختبار',
        'Admin order list receives original citizen sellerName'
      );
      assertEq(
        adminOrder.items[0].privateSellerSnapshot?.sellerPhone,
        '+216 21 511 162',
        'Admin order list receives original citizen sellerPhone'
      );

      const adminTrack = paymentEngine.trackPublicOrder(createdTrackingNumber, { isAdmin: true });
      assertTrue(Boolean(adminTrack.order?.items[0].privateSellerSnapshot?.approximateAddress), 'Admin tracking receives seller address');
    });

    // 6. Mediation order status transitions
    await testCase('6. Mediation order status workflow transitions & payment verification guard', async () => {
      const step1 = await paymentEngine.adminUpdateOrderStatus(
        createdOrderId,
        'awaiting_seller_confirmation',
        'جاري الاتصال بالمواطن البائع لتأكيد التوفر'
      );
      assertTrue(step1.ok && step1.order?.status === 'awaiting_seller_confirmation', 'Transition to awaiting_seller_confirmation');

      const step2 = await paymentEngine.adminUpdateOrderStatus(
        createdOrderId,
        'seller_confirmed',
        'أكد المواطن البائع توفر المنتج'
      );
      assertTrue(step2.ok && step2.order?.status === 'seller_confirmed', 'Transition to seller_confirmed');

      const step3 = await paymentEngine.adminUpdateOrderStatus(
        createdOrderId,
        'buyer_confirmed',
        'تم تأكيد الطلب مع المشتري'
      );
      assertTrue(step3.ok && step3.order?.status === 'buyer_confirmed', 'Transition to buyer_confirmed');

      // COD orders can ship directly -> delivered -> COD Paid settlement
      const step4 = await paymentEngine.adminUpdateOrderStatus(createdOrderId, 'preparing', 'تجهيز الوساطة');
      assertTrue(step4.ok && step4.order?.status === 'preparing', 'Transition to preparing');

      const step5 = await paymentEngine.adminUpdateOrderStatus(createdOrderId, 'delivered', 'تم التسليم');
      assertTrue(step5.ok && step5.order?.status === 'delivered', 'Transition to delivered');
      assertEq(step5.order?.paymentStatus, 'Paid', 'Delivered COD auto-settles to Paid');
    });

    // 7. Safe backup strips privateSellerInfo from citizen product while allowing public brokerage metadata
    await testCase('7. SafeBackup strips privateSellerInfo and preserves non-PII citizen product fields', async () => {
      const storeMap = new Map<string, string>([
        [
          'echox_products',
          JSON.stringify([
            {
              ...baseCitizenProduct,
              privateSellerInfo: {
                ...baseCitizenProduct.privateSellerInfo!,
                approvedForListing: true,
              },
            },
          ]),
        ],
      ]);
      const storage: StorageLike = {
        getItem: (k: string) => storeMap.get(k) ?? null,
      };
      const res = await createSafeBackup({ mode: 'local-only', storage });
      const exported = res.envelope.browserCache.data.echox_products![0] as unknown as Record<string, unknown>;
      assertEq(exported.privateSellerInfo, undefined, 'SafeBackup strips privateSellerInfo');
      assertEq(exported.sellerType, 'citizen', 'SafeBackup preserves non-PII sellerType');
      assertEq(exported.condition, 'used', 'SafeBackup preserves non-PII condition');
      assertEq(exported.inventoryLocation, 'original_seller', 'SafeBackup preserves non-PII inventoryLocation');
    });

    console.log(`\nALL ${passed}/7 CITIZEN SELLER BROKERAGE & PRIVACY TESTS PASSED.`);
  } finally {
    (globalThis as unknown as { fetch: unknown }).fetch = originalFetch;
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('CITIZEN SELLER BROKERAGE TEST SUITE FAILED:', err);
  process.exit(1);
});
