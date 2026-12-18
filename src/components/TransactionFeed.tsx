import React from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  Plus,
  Search,
} from 'lucide-react';
import { formatCurrency } from '../lib/api';
import { resolveTransactionInstrument } from '../lib/paymentInstrument';
import {
  EXPENSE_CATEGORIES,
  PAYMENT_MODES,
  type ExpenseCategory,
  type PaymentInstrumentSummary,
  type PaymentMode,
  type Transaction,
  type TransactionType,
} from '../types';

interface TransactionFeedProps {
  transactions: Transaction[];
  loading: boolean;
  search: string;
  onSearchChange: (val: string) => void;
  typeFilter: TransactionType | 'ALL';
  onTypeFilterChange: (val: TransactionType | 'ALL') => void;
  modeFilter: PaymentMode | 'ALL';
  onModeFilterChange: (val: PaymentMode | 'ALL') => void;
  categoryFilter: ExpenseCategory | 'ALL';
  onCategoryFilterChange: (val: ExpenseCategory | 'ALL') => void;
  instrumentFilter: string;
  onInstrumentFilterChange: (val: string) => void;
  instrumentOptions: PaymentInstrumentSummary[];
  onSelectTransaction: (tx: Transaction) => void;
  onAddManual: () => void;
}

export const TransactionFeed: React.FC<TransactionFeedProps> = ({
  transactions,
  loading,
  search,
  onSearchChange,
  typeFilter,
  onTypeFilterChange,
  modeFilter,
  onModeFilterChange,
  categoryFilter,
  onCategoryFilterChange,
  instrumentFilter,
  onInstrumentFilterChange,
  instrumentOptions,
  onSelectTransaction,
  onAddManual,
}) => {
  const hasSelectedOption =
    instrumentFilter === 'ALL' ||
    instrumentOptions.some((opt) => opt.instrumentKey === instrumentFilter);

  const handleExportCsv = () => {
    const headers = [
      'Date',
      'Merchant',
      'Type',
      'Amount',
      'Currency',
      'Category',
      'Payment Mode',
      'Bank',
      'Payment Instrument',
      'Parser',
      'Notes',
    ];
    const escapeCell = (val: string | number | null | undefined) => {
      const s = String(val ?? '');
      return `"${s.replace(/"/g, '""')}"`;
    };
    const rows = transactions.map((tx) => {
      const inst = resolveTransactionInstrument(tx);
      return [
        tx.transaction_date,
        tx.merchant,
        tx.transaction_type,
        tx.amount,
        tx.currency,
        tx.category,
        tx.payment_mode,
        tx.bank_name,
        inst.label,
        tx.parser_source,
        tx.notes ?? '',
      ]
        .map(escapeCell)
        .join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `pennypost-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const formatParserLabel = (source: string) => {
    if (source === 'manual') return 'Manual';
    if (source === 'backup-import') return 'Backup';
    if (source.startsWith('local:')) return `Local (${source.slice(6).toUpperCase()})`;
    if (source.startsWith('regex:')) return `Local (${source.slice(6).toUpperCase()})`;
    return source;
  };

  return (
    <div className="space-y-4">
      {/* Filter Toolbar */}
      <div className="rounded-[20px] border border-[#D8D8CE] bg-[#F5F5EE]/70 p-3.5 sm:p-4 dark:border-[#2A2F3A] dark:bg-[#14171F]/70">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          {/* Search Input */}
          <div className="relative w-full xl:max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#888888] dark:text-[#A8A8A0]" />
            <input
              type="search"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search merchant, card/account digits, bank, or notes..."
              aria-label="Search transactions"
              className="w-full min-h-[42px] rounded-[12px] border border-[#D8D8CE] bg-white pl-10 pr-3 text-xs font-medium text-[#1A1A2E] placeholder:text-[#888888] focus:border-[#1A2332] focus:outline-none dark:border-[#2A2F3A] dark:bg-[#1E2430] dark:text-[#F5F5EE] dark:placeholder:text-[#A8A8A0] dark:focus:border-[#2EC4B6]"
            />
          </div>

          {/* Interactive Filters */}
          <div className="grid grid-cols-1 gap-2 min-[460px]:grid-cols-2 sm:flex sm:flex-wrap sm:items-center">
            {/* Segmented Type Control */}
            <div
              className="grid grid-cols-3 items-center rounded-full border border-[#D8D8CE] bg-white p-1 min-[460px]:col-span-2 sm:inline-flex dark:border-[#2A2F3A] dark:bg-[#1E2430]"
              role="group"
              aria-label="Filter by transaction type"
            >
              {(['ALL', 'DEBIT', 'CREDIT'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => onTypeFilterChange(t)}
                  className={`min-h-[34px] rounded-full px-3 text-[11px] font-bold transition-colors whitespace-nowrap ${
                    typeFilter === t
                      ? 'bg-[#1A2332] text-[#F5F5EE] dark:bg-[#2EC4B6] dark:text-[#1A2332]'
                      : 'text-[#888888] hover:text-[#1A1A2E] dark:text-[#A8A8A0] dark:hover:text-[#F5F5EE]'
                  }`}
                >
                  {t === 'ALL' ? 'All' : t === 'DEBIT' ? 'Debits' : 'Credits'}
                </button>
              ))}
            </div>

            <select
              value={instrumentFilter}
              onChange={(e) => onInstrumentFilterChange(e.target.value)}
              aria-label="Filter by card or UPI account"
              className="min-h-[40px] w-full sm:w-auto sm:max-w-[220px] rounded-[12px] border border-[#D8D8CE] bg-white px-3 text-xs font-medium text-[#1A1A2E] focus:border-[#1A2332] focus:outline-none dark:border-[#2A2F3A] dark:bg-[#1E2430] dark:text-[#F5F5EE]"
            >
              <option value="ALL">All Cards &amp; UPI</option>
              {instrumentOptions.map((inst) => (
                <option key={inst.instrumentKey} value={inst.instrumentKey}>
                  {inst.label} ({formatCurrency(inst.amount)})
                </option>
              ))}
              {!hasSelectedOption && (
                <option value={instrumentFilter}>Selected Instrument (₹0)</option>
              )}
            </select>

            <select
              value={modeFilter}
              onChange={(e) => onModeFilterChange(e.target.value as PaymentMode | 'ALL')}
              aria-label="Filter by payment mode"
              className="min-h-[40px] w-full sm:w-auto rounded-[12px] border border-[#D8D8CE] bg-white px-3 text-xs font-medium text-[#1A1A2E] focus:border-[#1A2332] focus:outline-none dark:border-[#2A2F3A] dark:bg-[#1E2430] dark:text-[#F5F5EE]"
            >
              <option value="ALL">All Modes</option>
              {PAYMENT_MODES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => onCategoryFilterChange(e.target.value as ExpenseCategory | 'ALL')}
              aria-label="Filter by category"
              className="min-h-[40px] w-full sm:w-auto rounded-[12px] border border-[#D8D8CE] bg-white px-3 text-xs font-medium text-[#1A1A2E] focus:border-[#1A2332] focus:outline-none dark:border-[#2A2F3A] dark:bg-[#1E2430] dark:text-[#F5F5EE]"
            >
              <option value="ALL">All Categories</option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={transactions.length === 0}
              className="inline-flex min-h-[40px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-full border border-[#D8D8CE] bg-white px-4 text-xs font-bold text-[#1A1A2E] hover:bg-[#F5F5EE] disabled:opacity-50 dark:border-[#2A2F3A] dark:bg-[#1E2430] dark:text-[#F5F5EE] dark:hover:bg-[#2A2F3A] transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>
      </div>

      {/* Ledger Container */}
      <div className="overflow-hidden rounded-[20px] border border-[#D8D8CE] bg-white dark:border-[#2A2F3A] dark:bg-[#1E2430]">
        {loading && transactions.length === 0 ? (
          <div className="divide-y divide-[#D8D8CE] dark:divide-[#2A2F3A]">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-14 animate-pulse bg-[#F5F5EE]/60 dark:bg-white/5" />
            ))}
          </div>
        ) : transactions.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <p className="text-lg font-bold text-[#1A1A2E] dark:text-[#F5F5EE]">
              No matching transactions found
            </p>
            <p className="mt-1 max-w-sm text-sm text-[#888888] dark:text-[#A8A8A0]">
              Try adjusting your search or filters, or log an expense manually.
            </p>
            <button
              type="button"
              onClick={onAddManual}
              className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#1A2332] px-5 py-2 text-xs font-bold text-[#F5F5EE] hover:opacity-90 dark:bg-[#2EC4B6] dark:text-[#1A2332] transition-opacity"
            >
              <Plus className="h-4 w-4" />
              <span>Add Expense</span>
            </button>
          </div>
        ) : (
          <>
            {/* Desktop Data Grid */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#D8D8CE] bg-[#F5F5EE]/70 dark:border-[#2A2F3A] dark:bg-[#14171F]/70">
                    <th className="label-tag px-5 py-3 text-[#888888] dark:text-[#A8A8A0]">
                      Merchant / Payee
                    </th>
                    <th className="label-tag px-4 py-3 text-[#888888] dark:text-[#A8A8A0]">
                      Category
                    </th>
                    <th className="label-tag px-4 py-3 text-[#888888] dark:text-[#A8A8A0]">
                      Card / UPI Account
                    </th>
                    <th className="label-tag hidden xl:table-cell px-4 py-3 text-[#888888] dark:text-[#A8A8A0]">
                      Source
                    </th>
                    <th className="label-tag px-4 py-3 text-[#888888] dark:text-[#A8A8A0]">
                      Date
                    </th>
                    <th className="label-tag px-5 py-3 text-right text-[#888888] dark:text-[#A8A8A0]">
                      Amount
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D8D8CE] dark:divide-[#2A2F3A]">
                  {transactions.map((tx) => {
                    const isExcluded = Boolean(
                      tx.exclude_from_totals || tx.category === 'Credit Card Payment'
                    );
                    const isCredit = tx.transaction_type === 'CREDIT';
                    const inst = resolveTransactionInstrument(tx);
                    return (
                      <tr
                        key={tx.id}
                        onClick={() => onSelectTransaction(tx)}
                        className="cursor-pointer hover:bg-[#F5F5EE]/60 dark:hover:bg-white/[0.03] transition-colors"
                      >
                        <td className="px-5 py-3.5">
                          <div className="text-[15px] font-semibold text-[#1A1A2E] dark:text-[#F5F5EE]">
                            {tx.merchant}
                          </div>
                          {tx.notes && (
                            <div className="mt-0.5 max-w-xs truncate text-xs text-[#888888] dark:text-[#A8A8A0]">
                              {tx.notes}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-[#1A1A2E]/80 dark:text-[#F5F5EE]/80">
                          <div>{tx.category}</div>
                          {isExcluded && (
                            <div className="mt-0.5 text-[10px] text-[#888888] dark:text-[#A8A8A0]">
                              Excluded from totals
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-[#1A1A2E]/80 dark:text-[#F5F5EE]/80">
                          {inst.label}
                        </td>
                        <td className="hidden xl:table-cell px-4 py-3.5 text-xs text-[#888888] dark:text-[#A8A8A0]">
                          {formatParserLabel(tx.parser_source)}
                        </td>
                        <td className="px-4 py-3.5 font-tabular text-xs text-[#888888] dark:text-[#A8A8A0] whitespace-nowrap">
                          {new Date(tx.transaction_date).toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </td>
                        <td
                          className={`px-5 py-3.5 text-right font-tabular text-sm font-bold whitespace-nowrap ${
                            isExcluded
                              ? 'text-[#888888] dark:text-[#A8A8A0]'
                              : isCredit
                                ? 'text-[#2E7D32] dark:text-[#6EB894]'
                                : 'text-[#1A1A2E] dark:text-[#F5F5EE]'
                          }`}
                        >
                          {isExcluded ? '' : isCredit ? '+' : '-'}
                          {formatCurrency(tx.amount, tx.currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Touch-First Tap List */}
            <div className="divide-y divide-[#D8D8CE] md:hidden dark:divide-[#2A2F3A]">
              {transactions.map((tx) => {
                const isExcluded = Boolean(
                  tx.exclude_from_totals || tx.category === 'Credit Card Payment'
                );
                const isCredit = tx.transaction_type === 'CREDIT';
                const inst = resolveTransactionInstrument(tx);
                return (
                  <button
                    key={tx.id}
                    type="button"
                    onClick={() => onSelectTransaction(tx)}
                    className="flex min-h-[64px] w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[#F5F5EE]/60 dark:hover:bg-white/[0.03]"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] ${
                          isExcluded
                            ? 'bg-[#ECECE3] text-[#888888] dark:bg-[#2A2F3A] dark:text-[#A8A8A0]'
                            : isCredit
                              ? 'bg-[#D4EEE6] text-[#1A2332] dark:bg-[#224D45] dark:text-[#F5F5EE]'
                              : 'bg-[#F5F5EE] text-[#1A1A2E] dark:bg-[#2A2F3A] dark:text-[#F5F5EE]'
                        }`}
                      >
                        {isCredit ? (
                          <ArrowDownLeft className="h-4 w-4" />
                        ) : (
                          <ArrowUpRight className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-[15px] font-semibold text-[#1A1A2E] dark:text-[#F5F5EE]">
                          {tx.merchant}
                        </div>
                        <div className="mt-0.5 truncate text-[12px] text-[#888888] dark:text-[#A8A8A0]">
                          {tx.category} · {inst.label}
                          {isExcluded ? ' · Excluded' : ''}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className={`font-tabular text-sm font-bold ${
                          isExcluded
                            ? 'text-[#888888] dark:text-[#A8A8A0]'
                            : isCredit
                              ? 'text-[#2E7D32] dark:text-[#6EB894]'
                              : 'text-[#1A1A2E] dark:text-[#F5F5EE]'
                        }`}
                      >
                        {isExcluded ? '' : isCredit ? '+' : '-'}
                        {formatCurrency(tx.amount, tx.currency)}
                      </div>
                      <div className="mt-0.5 font-tabular text-[11px] text-[#888888] dark:text-[#A8A8A0]">
                        {new Date(tx.transaction_date).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                        })}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
