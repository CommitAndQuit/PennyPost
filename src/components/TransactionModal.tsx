import React, { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import {
  createManualTransaction,
  deleteTransactionRecord,
  updateTransactionRecord,
} from '../lib/api';
import { resolveTransactionInstrument } from '../lib/paymentInstrument';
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
  instrumentSuggestions?: string[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export const TransactionModal: React.FC<TransactionModalProps> = ({
  transaction,
  instrumentSuggestions = [],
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
  const [paymentInstrument, setPaymentInstrument] = useState(() => {
    if (!transaction) return '';
    if (transaction.payment_instrument) return transaction.payment_instrument;
    return resolveTransactionInstrument(transaction).accountMask ?? '';
  });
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
          payment_instrument: paymentInstrument.trim() || null,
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
          payment_instrument: paymentInstrument.trim() || null,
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#191B1A]/50 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tx-modal-title"
    >
      <div className="pb-safe max-h-[92dvh] sm:max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-[12px] border border-[#191B1A]/15 bg-white p-5 sm:p-6 shadow-xl sm:rounded-[6px] dark:border-white/15 dark:bg-[#1B1E1C]">
        <div className="flex items-start justify-between gap-4 border-b border-[#191B1A]/10 pb-3 dark:border-white/10">
          <div>
            <div className="label-tag text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
              Ledger Entry
            </div>
            <h3
              id="tx-modal-title"
              className="mt-0.5 font-display text-2xl font-semibold text-[#191B1A] dark:text-[#F2EFE9]"
            >
              {isEditing ? 'Edit Transaction' : 'Add Expense or Credit'}
            </h3>
            {transaction && (
              <div className="mt-1 font-mono-tabular text-[11px] text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
                Parser: <span>{transaction.parser_source}</span>
                {transaction.message_id ? (
                  <> · Msg ID: <span>{transaction.message_id.slice(0, 28)}</span></>
                ) : null}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-[4px] p-1.5 text-[#191B1A]/55 hover:bg-[#FAF8F5] dark:text-[#F2EFE9]/60 dark:hover:bg-[#242826]"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {transaction?.raw_email_snippet && (
          <div className="mt-4 rounded-[4px] border border-[#191B1A]/12 bg-[#FAF8F5] p-3 dark:border-white/10 dark:bg-[#161918]">
            <div className="label-tag text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
              Original Forwarded Email Snippet
            </div>
            <p className="mt-1 font-mono-tabular text-xs leading-relaxed text-[#191B1A]/80 dark:text-[#F2EFE9]/80">
              {transaction.raw_email_snippet}
            </p>
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-[4px] border border-red-300 bg-red-50 px-3.5 py-2.5 font-mono-tabular text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* Debit / Credit Segmented Toggle */}
          <div className="grid grid-cols-2 gap-1 rounded-[4px] border border-[#191B1A]/12 bg-[#FAF8F5] p-1 dark:border-white/10 dark:bg-[#161918]">
            {(['DEBIT', 'CREDIT'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTransactionType(t)}
                className={`min-h-[36px] rounded-[3px] font-mono-tabular text-xs font-bold transition-colors ${
                  transactionType === t
                    ? 'bg-[#23533E] text-white dark:bg-[#2E6B50]'
                    : 'text-[#191B1A]/65 hover:text-[#191B1A] dark:text-[#F2EFE9]/65 dark:hover:text-[#F2EFE9]'
                }`}
              >
                {t === 'DEBIT' ? 'Debit (Expense)' : 'Credit (Income / Refund)'}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="label-tag block text-[#191B1A]/65 dark:text-[#F2EFE9]/65">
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
                className="mt-1.5 w-full min-h-[40px] rounded-[4px] border border-[#191B1A]/15 bg-[#F7F5F0] px-3 font-mono-tabular text-sm text-[#191B1A] focus:border-[#23533E] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#111312] dark:text-[#F2EFE9]"
              />
            </div>

            <div>
              <label className="label-tag block text-[#191B1A]/65 dark:text-[#F2EFE9]/65">
                Date &amp; Time
              </label>
              <input
                type="datetime-local"
                required
                value={transactionDate}
                onChange={(e) => setTransactionDate(e.target.value)}
                className="mt-1.5 w-full min-h-[40px] rounded-[4px] border border-[#191B1A]/15 bg-[#F7F5F0] px-3 font-mono-tabular text-xs text-[#191B1A] focus:border-[#23533E] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#111312] dark:text-[#F2EFE9]"
              />
            </div>
          </div>

          <div>
            <label className="label-tag block text-[#191B1A]/65 dark:text-[#F2EFE9]/65">
              Merchant / Payee
            </label>
            <input
              type="text"
              required
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
              placeholder="e.g., Swiggy India, Blue Tokai Coffee"
              className="mt-1.5 w-full min-h-[40px] rounded-[4px] border border-[#191B1A]/15 bg-[#F7F5F0] px-3 text-base text-[#191B1A] focus:border-[#23533E] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#111312] dark:text-[#F2EFE9]"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="label-tag block text-[#191B1A]/65 dark:text-[#F2EFE9]/65">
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
                className="mt-1.5 w-full min-h-[40px] rounded-[4px] border border-[#191B1A]/15 bg-[#F7F5F0] px-3 font-mono-tabular text-xs text-[#191B1A] focus:border-[#23533E] focus:outline-none dark:border-white/15 dark:bg-[#111312] dark:text-[#F2EFE9]"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="label-tag block text-[#191B1A]/65 dark:text-[#F2EFE9]/65">
                Payment Mode
              </label>
              <select
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                className="mt-1.5 w-full min-h-[40px] rounded-[4px] border border-[#191B1A]/15 bg-[#F7F5F0] px-3 font-mono-tabular text-xs text-[#191B1A] focus:border-[#23533E] focus:outline-none dark:border-white/15 dark:bg-[#111312] dark:text-[#F2EFE9]"
              >
                {PAYMENT_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="label-tag block text-[#191B1A]/65 dark:text-[#F2EFE9]/65">
                Bank / Provider Name
              </label>
              <input
                type="text"
                required
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="e.g., HDFC Bank, ICICI Bank, SBI"
                className="mt-1.5 w-full min-h-[40px] rounded-[4px] border border-[#191B1A]/15 bg-[#F7F5F0] px-3 text-base text-[#191B1A] focus:border-[#23533E] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#111312] dark:text-[#F2EFE9]"
              />
            </div>

            <div>
              <label className="label-tag block text-[#191B1A]/65 dark:text-[#F2EFE9]/65">
                Card / UPI Account (Optional)
              </label>
              <input
                type="text"
                list="pennypost-instrument-suggestions"
                value={paymentInstrument}
                onChange={(e) => setPaymentInstrument(e.target.value)}
                placeholder="e.g., ••4821, Regalia 4019, user@okhdfc"
                className="mt-1.5 w-full min-h-[40px] rounded-[4px] border border-[#191B1A]/15 bg-[#F7F5F0] px-3 font-mono-tabular text-xs text-[#191B1A] focus:border-[#23533E] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#111312] dark:text-[#F2EFE9]"
              />
              {instrumentSuggestions.length > 0 && (
                <datalist id="pennypost-instrument-suggestions">
                  {instrumentSuggestions.map((item) => (
                    <option key={item} value={item} />
                  ))}
                </datalist>
              )}
            </div>
          </div>

          <div>
            <label className="label-tag block text-[#191B1A]/65 dark:text-[#F2EFE9]/65">
              Notes (Optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Split with team, reimbursed, etc."
              className="mt-1.5 w-full min-h-[40px] rounded-[4px] border border-[#191B1A]/15 bg-[#F7F5F0] px-3 text-base text-[#191B1A] focus:border-[#23533E] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#111312] dark:text-[#F2EFE9]"
            />
          </div>

          <label className="flex items-start gap-2.5 text-sm text-[#191B1A]/80 dark:text-[#F2EFE9]/80 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={excludeFromTotals}
              onChange={(e) => setExcludeFromTotals(e.target.checked)}
              className="mt-1 h-4 w-4 rounded-[2px] border-[#191B1A]/30 accent-[#23533E]"
            />
            <span>
              Exclude from monthly expense totals (use for credit card bill payments or self-transfers to prevent double counting)
            </span>
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#191B1A]/10 pt-4 dark:border-white/10">
            {isEditing ? (
              confirmDelete ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDelete}
                    disabled={saving}
                    className="min-h-[38px] rounded-[4px] bg-red-700 px-3 py-1.5 font-mono-tabular text-xs font-bold text-white hover:bg-red-800"
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[38px] rounded-[4px] px-2.5 font-mono-tabular text-xs font-bold text-[#191B1A]/65 hover:text-[#191B1A] dark:text-[#F2EFE9]/65"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[4px] px-2.5 font-mono-tabular text-xs font-bold text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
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
                className="min-h-[40px] rounded-[4px] border border-[#191B1A]/20 bg-white px-4 font-mono-tabular text-xs font-bold text-[#191B1A] hover:bg-[#FAF8F5] dark:border-white/15 dark:bg-[#1B1E1C] dark:text-[#F2EFE9]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] rounded-[4px] bg-[#23533E] px-5 font-mono-tabular text-xs font-bold text-white hover:bg-[#1A3E2E] disabled:opacity-60 dark:bg-[#2E6B50] transition-colors"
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
