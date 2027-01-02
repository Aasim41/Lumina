import { useEffect, useRef, useCallback } from 'react';
import { parseMultipleSMS, ParsedTransaction } from '@/lib/smsParser';
import { parsePaymentNotification, RawPaymentNotification } from '@/lib/notificationParser';
import { findDuplicateTransaction, isGenericMerchantLabel } from '@/lib/dedup';
import { parseUpiReceiptText, extractUtrFromText } from '@/lib/upiReceiptParser';
import { categorize, extractMerchantSignals } from '@/lib/categorizer';
import { normalizeOverrideKey } from '@/lib/learnedCategorizer';
import { cleanMerchantName, normalizeAmount } from '@/lib/cleaner';
import { db, DBTransaction, generateId, nowISO, toLocalDateStr, toPaise, fromPaise, calcEligibleRoundUpPaise } from '@/lib/db';
import { invalidateTransactionCache, isVaultRoundUpEnabled, createOrDeduplicateTransaction } from '@/lib/api';
import { isAuthenticated, getUser } from '@/lib/auth';
import { parseBillFromSMS, saveTrackedBill } from '@/lib/billTracker';
import { scheduleImmediateNotification } from '@/lib/notifications';
import { soundFX } from '@/lib/soundFx';
import toast from 'react-hot-toast';

const SMS_PARSER_VERSION = 'v6';
const SMS_BASELINE_KEY = 'lumina_sms_baseline_ts';

// One-time migration to clean up outdated SMS caches and re-sync cleanly
async function ensureParserMigration(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const currentVersion = localStorage.getItem('lumina_sms_parser_version');
    if (currentVersion === SMS_PARSER_VERSION) return;

    // Reset synced hashes cache to allow full re-sync of past 60 days
    localStorage.removeItem('lumina_synced_sms');
    localStorage.removeItem('lumina_last_sms_sync');
    localStorage.removeItem('lumina_transactions');
    localStorage.removeItem('lumina_summary');
    localStorage.removeItem('lumina_categories');
    localStorage.removeItem('lumina_trends');
    localStorage.setItem('lumina_sms_parser_version', SMS_PARSER_VERSION);

    window.dispatchEvent(new Event('lumina_refresh_data'));
  } catch (e) {
    console.warn('SMS parser migration warning:', e);
  }
}

// Get stored hashes of already-synced SMS to avoid duplicates
function getSyncedHashes(): Set<string> {
  try {
    const stored = localStorage.getItem('lumina_synced_sms');
    if (stored) return new Set(JSON.parse(stored));
  } catch {}
  return new Set();
}

function addSyncedHashes(hashes: string[]) {
  const existing = getSyncedHashes();
  hashes.forEach(h => existing.add(h));
  const arr = Array.from(existing);
  const trimmed = arr.slice(Math.max(0, arr.length - 5000));
  localStorage.setItem('lumina_synced_sms', JSON.stringify(trimmed));
}

function setLastSyncTime(time: number) {
  localStorage.setItem('lumina_last_sms_sync', String(time));
}

