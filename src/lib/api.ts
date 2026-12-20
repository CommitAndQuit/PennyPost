import {
  deduplicateEmailTransactions,
  isOutdatedPromotionalFalsePositive,
  parseEmailLocally,
  reconcileLedgerBillPayments,
  reconcileOutdatedEmailTransaction,
} from './emailParser';
import {
  clearFirestoreSyncCaches,
  deleteTransactionFromFirestore,
  ensureFirestoreUserProfile,
  hydrateWorkspaceFromFirestore,
  isCloudSyncActiveForUser,
  saveSyncLogsToFirestore,
  saveTransactionsToFirestore,
  updateFirestoreUserSyncState,
  updateTransactionInFirestore,
} from './firestoreSync';
import {
  GMAIL_FILTER_QUERY,
  revokeGoogleTokenDirectly,
  syncGmailDirectlyInBrowser,
} from './gmailClient';
import {
  appendLocalSyncLog,
  computeLocalMonthlySummary,
  deleteLocalTransaction,
  exportLocalBackupJson,
  fetchLocalMonthCategoryGroups,
  fetchLocalMonthlyTotalsMap,
  fetchLocalMultiMonthTrends,
  getLocalUser,
  hasProcessedMessageId,
  importLocalBackupJson,
  insertLocalTransaction,
  listAllLocalSyncLogsRaw,
  listAllLocalTransactionsRaw,
  listLocalSyncLogs,
  listLocalTransactions,
  reconcileLocalTransactions,
  saveUpdatedLocalTransactions,
  seedSandboxTransactionsIfEmpty,
  updateLocalTransaction,
  updateLocalUser,
  upsertHydratedSyncLogs,
  upsertHydratedTransactions,
  upsertLocalUser,
  type MonthCategoryGroupsResult,
  type MonthSpendPoint,
} from './localDb';
import type {
  DashboardSummary,
  ExpenseCategory,
  GmailSyncResult,
  PaymentMode,
  Transaction,
  TransactionType,
  UserProfile,
  WebhookLogEntry,
} from '../types';

// In-memory active session identity (never stores OAuth tokens in localStorage)
let activeUser: UserProfile | null = null;

export function setActiveDeviceUser(user: UserProfile | null): void {
  activeUser = user;
  if (!user) {
    clearFirestoreSyncCaches();
  }
}

export function getActiveDeviceUser(): UserProfile | null {
  return activeUser;
}

const SANDBOX_UID = 'sandbox_device_user';
const SANDBOX_EMAIL = 'sandbox@device.local';

async function reconcileAndSyncTransactions(uid: string): Promise<void> {
  const initialAll = await listAllLocalTransactionsRaw(uid);
  const promoFalsePositives = initialAll.filter((tx) => isOutdatedPromotionalFalsePositive(tx));
  if (promoFalsePositives.length > 0) {
    await Promise.all(promoFalsePositives.map((tx) => deleteLocalTransaction(uid, tx.id)));
    if (isCloudSyncActiveForUser(uid)) {
      await Promise.all(
        promoFalsePositives.map((tx) => deleteTransactionFromFirestore(uid, tx.id))
      );
    }
  }

  const outdatedFixed = await reconcileLocalTransactions(uid, reconcileOutdatedEmailTransaction);
  const afterOutdated = await listAllLocalTransactionsRaw(uid);
  const { kept: dedupedList, removed: duplicateRows } = deduplicateEmailTransactions(afterOutdated);
  const removedDupIds = new Set(duplicateRows.map((tx) => tx.id));

  if (duplicateRows.length > 0) {
    await Promise.all(duplicateRows.map((tx) => deleteLocalTransaction(uid, tx.id)));
    if (isCloudSyncActiveForUser(uid)) {
      await Promise.all(
        duplicateRows.map((tx) => deleteTransactionFromFirestore(uid, tx.id))
      );
    }
  }

  const billUpdated = reconcileLedgerBillPayments(dedupedList);
  if (billUpdated.length > 0) {
    await saveUpdatedLocalTransactions(billUpdated);
  }

  const merged = new Map<string, Transaction>();
  for (const tx of outdatedFixed) {
    if (!removedDupIds.has(tx.id)) {
      merged.set(tx.id, tx);
    }
  }
  for (const tx of billUpdated) {
    if (!removedDupIds.has(tx.id)) {
      merged.set(tx.id, tx);
    }
  }

  if (merged.size > 0 && isCloudSyncActiveForUser(uid)) {
    await Promise.all(
      Array.from(merged.values()).map((tx) => updateTransactionInFirestore(uid, tx))
    );
  }
}

