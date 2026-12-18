import {
  areTransactionsDuplicates,
  EMAIL_PARSER_VERSION,
  isCreditCardBillPaymentText,
  isMerchantOrderSummaryEmail,
  isPromotionalMerchantLabel,
  isServiceOrPolicyNotice,
  parseEmailLocally,
  reconcileOutdatedEmailTransaction,
} from './emailParser';
import {
  appendLocalSyncLog,
  deleteLocalTransaction,
  findLocalTransactionByMessageId,
  hasProcessedMessageId,
  insertLocalTransaction,
  listAllLocalTransactionsRaw,
  updateLocalTransaction,
  updateLocalUser,
} from './localDb';
import { getLocalDateKey } from './syncSchedule';
import { buildDeterministicGmailTxId } from './validation';
import type { GmailSyncResult, Transaction, UserProfile, WebhookLogEntry } from '../types';

export const GMAIL_FILTER_QUERY =
  '(debited OR spent OR credited OR paid OR sent OR "UPI" OR "transaction alert" OR "credit card" OR "debit card" OR "bank alert")';

const GMAIL_USER_API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

interface GmailMessagePart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailMessagePart[];
}

interface GmailMessageResponse {
  id: string;
  internalDate?: string;
  snippet?: string;
  payload?: {
    mimeType?: string;
    headers?: Array<{ name?: string; value?: string }>;
    body?: { data?: string };
    parts?: GmailMessagePart[];
  };
}

