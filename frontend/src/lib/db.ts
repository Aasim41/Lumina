import Dexie, { type Table } from 'dexie';
import { formatLocalDate } from './utils';

// ── Type definitions ──────────────────────────────────────────────

export interface DBUser {
  id?: string;
  name: string;
  email: string;
  age?: number;
  dob?: string;            // ISO date string
  monthly_budget?: number;
  budget_days?: number;
  last_budget_update?: string;
  vault_balance: number;
  preferred_currency: string;
  user_persona?: string;
  current_streak: number;
  last_logged_date?: string;
  unlocked_badges: string;  // JSON string array
  avatar_url?: string;
  groq_api_key?: string;
  created_at: string;       // ISO datetime
}

export interface DBTransaction {
  id?: string;
  user_id?: string;
  sms_hash?: string;
  date: string;             // ISO date string  YYYY-MM-DD
  merchant_raw: string;
  merchant_clean: string;
  amount: number;
  amount_paise?: number; // Integer paise (e.g. ₹100.50 -> 10050)
  status?: 'confirmed' | 'pending' | 'cancelled'; // Pending payment confirmation status
  currency: string;
  original_amount?: number;
  category: string;
  type?: 'debit' | 'credit';
  utr?: string;             // UPI Transaction ID / Bank Ref No for exact cross-source dedup
  source: string;           // 'csv_upload' | 'manual_entry' | 'receipt_share' | 'auto_notification' | 'auto_sms' | 'auto_stealth'
  created_at: string;
}

export interface DBSubscription {
  id?: string;
  merchant: string;
  amount: number;
  amount_paise?: number; // Integer paise (e.g. ₹100.50 -> 10050)
  status?: 'confirmed' | 'pending' | 'cancelled'; // Pending payment confirmation status
  billing_day: number;
  created_at: string;
}

export interface DBCategoryBudget {
  id?: string;
  category: string;
  amount: number;
  amount_paise?: number; // Integer paise (e.g. ₹100.50 -> 10050)
  status?: 'confirmed' | 'pending' | 'cancelled'; // Pending payment confirmation status
  rollover_balance: number;
  month_updated?: string;   // ISO date – first of month
  created_at: string;
}

export interface DBWishlistItem {
  id?: string;
  name: string;
  price: number;
  priority: string;         // 'high' | 'medium' | 'low'
  is_purchased: string;     // 'true' | 'false'
  image_url?: string;
  link_url?: string;
  created_at: string;
}

export interface DBSplitBill {
  id?: string;
  title: string;
  total_amount: number;
  date: string;
  category: string;
  payer_name: string;
  source_tx_id?: string;
  original_amount?: number;
  user_share?: number;
  created_at: string;
}

export interface DBSplitMember {
  id?: string;
  bill_id: string;
  name: string;
  share_amount: number;
  is_paid: string;          // 'true' | 'false'
  created_at: string;
}

export interface DBDebt {
  id?: string;
  name: string;
  total_amount: number;
  paid_amount: number;
  interest_rate?: number;
  next_emi_date?: string;
  created_at: string;
}

export interface DBInvestment {
  id?: string;
  name: string;
  ticker?: string;
  asset_class: string;
  quantity: number;
  average_buy_price: number;
  invested_amount: number;
  created_at: string;
}

export interface DBGoal {
  id?: string;
  name: string;
  target_amount: number;
  saved_amount: number;
  target_date?: string;
  icon: string;
  created_at: string;
}

// ── Database class ────────────────────────────────────────────────

class SmartExpenseDB extends Dexie {
  users!: Table<DBUser, string>;
  transactions!: Table<DBTransaction, string>;
  subscriptions!: Table<DBSubscription, string>;
  categoryBudgets!: Table<DBCategoryBudget, string>;
  wishlistItems!: Table<DBWishlistItem, string>;
  splitBills!: Table<DBSplitBill, string>;
  splitMembers!: Table<DBSplitMember, string>;
  debts!: Table<DBDebt, string>;
  investments!: Table<DBInvestment, string>;
  goals!: Table<DBGoal, string>;

  constructor() {
    super('SmartExpenseDB');

    this.version(1).stores({
      users:           'id',
      transactions:    'id, date, category, merchant_clean, source',
      subscriptions:   'id',
      categoryBudgets: 'id, category',
      wishlistItems:   'id',
      splitBills:      'id',
      splitMembers:    'id, bill_id',
      debts:           'id',
      investments:     'id',
      goals:           'id',
    });

    this.version(2).stores({
      transactions:    'id, date, category, merchant_clean, source, sms_hash',
      goals:           'id, created_at',
    });

    this.version(3).stores({
      transactions:    'id, date, category, merchant_clean, source, sms_hash, type',
    });

    this.version(4).stores({
      transactions:    'id, date, category, merchant_clean, source, sms_hash, type, status',
    });
  }
}

// Singleton instance
export const db = new SmartExpenseDB();

// ── Helpers ───────────────────────────────────────────────────────

export function generateId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  // Fallback UUID v4
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function toLocalDateStr(d: Date = new Date()): string {
  return formatLocalDate(d);
}

export function nowISO(): string {
  return new Date().toISOString();
}

export function todayISO(): string {
  return formatLocalDate(new Date());
}

export function toPaise(rupees: number): number {
  return Math.round(Number(rupees || 0) * 100);
}

export function fromPaise(paise: number): number {
  return Math.round(Number(paise || 0)) / 100;
}

export function calcRoundUpPaise(amount: number): number {
  const paise = toPaise(Math.abs(Number(amount) || 0));
  if (paise <= 0) return 0;
  const remainder = paise % 1000; // ₹10 = 1000 paise
  return remainder === 0 ? 0 : 1000 - remainder;
}

export function calcEligibleRoundUpPaise(amount: number): number {
  const paise = toPaise(Math.abs(Number(amount) || 0));
  // Skip micro/test transactions below ₹10 so a ₹1 payment doesn't trigger a ₹9 (900%) round-up
  if (paise < 1000) return 0;
  return calcRoundUpPaise(amount);
}

/**
 * Computes a subtle, spend-proportional daily stealth savings range (in ₹).
 * Stays ₹0 below ₹25 spent today, scales gently (~1%–2.5% of spend), and caps at ₹30.
 */
export function calcStealthRange(spentRupees: number): { min: number; max: number } {
  if (!Number.isFinite(spentRupees) || spentRupees < 25) return { min: 0, max: 0 };
  const min = Math.min(15, Math.max(1, Math.floor(spentRupees * 0.01)));
  const max = Math.min(30, Math.max(min, Math.round(spentRupees * 0.025)));
  return { min, max };
}

export function splitPaiseEqually(totalRupees: number, count: number): number[] {
  if (count <= 0) return [];
  const totalPaise = toPaise(totalRupees);
  const base = Math.floor(totalPaise / count);
  let remainder = totalPaise % count;

  const result: number[] = [];
  for (let i = 0; i < count; i++) {
    const sharePaise = base + (remainder > 0 ? 1 : 0);
    if (remainder > 0) remainder--;
    result.push(fromPaise(sharePaise));
  }
  return result;
}
