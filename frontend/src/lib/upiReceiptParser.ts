import { toLocalDateStr } from './db';

export interface ParsedReceiptShare {
  status: 'parsed' | 'failed';
  amount?: number;
  merchant?: string;
  date: string;
  type: 'debit' | 'credit';
  utr?: string;
  receiptHash: string;
  timestampMs: number;
  rawText: string;
}

const FAILED_RECEIPT_PATTERN = /\b(?:payment\s+failed|transaction\s+failed|declined|unsuccessful|could\s+not\s+be\s+completed|timed\s+out)\b/i;

const UTR_PATTERNS = [
  /(?:upi\s*(?:transaction|txn)\s*id|utr(?:\s*no\.?)?|upi\s*ref(?:\s*no\.?)?|ref(?:erence)?\s*(?:no\.?|id)|refno)[:\s#-]*\n?\s*([0-9]{10,16}|[A-Za-z][A-Za-z0-9]{9,24})/i,
  /\bUPI[:/-]([0-9]{10,16})\b/i,
];

const CURRENCY_AMOUNT_PATTERNS = [
  /(?:₹|rs\.?|re\.?|inr\.?)\s*([0-9,]+(?:\.[0-9]{1,2})?)/i,
  /(?:you\s+paid|paid|sent|received|amount|total)\s*[:=-]?\s*(?:₹|rs\.?|re\.?|inr\.?)?\s*([0-9,]+(?:\.[0-9]{1,2})?)\b/i,
];

const IGNORE_MERCHANT_LINE = /^(?:to|from|paid\s+to|sent\s+to|received\s+from|paying|completed|successful|payment\s+successful|transaction\s+successful|paid\s+successfully|debited\s+from|credited\s+to|transfer\s+details|upi\s+transaction\s+id|google\s+transaction\s+id|transaction\s+id|utr|ref.*|banking\s+name|verified\s+name|powered\s+by.*|share.*|check\s+balance|split\s+expense|pay\s+again|done|google\s+pay|gpay|phonepe|paytm|bhim|cred|amazon\s+pay|upi\s+lite)$/i;
const BANK_NOISE_LINE = /^(?:(?:hdfc|sbi|icici|axis|kotak|pnb|bob|canara|union|indusind|idfc|yes|federal)\s*(?:bank)?(?:\s+\d{4})?|x{2,}\d{2,4}|\*{2,}\d{2,4}|•+\d{2,4})$/i;

export function extractUtrFromText(text: string): string | undefined {
  if (!text) return undefined;
  for (const pat of UTR_PATTERNS) {
    const m = text.match(pat);
    if (m && m[1]) {
      const cleaned = m[1].trim().toUpperCase();
      if (cleaned.length >= 8 && cleaned.length <= 24) {
        return cleaned;
      }
    }
  }
  return undefined;
}

function hashReceipt(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = ((hash << 5) - hash) + seed.charCodeAt(i);
    hash |= 0;
  }
  return `rcpt_${Math.abs(hash).toString(36)}`;
}

