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
  getCachedGmailAccessToken,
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
      const { idToken, gmailAccessToken: token } = await signInWithGoogleForGmailSync({
        selectAccount: true,
      });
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
    let activeToken = gmailAccessToken || getCachedGmailAccessToken();

    if (!activeToken) {
      setBusy('oauth');
      try {
        const { idToken, gmailAccessToken: token } = await signInWithGoogleForGmailSync({
          selectAccount: false,
          loginHint: user.email,
          syncAfterRedirect: true,
        });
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
      <section className="rounded-[24px] border border-[#D8D8CE] bg-[#F5F5EE]/70 p-4 sm:p-6 dark:border-[#2A2F3A] dark:bg-[#14171F]/70">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-1.5 min-w-0">
            <div className="label-tag text-[#1A2332] dark:text-[#2EC4B6]">
              Mailbox &amp; Sync Configuration
            </div>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1A1A2E] dark:text-[#F5F5EE]">
              Dedicated Expense Inbox &amp; Cloud Sync
            </h2>
            <p className="max-w-2xl text-sm leading-relaxed text-[#888888] dark:text-[#A8A8A0]">
              Forward your bank, UPI, and card alerts to a dedicated Gmail account. PennyPost parses new messages on your device, saves them to your private Firestore database and local cache so page reloads load instantly without re-scanning your inbox, and checks daily for new emails.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 shrink-0">
            {isGmailConnected ? (
              <>
                <button
                  type="button"
                  onClick={handleConnectGmail}
                  disabled={busy !== null}
                  className="min-h-[42px] rounded-full border border-[#D8D8CE] bg-white px-4 text-xs font-bold text-[#1A1A2E] hover:bg-[#F5F5EE] dark:border-[#2A2F3A] dark:bg-[#1E2430] dark:text-[#F5F5EE] dark:hover:bg-[#2A2F3A] transition-colors whitespace-nowrap"
                >
                  Switch Gmail Account
                </button>
                <button
                  type="button"
                  onClick={handleRevokeAccess}
                  disabled={busy !== null}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-full border border-red-300 bg-red-50 px-4 text-xs font-bold text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300 transition-colors whitespace-nowrap"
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
        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-[#D8D8CE] pt-5 sm:grid-cols-3 dark:border-[#2A2F3A]">
          <div className="min-w-0">
            <div className="label-tag text-[#888888] dark:text-[#A8A8A0]">
              Connected Mailbox
            </div>
            <div className="mt-1 truncate text-xs font-bold text-[#1A1A2E] dark:text-[#F5F5EE]">
              {isSandboxMode ? 'Sandbox (Sign in with Google)' : user.email}
            </div>
          </div>
          <div>
            <div className="label-tag text-[#888888] dark:text-[#A8A8A0]">
              Permission Level
            </div>
            <div className="mt-1 text-sm font-semibold text-[#1A1A2E] dark:text-[#F5F5EE]">
              {isGmailConnected
                ? 'Read-Only Active (In Memory)'
                : 'Not Connected (No Token Held)'}
            </div>
          </div>
          <div>
            <div className="label-tag text-[#888888] dark:text-[#A8A8A0]">
              Last Synced
            </div>
            <div className="mt-1 font-tabular text-xs font-bold text-[#1A1A2E] dark:text-[#F5F5EE]">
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
          className="flex items-start gap-3 rounded-[16px] border border-red-300 bg-red-50/90 p-4 text-xs font-medium text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700 dark:text-red-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Sync Result Banner */}
      {lastSync && (
        <div
          role="status"
          className="rounded-[20px] border border-[#2EC4B6]/40 bg-[#D4EEE6]/60 p-5 text-[#1A1A2E] dark:border-[#2EC4B6]/35 dark:bg-[#224D45]/50 dark:text-[#F5F5EE]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-base font-bold">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1A2332] dark:text-[#2EC4B6]" />
              <span>Sync Complete · {lastSync.gmailAddress}</span>
            </div>
            {lastSync.addedCount > 0 && (
              <button
                type="button"
                onClick={onOpenTransactions}
                className="min-h-[34px] rounded-full bg-[#1A2332] px-4 text-xs font-bold text-[#F5F5EE] hover:opacity-90 dark:bg-[#2EC4B6] dark:text-[#1A2332] transition-opacity"
              >
                View Transactions
              </button>
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 font-tabular text-xs">
            <span>
              Added: <strong>{lastSync.addedCount}</strong>
            </span>
            {(lastSync.updatedCount ?? 0) > 0 && (
              <span>
                Upgraded: <strong>{lastSync.updatedCount}</strong>
              </span>
            )}
            <span>
              Already Synced: <strong>{lastSync.duplicateCount}</strong>
            </span>
            <span>
              Non-Transactions Skipped: <strong>{lastSync.skippedNonTransactionCount}</strong>
            </span>
            <span>
              Newly Scanned: <strong>{lastSync.scannedCount}</strong>
            </span>
          </div>
          {lastSync.addedCount === 0 && lastSync.scannedCount === 0 && lastSync.duplicateCount === 0 && (
            <p className="mt-2 text-xs opacity-85">
              No emails matched the current search window. Try increasing the Date Lookback Window (e.g., Last 90 days or All time) or switching Inbox Scan Mode.
            </p>
          )}
          {lastSync.addedCount === 0 && lastSync.duplicateCount > 0 && (
            <p className="mt-2 text-xs opacity-85">
              Previously scanned emails were skipped. Check &ldquo;Re-scan previously skipped emails&rdquo; below to re-parse them with the latest parser.
            </p>
          )}
        </div>
      )}

      {/* 2-Column Controls + Dedicated Gmail Setup Guide */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Sync Controls */}
        <section className="min-w-0 rounded-[20px] border border-[#D8D8CE] bg-white p-4 sm:p-6 xl:col-span-7 dark:border-[#2A2F3A] dark:bg-[#1E2430]">
          <div className="border-b border-[#D8D8CE] pb-3 dark:border-[#2A2F3A]">
            <h3 className="text-xl font-bold text-[#1A1A2E] dark:text-[#F5F5EE]">
              Sync Settings
            </h3>
            <p className="mt-0.5 text-xs text-[#888888] dark:text-[#A8A8A0]">
              Choose how far back to pull messages and whether to scan every email in your dedicated mailbox or filter by financial keywords.
            </p>
          </div>

          <div className="mt-5 space-y-5">
            {/* Scope Mode Segmented Control */}
            <div>
              <div className="label-tag text-[#888888] dark:text-[#A8A8A0]">
                Inbox Scan Mode
              </div>
              <div className="mt-2 grid grid-cols-1 gap-1.5 rounded-[16px] border border-[#D8D8CE] bg-[#F5F5EE] p-1 sm:grid-cols-2 dark:border-[#2A2F3A] dark:bg-[#14171F]">
                <button
                  type="button"
                  onClick={() => setMode('financial_keywords')}
                  className={`min-h-[38px] rounded-[12px] px-3 text-[11px] font-bold transition-colors ${
                    mode === 'financial_keywords'
                      ? 'bg-[#1A2332] text-[#F5F5EE] dark:bg-[#2EC4B6] dark:text-[#1A2332]'
                      : 'text-[#888888] hover:text-[#1A1A2E] dark:text-[#A8A8A0] dark:hover:text-[#F5F5EE]'
                  }`}
                >
                  Financial Keywords (Recommended)
                </button>
                <button
                  type="button"
                  onClick={() => setMode('all_inbox')}
                  className={`min-h-[38px] rounded-[12px] px-3 text-[11px] font-bold transition-colors ${
                    mode === 'all_inbox'
                      ? 'bg-[#1A2332] text-[#F5F5EE] dark:bg-[#2EC4B6] dark:text-[#1A2332]'
                      : 'text-[#888888] hover:text-[#1A1A2E] dark:text-[#A8A8A0] dark:hover:text-[#F5F5EE]'
                  }`}
                >
                  All Inbox Emails (Dedicated Vault)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="label-tag block text-[#888888] dark:text-[#A8A8A0]">
                  Date Lookback Window
                </label>
                <select
                  value={lookback}
                  onChange={(e) =>
                    setLookback(e.target.value as '7d' | '30d' | '90d' | '180d' | 'all')
                  }
                  className="mt-1.5 w-full min-h-[40px] rounded-[12px] border border-[#D8D8CE] bg-[#F5F5EE] px-3 text-xs font-semibold text-[#1A1A2E] focus:border-[#1A2332] focus:outline-none dark:border-[#2A2F3A] dark:bg-[#14171F] dark:text-[#F5F5EE]"
                >
                  {LOOKBACK_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="label-tag block text-[#888888] dark:text-[#A8A8A0]">
                  Max Emails Per Sync
                </label>
                <select
                  value={maxMessages}
                  onChange={(e) => setMaxMessages(Number(e.target.value))}
                  className="mt-1.5 w-full min-h-[40px] rounded-[12px] border border-[#D8D8CE] bg-[#F5F5EE] px-3 text-xs font-semibold text-[#1A1A2E] focus:border-[#1A2332] focus:outline-none dark:border-[#2A2F3A] dark:bg-[#14171F] dark:text-[#F5F5EE]"
                >
                  <option value={20}>20 messages</option>
                  <option value={50}>50 messages</option>
                  <option value={100}>100 messages</option>
                  <option value={200}>200 messages</option>
                </select>
              </div>
            </div>

            <div>
              <label className="label-tag block text-[#888888] dark:text-[#A8A8A0]">
                Optional Custom Gmail Search Filter
              </label>
              <input
                type="text"
                value={customQuery}
                onChange={(e) => setCustomQuery(e.target.value)}
                placeholder='e.g., from:hdfcbank.net OR subject:"UPI"'
                className="mt-1.5 w-full min-h-[40px] rounded-[12px] border border-[#D8D8CE] bg-[#F5F5EE] px-3 text-xs text-[#1A1A2E] placeholder:text-[#888888] focus:border-[#1A2332] focus:bg-white focus:outline-none dark:border-[#2A2F3A] dark:bg-[#14171F] dark:text-[#F5F5EE]"
              />
            </div>

            <div className="space-y-2.5">
              <label className="flex items-center gap-2.5 text-xs font-medium text-[#1A1A2E]/85 dark:text-[#F5F5EE]/85 cursor-pointer select-none">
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
                  className="h-4 w-4 rounded accent-[#1A2332] dark:accent-[#2EC4B6]"
                />
                <span>Update local &amp; Firestore database from emails every day</span>
              </label>

              <label className="flex items-center gap-2.5 text-xs font-medium text-[#1A1A2E]/85 dark:text-[#F5F5EE]/85 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rescanIgnored}
                  onChange={(e) => setRescanIgnored(e.target.checked)}
                  className="h-4 w-4 rounded accent-[#1A2332] dark:accent-[#2EC4B6]"
                />
                <span>Re-scan previously skipped emails (already saved transactions remain deduplicated)</span>
              </label>
            </div>

            <div className="pt-1">
              <button
                type="button"
                onClick={handleSyncNow}
                disabled={busy !== null}
                className="inline-flex w-full min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#1A2332] px-5 text-xs font-bold text-[#F5F5EE] hover:opacity-90 disabled:opacity-60 dark:bg-[#2EC4B6] dark:text-[#1A2332] transition-opacity"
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
        <section className="min-w-0 flex flex-col justify-between rounded-[20px] border border-[#D8D8CE] bg-white p-4 sm:p-6 xl:col-span-5 dark:border-[#2A2F3A] dark:bg-[#1E2430]">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-lg font-bold text-[#1A1A2E] dark:text-[#F5F5EE]">
              <ShieldCheck className="h-5 w-5 text-[#1A2332] dark:text-[#2EC4B6]" />
              <span>Recommended Dedicated-Inbox Setup</span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#888888] dark:text-[#A8A8A0]">
              Keep your main inbox completely private while getting automatic expense tracking for free (no domain needed):
            </p>

            <ol className="mt-4 space-y-3 text-xs leading-relaxed text-[#1A1A2E]/85 dark:text-[#F5F5EE]/85">
              <li>
                <strong className="text-[#1A1A2E] dark:text-[#F5F5EE]">1. Create a secondary Gmail</strong>{' '}
                exclusively for bank &amp; UPI alerts (e.g.,{' '}
                <span className="font-semibold break-all">yourname.expenses@gmail.com</span>).
              </li>
              <li>
                <strong className="text-[#1A1A2E] dark:text-[#F5F5EE]">2. Add a forwarding filter on your main Gmail</strong>{' '}
                (Settings → Forwarding and POP/IMAP → Add forwarding address → Create Filter) using the query below.
              </li>
              <li>
                <strong className="text-[#1A1A2E] dark:text-[#F5F5EE]">3. Sign in here with that secondary Gmail</strong>{' '}
                and click <em>Sync Gmail Inbox Now</em> anytime to pull all new transactions.
              </li>
            </ol>

            <div className="mt-4 rounded-[14px] border border-[#D8D8CE] bg-[#F5F5EE] p-3 dark:border-[#2A2F3A] dark:bg-[#14171F]">
              <div className="flex items-center justify-between gap-2">
                <span className="label-tag text-[#888888] dark:text-[#A8A8A0]">
                  Suggested Main-Gmail Filter Query
                </span>
                <button
                  type="button"
                  onClick={handleCopyFilter}
                  className="inline-flex min-h-[30px] items-center gap-1 text-[11px] font-bold text-[#1A2332] hover:underline dark:text-[#2EC4B6]"
                >
                  {copiedFilter ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedFilter ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <div className="mt-1.5 text-[11px] leading-relaxed text-[#1A1A2E]/80 break-words sm:break-normal dark:text-[#F5F5EE]/80">
                {filterQuery}
              </div>
            </div>
          </div>

          <div className="mt-5 flex items-center gap-2 border-t border-[#D8D8CE] pt-4 text-[11px] text-[#888888] dark:border-[#2A2F3A] dark:text-[#A8A8A0]">
            <Mail className="h-3.5 w-3.5 shrink-0" />
            <span>Read-only scope only · Tokens stay in browser memory and are never stored on disk.</span>
          </div>
        </section>
      </div>

      {/* Recent Sync Audit Log */}
      <section className="rounded-[20px] border border-[#D8D8CE] bg-white dark:border-[#2A2F3A] dark:bg-[#1E2430]">
        <div className="border-b border-[#D8D8CE] px-4 py-4 sm:px-6 dark:border-[#2A2F3A]">
          <h3 className="text-lg font-bold text-[#1A1A2E] dark:text-[#F5F5EE]">
            Recent Sync Activity
          </h3>
          <p className="text-xs text-[#888888] dark:text-[#A8A8A0]">
            Shows every parsed transaction, skipped promotional email, and deduplicated message
          </p>
        </div>

        {syncLogs.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-[#888888] dark:text-[#A8A8A0]">
            No synced emails logged yet. Click &ldquo;Sync Gmail Inbox Now&rdquo; above to scan your connected mailbox.
          </div>
        ) : (
          <div className="divide-y divide-[#D8D8CE] dark:divide-[#2A2F3A]">
            {syncLogs.slice(0, 12).map((log) => (
              <div
                key={log.id}
                className="flex flex-col justify-between gap-1.5 px-4 py-3.5 sm:px-6 sm:flex-row sm:items-center"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`font-bold ${
                        log.outcome === 'transaction_saved'
                          ? 'text-[#2E7D32] dark:text-[#6EB894]'
                          : log.outcome === 'duplicate_ignored'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-[#888888] dark:text-[#A8A8A0]'
                      }`}
                    >
                      {log.outcome === 'transaction_saved'
                        ? 'Transaction Saved'
                        : log.outcome === 'duplicate_ignored'
                          ? 'Duplicate Skipped'
                          : 'Non-Transaction Skipped'}
                    </span>
                    <span aria-hidden="true" className="text-[#D8D8CE] dark:text-[#2A2F3A]">
                      ·
                    </span>
                    <span className="truncate text-[#1A1A2E]/80 dark:text-[#F5F5EE]/80">
                      {log.sender}
                    </span>
                    {log.parser_source && (
                      <>
                        <span aria-hidden="true" className="text-[#D8D8CE] dark:text-[#2A2F3A]">
                          ·
                        </span>
                        <span className="text-[#888888] dark:text-[#A8A8A0]">
                          {log.parser_source}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-sm font-semibold text-[#1A1A2E] dark:text-[#F5F5EE]">
                    {log.detail || log.subject}
                  </div>
                </div>
                <div className="font-tabular text-[11px] text-[#888888] dark:text-[#A8A8A0] shrink-0">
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
