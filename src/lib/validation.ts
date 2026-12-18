import {
  normalizeAlertThresholdPct,
  normalizeBudgetTarget,
} from './budget';
import {
  EXPENSE_CATEGORIES,
  PAYMENT_MODES,
  type ExpenseCategory,
  type ForwardingStatus,
  type PaymentMode,
  type Transaction,
  type UserProfile,
  type WebhookLogEntry,
} from '../types';

// Constants synchronized verbatim with firebase-blueprint.json & firestore.rules
export const BLUEPRINT_PATTERNS = {
  id: /^[a-zA-Z0-9_\-]+$/,
  currency: /^[A-Z]{3,8}$/,
  dateYyyyMmDd: /^(|\d{4}-\d{2}-\d{2})$/,
} as const;

export const BLUEPRINT_LIMITS = {
  idMin: 1,
  idMax: 128,
  emailMin: 3,
  emailMax: 254,
  displayNameMax: 120,
  forwardingStatusMax: 32,
  isoTimestampMax: 64,
  dateKeyMax: 16,
  messageIdMax: 256,
  amountMax: 100_000_000,
  currencyMin: 3,
  currencyMax: 8,
  txTypeMax: 10,
  merchantMin: 1,
  merchantMax: 120,
  categoryMax: 40,
  paymentModeMax: 24,
  bankNameMin: 1,
  bankNameMax: 80,
  paymentInstrumentMax: 80,
  snippetMax: 500,
  parserSourceMin: 1,
  parserSourceMax: 64,
  notesMax: 300,
  subjectMax: 300,
  detailMax: 500,
} as const;

const VALID_FORWARDING_STATUSES: ReadonlySet<ForwardingStatus> = new Set([
  'NOT_STARTED',
  'PENDING_VERIFICATION',
  'VERIFICATION_LINK_READY',
  'VERIFIED',
  'FILTER_ACTIVE',
  'WORKSPACE_BLOCKED',
]);

const VALID_SYNC_OUTCOMES: ReadonlySet<WebhookLogEntry['outcome']> = new Set([
  'verification_captured',
  'transaction_saved',
  'duplicate_ignored',
  'non_transaction_ignored',
  'user_not_found',
  'parse_error',
]);

export function sanitizeFirestoreId(raw: string, prefix = 'doc'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '_');
  const candidate = cleaned.length > 0 ? cleaned : prefix;
  return candidate.slice(0, BLUEPRINT_LIMITS.idMax);
}

export function buildDeterministicGmailTxId(messageId: string): string {
  const suffix = messageId.replace(/^gmail:/, '');
  const sanitized = `tx_gmail_${suffix.replace(/[^a-zA-Z0-9_\-]/g, '_')}`;
  return sanitized.slice(0, BLUEPRINT_LIMITS.idMax);
}

export function buildDeterministicSyncLogId(prefix: string, uniqueSeed: string): string {
  const combined = `${prefix}_${uniqueSeed.replace(/[^a-zA-Z0-9_\-]/g, '_')}`;
  return combined.slice(0, BLUEPRINT_LIMITS.idMax);
}

export function isValidBlueprintId(value: string): boolean {
  return (
    value.length >= BLUEPRINT_LIMITS.idMin &&
    value.length <= BLUEPRINT_LIMITS.idMax &&
    BLUEPRINT_PATTERNS.id.test(value)
  );
}

export function sanitizeUserProfileFields(profile: UserProfile) {
  const uid = sanitizeFirestoreId(profile.id, 'user');
  const email = (profile.email || 'user@gmail.com')
    .trim()
    .toLowerCase()
    .slice(0, BLUEPRINT_LIMITS.emailMax);
  const display_name = (profile.display_name || '').trim().slice(0, BLUEPRINT_LIMITS.displayNameMax);
  const forwarding_status: ForwardingStatus = VALID_FORWARDING_STATUSES.has(
    profile.forwarding_status
  )
    ? profile.forwarding_status
    : 'NOT_STARTED';
  const last_synced_at = (profile.last_synced_at || '').slice(0, BLUEPRINT_LIMITS.isoTimestampMax);
  const rawDailyDate = (profile.last_daily_sync_date || '').slice(0, BLUEPRINT_LIMITS.dateKeyMax);
  const last_daily_sync_date = BLUEPRINT_PATTERNS.dateYyyyMmDd.test(rawDailyDate)
    ? rawDailyDate
    : '';
  const auto_daily_sync = profile.auto_daily_sync !== false;
  const monthly_budget_limit = normalizeBudgetTarget(profile.monthly_budget_limit) ?? 0;
  const budget_alert_threshold_pct = normalizeAlertThresholdPct(profile.budget_alert_threshold_pct);
  const created_at_iso = (profile.created_at || new Date().toISOString()).slice(
    0,
    BLUEPRINT_LIMITS.isoTimestampMax
  );
  const updated_at_iso = (profile.updated_at || new Date().toISOString()).slice(
    0,
    BLUEPRINT_LIMITS.isoTimestampMax
  );

  return {
    uid,
    email: email.length >= BLUEPRINT_LIMITS.emailMin ? email : 'user@gmail.com',
    display_name,
    forwarding_status,
    last_synced_at,
    last_daily_sync_date,
    auto_daily_sync,
    monthly_budget_limit,
    budget_alert_threshold_pct,
    created_at_iso,
    updated_at_iso,
  };
}