function decodeBase64Url(encoded: string): string {
  const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function extractMimeBodies(
  part: GmailMessagePart | undefined
): { text: string; html: string } {
  if (!part) return { text: '', html: '' };
  let text = '';
  let html = '';

  const mime = (part.mimeType || '').toLowerCase();
  if (part.body?.data) {
    const decoded = decodeBase64Url(part.body.data);
    if (mime === 'text/plain') {
      text += (text ? '\n' : '') + decoded;
    } else if (mime === 'text/html') {
      html += (html ? '\n' : '') + decoded;
    } else if (!part.parts) {
      if (/<[a-z][\s\S]*>/i.test(decoded)) {
        html += (html ? '\n' : '') + decoded;
      } else {
        text += (text ? '\n' : '') + decoded;
      }
    }
  }

  if (Array.isArray(part.parts)) {
    for (const child of part.parts) {
      const nested = extractMimeBodies(child);
      if (nested.text) text += (text ? '\n' : '') + nested.text;
      if (nested.html) html += (html ? '\n' : '') + nested.html;
    }
  }

  return { text, html };
}

function getHeader(
  headers: Array<{ name?: string; value?: string }> | undefined,
  name: string
): string {
  if (!headers) return '';
  const target = name.toLowerCase();
  const found = headers.find((h) => (h.name || '').toLowerCase() === target);
  return found?.value?.trim() || '';
}

function buildGmailSearchQuery(params: {
  lookback: '7d' | '30d' | '90d' | '180d' | 'all';
  mode: 'all_inbox' | 'financial_keywords';
  customQuery?: string;
}): string {
  const parts: string[] = [];

  if (params.customQuery && params.customQuery.trim().length > 0) {
    parts.push(params.customQuery.trim());
  } else if (params.mode === 'financial_keywords') {
    parts.push(GMAIL_FILTER_QUERY);
  } else {
    parts.push('-in:spam -in:trash');
  }

  if (params.lookback !== 'all') {
    parts.push(`newer_than:${params.lookback}`);
  }

  return parts.join(' ');
}

function isOutdatedEmailParserTx(tx: Transaction | undefined): tx is Transaction {
  if (!tx) return false;
  if (!tx.parser_source || tx.parser_source === 'manual' || tx.parser_source === 'backup-import') {
    return false;
  }
  return !tx.parser_source.endsWith(`:${EMAIL_PARSER_VERSION}`);
}

export async function syncGmailDirectlyInBrowser(
  user: UserProfile,
  accessToken: string,
  options: {
    lookback?: '7d' | '30d' | '90d' | '180d' | 'all';
    mode?: 'all_inbox' | 'financial_keywords';
    maxMessages?: number;
    customQuery?: string;
    rescanIgnored?: boolean;
  } = {}
): Promise<GmailSyncResult> {
  const lookback = options.lookback ?? '30d';
  const mode = options.mode ?? 'all_inbox';
  const maxMessages = options.maxMessages ?? 50;
  const rescanIgnored = options.rescanIgnored ?? false;
  const queryUsed = buildGmailSearchQuery({
    lookback,
    mode,
    customQuery: options.customQuery,
  });

  // 1. Verify profile & token directly against Gmail API
  const profileRes = await fetch(`${GMAIL_USER_API}/profile`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (profileRes.status === 401 || profileRes.status === 403) {
    throw new Error(
      'Gmail read-only permission expired or was not granted. Please reconnect your dedicated Gmail account.'
    );
  }
  if (!profileRes.ok) {
    throw new Error(`Gmail profile check failed (${profileRes.status}).`);
  }

  const profileData = (await profileRes.json()) as { emailAddress?: string };
  const gmailAddress = profileData.emailAddress || user.email;

  // 2. List matching messages
  const listUrl = `${GMAIL_USER_API}/messages?maxResults=${maxMessages}&q=${encodeURIComponent(queryUsed)}`;
  const listRes = await fetch(listUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!listRes.ok) {
    const errText = await listRes.text();
    throw new Error(`Gmail API message list failed: ${errText.slice(0, 180)}`);
  }

  const listData = (await listRes.json()) as {
    messages?: Array<{ id: string }>;
  };
  const messageRefs = listData.messages || [];

  let scannedCount = 0;
  let addedCount = 0;
  let updatedCount = 0;
  let deletedCount = 0;
  let duplicateCount = 0;
  let skippedNonTransactionCount = 0;
  let errorCount = 0;
  const newTransactions: Transaction[] = [];
  const updatedTransactions: Transaction[] = [];
  const deletedTransactionIds: string[] = [];
  const newLogs: WebhookLogEntry[] = [];
  const knownTransactions = await listAllLocalTransactionsRaw(user.id);

  for (const ref of messageRefs) {
    const gmailKey = `gmail:${ref.id}`;
    const alreadyProcessed = await hasProcessedMessageId(user.id, gmailKey, {
      includeIgnoredLogs: !rescanIgnored,
      currentParserVersion: EMAIL_PARSER_VERSION,
    });
    if (alreadyProcessed) {
      duplicateCount += 1;
      continue;
    }

    const existingByGmail = await findLocalTransactionByMessageId(user.id, gmailKey);

    scannedCount += 1;
    try {
      const msgRes = await fetch(
        `${GMAIL_USER_API}/messages/${encodeURIComponent(ref.id)}?format=full`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );

      if (!msgRes.ok) {
        errorCount += 1;
        continue;
      }

      const msg = (await msgRes.json()) as GmailMessageResponse;
      const headers = msg.payload?.headers;
      const from = getHeader(headers, 'From') || 'unknown@sender';
      const to = getHeader(headers, 'To') || gmailAddress;
      const subject = getHeader(headers, 'Subject') || '(No Subject)';
      const rfcMessageId = getHeader(headers, 'Message-ID') || gmailKey;

      if (
        !existingByGmail &&
        rfcMessageId !== gmailKey &&
        (await hasProcessedMessageId(user.id, rfcMessageId, {
          includeIgnoredLogs: !rescanIgnored,
          currentParserVersion: EMAIL_PARSER_VERSION,
        }))
      ) {
        duplicateCount += 1;
        continue;
      }

      const existingTx =
        existingByGmail ||
        (rfcMessageId !== gmailKey
          ? await findLocalTransactionByMessageId(user.id, rfcMessageId)
          : undefined);

      const receivedAt = msg.internalDate
        ? new Date(Number(msg.internalDate)).toISOString()
        : new Date().toISOString();

      const { text, html } = extractMimeBodies(msg.payload);

      const classification = parseEmailLocally({
        from,
        to,
        subject,
        text,
        html,
        snippet: msg.snippet || '',
        messageId: gmailKey,
        receivedAt,
      });

      if (existingTx && isOutdatedEmailParserTx(existingTx)) {
        if (classification.kind === 'transaction') {
          const upgraded = await updateLocalTransaction(user.id, existingTx.id, {
            amount: classification.transaction.amount,
            transaction_type: classification.transaction.transaction_type,
            merchant: classification.transaction.merchant,
            category: classification.transaction.category,
            payment_mode: classification.transaction.payment_mode,
            bank_name: classification.transaction.bank_name,
            payment_instrument: classification.transaction.payment_instrument ?? null,
            transaction_date: classification.transaction.transaction_date,
            raw_email_snippet: classification.transaction.raw_email_snippet,
            exclude_from_totals: Boolean(classification.transaction.exclude_from_totals),
            parser_source: classification.transaction.parser_source,
          });
          updatedTransactions.push(upgraded);
          updatedCount += 1;
          const idx = knownTransactions.findIndex((t) => t.id === upgraded.id);
          if (idx >= 0) knownTransactions[idx] = upgraded;
        } else {
          const isBillRelated =
            !isPromotionalMerchantLabel(existingTx.merchant || '') &&
            !isServiceOrPolicyNotice(subject, text) &&
            !isMerchantOrderSummaryEmail(subject, text) &&
            isCreditCardBillPaymentText(
              `${from}\n${subject}\n${text}\n${existingTx.raw_email_snippet || ''}`,
              from,
              existingTx.merchant,
              existingTx.bank_name
            );
          if (isBillRelated) {
            const reconciled = reconcileOutdatedEmailTransaction(existingTx);
            const nextParserSource =
              reconciled?.parser_source ||
              `${existingTx.parser_source.replace(/:v\d+$/i, '')}:${EMAIL_PARSER_VERSION}`.slice(
                0,
                64
              );
            const upgraded = await updateLocalTransaction(user.id, existingTx.id, {
              merchant: reconciled?.merchant ?? existingTx.merchant,
              transaction_type: reconciled?.transaction_type ?? existingTx.transaction_type,
              category: reconciled?.category ?? 'Credit Card Payment',
              exclude_from_totals: true,
              parser_source: nextParserSource,
            });
            updatedTransactions.push(upgraded);
            updatedCount += 1;
          } else {
            await deleteLocalTransaction(user.id, existingTx.id);
            deletedTransactionIds.push(existingTx.id);
            deletedCount += 1;
            skippedNonTransactionCount += 1;
            const delIdx = knownTransactions.findIndex((t) => t.id === existingTx.id);
            if (delIdx >= 0) knownTransactions.splice(delIdx, 1);
            const log = await appendLocalSyncLog({
              user_id: user.id,
              recipient: gmailAddress,
              sender: from,
              subject,
              message_id: gmailKey,
              outcome: 'non_transaction_ignored',
              parser_source: classification.parser_source,
              detail: classification.reason,
            });
            newLogs.push(log);
          }
        }
        continue;
      }

      if (classification.kind === 'transaction') {
        const candidateId = buildDeterministicGmailTxId(gmailKey);
        const nowIso = new Date().toISOString();
        const candidatePreview: Transaction = {
          id: candidateId,
          user_id: user.id,
          message_id: gmailKey,
          ...classification.transaction,
          notes: null,
          created_at: nowIso,
          updated_at: nowIso,
        };

        const semanticDuplicate = knownTransactions.find((ex) =>
          areTransactionsDuplicates(ex, candidatePreview)
        );
        if (semanticDuplicate) {
          duplicateCount += 1;
          const log = await appendLocalSyncLog({
            user_id: user.id,
            recipient: gmailAddress,
            sender: from,
            subject,
            message_id: gmailKey,
            outcome: 'duplicate_ignored',
            parser_source: `local:dedup:${EMAIL_PARSER_VERSION}`,
            detail: `Matched existing ${semanticDuplicate.currency} ${semanticDuplicate.amount} entry (${semanticDuplicate.merchant})`,
          });
          newLogs.push(log);
          continue;
        }

        const { transaction, duplicate } = await insertLocalTransaction({
          id: candidateId,
          user_id: user.id,
          message_id: gmailKey,
          ...classification.transaction,
        });

        if (duplicate) {
          duplicateCount += 1;
        } else {
          addedCount += 1;
          newTransactions.push(transaction);
          knownTransactions.push(transaction);
          const log = await appendLocalSyncLog({
            user_id: user.id,
            recipient: gmailAddress,
            sender: from,
            subject,
            message_id: gmailKey,
            outcome: 'transaction_saved',
            parser_source: transaction.parser_source,
            detail: `${transaction.transaction_type} ${transaction.currency} ${transaction.amount} · ${transaction.merchant}`,
          });
          newLogs.push(log);
        }
      } else {
        skippedNonTransactionCount += 1;
        const log = await appendLocalSyncLog({
          user_id: user.id,
          recipient: gmailAddress,
          sender: from,
          subject,
          message_id: gmailKey,
          outcome: 'non_transaction_ignored',
          parser_source: classification.parser_source,
          detail: classification.reason,
        });
        newLogs.push(log);
      }
    } catch {
      errorCount += 1;
    }
  }

  const syncedAt = new Date().toISOString();
  const dailyDateKey = getLocalDateKey(syncedAt);
  const updatedUser = await updateLocalUser(user.id, {
    last_synced_at: syncedAt,
    last_daily_sync_date: dailyDateKey,
    forwarding_status: 'FILTER_ACTIVE',
  });

  return {
    gmailAddress,
    queryUsed,
    scannedCount,
    addedCount,
    updatedCount,
    deletedCount,
    duplicateCount,
    skippedNonTransactionCount,
    errorCount,
    syncedAt,
    newTransactions,
    updatedTransactions,
    deletedTransactionIds,
    newLogs,
    user: updatedUser,
  };
}

export async function revokeGoogleTokenDirectly(
  userId: string,
  accessToken?: string | null
): Promise<{ tokenRevoked: boolean; tokenRevokedAt: string; user: UserProfile }> {
  let revoked = false;
  if (accessToken) {
    try {
      const res = await fetch(GOOGLE_REVOKE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: accessToken }).toString(),
      });
      revoked = res.ok;
    } catch {
      revoked = false;
    }
  }

  const revokedAt = new Date().toISOString();
  const user = await updateLocalUser(userId, { token_revoked_at: revokedAt });
  return { tokenRevoked: revoked, tokenRevokedAt: revokedAt, user };
}
