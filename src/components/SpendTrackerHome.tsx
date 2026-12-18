import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Search,
  Settings,
  TrendingUp,
} from 'lucide-react';
import { motion } from 'motion/react';
import { formatCurrency } from '../lib/api';
import { evaluateMonthlyBudget } from '../lib/budget';
import {
  BRAND_COLORS,
  formatMonthYearLabel,
  getMethodVisual,
  getRecentMonthKeys,
} from '../lib/txnTheme';
import type {
  DashboardSummary,
  PaymentInstrumentSummary,
  Transaction,
  UserProfile,
} from '../types';
import { SpendDonut } from './SpendDonut';
import { TransactionRow } from './TransactionRow';

export type HomeTimeFilter = 'Today' | 'This Week' | 'This Month';

interface SpendTrackerHomeProps {
  user: UserProfile;
  month: string;
  onMonthChange: (month: string) => void;
  summary: DashboardSummary | null;
  monthlyTotals: Record<string, number>;
  transactions: Transaction[];
  timeFilter: HomeTimeFilter;
  onTimeFilterChange: (filter: HomeTimeFilter) => void;
  loading: boolean;
  syncing: boolean;
  darkMode: boolean;
  onOpenSettings: () => void;
  onOpenLedger: () => void;
  onOpenMethod: (instrument: PaymentInstrumentSummary) => void;
  onOpenMonthCategories: (month: string) => void;
  onOpenTrends: (month: string) => void;
  onOpenTransaction: (tx: Transaction) => void;
  onAddTransaction: (month: string) => void;
}

function getGreetingName(user: UserProfile): string {
  const raw = user.display_name?.trim() || user.email.split('@')[0] || 'there';
  return raw.split(/\s+/)[0];
}

function formatInstrumentSubtitle(inst: PaymentInstrumentSummary): string {
  const parts = [inst.bankName];
  if (inst.accountMask) parts.push(inst.accountMask);
  return parts.join(' ') || 'Unidentified';
}