function parseReceiptAmount(lines: string[], fullText: string): number | null {
  // 1. Explicit currency symbol anywhere in text (skip balance/limit/cashback/phone/UTR noise)
  const sanitized = fullText
    .replace(/(?:avl\.?|available|closing|updated)\s*(?:a\/c\s*)?bal(?:ance)?[:\s-]*(?:rs\.?|inr\.?|₹)?\s*[0-9,]+(?:\.[0-9]{1,2})?/gi, ' ')
    .replace(/\b(?:win|upto|up\s*to|cashback)\s*(?:₹|rs\.?)?\s*[0-9,]+/gi, ' ')
    .replace(/(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/g, ' ')
    .replace(/\b\d{1,2}:\d{2}\s*(?:am|pm)?\b/gi, ' ');

  for (const pat of CURRENCY_AMOUNT_PATTERNS) {
    const m = sanitized.match(pat);
    if (m && m[1]) {
      const val = parseFloat(m[1].replace(/,/g, ''));
      if (!isNaN(val) && val > 0 && val < 500000) {
        return val;
      }
    }
  }

  const hasReceiptContext = /\b(?:upi|completed|paid|payment|successful|phonepe|google\s*pay|gpay|paytm|bhim|utr|transaction\s*id|sent|received|debited|credited)\b|@/i.test(fullText);

  // 2. Fallback for ML Kit Latin OCR dropping or misreading ₹ as ?, F, T, t, z on hero amount line
  const sanitizedLines = sanitized
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  for (let i = 0; i < sanitizedLines.length; i++) {
    const line = sanitizedLines[i];
    const misread = line.match(/^[₹?*•]\s*([0-9]{1,6}(?:,[0-9]{2,3})*(?:\.[0-9]{1,2})?)$/);
    const glyphMisread = hasReceiptContext
      ? line.match(/^[FfTtZz]\s*([0-9]{1,6}(?:,[0-9]{2,3})*(?:\.[0-9]{1,2})?)$/)
      : null;
    const standalone = line.match(/^([0-9]{1,6}(?:,[0-9]{2,3})*(?:\.[0-9]{1,2})?)$/);

    const rawMatch = misread || glyphMisread || standalone;
    if (!rawMatch) continue;
    const rawNum = rawMatch[1].replace(/,/g, '');
    const val = parseFloat(rawNum);
    if (isNaN(val) || val <= 0 || val >= 500000) continue;
    if (/^\d{4}$/.test(rawNum) && val >= 2020 && val <= 2035) continue;

    // Inspect +-3 surrounding lines OR accept hero number when receipt context is explicit
    const windowLines = sanitizedLines.slice(Math.max(0, i - 3), Math.min(sanitizedLines.length, i + 4)).join(' ');
    if (hasReceiptContext && (misread || glyphMisread || /\b(?:paid|to|completed|successful|received|from|debited|pay\s+again|@)\b/i.test(windowLines))) {
      return val;
    }
  }

  return null;
}

function cleanMerchantLine(raw: string): string {
  return raw
    .replace(/^(?:paid\s+to|sent\s+to|paying|payee(?:\s+name)?|beneficiary|to|received\s+from|from|banking\s+name|verified\s+name)[:\s-]+/i, '')
    .replace(/\b(?:using\s+(?:google\s+pay|gpay|phonepe|paytm|bhim|upi)|via\s+(?:google\s+pay|gpay|phonepe|paytm|bhim|upi)|on\s+upi)\b.*$/i, '')
    .replace(/\([^)]*bank[^)]*\)/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '')
    .trim();
}

function isUsableMerchantCandidate(candidate: string): boolean {
  if (!candidate || candidate.length < 2) return false;
  if (/^[₹+?0-9]/.test(candidate)) return false;
  if (candidate.includes('@')) return false;
  if (IGNORE_MERCHANT_LINE.test(candidate) || BANK_NOISE_LINE.test(candidate)) return false;
  if (/^\d{1,2}[:/.-]\d{1,2}/.test(candidate)) return false;
  return /[A-Za-z]{2,}/.test(candidate);
}

