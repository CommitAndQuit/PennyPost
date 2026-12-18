import {
  EXPENSE_CATEGORIES,
  type DashboardSummary,
  type ExpenseCategory,
  type PaymentMode,
  type Transaction,
  type TransactionType,
  type UserProfile,
  type WebhookLogEntry,
} from '../types';
import {
  normalizePaymentInstrumentInput,
  resolveTransactionInstrument,
} from './paymentInstrument';
import { getTrailingMonthKeys } from './txnTheme';

const DB_NAME = 'zerosight_device_db';
const DB_VERSION = 1;

function randomId(prefix: string): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('users')) {
        db.createObjectStore('users', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('transactions')) {
        const txStore = db.createObjectStore('transactions', { keyPath: 'id' });
        txStore.createIndex('by_user', 'user_id', { unique: false });
        txStore.createIndex('by_user_msg', ['user_id', 'message_id'], { unique: false });
      }
      if (!db.objectStoreNames.contains('sync_logs')) {
        const logStore = db.createObjectStore('sync_logs', { keyPath: 'id' });
        logStore.createIndex('by_user', 'user_id', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open on-device IndexedDB'));
  });
}

function txPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB operation failed'));
  });
}

export async function upsertLocalUser(params: {
  id: string;
  email: string;
  displayName?: string | null;
}): Promise<UserProfile> {
  const db = await openDb();
  const store = db.transaction('users', 'readwrite').objectStore('users');
  const existing = await txPromise<UserProfile | undefined>(store.get(params.id));
  const now = new Date().toISOString();

  if (existing) {
    const updated: UserProfile = {
      ...existing,
      email: params.email.toLowerCase(),
      display_name: params.displayName ?? existing.display_name,
      updated_at: now,
    };
    await txPromise(store.put(updated));
    return updated;
  }

  const created: UserProfile = {
    id: params.id,
    email: params.email.toLowerCase(),
    display_name: params.displayName ?? null,
    inbound_alias: params.email.toLowerCase(),
    forwarding_status: 'NOT_STARTED',
    verification_url: null,
    gmail_filter_id: null,
    token_revoked_at: null,
    last_synced_at: null,
    last_daily_sync_date: null,
    auto_daily_sync: true,
    monthly_budget_limit: null,
    budget_alert_threshold_pct: 80,
    created_at: now,
    updated_at: now,
  };
  await txPromise(store.put(created));
  return created;
}

export async function getLocalUser(userId: string): Promise<UserProfile | undefined> {
  const db = await openDb();
  const store = db.transaction('users', 'readonly').objectStore('users');
  return txPromise<UserProfile | undefined>(store.get(userId));
}

export async function updateLocalUser(
  userId: string,
  updates: Partial<UserProfile>
): Promise<UserProfile> {
  const db = await openDb();
  const store = db.transaction('users', 'readwrite').objectStore('users');
  const existing = await txPromise<UserProfile | undefined>(store.get(userId));
  if (!existing) throw new Error('User profile not found on device');

  const next: UserProfile = {
    ...existing,
    ...updates,
    updated_at: new Date().toISOString(),
  };
  await txPromise(store.put(next));
  return next;
}

export async function findLocalTransactionByMessageId(
  userId: string,
  messageId: string
): Promise<Transaction | undefined> {
  const db = await openDb();
  const txStore = db.transaction('transactions', 'readonly').objectStore('transactions');
  const txMatches = await txPromise<Transaction[]>(
    txStore.index('by_user_msg').getAll([userId, messageId])
  );
  return txMatches[0];
}