export const SpendTrackerHome: React.FC<SpendTrackerHomeProps> = ({
  user,
  month,
  onMonthChange,
  summary,
  monthlyTotals,
  transactions,
  timeFilter,
  onTimeFilterChange,
  loading,
  syncing,
  darkMode,
  onOpenSettings,
  onOpenLedger,
  onOpenMethod,
  onOpenMonthCategories,
  onOpenTrends,
  onOpenTransaction,
  onAddTransaction,
}) => {
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const pagerRef = useRef<HTMLDivElement | null>(null);
  const [activeCardIndex, setActiveCardIndex] = useState(0);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);

  const instruments = useMemo(
    () => (summary?.instrumentBreakdown ?? []).filter((inst) => inst.amount > 0),
    [summary?.instrumentBreakdown]
  );

  const totalMethodSpend = useMemo(
    () => Math.max(1, instruments.reduce((acc, item) => acc + item.amount, 0)),
    [instruments]
  );

  const monthKeys = useMemo(() => getRecentMonthKeys(24), []);
  const activeMonthIndex = useMemo(() => {
    const idx = monthKeys.indexOf(month);
    return idx >= 0 ? idx : monthKeys.length - 1;
  }, [monthKeys, month]);

  const pageCount = instruments.length + 1;

  // Keep month pager aligned when selected month changes externally
  useEffect(() => {
    const el = pagerRef.current;
    if (!el || el.clientWidth === 0) return;
    const targetLeft = activeMonthIndex * el.clientWidth;
    if (Math.abs(el.scrollLeft - targetLeft) > 8) {
      el.scrollTo({ left: targetLeft, behavior: 'auto' });
    }
  }, [activeMonthIndex]);

  const handleCarouselScroll = () => {
    const el = carouselRef.current;
    if (!el) return;
    const firstChild = el.firstElementChild as HTMLElement | null;
    const step = (firstChild?.offsetWidth ?? 320) + 12;
    const idx = Math.round(el.scrollLeft / step);
    setActiveCardIndex(Math.min(pageCount - 1, Math.max(0, idx)));
  };

  const scrollCarouselTo = (index: number) => {
    const el = carouselRef.current;
    if (!el) return;
    const firstChild = el.firstElementChild as HTMLElement | null;
    const step = (firstChild?.offsetWidth ?? 320) + 12;
    el.scrollTo({ left: index * step, behavior: 'smooth' });
  };

  const handlePagerScrollEnd = () => {
    const el = pagerRef.current;
    if (!el || el.clientWidth === 0) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    const nextMonth = monthKeys[Math.min(monthKeys.length - 1, Math.max(0, idx))];
    if (nextMonth && nextMonth !== month) {
      onMonthChange(nextMonth);
    }
  };

  const stepMonth = (delta: number) => {
    const nextIdx = Math.min(monthKeys.length - 1, Math.max(0, activeMonthIndex + delta));
    const nextMonth = monthKeys[nextIdx];
    if (nextMonth) {
      onMonthChange(nextMonth);
      const el = pagerRef.current;
      if (el) {
        el.scrollTo({ left: nextIdx * el.clientWidth, behavior: 'smooth' });
      }
    }
  };

  const filteredTransactions = useMemo(() => {
    const now = new Date();
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);

    return transactions.filter((tx) => {
      if (timeFilter === 'Today') {
        return tx.transaction_date.slice(0, 10) === todayKey;
      }
      if (timeFilter === 'This Week') {
        const txDate = new Date(tx.transaction_date);
        return !Number.isNaN(txDate.getTime()) && txDate >= weekStart;
      }
      return true;
    });
  }, [transactions, timeFilter]);

  const greetingName = getGreetingName(user);

  return (
    <div className="bg-txn-gradient flex min-h-screen flex-col text-[#1A1A2E] dark:text-[#F5F5EE]">
      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col pt-4 sm:pt-6">
        {/* Header */}
        <header className="flex items-start justify-between px-5 pb-6">
          <div className="min-w-0">
            <h1 className="text-[36px] sm:text-[40px] font-bold leading-[1.12] tracking-tight text-[#1A1A2E] dark:text-[#F5F5EE]">
              Hi
              <br />
              {greetingName}
            </h1>
            <p className="mt-1 text-[12px] font-medium text-[#888888] dark:text-[#A8A8A0]">
              Your spending by payment method
            </p>
          </div>

          <div className="flex items-center gap-1.5 pt-1">
            {syncing && (
              <span
                aria-label="Syncing"
                className="flex h-10 w-10 items-center justify-center rounded-full text-[#1A1A2E]/70 dark:text-[#F5F5EE]/70"
              >
                <RefreshCw className="h-4 w-4 animate-spin" />
              </span>
            )}
            <button
              type="button"
              onClick={onOpenLedger}
              aria-label="Search full ledger"
              title="Search & Export Ledger"
              className="flex h-10 w-10 items-center justify-center rounded-full text-[#1A1A2E] transition-colors hover:bg-black/5 dark:text-[#F5F5EE] dark:hover:bg-white/10"
            >
              <Search className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Settings"
              title="Settings"
              className="flex h-10 w-10 items-center justify-center rounded-full text-[#1A1A2E] transition-colors hover:bg-black/5 dark:text-[#F5F5EE] dark:hover:bg-white/10"
            >
              <Settings className="h-6 w-6" />
            </button>
          </div>
        </header>

        {/* Payment Method Carousel */}
        <section aria-label="Spending by payment method" className="space-y-3">
          <div
            ref={carouselRef}
            onScroll={handleCarouselScroll}
            className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto px-5"
          >
            {instruments.map((inst) => {
              const v = getMethodVisual(inst.paymentMode);
              const share = inst.amount / totalMethodSpend;
              return (
                <motion.button
                  key={inst.instrumentKey}
                  layoutId={`method-card-${inst.instrumentKey}`}
                  type="button"
                  onClick={() => onOpenMethod(inst)}
                  style={{ backgroundColor: v.bg, color: v.fg }}
                  className="flex h-[200px] w-[calc(100vw-40px)] max-w-[420px] md:w-[340px] shrink-0 snap-center items-center justify-between gap-3 rounded-[24px] p-5 text-left shadow-sm transition-transform active:scale-[0.985]"
                >
                  <div className="flex h-full min-w-0 flex-1 flex-col justify-between">
                    <div className="min-w-0">
                      <div className="truncate text-[22px] font-bold leading-tight">
                        {v.label}
                      </div>
                      <div
                        className="mt-0.5 truncate text-[13px] font-medium"
                        style={{ opacity: 0.85 }}
                      >
                        {formatInstrumentSubtitle(inst)}
                      </div>
                      <div className="mt-0.5 text-[12px]" style={{ opacity: 0.7 }}>
                        {inst.count} transaction{inst.count === 1 ? '' : 's'}
                      </div>
                      {inst.creditAmount > 0 && (
                        <div className="mt-0.5 truncate text-[11px]" style={{ opacity: 0.65 }}>
                          +{formatCurrency(inst.creditAmount)} credited
                        </div>
                      )}
                    </div>

                    <div>
                      <div className="font-tabular text-[26px] font-bold leading-tight">
                        {formatCurrency(inst.amount)}
                      </div>
                      <div className="text-[12px]" style={{ opacity: 0.7 }}>
                        this month
                      </div>
                    </div>
                  </div>

                  <SpendDonut
                    fraction={share}
                    size={116}
                    color={v.fg}
                    trackColor={`${v.fg}33`}
                    label={`${Math.round(share * 100)}% of total spend`}
                  />
                </motion.button>
              );
            })}

            {/* Final Card: Add Manual Entry */}
            <button
              type="button"
              onClick={() => onAddTransaction(month)}
              style={{ backgroundColor: BRAND_COLORS.navy, color: BRAND_COLORS.cream }}
              className="flex h-[200px] w-[calc(100vw-40px)] max-w-[420px] md:w-[320px] shrink-0 snap-center flex-col items-center justify-center gap-1.5 rounded-[24px] p-5 text-center shadow-sm transition-transform active:scale-[0.985]"
            >
              <span className="text-[18px] font-bold">+ Record Payment Entry</span>
              <span className="text-[12px] opacity-70">
                Add manual transaction for this month
              </span>
            </button>
          </div>

          {/* Pagination Dots */}
          <div className="flex items-center justify-center gap-1.5">
            {Array.from({ length: pageCount }, (_, i) => {
              const active = i === activeCardIndex;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => scrollCarouselTo(i)}
                  aria-label={`Card ${i + 1}`}
                  className={`rounded-full transition-all ${
                    active
                      ? 'h-[9px] w-[9px] bg-[#C8E63C]'
                      : 'h-[7px] w-[7px] bg-[#D8D8CE] dark:bg-[#2A2F3A]'
                  }`}
                />
              );
            })}
          </div>
        </section>

        {/* Swipeable Month Spend & Budget Pager */}
        <section aria-label="Monthly spend overview" className="relative mt-6">
          <div className="hidden md:flex items-center justify-between px-5 mb-2">
            <button
              type="button"
              onClick={() => stepMonth(-1)}
              disabled={activeMonthIndex <= 0}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold text-[#1A1A2E]/75 hover:bg-black/5 disabled:opacity-30 dark:text-[#F5F5EE]/75 dark:hover:bg-white/10"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>Previous month</span>
            </button>
            <span className="text-[11px] font-semibold text-[#888888] dark:text-[#A8A8A0]">
              Tap card for category breakdown
            </span>
            <button
              type="button"
              onClick={() => stepMonth(1)}
              disabled={activeMonthIndex >= monthKeys.length - 1}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold text-[#1A1A2E]/75 hover:bg-black/5 disabled:opacity-30 dark:text-[#F5F5EE]/75 dark:hover:bg-white/10"
            >
              <span>Next month</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div
            ref={pagerRef}
            onScroll={() => {
              // Debounced settle check via RAF-friendly timeout stored on element
              const el = pagerRef.current as (HTMLDivElement & { _t?: number }) | null;
              if (!el) return;
              window.clearTimeout(el._t);
              el._t = window.setTimeout(handlePagerScrollEnd, 110);
            }}
            className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto"
          >
            {monthKeys.map((mKey) => {
              const label = formatMonthYearLabel(mKey, 'long');
              const monthTotal =
                mKey === month && summary ? summary.totalDebit : monthlyTotals[mKey] ?? 0;
              const targetBudget =
                user.monthly_budget_limit && user.monthly_budget_limit > 0
                  ? user.monthly_budget_limit
                  : null;
              const evaluation = targetBudget
                ? evaluateMonthlyBudget({
                    spent: monthTotal,
                    target: targetBudget,
                    alertThresholdPct: user.budget_alert_threshold_pct,
                    monthKey: mKey,
                  })
                : null;

              const isOverBudget = Boolean(evaluation?.isExceeded);
              const pieColor = isOverBudget
                ? darkMode
                  ? '#F87171'
                  : '#DC2626'
                : darkMode
                  ? '#F5F5EE'
                  : '#1A1A2E';
              const trackColor = isOverBudget
                ? 'rgba(220,38,38,0.2)'
                : darkMode
                  ? 'rgba(245,245,238,0.16)'
                  : 'rgba(26,26,46,0.15)';

              return (
                <div key={mKey} className="w-full shrink-0 snap-center px-5">
                  <button
                    type="button"
                    onClick={() => onOpenMonthCategories(mKey)}
                    className="glass-card w-full rounded-[24px] p-5 text-left transition-transform active:scale-[0.99]"
                  >
                    {evaluation && evaluation.hasBudget ? (
                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="text-[14px] font-medium text-[#888888] dark:text-[#A8A8A0]">
                            {label}
                          </div>
                          <div className="font-tabular text-[28px] font-bold leading-tight text-[#1A1A2E] dark:text-[#F5F5EE]">
                            {formatCurrency(monthTotal)}
                          </div>
                          <div
                            className={`pt-1 text-[13px] font-bold ${
                              isOverBudget
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-[#1A1A2E] dark:text-[#F5F5EE]'
                            }`}
                          >
                            {isOverBudget
                              ? `Crossed budget by ${formatCurrency(evaluation.overage)}`
                              : `${formatCurrency(evaluation.remaining)} remaining`}
                          </div>
                          <div className="text-[12px] text-[#888888] dark:text-[#A8A8A0]">
                            Target: {formatCurrency(evaluation.target)}
                          </div>
                        </div>

                        <SpendDonut
                          fraction={monthTotal / evaluation.target}
                          size={104}
                          color={pieColor}
                          trackColor={trackColor}
                          budgetMode
                          isOverBudget={isOverBudget}
                        />
                      </div>
                    ) : (
                      <div className="flex flex-col items-center justify-center gap-1.5 py-2 text-center">
                        <div className="text-[14px] font-medium text-[#888888] dark:text-[#A8A8A0]">
                          {label}
                        </div>
                        <div className="font-tabular text-[36px] sm:text-[40px] font-bold leading-tight text-[#1A1A2E] dark:text-[#F5F5EE]">
                          {formatCurrency(monthTotal)}
                        </div>
                      </div>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* White Bottom Sheet with Recent Transactions */}
        <section
          aria-label="Recent transactions"
          className="txn-sheet mt-6 flex flex-1 flex-col bg-white px-5 pt-5 pb-28 shadow-[0_-4px_24px_rgba(26,35,50,0.04)] md:mx-5 md:mb-6 md:rounded-[28px] md:pb-12 dark:bg-[#1E2430]"
        >
          <div className="relative mb-2 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onOpenLedger}
              className="text-[13px] font-semibold text-[#888888] hover:text-[#1A1A2E] dark:text-[#A8A8A0] dark:hover:text-[#F5F5EE]"
            >
              View all ({transactions.length}) →
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setFilterMenuOpen((o) => !o)}
                aria-expanded={filterMenuOpen}
                className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[14px] font-semibold text-[#1A1A2E] hover:bg-black/5 dark:text-[#F5F5EE] dark:hover:bg-white/10"
              >
                <span>{timeFilter}</span>
                <ChevronDown className="h-4 w-4" />
              </button>

              {filterMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-20"
                    onClick={() => setFilterMenuOpen(false)}
                  />
                  <div className="absolute right-0 top-full z-30 mt-1 w-40 overflow-hidden rounded-[16px] border border-[#D8D8CE] bg-white py-1 shadow-lg dark:border-[#2A2F3A] dark:bg-[#1E2430]">
                    {(['Today', 'This Week', 'This Month'] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => {
                          onTimeFilterChange(opt);
                          setFilterMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between px-4 py-2.5 text-left text-[13px] font-medium transition-colors hover:bg-[#F5F5EE] dark:hover:bg-[#2A2F3A] ${
                          timeFilter === opt
                            ? 'font-bold text-[#1A2332] dark:text-[#C8E63C]'
                            : 'text-[#1A1A2E] dark:text-[#F5F5EE]'
                        }`}
                      >
                        <span>{opt}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>

          {loading && filteredTransactions.length === 0 ? (
            <div className="space-y-3 py-3">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-14 animate-pulse rounded-[12px] bg-[#ECECE3]/70 dark:bg-[#2A2F3A]/60"
                />
              ))}
            </div>
          ) : filteredTransactions.length === 0 ? (
            <div className="py-6 text-[14px] text-[#888888] dark:text-[#A8A8A0]">
              No spends in this period.
            </div>
          ) : (
            <div className="divide-y divide-[#D8D8CE] dark:divide-[#2A2F3A]">
              {filteredTransactions.slice(0, 100).map((tx) => (
                <TransactionRow
                  key={tx.id}
                  transaction={tx}
                  onClick={() => onOpenTransaction(tx)}
                />
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Trends Floating Action Button */}
      <button
        type="button"
        onClick={() => onOpenTrends(month)}
        aria-label="Trends"
        title="Spend Trends"
        style={{ backgroundColor: BRAND_COLORS.navy, color: BRAND_COLORS.cream }}
        className="fixed bottom-6 right-5 z-30 flex h-14 w-14 items-center justify-center rounded-full shadow-lg transition-transform hover:scale-105 active:scale-95 sm:bottom-8 sm:right-8"
      >
        <TrendingUp className="h-6 w-6" />
      </button>
    </div>
  );
};
