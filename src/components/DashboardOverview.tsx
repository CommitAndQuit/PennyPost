import React from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatCurrency } from '../lib/api';
import { formatSyncRecencyLabel } from '../lib/syncSchedule';
import { BudgetTargetCard } from './BudgetTargetCard';
import type { DashboardSummary, Transaction, UserProfile } from '../types';

interface DashboardOverviewProps {
  user: UserProfile;
  isSandboxMode: boolean;
  isGmailConnected: boolean;
  dailySyncDue: boolean;
  syncingGmail: boolean;
  selectedMonth: string;
  budgetMonthKey: string;
  budgetSummary: DashboardSummary | null;
  summary: DashboardSummary | null;
  recentTransactions: Transaction[];
  loading: boolean;
  onSelectTransaction: (tx: Transaction) => void;
  onViewAllTransactions: () => void;
  onOpenGmailSetup: () => void;
  onQuickSyncGmail: () => void;
  onRunDailyEmailSync: () => void;
  onAddManual: () => void;
  onSaveBudget: (params: {
    monthlyBudgetLimit: number | null;
    alertThresholdPct: number;
  }) => Promise<void>;
}

const CATEGORY_BAR_COLORS = [
  'bg-emerald-700 dark:bg-emerald-500',
  'bg-slate-700 dark:bg-slate-400',
  'bg-teal-600 dark:bg-teal-400',
  'bg-sky-700 dark:bg-sky-400',
  'bg-amber-600 dark:bg-amber-400',
  'bg-slate-500 dark:bg-slate-500',
];