export async function startSandboxSession(): Promise<{ user: UserProfile }> {
  clearFirestoreSyncCaches();
  const user = await upsertLocalUser({
    id: SANDBOX_UID,
    email: SANDBOX_EMAIL,
    displayName: 'On-Device Sandbox',
  });
  await seedSandboxTransactionsIfEmpty(user.id);
  await reconcileAndSyncTransactions(user.id);
  activeUser = user;
  return { user };
}

export async function ensureGoogleUserProfile(params: {
  uid: string;
  email: string;
  displayName: string | null;
}): Promise<{ user: UserProfile; filterQuery: string; hydratedFromCloudCount: number }> {
  let user = await upsertLocalUser({
    id: params.uid,
    email: params.email,
    displayName: params.displayName,
  });

  let hydratedFromCloudCount = 0;

  if (isCloudSyncActiveForUser(params.uid) && (typeof navigator === 'undefined' || navigator.onLine)) {
    const cloudUser = await ensureFirestoreUserProfile({
      uid: params.uid,
      email: params.email,
      displayName: params.displayName,
      localProfile: user,
    });

    const { transactions: cloudTransactions, syncLogs: cloudLogs } =
      await hydrateWorkspaceFromFirestore(params.uid);

    hydratedFromCloudCount = cloudTransactions.length;

    // Hydrate IndexedDB directly from Firestore so page reload skips Gmail re-scanning
    await Promise.all([
      upsertHydratedTransactions(params.uid, cloudTransactions),
      upsertHydratedSyncLogs(params.uid, cloudLogs),
    ]);

    // Backfill any pre-existing local-only entries up to Firestore
    const [localTransactions, localLogs] = await Promise.all([
      listAllLocalTransactionsRaw(params.uid),
      listAllLocalSyncLogsRaw(params.uid),
    ]);

    const cloudTxIdSet = new Set(cloudTransactions.map((t) => t.id));
    const cloudMsgIdSet = new Set(
      cloudTransactions.filter((t) => Boolean(t.message_id)).map((t) => t.message_id as string)
    );
    const missingLocalTx = localTransactions.filter(
      (tx) => !cloudTxIdSet.has(tx.id) && !(tx.message_id && cloudMsgIdSet.has(tx.message_id))
    );

    const cloudLogIdSet = new Set(cloudLogs.map((l) => l.id));
    const missingLocalLogs = localLogs.filter((l) => !cloudLogIdSet.has(l.id));

    await Promise.all([
      saveTransactionsToFirestore(params.uid, missingLocalTx),
      saveSyncLogsToFirestore(params.uid, missingLocalLogs),
    ]);

    // Reconcile sync timestamps between local IndexedDB and Firestore
    const localSyncedAt = user.last_synced_at || '';
    const cloudSyncedAt = cloudUser.last_synced_at || '';
    const bestSyncedAt = localSyncedAt > cloudSyncedAt ? localSyncedAt : cloudSyncedAt;
    const localDailyDate = user.last_daily_sync_date || '';
    const cloudDailyDate = cloudUser.last_daily_sync_date || '';
    const bestDailyDate = localDailyDate > cloudDailyDate ? localDailyDate : cloudDailyDate;

    if (localSyncedAt > cloudSyncedAt || localDailyDate > cloudDailyDate) {
      await updateFirestoreUserSyncState(params.uid, {
        last_synced_at: bestSyncedAt || null,
        last_daily_sync_date: bestDailyDate || null,
        forwarding_status:
          user.forwarding_status !== 'NOT_STARTED'
            ? user.forwarding_status
            : cloudUser.forwarding_status,
      });
    }

    user = await updateLocalUser(params.uid, {
      display_name: cloudUser.display_name ?? user.display_name ?? null,
      forwarding_status:
        cloudUser.forwarding_status !== 'NOT_STARTED'
          ? cloudUser.forwarding_status
          : user.forwarding_status,
      last_synced_at: bestSyncedAt || null,
      last_daily_sync_date: bestDailyDate || null,
      auto_daily_sync: cloudUser.auto_daily_sync ?? user.auto_daily_sync ?? true,
      monthly_budget_limit:
        cloudUser.monthly_budget_limit !== undefined
          ? cloudUser.monthly_budget_limit
          : user.monthly_budget_limit ?? null,
      budget_alert_threshold_pct:
        cloudUser.budget_alert_threshold_pct ?? user.budget_alert_threshold_pct ?? 80,
    });
  }

  // Upgrade previously parsed v1-v3 email records and cross-match UPI/card bill payment pairs
  await reconcileAndSyncTransactions(params.uid);

  activeUser = user;
  return { user, filterQuery: GMAIL_FILTER_QUERY, hydratedFromCloudCount };
}

