import React from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  Plus,
  Search,
} from 'lucide-react';
import { formatCurrency } from '../lib/api';
import {
  EXPENSE_CATEGORIES,
  PAYMENT_MODES,
  type ExpenseCategory,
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
  onSelectTransaction,
  onAddManual,
}) => {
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
      'Parser',
      'Notes',
    ];
    const escapeCell = (val: string | number | null | undefined) => {
      const s = String(val ?? '');
      return `"${s.replace(/"/g, '""')}"`;
    };
    const rows = transactions.map((tx) =>
      [
        tx.transaction_date,
        tx.merchant,
        tx.transaction_type,
        tx.amount,
        tx.currency,
        tx.category,
        tx.payment_mode,
        tx.bank_name,
        tx.parser_source,
        tx.notes ?? '',
      ]
        .map(escapeCell)
        .join(',')
    );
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
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Search Input */}
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search merchant, bank, notes, or email text..."
              aria-label="Search transactions"
              className="w-full min-h-[42px] rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-emerald-500"
            />
          </div>

          {/* Interactive Filters */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Segmented Type Control */}
            <div
              className="inline-flex items-center rounded-lg bg-slate-100 p-1 dark:bg-slate-800"
              role="group"
              aria-label="Filter by transaction type"
            >
              {(['ALL', 'DEBIT', 'CREDIT'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => onTypeFilterChange(t)}
                  className={`min-h-[34px] rounded-md px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                    typeFilter === t
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {t === 'ALL' ? 'All' : t === 'DEBIT' ? 'Debits' : 'Credits'}
                </button>
              ))}
            </div>

            <select
              value={modeFilter}
              onChange={(e) => onModeFilterChange(e.target.value as PaymentMode | 'ALL')}
              aria-label="Filter by payment mode"
              className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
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
              className="min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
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
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>
      </div>

      {/* Ledger Container */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {loading && transactions.length === 0 ? (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-14 animate-pulse bg-slate-50/40 dark:bg-slate-800/30" />
            ))}
          </div>
        ) : transactions.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              No matching transactions found
            </p>
            <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
              Try adjusting your search or filters, or log an expense manually.
            </p>
            <button
              type="button"
              onClick={onAddManual}
              className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 transition-colors"
            >
              <Plus className="h-4 w-4" />
              <span>Add Expense</span>
            </button>
          </div>
        ) : (
          <>
            {/* Desktop Data Grid */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="px-5 py-3">Merchant / Payee</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Mode &amp; Bank</th>
                    <th className="px-4 py-3">Source</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-5 py-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {transactions.map((tx) => {
                    const isExcluded = Boolean(
                      tx.exclude_from_totals || tx.category === 'Credit Card Payment'
                    );
                    const isCredit = tx.transaction_type === 'CREDIT';
                    return (
                      <tr
                        key={tx.id}
                        onClick={() => onSelectTransaction(tx)}
                        className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                      >
                        <td className="px-5 py-3.5">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {tx.merchant}
                          </div>
                          {tx.notes && (
                            <div className="mt-0.5 max-w-xs truncate text-xs text-slate-500 dark:text-slate-400">
                              {tx.notes}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                          <div>{tx.category}</div>
                          {isExcluded && (
                            <div className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                              Excluded from totals
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                          {tx.payment_mode} · {tx.bank_name}
                        </td>
                        <td className="px-4 py-3.5 font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
                          {formatParserLabel(tx.parser_source)}
                        </td>
                        <td className="px-4 py-3.5 font-mono-tabular text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {new Date(tx.transaction_date).toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </td>
                        <td
                          className={`px-5 py-3.5 text-right font-mono-tabular text-sm font-semibold whitespace-nowrap ${
                            isExcluded
                              ? 'text-slate-500 dark:text-slate-400'
                              : isCredit
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-900 dark:text-slate-100'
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
            <div className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
              {transactions.map((tx) => {
                const isExcluded = Boolean(
                  tx.exclude_from_totals || tx.category === 'Credit Card Payment'
                );
                const isCredit = tx.transaction_type === 'CREDIT';
                return (
                  <button
                    key={tx.id}
                    type="button"
                    onClick={() => onSelectTransaction(tx)}
                    className="flex min-h-[64px] w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                          isExcluded
                            ? 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                            : isCredit
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                              : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {isCredit ? (
                          <ArrowDownLeft className="h-4 w-4" />
                        ) : (
                          <ArrowUpRight className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                          {tx.merchant}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                          {tx.category} · {tx.payment_mode} · {tx.bank_name}
                          {isExcluded ? ' · Excluded' : ''}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className={`font-mono-tabular text-sm font-semibold ${
                          isExcluded
                            ? 'text-slate-500 dark:text-slate-400'
                            : isCredit
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {isExcluded ? '' : isCredit ? '+' : '-'}
                        {formatCurrency(tx.amount, tx.currency)}
                      </div>
                      <div className="mt-0.5 font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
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
