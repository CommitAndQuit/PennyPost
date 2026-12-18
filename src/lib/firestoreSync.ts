import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebaseAuth';
import {
  normalizeAlertThresholdPct,
  normalizeBudgetTarget,
} from './budget';
import {
  isValidBlueprintId,
  sanitizeSyncLogFields,
  sanitizeTransactionFields,
  sanitizeUserProfileFields,
} from './validation';
import type {
  ForwardingStatus,
  Transaction,
  UserProfile,
  WebhookLogEntry,
} from '../types';

const SANDBOX_UID = 'sandbox_device_user';

// In-memory session cache of document IDs already verified in Firestore to avoid duplicate creates
const knownFirestoreTxIds = new Set<string>();
const knownFirestoreLogIds = new Set<string>();

export function isCloudSyncActiveForUser(userId?: string | null): boolean {
  if (!userId || userId === SANDBOX_UID) return false;
  return Boolean(auth.currentUser && auth.currentUser.uid === userId);
}

export function clearFirestoreSyncCaches(): void {
  knownFirestoreTxIds.clear();
  knownFirestoreLogIds.clear();
}

export async function ensureFirestoreUserProfile(params: {
  uid: string;
  email: string;
  displayName: string | null;
  localProfile?: UserProfile;
}): Promise<UserProfile> {
  if (!isCloudSyncActiveForUser(params.uid)) {
    throw new Error('Firebase authenticated session required for Firestore sync.');
  }
  const userPath = `users/${params.uid}`;
  const userRef = doc(db, 'users', params.uid);

  let snap;
  try {
    snap = await getDoc(userRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }

  const nowIso = new Date().toISOString();
  const normalizedEmail = params.email.trim().toLowerCase();
  const normalizedName = params.displayName?.trim() || '';

  if (!snap.exists()) {
    const baseProfile: UserProfile = params.localProfile ?? {
      id: params.uid,
      email: normalizedEmail,
      display_name: normalizedName || null,
      inbound_alias: normalizedEmail,
      forwarding_status: 'NOT_STARTED',
      verification_url: null,
      gmail_filter_id: null,
      token_revoked_at: null,
      last_synced_at: null,
      last_daily_sync_date: null,
      auto_daily_sync: true,
      monthly_budget_limit: null,
      budget_alert_threshold_pct: 80,
      created_at: nowIso,
      updated_at: nowIso,
    };
    const sanitized = sanitizeUserProfileFields({
      ...baseProfile,
      id: params.uid,
      email: normalizedEmail,
      display_name: normalizedName || baseProfile.display_name,
    });
    try {
      await setDoc(userRef, {
        ...sanitized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, userPath);
    }

    return {
      ...baseProfile,
      email: sanitized.email,
      display_name: sanitized.display_name || null,
      forwarding_status: sanitized.forwarding_status,
      last_synced_at: sanitized.last_synced_at || null,
      last_daily_sync_date: sanitized.last_daily_sync_date || null,
      auto_daily_sync: sanitized.auto_daily_sync,
      monthly_budget_limit: sanitized.monthly_budget_limit > 0 ? sanitized.monthly_budget_limit : null,
      budget_alert_threshold_pct: sanitized.budget_alert_threshold_pct,
      created_at: sanitized.created_at_iso,
      updated_at: sanitized.updated_at_iso,
    };
  }

  const data = snap.data() as Record<string, unknown>;
  const existingEmail = typeof data.email === 'string' ? data.email : normalizedEmail;
  const existingName = typeof data.display_name === 'string' ? data.display_name : '';
  const existingStatus =
    typeof data.forwarding_status === 'string'
      ? (data.forwarding_status as ForwardingStatus)
      : 'NOT_STARTED';
  const existingLastSynced =
    typeof data.last_synced_at === 'string' && data.last_synced_at ? data.last_synced_at : null;
  const existingDailyDate =
    typeof data.last_daily_sync_date === 'string' && data.last_daily_sync_date
      ? data.last_daily_sync_date
      : null;
  const existingAutoDaily = typeof data.auto_daily_sync === 'boolean' ? data.auto_daily_sync : true;
  const existingBudgetLimit =
    typeof data.monthly_budget_limit === 'number'
      ? normalizeBudgetTarget(data.monthly_budget_limit)
      : null;
  const existingBudgetThreshold =
    typeof data.budget_alert_threshold_pct === 'number'
      ? normalizeAlertThresholdPct(data.budget_alert_threshold_pct)
      : 80;
  const createdAtIso =
    typeof data.created_at_iso === 'string' && data.created_at_iso ? data.created_at_iso : nowIso;
  const updatedAtIso =
    typeof data.updated_at_iso === 'string' && data.updated_at_iso ? data.updated_at_iso : nowIso;

  // Avoid unnecessary writes unless email or display_name changed
  const nextName = normalizedName || existingName;
  if (existingEmail !== normalizedEmail || (normalizedName && existingName !== nextName)) {
    try {
      await updateDoc(userRef, {
        email: normalizedEmail.slice(0, 254),
        display_name: nextName.slice(0, 120),
        updated_at_iso: nowIso,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, userPath);
    }
  }

  return {
    id: params.uid,
    email: normalizedEmail,
    display_name: nextName || null,
    inbound_alias: normalizedEmail,
    forwarding_status: existingStatus,
    verification_url: null,
    gmail_filter_id: null,
    token_revoked_at: params.localProfile?.token_revoked_at ?? null,
    last_synced_at: existingLastSynced,
    last_daily_sync_date: existingDailyDate,
    auto_daily_sync: existingAutoDaily,
    monthly_budget_limit: existingBudgetLimit,
    budget_alert_threshold_pct: existingBudgetThreshold,
    created_at: createdAtIso,
    updated_at: updatedAtIso,
  };
}

export async function updateFirestoreUserSyncState(
  uid: string,
  updates: Partial<{
    forwarding_status: ForwardingStatus;
    last_synced_at: string | null;
    last_daily_sync_date: string | null;
    auto_daily_sync: boolean;
    monthly_budget_limit: number | null;
    budget_alert_threshold_pct: number;
  }>
): Promise<void> {
  if (!isCloudSyncActiveForUser(uid)) return;
  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  const payload: Record<string, unknown> = {
    updated_at_iso: new Date().toISOString(),
    updatedAt: serverTimestamp(),
  };
  if (updates.forwarding_status !== undefined) {
    payload.forwarding_status = updates.forwarding_status;
  }
  if (updates.last_synced_at !== undefined) {
    payload.last_synced_at = (updates.last_synced_at || '').slice(0, 64);
  }
  if (updates.last_daily_sync_date !== undefined) {
    payload.last_daily_sync_date = (updates.last_daily_sync_date || '').slice(0, 16);
  }
  if (updates.auto_daily_sync !== undefined) {
    payload.auto_daily_sync = Boolean(updates.auto_daily_sync);
  }
  if (updates.monthly_budget_limit !== undefined) {
    payload.monthly_budget_limit = normalizeBudgetTarget(updates.monthly_budget_limit) ?? 0;
  }
  if (updates.budget_alert_threshold_pct !== undefined) {
    payload.budget_alert_threshold_pct = normalizeAlertThresholdPct(
      updates.budget_alert_threshold_pct
    );
  }

  try {
    await updateDoc(userRef, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, userPath);
  }
}

export async function hydrateWorkspaceFromFirestore(uid: string): Promise<{
  transactions: Transaction[];
  syncLogs: WebhookLogEntry[];
}> {
  if (!isCloudSyncActiveForUser(uid)) {
    return { transactions: [], syncLogs: [] };
  }

  const txPath = `users/${uid}/transactions`;
  const logsPath = `users/${uid}/syncLogs`;

  let txSnap;
  try {
    const txQuery = query(
      collection(db, 'users', uid, 'transactions'),
      where('user_id', '==', uid),
      limit(500)
    );
    txSnap = await getDocs(txQuery);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, txPath);
  }

  let logSnap;
  try {
    const logQuery = query(
      collection(db, 'users', uid, 'syncLogs'),
      where('user_id', '==', uid),
      limit(250)
    );
    logSnap = await getDocs(logQuery);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, logsPath);
  }

  const transactions: Transaction[] = txSnap.docs.map((docSnap) => {
    const d = docSnap.data() as Record<string, unknown>;
    knownFirestoreTxIds.add(docSnap.id);
    return {
      id: typeof d.id === 'string' ? d.id : docSnap.id,
      user_id: typeof d.user_id === 'string' ? d.user_id : uid,
      message_id: typeof d.message_id === 'string' && d.message_id ? d.message_id : null,
      amount: typeof d.amount === 'number' ? d.amount : 0,
      currency: typeof d.currency === 'string' ? d.currency : 'INR',
      transaction_type: d.transaction_type === 'CREDIT' ? 'CREDIT' : 'DEBIT',
      merchant: typeof d.merchant === 'string' ? d.merchant : 'Unknown Merchant',
      category: d.category as Transaction['category'],
      payment_mode: d.payment_mode as Transaction['payment_mode'],
      bank_name: typeof d.bank_name === 'string' ? d.bank_name : 'Bank',
      payment_instrument:
        typeof d.payment_instrument === 'string' && d.payment_instrument
          ? d.payment_instrument
          : null,
      transaction_date:
        typeof d.transaction_date === 'string' ? d.transaction_date : new Date().toISOString(),
      raw_email_snippet:
        typeof d.raw_email_snippet === 'string' && d.raw_email_snippet
          ? d.raw_email_snippet
          : null,
      parser_source: typeof d.parser_source === 'string' ? d.parser_source : 'firestore',
      notes: typeof d.notes === 'string' && d.notes ? d.notes : null,
      exclude_from_totals: Boolean(
        d.exclude_from_totals || d.category === 'Credit Card Payment'
      ),
      created_at:
        typeof d.created_at_iso === 'string' && d.created_at_iso
          ? d.created_at_iso
          : new Date().toISOString(),
      updated_at:
        typeof d.updated_at_iso === 'string' && d.updated_at_iso
          ? d.updated_at_iso
          : new Date().toISOString(),
    };
  });

  const syncLogs: WebhookLogEntry[] = logSnap.docs.map((docSnap) => {
    const d = docSnap.data() as Record<string, unknown>;
    knownFirestoreLogIds.add(docSnap.id);
    return {
      id: typeof d.id === 'string' ? d.id : docSnap.id,
      user_id: typeof d.user_id === 'string' ? d.user_id : uid,
      recipient: typeof d.recipient === 'string' ? d.recipient : '',
      sender: typeof d.sender === 'string' ? d.sender : '',
      subject: typeof d.subject === 'string' ? d.subject : '(No Subject)',
      message_id: typeof d.message_id === 'string' && d.message_id ? d.message_id : null,
      outcome: d.outcome as WebhookLogEntry['outcome'],
      parser_source:
        typeof d.parser_source === 'string' && d.parser_source ? d.parser_source : null,
      detail: typeof d.detail === 'string' && d.detail ? d.detail : null,
      created_at:
        typeof d.created_at_iso === 'string' && d.created_at_iso
          ? d.created_at_iso
          : new Date().toISOString(),
    };
  });

  return { transactions, syncLogs };
}

export async function saveTransactionsToFirestore(
  uid: string,
  transactions: Transaction[]
): Promise<void> {
  if (!isCloudSyncActiveForUser(uid) || transactions.length === 0) return;

  const toCreate = transactions.filter(
    (tx) => isValidBlueprintId(tx.id) && !knownFirestoreTxIds.has(tx.id)
  );
  if (toCreate.length === 0) return;

  const CHUNK_SIZE = 350;
  for (let i = 0; i < toCreate.length; i += CHUNK_SIZE) {
    const chunk = toCreate.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const tx of chunk) {
      const sanitized = sanitizeTransactionFields({ ...tx, user_id: uid });
      const ref = doc(db, 'users', uid, 'transactions', sanitized.id);
      batch.set(ref, {
        ...sanitized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
      for (const tx of chunk) {
        knownFirestoreTxIds.add(tx.id);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}/transactions`);
    }
  }
}

export async function updateTransactionInFirestore(
  uid: string,
  tx: Transaction
): Promise<void> {
  if (!isCloudSyncActiveForUser(uid)) return;
  const sanitized = sanitizeTransactionFields({ ...tx, user_id: uid });
  const txPath = `users/${uid}/transactions/${sanitized.id}`;
  const txRef = doc(db, 'users', uid, 'transactions', sanitized.id);

  if (!knownFirestoreTxIds.has(sanitized.id)) {
    try {
      const existingSnap = await getDoc(txRef);
      if (!existingSnap.exists()) {
        await setDoc(txRef, {
          ...sanitized,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        knownFirestoreTxIds.add(sanitized.id);
        return;
      }
      knownFirestoreTxIds.add(sanitized.id);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, txPath);
    }
  }

  try {
    await updateDoc(txRef, {
      amount: sanitized.amount,
      transaction_type: sanitized.transaction_type,
      merchant: sanitized.merchant,
      category: sanitized.category,
      payment_mode: sanitized.payment_mode,
      bank_name: sanitized.bank_name,
      payment_instrument: sanitized.payment_instrument,
      transaction_date: sanitized.transaction_date,
      notes: sanitized.notes,
      exclude_from_totals: sanitized.exclude_from_totals,
      parser_source: sanitized.parser_source,
      updated_at_iso: sanitized.updated_at_iso,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, txPath);
  }
}

export async function deleteTransactionFromFirestore(uid: string, txId: string): Promise<void> {
  if (!isCloudSyncActiveForUser(uid) || !isValidBlueprintId(txId)) return;
  const txPath = `users/${uid}/transactions/${txId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'transactions', txId));
    knownFirestoreTxIds.delete(txId);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, txPath);
  }
}

export async function saveSyncLogsToFirestore(
  uid: string,
  logs: WebhookLogEntry[]
): Promise<void> {
  if (!isCloudSyncActiveForUser(uid) || logs.length === 0) return;

  const toCreate = logs.filter(
    (entry) => isValidBlueprintId(entry.id) && !knownFirestoreLogIds.has(entry.id)
  );
  if (toCreate.length === 0) return;

  const CHUNK_SIZE = 350;
  for (let i = 0; i < toCreate.length; i += CHUNK_SIZE) {
    const chunk = toCreate.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const entry of chunk) {
      const sanitized = sanitizeSyncLogFields({ ...entry, user_id: uid });
      const ref = doc(db, 'users', uid, 'syncLogs', sanitized.id);
      batch.set(ref, {
        ...sanitized,
        createdAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
      for (const entry of chunk) {
        knownFirestoreLogIds.add(entry.id);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}/syncLogs`);
    }
  }
}