export async function fetchUserProfile(): Promise<{
  user: UserProfile;
  filterQuery: string;
}> {
  if (!activeUser) {
    throw new Error('No active session');
  }
  const fresh = (await getLocalUser(activeUser.id)) || activeUser;
  activeUser = fresh;
  return { user: fresh, filterQuery: GMAIL_FILTER_QUERY };
}

export async function setAutoDailySyncPreference(enabled: boolean): Promise<UserProfile> {
  if (!activeUser) throw new Error('Please sign in first.');
  const updated = await updateLocalUser(activeUser.id, { auto_daily_sync: enabled });
  activeUser = updated;
  if (isCloudSyncActiveForUser(updated.id)) {
    await updateFirestoreUserSyncState(updated.id, { auto_daily_sync: enabled });
  }
  return updated;
}

export async function updateMonthlyBudgetSettings(params: {
  monthlyBudgetLimit: number | null;
  alertThresholdPct: number;
}): Promise<UserProfile> {
  if (!activeUser) throw new Error('Please sign in first.');
  const { normalizeBudgetTarget, normalizeAlertThresholdPct } = await import('./budget');
  const monthly_budget_limit = normalizeBudgetTarget(params.monthlyBudgetLimit);
  const budget_alert_threshold_pct = normalizeAlertThresholdPct(params.alertThresholdPct);

  const updated = await updateLocalUser(activeUser.id, {
    monthly_budget_limit,
    budget_alert_threshold_pct,
  });
  activeUser = updated;

  if (isCloudSyncActiveForUser(updated.id)) {
    await updateFirestoreUserSyncState(updated.id, {
      monthly_budget_limit,
      budget_alert_threshold_pct,
    });
  }

  return updated;
}

export async function fetchTransactions(params: {
  month?: string;
  type?: TransactionType | 'ALL';
  paymentMode?: PaymentMode | 'ALL';
  category?: ExpenseCategory | 'ALL';
  instrumentKey?: string | 'ALL';
  search?: string;
}): Promise<Transaction[]> {
  if (!activeUser) return [];
  return listLocalTransactions({
    userId: activeUser.id,
    ...params,
  });
}

export async function fetchMonthlySummary(
  month: string,
  instrumentKey?: string | 'ALL'
): Promise<DashboardSummary> {
  if (!activeUser) {
    return {
      month,
      totalDebit: 0,
      totalCredit: 0,
      netFlow: 0,
      transactionCount: 0,
      categoryBreakdown: [],
      paymentModeBreakdown: [],
      instrumentBreakdown: [],
      dailyTrend: [],
    };
  }
  return computeLocalMonthlySummary(activeUser.id, month, instrumentKey);
}

export async function fetchMultiMonthTrends(
  anchorMonth: string,
  count = 6
): Promise<MonthSpendPoint[]> {
  if (!activeUser) return [];
  return fetchLocalMultiMonthTrends(activeUser.id, anchorMonth, count);
}

export async function fetchMonthlyTotalsMap(
  months: string[]
): Promise<Record<string, number>> {
  if (!activeUser) return {};
  return fetchLocalMonthlyTotalsMap(activeUser.id, months);
}

export async function fetchMonthCategoryGroups(
  month: string
): Promise<MonthCategoryGroupsResult | null> {
  if (!activeUser) return null;
  return fetchLocalMonthCategoryGroups(activeUser.id, month);
}

