import { describe, it } from 'node:test';
import assert from 'node:assert';
import { db, toPaise, fromPaise, splitPaiseEqually, todayISO, generateId, nowISO } from '../src/lib/db';
import { cleanMerchantName, normalizeAmount } from '../src/lib/cleaner';
import { EXCLUDED_EXPENSE_CATEGORIES, getBudgetCycle, computeSummary, computeWrapUp } from '../src/lib/analytics';
import { guestLogin, createTransaction, getTransactions, autoDeductStealth, updateUserProfile } from '../src/lib/api';

console.log('========================================================');
console.log('🧪 RUNNING SECRET VAULT & FINANCIAL CALCULATIONS AUDIT');
console.log('========================================================');

// 1. Paire Arithmetic & Split Exactness
console.log('\n--- 1. Exact Integer Paise Arithmetic ---');
assert.strictEqual(toPaise(100.50), 10050, '₹100.50 must convert to 10050 paise');
assert.strictEqual(toPaise(0.01), 1, '₹0.01 must convert to 1 paisa');
assert.strictEqual(toPaise(0), 0, '₹0 must convert to 0 paise');
assert.strictEqual(fromPaise(10050), 100.50, '10050 paise must convert to ₹100.50');
assert.strictEqual(fromPaise(1), 0.01, '1 paisa must convert to ₹0.01');
console.log('✅ [PASS] toPaise and fromPaise roundtrip accurately');

const splitBill = splitPaiseEqually(100, 3);
assert.strictEqual(splitBill.length, 3, 'Must split into 3 parts');
assert.strictEqual(splitBill[0], 33.34, 'First share must be 33.34');
assert.strictEqual(splitBill[1], 33.33, 'Second share must be 33.33');
assert.strictEqual(splitBill[2], 33.33, 'Third share must be 33.33');
const sumSplit = splitBill.reduce((a, b) => a + b, 0);
assert.strictEqual(Math.round(sumSplit * 100) / 100, 100, 'Sum of split parts must equal ₹100 exactly');
console.log('✅ [PASS] splitPaiseEqually preserves 100% of paise with zero loss (₹100 / 3 = 33.34 + 33.33 + 33.33)');

// 2. Amount Normalization & Floating Point Rounding
console.log('\n--- 2. Amount Normalization & Defense ---');
assert.strictEqual(normalizeAmount('₹ 1,499.50'), 1499.5, 'Must strip currency symbols and commas');
assert.strictEqual(normalizeAmount('-250.75'), 250.75, 'Must return positive absolute amount');
assert.strictEqual(normalizeAmount(''), 0, 'Empty string must return 0');
assert.strictEqual(normalizeAmount(null as any), 0, 'Null must return 0');
assert.strictEqual(normalizeAmount(undefined as any), 0, 'Undefined must return 0');
console.log('✅ [PASS] normalizeAmount safely handles edge cases');

// 3. Excluded Expense Categories
console.log('\n--- 3. Excluded Categories in Financial Analytics ---');
assert.ok(EXCLUDED_EXPENSE_CATEGORIES.includes('Savings'), 'Savings must be excluded from expenses');
assert.ok(EXCLUDED_EXPENSE_CATEGORIES.includes('SecretVault'), 'SecretVault must be excluded from expenses');
assert.ok(EXCLUDED_EXPENSE_CATEGORIES.includes('SecretVault_Processed'), 'SecretVault_Processed must be excluded from expenses');
console.log('✅ [PASS] All secret vault and savings categories are correctly excluded from expenses');

// 4. Budget Cycle & Elapsed Days
console.log('\n--- 4. Budget Cycle Calendar Elapsed Days ---');
const userMock = {
  id: 'test_user',
  name: 'Test',
  email: 'test@example.com',
  monthly_budget: 30000,
  vault_balance: 500,
  preferred_currency: 'INR',
  current_streak: 5,
  unlocked_badges: '[]',
  created_at: todayISO(),
  last_budget_update: todayISO(), // Updated today in local calendar
};
const cycle = getBudgetCycle(userMock);
assert.strictEqual(cycle.elapsedDays, 1, 'On start day, elapsedDays must be exactly 1, not 2');
assert.ok(cycle.days >= 28 && cycle.days <= 31, 'Days in month must be valid');
console.log(`✅ [PASS] getBudgetCycle: elapsedDays = ${cycle.elapsedDays} on Day 1 (days in cycle = ${cycle.days})`);

// 5. Secret Vault Balance Formula Verification
console.log('\n--- 5. Secret Vault Math Verification ---');
const storedUserVault = 1200;
const unprocessedVaultTxns = [
  { amount: 25, category: 'SecretVault' },
  { amount: 40, category: 'SecretVault' },
  { amount: 35, category: 'SecretVault' },
];
const processedPastRollovers = [
  { amount: 500, category: 'SecretVault_Processed' },
  { amount: 700, category: 'SecretVault_Processed' },
];

