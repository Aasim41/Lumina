import assert from 'node:assert';
import { db, todayISO } from '../src/lib/db';
import { categorize, extractMerchantSignals, recordCategoryCorrection } from '../src/lib/categorizer';
import { learnedCategorizer } from '../src/lib/learnedCategorizer';
import { guestLogin, createTransaction, updateTransaction } from '../src/lib/api';

console.log('========================================================');
console.log('🧪 RUNNING SMART AUTO-CATEGORIZER ENGINE AUDIT');
console.log('========================================================');

// 1. Chai & Snacks dedicated classification vs Food & Dining
assert.strictEqual(categorize('Tapri Chai Stall'), 'Chai & Snacks', 'Tapri Chai Stall -> Chai & Snacks');
assert.strictEqual(categorize('Sharma Bakery & Snacks'), 'Chai & Snacks', 'Bakery & Snacks -> Chai & Snacks');
assert.strictEqual(categorize('Starbucks Coffee'), 'Chai & Snacks', 'Starbucks Coffee -> Chai & Snacks');
assert.strictEqual(categorize('Blue Tokai Coffee'), 'Chai & Snacks', 'Blue Tokai Coffee -> Chai & Snacks');
assert.strictEqual(categorize('Samosa Corner'), 'Chai & Snacks', 'Samosa Corner -> Chai & Snacks');
assert.strictEqual(categorize('Swiggy Order'), 'Food & Dining', 'Swiggy -> Food & Dining');
assert.strictEqual(categorize('Blinkit'), 'Food & Dining', 'Blinkit -> Food & Dining');
assert.strictEqual(categorize('Zepto'), 'Food & Dining', 'Zepto -> Food & Dining');
console.log('✅ [PASS] Chai & Snacks and Food & Dining deterministic classification verified');

// 2. Payment gateway & UPI VPA normalization
const rzpSig = extractMerchantSignals('RZP*SWIGGY BLR');
assert.strictEqual(rzpSig.cleaned.toLowerCase(), 'swiggy', 'RZP*SWIGGY BLR strips gateway prefix and city suffix');
assert.strictEqual(categorize('RZP*SWIGGY BLR'), 'Food & Dining', 'RZP*SWIGGY BLR -> Food & Dining');
assert.strictEqual(categorize('UPI/DR/432198/ZOMATO/HDFC'), 'Food & Dining', 'UPI slash-path extracts Zomato');
assert.strictEqual(categorize('uber.rides@okaxis'), 'Transport', 'UPI VPA stem extracts Uber -> Transport');
assert.strictEqual(categorize('netflix.india@hdfcbank'), 'Entertainment', 'UPI VPA stem extracts Netflix -> Entertainment');
console.log('✅ [PASS] Payment gateway wrapper & UPI VPA stripping verified');

// 3. Contextual heuristics (telecom plans, small QR micro-spend, rent, credit income/refund)
assert.strictEqual(categorize('Jio Prepaid Plan', 'debit', 'recharge for mobile 299', { amount: 299 }), 'Utilities', 'Prepaid recharge amount -> Utilities');
assert.strictEqual(categorize('paytmqr2810050501@paytm', 'debit', undefined, { amount: 30 }), 'Chai & Snacks', 'Small anonymous QR micro-spend ₹30 -> Chai & Snacks');
assert.strictEqual(categorize('flat rent landlord transfer', 'debit', 'monthly rent', { amount: 18000 }), 'Housing', 'Monthly rent heuristic -> Housing');
assert.strictEqual(categorize('Swiggy Refund', 'credit', 'Refund processed for order'), 'Refund', 'Credit refund -> Refund');
assert.strictEqual(categorize('TechCorp', 'credit', 'Salary credited via NEFT'), 'Salary', 'Credit salary -> Salary');
console.log('✅ [PASS] Contextual amount, QR, telecom, and credit classification verified');

// 4. Unseen human names stay Miscellaneous rather than getting hijacked by noisy 3-grams
assert.strictEqual(categorize('Rahul Verma'), 'Miscellaneous', 'Unknown P2P name defaults cleanly to Miscellaneous before training');
assert.strictEqual(categorize('Ramu Chacha'), 'Miscellaneous', 'Unknown name containing 3-gram substring "cha" does not misfire');
console.log('✅ [PASS] Noise resistance against false-positive 3-gram matches verified');

// 5. Learned ML persistence (classWordCounts + userOverrides survive full reload!)
localStorage.clear();
learnedCategorizer.reloadFromStorage();

recordCategoryCorrection('Brijwasi Vendor', 'Food & Dining');
learnedCategorizer.reloadFromStorage(); // Simulate cold app restart
assert.strictEqual(categorize('Brijwasi Vendor'), 'Food & Dining', 'Taught merchant override persists across cold reload');
const rawModel = JSON.parse(localStorage.getItem('lumina_learned_model_v1') || '{}');
assert.ok(Array.isArray(rawModel.classWordCounts) && rawModel.classWordCounts.length > 0, 'classWordCounts persisted to localStorage');
assert.ok(Array.isArray(rawModel.userOverrides) && rawModel.userOverrides.length > 0, 'userOverrides persisted to localStorage');
console.log('✅ [PASS] Learned ML classWordCounts and userOverrides persistence across restarts verified');

// 6. Historical Dexie lookup & live updateTransaction active learning
async function runHistoryAudit() {
  await db.users.clear();
  await db.transactions.clear();
  await db.subscriptions.clear();
  localStorage.clear();
  learnedCategorizer.reloadFromStorage();

  await guestLogin({
    name: 'Categorizer Tester',
    age: 26,
    dob: '2000-01-01',
    monthly_budget: 25000,
  });

  // Unknown merchant initially lands in Miscellaneous
  const t1 = await createTransaction({
    date: todayISO(),
    merchant: 'Anand Enterprises',
    amount: 450,
    type: 'debit',
  });
  assert.strictEqual(t1.category, 'Miscellaneous', 'Initially unknown local store starts as Miscellaneous');

  // User corrects category -> active learning stores it & reloads cleanly
  await updateTransaction(t1.id!, { category: 'Shopping' });
  learnedCategorizer.reloadFromStorage();

  // Subsequent transaction from the same vendor auto-categorizes accurately!
  const t2 = await createTransaction({
    date: todayISO(),
    merchant: 'Anand Enterprises',
    amount: 620,
    type: 'debit',
  });
  assert.strictEqual(t2.category, 'Shopping', 'Subsequent transaction inherits user-corrected category cleanly');

  console.log('✅ [PASS] Historical ledger lookup & active learning feedback verified');
  console.log('\n========================================================');
  console.log('🏁 ALL AUTO-CATEGORIZER TESTS PASSED! (21 ASSERTIONS)');
  console.log('========================================================\n');
}

await runHistoryAudit();