export async function createManualTransaction(payload: {
  amount: number;
  currency?: string;
  transaction_type: TransactionType;
  merchant: string;
  category: ExpenseCategory;
  payment_mode: PaymentMode;
  bank_name: string;
  payment_instrument?: string | null;
  transaction_date: string;
  notes?: string | null;
  exclude_from_totals?: boolean;
}): Promise<Transaction> {
  if (!activeUser) throw new Error('Please sign in first.');
  const { transaction } = await insertLocalTransaction({
    user_id: activeUser.id,
    ...payload,
    parser_source: 'manual',
  });
  if (isCloudSyncActiveForUser(activeUser.id)) {
    await saveTransactionsToFirestore(activeUser.id, [transaction]);
  }
  return transaction;
}

export async function updateTransactionRecord(
  id: string,
  payload: Partial<{
    amount: number;
    transaction_type: TransactionType;
    merchant: string;
    category: ExpenseCategory;
    payment_mode: PaymentMode;
    bank_name: string;
    payment_instrument: string | null;
    transaction_date: string;
    notes: string | null;
    exclude_from_totals: boolean;
  }>
): Promise<Transaction> {
  if (!activeUser) throw new Error('Please sign in first.');
  const updated = await updateLocalTransaction(activeUser.id, id, payload);
  if (isCloudSyncActiveForUser(activeUser.id)) {
    await updateTransactionInFirestore(activeUser.id, updated);
  }
  return updated;
}

export async function deleteTransactionRecord(id: string): Promise<void> {
  if (!activeUser) throw new Error('Please sign in first.');
  await deleteLocalTransaction(activeUser.id, id);
  if (isCloudSyncActiveForUser(activeUser.id)) {
    await deleteTransactionFromFirestore(activeUser.id, id);
  }
}

export async function fetchWebhookLogs(): Promise<WebhookLogEntry[]> {
  if (!activeUser) return [];
  return listLocalSyncLogs(activeUser.id, 30);
}

export async function syncGmailInbox(
  gmailAccessToken: string,
  options: {
    lookback?: '7d' | '30d' | '90d' | '180d' | 'all';
    mode?: 'all_inbox' | 'financial_keywords';
    maxMessages?: number;
    customQuery?: string;
    rescanIgnored?: boolean;
  } = {}
): Promise<GmailSyncResult> {
  if (!activeUser) throw new Error('Please sign in first.');
  const result = await syncGmailDirectlyInBrowser(activeUser, gmailAccessToken, options);
  activeUser = result.user;

  if (isCloudSyncActiveForUser(result.user.id)) {
    const updatedList = result.updatedTransactions ?? [];
    const deletedIds = result.deletedTransactionIds ?? [];
    await Promise.all([
      saveTransactionsToFirestore(result.user.id, result.newTransactions),
      ...updatedList.map((tx) => updateTransactionInFirestore(result.user.id, tx)),
      ...deletedIds.map((id) => deleteTransactionFromFirestore(result.user.id, id)),
      saveSyncLogsToFirestore(result.user.id, result.newLogs ?? []),
      updateFirestoreUserSyncState(result.user.id, {
        forwarding_status: result.user.forwarding_status,
        last_synced_at: result.user.last_synced_at ?? result.syncedAt,
        last_daily_sync_date: result.user.last_daily_sync_date ?? null,
      }),
    ]);
  }

  await reconcileAndSyncTransactions(result.user.id);

  return result;
}

export async function revokeGmailTokenNow(gmailAccessToken?: string | null): Promise<{
  tokenRevoked: boolean;
  tokenRevokedAt: string;
  user: UserProfile;
}> {
  if (!activeUser) throw new Error('Please sign in first.');
  const res = await revokeGoogleTokenDirectly(activeUser.id, gmailAccessToken);
  activeUser = res.user;
  return res;
}