async function readSMSMessages(): Promise<Array<{ body: string; sender: string; date: string; timestampMs?: number }>> {
  try {
    const { Capacitor, registerPlugin } = await import('@capacitor/core');
    if (!Capacitor.isNativePlatform()) {
      return []; // Silently return empty on web
    }

    const NativeSms = registerPlugin<any>('NativeSms');

    // First-install safeguard: if permission was just granted and no baseline exists yet,
    // anchor the baseline to right now and do NOT backfill historical pre-install SMS.
    const storedBaseline = localStorage.getItem(SMS_BASELINE_KEY);
    if (!storedBaseline) {
      if (typeof NativeSms.requestPermission === 'function') {
        const perm = await NativeSms.requestPermission();
        if (!perm?.granted) return [];
      } else {
        await NativeSms.getSms();
      }
      localStorage.setItem(SMS_BASELINE_KEY, String(Date.now()));
      return [];
    }

    const baselineTs = parseInt(storedBaseline, 10) || Date.now();
    const sixtyDaysAgo = Date.now() - (60 * 24 * 60 * 60 * 1000);
    const minTimestamp = Math.max(sixtyDaysAgo, baselineTs);

    const result = await NativeSms.getSms({ sinceTimestamp: minTimestamp });
    if (!result || !result.smsList || !Array.isArray(result.smsList)) return [];

    return result.smsList
      .filter((sms: any) => {
        let smsTime = parseInt(sms.date || '0');
        if (smsTime > 0 && smsTime < 1e11) smsTime *= 1000;
        return smsTime >= minTimestamp;
      })
      .map((sms: any) => {
        let smsTime = parseInt(sms.date || '0');
        if (smsTime > 0 && smsTime < 1e11) smsTime *= 1000;
        if (!smsTime || isNaN(smsTime)) smsTime = Date.now();
        return {
          body: sms.body || '',
          sender: sms.address || '',
          date: toLocalDateStr(new Date(smsTime)),
          timestampMs: smsTime,
        };
      });
  } catch (e) {
    console.warn('SMS read failed (permission likely denied):', e);
    return [];
  }
}

async function readPendingNotifications(): Promise<RawPaymentNotification[]> {
  try {
    if (!isAuthenticated()) return [];
    const { Capacitor, registerPlugin } = await import('@capacitor/core');
    if (!Capacitor.isNativePlatform()) return [];
    const NativeNotification = registerPlugin<any>('NativeNotification');
    const res = await NativeNotification.drainPendingNotifications();
    return Array.isArray(res?.notifications) ? res.notifications : [];
  } catch {
    return [];
  }
}

export async function isNotificationAccessEnabled(): Promise<boolean> {
  try {
    const { Capacitor, registerPlugin } = await import('@capacitor/core');
    if (!Capacitor.isNativePlatform()) return false;
    const NativeNotification = registerPlugin<any>('NativeNotification');
    const res = await NativeNotification.isEnabled();
    return Boolean(res?.enabled);
  } catch {
    return false;
  }
}

export async function openNotificationAccessSettings(): Promise<boolean> {
  try {
    const { Capacitor, registerPlugin } = await import('@capacitor/core');
    if (!Capacitor.isNativePlatform()) return false;
    const NativeNotification = registerPlugin<any>('NativeNotification');
    await NativeNotification.openSettings();
    return true;
  } catch {
    return false;
  }
}

async function readPendingReceipts(): Promise<Array<{ ocrText: string; sharedText: string; shareHash: string; timestamp: number; nativeNotified?: boolean }>> {
  try {
    // CRITICAL: Never drain native SharedPreferences before user profile exists, or receipts are lost on cold start
    if (!isAuthenticated()) return [];
    const { Capacitor, registerPlugin } = await import('@capacitor/core');
    if (!Capacitor.isNativePlatform()) return [];
    const NativeReceiptShare = registerPlugin<any>('NativeReceiptShare');
    const res = await NativeReceiptShare.drainPendingReceipts();
    return Array.isArray(res?.receipts) ? res.receipts : [];
  } catch {
    return [];
  }
}

interface IncomingParsedEvent {
  amount: number;
  merchant: string;
  date: string;
  type: 'debit' | 'credit';
  hash: string;
  rawBody: string;
  source: 'auto_sms' | 'auto_notification' | 'receipt_share';
  timestampMs?: number;
  utr?: string;
}

