import React, { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import {
  createManualTransaction,
  deleteTransactionRecord,
  updateTransactionRecord,
} from '../lib/api';
import {
  EXPENSE_CATEGORIES,
  PAYMENT_MODES,
  type ExpenseCategory,
  type PaymentMode,
  type Transaction,
  type TransactionType,
} from '../types';

interface TransactionModalProps {
  transaction: Transaction | null; // null = create mode
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export const TransactionModal: React.FC<TransactionModalProps> = ({
  transaction,
  onClose,
  onSaved,
}) => {
  const isEditing = Boolean(transaction);

  const [merchant, setMerchant] = useState(transaction?.merchant ?? '');
  const [amount, setAmount] = useState(transaction ? String(transaction.amount) : '');
  const [transactionType, setTransactionType] = useState<TransactionType>(
    transaction?.transaction_type ?? 'DEBIT'
  );
  const [category, setCategory] = useState<ExpenseCategory>(
    transaction?.category ?? 'Food & Dining'
  );
  const [paymentMode, setPaymentMode] = useState<PaymentMode>(
    transaction?.payment_mode ?? 'UPI'
  );
  const [bankName, setBankName] = useState(transaction?.bank_name ?? 'HDFC Bank');
  const [transactionDate, setTransactionDate] = useState(() => {
    const dt = transaction ? new Date(transaction.transaction_date) : new Date();
    const localIso = new Date(dt.getTime() - dt.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
    return localIso;
  });
  const [notes, setNotes] = useState(transaction?.notes ?? '');
  const [excludeFromTotals, setExcludeFromTotals] = useState(
    Boolean(transaction?.exclude_from_totals || transaction?.category === 'Credit Card Payment')
  );
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsedAmount = Number.parseFloat(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Enter a valid positive amount.');
      return;
    }
    if (!merchant.trim()) {
      setError('Merchant or payee name is required.');
      return;
    }

    setSaving(true);
    try {
      const isoDate = new Date(transactionDate).toISOString();
      if (isEditing && transaction) {
        await updateTransactionRecord(transaction.id, {
          amount: parsedAmount,
          transaction_type: transactionType,
          merchant: merchant.trim(),
          category,
          payment_mode: paymentMode,
          bank_name: bankName.trim() || 'Bank',
          transaction_date: isoDate,
          notes: notes.trim() || null,
          exclude_from_totals: excludeFromTotals,
        });
      } else {
        await createManualTransaction({
          amount: parsedAmount,
          currency: 'INR',
          transaction_type: transactionType,
          merchant: merchant.trim(),
          category,
          payment_mode: paymentMode,
          bank_name: bankName.trim() || 'Manual Entry',
          transaction_date: isoDate,
          notes: notes.trim() || null,
          exclude_from_totals: excludeFromTotals,
        });
      }
      await onSaved();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save transaction');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!transaction) return;
    setSaving(true);
    setError(null);
    try {
      await deleteTransactionRecord(transaction.id);
      await onSaved();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to delete transaction');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tx-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-6 shadow-xl sm:rounded-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3
              id="tx-modal-title"
              className="text-lg font-semibold text-slate-900 dark:text-slate-100"
            >
              {isEditing ? 'Edit Transaction' : 'Add Expense or Credit'}
            </h3>
            {transaction && (
              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Parser: <span className="font-mono-tabular">{transaction.parser_source}</span>
                {transaction.message_id ? (
                  <>
                    {' '}
                    · Msg ID:{' '}
                    <span className="font-mono-tabular">{transaction.message_id.slice(0, 28)}</span>
                  </>
                ) : null}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {transaction?.raw_email_snippet && (
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Original Forwarded Email Snippet
            </div>
            <p className="mt-1 font-mono-tabular text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              {transaction.raw_email_snippet}
            </p>
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* Debit / Credit Segmented Toggle */}
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            {(['DEBIT', 'CREDIT'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTransactionType(t)}
                className={`min-h-[38px] rounded-md text-xs font-semibold transition-colors ${
                  transactionType === t
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {t === 'DEBIT' ? 'Debit (Expense)' : 'Credit (Income / Refund)'}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Amount (INR)
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="485.00"
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 font-mono-tabular text-sm text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Date &amp; Time
              </label>
              <input
                type="datetime-local"
                required
                value={transactionDate}
                onChange={(e) => setTransactionDate(e.target.value)}
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 font-mono-tabular text-xs text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Merchant / Payee
            </label>
            <input
              type="text"
              required
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
              placeholder="e.g., Swiggy India, Blue Tokai Coffee"
              className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => {
                  const next = e.target.value as ExpenseCategory;
                  setCategory(next);
                  if (next === 'Credit Card Payment') {
                    setExcludeFromTotals(true);
                  }
                }}
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Payment Mode
              </label>
              <select
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {PAYMENT_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Bank / Card Name
            </label>
            <input
              type="text"
              required
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              placeholder="e.g., HDFC Bank, ICICI Credit Card"
              className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Notes (Optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Split with team, reimbursed, etc."
              className="mt-1 w-full min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={excludeFromTotals}
              onChange={(e) => setExcludeFromTotals(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
            />
            <span>
              Exclude from monthly expense totals (use for credit card bill payments or self-transfers to prevent double counting)
            </span>
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
            {isEditing ? (
              confirmDelete ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDelete}
                    disabled={saving}
                    className="min-h-[40px] rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700"
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[40px] rounded-lg px-2.5 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete</span>
                </button>
              )
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[42px] rounded-lg bg-emerald-700 px-5 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60 transition-colors"
              >
                {saving ? 'Saving...' : isEditing ? 'Save Changes' : 'Add Entry'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