export async function testLocalEmailParser(payload: {
  from: string;
  to: string;
  subject: string;
  text: string;
  messageId?: string;
}): Promise<{
  status: string;
  transaction?: Transaction;
  reason?: string;
  parser_source?: string;
  log?: WebhookLogEntry;
}> {
  if (!activeUser) throw new Error('Please sign in first.');

  const msgId = payload.messageId?.trim() || null;
  if (msgId && (await hasProcessedMessageId(activeUser.id, msgId, { includeIgnoredLogs: false }))) {
    const log = await appendLocalSyncLog({
      user_id: activeUser.id,
      recipient: activeUser.email,
      sender: payload.from,
      subject: payload.subject,
      message_id: msgId,
      outcome: 'duplicate_ignored',
      parser_source: 'local:dedup',
      detail: `Duplicate Message-ID skipped (${msgId})`,
    });
    if (isCloudSyncActiveForUser(activeUser.id)) {
      await saveSyncLogsToFirestore(activeUser.id, [log]);
    }
    return { status: 'duplicate_ignored', log };
  }

  const classification = parseEmailLocally({
    from: payload.from,
    to: payload.to,
    subject: payload.subject,
    text: payload.text,
    messageId: msgId,
    receivedAt: new Date().toISOString(),
  });

  if (classification.kind === 'non_transaction') {
    const log = await appendLocalSyncLog({
      user_id: activeUser.id,
      recipient: activeUser.email,
      sender: payload.from,
      subject: payload.subject,
      message_id: msgId,
      outcome: 'non_transaction_ignored',
      parser_source: classification.parser_source,
      detail: classification.reason,
    });
    if (isCloudSyncActiveForUser(activeUser.id)) {
      await saveSyncLogsToFirestore(activeUser.id, [log]);
    }
    return {
      status: 'ignored_non_transaction',
      reason: classification.reason,
      parser_source: classification.parser_source,
      log,
    };
  }

  const { transaction, duplicate } = await insertLocalTransaction({
    user_id: activeUser.id,
    message_id: msgId,
    ...classification.transaction,
  });

  if (duplicate) {
    const log = await appendLocalSyncLog({
      user_id: activeUser.id,
      recipient: activeUser.email,
      sender: payload.from,
      subject: payload.subject,
      message_id: msgId,
      outcome: 'duplicate_ignored',
      parser_source: transaction.parser_source,
      detail: `Duplicate Message-ID skipped (${transaction.id})`,
    });
    if (isCloudSyncActiveForUser(activeUser.id)) {
      await saveSyncLogsToFirestore(activeUser.id, [log]);
    }
    return { status: 'duplicate_ignored', transaction, log };
  }

  const log = await appendLocalSyncLog({
    user_id: activeUser.id,
    recipient: activeUser.email,
    sender: payload.from,
    subject: payload.subject,
    message_id: msgId,
    outcome: 'transaction_saved',
    parser_source: transaction.parser_source,
    detail: `${transaction.transaction_type} ${transaction.currency} ${transaction.amount} · ${transaction.merchant}`,
  });

  if (isCloudSyncActiveForUser(activeUser.id)) {
    await Promise.all([
      saveTransactionsToFirestore(activeUser.id, [transaction]),
      saveSyncLogsToFirestore(activeUser.id, [log]),
    ]);
  }

  return { status: 'transaction_saved', transaction, log };
}

export async function exportDeviceLedgerBackup(): Promise<string> {
  if (!activeUser) throw new Error('Please sign in first.');
  return exportLocalBackupJson(activeUser.id);
}

export async function importDeviceLedgerBackup(rawJson: string): Promise<number> {
  if (!activeUser) throw new Error('Please sign in first.');
  const before = new Set((await listAllLocalTransactionsRaw(activeUser.id)).map((t) => t.id));
  const imported = await importLocalBackupJson(activeUser.id, rawJson);
  if (imported > 0) {
    if (isCloudSyncActiveForUser(activeUser.id)) {
      const afterAll = await listAllLocalTransactionsRaw(activeUser.id);
      const newlyImported = afterAll.filter((t) => !before.has(t.id));
      await saveTransactionsToFirestore(activeUser.id, newlyImported);
    }
    await reconcileAndSyncTransactions(activeUser.id);
  }
  return imported;
}

export function formatCurrency(amount: number, currency = 'INR'): string {
  try {
    return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
    }).format(amount);
  } catch {
    return `₹${amount.toLocaleString('en-IN')}`;
  }
}