async function syncTransactions(events: IncomingParsedEvent[]): Promise<{
  syncedCredits: number;
  syncedDebits: number;
  totalCreditAmount: number;
  totalDebitAmount: number;
  lastCreditMerchant: string;
  lastDebitMerchant: string;
}> {
  // 1. Fetch all current transactions and tracked subscriptions from IndexedDB in ONE parallel read
  const [allExistingTxns, subs] = await Promise.all([
    db.transactions.toArray(),
    db.subscriptions.toArray(),
  ]);
  const existingHashes = new Set(allExistingTxns.map(t => t.sms_hash).filter(Boolean));
  const cachedHashes = getSyncedHashes();

  // Filter parsed events to only those not already logged by hash
  const newTransactions = events.filter(t => !existingHashes.has(t.hash) && !cachedHashes.has(t.hash));

  if (newTransactions.length === 0) {
    return {
      syncedCredits: 0,
      syncedDebits: 0,
      totalCreditAmount: 0,
      totalDebitAmount: 0,
      lastCreditMerchant: '',
      lastDebitMerchant: '',
    };
  }

  // Build lookup of past confirmed merchant categories & tracked subscriptions
  const merchantCatCounts = new Map<string, Map<string, number>>();
  for (const existing of allExistingTxns) {
    if (!existing.category || existing.category === 'Miscellaneous' || ['SecretVault', 'SecretVault_Processed'].includes(existing.category)) {
      continue;
    }
    const sig = extractMerchantSignals(existing.merchant_clean || existing.merchant_raw || '');
    for (const rawKey of [existing.merchant_clean, existing.merchant_raw, sig.cleaned, sig.vpaStem]) {
      const key = normalizeOverrideKey(rawKey || '');
      if (!key) continue;
      let counts = merchantCatCounts.get(key);
      if (!counts) {
        counts = new Map();
        merchantCatCounts.set(key, counts);
      }
      counts.set(existing.category, (counts.get(existing.category) || 0) + 1);
    }
  }
  const knownMerchantCategories = new Map<string, string>();
  merchantCatCounts.forEach((counts, key) => {
    let bestCat = '';
    let bestCount = 0;
    counts.forEach((c, cat) => {
      if (c > bestCount) {
        bestCount = c;
        bestCat = cat;
      }
    });
    if (bestCat) knownMerchantCategories.set(key, bestCat);
  });
  const subscriptionMerchants = new Set<string>(
    subs.map(s => normalizeOverrideKey(s.merchant)).filter(Boolean)
  );

  // Pre-index pending transactions for O(1) matching
  const pendingTxns = allExistingTxns.filter(t => t.status === 'pending');
  const pendingUpdates: Array<{ id: string; changes: any }> = [];

  // Pre-index existing non-cancelled transactions for cross-source deduplication
  const existingKeySet = new Set(
    allExistingTxns
      .filter(t => t.status !== 'cancelled')
      .map(t => `${t.date}_${t.amount}_${(t.merchant_clean || '').toLowerCase().trim()}`)
  );

  let userId: string | undefined;
  try {
    const cachedUser = getUser();
    if (cachedUser?.id) {
      userId = cachedUser.id;
    } else {
      const dbUser = await db.users.toCollection().first();
      if (dbUser?.id) userId = dbUser.id;
    }
  } catch {}

  const txnsToInsert: DBTransaction[] = [];
  const newlySyncedHashes: string[] = [];

  let syncedCredits = 0;
  let syncedDebits = 0;
  let totalCreditAmount = 0;
  let totalDebitAmount = 0;
  let lastCreditMerchant = '';
  let lastDebitMerchant = '';

  for (const txn of newTransactions) {
    // A. Reconcile with pending manual/UPI payment
    const pendingIdx = pendingTxns.findIndex(p => Math.abs(p.amount - txn.amount) < 0.01);
    if (pendingIdx !== -1) {
      const matchedPending = pendingTxns[pendingIdx];
      pendingTxns.splice(pendingIdx, 1);
      if (matchedPending.id) {
        pendingUpdates.push({
          id: matchedPending.id,
          changes: {
            status: 'confirmed',
            sms_hash: txn.hash,
            merchant_raw: txn.merchant || matchedPending.merchant_raw,
          }
        });
        localStorage.removeItem('lumina_pending_payment');
        newlySyncedHashes.push(txn.hash);
        if (txn.type === 'credit') {
          syncedCredits++;
          totalCreditAmount += txn.amount;
        } else {
          syncedDebits++;
          totalDebitAmount += txn.amount;
        }
        continue;
      }
    }

    // B. Cross-source deduplication (Quick Pay, Receipt Share, Push Notification, Bank SMS)
    const cleanMerchant = cleanMerchantName(txn.merchant);
    const normAmount = normalizeAmount(txn.amount);
    const duplicate = findDuplicateTransaction(
      {
        amount: normAmount,
        date: txn.date,
        merchant: cleanMerchant,
        type: txn.type,
        timestampMs: txn.timestampMs,
        smsHash: txn.hash,
        utr: txn.utr,
        source: txn.source,
      },
      [...allExistingTxns, ...txnsToInsert]
    );

    if (duplicate) {
      const updates: Record<string, any> = {};
      if (txn.utr && !duplicate.utr) {
        updates.utr = txn.utr;
        duplicate.utr = txn.utr;
      }
      if (
        duplicate.id &&
        isGenericMerchantLabel(duplicate.merchant_clean || duplicate.merchant_raw) &&
        !isGenericMerchantLabel(cleanMerchant)
      ) {
        const betterCategory = categorize(txn.merchant, txn.type, txn.rawBody, {
          amount: txn.amount,
          knownMerchantCategories,
          subscriptionMerchants,
        });
        updates.merchant_raw = txn.merchant;
        updates.merchant_clean = cleanMerchant;
        updates.category = betterCategory;
        duplicate.merchant_raw = txn.merchant;
        duplicate.merchant_clean = cleanMerchant;
      }
      if (duplicate.id && Object.keys(updates).length > 0) {
        pendingUpdates.push({ id: duplicate.id, changes: updates });
      }
      newlySyncedHashes.push(txn.hash);
      continue;
    }

    const dedupeKey = `${txn.date}_${txn.amount}_${cleanMerchant.toLowerCase().trim()}`;
    if (cleanMerchant !== 'Upi Payment' && cleanMerchant !== 'Money Received' && existingKeySet.has(dedupeKey)) {
      newlySyncedHashes.push(txn.hash);
      continue;
    }
    existingKeySet.add(dedupeKey);

    const category = categorize(txn.merchant, txn.type, txn.rawBody, {
      amount: txn.amount,
      knownMerchantCategories,
      subscriptionMerchants,
    });

    txnsToInsert.push({
      id: generateId(),
      user_id: userId,
      sms_hash: txn.hash,
      utr: txn.utr,
      date: txn.date,
      merchant_raw: txn.merchant,
      merchant_clean: cleanMerchant,
      amount: normAmount,
      amount_paise: toPaise(normAmount),
      status: 'confirmed',
      currency: 'INR',
      category,
      type: txn.type,
      source: txn.source,
      created_at: txn.timestampMs ? new Date(txn.timestampMs).toISOString() : nowISO(),
    });

    newlySyncedHashes.push(txn.hash);

    if (txn.type === 'credit') {
      syncedCredits++;
      totalCreditAmount += normAmount;
      lastCreditMerchant = cleanMerchant;
    } else {
      syncedDebits++;
      totalDebitAmount += normAmount;
      lastDebitMerchant = cleanMerchant;
    }
  }

  // C. Atomic batch write to Dexie
  if (txnsToInsert.length > 0) {
    // Also queue anonymous spare-change round-ups for real SMS expenses
    const vaultRoundUpTxns: DBTransaction[] = [];
    if (isVaultRoundUpEnabled()) {
      for (const realTxn of txnsToInsert) {
        if (realTxn.type === 'debit' && !['Savings', 'SecretVault', 'SecretVault_Processed'].includes(realTxn.category)) {
          const roundUpPaise = calcEligibleRoundUpPaise(realTxn.amount);
          const roundUp = fromPaise(roundUpPaise);
          if (roundUpPaise > 0 && roundUpPaise < 1000) {
            vaultRoundUpTxns.push({
              id: generateId(),
              user_id: userId,
              sms_hash: `roundup_${realTxn.id}`,
              date: realTxn.date,
              merchant_raw: 'Spare Change Round-Up',
              merchant_clean: 'Spare Change Stash',
              amount: roundUp,
              amount_paise: roundUpPaise,
              currency: 'INR',
              category: 'SecretVault',
              type: 'debit',
              source: 'auto_roundup',
              created_at: nowISO(),
            });
          }
        }
      }
    }
    await db.transactions.bulkAdd([...txnsToInsert, ...vaultRoundUpTxns]);
  }

  // D. Update reconciled pending items
  if (pendingUpdates.length > 0) {
    await Promise.all(pendingUpdates.map(u => db.transactions.update(u.id, u.changes)));
  }

  if (newlySyncedHashes.length > 0) {
    addSyncedHashes(newlySyncedHashes);
  }

  // Invalidate UI caches and notify all components in ONE broadcast
  if (typeof window !== 'undefined' && (txnsToInsert.length > 0 || pendingUpdates.length > 0)) {
    invalidateTransactionCache();
  }

  setLastSyncTime(Date.now());

  return {
    syncedCredits,
    syncedDebits,
    totalCreditAmount,
    totalDebitAmount,
    lastCreditMerchant,
    lastDebitMerchant,
  };
}