export async function hasProcessedMessageId(
  userId: string,
  messageId: string,
  options: { includeIgnoredLogs?: boolean; currentParserVersion?: string } = {}
): Promise<boolean> {
  const db = await openDb();

  const txStore = db.transaction('transactions', 'readonly').objectStore('transactions');
  const txMatches = await txPromise<Transaction[]>(
    txStore.index('by_user_msg').getAll([userId, messageId])
  );
  if (txMatches.length > 0) {
    if (!options.currentParserVersion) return true;
    const isUpToDate = txMatches.some(
      (tx) =>
        tx.parser_source === 'manual' ||
        tx.parser_source === 'backup-import' ||
        tx.parser_source.endsWith(`:${options.currentParserVersion}`)
    );
    return isUpToDate;
  }

  if (!options.includeIgnoredLogs) {
    return false;
  }

  const logStore = db.transaction('sync_logs', 'readonly').objectStore('sync_logs');
  const allLogs = await txPromise<WebhookLogEntry[]>(logStore.index('by_user').getAll(userId));
  return allLogs.some((l) => {
    if (l.message_id !== messageId) return false;
    if (l.outcome === 'transaction_saved') return true;
    if (l.outcome === 'non_transaction_ignored' || l.outcome === 'duplicate_ignored') {
      if (!options.currentParserVersion) return true;
      return Boolean(l.parser_source?.endsWith(`:${options.currentParserVersion}`));
    }
    return false;
  });
}

export interface CreateLocalTransactionInput {
  id?: string;
  user_id: string;
  message_id?: string | null;
  amount: number;
  currency?: string;
  transaction_type: TransactionType;
  merchant: string;
  category: ExpenseCategory;
  payment_mode: PaymentMode;
  bank_name: string;
  payment_instrument?: string | null;
  transaction_date: string;
  raw_email_snippet?: string | null;
  parser_source?: string;
  notes?: string | null;
  exclude_from_totals?: boolean;
}

export async function insertLocalTransaction(
  input: CreateLocalTransactionInput
): Promise<{ transaction: Transaction; duplicate: boolean }> {
  const db = await openDb();

  if (input.message_id) {
    const checkStore = db.transaction('transactions', 'readonly').objectStore('transactions');
    const existingList = await txPromise<Transaction[]>(
      checkStore.index('by_user_msg').getAll([input.user_id, input.message_id])
    );
    if (existingList.length > 0) {
      return { transaction: existingList[0], duplicate: true };
    }
  }

  const now = new Date().toISOString();
  const created: Transaction = {
    id: input.id || randomId('tx'),
    user_id: input.user_id,
    message_id: input.message_id ?? null,
    amount: Math.round(input.amount * 100) / 100,
    currency: input.currency || 'INR',
    transaction_type: input.transaction_type,
    merchant: input.merchant.trim().slice(0, 120),
    category: input.category,
    payment_mode: input.payment_mode,
    bank_name: input.bank_name.trim().slice(0, 80),
    payment_instrument: normalizePaymentInstrumentInput(input.payment_instrument),
    transaction_date: input.transaction_date,
    raw_email_snippet: input.raw_email_snippet ? input.raw_email_snippet.slice(0, 500) : null,
    parser_source: input.parser_source || 'manual',
    notes: input.notes ? input.notes.slice(0, 300) : null,
    exclude_from_totals: Boolean(
      input.exclude_from_totals || input.category === 'Credit Card Payment'
    ),
    created_at: now,
    updated_at: now,
  };

  const writeStore = db.transaction('transactions', 'readwrite').objectStore('transactions');
  await txPromise(writeStore.put(created));
  return { transaction: created, duplicate: false };
}

export async function listAllLocalTransactionsRaw(userId: string): Promise<Transaction[]> {
  const db = await openDb();
  const store = db.transaction('transactions', 'readonly').objectStore('transactions');
  return txPromise<Transaction[]>(store.index('by_user').getAll(userId));
}

export async function upsertHydratedTransactions(
  userId: string,
  cloudTransactions: Transaction[]
): Promise<void> {
  if (cloudTransactions.length === 0) return;
  const db = await openDb();
  const existingAll = await listAllLocalTransactionsRaw(userId);
  const byId = new Map(existingAll.map((t) => [t.id, t]));
  const byMsgId = new Map(
    existingAll.filter((t) => Boolean(t.message_id)).map((t) => [t.message_id as string, t])
  );

  const tx = db.transaction('transactions', 'readwrite');
  const store = tx.objectStore('transactions');
  for (const cloudTx of cloudTransactions) {
    const existingById = byId.get(cloudTx.id);
    if (existingById) {
      if (cloudTx.updated_at > existingById.updated_at) {
        store.put({ ...cloudTx, user_id: userId });
      }
      continue;
    }
    if (cloudTx.message_id && byMsgId.has(cloudTx.message_id)) {
      continue;
    }
    store.put({ ...cloudTx, user_id: userId });
  }
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to hydrate local transactions'));
  });
}