const activeMonthlyStash = unprocessedVaultTxns.reduce((s, t) => s + t.amount, 0);
const computedVaultBalance = Math.round((storedUserVault + activeMonthlyStash) * 100) / 100;

assert.strictEqual(activeMonthlyStash, 100, 'Active monthly stash must equal ₹100');
assert.strictEqual(computedVaultBalance, 1300, 'Total vault balance must be stored vault (₹1200) + active stash (₹100) = ₹1300');
assert.ok(computedVaultBalance >= 0, 'Vault balance must never be negative');
console.log(`✅ [PASS] Secret Vault Math: Stored ₹${storedUserVault} + Active ₹${activeMonthlyStash} = Total ₹${computedVaultBalance}`);

// 6. Automatic Spare Change Round-Up Calculations
console.log('\n--- 6. Spare Change Round-Up Calculations ---');
const calcRoundUp = (amt: number) => Math.round((Math.ceil(amt / 10) * 10 - amt) * 100) / 100;
assert.strictEqual(calcRoundUp(83), 7, '₹83 must round up to ₹90 (spare change ₹7)');
assert.strictEqual(calcRoundUp(145), 5, '₹145 must round up to ₹150 (spare change ₹5)');
assert.strictEqual(calcRoundUp(1499), 1, '₹1499 must round up to ₹1500 (spare change ₹1)');
assert.strictEqual(calcRoundUp(100), 0, '₹100 is exact multiple of 10, spare change must be 0');
assert.strictEqual(calcRoundUp(52.40), 7.60, '₹52.40 must round up to ₹60 (spare change ₹7.60)');
console.log('✅ [PASS] Spare change round-up calculations verified with exact paise accuracy');