// ── Global Singleton Auto-Track Engine ────────────────────────────────────────
// Prevents duplicate Capacitor listeners across routes and guarantees receipts
// shared while on any page (or with app closed) are logged cleanly once.

let globalSyncInFlight = false;
let globalLastSyncTs = 0;
let receiptDrainChain: Promise<void> = Promise.resolve();
let globalBridgeRefCount = 0;
const handledShareHashes = new Set<string>();
const syncListeners = new Set<(count: number) => void>();

function notifySyncListeners(count: number) {
  syncListeners.forEach(cb => {
    try {
      cb(count);
    } catch {}
  });
}

async function processSharedReceiptPayload(payload: any): Promise<boolean> {
  if (!payload || !isAuthenticated()) return false;
  const shareKey = String(payload.shareHash || '');
  if (shareKey && handledShareHashes.has(shareKey)) return false;

  const parsed = parseUpiReceiptText(
    payload.ocrText || '',
    payload.sharedText || '',
    payload.timestamp || Date.now()
  );

  if (!parsed) {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      toast('Could not read receipt amount — tap quick amount chip to log.');
      window.dispatchEvent(new CustomEvent('lumina_open_add_expense'));
    }
    return false;
  }

  if (parsed.status === 'failed') {
    if (shareKey) handledShareHashes.add(shareKey);
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      soundFX.playSoftThud();
      toast.error('Shared receipt shows a failed payment — not logged.');
    }
    return false;
  }

  try {
    const { transaction, deduplicated } = await createOrDeduplicateTransaction({
      date: parsed.date,
      merchant: parsed.merchant || 'UPI Payment',
      amount: parsed.amount!,
      type: parsed.type,
      source: 'receipt_share',
      sms_hash: parsed.receiptHash,
      utr: parsed.utr,
    });

    if (shareKey) handledShareHashes.add(shareKey);
    if (handledShareHashes.size > 300) {
      handledShareHashes.clear();
    }

    const prep = transaction.type === 'credit' ? 'from' : 'to';
    const merchantLabel = transaction.merchant_clean || 'UPI';

    // Always surface a real system notification when a shared receipt logs a new transaction
    if (!deduplicated && !payload.nativeNotified) {
      const title = transaction.type === 'credit' ? 'Money Received Logged' : 'Expense Logged';
      const body = `₹${transaction.amount.toLocaleString('en-IN')} ${prep} ${merchantLabel} logged via Share.`;
      await scheduleImmediateNotification(title, body, 5002);
    }

    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      if (deduplicated) {
        soundFX.playCoin();
        toast.success(
          `Already tracked ₹${transaction.amount.toLocaleString('en-IN')} (${merchantLabel}) — skipped duplicate`,
          { duration: 3500 }
        );
      } else {
        soundFX.playChaChing();
        toast.success(
          `⚡ Logged ₹${transaction.amount.toLocaleString('en-IN')} ${prep} ${merchantLabel}`,
          { duration: 4000 }
        );
      }
    }

    notifySyncListeners(deduplicated ? 0 : 1);
    return !deduplicated;
  } catch (err) {
    console.warn('Receipt share logging failed:', err);
    return false;
  }
}