export async function listLocalTransactions(params: {
  userId: string;
  month?: string;
  type?: TransactionType | 'ALL';
  paymentMode?: PaymentMode | 'ALL';
  category?: ExpenseCategory | 'ALL';
  instrumentKey?: string | 'ALL';
  search?: string;
}): Promise<Transaction[]> {
  const db = await openDb();
  const store = db.transaction('transactions', 'readonly').objectStore('transactions');
  const all = await txPromise<Transaction[]>(store.index('by_user').getAll(params.userId));

  const searchLower = params.search?.trim().toLowerCase() || '';

  return all
    .filter((tx) => {
      if (params.month && params.month !== 'ALL' && /^\d{4}-\d{2}$/.test(params.month)) {
        if (!tx.transaction_date.startsWith(params.month)) return false;
      }
      if (params.type && params.type !== 'ALL' && tx.transaction_type !== params.type) {
        return false;
      }
      if (
        params.paymentMode &&
        params.paymentMode !== 'ALL' &&
        tx.payment_mode !== params.paymentMode
      ) {
        return false;
      }
      if (params.category && params.category !== 'ALL' && tx.category !== params.category) {
        return false;
      }
      if (params.instrumentKey && params.instrumentKey !== 'ALL') {
        if (resolveTransactionInstrument(tx).instrumentKey !== params.instrumentKey) {
          return false;
        }
      }
      if (searchLower) {
        const inst = resolveTransactionInstrument(tx);
        const hay = `${tx.merchant} ${tx.bank_name} ${inst.label} ${tx.notes || ''} ${tx.raw_email_snippet || ''}`.toLowerCase();
        if (!hay.includes(searchLower)) return false;
      }
      return true;
    })
    .sort((a, b) => b.transaction_date.localeCompare(a.transaction_date));
}

export function isTransactionExcludedFromTotals(tx: Pick<Transaction, 'category' | 'exclude_from_totals'>): boolean {
  return Boolean(tx.exclude_from_totals || tx.category === 'Credit Card Payment');
}

