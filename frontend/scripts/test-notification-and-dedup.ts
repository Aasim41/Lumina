import assert from 'node:assert';
import { parsePaymentNotification } from '../src/lib/notificationParser';
import { findDuplicateTransaction, merchantsMatch, isGenericMerchantLabel } from '../src/lib/dedup';
import type { DBTransaction } from '../src/lib/db';
import { db, todayISO } from '../src/lib/db';
import { parseUpiReceiptText, extractUtrFromText } from '../src/lib/upiReceiptParser';
import { createTransaction, createOrDeduplicateTransaction, guestLogin, getTransactions } from '../src/lib/api';

console.log('========================================================');
console.log('🔔 RUNNING UPI NOTIFICATION & CROSS-SOURCE DEDUP AUDIT');
console.log('========================================================');

const nowTs = Date.now();
const today = todayISO();

let passed = 0;

function pass(msg: string) {
  console.log(`✅ [PASS] ${msg}`);
  passed++;
}

// 1. Notification Parsing Tests (PhonePe, GPay, Paytm, Bank apps + Promo Rejections)
const phonePeDebit = parsePaymentNotification({
  packageName: 'com.phonepe.app',
  title: 'Paid ₹20 to Chai Point',
  text: 'Payment of ₹20.00 to Chai Point successful via UPI',
  timestamp: nowTs,
});
assert.ok(phonePeDebit && phonePeDebit.amount === 20 && phonePeDebit.type === 'debit');
assert.strictEqual(phonePeDebit.merchant, 'Chai Point');
pass('PhonePe ₹20 debit notification parsed cleanly');

const gpayReceived = parsePaymentNotification({
  packageName: 'com.google.android.apps.nbu.paisa.user',
  title: 'Rahul Sharma paid you ₹500',
  text: 'Deposited to your HDFC Bank account',
  timestamp: nowTs,
});
assert.ok(gpayReceived && gpayReceived.amount === 500 && gpayReceived.type === 'credit');
assert.strictEqual(gpayReceived.merchant, 'Rahul Sharma');
pass('Google Pay incoming credit notification parsed cleanly');

const paytmSmall = parsePaymentNotification({
  packageName: 'net.one97.paytm',
  title: 'Paid ₹45.50 to Zomato',
  text: 'Paid via Paytm UPI from Kotak Bank A/c',
  timestamp: nowTs,
});
assert.ok(paytmSmall && paytmSmall.amount === 45.5 && paytmSmall.type === 'debit');
assert.strictEqual(paytmSmall.merchant, 'Zomato');
pass('Paytm ₹45.50 debit notification parsed cleanly');

const hdfcPush = parsePaymentNotification({
  packageName: 'com.snapwork.hdfc',
  title: 'Transaction Alert',
  text: 'Rs. 199.00 debited from A/c XX1234 to Spotify on 20-12-26. Avl Bal: Rs 12,000.00',
  timestamp: nowTs,
});
assert.ok(hdfcPush && hdfcPush.amount === 199 && hdfcPush.type === 'debit');
assert.strictEqual(hdfcPush.merchant, 'Spotify');
pass('Bank app push notification strips balance and parses exact amount');

// Reject non-transactional promo / request / failed / OTP alerts
assert.strictEqual(parsePaymentNotification({
  packageName: 'com.phonepe.app',
  title: 'Win up to ₹500 Cashback!',
  text: 'Claim your scratch card now before it expires',
  timestamp: nowTs,
}), null);
assert.strictEqual(parsePaymentNotification({
  packageName: 'com.google.android.apps.nbu.paisa.user',
  title: 'Payment request of ₹350 from Aman',
  text: 'Tap to pay ₹350 to Aman',
  timestamp: nowTs,
}), null);
assert.strictEqual(parsePaymentNotification({
  packageName: 'net.one97.paytm',
  title: 'Payment of ₹250 failed',
  text: 'Could not be completed due to bank timeout',
  timestamp: nowTs,
}), null);
assert.strictEqual(parsePaymentNotification({
  packageName: 'com.snapwork.hdfc',
  title: 'OTP Alert',
  text: 'Your OTP is 491820 for Rs. 500 transaction. Do not share.',
  timestamp: nowTs,
}), null);
pass('Promo scratch-cards, payment requests, failed txns & OTP notifications rejected');