function enqueueSerializedShareDrain(directPayload?: any): Promise<void> {
  receiptDrainChain = receiptDrainChain
    .then(async () => {
      if (!isAuthenticated()) return;
      if (directPayload) {
        await processSharedReceiptPayload(directPayload);
      }
      const list = await readPendingReceipts();
      for (const item of list) {
        await processSharedReceiptPayload(item);
      }
    })
    .catch(() => {});
  return receiptDrainChain;
}

async function runGlobalSync(isManual: boolean = false): Promise<void> {
  if (globalSyncInFlight) return;
  if (!isAuthenticated()) return;

  const now = Date.now();
  if (!isManual && (now - globalLastSyncTs) < 2500) {
    return;
  }
  globalLastSyncTs = now;
  globalSyncInFlight = true;

  let toastId: string | undefined;
  if (isManual) {
    toastId = toast.loading('Scanning SMS for transactions...');
  }

  try {
    await ensureParserMigration();
    // Serialize receipt share processing through the unified queue first
    await enqueueSerializedShareDrain();

    const [messages, rawNotifs] = await Promise.all([
      readSMSMessages(),
      readPendingNotifications(),
    ]);

    for (const msg of messages) {
      try {
        const bill = parseBillFromSMS(msg.body);
        if (bill) saveTrackedBill(bill);
      } catch {}
    }

    const parsedSms: IncomingParsedEvent[] = parseMultipleSMS(messages).map((s: ParsedTransaction) => ({
      amount: s.amount,
      merchant: s.merchant,
      date: s.date,
      type: s.type,
      hash: s.smsHash,
      rawBody: s.rawBody,
      source: 'auto_sms' as const,
      timestampMs: s.timestampMs,
      utr: extractUtrFromText(s.rawBody),
    }));

    const parsedNotifs: IncomingParsedEvent[] = [];
    for (const rawNotif of rawNotifs) {
      const p = parsePaymentNotification(rawNotif);
      if (p) {
        parsedNotifs.push({
          amount: p.amount,
          merchant: p.merchant,
          date: p.date,
          type: p.type,
          hash: p.notifHash,
          rawBody: p.rawText,
          source: 'auto_notification',
          timestampMs: p.timestampMs,
          utr: extractUtrFromText(p.rawText),
        });
      }
    }

    const parsed = [...parsedNotifs, ...parsedSms];
    if (parsed.length === 0) {
      if (isManual) {
        toast.dismiss(toastId);
        toast.success('All transactions are up to date');
      }
      return;
    }

    const {
      syncedCredits,
      syncedDebits,
      totalCreditAmount,
      totalDebitAmount,
      lastCreditMerchant,
      lastDebitMerchant,
    } = await syncTransactions(parsed);

    const totalCount = syncedCredits + syncedDebits;
    if (isManual) {
      toast.dismiss(toastId);
    }

    if (totalCount > 0) {
      soundFX.playChaChing();
      let notificationTitle = 'Transactions Tracked';
      let notificationBody = `Synced ${totalCount} new transaction${totalCount > 1 ? 's' : ''}.`;

      if (syncedCredits > 0 && syncedDebits === 0) {
        notificationTitle = 'Money Received';
        notificationBody = `₹${totalCreditAmount.toLocaleString('en-IN')} credited from ${lastCreditMerchant || 'UPI/Bank'}.`;
        toast.success(notificationBody, { duration: 4500 });
      } else if (syncedDebits > 0 && syncedCredits === 0) {
        notificationTitle = 'Expense Tracked';
        notificationBody = `₹${totalDebitAmount.toLocaleString('en-IN')} spent at ${lastDebitMerchant || 'merchant'}.`;
        toast.success(notificationBody, { duration: 4000 });
      } else {
        notificationTitle = 'Cash Flow Updated';
        notificationBody = `+₹${totalCreditAmount.toLocaleString('en-IN')} inflow (${syncedCredits}) & -₹${totalDebitAmount.toLocaleString('en-IN')} outflow (${syncedDebits}).`;
        toast.success(notificationBody, { duration: 4500 });
      }

      // Always post rich confirmation notification on Android when transactions are logged
      await scheduleImmediateNotification(notificationTitle, notificationBody, 5001);
      notifySyncListeners(totalCount);
    } else if (isManual) {
      toast.success('All transactions are up to date');
    }
  } catch (e: any) {
    console.warn('SMS sync error:', e);
    if (isManual) {
      toast.dismiss(toastId);
      toast.error('Could not sync SMS. Make sure SMS permission is allowed in Android Settings.');
    }
  } finally {
    globalSyncInFlight = false;
  }
}