export function computeMonthlySummaryFromTransactions(
  items: Transaction[],
  month: string,
  instrumentKey?: string | 'ALL'
): DashboardSummary {
  const instMap = new Map<
    string,
    {
      label: string;
      bankName: string;
      paymentMode: PaymentMode;
      accountMask: string | null;
      amount: number;
      creditAmount: number;
      count: number;
      creditCount: number;
    }
  >();

  let allActiveDebit = 0;
  for (const tx of items) {
    if (isTransactionExcludedFromTotals(tx)) continue;
    const inst = resolveTransactionInstrument(tx);
    const entry = instMap.get(inst.instrumentKey) || {
      label: inst.label,
      bankName: inst.bankName,
      paymentMode: inst.paymentMode,
      accountMask: inst.accountMask,
      amount: 0,
      creditAmount: 0,
      count: 0,
      creditCount: 0,
    };
    if (tx.transaction_type === 'DEBIT') {
      allActiveDebit += tx.amount;
      entry.amount += tx.amount;
      entry.count += 1;
    } else {
      entry.creditAmount += tx.amount;
      entry.creditCount += 1;
    }
    instMap.set(inst.instrumentKey, entry);
  }

  const instrumentBreakdown = Array.from(instMap.entries())
    .map(([key, stats]) => ({
      instrumentKey: key,
      label: stats.label,
      bankName: stats.bankName,
      paymentMode: stats.paymentMode,
      accountMask: stats.accountMask,
      amount: Math.round(stats.amount * 100) / 100,
      creditAmount: Math.round(stats.creditAmount * 100) / 100,
      count: stats.count,
      creditCount: stats.creditCount,
      percentage:
        allActiveDebit > 0 ? Math.round((stats.amount / allActiveDebit) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.amount - a.amount || b.creditAmount - a.creditAmount);

  const scopedItems =
    instrumentKey && instrumentKey !== 'ALL'
      ? items.filter((tx) => resolveTransactionInstrument(tx).instrumentKey === instrumentKey)
      : items;

  let totalDebit = 0;
  let totalCredit = 0;
  let activeCount = 0;
  let excludedBillPaymentsTotal = 0;
  let excludedCount = 0;
  const catMap = new Map<ExpenseCategory, { amount: number; count: number }>();
  const modeMap = new Map<PaymentMode, { amount: number; count: number }>();
  const dailyMap = new Map<string, { debit: number; credit: number }>();

  for (const tx of scopedItems) {
    if (isTransactionExcludedFromTotals(tx)) {
      excludedBillPaymentsTotal += tx.amount;
      excludedCount += 1;
      continue;
    }

    activeCount += 1;
    const dayKey = tx.transaction_date.slice(0, 10);
    const dayEntry = dailyMap.get(dayKey) || { debit: 0, credit: 0 };

    if (tx.transaction_type === 'DEBIT') {
      totalDebit += tx.amount;
      dayEntry.debit += tx.amount;
      const cat = catMap.get(tx.category) || { amount: 0, count: 0 };
      cat.amount += tx.amount;
      cat.count += 1;
      catMap.set(tx.category, cat);

      const mode = modeMap.get(tx.payment_mode) || { amount: 0, count: 0 };
      mode.amount += tx.amount;
      mode.count += 1;
      modeMap.set(tx.payment_mode, mode);
    } else {
      totalCredit += tx.amount;
      dayEntry.credit += tx.amount;
    }

    dailyMap.set(dayKey, dayEntry);
  }

  const categoryBreakdown = Array.from(catMap.entries())
    .map(([category, stats]) => ({
      category,
      amount: Math.round(stats.amount * 100) / 100,
      count: stats.count,
      percentage: totalDebit > 0 ? Math.round((stats.amount / totalDebit) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const paymentModeBreakdown = Array.from(modeMap.entries())
    .map(([mode, stats]) => ({
      mode,
      amount: Math.round(stats.amount * 100) / 100,
      count: stats.count,
    }))
    .sort((a, b) => b.amount - a.amount);

  const dailyTrend = Array.from(dailyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, vals]) => ({
      date,
      label:
        date.slice(8, 10) +
        ' ' +
        new Date(`${date}T00:00:00Z`).toLocaleString('en-US', {
          month: 'short',
          timeZone: 'UTC',
        }),
      debit: Math.round(vals.debit * 100) / 100,
      credit: Math.round(vals.credit * 100) / 100,
    }));

  return {
    month,
    totalDebit: Math.round(totalDebit * 100) / 100,
    totalCredit: Math.round(totalCredit * 100) / 100,
    netFlow: Math.round((totalCredit - totalDebit) * 100) / 100,
    transactionCount: activeCount,
    excludedBillPaymentsTotal: Math.round(excludedBillPaymentsTotal * 100) / 100,
    excludedCount,
    categoryBreakdown,
    paymentModeBreakdown,
    instrumentBreakdown,
    dailyTrend,
  };
}

export async function computeLocalMonthlySummary(
  userId: string,
  month: string,
  instrumentKey?: string | 'ALL'
): Promise<DashboardSummary> {
  const items = await listLocalTransactions({ userId, month });
  return computeMonthlySummaryFromTransactions(items, month, instrumentKey);
}

export interface MonthSpendPoint {
  month: string;
  totalDebit: number;
  count: number;
}

export interface CategoryGroupItem {
  category: ExpenseCategory;
  total: number;
  count: number;
  transactions: Transaction[];
}

export interface MajorGroupData {
  key: 'spends' | 'income' | 'excluded';
  label: string;
  total: number;
  count: number;
  subGroups: CategoryGroupItem[];
}

export interface MonthCategoryGroupsResult {
  month: string;
  spends: MajorGroupData;
  income: MajorGroupData;
  excluded: MajorGroupData;
}

export function computeMultiMonthSpendSeries(
  allTransactions: Transaction[],
  anchorMonth: string,
  count = 6
): MonthSpendPoint[] {
  const months = getTrailingMonthKeys(anchorMonth, count);
  const buckets = new Map<string, { totalDebit: number; count: number }>(
    months.map((m) => [m, { totalDebit: 0, count: 0 }])
  );

  for (const tx of allTransactions) {
    if (tx.transaction_type !== 'DEBIT' || isTransactionExcludedFromTotals(tx)) continue;
    const mKey = tx.transaction_date.slice(0, 7);
    const bucket = buckets.get(mKey);
    if (!bucket) continue;
    bucket.totalDebit += tx.amount;
    bucket.count += 1;
  }

  return months.map((m) => {
    const b = buckets.get(m)!;
    return {
      month: m,
      totalDebit: Math.round(b.totalDebit * 100) / 100,
      count: b.count,
    };
  });
}

export function computeMonthlyTotalsMap(
  allTransactions: Transaction[],
  months: string[]
): Record<string, number> {
  const allowed = new Set(months);
  const totals: Record<string, number> = {};
  for (const m of months) {
    totals[m] = 0;
  }
  for (const tx of allTransactions) {
    if (tx.transaction_type !== 'DEBIT' || isTransactionExcludedFromTotals(tx)) continue;
    const mKey = tx.transaction_date.slice(0, 7);
    if (allowed.has(mKey)) {
      totals[mKey] = Math.round((totals[mKey] + tx.amount) * 100) / 100;
    }
  }
  return totals;
}

function buildMajorGroup(
  key: MajorGroupData['key'],
  label: string,
  items: Transaction[]
): MajorGroupData {
  const catMap = new Map<ExpenseCategory, { total: number; transactions: Transaction[] }>();
  let total = 0;
  for (const tx of items) {
    total += tx.amount;
    const entry = catMap.get(tx.category) || { total: 0, transactions: [] };
    entry.total += tx.amount;
    entry.transactions.push(tx);
    catMap.set(tx.category, entry);
  }
  const subGroups = Array.from(catMap.entries())
    .map(([category, val]) => ({
      category,
      total: Math.round(val.total * 100) / 100,
      count: val.transactions.length,
      transactions: val.transactions.sort((a, b) =>
        b.transaction_date.localeCompare(a.transaction_date)
      ),
    }))
    .sort((a, b) => b.total - a.total);

  return {
    key,
    label,
    total: Math.round(total * 100) / 100,
    count: items.length,
    subGroups,
  };
}

export function computeMonthCategoryGroups(
  monthTransactions: Transaction[],
  month: string
): MonthCategoryGroupsResult {
  const spendsItems: Transaction[] = [];
  const incomeItems: Transaction[] = [];
  const excludedItems: Transaction[] = [];

  for (const tx of monthTransactions) {
    if (isTransactionExcludedFromTotals(tx)) {
      excludedItems.push(tx);
    } else if (tx.transaction_type === 'CREDIT') {
      incomeItems.push(tx);
    } else {
      spendsItems.push(tx);
    }
  }

  return {
    month,
    spends: buildMajorGroup('spends', 'Spends', spendsItems),
    income: buildMajorGroup('income', 'Income', incomeItems),
    excluded: buildMajorGroup('excluded', 'Excluded', excludedItems),
  };
}

export async function fetchLocalMultiMonthTrends(
  userId: string,
  anchorMonth: string,
  count = 6
): Promise<MonthSpendPoint[]> {
  const all = await listAllLocalTransactionsRaw(userId);
  return computeMultiMonthSpendSeries(all, anchorMonth, count);
}

export async function fetchLocalMonthlyTotalsMap(
  userId: string,
  months: string[]
): Promise<Record<string, number>> {
  const all = await listAllLocalTransactionsRaw(userId);
  return computeMonthlyTotalsMap(all, months);
}

export async function fetchLocalMonthCategoryGroups(
  userId: string,
  month: string
): Promise<MonthCategoryGroupsResult> {
  const items = await listLocalTransactions({ userId, month });
  return computeMonthCategoryGroups(items, month);
}

export async function updateLocalTransaction(
  userId: string,
  txId: string,
  updates: Partial<{
    amount: number;
    transaction_type: TransactionType;
    merchant: string;
    category: ExpenseCategory;
    payment_mode: PaymentMode;
    bank_name: string;
    payment_instrument: string | null;
    transaction_date: string;
    raw_email_snippet: string | null;
    notes: string | null;
    exclude_from_totals: boolean;
    parser_source: string;
  }>
): Promise<Transaction> {
  const db = await openDb();
  const store = db.transaction('transactions', 'readwrite').objectStore('transactions');
  const existing = await txPromise<Transaction | undefined>(store.get(txId));
  if (!existing || existing.user_id !== userId) {
    throw new Error('Transaction not found');
  }

  const nextCategory = updates.category ?? existing.category;
  const nextExcluded =
    updates.exclude_from_totals !== undefined
      ? updates.exclude_from_totals
      : nextCategory === 'Credit Card Payment'
        ? true
        : existing.exclude_from_totals;

  const next: Transaction = {
    ...existing,
    ...updates,
    amount:
      updates.amount !== undefined
        ? Math.round(updates.amount * 100) / 100
        : existing.amount,
    merchant:
      updates.merchant !== undefined
        ? updates.merchant.trim().slice(0, 120)
        : existing.merchant,
    bank_name:
      updates.bank_name !== undefined
        ? updates.bank_name.trim().slice(0, 80)
        : existing.bank_name,
    payment_instrument:
      updates.payment_instrument !== undefined
        ? normalizePaymentInstrumentInput(updates.payment_instrument)
        : existing.payment_instrument ?? null,
    raw_email_snippet:
      updates.raw_email_snippet !== undefined
        ? updates.raw_email_snippet
          ? updates.raw_email_snippet.slice(0, 500)
          : null
        : existing.raw_email_snippet,
    notes:
      updates.notes !== undefined
        ? updates.notes
          ? updates.notes.slice(0, 300)
          : null
        : existing.notes,
    exclude_from_totals: nextExcluded,
    updated_at: new Date().toISOString(),
  };

  await txPromise(store.put(next));
  return next;
}

export async function saveUpdatedLocalTransactions(transactions: Transaction[]): Promise<void> {
  if (transactions.length === 0) return;
  const db = await openDb();
  const idbTx = db.transaction('transactions', 'readwrite');
  const store = idbTx.objectStore('transactions');
  for (const item of transactions) {
    store.put(item);
  }
  await new Promise<void>((resolve, reject) => {
    idbTx.oncomplete = () => resolve();
    idbTx.onerror = () => reject(idbTx.error || new Error('Failed to save updated transactions'));
  });
}

export async function reconcileLocalTransactions(
  userId: string,
  reconciler: (tx: Transaction) => Transaction | null
): Promise<Transaction[]> {
  const existingAll = await listAllLocalTransactionsRaw(userId);
  const updatedList: Transaction[] = [];
  for (const tx of existingAll) {
    const next = reconciler(tx);
    if (next) {
      updatedList.push(next);
    }
  }
  if (updatedList.length === 0) return [];

  await saveUpdatedLocalTransactions(updatedList);
  return updatedList;
}

export async function deleteLocalTransaction(userId: string, txId: string): Promise<void> {
  const db = await openDb();
  const store = db.transaction('transactions', 'readwrite').objectStore('transactions');
  const existing = await txPromise<Transaction | undefined>(store.get(txId));
  if (!existing || existing.user_id !== userId) {
    throw new Error('Transaction not found');
  }
  await txPromise(store.delete(txId));
}

export async function appendLocalSyncLog(
  entry: Omit<WebhookLogEntry, 'id' | 'created_at'> & { id?: string }
): Promise<WebhookLogEntry> {
  const db = await openDb();
  const store = db.transaction('sync_logs', 'readwrite').objectStore('sync_logs');
  const created: WebhookLogEntry = {
    ...entry,
    id: entry.id || randomId('log'),
    created_at: new Date().toISOString(),
  };
  await txPromise(store.put(created));
  return created;
}

export async function listAllLocalSyncLogsRaw(userId: string): Promise<WebhookLogEntry[]> {
  const db = await openDb();
  const store = db.transaction('sync_logs', 'readonly').objectStore('sync_logs');
  return txPromise<WebhookLogEntry[]>(store.index('by_user').getAll(userId));
}

export async function upsertHydratedSyncLogs(
  userId: string,
  cloudLogs: WebhookLogEntry[]
): Promise<void> {
  if (cloudLogs.length === 0) return;
  const db = await openDb();
  const existingAll = await listAllLocalSyncLogsRaw(userId);
  const byId = new Set(existingAll.map((l) => l.id));

  const tx = db.transaction('sync_logs', 'readwrite');
  const store = tx.objectStore('sync_logs');
  for (const log of cloudLogs) {
    if (!byId.has(log.id)) {
      store.put({ ...log, user_id: userId });
    }
  }
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to hydrate local sync logs'));
  });
}

export async function listLocalSyncLogs(userId: string, limit = 30): Promise<WebhookLogEntry[]> {
  const db = await openDb();
  const store = db.transaction('sync_logs', 'readonly').objectStore('sync_logs');
  const all = await txPromise<WebhookLogEntry[]>(store.index('by_user').getAll(userId));
  return all.sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit);
}

export async function seedSandboxTransactionsIfEmpty(userId: string): Promise<void> {
  const existing = await listLocalTransactions({ userId });
  if (existing.length > 0) return;

  const now = new Date();
  const mkDate = (daysAgo: number, hour: number, min: number) => {
    const d = new Date(now);
    d.setDate(Math.max(1, d.getDate() - daysAgo));
    d.setHours(hour, min, 0, 0);
    return d.toISOString();
  };

  const seeds: Array<Omit<CreateLocalTransactionInput, 'user_id'>> = [
    {
      message_id: '<seed-hdfc-upi-001@hdfcbank.net>',
      amount: 485,
      transaction_type: 'DEBIT',
      merchant: 'Swiggy India',
      category: 'Food & Dining',
      payment_mode: 'UPI',
      bank_name: 'HDFC Bank',
      transaction_date: mkDate(0, 19, 42),
      raw_email_snippet:
        'Rs.485.00 has been debited from account **4821 to VPA swiggy@axisbank SWIGGY INDIA. UPI Ref 433619283741.',
      parser_source: 'local:hdfc',
    },
    {
      message_id: '<seed-icici-cc-002@icicibank.com>',
      amount: 2499,
      transaction_type: 'DEBIT',
      merchant: 'Amazon Pay India',
      category: 'Shopping',
      payment_mode: 'Credit Card',
      bank_name: 'ICICI Bank',
      transaction_date: mkDate(1, 14, 15),
      raw_email_snippet:
        'Your ICICI Bank Credit Card XX4019 has been used for a transaction of INR 2,499.00 at AMAZON PAY INDIA.',
      parser_source: 'local:icici',
    },
    {
      message_id: '<seed-kotak-upi-003@kotak.com>',
      amount: 840,
      transaction_type: 'DEBIT',
      merchant: 'Blinkit Groceries',
      category: 'Groceries',
      payment_mode: 'UPI',
      bank_name: 'Kotak Mahindra Bank',
      transaction_date: mkDate(1, 10, 28),
      raw_email_snippet:
        'Sent Rs.840.00 from Kotak Bank AC X9104 to blinkit.pay@okhdfcbank. UPI Ref 433509182734.',
      parser_source: 'local:kotak',
    },
    {
      message_id: '<seed-sbi-nb-004@sbi.co.in>',
      amount: 1299,
      transaction_type: 'DEBIT',
      merchant: 'Airtel Broadband',
      category: 'Bills & Utilities',
      payment_mode: 'NetBanking',
      bank_name: 'SBI',
      transaction_date: mkDate(2, 11, 5),
      raw_email_snippet:
        'Dear SBI User, your A/c X7721-debited by Rs.1,299.00 trf to AIRTEL PAYMENTS Refno 4334829102.',
      parser_source: 'local:sbi',
    },
    {
      message_id: '<seed-axis-dc-005@axisbank.com>',
      amount: 3450,
      transaction_type: 'DEBIT',
      merchant: 'Croma Retail',
      category: 'Shopping',
      payment_mode: 'Debit Card',
      bank_name: 'Axis Bank',
      transaction_date: mkDate(3, 16, 50),
      raw_email_snippet:
        'INR 3,450.00 was spent on your Axis Bank Debit Card XX3310 at CROMA RETAIL.',
      parser_source: 'local:axis',
    },
    {
      message_id: '<seed-hdfc-upi-006@hdfcbank.net>',
      amount: 360,
      transaction_type: 'DEBIT',
      merchant: 'Blue Tokai Coffee',
      category: 'Food & Dining',
      payment_mode: 'UPI',
      bank_name: 'HDFC Bank',
      transaction_date: mkDate(4, 9, 18),
      raw_email_snippet:
        'Rs.360.00 has been debited from account **4821 to VPA bluetokai@icici BLUE TOKAI COFFEE.',
      parser_source: 'local:hdfc',
    },
    {
      message_id: '<seed-icici-upi-007@icicibank.com>',
      amount: 620,
      transaction_type: 'DEBIT',
      merchant: 'Uber India',
      category: 'Transport & Fuel',
      payment_mode: 'UPI',
      bank_name: 'ICICI Bank',
      transaction_date: mkDate(5, 21, 10),
      raw_email_snippet:
        'Dear Customer, Acct XX883 is debited with INR 620.00; UBER INDIA credited. UPI:433219283746.',
      parser_source: 'local:icici',
    },
    {
      message_id: '<seed-kotak-credit-008@kotak.com>',
      amount: 15000,
      transaction_type: 'CREDIT',
      merchant: 'Acme Consulting Reimbursement',
      category: 'Salary & Income',
      payment_mode: 'NetBanking',
      bank_name: 'Kotak Mahindra Bank',
      transaction_date: mkDate(6, 15, 0),
      raw_email_snippet:
        'Received Rs.15,000.00 in your Kotak Bank AC X9104 from ACME CONSULTING REIMBURSEMENT via IMPS.',
      parser_source: 'local:kotak',
    },
  ];

  for (const s of seeds) {
    await insertLocalTransaction({ user_id: userId, currency: 'INR', ...s });
  }
}

export async function exportLocalBackupJson(userId: string): Promise<string> {
  const transactions = await listLocalTransactions({ userId });
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      transactions,
    },
    null,
    2
  );
}

