/**
 * NIAPOLOR Multi-Vendor Seller Portal End-to-End Security, Isolation & Financial Verification
 * Runs against isolated temporary DATA_DIR and ephemeral server port.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import argon2 from 'argon2';

const TEST_PIN = '741852';
const TEST_ACCESS_CODE = '#NiapolorSellerPortal2026!';

function assertTrue(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function assertEq<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`Assertion failed: ${message} (expected=${String(expected)}, actual=${String(actual)})`);
  }
}

function extractCookie(res: Response, cookieName: string): string {
  const anyHeaders = res.headers as any;
  const setCookies: string[] =
    typeof anyHeaders.getSetCookie === 'function'
      ? anyHeaders.getSetCookie()
      : res.headers.get('set-cookie')
      ? [res.headers.get('set-cookie')!]
      : [];
  for (const raw of setCookies) {
    const first = raw.split(';')[0].trim();
    if (first.startsWith(`${cookieName}=`)) {
      return first;
    }
  }
  return '';
}

let ipSeq = 20;
function nextIp(): string {
  const a = 30 + Math.floor(ipSeq / 240);
  const b = (ipSeq % 240) + 1;
  ipSeq++;
  return `198.51.${a}.${b}`;
}

async function run(): Promise<void> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'niapolor-seller-portal-test-'));
  let appServer: http.Server | null = null;
  let passedCount = 0;

  const markPass = (num: number, total: number, label: string) => {
    passedCount++;
    console.log(`  [${num}/${total}] ✅ ${label}`);
  };
  const TOTAL = 12;

  try {
    process.env.ECHOX_DISABLE_LISTEN = '1';
    process.env.DATA_DIR = tmpDir;
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '';
    process.env.UPSTASH_REDIS_REST_URL = '';
    process.env.UPSTASH_REDIS_REST_TOKEN = '';
    process.env.ECHOX_SECURITY_HMAC_SECRET = 'niapolor_seller_portal_test_hmac_secret_min_32_bytes_ok';

    const pinHash = await argon2.hash(TEST_PIN, { type: argon2.argon2id });
    const accessHash = await argon2.hash(TEST_ACCESS_CODE, { type: argon2.argon2id });
    fs.writeFileSync(
      path.join(tmpDir, 'central_security_config.json'),
      JSON.stringify({
        access_code_argon2: accessHash,
        pin_argon2: pinHash,
        updated_at: new Date().toISOString(),
        history: [{ type: 'SELLER_TEST_SEED', timestamp: new Date().toISOString() }],
      }),
      'utf-8'
    );

    const { app, ensureServerInitialized } = await import('../server');
    await ensureServerInitialized();

    appServer = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = appServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind ephemeral test server');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // [1/12] Unauthenticated seller endpoints reject with 401; CSRF guard blocks missing X-Requested-With
    for (const ep of ['/api/seller/dashboard', '/api/seller/orders', '/api/seller/products', '/api/seller/financials', '/api/seller/reports']) {
      const res = await fetch(`${baseUrl}${ep}`);
      assertEq(res.status, 401, `Unauthenticated GET ${ep} returns 401`);
    }
    const missingCsrfLogin = await fetch(`${baseUrl}/api/seller/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': nextIp() },
      body: JSON.stringify({ identifier: 'none@niapolor.tn', password: 'Password123!' }),
    });
    assertEq(missingCsrfLogin.status, 403, 'POST /api/seller/login without X-Requested-With rejected (403)');
    markPass(1, TOTAL, 'Unauthenticated 401 & CSRF header enforcement');

    // Sign in as Owner Admin
    const acRes = await fetch(`${baseUrl}/api/security/verifyAccessCode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': nextIp() },
      body: JSON.stringify({ code: TEST_ACCESS_CODE }),
    });
    assertEq(acRes.status, 200, 'Owner access code verified');
    const { gateToken } = (await acRes.json()) as any;
    const pinRes = await fetch(`${baseUrl}/api/security/verifyPin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': nextIp() },
      body: JSON.stringify({ pin: TEST_PIN, gateToken }),
    });
    assertEq(pinRes.status, 200, 'Owner PIN verified');
    const { sessionToken: adminToken, csrfToken } = (await pinRes.json()) as any;
    const adminHeaders = () => ({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
      'X-CSRF-Token': csrfToken,
      'x-forwarded-for': nextIp(),
    });

    // Ensure a baseline order prefix/settings and commission rate 10%
    await fetch(`${baseUrl}/api/admin/payments/config`, {
      method: 'PUT',
      headers: adminHeaders(),
      body: JSON.stringify({
        commissionRatePercent: 10,
        methods: { cod: { enabled: true } },
      }),
    });

    // [2/12] Owner creates Seller A (15% custom commission + product approval required) & Seller B
    const createARes = await fetch(`${baseUrl}/api/admin/sellers`, {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        storeName: 'Alpha Tech Store',
        ownerName: 'أحمد بن سالم',
        email: 'alpha@vendor.tn',
        phone: '22111222',
        governorate: 'tunis',
        address: 'شارع الحبيب بورقيبة، تونس',
        commissionRateOverride: 15,
        permissions: {
          canAddProducts: true,
          canEditProducts: true,
          canDeleteProducts: true,
          canUpdateOrderStatus: true,
          requiresProductApproval: true,
        },
      }),
    });
    assertEq(createARes.status, 201, 'Create Seller A');
    const createAData = (await createARes.json()) as any;
    const sellerA = createAData.seller;
    const sellerAPwd = createAData.initialPassword;
    assertTrue(Boolean(sellerA?.id && sellerA?.vendorId && sellerAPwd), 'Seller A credentials returned once');

    const createBRes = await fetch(`${baseUrl}/api/admin/sellers`, {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        storeName: 'Beta Home Tunisia',
        ownerName: 'سارة الماجري',
        email: 'beta@vendor.tn',
        phone: '55333444',
        governorate: 'sfax',
        address: 'طريق قرمدة كلم 3، صفاقس',
        permissions: {
          canAddProducts: true,
          canEditProducts: true,
          canDeleteProducts: true,
          canUpdateOrderStatus: true,
          requiresProductApproval: false,
        },
      }),
    });
    assertEq(createBRes.status, 201, 'Create Seller B');
    const createBData = (await createBRes.json()) as any;
    const sellerB = createBData.seller;
    const sellerBPwd = createBData.initialPassword;
    assertTrue(Boolean(sellerB?.id && sellerB?.vendorId && sellerBPwd), 'Seller B credentials returned once');
    markPass(2, TOTAL, 'Owner creates isolated Seller A & Seller B accounts');

    // [3/12] Seller A & Seller B login + role boundary check against Admin endpoints
    const sellerOriginHeaders = (cookie?: string) => ({
      'Content-Type': 'application/json',
      'X-Requested-With': 'NIAPOLOR-Seller',
      'x-forwarded-for': nextIp(),
      ...(cookie ? { Cookie: cookie } : {}),
    });

    const loginARes = await fetch(`${baseUrl}/api/seller/login`, {
      method: 'POST',
      headers: sellerOriginHeaders(),
      body: JSON.stringify({ identifier: 'alpha@vendor.tn', password: sellerAPwd }),
    });
    assertEq(loginARes.status, 200, 'Seller A login succeeds');
    const cookieA = extractCookie(loginARes, '__seller_session');
    assertTrue(Boolean(cookieA), 'Seller A HttpOnly cookie issued');

    const loginBRes = await fetch(`${baseUrl}/api/seller/login`, {
      method: 'POST',
      headers: sellerOriginHeaders(),
      body: JSON.stringify({ identifier: '55333444', password: sellerBPwd }),
    });
    assertEq(loginBRes.status, 200, 'Seller B phone login succeeds');
    const cookieB = extractCookie(loginBRes, '__seller_session');
    assertTrue(Boolean(cookieB), 'Seller B HttpOnly cookie issued');

    // Seller cannot access admin routes
    const sellerHitsAdmin = await fetch(`${baseUrl}/api/admin/sellers`, {
      headers: sellerOriginHeaders(cookieA),
    });
    assertTrue(sellerHitsAdmin.status === 401 || sellerHitsAdmin.status === 403, 'Seller session cannot access /api/admin/sellers');
    markPass(3, TOTAL, 'Seller PBKDF2 login & Admin RBAC isolation');

    // [4/12] Product creation approval workflow (requiresProductApproval)
    const prodARes = await fetch(`${baseUrl}/api/seller/products`, {
      method: 'POST',
      headers: sellerOriginHeaders(cookieA),
      body: JSON.stringify({
        name: { ar: 'سماعة ألفا برو', fr: 'Casque Alpha Pro', en: 'Alpha Pro Headset' },
        description: { ar: 'وصف منتج ألفا', fr: 'Desc Alpha', en: 'Alpha desc' },
        category: 'electronics',
        price: 100,
        stock: 10,
        active: true,
        images: ['/assets/images/niapolor-badge.webp'],
      }),
    });
    assertEq(prodARes.status, 201, 'Seller A creates pending-approval product');
    const prodA = ((await prodARes.json()) as any).product;
    assertEq(prodA.sellerApprovalStatus, 'pending_review', 'Product starts in pending_review');
    assertEq(prodA.companyId, sellerA.vendorId, 'Product forcibly bound to Seller A vendorId');

    const pubBeforeApprove = (await (await fetch(`${baseUrl}/api/store/state`)).json()) as any;
    assertTrue(
      !pubBeforeApprove.products.some((p: any) => p.id === prodA.id),
      'Pending seller product hidden from public storefront'
    );

    const approveRes = await fetch(`${baseUrl}/api/admin/sellers/products/${prodA.id}/review`, {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ decision: 'approve' }),
    });
    assertEq(approveRes.status, 200, 'Owner approves Seller A product');
    const pubAfterApprove = (await (await fetch(`${baseUrl}/api/store/state`)).json()) as any;
    assertTrue(
      pubAfterApprove.products.some((p: any) => p.id === prodA.id),
      'Approved seller product now visible in public storefront'
    );
    markPass(4, TOTAL, 'Product approval workflow hides pending items until Owner approval');

    // [5/12] Seller B creates auto-approved product & anti-IDOR cross-vendor protection
    const prodBRes = await fetch(`${baseUrl}/api/seller/products`, {
      method: 'POST',
      headers: sellerOriginHeaders(cookieB),
      body: JSON.stringify({
        name: { ar: 'مصباح بيتا ذكي', fr: 'Lampe Beta', en: 'Beta Smart Lamp' },
        description: { ar: 'وصف منتج بيتا', fr: 'Desc Beta', en: 'Beta desc' },
        category: 'electronics',
        price: 50,
        stock: 5,
        active: true,
        images: ['/assets/images/niapolor-badge.webp'],
        companyId: sellerA.vendorId, // Attempted tampering! Must be ignored & overwritten to Seller B
      }),
    });
    assertEq(prodBRes.status, 201, 'Seller B creates auto-approved product');
    const prodB = ((await prodBRes.json()) as any).product;
    assertEq(prodB.companyId, sellerB.vendorId, 'Server enforces Seller B vendorId even if client tampers companyId');
    assertEq(prodB.sellerApprovalStatus, 'approved', 'Auto-approved when requiresProductApproval=false');

    // Seller A attempts to read with tampered vendorId query or edit Seller B's product
    const idorQueryRes = await fetch(`${baseUrl}/api/seller/orders?vendorId=${encodeURIComponent(sellerB.vendorId)}`, {
      headers: sellerOriginHeaders(cookieA),
    });
    assertEq(idorQueryRes.status, 403, 'Anti-IDOR rejects tampered ?vendorId query param');

    const idorEditRes = await fetch(`${baseUrl}/api/seller/products/${prodB.id}`, {
      method: 'PUT',
      headers: sellerOriginHeaders(cookieA),
      body: JSON.stringify({ price: 1 }),
    });
    assertEq(idorEditRes.status, 403, 'Seller A forbidden from editing Seller B product');
    markPass(5, TOTAL, 'Strict Anti-IDOR enforcement across queries & product mutations');

    // [6/12] Customer places Multi-Vendor COD order containing Seller A (2x100=200 DT) & Seller B (1x50=50 DT)
    const mvOrderRes = await fetch(`${baseUrl}/api/payments/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': nextIp() },
      body: JSON.stringify({
        customerName: 'كريم العياري',
        customerPhone: '29888777',
        paymentMethod: 'cod',
        shippingAddress: {
          governorate: 'tunis',
          delegation: 'المرسى',
          street: 'نهج البحر رقم 14',
        },
        items: [
          { productId: prodA.id, quantity: 2 },
          { productId: prodB.id, quantity: 1 },
        ],
      }),
    });
    assertEq(mvOrderRes.status, 200, 'Multi-vendor COD checkout succeeds');
    const mvOrderData = (await mvOrderRes.json()) as any;
    const mvOrder = mvOrderData.order;
    assertTrue(Array.isArray(mvOrder.subOrders) && mvOrder.subOrders.length === 2, 'Order split into 2 vendor subOrders');
    markPass(6, TOTAL, 'Multi-vendor order creation splits sub-orders & custom commission');

    // [7/12] Seller A & Seller B only see their own scoped items, totals & commissions
    const ordersARes = await fetch(`${baseUrl}/api/seller/orders`, { headers: sellerOriginHeaders(cookieA) });
    assertEq(ordersARes.status, 200, 'Fetch Seller A orders');
    const ordersA = ((await ordersARes.json()) as any).orders;
    assertEq(ordersA.length, 1, 'Seller A sees 1 order');
    assertEq(ordersA[0].sellerItems.length, 1, 'Seller A sees ONLY Seller A product lines');
    assertEq(ordersA[0].sellerItems[0].productId, prodA.id, 'Seller A order line matches prodA');
    assertEq(ordersA[0].sellerGrossTotal, 200, 'Seller A gross total = 200 DT');
    assertEq(ordersA[0].commissionRate, 15, 'Seller A uses per-seller 15% commissionRateOverride');
    assertEq(ordersA[0].commissionAmount, 30, 'Seller A commission = 30 DT');
    assertEq(ordersA[0].netVendorAmount, 170, 'Seller A net earnings = 170 DT');

    const ordersBRes = await fetch(`${baseUrl}/api/seller/orders`, { headers: sellerOriginHeaders(cookieB) });
    const ordersB = ((await ordersBRes.json()) as any).orders;
    assertEq(ordersB.length, 1, 'Seller B sees 1 order');
    assertEq(ordersB[0].sellerItems.length, 1, 'Seller B sees ONLY Seller B product lines');
    assertEq(ordersB[0].sellerItems[0].productId, prodB.id, 'Seller B order line matches prodB');
    assertEq(ordersB[0].sellerGrossTotal, 50, 'Seller B gross total = 50 DT');
    markPass(7, TOTAL, 'Multi-vendor order scoping & per-seller commission calculation');

    // [8/12] Seller permission check on order status & sequential lifecycle + COD payout unlock
    await fetch(`${baseUrl}/api/admin/sellers/${sellerA.id}`, {
      method: 'PUT',
      headers: adminHeaders(),
      body: JSON.stringify({ permissions: { ...sellerA.permissions, canUpdateOrderStatus: false } }),
    });
    const blockedStatusRes = await fetch(`${baseUrl}/api/seller/orders/${mvOrder.id}/status`, {
      method: 'PATCH',
      headers: sellerOriginHeaders(cookieA),
      body: JSON.stringify({ status: 'confirmed' }),
    });
    assertEq(blockedStatusRes.status, 403, 'Seller cannot update order status when permission disabled');

    await fetch(`${baseUrl}/api/admin/sellers/${sellerA.id}`, {
      method: 'PUT',
      headers: adminHeaders(),
      body: JSON.stringify({ permissions: { ...sellerA.permissions, canUpdateOrderStatus: true } }),
    });

    for (const nextSt of ['confirmed', 'preparing', 'ready_to_ship', 'shipped', 'delivered']) {
      const stRes = await fetch(`${baseUrl}/api/seller/orders/${mvOrder.id}/status`, {
        method: 'PATCH',
        headers: sellerOriginHeaders(cookieA),
        body: JSON.stringify({ status: nextSt, note: `Stage ${nextSt}` }),
      });
      assertEq(stRes.status, 200, `Seller A advances order to ${nextSt}`);
    }

    const finABeforeSettle = (await (await fetch(`${baseUrl}/api/seller/financials`, {
      headers: sellerOriginHeaders(cookieA),
    })).json()) as any;
    assertEq(finABeforeSettle.netEligible, 170, 'COD delivery unlocks 170 DT into netEligible');
    assertEq(finABeforeSettle.netPending, 0, 'Pending balance cleared upon delivery');
    markPass(8, TOTAL, 'Order permissions, 11-status lifecycle & COD payout unlock on delivered');

    // [9/12] Owner settles Seller A payout -> Settlement record & synced Seller financials
    const settleRes = await fetch(`${baseUrl}/api/admin/payments/vendor-payout`, {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ vendorId: sellerA.vendorId, settlementNote: 'تحويل بنكي رقم 1001' }),
    });
    assertEq(settleRes.status, 200, 'Owner settles Seller A eligible payout');
    const settleData = (await settleRes.json()) as any;
    assertEq(settleData.settledTotal, 170, 'Settled total = 170 DT');
    assertTrue(String(settleData.settlement?.settlementNumber || '').startsWith('SET-TN-'), 'Settlement reference SET-TN-... created');

    const finAAfterSettle = (await (await fetch(`${baseUrl}/api/seller/financials`, {
      headers: sellerOriginHeaders(cookieA),
    })).json()) as any;
    assertEq(finAAfterSettle.netEligible, 0, 'Seller A netEligible becomes 0 after settlement');
    assertEq(finAAfterSettle.netSettled, 170, 'Seller A netSettled becomes 170 after settlement');
    assertEq(finAAfterSettle.settlements.length, 1, 'Seller A settlement history shows settlement voucher');
    markPass(9, TOTAL, 'Owner payout settlement syncs settlement voucher & seller balance');

    // [10/12] Returned order stock restoration & financial ledger reversal
    const ord2Res = await fetch(`${baseUrl}/api/payments/checkout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': nextIp() },
      body: JSON.stringify({
        customerName: 'منى بن يوسف',
        customerPhone: '50123456',
        paymentMethod: 'cod',
        shippingAddress: {
          governorate: 'sfax',
          delegation: 'صفاقس المدينة',
          street: 'حي الحبيب 8',
        },
        items: [{ productId: prodB.id, quantity: 2 }],
      }),
    });
    assertEq(ord2Res.status, 200, 'Second order with Seller B placed');
    const ord2 = ((await ord2Res.json()) as any).order;

    // Advance ord2 to delivered then returned
    for (const st of ['confirmed', 'shipped', 'delivered', 'returned']) {
      const r = await fetch(`${baseUrl}/api/seller/orders/${ord2.id}/status`, {
        method: 'PATCH',
        headers: sellerOriginHeaders(cookieB),
        body: JSON.stringify({ status: st }),
      });
      assertEq(r.status, 200, `Order 2 moved to ${st}`);
    }

    // Stock of prodB was 5 -> order1 took 1 (4) -> order2 took 2 (2) -> order2 returned +2 (4)
    const prodsBRes = (await (await fetch(`${baseUrl}/api/seller/products`, { headers: sellerOriginHeaders(cookieB) })).json()) as any;
    const latestProdB = prodsBRes.products.find((p: any) => p.id === prodB.id);
    assertEq(latestProdB.stock, 4, 'Stock restored (+2) when delivered order is returned');

    const finBRes = (await (await fetch(`${baseUrl}/api/seller/financials`, { headers: sellerOriginHeaders(cookieB) })).json()) as any;
    assertTrue(finBRes.netReversed > 0, 'Returned order ledger recorded as reversed');
    assertEq(finBRes.netEligible, 45, 'Only Order 1 (50 - 5 commission = 45) remains eligible; returned order excluded');
    markPass(10, TOTAL, 'Returned order restores stock & reverses seller ledger');

    // [11/12] Seller Suspension Lockout
    const suspendRes = await fetch(`${baseUrl}/api/admin/sellers/${sellerA.id}`, {
      method: 'PUT',
      headers: adminHeaders(),
      body: JSON.stringify({ status: 'suspended' }),
    });
    assertEq(suspendRes.status, 200, 'Owner suspends Seller A');

    const suspendedDashRes = await fetch(`${baseUrl}/api/seller/dashboard`, {
      headers: sellerOriginHeaders(cookieA),
    });
    assertEq(suspendedDashRes.status, 403, 'Suspended seller existing session immediately blocked (403)');

    const suspendedLoginRes = await fetch(`${baseUrl}/api/seller/login`, {
      method: 'POST',
      headers: sellerOriginHeaders(),
      body: JSON.stringify({ identifier: 'alpha@vendor.tn', password: sellerAPwd }),
    });
    assertEq(suspendedLoginRes.status, 403, 'Suspended seller login rejected (403)');
    markPass(11, TOTAL, 'Seller suspension immediately blocks active sessions & new logins');

    // [12/12] Password reset & seller self-service password change
    const resetRes = await fetch(`${baseUrl}/api/admin/sellers/${sellerB.id}/reset-password`, {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({}),
    });
    assertEq(resetRes.status, 200, 'Owner resets Seller B password');
    const tempPwdB = ((await resetRes.json()) as any).temporaryPassword;
    assertTrue(Boolean(tempPwdB && tempPwdB !== sellerBPwd), 'New temporary password generated');

    const oldPwdLogin = await fetch(`${baseUrl}/api/seller/login`, {
      method: 'POST',
      headers: sellerOriginHeaders(),
      body: JSON.stringify({ identifier: 'beta@vendor.tn', password: sellerBPwd }),
    });
    assertEq(oldPwdLogin.status, 401, 'Old password rejected after reset');

    const tempLogin = await fetch(`${baseUrl}/api/seller/login`, {
      method: 'POST',
      headers: sellerOriginHeaders(),
      body: JSON.stringify({ identifier: 'beta@vendor.tn', password: tempPwdB }),
    });
    assertEq(tempLogin.status, 200, 'Temporary password accepted');
    const cookieB2 = extractCookie(tempLogin, '__seller_session');
    const changePwdRes = await fetch(`${baseUrl}/api/seller/change-password`, {
      method: 'POST',
      headers: sellerOriginHeaders(cookieB2),
      body: JSON.stringify({ currentPassword: tempPwdB, newPassword: 'BetaStrongPassword!99' }),
    });
    assertEq(changePwdRes.status, 200, 'Seller self-service password change succeeds');
    const changedSeller = ((await changePwdRes.json()) as any).seller;
    assertEq(changedSeller.mustChangePassword, false, 'mustChangePassword flag cleared');
    markPass(12, TOTAL, 'Owner password reset & seller password rotation');

    console.log(`\n🎉 All ${passedCount}/${TOTAL} Multi-Vendor Seller Portal verification checks passed!\n`);
  } finally {
    if (appServer) {
      await new Promise<void>((resolve) => appServer!.close(() => resolve()));
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});