export function initGlobalAutoTrack(): () => void {
  globalBridgeRefCount += 1;
  if (globalBridgeRefCount > 1) {
    return () => {
      globalBridgeRefCount = Math.max(0, globalBridgeRefCount - 1);
    };
  }

  let smsHandle: any = null;
  let notifHandle: any = null;
  let shareHandle: any = null;
  let isCancelled = false;

  const initialReceiptTimer = setTimeout(() => {
    if (!isCancelled) {
      enqueueSerializedShareDrain();
    }
  }, 350);

  const initialSyncTimer = setTimeout(() => {
    if (!isCancelled && typeof window !== 'undefined' && localStorage.getItem('lumina_sms_disclosure_seen') === 'true') {
      runGlobalSync(false);
    }
  }, 1100);

  const interval = setInterval(() => {
    if (!isCancelled && typeof window !== 'undefined' && localStorage.getItem('lumina_sms_disclosure_seen') === 'true') {
      runGlobalSync(false);
    }
  }, 15 * 60 * 1000);

  const handleVisibility = () => {
    if (isCancelled || document.visibilityState !== 'visible') return;
    enqueueSerializedShareDrain();
    if (typeof window !== 'undefined' && localStorage.getItem('lumina_sms_disclosure_seen') === 'true') {
      runGlobalSync(false);
    }
  };
  document.addEventListener('visibilitychange', handleVisibility);

  (async () => {
    try {
      const { Capacitor, registerPlugin } = await import('@capacitor/core');
      if (Capacitor.isNativePlatform()) {
        const NativeSms = registerPlugin<any>('NativeSms');
        smsHandle = await NativeSms.addListener('smsReceived', () => {
          if (!isCancelled) runGlobalSync(false);
        });

        const NativeNotification = registerPlugin<any>('NativeNotification');
        notifHandle = await NativeNotification.addListener('upiNotificationReceived', () => {
          if (!isCancelled) runGlobalSync(false);
        });

        const NativeReceiptShare = registerPlugin<any>('NativeReceiptShare');
        shareHandle = await NativeReceiptShare.addListener('receiptShared', async (payload: any) => {
          if (!isCancelled) {
            await enqueueSerializedShareDrain(payload);
          }
        });

        await enqueueSerializedShareDrain();
      }
    } catch (err) {
      console.warn('Real-time auto-tracking listener setup:', err);
    }
  })();

  return () => {
    globalBridgeRefCount = Math.max(0, globalBridgeRefCount - 1);
    if (globalBridgeRefCount > 0) return;
    isCancelled = true;
    clearTimeout(initialReceiptTimer);
    clearTimeout(initialSyncTimer);
    clearInterval(interval);
    document.removeEventListener('visibilitychange', handleVisibility);
    if (smsHandle && typeof smsHandle.remove === 'function') smsHandle.remove();
    if (notifHandle && typeof notifHandle.remove === 'function') notifHandle.remove();
    if (shareHandle && typeof shareHandle.remove === 'function') shareHandle.remove();
  };
}

