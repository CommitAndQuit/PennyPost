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
    <div className="space-y-5">
      {/* Filter Toolbar */}
      <div className="rounded-[6px] border border-[#191B1A]/12 bg-white p-3.5 sm:p-4 shadow-[0_2px_10px_rgba(0,0,0,0.02)] dark:border-white/10 dark:bg-[#1B1E1C]">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          {/* Search Input */}
          <div className="relative w-full xl:max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#191B1A]/45 dark:text-[#F2EFE9]/45" />
            <input
              type="search"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search merchant, card/account digits, bank, or notes..."
              aria-label="Search transactions"
              className="w-full min-h-[44px] sm:min-h-[40px] rounded-[4px] border border-[#191B1A]/15 bg-[#FAF8F5] pl-9 pr-3 font-mono-tabular text-xs text-[#191B1A] placeholder:text-[#191B1A]/45 focus:border-[#23533E] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#111312] dark:text-[#F2EFE9] dark:placeholder:text-[#F2EFE9]/40 dark:focus:border-[#529A77]"
            />
          </div>

          {/* Interactive Filters */}
          <div className="grid grid-cols-1 gap-2 min-[460px]:grid-cols-2 sm:flex sm:flex-wrap sm:items-center">
            {/* Segmented Type Control */}
            <div
              className="grid grid-cols-3 items-center rounded-[4px] border border-[#191B1A]/12 bg-[#FAF8F5] p-1 min-[460px]:col-span-2 sm:inline-flex dark:border-white/10 dark:bg-[#161918]"
              role="group"
              aria-label="Filter by transaction type"
            >
              {(['ALL', 'DEBIT', 'CREDIT'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => onTypeFilterChange(t)}
                  className={`min-h-[36px] sm:min-h-[30px] rounded-[3px] px-3 font-mono-tabular text-[11px] font-bold transition-colors whitespace-nowrap ${
                    typeFilter === t
                      ? 'bg-[#23533E] text-white dark:bg-[#2E6B50]'
                      : 'text-[#191B1A]/65 hover:text-[#191B1A] dark:text-[#F2EFE9]/65 dark:hover:text-[#F2EFE9]'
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
              className="min-h-[44px] sm:min-h-[40px] w-full sm:w-auto sm:max-w-[220px] rounded-[4px] border border-[#191B1A]/15 bg-[#F7F5F0] px-3 font-mono-tabular text-xs text-[#191B1A] focus:border-[#23533E] focus:outline-none dark:border-white/15 dark:bg-[#111312] dark:text-[#F2EFE9]"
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
              className="min-h-[44px] sm:min-h-[40px] w-full sm:w-auto rounded-[4px] border border-[#191B1A]/15 bg-[#F7F5F0] px-3 font-mono-tabular text-xs text-[#191B1A] focus:border-[#23533E] focus:outline-none dark:border-white/15 dark:bg-[#111312] dark:text-[#F2EFE9]"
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
              className="min-h-[44px] sm:min-h-[40px] w-full sm:w-auto rounded-[4px] border border-[#191B1A]/15 bg-[#F7F5F0] px-3 font-mono-tabular text-xs text-[#191B1A] focus:border-[#23533E] focus:outline-none dark:border-white/15 dark:bg-[#111312] dark:text-[#F2EFE9]"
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
              className="inline-flex min-h-[44px] sm:min-h-[40px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-[4px] border border-[#191B1A]/20 bg-white px-3.5 font-mono-tabular text-xs font-bold text-[#191B1A] hover:bg-[#FAF8F5] disabled:opacity-50 dark:border-white/15 dark:bg-[#1B1E1C] dark:text-[#F2EFE9] dark:hover:bg-[#242826] transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </button>
          </div>
        </div>
      </div>

      {/* Ledger Container */}
      <div className="overflow-hidden rounded-[6px] border border-[#191B1A]/12 bg-white shadow-[0_2px_10px_rgba(0,0,0,0.02)] dark:border-white/10 dark:bg-[#1B1E1C]">
        {loading && transactions.length === 0 ? (
          <div className="divide-y divide-[#191B1A]/8 dark:divide-white/8">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-14 animate-pulse bg-[#FAF8F5]/60 dark:bg-white/5" />
            ))}
          </div>
        ) : transactions.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <p className="font-display text-xl font-semibold text-[#191B1A] dark:text-[#F2EFE9]">
              No matching transactions found
            </p>
            <p className="mt-1 max-w-sm text-base text-[#191B1A]/60 dark:text-[#F2EFE9]/60">
              Try adjusting your search or filters, or log an expense manually.
            </p>
            <button
              type="button"
              onClick={onAddManual}
              className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-[4px] bg-[#23533E] px-4 py-2 font-mono-tabular text-xs font-bold text-white hover:bg-[#1A3E2E] dark:bg-[#2E6B50] transition-colors"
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
                  <tr className="border-b border-[#191B1A]/12 bg-[#FAF8F5] dark:border-white/10 dark:bg-[#161918]">
                    <th className="label-tag px-5 py-3 text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
                      Merchant / Payee
                    </th>
                    <th className="label-tag px-4 py-3 text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
                      Category
                    </th>
                    <th className="label-tag px-4 py-3 text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
                      Card / UPI Account
                    </th>
                    <th className="label-tag hidden xl:table-cell px-4 py-3 text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
                      Source
                    </th>
                    <th className="label-tag px-4 py-3 text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
                      Date
                    </th>
                    <th className="label-tag px-5 py-3 text-right text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
                      Amount
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#191B1A]/8 dark:divide-white/8">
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
                        className="cursor-pointer hover:bg-[#FAF8F5] dark:hover:bg-[#242826] transition-colors"
                      >
                        <td className="px-5 py-3.5">
                          <div className="font-display text-lg font-bold text-[#191B1A] dark:text-[#F2EFE9]">
                            {tx.merchant}
                          </div>
                          {tx.notes && (
                            <div className="mt-0.5 max-w-xs truncate text-sm text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
                              {tx.notes}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 font-mono-tabular text-xs text-[#191B1A]/70 dark:text-[#F2EFE9]/70">
                          <div>{tx.category}</div>
                          {isExcluded && (
                            <div className="mt-0.5 text-[10px] text-[#191B1A]/45 dark:text-[#F2EFE9]/45">
                              Excluded from totals
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 font-mono-tabular text-xs text-[#191B1A]/70 dark:text-[#F2EFE9]/70">
                          {inst.label}
                        </td>
                        <td className="hidden xl:table-cell px-4 py-3.5 font-mono-tabular text-xs text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
                          {formatParserLabel(tx.parser_source)}
                        </td>
                        <td className="px-4 py-3.5 font-mono-tabular text-xs text-[#191B1A]/55 dark:text-[#F2EFE9]/55 whitespace-nowrap">
                          {new Date(tx.transaction_date).toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </td>
                        <td
                          className={`px-5 py-3.5 text-right font-mono-tabular text-sm font-bold whitespace-nowrap ${
                            isExcluded
                              ? 'text-[#191B1A]/50 dark:text-[#F2EFE9]/50'
                              : isCredit
                                ? 'text-[#23533E] dark:text-[#6EB894]'
                                : 'text-[#191B1A] dark:text-[#F2EFE9]'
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
            <div className="divide-y divide-[#191B1A]/8 md:hidden dark:divide-white/8">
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
                    className="flex min-h-[64px] w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[#FAF8F5] dark:hover:bg-[#242826]"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border ${
                          isExcluded
                            ? 'border-[#191B1A]/15 bg-[#FAF8F5] text-[#191B1A]/50 dark:border-white/15 dark:bg-[#161918] dark:text-[#F2EFE9]/50'
                            : isCredit
                              ? 'border-[#23533E]/30 bg-[#E8F0EA] text-[#23533E] dark:border-[#529A77]/35 dark:bg-[#23533E]/30 dark:text-[#6EB894]'
                              : 'border-[#191B1A]/15 bg-[#FAF8F5] text-[#191B1A] dark:border-white/15 dark:bg-[#161918] dark:text-[#F2EFE9]'
                        }`}
                      >
                        {isCredit ? (
                          <ArrowDownLeft className="h-4 w-4" />
                        ) : (
                          <ArrowUpRight className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate font-display text-lg font-bold text-[#191B1A] dark:text-[#F2EFE9]">
                          {tx.merchant}
                        </div>
                        <div className="mt-0.5 truncate font-mono-tabular text-[11px] text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
                          {tx.category} · {inst.label}
                          {isExcluded ? ' · Excluded' : ''}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className={`font-mono-tabular text-sm font-bold ${
                          isExcluded
                            ? 'text-[#191B1A]/50 dark:text-[#F2EFE9]/50'
                            : isCredit
                              ? 'text-[#23533E] dark:text-[#6EB894]'
                              : 'text-[#191B1A] dark:text-[#F2EFE9]'
                        }`}
                      >
                        {isExcluded ? '' : isCredit ? '+' : '-'}
                        {formatCurrency(tx.amount, tx.currency)}
                      </div>
                      <div className="mt-0.5 font-mono-tabular text-[11px] text-[#191B1A]/50 dark:text-[#F2EFE9]/50">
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
