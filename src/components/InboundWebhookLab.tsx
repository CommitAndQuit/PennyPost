import React, { useRef, useState } from 'react';
import { Download, Send, Upload } from 'lucide-react';
import {
  exportDeviceLedgerBackup,
  importDeviceLedgerBackup,
  testLocalEmailParser,
} from '../lib/api';
import type { Transaction, UserProfile, WebhookLogEntry } from '../types';

interface InboundWebhookLabProps {
  user: UserProfile;
  logs: WebhookLogEntry[];
  onWebhookProcessed: (newTransactions?: Transaction[]) => Promise<void>;
  onOpenTransactions: () => void;
}

interface SampleEmail {
  id: string;
  label: string;
  from: string;
  subject: string;
  text: string;
}

const SAMPLE_EMAILS: SampleEmail[] = [
  {
    id: 'hdfc-upi',
    label: 'HDFC UPI Debit',
    from: 'alerts@hdfcbank.net',
    subject: 'HDFC Bank UPI txn alert',
    text: 'Dear Customer, Rs.540.00 has been debited from account **4821 to VPA thirdwave@icici THIRD WAVE COFFEE on 03-12-26. Your UPI transaction reference number is 433719283746.',
  },
  {
    id: 'icici-cc',
    label: 'ICICI Credit Card',
    from: 'credit_cards@icicibank.com',
    subject: 'Transaction alert for your ICICI Bank Credit Card',
    text: 'Dear Customer, Your ICICI Bank Credit Card XX4019 has been used for a transaction of INR 4,299.00 on Dec 03, 2026 at DECATHLON SPORTS INDIA. Info: POS. Available Credit Limit: INR 1,82,000.00.',
  },
  {
    id: 'sbi-nb',
    label: 'SBI NetBanking',
    from: 'onlinesbi@sbi.co.in',
    subject: 'SBI Account Debit Alert',
    text: 'Dear SBI User, your A/c X7721-debited by Rs.2,150.00 on date 03Dec26 trf to BESCOM ELECTRICITY Refno 4337829102. If not done by you, forward this SMS.',
  },
  {
    id: 'fi-generic',
    label: 'Fi / Generic Bank',
    from: 'notifications@fi.money',
    subject: 'You just paid at Apple Store BKC',
    text: 'Heads up! A swipe of INR 8,900 was completed on your Federal Fi Visa Card ending 5109 at Apple Store BKC Mumbai today at 4:15 PM. Tap to split or tag this purchase.',
  },
  {
    id: 'promo-spam',
    label: 'Promotional Spam',
    from: 'offers@bankpromo.in',
    subject: 'Exclusive Pre-approved Credit Card Cashback Offer!',
    text: 'Congratulations! You are eligible for a pre-approved credit card limit upgrade. Apply now to unlock rewards and flat 20% off cashback offer on your next spend!',
  },
];

