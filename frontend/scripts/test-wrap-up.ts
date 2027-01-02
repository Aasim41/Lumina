import assert from 'node:assert';
import { getWrapUpWindow, computeWrapUp } from '../src/lib/analytics';
import { getWrapUp, guestLogin, createTransaction } from '../src/lib/api';
import { db, generateId, nowISO, todayISO, type DBTransaction } from '../src/lib/db';

console.log('========================================================');
console.log('📊 RUNNING MONTHLY SUMMARY / WRAP-UP REGRESSION SUITE');
console.log('========================================================');

let passed = 0;
function pass(msg: string) {
  console.log(`✅ [PASS] ${msg}`);
  passed++;
}

async function run() {
  // 1. Window availability & rollover dates
  const dec30 = getWrapUpWindow(new Date(2026, 11, 30));
  assert.strictEqual(dec30.isAvailable, true);
  assert.strictEqual(dec30.monthName, 'December');
  assert.strictEqual(dec30.periodStartStr, '2026-12-01');
  assert.strictEqual(dec30.periodEndStr, '2026-12-30');
  pass('getWrapUpWindow opens 2 days before December end');

  const jan2 = getWrapUpWindow(new Date(2027, 0, 2));
  assert.strictEqual(jan2.isAvailable, true);
  assert.strictEqual(jan2.isPreviousMonth, true);
  assert.strictEqual(jan2.monthName, 'December');
  assert.strictEqual(jan2.periodStartStr, '2026-12-01');
  assert.strictEqual(jan2.periodEndStr, '2026-12-31');
  assert.strictEqual(jan2.totalDaysTracked, 31);
  pass('getWrapUpWindow rolls back cleanly to December on Jan 1-2');

  const midMonth = getWrapUpWindow(new Date(2026, 11, 15));
  assert.strictEqual(midMonth.isAvailable, false);
  pass('getWrapUpWindow stays locked mid-month');

  // 2. computeWrapUp on Dec 30 with timestamps, exclusions, credits, pending/cancelled
  const sampleTxns: DBTransaction[] = [
    {
      id: generateId(),
      date: '2026-12-30T15:45:00.000Z',
      merchant_raw: 'Swiggy Instamart',
      merchant_clean: 'Swiggy',
      amount: 450,
      currency: 'INR',
      category: 'Food & Dining',
      type: 'debit',
      source: 'receipt_share',
      created_at: nowISO(),
    },
    {
      id: generateId(),
      date: '2026-12-10',
      merchant_raw: 'Zomato Order',
      merchant_clean: 'Zomato',
      amount: 350,
      currency: 'INR',
      category: 'Food & Dining',
      type: 'debit',
      source: 'manual_entry',
      created_at: nowISO(),
    },
    {
      id: generateId(),
      date: '2026-12-10',
      merchant_raw: 'Swiggy',
      merchant_clean: 'Swiggy',
      amount: 100,
      currency: 'INR',
      category: 'Food & Dining',
      type: 'debit',
      source: 'manual_entry',
      created_at: nowISO(),
    },
    {
      id: generateId(),
      date: '2026-12-05',
      merchant_raw: 'Pending UPI',
      merchant_clean: 'Pending Merchant',
      amount: 9999,
      currency: 'INR',
      category: 'Shopping',
      type: 'debit',
      status: 'pending',
      source: 'auto_notification',
      created_at: nowISO(),
    },
    {
      id: generateId(),
      date: '2026-12-05',
      merchant_raw: 'Spare Change Stash',
      merchant_clean: 'Spare Change Stash',
      amount: 50,
      currency: 'INR',
      category: 'SecretVault',
      type: 'debit',
      source: 'auto_roundup',
      created_at: nowISO(),
    },
    {
      id: generateId(),
      date: '2026-12-01',
      merchant_raw: 'Salary Credit',
      merchant_clean: 'Employer',
      amount: 5000,
      currency: 'INR',
      category: 'Salary',
      type: 'credit',
      source: 'manual_entry',
      created_at: nowISO(),
    },
    {
      id: generateId(),
      date: '2026-11-20',
      merchant_raw: 'Amazon',
      merchant_clean: 'Amazon',
      amount: 1200,
      currency: 'INR',
      category: 'Shopping',
      type: 'debit',
      source: 'manual_entry',
      created_at: nowISO(),
    },
  ];

  const decWrap = await computeWrapUp(sampleTxns, new Date(2026, 11, 30));
  assert.strictEqual(decWrap.month, 'December');
  assert.strictEqual(decWrap.total_spent, 900);
  assert.strictEqual(decWrap.total_income, 5000);
  assert.strictEqual(decWrap.net_savings, 4100);
  assert.strictEqual(decWrap.top_category, 'Food & Dining');
  assert.strictEqual(decWrap.biggest_splurge_merchant, 'Swiggy');
  assert.strictEqual(decWrap.biggest_splurge_amount, 450);
  assert.strictEqual(decWrap.top_merchant.name, 'Swiggy');
  assert.strictEqual(decWrap.top_merchant.count, 2);
  assert.strictEqual(decWrap.no_spend_days, 28); // 30 days minus 2 spend dates (Dec 10, Dec 30)
  assert.strictEqual(decWrap.is_positive_savings, true);
  assert.strictEqual(decWrap.savings_vs_last_month, 300); // 1200 Nov - 900 Dec
  pass('computeWrapUp aggregates timestamps, excludes pending/vault, and tracks top stats');

  // 3. computeWrapUp on Jan 2 still reads full December data
  const janRolloverWrap = await computeWrapUp(sampleTxns, new Date(2027, 0, 2));
  assert.strictEqual(janRolloverWrap.month, 'December');
  assert.strictEqual(janRolloverWrap.total_spent, 900);
  assert.strictEqual(janRolloverWrap.no_spend_days, 29); // 31 Dec days - 2 spend days
  pass('computeWrapUp on Jan 2 summarizes full December period accurately');

  // 4. Empty transactions safety
  const emptyWrap = await computeWrapUp([], new Date(2026, 11, 30));
  assert.strictEqual(emptyWrap.total_spent, 0);
  assert.strictEqual(emptyWrap.top_category_percentage, 0);
  assert.ok(emptyWrap.archetype?.title);
  pass('computeWrapUp handles empty transaction history safely');

  // 5. End-to-end Dexie + api.ts getWrapUp integration (use active window date so Day 1-2 rollover matches!)
  await db.delete();
  await db.open();
  await guestLogin({ name: 'Tester', age: 25, dob: '2001-01-01', monthly_budget: 15000 });
  const activeWrapDate = getWrapUpWindow().periodEndStr;
  await createTransaction({ date: activeWrapDate, merchant: 'Blue Tokai', amount: 280, category: 'Food & Dining' });
  const liveWrap = await getWrapUp();
  assert.strictEqual(liveWrap.total_spent, 280);
  assert.strictEqual(liveWrap.biggest_splurge_merchant, 'Blue Tokai');
  pass('api.ts getWrapUp reads live cached IndexedDB transactions cleanly');

  console.log(`\n🎉 ALL ${passed} WRAP-UP & MONTH SUMMARY TESTS PASSED!`);
  process.exit(0);
}

run().catch(err => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
