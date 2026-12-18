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
  defaultMonth?: string;
  instrumentSuggestions?: string[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export const TransactionModal: React.FC<TransactionModalProps> = ({
  transaction,
  defaultMonth,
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
    let dt: Date;
    if (transaction) {
      dt = new Date(transaction.transaction_date);
    } else if (defaultMonth && /^\d{4}-\d{2}$/.test(defaultMonth)) {
      const now = new Date();
      const currentKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      if (defaultMonth === currentKey) {
        dt = now;
      } else {
        const [y, m] = defaultMonth.split('-').map(Number);
        dt = new Date(y, m - 1, 1, 12, 0);
      }
    } else {
      dt = new Date();
    }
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#1A1A2E]/45 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tx-modal-title"
    >
      <div className="pb-safe max-h-[92dvh] sm:max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-[28px] border border-[#D8D8CE] bg-white p-5 sm:p-6 shadow-2xl sm:rounded-[24px] dark:border-[#2A2F3A] dark:bg-[#1E2430]">
        <div className="flex items-start justify-between gap-4 border-b border-[#D8D8CE] pb-3.5 dark:border-[#2A2F3A]">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#888888] dark:text-[#A8A8A0]">
              Ledger Entry
            </div>
            <h3
              id="tx-modal-title"
              className="mt-0.5 text-xl font-bold text-[#1A1A2E] dark:text-[#F5F5EE]"
            >
              {isEditing ? 'Edit Transaction' : 'Add Transaction'}
            </h3>
            {transaction && (
              <div className="mt-1 font-tabular text-[11px] text-[#888888] dark:text-[#A8A8A0]">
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
            className="rounded-full p-2 text-[#888888] hover:bg-[#F5F5EE] dark:text-[#A8A8A0] dark:hover:bg-[#2A2F3A]"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {transaction?.raw_email_snippet && (
          <div className="mt-4 rounded-[14px] border border-[#D8D8CE] bg-[#F5F5EE] p-3.5 dark:border-[#2A2F3A] dark:bg-[#14171F]">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#888888] dark:text-[#A8A8A0]">
              Original Email Snippet
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#1A1A2E]/85 dark:text-[#F5F5EE]/85">
              {transaction.raw_email_snippet}
            </p>
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-[12px] border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* Debit / Credit Segmented Toggle */}
          <div className="grid grid-cols-2 gap-1 rounded-full border border-[#D8D8CE] bg-[#F5F5EE] p-1 dark:border-[#2A2F3A] dark:bg-[#14171F]">
            {(['DEBIT', 'CREDIT'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTransactionType(t)}
                className={`min-h-[38px] rounded-full text-xs font-bold transition-colors ${
                  transactionType === t
                    ? 'bg-[#1A2332] text-[#F5F5EE] dark:bg-[#2EC4B6] dark:text-[#1A2332]'
                    : 'text-[#888888] hover:text-[#1A1A2E] dark:text-[#A8A8A0] dark:hover:text-[#F5F5EE]'
                }`}
              >
                {t === 'DEBIT' ? 'Money Out (Debit)' : 'Money In (Credit)'}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-[12px] font-semibold text-[#888888] dark:text-[#A8A8A0]">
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
                className="mt-1.5 w-full min-h-[42px] rounded-[12px] border border-[#D8D8CE] bg-[#F5F5EE] px-3 font-tabular text-sm font-semibold text-[#1A1A2E] focus:border-[#1A2332] focus:bg-white focus:outline-none dark:border-[#2A2F3A] dark:bg-[#14171F] dark:text-[#F5F5EE]"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#888888] dark:text-[#A8A8A0]">
                Date &amp; Time
              </label>
              <input
                type="datetime-local"
                required
                value={transactionDate}
                onChange={(e) => setTransactionDate(e.target.value)}
                className="mt-1.5 w-full min-h-[42px] rounded-[12px] border border-[#D8D8CE] bg-[#F5F5EE] px-3 font-tabular text-xs text-[#1A1A2E] focus:border-[#1A2332] focus:bg-white focus:outline-none dark:border-[#2A2F3A] dark:bg-[#14171F] dark:text-[#F5F5EE]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#888888] dark:text-[#A8A8A0]">
              Merchant / Payee
            </label>
            <input
              type="text"
              required
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
              placeholder="e.g., Swiggy India, Blue Tokai Coffee"
              className="mt-1.5 w-full min-h-[42px] rounded-[12px] border border-[#D8D8CE] bg-[#F5F5EE] px-3 text-sm font-medium text-[#1A1A2E] focus:border-[#1A2332] focus:bg-white focus:outline-none dark:border-[#2A2F3A] dark:bg-[#14171F] dark:text-[#F5F5EE]"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-[12px] font-semibold text-[#888888] dark:text-[#A8A8A0]">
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
                className="mt-1.5 w-full min-h-[42px] rounded-[12px] border border-[#D8D8CE] bg-[#F5F5EE] px-3 text-xs font-semibold text-[#1A1A2E] focus:border-[#1A2332] focus:outline-none dark:border-[#2A2F3A] dark:bg-[#14171F] dark:text-[#F5F5EE]"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#888888] dark:text-[#A8A8A0]">
                Payment Mode
              </label>
              <select
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                className="mt-1.5 w-full min-h-[42px] rounded-[12px] border border-[#D8D8CE] bg-[#F5F5EE] px-3 text-xs font-semibold text-[#1A1A2E] focus:border-[#1A2332] focus:outline-none dark:border-[#2A2F3A] dark:bg-[#14171F] dark:text-[#F5F5EE]"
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
              <label className="block text-[12px] font-semibold text-[#888888] dark:text-[#A8A8A0]">
                Bank / Provider Name
              </label>
              <input
                type="text"
                required
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="e.g., HDFC Bank, ICICI Bank, SBI"
                className="mt-1.5 w-full min-h-[42px] rounded-[12px] border border-[#D8D8CE] bg-[#F5F5EE] px-3 text-sm font-medium text-[#1A1A2E] focus:border-[#1A2332] focus:bg-white focus:outline-none dark:border-[#2A2F3A] dark:bg-[#14171F] dark:text-[#F5F5EE]"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#888888] dark:text-[#A8A8A0]">
                Card / UPI Account (Optional)
              </label>
              <input
                type="text"
                list="pennypost-instrument-suggestions"
                value={paymentInstrument}
                onChange={(e) => setPaymentInstrument(e.target.value)}
                placeholder="e.g., ••4821, Regalia 4019, user@okhdfc"
                className="mt-1.5 w-full min-h-[42px] rounded-[12px] border border-[#D8D8CE] bg-[#F5F5EE] px-3 text-xs font-medium text-[#1A1A2E] focus:border-[#1A2332] focus:bg-white focus:outline-none dark:border-[#2A2F3A] dark:bg-[#14171F] dark:text-[#F5F5EE]"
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
            <label className="block text-[12px] font-semibold text-[#888888] dark:text-[#A8A8A0]">
              Notes (Optional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Split with team, reimbursed, etc."
              className="mt-1.5 w-full min-h-[42px] rounded-[12px] border border-[#D8D8CE] bg-[#F5F5EE] px-3 text-sm text-[#1A1A2E] focus:border-[#1A2332] focus:bg-white focus:outline-none dark:border-[#2A2F3A] dark:bg-[#14171F] dark:text-[#F5F5EE]"
            />
          </div>

          <label className="flex items-start gap-2.5 text-xs text-[#1A1A2E]/80 dark:text-[#F5F5EE]/80 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={excludeFromTotals}
              onChange={(e) => setExcludeFromTotals(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded accent-[#1A2332] dark:accent-[#2EC4B6]"
            />
            <span>
              Exclude from monthly expense totals (credit card bill payments or self-transfers)
            </span>
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#D8D8CE] pt-4 dark:border-[#2A2F3A]">
            {isEditing ? (
              confirmDelete ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDelete}
                    disabled={saving}
                    className="min-h-[38px] rounded-full bg-red-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-red-700"
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[38px] rounded-full px-2.5 text-xs font-semibold text-[#888888] hover:text-[#1A1A2E] dark:text-[#A8A8A0]"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete</span>
                </button>
              )
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] rounded-full border border-[#D8D8CE] bg-white px-4 text-xs font-semibold text-[#1A1A2E] hover:bg-[#F5F5EE] dark:border-[#2A2F3A] dark:bg-[#1E2430] dark:text-[#F5F5EE]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[42px] rounded-full bg-[#1A2332] px-5 text-xs font-bold text-[#F5F5EE] hover:opacity-90 disabled:opacity-60 dark:bg-[#2EC4B6] dark:text-[#1A2332] transition-opacity"
              >
                {saving ? 'Saving...' : isEditing ? 'Save Changes' : 'Save transaction'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
