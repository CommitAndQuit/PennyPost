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
        return { text: 'Saved Transaction', cls: 'text-[#23533E] dark:text-[#6EB894]' };
      case 'duplicate_ignored':
        return { text: 'Duplicate Skipped', cls: 'text-amber-700 dark:text-amber-400' };
      case 'non_transaction_ignored':
        return { text: 'Promo Ignored', cls: 'text-[#191B1A]/55 dark:text-[#F2EFE9]/55' };
      default:
        return { text: outcome, cls: 'text-red-700 dark:text-red-400' };
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Local Email Parser Tester */}
        <section className="min-w-0 rounded-[6px] border border-[#191B1A]/12 bg-white p-4 sm:p-6 shadow-[0_2px_10px_rgba(0,0,0,0.02)] xl:col-span-7 dark:border-white/10 dark:bg-[#1B1E1C]">
          <div className="border-b border-[#191B1A]/10 pb-3 dark:border-white/10">
            <h2 className="font-display text-2xl font-semibold text-[#191B1A] dark:text-[#F2EFE9]">
              On-Device Email Parser Lab
            </h2>
            <p className="mt-0.5 text-sm leading-relaxed text-[#191B1A]/65 dark:text-[#F2EFE9]/65">
              Test how PennyPost extracts amounts, merchants, and payment modes directly in your browser using zero server compute.
            </p>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {SAMPLE_EMAILS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => applySample(s)}
                className="min-h-[34px] rounded-[4px] border border-[#191B1A]/15 bg-[#FAF8F5] px-3 py-1 font-mono-tabular text-[11px] font-bold text-[#191B1A] hover:bg-[#E8F0EA] hover:border-[#23533E]/30 dark:border-white/15 dark:bg-[#161918] dark:text-[#F2EFE9] dark:hover:bg-[#242826] transition-colors whitespace-nowrap"
              >
                {s.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleTest} className="mt-5 space-y-3.5">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className="label-tag block text-[#191B1A]/65 dark:text-[#F2EFE9]/65">
                  From Address
                </label>
                <input
                  type="text"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  required
                  className="mt-1.5 w-full min-h-[40px] rounded-[4px] border border-[#191B1A]/15 bg-[#F7F5F0] px-3 font-mono-tabular text-xs text-[#191B1A] focus:border-[#23533E] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#111312] dark:text-[#F2EFE9]"
                />
              </div>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="label-tag block text-[#191B1A]/65 dark:text-[#F2EFE9]/65">
                    Message-ID
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setMessageId(`<local-${Date.now().toString(36)}@device.local>`)
                    }
                    className="font-mono-tabular text-[11px] font-bold text-[#23533E] hover:underline dark:text-[#6EB894]"
                  >
                    New ID
                  </button>
                </div>
                <input
                  type="text"
                  value={messageId}
                  onChange={(e) => setMessageId(e.target.value)}
                  required
                  className="mt-1.5 w-full min-h-[40px] rounded-[4px] border border-[#191B1A]/15 bg-[#F7F5F0] px-3 font-mono-tabular text-xs text-[#191B1A] focus:border-[#23533E] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#111312] dark:text-[#F2EFE9]"
                />
              </div>
            </div>

            <div>
              <label className="label-tag block text-[#191B1A]/65 dark:text-[#F2EFE9]/65">
                Subject
              </label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                required
                className="mt-1.5 w-full min-h-[40px] rounded-[4px] border border-[#191B1A]/15 bg-[#F7F5F0] px-3 text-base text-[#191B1A] focus:border-[#23533E] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#111312] dark:text-[#F2EFE9]"
              />
            </div>

            <div>
              <label className="label-tag block text-[#191B1A]/65 dark:text-[#F2EFE9]/65">
                Email Body (Plain Text)
              </label>
              <textarea
                rows={4}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                required
                className="mt-1.5 w-full rounded-[4px] border border-[#191B1A]/15 bg-[#F7F5F0] p-3 font-mono-tabular text-xs leading-relaxed text-[#191B1A] focus:border-[#23533E] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#111312] dark:text-[#F2EFE9]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="submit"
                disabled={sending}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-[4px] bg-[#23533E] px-4 py-2 font-mono-tabular text-xs font-bold text-white hover:bg-[#1A3E2E] disabled:opacity-60 dark:bg-[#2E6B50] transition-colors"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{sending ? 'Parsing...' : 'Run Local Parser'}</span>
              </button>
              <span className="font-mono-tabular text-[11px] text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
                Click twice with the same Message-ID to test deduplication.
              </span>
            </div>

            {lastResult && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#191B1A]/15 bg-[#FAF8F5] p-3 font-mono-tabular text-xs font-bold text-[#191B1A] dark:border-white/15 dark:bg-[#161918] dark:text-[#F2EFE9]"
              >
                <span>{lastResult}</span>
                {lastSavedTx && (
                  <button
                    type="button"
                    onClick={onOpenTransactions}
                    className="rounded-[3px] bg-[#23533E] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#1A3E2E] transition-colors"
                  >
                    View in Ledger
                  </button>
                )}
              </div>
            )}
          </form>
        </section>

        {/* On-Device Storage & JSON Backup Card */}
        <section className="min-w-0 flex flex-col justify-between rounded-[6px] border border-[#191B1A]/12 bg-white p-4 sm:p-6 shadow-[0_2px_10px_rgba(0,0,0,0.02)] xl:col-span-5 dark:border-white/10 dark:bg-[#1B1E1C]">
          <div>
            <h3 className="font-display text-2xl font-semibold text-[#191B1A] dark:text-[#F2EFE9]">
              On-Device Storage &amp; Portable Backup
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#191B1A]/70 dark:text-[#F2EFE9]/70">
              All transactions, sync logs, and preferences are stored locally in your browser&apos;s IndexedDB—nothing is sent to or stored on a backend server. Export a JSON snapshot anytime to move your ledger between devices.
            </p>

            <div className="mt-5 space-y-3">
              <button
                type="button"
                onClick={handleExportBackup}
                className="flex w-full min-h-[42px] items-center justify-center gap-2 rounded-[4px] border border-[#191B1A]/20 bg-[#FAF8F5] px-4 font-mono-tabular text-xs font-bold text-[#191B1A] hover:bg-[#E8F0EA] dark:border-white/15 dark:bg-[#161918] dark:text-[#F2EFE9] dark:hover:bg-[#242826] transition-colors"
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
                className="flex w-full min-h-[42px] items-center justify-center gap-2 rounded-[4px] border border-[#191B1A]/20 bg-white px-4 font-mono-tabular text-xs font-bold text-[#191B1A] hover:bg-[#FAF8F5] dark:border-white/15 dark:bg-[#1B1E1C] dark:text-[#F2EFE9] dark:hover:bg-[#242826] transition-colors"
              >
                <Upload className="h-4 w-4" />
                <span>Restore Backup from JSON</span>
              </button>
            </div>

            {backupMessage && (
              <div
                role="status"
                className="mt-4 rounded-[4px] border border-[#23533E]/25 bg-[#E8F0EA] p-3 font-mono-tabular text-xs text-[#23533E] dark:border-[#529A77]/35 dark:bg-[#23533E]/25 dark:text-[#9FD6B9]"
              >
                {backupMessage}
              </div>
            )}
          </div>

          <div className="mt-5 border-t border-[#191B1A]/10 pt-4 font-mono-tabular text-[11px] text-[#191B1A]/55 dark:border-white/10 dark:text-[#F2EFE9]/55">
            Zero cloud compute · Runs offline as a Progressive Web App
          </div>
        </section>
      </div>

      {/* Recent Parse & Sync Audit Log */}
      <section className="rounded-[6px] border border-[#191B1A]/12 bg-white shadow-[0_2px_10px_rgba(0,0,0,0.02)] dark:border-white/10 dark:bg-[#1B1E1C]">
        <div className="border-b border-[#191B1A]/10 px-4 py-4 sm:px-6 dark:border-white/10">
          <h3 className="font-display text-2xl font-semibold text-[#191B1A] dark:text-[#F2EFE9]">
            Recent On-Device Parse History
          </h3>
          <p className="text-sm text-[#191B1A]/60 dark:text-[#F2EFE9]/60">
            Log of locally parsed transactions, filtered spam, and deduplicated messages
          </p>
        </div>

        {logs.length === 0 ? (
          <div className="px-4 py-10 sm:px-6 text-center font-mono-tabular text-xs text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
            No parsed email logs yet. Run a sample email above or sync your Gmail inbox.
          </div>
        ) : (
          <div className="divide-y divide-[#191B1A]/8 dark:divide-white/8">
            {logs.map((log) => {
              const badge = formatOutcome(log.outcome);
              return (
                <div
                  key={log.id}
                  className="flex flex-col justify-between gap-2 px-4 py-3.5 sm:px-6 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-xs">
                      <span className={`font-bold ${badge.cls}`}>{badge.text}</span>
                      <span aria-hidden="true" className="text-[#191B1A]/25 dark:text-white/25">
                        ·
                      </span>
                      <span className="break-all text-[#191B1A]/75 dark:text-[#F2EFE9]/75">
                        {log.sender}
                      </span>
                      {log.parser_source && (
                        <>
                          <span aria-hidden="true" className="text-[#191B1A]/25 dark:text-white/25">
                            ·
                          </span>
                          <span className="text-[#191B1A]/50 dark:text-[#F2EFE9]/50">
                            {log.parser_source}
                          </span>
                        </>
                      )}
                    </div>
                    <div className="mt-0.5 truncate font-display text-base font-semibold text-[#191B1A] dark:text-[#F2EFE9]">
                      {log.detail || log.subject}
                    </div>
                  </div>
                  <div className="font-mono-tabular text-[11px] text-[#191B1A]/55 dark:text-[#F2EFE9]/55 shrink-0">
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