export const InboundWebhookLab: React.FC<InboundWebhookLabProps> = ({
  user,
  logs,
  onWebhookProcessed,
  onOpenTransactions,
}) => {
  const [from, setFrom] = useState(SAMPLE_EMAILS[0].from);
  const [subject, setSubject] = useState(SAMPLE_EMAILS[0].subject);
  const [messageId, setMessageId] = useState(`<local-${Date.now().toString(36)}@hdfcbank.net>`);
  const [body, setBody] = useState(SAMPLE_EMAILS[0].text);
  const [sending, setSending] = useState(false);
  const [lastResult, setLastResult] = useState<string | null>(null);
  const [lastSavedTx, setLastSavedTx] = useState(false);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const applySample = (sample: SampleEmail) => {
    setFrom(sample.from);
    setSubject(sample.subject);
    setBody(sample.text);
    setMessageId(`<${sample.id}-${Date.now().toString(36)}@device.local>`);
    setLastResult(null);
    setLastSavedTx(false);
  };

  const handleTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setLastResult(null);
    setLastSavedTx(false);
    try {
      const res = await testLocalEmailParser({
        from,
        to: user.email,
        subject,
        text: body,
        messageId,
      });
      if (res.status === 'transaction_saved' && res.transaction) {
        setLastSavedTx(true);
        setLastResult(
          `Saved ${res.transaction.transaction_type} ₹${res.transaction.amount} at ${res.transaction.merchant} via ${res.transaction.parser_source}`
        );
      } else if (res.status === 'duplicate_ignored') {
        setLastResult('Deduplication active: Duplicate Message-ID detected and safely skipped.');
      } else if (res.status === 'ignored_non_transaction') {
        setLastResult(
          `Filtered out non-transaction email (${res.parser_source || 'guard'}): ${res.reason || 'Promotional content'}`
        );
      } else {
        setLastResult(`Parser status: ${res.status}`);
      }
      await onWebhookProcessed(res.transaction ? [res.transaction] : undefined);
    } catch (err: unknown) {
      setLastResult(err instanceof Error ? `Error: ${err.message}` : 'Parser test failed');
    } finally {
      setSending(false);
    }
  };

  const handleExportBackup = async () => {
    setBackupMessage(null);
    try {
      const json = await exportDeviceLedgerBackup();
      const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pennypost-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setBackupMessage('Downloaded encrypted-free local JSON backup.');
    } catch (err: unknown) {
      setBackupMessage(err instanceof Error ? err.message : 'Export failed');
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupMessage(null);
    try {
      const text = await file.text();
      const count = await importDeviceLedgerBackup(text);
      await onWebhookProcessed();
      setBackupMessage(`Restored ${count} new transaction${count === 1 ? '' : 's'} to device storage.`);
    } catch (err: unknown) {
      setBackupMessage(err instanceof Error ? err.message : 'Invalid backup JSON file');
    } finally {
      e.target.value = '';
    }
  };

  const formatOutcome = (outcome: WebhookLogEntry['outcome']) => {
    switch (outcome) {
      case 'transaction_saved':
        return { text: 'Saved Transaction', cls: 'text-emerald-700 dark:text-emerald-400' };
      case 'duplicate_ignored':
        return { text: 'Duplicate Skipped', cls: 'text-amber-700 dark:text-amber-400' };
      case 'non_transaction_ignored':
        return { text: 'Promo Ignored', cls: 'text-slate-500 dark:text-slate-400' };
      default:
        return { text: outcome, cls: 'text-red-700 dark:text-red-400' };
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Local Email Parser Tester */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            On-Device Email Parser Lab
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            Test how PennyPost extracts amounts, merchants, and payment modes directly in your browser using zero server compute.
          </p>

          <div className="mt-4 flex flex-wrap gap-2">
            {SAMPLE_EMAILS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => applySample(s)}
                className="min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
              >
                {s.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleTest} className="mt-5 space-y-3.5">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  From Address
                </label>
                <input
                  type="text"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  required
                  className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 font-mono-tabular text-xs text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Message-ID (Deduplication Key)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setMessageId(`<local-${Date.now().toString(36)}@device.local>`)
                    }
                    className="text-[11px] font-medium text-emerald-700 hover:text-emerald-800 dark:text-emerald-400"
                  >
                    New ID
                  </button>
                </div>
                <input
                  type="text"
                  value={messageId}
                  onChange={(e) => setMessageId(e.target.value)}
                  required
                  className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 font-mono-tabular text-xs text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Subject
              </label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                required
                className="mt-1 w-full min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Email Body (Plain Text)
              </label>
              <textarea
                rows={4}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-3 font-mono-tabular text-xs leading-relaxed text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="submit"
                disabled={sending}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60 transition-colors"
              >
                <Send className="h-4 w-4" />
                <span>{sending ? 'Parsing...' : 'Run Local Parser'}</span>
              </button>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Click twice with the same Message-ID to test deduplication.
              </span>
            </div>

            {lastResult && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <span>{lastResult}</span>
                {lastSavedTx && (
                  <button
                    type="button"
                    onClick={onOpenTransactions}
                    className="rounded-md bg-emerald-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-800 transition-colors"
                  >
                    View in Ledger
                  </button>
                )}
              </div>
            )}
          </form>
        </section>

        {/* On-Device Storage & JSON Backup Card */}
        <section className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              On-Device Storage &amp; Portable Backup
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              All transactions, sync logs, and preferences are stored locally in your browser&apos;s IndexedDB—nothing is sent to or stored on a backend server. Export a JSON snapshot anytime to move your ledger between devices.
            </p>

            <div className="mt-5 space-y-3">
              <button
                type="button"
                onClick={handleExportBackup}
                className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 text-sm font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 transition-colors"
              >
                <Download className="h-4 w-4" />
                <span>Export Ledger Backup (JSON)</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                onChange={handleImportBackup}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors"
              >
                <Upload className="h-4 w-4" />
                <span>Restore Backup from JSON</span>
              </button>
            </div>

            {backupMessage && (
              <div
                role="status"
                className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200"
              >
                {backupMessage}
              </div>
            )}
          </div>

          <div className="mt-5 border-t border-slate-100 pt-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            Zero cloud compute · Runs offline as a Progressive Web App
          </div>
        </section>
      </div>

      {/* Recent Parse & Sync Audit Log */}
      <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-100 px-6 py-4 dark:border-slate-800">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Recent On-Device Parse History
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Log of locally parsed transactions, filtered spam, and deduplicated messages
          </p>
        </div>

        {logs.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            No parsed email logs yet. Run a sample email above or sync your Gmail inbox.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {logs.map((log) => {
              const badge = formatOutcome(log.outcome);
              return (
                <div
                  key={log.id}
                  className="flex flex-col justify-between gap-2 px-6 py-3.5 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className={`font-semibold ${badge.cls}`}>{badge.text}</span>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                        ·
                      </span>
                      <span className="font-mono-tabular text-slate-600 dark:text-slate-300">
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
                      second: '2-digit',
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