// 2. Cross-Source Deduplication Tests (Quick Pay + Notification + SMS)
assert.strictEqual(merchantsMatch('ZOMATO', 'Zomato India'), true);
assert.strictEqual(merchantsMatch('Chai Point', 'Uber Rides'), false);
assert.strictEqual(isGenericMerchantLabel('UPI Payment'), true);
pass('Merchant token matching & generic label classification verified');

const existingNotificationTxn: DBTransaction = {
  id: 'tx-notif-1',
  date: today,
  merchant_raw: 'Paid ₹600 to Zomato',
  merchant_clean: 'Zomato',
  amount: 600,
  amount_paise: 60000,
  status: 'confirmed',
  currency: 'INR',
  category: 'Food & Dining',
  type: 'debit',
  source: 'auto_notification',
  created_at: new Date(nowTs).toISOString(),
};

// Bank SMS arriving 2 minutes later for same ₹600 payment with generic merchant -> MUST match as duplicate
const smsDupGeneric = findDuplicateTransaction(
  {
    amount: 600,
    date: today,
    merchant: 'UPI Payment',
    type: 'debit',
    timestampMs: nowTs + 2 * 60 * 1000,
    source: 'auto_sms',
  },
  [existingNotificationTxn]
);
assert.ok(smsDupGeneric && smsDupGeneric.id === 'tx-notif-1', 'Generic SMS within 5m must dedup against notification');
pass('Bank SMS with generic merchant deduplicated against push notification');

// Bank SMS arriving 5 minutes later with variant merchant name "Zomato Order" -> MUST match as duplicate
const smsDupVariant = findDuplicateTransaction(
  {
    amount: 600,
    date: today,
    merchant: 'Zomato Order',
    type: 'debit',
    timestampMs: nowTs + 5 * 60 * 1000,
    source: 'auto_sms',
  },
  [existingNotificationTxn]
);
assert.ok(smsDupVariant && smsDupVariant.id === 'tx-notif-1', 'Variant merchant within 15m must dedup');
pass('Bank SMS with variant merchant name deduplicated against push notification');

// Legitimate repeat purchase of ₹600 45 minutes later -> MUST NOT be marked duplicate
const repeatLater = findDuplicateTransaction(
  {
    amount: 600,
    date: today,
    merchant: 'Zomato',
    type: 'debit',
    timestampMs: nowTs + 45 * 60 * 1000,
    source: 'auto_notification',
  },
  [existingNotificationTxn]
);
assert.strictEqual(repeatLater, null, 'Same-amount purchase 45m later must be kept as separate expense');
pass('Separate purchase with same amount outside 15m window preserved');

// Live IndexedDB cross-source dedup & generic enrichment check
await db.transactions.clear();
await guestLogin('Dedup Tester');
await createTransaction({
  date: today,
  merchant: 'UPI Payment',
  amount: 240,
  type: 'debit',
  source: 'quick_pay',
});
// Notification arrives immediately with real merchant "Starbucks" -> enriches existing row instead of duplicating!
await createTransaction({
  date: today,
  merchant: 'Starbucks',
  amount: 240,
  type: 'debit',
  source: 'auto_notification',
});
const finalTxns = await getTransactions();
assert.strictEqual(finalTxns.length, 1, 'Quick Pay + Notification for same ₹240 must produce 1 transaction');
assert.strictEqual(finalTxns[0].merchant_clean, 'Starbucks', 'Generic Quick Pay merchant must upgrade cleanly to Starbucks');
pass('End-to-end IndexedDB cross-source dedup & merchant enrichment verified');

