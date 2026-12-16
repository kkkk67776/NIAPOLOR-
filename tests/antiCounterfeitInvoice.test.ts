import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Create isolated temporary DATA_DIR BEFORE importing server storage engines
const tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'niapolor-inv-test-'));
process.env.DATA_DIR = tempDataDir;
process.env.ECHOBUY_ALLOW_EPHEMERAL_FALLBACK = 'true';
process.env.ECHOX_SECURITY_HMAC_SECRET = crypto.randomBytes(32).toString('hex');
// Disable cloud persistence inside unit tests so tests never touch Firestore/Upstash
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
delete process.env.FIREBASE_SERVICE_ACCOUNT_BASE64;
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;

// Generate an ephemeral runtime Ed25519 keypair in RAM to exercise server_env_ed25519 signing mode
const runtimeKeyPair = crypto.generateKeyPairSync('ed25519');
process.env.INVOICE_ED25519_PRIVATE_KEY_PEM = runtimeKeyPair.privateKey
  .export({ format: 'pem', type: 'pkcs8' })
  .toString('utf8');
process.env.INVOICE_ED25519_PUBLIC_KEY_PEM = runtimeKeyPair.publicKey
  .export({ format: 'pem', type: 'spki' })
  .toString('utf8');
process.env.INVOICE_SIGNER_KEY_ID = 'niapolor-test-key-v1';

// Dynamic imports after env setup
const currencyMod = await import('../src/lib/currency');
const signerMod = await import('../server/invoiceSignerBoundary');
const invoiceMod = await import('../server/invoiceEngine');
const paymentMod = await import('../server/paymentEngine');

let passed = 0;

async function runCase(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    throw err;
  }
}

