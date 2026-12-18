import type { PaymentMode, Transaction } from '../types';

const INVISIBLE_CHARS_REGEX = /[\u034f\u200b-\u200f\ufeff\u00ad]+/g;

function cleanText(text: string): string {
  return text.replace(INVISIBLE_CHARS_REGEX, ' ');
}

const CARD_MASK_PATTERNS: RegExp[] = [
  /(?:\b(?:credit|debit|rupay|visa|mastercard|amex|diners|corporate|business)\s+card|\bcard)\s*(?:no\.?|number)?\s*(?:ending(?:\s+(?:with|in))?\s*[:#-]?\s*(?:[xX*]+[-\s]*)?|(?:no\.?|number)\s*[:#-]?\s*(?:[xX*]+[-\s]*)?|[xX*]+[-\s]*)(\d{4})\b/i,
  /(?:\bcc\b|\bdc\b)\s*(?:ending(?:\s+(?:with|in))?\s*[:#-]?\s*(?:[xX*]+[-\s]*)?|[xX*]+[-\s]*)(\d{4})\b/i,
  /\b(?:visa|mastercard|rupay|amex|diners)\s+[xX*]{2,}[-\s]*(\d{4})\b/i,
];

const ACCOUNT_MASK_PATTERNS: RegExp[] = [
  /(?:a\/c|acct|account|\bac\b)\s*(?:no\.?|number)?\s*[:#-]?\s*(?:ending(?:\s+(?:with|in))?\s*[:#-]?\s*(?:[xX*]+[-\s]*)?|[xX*]+[-\s]*)(\d{3,4})\b/i,
  /\blinked\s+(?:to\s+)?(?:bank\s+)?(?:a\/c|acct|account)\s*(?:no\.?)?\s*[:#-]?\s*(?:[xX*]+[-\s]*)?(\d{3,4})\b/i,
];

const SENDER_VPA_PATTERN =
  /(?:\b(?:debited\s+from|from|your|linked)\s+(?:vpa|upi\s*id))\s*[:#-]?\s*([a-z0-9._-]{2,40}@[a-z0-9.-]{2,30})\b/i;

function matchFirstGroup(text: string, patterns: RegExp[]): string | null {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      return match[1].trim();
    }
  }
  return null;
}

export function normalizePaymentInstrumentInput(
  raw: string | null | undefined
): string | null {
  if (!raw) return null;
  const trimmed = cleanText(raw).replace(/\s+/g, ' ').trim();
  if (!trimmed) return null;

  const purelyMaskDigits = trimmed.match(/^[xX*•.\-\s]{0,6}(\d{3,4})$/);
  if (purelyMaskDigits?.[1]) {
    return `••${purelyMaskDigits[1]}`;
  }

  return trimmed.slice(0, 80);
}

export function extractInstrumentIdentifierFromText(
  text: string,
  paymentMode?: PaymentMode
): string | null {
  const cleaned = cleanText(text || '');
  if (!cleaned.trim()) return null;

  const isCardMode = paymentMode === 'Credit Card' || paymentMode === 'Debit Card';

  if (isCardMode) {
    const cardDigits = matchFirstGroup(cleaned, CARD_MASK_PATTERNS);
    if (cardDigits) return `••${cardDigits}`;
    const acctDigits = matchFirstGroup(cleaned, ACCOUNT_MASK_PATTERNS);
    if (acctDigits) return `••${acctDigits}`;
  } else {
    const acctDigits = matchFirstGroup(cleaned, ACCOUNT_MASK_PATTERNS);
    if (acctDigits) return `••${acctDigits}`;
    const cardDigits = matchFirstGroup(cleaned, CARD_MASK_PATTERNS);
    if (cardDigits) return `••${cardDigits}`;
  }

  if (paymentMode === 'UPI' || !paymentMode) {
    const senderVpa = cleaned.match(SENDER_VPA_PATTERN);
    if (senderVpa?.[1]) {
      return senderVpa[1].toLowerCase().slice(0, 80);
    }
  }

  return null;
}

export interface ResolvedPaymentInstrument {
  instrumentKey: string;
  label: string;
  bankName: string;
  paymentMode: PaymentMode;
  accountMask: string | null;
}

export function resolveTransactionInstrument(
  tx: Pick<
    Transaction,
    'bank_name' | 'payment_mode' | 'payment_instrument' | 'raw_email_snippet' | 'notes'
  >
): ResolvedPaymentInstrument {
  const bankName = (tx.bank_name || 'Bank').trim() || 'Bank';
  const paymentMode = tx.payment_mode || 'Other';

  const explicit = normalizePaymentInstrumentInput(tx.payment_instrument);
  const extracted =
    explicit ??
    extractInstrumentIdentifierFromText(
      `${tx.raw_email_snippet || ''}\n${tx.notes || ''}\n${bankName}`,
      paymentMode
    );

  if (extracted) {
    const maskMatch = extracted.match(/^••(\d{3,4})$/);
    if (maskMatch?.[1]) {
      const digits = maskMatch[1];
      const accountMask = `••${digits}`;
      return {
        instrumentKey: `${paymentMode}|${bankName.toLowerCase()}|${digits}`,
        label: `${bankName} · ${paymentMode} ${accountMask}`,
        bankName,
        paymentMode,
        accountMask,
      };
    }

    const normalizedCustom = extracted.toLowerCase();
    const containsBank = normalizedCustom.includes(bankName.toLowerCase());
    const label = containsBank
      ? `${extracted} · ${paymentMode}`
      : `${bankName} · ${paymentMode} (${extracted})`;

    return {
      instrumentKey: `${paymentMode}|${bankName.toLowerCase()}|${normalizedCustom}`,
      label,
      bankName,
      paymentMode,
      accountMask: extracted,
    };
  }

  return {
    instrumentKey: `${paymentMode}|${bankName.toLowerCase()}|general`,
    label: `${bankName} · ${paymentMode}`,
    bankName,
    paymentMode,
    accountMask: null,
  };
}