export async function importLocalBackupJson(userId: string, rawJson: string): Promise<number> {
  const parsed = JSON.parse(rawJson) as { transactions?: Partial<Transaction>[] };
  if (!Array.isArray(parsed.transactions)) {
    throw new Error('Invalid backup file format.');
  }
  let imported = 0;
  for (const item of parsed.transactions) {
    if (!item.amount || !item.merchant || !item.transaction_date) continue;
    const category = EXPENSE_CATEGORIES.includes(item.category as ExpenseCategory)
      ? (item.category as ExpenseCategory)
      : 'Other';
    const { duplicate } = await insertLocalTransaction({
      user_id: userId,
      message_id: item.message_id ?? null,
      amount: Number(item.amount),
      currency: item.currency || 'INR',
      transaction_type: item.transaction_type === 'CREDIT' ? 'CREDIT' : 'DEBIT',
      merchant: String(item.merchant),
      category,
      payment_mode: item.payment_mode || 'Other',
      bank_name: item.bank_name || 'Imported',
      transaction_date: item.transaction_date,
      raw_email_snippet: item.raw_email_snippet ?? null,
      parser_source: item.parser_source || 'backup-import',
      notes: item.notes ?? null,
    });
    if (!duplicate) imported += 1;
  }
  return imported;
}