async function main() {
  try {
    // Register live order parity bridge exactly as server.ts does
    invoiceMod.registerInvoiceOrderParityProvider({
      getOrderByIdOrTracking: (idOrTracking) =>
        paymentMod.getAuthoritativeOrderForInvoice(idOrTracking),
      getSiteLegalIdentity: () => ({
        domain: 'niapolor.tn',
        legalEntity: 'NIAPOLOR Marketplace Tunisia',
        rneNumber: 'RNE-TEST-001',
        taxId: 'MF-TEST-001',
      }),
    });

    // Sync test product catalog
    await paymentMod.syncCatalogSnapshot(
      [
        {
          id: 'prod_moto_125',
          sku: 'NP-MOTO-125',
          name: {
            ar: 'دراجة نارية Forza 125cc',
            fr: 'Moto Forza 125cc',
            en: 'Forza 125cc Motorcycle',
          },
          price: 1400,
          stock: 20,
          companyId: 'comp_test',
          companyName: 'NIAPOLOR Distribution',
          active: true,
        },
        {
          id: 'prod_helmet_x',
          sku: 'NP-HELM-01',
          name: {
            ar: 'خوذة أمان احترافية',
            fr: 'Casque Intégral Pro',
            en: 'Pro Full-Face Helmet',
          },
          price: 120.5,
          stock: 15,
          companyId: 'comp_test',
          companyName: 'NIAPOLOR Distribution',
          active: true,
        },
      ],
      { allowEphemeral: true }
    );

    // 1. TND integer millimes currency formatting & arithmetic precision
    await runCase('1. TND millimes math & en-US grouping prevents 1400 vs 1.400 ambiguity', () => {
      assert.equal(currencyMod.toMillimes(1400), 1400000);
      assert.equal(currencyMod.toMillimes(7), 7000);
      assert.equal(currencyMod.addCurrency(0.1, 0.2), 0.3);
      assert.equal(currencyMod.addCurrency(1400, 7), 1407);
      assert.equal(currencyMod.formatAmount(1400), '1,400.000');
      assert.equal(currencyMod.formatAmount(7), '7.000');
      assert.equal(currencyMod.formatAmount(1407), '1,407.000');
      assert.equal(currencyMod.formatAmount(0.5), '0.500');
      assert.equal(currencyMod.parseCurrencyInput('1,400'), 1400);
      assert.equal(currencyMod.parseCurrencyInput('1400.250'), 1400.25);
    });

    // 2. Real COD checkout automatically issues v1 cryptographically signed invoice (unpaid & proforma)
    let codOrderId = '';
    let codTracking = '';
    let v1InvoiceNo = '';
    let v1Hash = '';

    await runCase('2. Server COD checkout issues authentic signed v1 invoice with unpaid COD state', async () => {
      const checkout = await paymentMod.processServerCheckout({
        customerName: 'أحمد بن علي',
        customerPhone: '21456789',
        customerEmail: 'ahmed.secret@example.com',
        shippingAddress: {
          id: 'addr_test_1',
          isDefault: true,
          fullName: 'أحمد بن علي',
          phone: '21456789',
          governorate: 'tunis',
          delegation: 'المنزه',
          city: 'المنزه',
          street: 'شارع الحبيب بورقيبة 45',
        },
        items: [
          {
            productId: 'prod_moto_125',
            productName: { ar: 'دراجة نارية Forza 125cc', fr: 'Moto Forza 125cc', en: 'Forza 125cc' },
            quantity: 1,
          },
        ],
        paymentMethod: 'cod',
        clientRequestId: `chk_test_${Date.now()}_1`,
      });

      assert.equal(checkout.ok, true, checkout.error);
      assert.ok(checkout.order);
      codOrderId = checkout.order.id;
      codTracking = checkout.order.trackingNumber;

      const authorized = await invoiceMod.getAuthorizedInvoiceForOrder(checkout.order, {
        role: 'admin',
        actorLabel: 'test_runner',
      });
      assert.equal(authorized.ok, true);
      assert.ok(authorized.bundle);

      const v1 = authorized.bundle.activeInvoice;
      v1InvoiceNo = v1.invoiceNumber;
      v1Hash = v1.payloadHash;

      assert.equal(v1.version, 1);
      assert.equal(v1.previousVersionHash, null);
      assert.equal(v1.payload.documentKind, 'proforma_order');
      assert.equal(v1.payload.isPaid, false);
      assert.equal(v1.payload.subtotalMillimes, 1400000);
      assert.equal(v1.payload.amountDueMillimes, v1.payload.totalAmountMillimes);
      assert.equal(v1.trustLevel, 'server_env_ed25519');
      assert.equal(v1.keyId, 'niapolor-test-key-v1');

      const verifyRes = await invoiceMod.verifyInvoicePublic({
        ref: v1.invoiceNumber,
        digestPrefix: v1.payloadHash.slice(0, 16),
      });
      assert.equal(verifyRes.ok, true);
      assert.equal(verifyRes.status, 'authentic');
      assert.equal(verifyRes.checks.ed25519SignatureValid, true);
      assert.equal(verifyRes.checks.digestMatches, true);
      assert.equal(verifyRes.checks.orderParityValid, true);
      assert.equal(verifyRes.checks.qrDigestMatches, true);
    });

    // 3. Lifecycle hash chaining: shipped (delivery_in_progress) -> delivered (auto Paid + final_receipt)
    let v2InvoiceNo = '';
    let v3InvoiceNo = '';

    await runCase('3. Lifecycle state changes create append-only hash-chained v2 & v3 and supersede v1', async () => {
      const shippedRes = await paymentMod.adminUpdateOrderStatus(codOrderId, 'shipped', 'Dispatched via courier');
      assert.equal(shippedRes.ok, true, shippedRes.error);

      const orderAfterShip = paymentMod.getAuthoritativeOrderForInvoice(codOrderId)!;
      const authShip = await invoiceMod.getAuthorizedInvoiceForOrder(orderAfterShip, {
        role: 'admin',
        actorLabel: 'test_runner',
      });
      assert.equal(authShip.ok, true);
      const v2 = authShip.bundle!.activeInvoice;
      v2InvoiceNo = v2.invoiceNumber;

      assert.equal(v2.version, 2);
      assert.equal(v2.previousVersionHash, v1Hash);
      assert.equal(v2.payload.documentKind, 'delivery_in_progress');
      assert.equal(v2.payload.isPaid, false);

      const deliveredRes = await paymentMod.adminUpdateOrderStatus(codOrderId, 'delivered', 'Collected COD cash');
      assert.equal(deliveredRes.ok, true, deliveredRes.error);

      const orderAfterDelivered = paymentMod.getAuthoritativeOrderForInvoice(codOrderId)!;
      const authDelivered = await invoiceMod.getAuthorizedInvoiceForOrder(orderAfterDelivered, {
        role: 'admin',
        actorLabel: 'test_runner',
      });
      assert.equal(authDelivered.ok, true);
      const v3 = authDelivered.bundle!.activeInvoice;
      v3InvoiceNo = v3.invoiceNumber;

      assert.equal(v3.version, 3);
      assert.equal(v3.previousVersionHash, v2.payloadHash);
      assert.equal(v3.payload.documentKind, 'final_receipt');
      assert.equal(v3.payload.paymentStatus, 'Paid');
      assert.equal(v3.payload.isPaid, true);
      assert.equal(v3.payload.amountDueMillimes, 0);

      // Verify active v3 is authentic
      const verifyV3 = await invoiceMod.verifyInvoicePublic({
        ref: v3InvoiceNo,
        digestPrefix: v3.payloadHash.slice(0, 16),
      });
      assert.equal(verifyV3.status, 'authentic');
      assert.equal(verifyV3.checks.hashChainValid, true);
      assert.equal(verifyV3.totalVersionsForOrder, 3);

      // Verify old v1 is marked superseded cleanly (historical record unmutated)
      const verifyV1 = await invoiceMod.verifyInvoicePublic({
        ref: v1InvoiceNo,
        digestPrefix: v1Hash.slice(0, 16),
      });
      assert.equal(verifyV1.status, 'superseded');
      assert.equal(verifyV1.supersededByInvoiceNumber, v2InvoiceNo);
    });

    // 4. Zero PII leak check on Public Verification endpoint payload
    await runCase('4. Public verification response strips all customer PII (name, phone, email, address)', async () => {
      const verifyRes = await invoiceMod.verifyInvoicePublic({ ref: v3InvoiceNo });
      const serialized = JSON.stringify(verifyRes);
      assert.equal(serialized.includes('أحمد بن علي'), false);
      assert.equal(serialized.includes('21456789'), false);
      assert.equal(serialized.includes('ahmed.secret@example.com'), false);
      assert.equal(serialized.includes('الحبيب بورقيبة'), false);
      assert.equal('customerDisplay' in verifyRes, false);
    });

    // 5. Printed PDF/Paper cross-check detects altered printed total or wrong serial (even 1 millime)
    await runCase('5. Printed total & serial cross-check detects 1-millime or Photoshop edit on paper/PDF', async () => {
      const v3 = invoiceMod.__unsafeGetRawInvoiceRecordForTestOnly(v3InvoiceNo)!;
      const mismatchTotal = await invoiceMod.verifyInvoicePublic({
        ref: v3InvoiceNo,
        checkAmount: (v3.payload.totalAmount - 0.001).toFixed(3),
      });
      assert.equal(mismatchTotal.ok, false);
      assert.equal(mismatchTotal.status, 'tampered');
      assert.equal(mismatchTotal.checks.printedAmountMatches, false);

      const mismatchSerial = await invoiceMod.verifyInvoicePublic({
        ref: v3InvoiceNo,
        printedSerial: 'NP-2026-999999',
      });
      assert.equal(mismatchSerial.ok, false);
      assert.equal(mismatchSerial.status, 'tampered');
      assert.equal(mismatchSerial.checks.printedSerialMatches, false);

      const exactMatch = await invoiceMod.verifyInvoicePublic({
        ref: v3InvoiceNo,
        checkAmount: v3.payload.totalAmount,
        printedSerial: v3.serialNumber,
      });
      assert.equal(exactMatch.ok, true);
      assert.equal(exactMatch.status, 'authentic');
      assert.equal(exactMatch.checks.printedAmountMatches, true);
      assert.equal(exactMatch.checks.printedSerialMatches, true);
    });

    // 6. Fake QR digest or signature prefix triggers tampered
    await runCase('6. Altered QR digest parameter (h=deadbeef...) is flagged as tampered', async () => {
      const tamperedQr = await invoiceMod.verifyInvoicePublic({
        ref: v3InvoiceNo,
        digestPrefix: '00000000deadbeef',
      });
      assert.equal(tamperedQr.ok, false);
      assert.equal(tamperedQr.status, 'tampered');
      assert.equal(tamperedQr.checks.qrDigestMatches, false);
    });

    // 7. DB / JSON tampering of signed invoice payload by 1 millime triggers tampered
    await runCase('7. Direct DB tampering on stored invoice total (by 1 millime) is detected as tampered', async () => {
      const v3 = invoiceMod.__unsafeGetRawInvoiceRecordForTestOnly(v3InvoiceNo)!;
      const origTotalM = v3.payload.totalAmountMillimes;
      const origTotal = v3.payload.totalAmount;

      invoiceMod.__unsafeMutateInvoiceRecordForTestOnly(v3InvoiceNo, (rec) => {
        rec.payload.totalAmountMillimes = origTotalM - 1;
        rec.payload.totalAmount = currencyMod.fromMillimes(origTotalM - 1);
      });

      const res = await invoiceMod.verifyInvoicePublic({ ref: v3InvoiceNo });
      assert.equal(res.ok, false);
      assert.equal(res.status, 'tampered');
      assert.equal(res.checks.digestMatches, false);

      // Restore for remaining tests
      invoiceMod.__unsafeMutateInvoiceRecordForTestOnly(v3InvoiceNo, (rec) => {
        rec.payload.totalAmountMillimes = origTotalM;
        rec.payload.totalAmount = origTotal;
      });
    });

    // 8. Forged keypair / fake signature attack is detected as forged
    await runCase('8. Invoice signed by unauthorized/rogue Ed25519 keypair is detected as forged', async () => {
      const rogueKeys = crypto.generateKeyPairSync('ed25519');
      const v3 = invoiceMod.__unsafeGetRawInvoiceRecordForTestOnly(v3InvoiceNo)!;
      const origSig = v3.signature;
      const origKeyId = v3.keyId;

      const msg = signerMod.buildInvoiceSigningMessage(v3.payload);
      const forgedSig = crypto.sign(null, msg, rogueKeys.privateKey).toString('base64url');

      invoiceMod.__unsafeMutateInvoiceRecordForTestOnly(v3InvoiceNo, (rec) => {
        rec.signature = forgedSig;
        rec.keyId = 'rogue-attacker-key';
      });

      const forgedRes1 = await invoiceMod.verifyInvoicePublic({ ref: v3InvoiceNo });
      assert.equal(forgedRes1.ok, false);
      assert.equal(forgedRes1.status, 'forged');
      assert.equal(forgedRes1.checks.keyTrusted, false);

      // Also test valid trusted keyId paired with mismatched signature bytes
      invoiceMod.__unsafeMutateInvoiceRecordForTestOnly(v3InvoiceNo, (rec) => {
        rec.keyId = origKeyId;
        rec.signature = forgedSig;
      });
      const forgedRes2 = await invoiceMod.verifyInvoicePublic({ ref: v3InvoiceNo });
      assert.equal(forgedRes2.ok, false);
      assert.equal(forgedRes2.status, 'forged');
      assert.equal(forgedRes2.checks.keyTrusted, true);
      assert.equal(forgedRes2.checks.ed25519SignatureValid, false);

      // Restore
      invoiceMod.__unsafeMutateInvoiceRecordForTestOnly(v3InvoiceNo, (rec) => {
        rec.keyId = origKeyId;
        rec.signature = origSig;
      });
    });

    // 9. Silent Order DB mutation triggers parity failure (tampered)
    await runCase('9. Silent mutation of underlying Order totalAmount fails parity check -> tampered', async () => {
      const orderBefore = paymentMod.getAuthoritativeOrderForInvoice(codOrderId)!;
      const origOrderTotal = orderBefore.totalAmount;

      paymentMod.__unsafeMutateOrderForParityTestOnly(codOrderId, (ord) => {
        ord.totalAmount = 999.0;
      });

      const parityFail = await invoiceMod.verifyInvoicePublic({ ref: v3InvoiceNo });
      assert.equal(parityFail.ok, false);
      assert.equal(parityFail.status, 'tampered');
      assert.equal(parityFail.checks.orderParityValid, false);

      // Restore order
      paymentMod.__unsafeMutateOrderForParityTestOnly(codOrderId, (ord) => {
        ord.totalAmount = origOrderTotal;
      });
    });

    // 10. Duplicate invoice number collision is strictly rejected (409)
    await runCase('10. Explicit duplicate invoiceNumber is strictly rejected with HTTP 409', async () => {
      const secondCheckout = await paymentMod.processServerCheckout({
        customerName: 'سارة التونسية',
        customerPhone: '55123456',
        shippingAddress: {
          id: 'addr_test_2',
          isDefault: true,
          fullName: 'سارة التونسية',
          phone: '55123456',
          governorate: 'ariana',
          delegation: 'سكرة',
          city: 'سكرة',
          street: 'نهج الياسمين 12',
        },
        items: [
          {
            productId: 'prod_helmet_x',
            productName: { ar: 'خوذة أمان احترافية', fr: 'Casque Intégral Pro', en: 'Pro Helmet' },
            quantity: 2,
          },
        ],
        paymentMethod: 'cod',
        clientRequestId: `chk_test_${Date.now()}_2`,
      });
      assert.equal(secondCheckout.ok, true);
      const ord2 = secondCheckout.order!;

      const dupAttempt = await invoiceMod.issueOrSyncInvoiceForOrder(ord2, {
        reason: 'Attempt duplicate number collision',
        actor: 'attacker_test',
        forceNewVersion: true,
        explicitInvoiceNumber: v3InvoiceNo,
      });
      assert.equal(dupAttempt.ok, false);
      assert.equal(dupAttempt.statusCode, 409);
    });

    // 11. Cancelled order preserves original line totals, sets amountDue = 0, emits void notice
    await runCase('11. Cancelled order preserves original totals, sets amountDue=0, and marks status=cancelled', async () => {
      const cancelCheckout = await paymentMod.processServerCheckout({
        customerName: 'يوسف المرابط',
        customerPhone: '98765432',
        shippingAddress: {
          id: 'addr_test_3',
          isDefault: true,
          fullName: 'يوسف المرابط',
          phone: '98765432',
          governorate: 'tunis',
          delegation: 'قرطاج',
          city: 'قرطاج',
          street: 'نهج الرومان 8',
        },
        items: [
          {
            productId: 'prod_helmet_x',
            productName: { ar: 'خوذة أمان احترافية', fr: 'Casque', en: 'Helmet' },
            quantity: 1,
          },
        ],
        paymentMethod: 'cod',
        clientRequestId: `chk_test_${Date.now()}_3`,
      });
      assert.equal(cancelCheckout.ok, true);
      const cancelOrd = cancelCheckout.order!;
      const originalTotalM = currencyMod.toMillimes(cancelOrd.totalAmount);

      const cancelRes = await paymentMod.adminUpdateOrderStatus(
        cancelOrd.id,
        'cancelled',
        'Customer cancelled before dispatch',
        'Requested by buyer'
      );
      assert.equal(cancelRes.ok, true);

      const updatedCancelOrder = paymentMod.getAuthoritativeOrderForInvoice(cancelOrd.id)!;
      const authCancel = await invoiceMod.getAuthorizedInvoiceForOrder(updatedCancelOrder, {
        role: 'admin',
        actorLabel: 'test_runner',
      });
      assert.equal(authCancel.ok, true);
      const voidInv = authCancel.bundle!.activeInvoice;

      assert.equal(voidInv.payload.documentKind, 'cancellation_notice');
      assert.equal(voidInv.payload.totalAmountMillimes, originalTotalM);
      assert.equal(voidInv.payload.amountDueMillimes, 0);
      assert.equal(voidInv.payload.isPaid, false);

      const verifyCancel = await invoiceMod.verifyInvoicePublic({ ref: voidInv.invoiceNumber });
      assert.equal(verifyCancel.ok, true);
      assert.equal(verifyCancel.status, 'cancelled');
    });

    // 12. Key rotation keeps historical invoices verifiable via INVOICE_TRUSTED_PUBLIC_KEYS_JSON
    await runCase('12. Key rotation preserves verification of old invoices via INVOICE_TRUSTED_PUBLIC_KEYS_JSON', async () => {
      const nextKeys = crypto.generateKeyPairSync('ed25519');
      const oldPubPem = process.env.INVOICE_ED25519_PUBLIC_KEY_PEM!;
      process.env.INVOICE_TRUSTED_PUBLIC_KEYS_JSON = JSON.stringify({
        'niapolor-test-key-v1': oldPubPem,
      });
      process.env.INVOICE_ED25519_PRIVATE_KEY_PEM = nextKeys.privateKey
        .export({ format: 'pem', type: 'pkcs8' })
        .toString('utf8');
      process.env.INVOICE_ED25519_PUBLIC_KEY_PEM = nextKeys.publicKey
        .export({ format: 'pem', type: 'spki' })
        .toString('utf8');
      process.env.INVOICE_SIGNER_KEY_ID = 'niapolor-test-key-v2';
      signerMod.resetInvoiceSignerCacheForTests();

      const oldVerifyAfterRotation = await invoiceMod.verifyInvoicePublic({ ref: v3InvoiceNo });
      assert.equal(oldVerifyAfterRotation.status, 'authentic');
      assert.equal(oldVerifyAfterRotation.checks.keyTrusted, true);
      assert.equal(oldVerifyAfterRotation.checks.ed25519SignatureValid, true);
    });

    console.log(`\nALL ${passed} ANTI-COUNTERFEIT INVOICE SECURITY TESTS PASSED!`);
  } finally {
    fs.rmSync(tempDataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