export function useSMSSync(onSyncComplete?: (count: number) => void) {
  useEffect(() => {
    if (!onSyncComplete) return;
    syncListeners.add(onSyncComplete);
    return () => {
      syncListeners.delete(onSyncComplete);
    };
  }, [onSyncComplete]);

  // Enable READ_SMS permission on fresh install without backfilling past SMS transactions
  const enableSMSPermission = useCallback(async (): Promise<boolean> => {
    try {
      const { Capacitor, registerPlugin } = await import('@capacitor/core');
      if (!Capacitor.isNativePlatform()) {
        localStorage.setItem(SMS_BASELINE_KEY, String(Date.now()));
        return true;
      }
      const NativeSms = registerPlugin<any>('NativeSms');
      let granted = false;
      if (typeof NativeSms.requestPermission === 'function') {
        const res = await NativeSms.requestPermission();
        granted = Boolean(res?.granted);
      } else {
        await NativeSms.getSms();
        granted = true;
      }
      if (granted && !localStorage.getItem(SMS_BASELINE_KEY)) {
        localStorage.setItem(SMS_BASELINE_KEY, String(Date.now()));
      }
      return granted;
    } catch {
      return false;
    }
  }, []);

  // Sequentially request all required runtime permissions (Notifications, SMS, Camera)
  // and automatically open Notification Access settings if not yet enabled.
  const enableAllPermissions = useCallback(async (): Promise<{
    sms: boolean;
    camera: boolean;
    notifications: boolean;
    notificationAccess: boolean;
  }> => {
    try {
      const { Capacitor, registerPlugin } = await import('@capacitor/core');
      if (!Capacitor.isNativePlatform()) {
        localStorage.setItem(SMS_BASELINE_KEY, String(Date.now()));
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('lumina_permissions_completed'));
        }
        return { sms: true, camera: true, notifications: true, notificationAccess: true };
      }

      const NativeSms = registerPlugin<any>('NativeSms');
      let sms = false;
      let camera = false;
      let notifications = false;

      if (typeof NativeSms.requestAllPermissions === 'function') {
        const res = await NativeSms.requestAllPermissions();
        sms = Boolean(res?.sms);
        camera = Boolean(res?.camera);
        notifications = Boolean(res?.notifications);
      } else {
        sms = await enableSMSPermission();
        try {
          const { LocalNotifications } = await import('@capacitor/local-notifications');
          const nRes = await LocalNotifications.requestPermissions();
          notifications = nRes.display === 'granted';
        } catch {}
      }

      if (sms && !localStorage.getItem(SMS_BASELINE_KEY)) {
        localStorage.setItem(SMS_BASELINE_KEY, String(Date.now()));
      }

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('lumina_permissions_completed'));
      }

      let notificationAccess = await isNotificationAccessEnabled();
      if (!notificationAccess) {
        await openNotificationAccessSettings();
        notificationAccess = await isNotificationAccessEnabled();
      }

      return { sms, camera, notifications, notificationAccess };
    } catch {
      return { sms: false, camera: false, notifications: false, notificationAccess: false };
    }
  }, [enableSMSPermission]);

  return {
    syncNow: (isManual: boolean = true) => runGlobalSync(isManual),
    enableSMSPermission,
    enableAllPermissions,
  };
}
