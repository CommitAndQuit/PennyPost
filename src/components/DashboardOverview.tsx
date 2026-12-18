import React from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CreditCard,
  Landmark,
  Plus,
  Smartphone,
  Wallet,
} from 'lucide-react';
import { formatCurrency } from '../lib/api';
import { resolveTransactionInstrument } from '../lib/paymentInstrument';
import type {
  DashboardSummary,
  PaymentInstrumentSummary,
  PaymentMode,
  Transaction,
} from '../types';

interface DashboardOverviewProps {
  selectedMonth: string;
  summary: DashboardSummary | null;
  instrumentFilter: string;
  onInstrumentFilterChange: (instrumentKey: string) => void;
  recentTransactions: Transaction[];
  loading: boolean;
  onSelectTransaction: (tx: Transaction) => void;
  onViewAllTransactions: () => void;
  onAddManual: () => void;
}

const CATEGORY_BAR_COLORS = [
  'bg-[#23533E] dark:bg-[#529A77]',
  'bg-[#191B1A] dark:bg-[#D4D0C8]',
  'bg-[#3A7559] dark:bg-[#6EB894]',
  'bg-[#525654] dark:bg-[#9CA09D]',
  'bg-[#B45309] dark:bg-amber-400',
  'bg-[#7C807D] dark:bg-[#6B706D]',
];