function extractReceiptMerchant(lines: string[], fullText: string, type: 'debit' | 'credit'): string {
  // 1. Inline sentence format ("Paid ₹20 to Chai Point using Google Pay", "Rahul paid you ₹500")
  if (type === 'credit') {
    const paidYou = fullText.match(/^([A-Za-z][A-Za-z0-9\s.&'_-]{1,38}?)\s+(?:paid|sent)\s+you\b/im);
    if (paidYou && paidYou[1]) {
      const candidate = cleanMerchantLine(paidYou[1]);
      if (isUsableMerchantCandidate(candidate)) return candidate.slice(0, 48);
    }
    const receivedInline = fullText.match(/\b(?:received|credited)\s+(?:₹|rs\.?|re\.?|inr\.?)?\s*[0-9,]+(?:\.[0-9]{1,2})?\s+from\s+([^\n|!.]+)/i);
    if (receivedInline && receivedInline[1]) {
      const candidate = cleanMerchantLine(receivedInline[1]);
      if (isUsableMerchantCandidate(candidate)) return candidate.slice(0, 48);
    }
  } else {
    const paidInline = fullText.match(/\b(?:paid|sent|transferred)\s+(?:₹|rs\.?|re\.?|inr\.?)?\s*[0-9,]+(?:\.[0-9]{1,2})?\s+to\s+([^\n|!.]+)/i);
    if (paidInline && paidInline[1]) {
      const candidate = cleanMerchantLine(paidInline[1]);
      if (isUsableMerchantCandidate(candidate)) return candidate.slice(0, 48);
    }
  }

  // 2. Explicit receipt labels (debit: Paid to / To / Payee / Beneficiary; credit: Received from / From)
  const blockHeaderPat =
    type === 'credit'
      ? /^(?:received\s+from|from|paid\s+by|sender)[:\s]*$/i
      : /^(?:paid\s+to|sent\s+to|transferred\s+to|to|paying|payee(?:\s+name)?|beneficiary|receiver|merchant)[:\s]*$/i;
  const inlineHeaderPat =
    type === 'credit'
      ? /^(?:received\s+from|from|paid\s+by|sender)\s*[:=-]\s*(.+)$/i
      : /^(?:paid\s+to|sent\s+to|transferred\s+to|to|payee(?:\s+name)?|beneficiary|receiver|merchant)\s*[:=-]?\s+(.+)$/i;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (blockHeaderPat.test(line)) {
      for (let offset = 1; offset <= 2 && i + offset < lines.length; offset++) {
        const candidate = cleanMerchantLine(lines[i + offset]);
        if (isUsableMerchantCandidate(candidate)) {
          return candidate.slice(0, 48);
        }
      }
    }
    const inline = line.match(inlineHeaderPat);
    if (inline && inline[1]) {
      const candidate = cleanMerchantLine(inline[1]);
      if (isUsableMerchantCandidate(candidate)) {
        return candidate.slice(0, 48);
      }
    }
  }

  // 3. Banking / Verified name line (common on GPay / PhonePe receipts for recipient)
  for (const line of lines) {
    const bankNameMatch = line.match(/^(?:banking\s+name|verified\s+name)\s*[:=-]?\s*(.+)$/i);
    if (bankNameMatch && bankNameMatch[1]) {
      const candidate = cleanMerchantLine(bankNameMatch[1]);
      if (isUsableMerchantCandidate(candidate)) {
        return candidate.slice(0, 48);
      }
    }
  }

  // 4. Headerless recipient name line placed directly above a VPA, +91 phone number, or ₹ amount line
  for (let i = 0; i < lines.length - 1; i++) {
    const candidate = cleanMerchantLine(lines[i]);
    const next = lines[i + 1].trim();
    const looksLikeRecipientContactOrAmount =
      /^(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}$/.test(next) ||
      /[a-zA-Z0-9._-]+@[a-zA-Z]+/.test(next) ||
      /^[₹?*•]?\s*[0-9,]+(?:\.[0-9]{1,2})?$/.test(next);
    if (looksLikeRecipientContactOrAmount && isUsableMerchantCandidate(candidate)) {
      return candidate.slice(0, 48);
    }
  }

  // 5. Fallback: VPA handle stem (e.g. "chaipoint@okicici" -> "Chaipoint")
  const vpaMatch = fullText.match(/\b([a-zA-Z][a-zA-Z0-9._-]{2,30})@[a-zA-Z]{2,15}\b/);
  if (vpaMatch && vpaMatch[1]) {
    const stem = vpaMatch[1].replace(/[._-]+/g, ' ').replace(/\bupi\b|\bpay\b/gi, '').trim();
    if (stem.length >= 3) {
      return stem.replace(/\b\w/g, c => c.toUpperCase()).slice(0, 48);
    }
  }

  return type === 'credit' ? 'Money Received' : 'UPI Payment';
}

export function parseUpiReceiptText(
  ocrText: string,
  sharedText: string = '',
  timestampMs: number = Date.now()
): ParsedReceiptShare | null {
  const fullText = [ocrText, sharedText].filter(Boolean).join('\n').trim();
  if (!fullText) return null;

  const date = toLocalDateStr(new Date(timestampMs));
  const utr = extractUtrFromText(fullText);

  if (FAILED_RECEIPT_PATTERN.test(fullText)) {
    return {
      status: 'failed',
      date,
      type: 'debit',
      utr,
      receiptHash: utr ? `utr_${utr}` : hashReceipt(fullText),
      timestampMs,
      rawText: fullText,
    };
  }

  const lines = fullText
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  const type: 'debit' | 'credit' =
    /\b(?:received\s+from|paid\s+you|money\s+received|credited\s+to)\b/i.test(fullText) &&
    !/\bpaid\s+to\b/i.test(fullText)
      ? 'credit'
      : 'debit';

  const amount = parseReceiptAmount(lines, fullText);
  if (!amount) return null;

  const merchant = extractReceiptMerchant(lines, fullText, type);
  const receiptHash = utr
    ? `utr_${utr}`
    : hashReceipt(`${date}|${amount}|${type}|${merchant.toLowerCase()}|${Math.floor(timestampMs / 60000)}`);

  return {
    status: 'parsed',
    amount,
    merchant,
    date,
    type,
    utr,
    receiptHash,
    timestampMs,
    rawText: fullText,
  };
}