// 3. 1-Tap Shared UPI Receipt Parsing & UTR Zero-Duplicate Protection
const gpayScreenshotOcr = `
Paid to
Chai Point
chaipoint@okicici
?20
Completed • 27 Dec 2026, 12:15 PM
UPI transaction ID
436219847120
To: Chai Point
From: HDFC Bank ••••1234
`;
const parsedGpayReceipt = parseUpiReceiptText(gpayScreenshotOcr, '', nowTs);
assert.ok(parsedGpayReceipt && parsedGpayReceipt.status === 'parsed');
assert.strictEqual(parsedGpayReceipt.amount, 20, 'GPay OCR with dropped/garbled ₹ symbol must still extract ₹20');
assert.strictEqual(parsedGpayReceipt.merchant, 'Chai Point');
assert.strictEqual(parsedGpayReceipt.utr, '436219847120');
pass('GPay receipt OCR screenshot parsed accurately even with ?20 glyph');

const phonePeReceiptOcr = `
Transaction Successful
27 Dec 2026 at 12:18 PM
Paid to
Mohan Tea Stall
₹150.00
UTR: 636129481023
`;
const parsedPhonePeReceipt = parseUpiReceiptText(phonePeReceiptOcr, '', nowTs);
assert.ok(parsedPhonePeReceipt && parsedPhonePeReceipt.status === 'parsed');
assert.strictEqual(parsedPhonePeReceipt.amount, 150);
assert.strictEqual(parsedPhonePeReceipt.merchant, 'Mohan Tea Stall');
assert.strictEqual(parsedPhonePeReceipt.utr, '636129481023');
pass('PhonePe receipt OCR screenshot & UTR extracted cleanly');

const gpayHeaderlessPersonOcr = `
Rohan Verma
+91 98765 43210
₹20
Completed • 29 Dec 2026
From: Aasim (HDFC Bank)
Banking name: ROHAN VERMA
`;
const parsedPersonReceipt = parseUpiReceiptText(gpayHeaderlessPersonOcr, '', nowTs);
assert.ok(parsedPersonReceipt && parsedPersonReceipt.status === 'parsed');
assert.strictEqual(parsedPersonReceipt.amount, 20);
assert.strictEqual((parsedPersonReceipt.merchant || '').toLowerCase(), 'rohan verma', 'Must extract recipient Rohan Verma instead of sender HDFC/Aasim');

const sharedTextOnly = parseUpiReceiptText('', 'Paid ₹75 to Priya Sharma using Google Pay', nowTs);
assert.ok(sharedTextOnly && sharedTextOnly.status === 'parsed');
assert.strictEqual(sharedTextOnly.amount, 75);
assert.strictEqual(sharedTextOnly.merchant, 'Priya Sharma');
pass('Recipient personal name & headerless/banking-name GPay receipts parsed cleanly');

// OCR misreads of ₹ glyph ('F20', dropped ₹ completely with phone number in between)
const gpayMisreadGlyphOcr = `
To Ananya Shop
F45.50
Completed • 30 Dec 2026
UPI transaction ID: 901234567890
`;
const parsedMisread = parseUpiReceiptText(gpayMisreadGlyphOcr, '', nowTs);
assert.ok(parsedMisread && parsedMisread.status === 'parsed', 'OCR misread F45.50 must still parse');
assert.strictEqual(parsedMisread.amount, 45.5);
assert.strictEqual(parsedMisread.merchant, 'Ananya Shop');
assert.strictEqual(parsedMisread.utr, '901234567890');

const gpayDroppedSymbolOcr = `
Vikram General Store
+91 98765 43210
20
Pay again
Completed • 30 Dec 2026, 2:05 AM
`;
const parsedDropped = parseUpiReceiptText(gpayDroppedSymbolOcr, '', nowTs);
assert.ok(parsedDropped && parsedDropped.status === 'parsed', 'Standalone 20 without ₹ symbol must still parse');
assert.strictEqual(parsedDropped.amount, 20);
assert.strictEqual(parsedDropped.merchant, 'Vikram General Store');
pass('ML Kit OCR dropped/misread ₹ glyph and multi-line receipt layouts parsed accurately');