function formatSelectedPeriodLabel(month: string): string {
  if (month === 'ALL') return 'all months';
  if (/^\d{4}-\d{2}$/.test(month)) {
    const [year, mon] = month.split('-');
    const date = new Date(Date.UTC(Number(year), Number(mon) - 1, 1));
    return date.toLocaleString('en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }
  return month;
}

function getInstrumentIcon(mode: PaymentMode) {
  if (mode === 'Credit Card' || mode === 'Debit Card') {
    return <CreditCard className="h-4 w-4" />;
  }
  if (mode === 'UPI') {
    return <Smartphone className="h-4 w-4" />;
  }
  if (mode === 'NetBanking') {
    return <Landmark className="h-4 w-4" />;
  }
  return <Wallet className="h-4 w-4" />;
}

export const DashboardOverview: React.FC<DashboardOverviewProps> = ({
  selectedMonth,
  summary,
  instrumentFilter,
  onInstrumentFilterChange,
  recentTransactions,
  loading,
  onSelectTransaction,
  onViewAllTransactions,
  onAddManual,
}) => {
  if (loading && !summary) {
    return (
      <div className="space-y-6">
        <div className="h-32 animate-pulse rounded-[6px] border border-[#191B1A]/12 bg-white dark:border-white/10 dark:bg-[#1B1E1C]" />
        <div className="h-80 animate-pulse rounded-[6px] border border-[#191B1A]/12 bg-white dark:border-white/10 dark:bg-[#1B1E1C]" />
      </div>
    );
  }

  const totalDebit = summary?.totalDebit ?? 0;
  const totalCredit = summary?.totalCredit ?? 0;
  const netFlow = summary?.netFlow ?? 0;
  const txCount = summary?.transactionCount ?? 0;
  const instrumentBreakdown: PaymentInstrumentSummary[] = summary?.instrumentBreakdown ?? [];
  const activeInstrument =
    instrumentFilter !== 'ALL'
      ? instrumentBreakdown.find((item) => item.instrumentKey === instrumentFilter) ?? null
      : null;

  const periodLabel = formatSelectedPeriodLabel(selectedMonth);

  return (
    <div className="space-y-6">
      {/* Editorial Stat Triptych */}
      <section
        aria-label="Monthly statement totals"
        className="grid w-full grid-cols-1 divide-y divide-[#191B1A]/12 rounded-[6px] border border-[#191B1A]/12 bg-white shadow-[0_4px_16px_rgba(0,0,0,0.02)] md:grid-cols-3 md:divide-x md:divide-y-0 dark:divide-white/10 dark:border-white/10 dark:bg-[#1B1E1C]"
      >
        <div className="min-w-0 flex flex-col justify-between px-4 py-4 sm:px-6 sm:py-5 xl:px-8 xl:py-6">
          <span className="label-tag text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
            Monthly Spends
          </span>
          <div className="mt-2 font-mono-tabular text-2xl sm:text-3xl lg:text-2xl xl:text-4xl font-bold tracking-tight text-[#191B1A] dark:text-[#F2EFE9] break-words">
            {formatCurrency(totalDebit)}
          </div>
          <span className="label-tag mt-2 text-[#191B1A]/50 dark:text-[#F2EFE9]/50">
            Total Outgoing ({txCount} {txCount === 1 ? 'Txn' : 'Txns'})
          </span>
        </div>

        <div className="min-w-0 flex flex-col justify-between px-4 py-4 sm:px-6 sm:py-5 xl:px-8 xl:py-6">
          <span className="label-tag text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
            Monthly Credits
          </span>
          <div className="mt-2 font-mono-tabular text-2xl sm:text-3xl lg:text-2xl xl:text-4xl font-bold tracking-tight text-[#23533E] dark:text-[#6EB894] break-words">
            {formatCurrency(totalCredit)}
          </div>
          <span className="label-tag mt-2 text-[#23533E] dark:text-[#6EB894]">
            Inbound Verified
          </span>
        </div>

        <div className="min-w-0 flex flex-col justify-between px-4 py-4 sm:px-6 sm:py-5 xl:px-8 xl:py-6">
          <span className="label-tag text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
            Net Cashflow
          </span>
          <div
            className={`mt-2 font-mono-tabular text-2xl sm:text-3xl lg:text-2xl xl:text-4xl font-bold tracking-tight break-words ${
              netFlow >= 0
                ? 'text-[#23533E] dark:text-[#6EB894]'
                : 'text-red-700 dark:text-red-400'
            }`}
          >
            {netFlow >= 0 ? '+' : '-'}
            {formatCurrency(Math.abs(netFlow))}
          </div>
          <span className="label-tag mt-2 text-[#191B1A]/50 dark:text-[#F2EFE9]/50">
            {netFlow >= 0 ? 'Operating Surplus' : 'Operating Deficit'}
          </span>
        </div>
      </section>

      {/* Category Breakdown */}
      <section className="min-w-0 flex flex-col justify-between rounded-[6px] border border-[#191B1A]/12 bg-white p-4 sm:p-6 dark:border-white/10 dark:bg-[#1B1E1C]">
          <div>
            <div className="border-b border-[#191B1A]/8 pb-3.5 dark:border-white/8">
              <h3 className="text-xl sm:text-2xl font-bold tracking-tight text-[#191B1A] dark:text-[#F2EFE9]">
                Spend by Category
              </h3>
              <p className="label-tag mt-0.5 text-[10px] text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
                {activeInstrument
                  ? `Category mix on ${activeInstrument.label}`
                  : 'Share of total monthly debits'}
              </p>
            </div>

            {summary && summary.categoryBreakdown.length > 0 ? (
              <div className="mt-5 space-y-4">
                {summary.categoryBreakdown.slice(0, 6).map((item, idx) => (
                  <div key={item.category} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="min-w-0 truncate">
                        <span className="text-base font-bold text-[#191B1A] dark:text-[#F2EFE9]">
                          {item.category}
                        </span>
                        <span className="ml-2 font-mono-tabular text-[11px] text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
                          ({item.count} {item.count === 1 ? 'txn' : 'txns'} · {item.percentage}%)
                        </span>
                      </div>
                      <span className="font-mono-tabular text-xs font-bold text-[#191B1A] dark:text-[#F2EFE9] shrink-0">
                        {formatCurrency(item.amount)}
                      </span>
                    </div>
                    <div className="h-1 w-full overflow-hidden rounded-[2px] bg-[#191B1A]/8 dark:bg-white/10">
                      <div
                        className={`h-full rounded-[2px] ${CATEGORY_BAR_COLORS[idx % CATEGORY_BAR_COLORS.length]}`}
                        style={{ width: `${Math.min(100, Math.max(4, item.percentage))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-6 text-sm italic text-[#191B1A]/60 dark:text-[#F2EFE9]/60">
                No expense categories recorded for this selection yet.
              </div>
            )}
          </div>

          {summary && summary.paymentModeBreakdown.length > 0 && (
            <div className="mt-6 border-t border-[#191B1A]/8 pt-4 dark:border-white/8">
              <div className="label-tag text-[10px] text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
                Payment Mode Distribution
              </div>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 font-mono-tabular text-xs text-[#191B1A]/80 dark:text-[#F2EFE9]/80">
                {summary.paymentModeBreakdown.map((pm) => (
                  <span key={pm.mode} className="whitespace-nowrap">
                    <strong className="text-[#191B1A] dark:text-[#F2EFE9]">{pm.mode}:</strong>{' '}
                    {formatCurrency(pm.amount)}
                  </span>
                ))}
              </div>
            </div>
          )}
      </section>

      {/* Per-Card & Per-UPI Account Breakdown */}
      <section className="space-y-3.5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:justify-between">
          <div>
            <h3 className="text-xl sm:text-2xl font-bold tracking-tight text-[#191B1A] dark:text-[#F2EFE9]">
              Spend by Card &amp; UPI Account
            </h3>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {instrumentFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => onInstrumentFilterChange('ALL')}
                className="inline-flex min-h-[34px] items-center rounded-[3px] border border-[#191B1A]/20 bg-white px-3 font-mono-tabular text-xs font-bold text-[#191B1A] hover:bg-[#FAF8F5] dark:border-white/15 dark:bg-[#1B1E1C] dark:text-[#F2EFE9]"
              >
                Show All Instruments
              </button>
            )}
            <button
              type="button"
              onClick={onViewAllTransactions}
              className="inline-flex min-h-[34px] items-center gap-1 font-mono-tabular text-xs font-bold text-[#23533E] hover:underline dark:text-[#6EB894] whitespace-nowrap"
            >
              <span>Inspect in Ledger →</span>
            </button>
          </div>
        </div>

        {instrumentBreakdown.length === 0 ? (
          <div className="rounded-[4px] border border-dashed border-[#191B1A]/15 bg-white px-5 py-8 text-center text-sm italic text-[#191B1A]/60 dark:border-white/15 dark:bg-[#1B1E1C] dark:text-[#F2EFE9]/60">
            No card or UPI account activity recorded for {periodLabel} yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
            {instrumentBreakdown.map((inst) => {
              const selected = instrumentFilter === inst.instrumentKey;
              return (
                <button
                  key={inst.instrumentKey}
                  type="button"
                  onClick={() =>
                    onInstrumentFilterChange(selected ? 'ALL' : inst.instrumentKey)
                  }
                  aria-pressed={selected}
                  className={`flex flex-col justify-between gap-3 rounded-[4px] border p-4 text-left transition-colors ${
                    selected
                      ? 'border-[#23533E] bg-[#E8F0EA]/70 dark:border-[#6EB894] dark:bg-[#23533E]/25'
                      : 'border-[#191B1A]/12 bg-white hover:bg-[#FAF8F5] dark:border-white/10 dark:bg-[#1B1E1C] dark:hover:bg-[#222624]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border ${
                          selected
                            ? 'border-[#23533E] bg-[#23533E] text-white dark:border-[#6EB894] dark:bg-[#6EB894] dark:text-[#111312]'
                            : 'border-[#191B1A]/15 bg-[#FAF8F5] text-[#191B1A] dark:border-white/15 dark:bg-[#161918] dark:text-[#F2EFE9]'
                        }`}
                      >
                        {getInstrumentIcon(inst.paymentMode)}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-base font-bold text-[#191B1A] dark:text-[#F2EFE9]">
                          {inst.bankName}
                          {inst.accountMask ? ` ${inst.accountMask}` : ''}
                        </div>
                        <div className="label-tag truncate text-[10px] text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
                          {inst.paymentMode} · {inst.count}{' '}
                          {inst.count === 1 ? 'spend' : 'spends'}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono-tabular text-sm font-bold text-[#191B1A] dark:text-[#F2EFE9]">
                        {formatCurrency(inst.amount)}
                      </div>
                      <div className="font-mono-tabular text-[11px] text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
                        {inst.percentage}%
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="h-1 w-full overflow-hidden rounded-[2px] bg-[#191B1A]/8 dark:bg-white/10">
                      <div
                        className="h-full rounded-[2px] bg-[#23533E] dark:bg-[#529A77]"
                        style={{
                          width: `${inst.amount > 0 ? Math.min(100, Math.max(4, inst.percentage)) : 0}%`,
                        }}
                      />
                    </div>
                    {inst.creditAmount > 0 && (
                      <div className="font-mono-tabular text-[11px] font-bold text-[#23533E] dark:text-[#6EB894]">
                        +{formatCurrency(inst.creditAmount)} credited ({inst.creditCount}{' '}
                        {inst.creditCount === 1 ? 'entry' : 'entries'})
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Recent Activity List */}
      <section className="rounded-[6px] border border-[#191B1A]/12 bg-white dark:border-white/10 dark:bg-[#1B1E1C]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#191B1A]/12 px-4 py-3.5 sm:px-6 sm:py-4 dark:border-white/10">
          <div className="min-w-0">
            <h3 className="text-xl sm:text-2xl font-bold tracking-tight text-[#191B1A] dark:text-[#F2EFE9]">
              Recent Activity
            </h3>
            <p className="label-tag text-[10px] text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
              {activeInstrument
                ? `Filtered to ${activeInstrument.label} · Click entry to inspect`
                : 'Click any entry to inspect parsed email context or edit details'}
            </p>
          </div>
          <button
            type="button"
            onClick={onViewAllTransactions}
            className="inline-flex min-h-[40px] sm:min-h-[36px] items-center font-mono-tabular text-xs font-bold text-[#23533E] hover:underline dark:text-[#6EB894] whitespace-nowrap"
          >
            <span>View All →</span>
          </button>
        </div>

        {recentTransactions.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <p className="text-base font-bold text-[#191B1A] dark:text-[#F2EFE9]">
              {instrumentFilter !== 'ALL'
                ? 'No transactions for this card or UPI account'
                : 'No transactions recorded yet'}
            </p>
            <p className="mt-1 max-w-sm text-sm italic text-[#191B1A]/60 dark:text-[#F2EFE9]/60">
              {instrumentFilter !== 'ALL'
                ? 'Clear the instrument filter or choose another month to review spends.'
                : 'Pull down to sync your inbox or log your first expense manually.'}
            </p>
            {instrumentFilter !== 'ALL' ? (
              <button
                type="button"
                onClick={() => onInstrumentFilterChange('ALL')}
                className="mt-4 inline-flex min-h-[44px] sm:min-h-[40px] items-center gap-2 rounded-[4px] border border-[#191B1A] bg-white px-4 py-2 font-mono-tabular text-xs font-bold text-[#191B1A] hover:bg-[#FAF8F5] dark:border-white/20 dark:bg-[#161918] dark:text-[#F2EFE9]"
              >
                Show All Cards &amp; UPI
              </button>
            ) : (
              <button
                type="button"
                onClick={onAddManual}
                className="mt-4 inline-flex min-h-[44px] sm:min-h-[42px] items-center gap-2 rounded-[4px] bg-[#23533E] px-4 py-2 font-mono-tabular text-xs font-bold text-white hover:bg-[#1A3E2E] transition-colors"
              >
                <Plus className="h-4 w-4" />
                <span>Log First Entry</span>
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#191B1A]/8 dark:divide-white/8">
            {recentTransactions.slice(0, 6).map((tx) => {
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
                  className="flex min-h-[60px] w-full items-center justify-between gap-3 px-4 py-3.5 sm:px-6 text-left hover:bg-[#FCFAF7] dark:hover:bg-white/[0.03] transition-colors"
                >
                  <div className="flex min-w-0 items-center gap-3.5">
                    <div
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border ${
                        isExcluded
                          ? 'border-[#191B1A]/15 text-[#191B1A]/50 dark:border-white/15 dark:text-[#F2EFE9]/50'
                          : isCredit
                            ? 'border-[#23533E]/30 bg-[#E8F0EA] text-[#23533E] dark:border-[#6EB894]/30 dark:bg-[#23533E]/30 dark:text-[#6EB894]'
                            : 'border-[#191B1A]/15 text-[#191B1A] dark:border-white/15 dark:text-[#F2EFE9]'
                      }`}
                    >
                      {isCredit ? (
                        <ArrowDownLeft className="h-3.5 w-3.5" />
                      ) : (
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-base font-bold text-[#191B1A] dark:text-[#F2EFE9]">
                        {tx.merchant}
                      </div>
                      <div className="label-tag mt-0.5 truncate text-[10px] text-[#191B1A]/55 dark:text-[#F2EFE9]/55">
                        {tx.category} · {inst.label}
                        {isExcluded ? ' · Excluded from totals' : ''}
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
                    <div className="label-tag mt-0.5 text-[10px] text-[#191B1A]/50 dark:text-[#F2EFE9]/50">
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
        )}
      </section>
    </div>
  );
};
