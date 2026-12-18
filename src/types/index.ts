export type ForwardingStatus =
  | 'NOT_STARTED'
  | 'PENDING_VERIFICATION'
  | 'VERIFICATION_LINK_READY'
  | 'VERIFIED'
  | 'FILTER_ACTIVE'
  | 'WORKSPACE_BLOCKED';

export type TransactionType = 'DEBIT' | 'CREDIT';

export type PaymentMode =
  | 'UPI'
  | 'Credit Card'
  | 'Debit Card'
  | 'NetBanking'
  | 'Other';

export type ExpenseCategory =
  | 'Food & Dining'
  | 'Groceries'
  | 'Transport & Fuel'
  | 'Shopping'
  | 'Bills & Utilities'
  | 'Entertainment'
  | 'Travel'
  | 'Health & Wellness'
  | 'Transfers'
  | 'Credit Card Payment'
  | 'Salary & Income'
  | 'Other';

export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Food & Dining',
  'Groceries',
  'Transport & Fuel',
  'Shopping',
  'Bills & Utilities',
  'Entertainment',
  'Travel',
  'Health & Wellness',
  'Transfers',
  'Credit Card Payment',
  'Salary & Income',
  'Other',
];

export const PAYMENT_MODES: PaymentMode[] = [
  'UPI',
  'Credit Card',
  'Debit Card',
  'NetBanking',
  'Other',
];

export interface UserProfile {
  id: string;
  email: string;
  display_name: string | null;
  inbound_alias: string;
  forwarding_status: ForwardingStatus;
  verification_url: string | null;
  gmail_filter_id: string | null;
  token_revoked_at: string | null;
  last_synced_at?: string | null;
  last_daily_sync_date?: string | null;
  auto_daily_sync?: boolean;
  monthly_budget_limit?: number | null;
  budget_alert_threshold_pct?: number;
  created_at: string;
  updated_at: string;
}

export interface GmailSyncResult {
  gmailAddress: string;
  queryUsed: string;
  scannedCount: number;
  addedCount: number;
  updatedCount?: number;
  deletedCount?: number;
  duplicateCount: number;
  skippedNonTransactionCount: number;
  errorCount: number;
  syncedAt: string;
  newTransactions: Transaction[];
  updatedTransactions?: Transaction[];
  deletedTransactionIds?: string[];
  newLogs?: WebhookLogEntry[];
  user: UserProfile;
}

export interface Transaction {
  id: string;
  user_id: string;
  message_id: string | null;
  amount: number;
  currency: string;
  transaction_type: TransactionType;
  merchant: string;
  category: ExpenseCategory;
  payment_mode: PaymentMode;
  bank_name: string;
  payment_instrument?: string | null;
  transaction_date: string;
  raw_email_snippet: string | null;
  parser_source: string;
  notes: string | null;
  exclude_from_totals?: boolean;
  created_at: string;
  updated_at: string;
}

export interface WebhookLogEntry {
  id: string;
  user_id: string | null;
  recipient: string;
  sender: string;
  subject: string;
  message_id: string | null;
  outcome:
    | 'verification_captured'
    | 'transaction_saved'
    | 'duplicate_ignored'
    | 'non_transaction_ignored'
    | 'user_not_found'
    | 'parse_error';
  parser_source: string | null;
  detail: string | null;
  created_at: string;
}

export interface PaymentInstrumentSummary {
  instrumentKey: string;
  label: string;
  bankName: string;
  paymentMode: PaymentMode;
  accountMask: string | null;
  amount: number;
  creditAmount: number;
  count: number;
  creditCount: number;
  percentage: number;
}

export interface DashboardSummary {
  month: string;
  totalDebit: number;
  totalCredit: number;
  netFlow: number;
  transactionCount: number;
  excludedBillPaymentsTotal?: number;
  excludedCount?: number;
  categoryBreakdown: Array<{
    category: ExpenseCategory;
    amount: number;
    count: number;
    percentage: number;
  }>;
  paymentModeBreakdown: Array<{
    mode: PaymentMode;
    amount: number;
    count: number;
  }>;
  instrumentBreakdown: PaymentInstrumentSummary[];
  dailyTrend: Array<{
    date: string;
    label: string;
    debit: number;
    credit: number;
  }>;
}