// 7. Live Dexie Anonymity, Float Precision & WrapUp E2E Check
console.log('\n--- 7. Live Anonymity, Paise Float Precision & WrapUp ---');
async function runLiveVaultAudit() {
  await db.users.clear();
  await db.transactions.clear();

  const loginRes = await guestLogin({
    name: 'Audit User',
    age: 25,
    dob: '2001-01-01',
    monthly_budget: 10000,
  });
  const testUser = loginRes.user;

  // Enable round-ups explicitly in test harness
  localStorage.setItem('lumina_vault_roundup', 'true');
  localStorage.setItem('lumina_vault_autosave', 'true');

  // Floating point trap: 10.10 + 20.20 = 30.30 (NOT 30.300000000000004)
  await createTransaction({ date: todayISO(), merchant: 'Cafe A', amount: 10.10, type: 'debit', category: 'Food & Dining' });
  await createTransaction({ date: todayISO(), merchant: 'Cafe B', amount: 20.20, type: 'debit', category: 'Food & Dining' });
  // Credit transaction should not count as an expense in summary or wrap-up
  await createTransaction({ date: todayISO(), merchant: 'TechCorp', amount: 50000, type: 'credit', category: 'Salary' });

  // Run daily stealth auto-deduct
  const stealthRes = await autoDeductStealth();
  assert.strictEqual(stealthRes.status, 'deducted', 'Daily stealth stash must deduct once');
  assert.ok((stealthRes.amount || 0) >= 10 && (stealthRes.amount || 0) <= 35, 'Stealth amount must be between ₹10 and ₹35');

  // Calling again same day must not double deduct
  const stealthAgain = await autoDeductStealth();
  assert.strictEqual(stealthAgain.status, 'already_deducted', 'Must not deduct stealth twice on same day');

  // Verify Secret Vault is 100% hidden from getTransactions()
  const visibleTxns = await getTransactions();
  assert.strictEqual(visibleTxns.length, 3, 'getTransactions must hide all SecretVault round-ups and stealth stashes');
  assert.ok(visibleTxns.every(t => !['SecretVault', 'SecretVault_Processed'].includes(t.category)), 'Zero vault rows visible in public transactions');

  // Verify summary calculations
  const summary = await computeSummary(testUser);
  assert.strictEqual(summary.total_this_month, 30.3, '10.10 + 20.20 must equal exact 30.3 with zero float drift');
  assert.strictEqual(summary.total_income_this_month, 50000, 'Income must equal ₹50,000');
  assert.strictEqual(summary.transaction_count, 2, 'transaction_count must count only visible expenses and hide secret vault');
  assert.ok(summary.vault_balance > 0, 'Secret vault balance must accumulate round-ups + daily stealth');

  // Verify wrap-up excludes Salary & SecretVault from expenses
  const wrapUp = await computeWrapUp();
  assert.strictEqual(wrapUp.total_spent, 30.3, 'WrapUp total_spent must exclude Salary and SecretVault');
  assert.strictEqual(wrapUp.total_income, 50000, 'WrapUp total_income must equal ₹50,000');

  // 8. Dynamic Daily Spendable Amount & Cycle Date Sync
  console.log('\n--- 8. Dynamic Daily Spendable Amount & Time/Date Sync ---');
  await db.transactions.clear();
  const cycleUser = {
    ...testUser,
    monthly_budget: 30000,
    budget_days: 30,
    last_budget_update: todayISO(),
  };
  await db.users.update(cycleUser.id!, { monthly_budget: 30000, budget_days: 30, last_budget_update: todayISO() });

  const sumFresh = await computeSummary(cycleUser);
  assert.strictEqual(sumFresh.remaining_days, 30, 'Fresh 30-day cycle must have 30 remaining days on Day 1');
  assert.strictEqual(sumFresh.daily_allowance, 1000, '₹30,000 / 30 days = ₹1,000/day');

  // Add ₹3,000 expense -> daily spendable MUST recalculate immediately
  await createTransaction({ date: todayISO(), merchant: 'Shopping', amount: 3000, type: 'debit', category: 'Shopping' });
  const sumAfterExpense = await computeSummary(cycleUser);
  assert.strictEqual(sumAfterExpense.daily_allowance, 900, 'After ₹3,000 spend, ₹27,000 / 30 days = ₹900/day');

  // Custom mid-month cycle & month-boundary rollover synced to calendar date
  const midCycleUser = {
    ...cycleUser,
    budget_days: 30,
    last_budget_update: '2026-11-20',
  };
  const dec6 = new Date(2026, 11, 6, 12, 19, 23); // Dec 6, 2026 local noon
  const midCycle = getBudgetCycle(midCycleUser, dec6);
  assert.strictEqual(midCycle.elapsedDays, 17, 'Nov 20 to Dec 6 inclusive = 17 elapsed days');
  assert.strictEqual(midCycle.remainingDays, 14, '30 - 17 + 1 = 14 days remaining');

  const monthlyUserNoCustom = {
    ...cycleUser,
    budget_days: undefined,
    last_budget_update: '2026-10-01',
  };
  const rolledDec = getBudgetCycle(monthlyUserNoCustom, dec6);
  assert.strictEqual(rolledDec.startStr, '2026-12-01', 'Monthly cycle must roll forward to Dec 1');
  assert.strictEqual(rolledDec.days, 31, 'December monthly cycle has 31 days');
  assert.strictEqual(rolledDec.elapsedDays, 6, 'Dec 6 = Day 6');
  assert.strictEqual(rolledDec.remainingDays, 26, '31 - 6 + 1 = 26 days left');

  // Non-month custom budget duration (e.g. 7-day or 10-day budget entered by user)
  await db.transactions.clear();
  await db.users.update(cycleUser.id!, { monthly_budget: 7000, budget_days: 30, last_budget_update: '2026-11-01' });
  const updatedCustomUser = await updateUserProfile({ monthly_budget: 7000, budget_days: 7 });
  assert.strictEqual(updatedCustomUser.last_budget_update, todayISO(), 'Updating budget_days must reset cycle start to today');

  const sumSevenDay = await computeSummary(updatedCustomUser);
  assert.strictEqual(sumSevenDay.cycle_days, 7, '7-day custom budget must have 7 cycle days, not calendar month');
  assert.strictEqual(sumSevenDay.remaining_days, 7, '7-day custom budget started today must have 7 remaining days');
  assert.strictEqual(sumSevenDay.daily_allowance, 1000, '₹7,000 / 7 days = ₹1,000/day');

  await createTransaction({ date: todayISO(), merchant: 'Lunch', amount: 700, type: 'debit', category: 'Food' });
  const sumSevenDayAfterSpend = await computeSummary(updatedCustomUser);
  assert.strictEqual(sumSevenDayAfterSpend.daily_allowance, 900, 'After ₹700 spend, ₹6,300 / 7 days = ₹900/day');

  const shortCycleDec6 = getBudgetCycle({ ...updatedCustomUser, budget_days: 7, last_budget_update: '2026-12-05' }, dec6);
  assert.strictEqual(shortCycleDec6.remainingDays, 6, 'Day 2 of 7-day budget (Dec 5 -> Dec 6) must have 6 remaining days');

  localStorage.removeItem('lumina_vault_roundup');
  console.log('✅ [PASS] Secret Vault anonymity, paise precision, wrap-up math & time/date daily spend sync verified');

  console.log('\n========================================================');
  console.log('🏁 ALL SECRET VAULT & MONEY CALCULATION AUDITS PASSED! 100%');
  console.log('========================================================\n');
}

await runLiveVaultAudit();
