import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Mail,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  revokeGmailTokenNow,
  setAutoDailySyncPreference,
  syncGmailInbox,
} from '../lib/api';
import {
  clearCachedGmailAccessToken,
  signInWithGoogleForGmailSync,
} from '../lib/firebaseAuth';
import type { GmailSyncResult, Transaction, UserProfile, WebhookLogEntry } from '../types';

interface GmailSyncPanelProps {
  user: UserProfile;
  isSandboxMode: boolean;
  filterQuery: string;
  gmailAccessToken: string | null;
  syncLogs: WebhookLogEntry[];
  onGmailTokenChange: (token: string | null) => void;
  onGoogleAuthenticated: (idToken: string, gmailAccessToken: string) => Promise<void>;
  onUserUpdated: (user: UserProfile) => void;
  onSyncComplete: (newTransactions?: Transaction[]) => Promise<void>;
  onOpenTransactions: () => void;
}

const LOOKBACK_OPTIONS: Array<{ value: '7d' | '30d' | '90d' | '180d' | 'all'; label: string }> = [
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: '90d', label: 'Last 90 days' },
  { value: '180d', label: 'Last 6 months' },
  { value: 'all', label: 'All time' },
];

export const GmailSyncPanel: React.FC<GmailSyncPanelProps> = ({
  user,
  isSandboxMode,
  filterQuery,
  gmailAccessToken,
  syncLogs,
  onGmailTokenChange,
  onGoogleAuthenticated,
  onUserUpdated,
  onSyncComplete,
  onOpenTransactions,
}) => {
  const [lookback, setLookback] = useState<'7d' | '30d' | '90d' | '180d' | 'all'>('30d');
  const [mode, setMode] = useState<'all_inbox' | 'financial_keywords'>('financial_keywords');
  const [maxMessages, setMaxMessages] = useState<number>(100);
  const [customQuery, setCustomQuery] = useState('');
  const [rescanIgnored, setRescanIgnored] = useState(false);
  const [busy, setBusy] = useState<'oauth' | 'sync' | 'revoke' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<GmailSyncResult | null>(null);
  const [copiedFilter, setCopiedFilter] = useState(false);

  const handleConnectGmail = async () => {
    setErrorMsg(null);
    setBusy('oauth');
    try {
      const { idToken, gmailAccessToken: token } = await signInWithGoogleForGmailSync();
      await onGoogleAuthenticated(idToken, token);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.'
      );
    } finally {
      setBusy(null);
    }
  };

  const handleSyncNow = async () => {
    setErrorMsg(null);
    let activeToken = gmailAccessToken;

    if (!activeToken) {
      setBusy('oauth');
      try {
        const { idToken, gmailAccessToken: token } = await signInWithGoogleForGmailSync();
        await onGoogleAuthenticated(idToken, token);
        activeToken = token;
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Please sign in with your expense Gmail account first.'
        );
        setBusy(null);
        return;
      }
    }

    setBusy('sync');
    try {
      const result = await syncGmailInbox(activeToken, {
        lookback,
        mode,
        maxMessages,
        customQuery: customQuery.trim() || undefined,
        rescanIgnored,
      });
      setLastSync(result);
      onUserUpdated(result.user);
      await onSyncComplete(result.newTransactions);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to sync Gmail inbox.';
      setErrorMsg(msg);
      if (msg.toLowerCase().includes('expired') || msg.toLowerCase().includes('reconnect')) {
        clearCachedGmailAccessToken();
        onGmailTokenChange(null);
      }
    } finally {
      setBusy(null);
    }
  };

  const handleRevokeAccess = async () => {
    setErrorMsg(null);
    setBusy('revoke');
    try {
      const res = await revokeGmailTokenNow(gmailAccessToken);
      clearCachedGmailAccessToken();
      onGmailTokenChange(null);
      onUserUpdated(res.user);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to revoke access token.');
    } finally {
      setBusy(null);
    }
  };

  const handleCopyFilter = async () => {
    try {
      await navigator.clipboard.writeText(filterQuery);
      setCopiedFilter(true);
      setTimeout(() => setCopiedFilter(false), 1800);
    } catch {
      // ignore clipboard failures
    }
  };

  const isGmailConnected = Boolean(gmailAccessToken) && !isSandboxMode;

  return (
    <div className="space-y-6">
      {/* Connection & Sync Hero Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-1.5">
            <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Dedicated Expense Inbox &amp; Cloud Sync
            </h2>
            <p className="max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Forward your bank, UPI, and card alerts to a dedicated Gmail account. PennyPost parses new messages on your device, saves them to your private Firestore database and local cache so page reloads load instantly without re-scanning your inbox, and prompts or checks daily for new emails.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {isGmailConnected ? (
              <>
                <button
                  type="button"
                  onClick={handleConnectGmail}
                  disabled={busy !== null}
                  className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
                >
                  Switch Gmail Account
                </button>
                <button
                  type="button"
                  onClick={handleRevokeAccess}
                  disabled={busy !== null}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 text-xs font-medium text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300 transition-colors whitespace-nowrap"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>{busy === 'revoke' ? 'Revoking...' : 'Disconnect Token'}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleConnectGmail}
                disabled={busy !== null}
                className="gsi-material-button"
              >
                <div className="gsi-material-button-content-wrapper">
                  <div className="gsi-material-button-icon">
                    <svg viewBox="0 0 48 48" style={{ display: 'block' }}>
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                    </svg>
                  </div>
                  <span className="gsi-material-button-contents">
                    {busy === 'oauth' ? 'Connecting...' : 'Sign in with Google'}
                  </span>
                </div>
              </button>
            )}
          </div>
        </div>

        {/* Account Status Strip */}
        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-slate-100 pt-5 text-sm sm:grid-cols-3 dark:border-slate-800">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Connected Mailbox</div>
            <div className="mt-1 truncate font-mono-tabular text-sm font-medium text-slate-900 dark:text-slate-100">
              {isSandboxMode ? 'Sandbox (Sign in with Google)' : user.email}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Permission Level</div>
            <div className="mt-1 font-medium text-slate-900 dark:text-slate-100">
              {isGmailConnected
                ? 'Read-Only Active (In Memory)'
                : 'Not Connected (No Token Held)'}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Last Synced</div>
            <div className="mt-1 font-mono-tabular text-sm font-medium text-slate-900 dark:text-slate-100">
              {user.last_synced_at
                ? new Date(user.last_synced_at).toLocaleString('en-IN')
                : 'Never synced'}
            </div>
          </div>
        </div>
      </section>

      {/* Error Banner */}
      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50/80 p-4 text-sm text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Sync Result Banner */}
      {lastSync && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-5 text-sm text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
              <span>Sync Complete · {lastSync.gmailAddress}</span>
            </div>
            {lastSync.addedCount > 0 && (
              <button
                type="button"
                onClick={onOpenTransactions}
                className="min-h-[34px] rounded-lg bg-emerald-700 px-3 text-xs font-medium text-white hover:bg-emerald-800 transition-colors"
              >
                View Transactions
              </button>
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-emerald-900 dark:text-emerald-300">
            <span>
              Added: <strong className="font-mono-tabular">{lastSync.addedCount}</strong>
            </span>
            {(lastSync.updatedCount ?? 0) > 0 && (
              <span>
                Upgraded: <strong className="font-mono-tabular">{lastSync.updatedCount}</strong>
              </span>
            )}
            <span>
              Already Synced: <strong className="font-mono-tabular">{lastSync.duplicateCount}</strong>
            </span>
            <span>
              Non-Transactions Skipped:{' '}
              <strong className="font-mono-tabular">{lastSync.skippedNonTransactionCount}</strong>
            </span>
            <span>
              Newly Scanned: <strong className="font-mono-tabular">{lastSync.scannedCount}</strong>
            </span>
          </div>
          {lastSync.addedCount === 0 && lastSync.scannedCount === 0 && lastSync.duplicateCount === 0 && (
            <p className="mt-2 text-xs text-emerald-900/80 dark:text-emerald-300/90">
              No emails matched the current search window. Try increasing the Date Lookback Window (e.g., Last 90 days or All time) or switching Inbox Scan Mode.
            </p>
          )}
          {lastSync.addedCount === 0 && lastSync.duplicateCount > 0 && (
            <p className="mt-2 text-xs text-emerald-900/80 dark:text-emerald-300/90">
              Previously scanned emails were skipped. Check &ldquo;Re-scan previously skipped emails&rdquo; below to re-parse them with the latest parser.
            </p>
          )}
        </div>
      )}

      {/* 2-Column Controls + Dedicated Gmail Setup Guide */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Sync Controls */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Sync Settings
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Choose how far back to pull messages and whether to scan every email in your dedicated mailbox or filter by financial keywords.
          </p>

          <div className="mt-5 space-y-5">
            {/* Scope Mode Segmented Control */}
            <div>
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Inbox Scan Mode
              </div>
              <div className="mt-2 grid grid-cols-1 gap-1.5 rounded-lg bg-slate-100 p-1 sm:grid-cols-2 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setMode('financial_keywords')}
                  className={`min-h-[40px] rounded-md px-3 text-xs font-medium transition-colors ${
                    mode === 'financial_keywords'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  Financial Keywords (Recommended)
                </button>
                <button
                  type="button"
                  onClick={() => setMode('all_inbox')}
                  className={`min-h-[40px] rounded-md px-3 text-xs font-medium transition-colors ${
                    mode === 'all_inbox'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  All Inbox Emails (Dedicated Vault)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Date Lookback Window
                </label>
                <select
                  value={lookback}
                  onChange={(e) =>
                    setLookback(e.target.value as '7d' | '30d' | '90d' | '180d' | 'all')
                  }
                  className="mt-1.5 w-full min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {LOOKBACK_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Max Emails Per Sync
                </label>
                <select
                  value={maxMessages}
                  onChange={(e) => setMaxMessages(Number(e.target.value))}
                  className="mt-1.5 w-full min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 font-mono-tabular text-sm text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value={20}>20 messages</option>
                  <option value={50}>50 messages</option>
                  <option value={100}>100 messages</option>
                  <option value={200}>200 messages</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Optional Custom Gmail Search Filter
              </label>
              <input
                type="text"
                value={customQuery}
                onChange={(e) => setCustomQuery(e.target.value)}
                placeholder='e.g., from:hdfcbank.net OR subject:"UPI"'
                className="mt-1.5 w-full min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 font-mono-tabular text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div className="space-y-2.5">
              <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={user.auto_daily_sync !== false}
                  disabled={isSandboxMode}
                  onChange={async (e) => {
                    try {
                      const updated = await setAutoDailySyncPreference(e.target.checked);
                      onUserUpdated(updated);
                    } catch (err: unknown) {
                      setErrorMsg(
                        err instanceof Error ? err.message : 'Failed to save daily sync preference.'
                      );
                    }
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                <span>Update local &amp; Firestore database from emails every day</span>
              </label>

              <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rescanIgnored}
                  onChange={(e) => setRescanIgnored(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                <span>Re-scan previously skipped emails (already saved transactions remain deduplicated)</span>
              </label>
            </div>

            <div className="pt-1">
              <button
                type="button"
                onClick={handleSyncNow}
                disabled={busy !== null}
                className="inline-flex w-full min-h-[46px] items-center justify-center gap-2 rounded-lg bg-emerald-700 px-5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60 transition-colors"
              >
                <RefreshCw className={`h-4 w-4 ${busy === 'sync' ? 'animate-spin' : ''}`} />
                <span>
                  {busy === 'sync'
                    ? 'Syncing & Parsing Emails...'
                    : busy === 'oauth'
                      ? 'Connecting Gmail...'
                      : isGmailConnected
                        ? 'Sync Gmail Inbox Now'
                        : 'Connect Gmail & Sync Now'}
                </span>
              </button>
            </div>
          </div>
        </section>

        {/* How to forward from Primary Gmail -> Dedicated Expense Gmail */}
        <section className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
              <span>Recommended Dedicated-Inbox Setup</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Keep your main inbox completely private while getting automatic expense tracking for free (no domain needed):
            </p>

            <ol className="mt-4 space-y-3 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              <li>
                <strong className="text-slate-900 dark:text-slate-100">1. Create a secondary Gmail</strong>{' '}
                exclusively for bank &amp; UPI alerts (e.g.,{' '}
                <span className="font-mono-tabular">yourname.expenses@gmail.com</span>).
              </li>
              <li>
                <strong className="text-slate-900 dark:text-slate-100">2. Add a forwarding filter on your main Gmail</strong>{' '}
                (Settings → Forwarding and POP/IMAP → Add forwarding address → Create Filter) using the query below.
              </li>
              <li>
                <strong className="text-slate-900 dark:text-slate-100">3. Sign in here with that secondary Gmail</strong>{' '}
                and click <em>Sync Gmail Inbox Now</em> anytime to pull all new transactions.
              </li>
            </ol>

            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Suggested Main-Gmail Filter Query
                </span>
                <button
                  type="button"
                  onClick={handleCopyFilter}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 hover:text-emerald-800 dark:text-emerald-400"
                >
                  {copiedFilter ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedFilter ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <div className="mt-1.5 font-mono-tabular text-[11px] leading-relaxed text-slate-700 break-words dark:text-slate-300">
                {filterQuery}
              </div>
            </div>
          </div>

          <div className="mt-5 flex items-center gap-2 border-t border-slate-100 pt-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <Mail className="h-3.5 w-3.5 shrink-0" />
            <span>Read-only scope only · Tokens stay in browser memory and are never stored on disk.</span>
          </div>
        </section>
      </div>

      {/* Recent Sync Audit Log */}
      <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-100 px-6 py-4 dark:border-slate-800">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Recent Sync Activity
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Shows every parsed transaction, skipped promotional email, and deduplicated message
          </p>
        </div>

        {syncLogs.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            No synced emails logged yet. Click &ldquo;Sync Gmail Inbox Now&rdquo; above to scan your connected mailbox.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {syncLogs.slice(0, 12).map((log) => (
              <div
                key={log.id}
                className="flex flex-col justify-between gap-1.5 px-6 py-3.5 sm:flex-row sm:items-center"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`font-semibold ${
                        log.outcome === 'transaction_saved'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : log.outcome === 'duplicate_ignored'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {log.outcome === 'transaction_saved'
                        ? 'Transaction Saved'
                        : log.outcome === 'duplicate_ignored'
                          ? 'Duplicate Skipped'
                          : 'Non-Transaction Skipped'}
                    </span>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                      ·
                    </span>
                    <span className="truncate font-mono-tabular text-slate-600 dark:text-slate-300">
                      {log.sender}
                    </span>
                    {log.parser_source && (
                      <>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                          ·
                        </span>
                        <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                          {log.parser_source}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-sm text-slate-900 dark:text-slate-100">
                    {log.detail || log.subject}
                  </div>
                </div>
                <div className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                  {new Date(log.created_at).toLocaleTimeString('en-IN', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