const failedReceipt = parseUpiReceiptText('Payment Failed\nPaid to Zomato\n₹300', '', nowTs);
assert.ok(failedReceipt && failedReceipt.status === 'failed');
pass('Failed UPI receipt rejected safely');

// UTR-based dedup across Receipt Share -> Bank SMS even outside 15m or with different merchant string
await db.transactions.clear();
const r1 = await createOrDeduplicateTransaction({
  date: today,
  merchant: parsedGpayReceipt.merchant!,
  amount: parsedGpayReceipt.amount!,
  type: parsedGpayReceipt.type,
  source: 'receipt_share',
  sms_hash: parsedGpayReceipt.receiptHash,
  utr: parsedGpayReceipt.utr,
});
assert.strictEqual(r1.deduplicated, false, 'First shared receipt must insert fresh txn');

// Now share same receipt again + receive Bank SMS later with same UTR and generic merchant -> 0 duplicates!
const r2SameShare = await createOrDeduplicateTransaction({
  date: today,
  merchant: 'Chai Point',
  amount: 20,
  type: 'debit',
  source: 'receipt_share',
  sms_hash: parsedGpayReceipt.receiptHash,
  utr: '436219847120',
});
assert.strictEqual(r2SameShare.deduplicated, true, 'Re-sharing same receipt must deduplicate');

const r3SmsWithSameUtr = await createOrDeduplicateTransaction({
  date: today,
  merchant: 'UPI Payment',
  amount: 20,
  type: 'debit',
  source: 'auto_sms',
  sms_hash: 'sms_hash_chai_20',
  utr: extractUtrFromText('Sent Rs.20.00 From HDFC A/C *1234 Refno 436219847120'),
});
assert.strictEqual(r3SmsWithSameUtr.deduplicated, true, 'Bank SMS sharing UTR with receipt share must deduplicate');
const afterShareTxns = await getTransactions();
assert.strictEqual(afterShareTxns.length, 1, 'Receipt Share + Re-share + Bank SMS must yield strictly 1 transaction');
pass('Shared UPI receipt UTR dedup guarantees zero duplicates across all sources');

// Quick Chip after Receipt Share must dedup, while two manual cash ₹20 chips must both stay logged
const chipAfterShare = await createOrDeduplicateTransaction({
  date: today,
  merchant: 'Chai & Snacks',
  category: 'Chai & Snacks',
  amount: 20,
  type: 'debit',
  source: 'quick_chip',
});
assert.strictEqual(chipAfterShare.deduplicated, true, '2-tap ₹20 chip right after ₹20 receipt share must not double-log');

await db.transactions.clear();
const cash1 = await createOrDeduplicateTransaction({
  date: today,
  merchant: 'Chai & Snacks',
  category: 'Chai & Snacks',
  amount: 20,
  type: 'debit',
  source: 'quick_chip',
});
const cash2 = await createOrDeduplicateTransaction({
  date: today,
  merchant: 'Chai & Snacks',
  category: 'Chai & Snacks',
  amount: 20,
  type: 'debit',
  source: 'quick_chip',
});
assert.strictEqual(cash1.deduplicated, false);
assert.strictEqual(cash2.deduplicated, false, 'Two intentional manual cash ₹20 chip entries must both be kept');
const cashTxns = await getTransactions();
assert.strictEqual(cashTxns.length, 2, 'Manual cash repeats remain supported while automated cross-source duplicates block');
pass('Quick-chip dedup vs automated sources (while preserving manual cash repeats) verified');

console.log(`\n========================================================`);
console.log(`🏁 NOTIFICATION & DEDUP TESTS: ${passed} PASSED, 0 FAILED (TOTAL: ${passed})`);
console.log(`========================================================\n`);