export const DashboardOverview: React.FC<DashboardOverviewProps> = ({
  user,
  isSandboxMode,
  isGmailConnected,
  dailySyncDue,
  syncingGmail,
  selectedMonth,
  budgetMonthKey,
  budgetSummary,
  summary,
  recentTransactions,
  loading,
  onSelectTransaction,
  onViewAllTransactions,
  onOpenGmailSetup,
  onQuickSyncGmail,
  onRunDailyEmailSync,
  onAddManual,
  onSaveBudget,
}) => {
  if (loading && !summary) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="h-80 animate-pulse rounded-xl border border-slate-200 bg-white lg:col-span-7 dark:border-slate-800 dark:bg-slate-900" />
          <div className="h-80 animate-pulse rounded-xl border border-slate-200 bg-white lg:col-span-5 dark:border-slate-800 dark:bg-slate-900" />
        </div>
      </div>
    );
  }

  const totalDebit = summary?.totalDebit ?? 0;
  const totalCredit = summary?.totalCredit ?? 0;
  const netFlow = summary?.netFlow ?? 0;
  const txCount = summary?.transactionCount ?? 0;

  const lastSyncedLabel = formatSyncRecencyLabel(user.last_synced_at);

  return (
    <div className="space-y-6">
      {/* Compact Last Synced Bar */}
      <div className="flex flex-nowrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3.5 sm:px-5 sm:py-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-400">
            <ShieldCheck className="h-4 w-4 sm:h-5 sm:w-5" />
          </div>
          <p className="min-w-0 truncate text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200">
            {lastSyncedLabel}
          </p>
        </div>
        <div className="shrink-0">
          {isSandboxMode ? (
            <button
              type="button"
              onClick={onOpenGmailSetup}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 sm:px-4 py-2 text-xs font-medium text-white hover:bg-emerald-800 transition-colors whitespace-nowrap"
            >
              <span>Connect Gmail</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </button>
          ) : isGmailConnected ? (
            <button
              type="button"
              onClick={onQuickSyncGmail}
              disabled={syncingGmail}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 sm:px-4 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <span>{syncingGmail ? 'Syncing...' : 'Sync Gmail'}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </button>
          ) : (
            <button
              type="button"
              onClick={dailySyncDue ? onRunDailyEmailSync : onOpenGmailSetup}
              disabled={syncingGmail}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 sm:px-4 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <span>
                {syncingGmail
                  ? 'Syncing...'
                  : dailySyncDue
                    ? 'Sync Now'
                    : 'Sync Settings'}
              </span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </button>
          )}
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Monthly Spend
          </div>
          <div className="mt-1.5 sm:mt-2 font-mono-tabular text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            {formatCurrency(totalDebit)}
          </div>
          <div className="mt-1.5 sm:mt-2 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
            {(summary?.excludedCount ?? 0) > 0
              ? `Excludes ${formatCurrency(summary?.excludedBillPaymentsTotal ?? 0)} in card bill payments`
              : 'Debits across UPI, cards & bank'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Monthly Credits
          </div>
          <div className="mt-1.5 sm:mt-2 font-mono-tabular text-xl sm:text-2xl font-semibold tracking-tight text-emerald-700 dark:text-emerald-400">
            {formatCurrency(totalCredit)}
          </div>
          <div className="mt-1.5 sm:mt-2 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
            Refunds, transfers &amp; income
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Net Cashflow
          </div>
          <div
            className={`mt-1.5 sm:mt-2 font-mono-tabular text-xl sm:text-2xl font-semibold tracking-tight ${
              netFlow >= 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-red-700 dark:text-red-400'
            }`}
          >
            {netFlow >= 0 ? '+' : '-'}
            {formatCurrency(Math.abs(netFlow))}
          </div>
          <div className="mt-1.5 sm:mt-2 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
            {netFlow >= 0 ? 'Net surplus this month' : 'Net outflow this month'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Tracked Entries
          </div>
          <div className="mt-1.5 sm:mt-2 font-mono-tabular text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            {txCount}
          </div>
          <div className="mt-1.5 sm:mt-2 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
            {summary?.paymentModeBreakdown[0]
              ? `Top mode: ${summary.paymentModeBreakdown[0].mode}`
              : 'No spend entries yet'}
          </div>
        </div>
      </div>

      <BudgetTargetCard
        user={user}
        selectedMonth={selectedMonth}
        budgetMonthKey={budgetMonthKey}
        budgetSummary={budgetSummary}
        onSaveBudget={onSaveBudget}
      />

      {/* Main Analytics 2-Column Split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Daily Cashflow Bar Chart */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Daily Spend vs. Credits
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Aggregated by transaction timestamp in INR
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-slate-800 dark:bg-slate-300" />
                Debit
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-emerald-600 dark:bg-emerald-500" />
                Credit
              </span>
            </div>
          </div>

          <div className="mt-6 h-64 w-full">
            {summary && summary.dailyTrend.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={summary.dailyTrend}
                  margin={{ top: 4, right: 8, left: -12, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="rgba(148, 163, 184, 0.22)"
                  />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) =>
                      v >= 1000 ? `₹${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k` : `₹${v}`
                    }
                  />
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => [
                      formatCurrency(Number(value) || 0),
                      name === 'debit' ? 'Debit' : 'Credit',
                    ]}
                    contentStyle={{
                      borderRadius: '10px',
                      border: '1px solid #cbd5e1',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="debit" fill="#1e293b" radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="credit" fill="#059669" radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 text-center dark:border-slate-800">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  No daily spend data for this month
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Add a transaction or forward a bank alert to see your cashflow curve.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Category Breakdown */}
        <section className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Spend by Category
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Share of total monthly debits
            </p>

            {summary && summary.categoryBreakdown.length > 0 ? (
              <div className="mt-5 space-y-4">
                {summary.categoryBreakdown.slice(0, 6).map((item, idx) => (
                  <div key={item.category} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 text-sm">
                      <div className="min-w-0 truncate">
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {item.category}
                        </span>
                        <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                          {item.count} {item.count === 1 ? 'txn' : 'txns'} · {item.percentage}%
                        </span>
                      </div>
                      <span className="font-mono-tabular text-sm font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                        {formatCurrency(item.amount)}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full ${CATEGORY_BAR_COLORS[idx % CATEGORY_BAR_COLORS.length]}`}
                        style={{ width: `${Math.min(100, Math.max(4, item.percentage))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-6 text-sm text-slate-500 dark:text-slate-400">
                No expense categories recorded for this period yet.
              </div>
            )}
          </div>

          {/* Payment mode footer summary */}
          {summary && summary.paymentModeBreakdown.length > 0 && (
            <div className="mt-6 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Payment Mode Distribution
              </div>
              <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                {summary.paymentModeBreakdown.map((pm) => (
                  <span key={pm.mode} className="whitespace-nowrap">
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {pm.mode}
                    </span>{' '}
                    · <span className="font-mono-tabular">{formatCurrency(pm.amount)}</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Recent Transactions List */}
      <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4 dark:border-slate-800">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Recent Activity
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Click any entry to inspect parsed email context or edit details
            </p>
          </div>
          <button
            type="button"
            onClick={onViewAllTransactions}
            className="inline-flex min-h-[40px] items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300 whitespace-nowrap"
          >
            <span>View All</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {recentTransactions.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              No transactions recorded yet
            </p>
            <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
              Forward a bank alert email to your unique inbound alias or log your first expense manually.
            </p>
            <button
              type="button"
              onClick={onAddManual}
              className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 transition-colors"
            >
              <Plus className="h-4 w-4" />
              <span>Log First Entry</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {recentTransactions.slice(0, 6).map((tx) => {
              const isExcluded = Boolean(
                tx.exclude_from_totals || tx.category === 'Credit Card Payment'
              );
              const isCredit = tx.transaction_type === 'CREDIT';
              return (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => onSelectTransaction(tx)}
                  className="flex w-full items-center justify-between gap-4 px-6 py-3.5 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors"
                >
                  <div className="flex min-w-0 items-center gap-3.5">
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
                        {isExcluded ? ' · Excluded from totals' : ''}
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
        )}
      </section>
    </div>
  );
};
