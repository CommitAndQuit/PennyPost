import React, { useState } from 'react';
import { ArrowLeft, Pencil, Trash2 } from 'lucide-react';
import { deleteTransactionRecord, formatCurrency, updateTransactionRecord } from '../lib/api';
import { resolveTransactionInstrument } from '../lib/paymentInstrument';
import { formatFullDateTime, getMethodVisual } from '../lib/txnTheme';
import type { ExpenseCategory, Transaction } from '../types';

interface TransactionDetailViewProps {
  transaction: Transaction;
  onBack: () => void;
  onEditFull: (tx: Transaction) => void;
  onUpdated: (tx: Transaction) => Promise<void>;
  onDeleted: () => Promise<void>;
}

const QUICK_CATEGORIES: ExpenseCategory[] = [
  'Food & Dining',
  'Groceries',
  'Transport & Fuel',
  'Shopping',
  'Bills & Utilities',
  'Credit Card Payment',
];

export const TransactionDetailView: React.FC<TransactionDetailViewProps> = ({
  transaction,
  onBack,
  onEditFull,
  onUpdated,
  onDeleted,
}) => {
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const inst = resolveTransactionInstrument(transaction);
  const methodVisual = getMethodVisual(transaction.payment_mode);
  const isCredit = transaction.transaction_type === 'CREDIT';
  const isExcluded = Boolean(
    transaction.exclude_from_totals || transaction.category === 'Credit Card Payment'
  );

  const handleQuickExcludeToggle = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await updateTransactionRecord(transaction.id, {
        exclude_from_totals: !isExcluded,
      });
      await onUpdated(updated);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not update transaction.');
    } finally {
      setBusy(false);
    }
  };

  const handleQuickCategory = async (category: ExpenseCategory) => {
    if (busy || transaction.category === category) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await updateTransactionRecord(transaction.id, {
        category,
        exclude_from_totals:
          category === 'Credit Card Payment' ? true : transaction.exclude_from_totals,
      });
      await onUpdated(updated);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not update category.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await deleteTransactionRecord(transaction.id);
      await onDeleted();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not delete transaction.');
      setBusy(false);
    }
  };

  return (
    <div className="bg-txn-gradient flex min-h-screen flex-col text-[#1A1A2E] dark:text-[#F5F5EE]">
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col pt-3">
        {/* Top Bar */}
        <header className="flex items-center px-3 py-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10"
          >
            <ArrowLeft className="h-6 w-6" />
          </button>
        </header>

        {/* Headline Info on Gradient */}
        <div className="space-y-1 px-6 py-2">
          <div className="font-tabular text-[40px] font-bold leading-tight">
            {isCredit ? '+' : ''}
            {formatCurrency(transaction.amount, transaction.currency)}
          </div>
          <div className="text-[14px] font-medium text-[#888888] dark:text-[#A8A8A0]">
            {isCredit ? 'Money in' : 'Money out'}
            {isExcluded ? ' · Excluded from totals' : ''}
          </div>
          <div className="pt-0.5 text-[18px] font-semibold">
            {transaction.merchant}
          </div>
          <div className="text-[13px] text-[#888888] dark:text-[#A8A8A0]">
            {methodVisual.label} · {inst.bankName}
            {inst.accountMask ? ` ${inst.accountMask}` : ''}
          </div>
          <div className="text-[12px] text-[#888888] dark:text-[#A8A8A0]">
            {formatFullDateTime(transaction.transaction_date)}
          </div>
        </div>

        {/* White Sheet */}
        <div className="txn-sheet mt-4 flex flex-1 flex-col gap-4 bg-white px-5 pt-6 pb-10 md:mx-5 md:mb-6 md:rounded-[28px] dark:bg-[#1E2430]">
          {error && (
            <div className="rounded-[12px] border border-red-300 bg-red-50 px-3.5 py-2.5 text-[12px] font-medium text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </div>
          )}

          {/* Core Details */}
          <div className="space-y-2 text-[14px]">
            <div className="flex justify-between gap-4">
              <span className="text-[#888888] dark:text-[#A8A8A0]">Category</span>
              <span className="font-semibold">{transaction.category}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-[#888888] dark:text-[#A8A8A0]">Payment instrument</span>
              <span className="font-semibold">{inst.label}</span>
            </div>
            {transaction.notes && (
              <div className="flex justify-between gap-4">
                <span className="text-[#888888] dark:text-[#A8A8A0]">Notes</span>
                <span className="text-right font-medium">{transaction.notes}</span>
              </div>
            )}
          </div>

          <hr className="border-[#D8D8CE] dark:border-[#2A2F3A]" />

          {/* Email / Parser Provenance */}
          <div className="space-y-2">
            <h2 className="text-[13px] font-bold uppercase tracking-wider text-[#888888] dark:text-[#A8A8A0]">
              Where this came from
            </h2>
            <div className="flex justify-between gap-4 text-[13px]">
              <span className="text-[#888888] dark:text-[#A8A8A0]">Source</span>
              <span className="font-medium">{transaction.parser_source}</span>
            </div>
            {transaction.message_id && (
              <div className="flex justify-between gap-4 text-[13px]">
                <span className="text-[#888888] dark:text-[#A8A8A0]">Message ID</span>
                <span className="max-w-[220px] truncate font-tabular text-[12px]">
                  {transaction.message_id}
                </span>
              </div>
            )}
            {transaction.raw_email_snippet && (
              <div className="mt-2 rounded-[14px] bg-[#ECECE3]/60 p-3.5 text-[12px] leading-relaxed text-[#1A1A2E]/85 dark:bg-[#2A2F3A]/55 dark:text-[#F5F5EE]/85">
                {transaction.raw_email_snippet}
              </div>
            )}
          </div>

          {/* Quick Reclassify Panel (mirrors TransactionEditPanel collapsed card) */}
          <div className="rounded-[18px] bg-[#ECECE3]/70 p-4 dark:bg-[#2A2F3A]/60">
            <div className="text-[12px] font-semibold text-[#888888] dark:text-[#A8A8A0]">
              Quick reclassify
            </div>

            <div className="mt-2.5 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleQuickExcludeToggle}
                className={`rounded-full px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                  isExcluded
                    ? 'bg-[#1A2332] text-[#F5F5EE] dark:bg-[#C8E63C] dark:text-[#1A2332]'
                    : 'border border-[#D8D8CE] bg-white text-[#1A1A2E] hover:bg-[#F5F5EE] dark:border-[#2A2F3A] dark:bg-[#1E2430] dark:text-[#F5F5EE]'
                }`}
              >
                {isExcluded ? 'Excluded from totals ✓' : 'Exclude from totals'}
              </button>

              {QUICK_CATEGORIES.map((cat) => {
                const active = transaction.category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    disabled={busy}
                    onClick={() => handleQuickCategory(cat)}
                    className={`rounded-full px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                      active
                        ? 'bg-[#1A2332] text-[#F5F5EE] dark:bg-[#2EC4B6] dark:text-[#1A2332]'
                        : 'border border-[#D8D8CE] bg-white text-[#1A1A2E] hover:bg-[#F5F5EE] dark:border-[#2A2F3A] dark:bg-[#1E2430] dark:text-[#F5F5EE]'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => onEditFull(transaction)}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#1A1A2E]/25 bg-white px-4 py-2 text-[13px] font-semibold text-[#1A1A2E] hover:bg-[#F5F5EE] dark:border-white/20 dark:bg-[#1E2430] dark:text-[#F5F5EE]"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>Edit all details</span>
              </button>
            </div>
          </div>

          {/* Delete Action */}
          <div className="pt-1">
            {confirmDelete ? (
              <div className="flex flex-wrap items-center gap-2 rounded-[14px] border border-red-300 bg-red-50 p-3 dark:border-red-900/60 dark:bg-red-950/30">
                <span className="flex-1 text-[13px] font-medium text-red-900 dark:text-red-200">
                  Remove this transaction from your ledger?
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDelete}
                  className="rounded-full bg-red-600 px-4 py-1.5 text-[12px] font-bold text-white hover:bg-red-700"
                >
                  Delete
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-full px-3 py-1.5 text-[12px] font-semibold text-[#1A1A2E] dark:text-[#F5F5EE]"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#D8D8CE] px-4 py-2 text-[13px] font-semibold text-red-600 hover:bg-red-50 dark:border-[#2A2F3A] dark:text-red-400 dark:hover:bg-red-950/30"
              >
                <Trash2 className="h-4 w-4" />
                <span>Delete</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
