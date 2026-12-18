import React, { useEffect, useState } from 'react';
import { ArrowLeft, ChevronDown, ChevronUp } from 'lucide-react';
import { fetchMonthCategoryGroups, formatCurrency } from '../lib/api';
import type { MajorGroupData, MonthCategoryGroupsResult } from '../lib/localDb';
import { formatMonthYearLabel, getCategoryVisual } from '../lib/txnTheme';
import type { Transaction } from '../types';
import { TransactionRow } from './TransactionRow';

type GroupFilterTab = 'spends' | 'income' | 'excluded' | 'all';

interface MonthCategoryViewProps {
  month: string;
  onBack: () => void;
  onOpenTransaction: (tx: Transaction) => void;
}

export const MonthCategoryView: React.FC<MonthCategoryViewProps> = ({
  month,
  onBack,
  onOpenTransaction,
}) => {
  const [breakdown, setBreakdown] = useState<MonthCategoryGroupsResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedTab, setSelectedTab] = useState<GroupFilterTab>('spends');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void fetchMonthCategoryGroups(month)
      .then((res) => {
        if (!cancelled) setBreakdown(res);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [month]);

  const spends = breakdown?.spends ?? {
    key: 'spends',
    label: 'Spends',
    total: 0,
    count: 0,
    subGroups: [],
  };
  const income = breakdown?.income ?? {
    key: 'income',
    label: 'Income',
    total: 0,
    count: 0,
    subGroups: [],
  };
  const excluded = breakdown?.excluded ?? {
    key: 'excluded',
    label: 'Excluded',
    total: 0,
    count: 0,
    subGroups: [],
  };

  const groupsToRender: MajorGroupData[] =
    selectedTab === 'spends'
      ? [spends]
      : selectedTab === 'income'
        ? [income]
        : selectedTab === 'excluded'
          ? [excluded]
          : [spends, income, excluded];

  const hasAnyData = groupsToRender.some((g) => g.subGroups.length > 0);

  return (
    <div className="bg-txn-gradient flex min-h-screen flex-col text-[#1A1A2E] dark:text-[#F5F5EE]">
      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col pt-3">
        {/* Top Bar */}
        <header className="flex items-center gap-2 px-3 py-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-black/5 dark:hover:bg-white/10"
          >
            <ArrowLeft className="h-6 w-6" />
          </button>
          <div>
            <h1 className="text-[22px] font-bold leading-tight">Category Breakdown</h1>
            <p className="text-[13px] font-medium text-[#888888] dark:text-[#A8A8A0]">
              {formatMonthYearLabel(month, 'long')}
            </p>
          </div>
        </header>

        {/* Hero Group Summary Cards */}
        <div className="grid grid-cols-3 gap-2 px-4 py-1">
          {[
            { tab: 'spends' as const, data: spends, accent: '#1A2332' },
            { tab: 'income' as const, data: income, accent: '#2E7D32' },
            { tab: 'excluded' as const, data: excluded, accent: '#00ACC1' },
          ].map(({ tab, data, accent }) => {
            const active = selectedTab === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setSelectedTab(tab)}
                style={{
                  borderColor: active ? accent : undefined,
                }}
                className={`flex flex-col items-center rounded-[16px] p-2.5 text-center transition-all ${
                  active
                    ? 'border-2 bg-white shadow-xs dark:bg-[#1E2430]'
                    : 'border border-white/60 bg-white/65 hover:bg-white/85 dark:border-white/15 dark:bg-[#1E2430]/65'
                }`}
              >
                <span className="text-[11px] font-semibold text-[#888888] dark:text-[#A8A8A0]">
                  {data.label}
                </span>
                <span className="mt-0.5 max-w-full truncate font-tabular text-[14px] font-bold">
                  {formatCurrency(data.total)}
                </span>
                <span className="text-[10px] text-[#888888] dark:text-[#A8A8A0]">
                  {data.count} txns
                </span>
              </button>
            );
          })}
        </div>

        {/* Filter Pills */}
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto px-4 py-2.5">
          {(
            [
              { id: 'spends', label: 'Spends' },
              { id: 'income', label: 'Income' },
              { id: 'excluded', label: 'Excluded' },
              { id: 'all', label: 'All Groups' },
            ] as const
          ).map((tab) => {
            const active = selectedTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedTab(tab.id)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition-colors ${
                  active
                    ? 'bg-[#1A2332] text-[#F5F5EE] dark:bg-[#2EC4B6] dark:text-[#1A2332]'
                    : 'border border-[#D8D8CE] bg-white/80 text-[#1A1A2E] hover:bg-white dark:border-[#2A2F3A] dark:bg-[#1E2430]/80 dark:text-[#F5F5EE]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* White Sheet */}
        <div className="txn-sheet mt-2 flex flex-1 flex-col bg-white px-5 pt-4 pb-10 md:mx-5 md:mb-6 md:rounded-[28px] dark:bg-[#1E2430]">
          {loading ? (
            <div className="space-y-3 py-2">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-16 animate-pulse rounded-[12px] bg-[#ECECE3]/70 dark:bg-[#2A2F3A]/60"
                />
              ))}
            </div>
          ) : !hasAnyData ? (
            <div className="flex flex-1 items-center justify-center p-8 text-center text-[14px] text-[#888888] dark:text-[#A8A8A0]">
              No transactions recorded for {selectedTab} this month.
            </div>
          ) : (
            <div className="space-y-4">
              {groupsToRender.map((majorGroup) => (
                <div key={majorGroup.key}>
                  {selectedTab === 'all' && (
                    <div className="flex items-center justify-between pt-3 pb-1.5">
                      <span className="text-[12px] font-bold uppercase tracking-wider text-[#888888] dark:text-[#A8A8A0]">
                        {majorGroup.label}
                      </span>
                      <span className="font-tabular text-[14px] font-bold">
                        {formatCurrency(majorGroup.total)}
                      </span>
                    </div>
                  )}

                  {majorGroup.subGroups.length === 0 ? (
                    <p className="py-3 text-[13px] text-[#888888] dark:text-[#A8A8A0]">
                      No {majorGroup.label.toLowerCase()} this month.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#D8D8CE] dark:divide-[#2A2F3A]">
                      {majorGroup.subGroups.map((sub) => {
                        const rowKey = `${majorGroup.key}_${sub.category}`;
                        const isExpanded = expandedKey === rowKey;
                        const visual = getCategoryVisual(sub.category);
                        const fraction =
                          majorGroup.total > 0
                            ? Math.min(1, Math.max(0, sub.total / majorGroup.total))
                            : 0;
                        const percent = Math.round(fraction * 100);

                        return (
                          <div key={rowKey} className="py-2">
                            <button
                              type="button"
                              onClick={() => setExpandedKey(isExpanded ? null : rowKey)}
                              className="flex w-full items-center gap-3 rounded-[12px] py-2 text-left transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
                            >
                              <div
                                className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[12px] text-[14px] font-bold"
                                style={{
                                  backgroundColor: visual.color,
                                  color: visual.onColor,
                                }}
                              >
                                {visual.badge}
                              </div>

                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate text-[15px] font-semibold">
                                    {visual.label}
                                  </span>
                                  <span className="shrink-0 font-tabular text-[15px] font-bold">
                                    {formatCurrency(sub.total)}
                                  </span>
                                </div>

                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#D8D8CE] dark:bg-[#2A2F3A]">
                                  <div
                                    className="h-full rounded-full transition-all"
                                    style={{
                                      width: `${Math.max(3, percent)}%`,
                                      backgroundColor: visual.color,
                                    }}
                                  />
                                </div>

                                <div className="flex items-center justify-between text-[12px] text-[#888888] dark:text-[#A8A8A0]">
                                  <span>
                                    {sub.count} {sub.count === 1 ? 'transaction' : 'transactions'}
                                  </span>
                                  <span className="font-tabular font-medium">{percent}%</span>
                                </div>
                              </div>

                              <span className="pl-1 text-[#888888] dark:text-[#A8A8A0]">
                                {isExpanded ? (
                                  <ChevronUp className="h-4 w-4" />
                                ) : (
                                  <ChevronDown className="h-4 w-4" />
                                )}
                              </span>
                            </button>

                            {isExpanded && sub.transactions.length > 0 && (
                              <div className="mt-1 mb-2 divide-y divide-[#D8D8CE]/70 pl-3 dark:divide-[#2A2F3A]/70">
                                {sub.transactions.map((tx) => (
                                  <TransactionRow
                                    key={tx.id}
                                    transaction={tx}
                                    onClick={() => onOpenTransaction(tx)}
                                  />
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