export function sanitizeTransactionFields(tx: Transaction) {
  const id = sanitizeFirestoreId(tx.id, 'tx');
  const user_id = sanitizeFirestoreId(tx.user_id, 'user');
  const message_id = (tx.message_id || '').slice(0, BLUEPRINT_LIMITS.messageIdMax);
  const rawAmount = Math.round(Number(tx.amount) * 100) / 100;
  const amount =
    Number.isFinite(rawAmount) && rawAmount > 0
      ? Math.min(rawAmount, BLUEPRINT_LIMITS.amountMax)
      : 1;
  const rawCurr = (tx.currency || 'INR').toUpperCase().replace(/[^A-Z]/g, '');
  const currency = BLUEPRINT_PATTERNS.currency.test(rawCurr)
    ? rawCurr.slice(0, BLUEPRINT_LIMITS.currencyMax)
    : 'INR';
  const transaction_type = tx.transaction_type === 'CREDIT' ? 'CREDIT' : 'DEBIT';
  const merchant = (tx.merchant || 'Unknown Merchant')
    .trim()
    .slice(0, BLUEPRINT_LIMITS.merchantMax) || 'Unknown Merchant';
  const category: ExpenseCategory = EXPENSE_CATEGORIES.includes(tx.category)
    ? tx.category
    : 'Other';
  const payment_mode: PaymentMode = PAYMENT_MODES.includes(tx.payment_mode)
    ? tx.payment_mode
    : 'Other';
  const bank_name = (tx.bank_name || 'Bank')
    .trim()
    .slice(0, BLUEPRINT_LIMITS.bankNameMax) || 'Bank';
  const payment_instrument = (tx.payment_instrument || '')
    .trim()
    .slice(0, BLUEPRINT_LIMITS.paymentInstrumentMax);
  const rawDate = (tx.transaction_date || new Date().toISOString()).trim();
  const transaction_date = (
    rawDate.length >= 10 ? rawDate : new Date().toISOString()
  ).slice(0, BLUEPRINT_LIMITS.isoTimestampMax);
  const raw_email_snippet = (tx.raw_email_snippet || '').slice(0, BLUEPRINT_LIMITS.snippetMax);
  const parser_source = (tx.parser_source || 'manual')
    .trim()
    .slice(0, BLUEPRINT_LIMITS.parserSourceMax) || 'manual';
  const notes = (tx.notes || '').slice(0, BLUEPRINT_LIMITS.notesMax);
  const exclude_from_totals = Boolean(
    tx.exclude_from_totals || category === 'Credit Card Payment'
  );
  const created_at_iso = (tx.created_at || new Date().toISOString()).slice(
    0,
    BLUEPRINT_LIMITS.isoTimestampMax
  );
  const updated_at_iso = (tx.updated_at || new Date().toISOString()).slice(
    0,
    BLUEPRINT_LIMITS.isoTimestampMax
  );

  return {
    id,
    user_id,
    message_id,
    amount,
    currency,
    transaction_type,
    merchant,
    category,
    payment_mode,
    bank_name,
    payment_instrument,
    transaction_date,
    raw_email_snippet,
    parser_source,
    notes,
    exclude_from_totals,
    created_at_iso,
    updated_at_iso,
  } as const;
}

export function sanitizeSyncLogFields(entry: WebhookLogEntry) {
  const id = sanitizeFirestoreId(entry.id, 'log');
  const user_id = sanitizeFirestoreId(entry.user_id || 'user', 'user');
  const recipient = (entry.recipient || '').slice(0, BLUEPRINT_LIMITS.emailMax);
  const sender = (entry.sender || '').slice(0, BLUEPRINT_LIMITS.emailMax);
  const subject = (entry.subject || '(No Subject)').slice(0, BLUEPRINT_LIMITS.subjectMax);
  const message_id = (entry.message_id || '').slice(0, BLUEPRINT_LIMITS.messageIdMax);
  const outcome = VALID_SYNC_OUTCOMES.has(entry.outcome)
    ? entry.outcome
    : 'non_transaction_ignored';
  const parser_source = (entry.parser_source || '').slice(0, BLUEPRINT_LIMITS.parserSourceMax);
  const detail = (entry.detail || '').slice(0, BLUEPRINT_LIMITS.detailMax);
  const created_at_iso = (entry.created_at || new Date().toISOString()).slice(
    0,
    BLUEPRINT_LIMITS.isoTimestampMax
  );

  return {
    id,
    user_id,
    recipient,
    sender,
    subject,
    message_id,
    outcome,
    parser_source,
    detail,
    created_at_iso,
  } as const;
}
