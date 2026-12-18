import React, { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { fetchMultiMonthTrends, formatCurrency } from '../lib/api';
import type { MonthSpendPoint } from '../lib/localDb';
import { formatMonthYearLabel } from '../lib/txnTheme';

interface SpendTrendsViewProps {
  month: string;
  onSelectMonth?: (month: string) => void;
  onBack: () => void;
}

export const SpendTrendsView: React.FC<SpendTrendsViewProps> = ({
  month,
  onSelectMonth,
  onBack,
}) => {
  const [series, setSeries] = useState<MonthSpendPoint[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void fetchMultiMonthTrends(month, 6)
      .then((points) => {
        if (!cancelled) setSeries(points);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [month]);

  const selectedPoint = series.find((p) => p.month === month);
  const selectedAmount = selectedPoint?.totalDebit ?? 0;
  const avgAmount =
    series.length > 0
      ? Math.round(series.reduce((sum, p) => sum + p.totalDebit, 0) / series.length)
      : 0;
  const maxAmount = series.reduce((max, p) => Math.max(max, p.totalDebit), 0);

  const reversedSeries = [...series].reverse();

  return (
    <div className="bg-txn-gradient flex min-h-screen flex-col text-[#1A1A2E] dark:text-[#F5F5EE]">
      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col pt-3">
        {/* Header */}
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
            <h1 className="text-[22px] font-bold leading-tight">Spend Trends</h1>
            <p className="text-[12px] font-medium text-[#888888] dark:text-[#A8A8A0]">
              6-month comparison
            </p>
          </div>
        </header>

        {/* Frosted-Glass Summary Hero */}
        <div className="px-5 py-2">
          <div className="glass-card flex flex-col items-center justify-center gap-1 rounded-[20px] p-5 text-center">
            <span className="text-[13px] font-medium text-[#888888] dark:text-[#A8A8A0]">
              {formatMonthYearLabel(month, 'long')}
            </span>
            <span className="font-tabular text-[32px] font-bold leading-tight">
              {formatCurrency(selectedAmount)}
            </span>
            <span className="text-[12px] text-[#888888] dark:text-[#A8A8A0]">
              6-month average: {formatCurrency(avgAmount)}
            </span>
          </div>
        </div>

        {/* White Sheet */}
        <div className="txn-sheet mt-3 flex flex-1 flex-col bg-white px-5 pt-5 pb-10 md:mx-5 md:mb-6 md:rounded-[28px] dark:bg-[#1E2430]">
          <h2 className="text-[16px] font-bold">Monthly Spend Trend</h2>

          <div className="mt-3.5 h-[220px] rounded-[16px] bg-[#D8D8CE]/30 px-2.5 py-3.5 dark:bg-[#2A2F3A]/45">
            {loading ? (
              <div className="h-full w-full animate-pulse rounded-[12px] bg-black/5 dark:bg-white/5" />
            ) : (
              <div className="flex h-full items-end justify-evenly gap-1.5">
                {series.map((bar) => {
                  const pct = maxAmount > 0 ? Math.max(2, (bar.totalDebit / maxAmount) * 100) : 2;
                  const isSelected = bar.month === month;
                  return (
                    <button
                      key={bar.month}
                      type="button"
                      onClick={() => onSelectMonth?.(bar.month)}
                      className="flex h-full min-w-0 flex-1 flex-col items-center justify-end group"
                    >
                      <span
                        className={`mb-1 max-w-full truncate font-tabular text-[10px] ${
                          isSelected
                            ? 'font-bold text-[#1A1A2E] dark:text-[#F5F5EE]'
                            : 'font-medium text-[#1A1A2E]/80 dark:text-[#F5F5EE]/80'
                        }`}
                      >
                        {formatCurrency(bar.totalDebit)}
                      </span>
                      <div className="flex w-full flex-1 items-end justify-center">
                        <div
                          className={`w-[22px] sm:w-[28px] rounded-t-[6px] transition-all ${
                            isSelected
                              ? 'bg-[#1A2332] dark:bg-[#C8E63C]'
                              : 'bg-[#2EC4B6] group-hover:opacity-85'
                          }`}
                          style={{ height: `${pct}%` }}
                        />
                      </div>
                      <span
                        className={`mt-1.5 text-[11px] ${
                          isSelected
                            ? 'font-bold text-[#1A1A2E] dark:text-[#F5F5EE]'
                            : 'font-normal text-[#888888] dark:text-[#A8A8A0]'
                        }`}
                      >
                        {formatMonthYearLabel(bar.month, 'short')}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <h2 className="mt-6 text-[16px] font-bold">Monthly Breakdown</h2>
          <div className="mt-2 divide-y divide-[#D8D8CE] dark:divide-[#2A2F3A]">
            {reversedSeries.map((bar) => {
              const isSelected = bar.month === month;
              const origIndex = series.findIndex((p) => p.month === bar.month);
              const prevBar = origIndex > 0 ? series[origIndex - 1] : null;
              const diff = prevBar ? bar.totalDebit - prevBar.totalDebit : null;
              const pctDelta =
                prevBar && prevBar.totalDebit > 0 && diff !== null
                  ? Math.round((diff * 100) / prevBar.totalDebit)
                  : null;

              return (
                <div key={bar.month} className="py-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[15px] ${
                          isSelected ? 'font-bold' : 'font-medium'
                        }`}
                      >
                        {formatMonthYearLabel(bar.month, 'long')}
                      </span>
                      {isSelected && (
                        <span className="rounded-[6px] bg-[#1A2332] px-2 py-0.5 text-[10px] font-bold text-[#F5F5EE] dark:bg-[#C8E63C] dark:text-[#1A2332]">
                          Current
                        </span>
                      )}
                    </div>
                    <span className="font-tabular text-[15px] font-bold">
                      {formatCurrency(bar.totalDebit)}
                    </span>
                  </div>
                  {pctDelta !== null && diff !== null && (
                    <div className="mt-0.5 text-right text-[11px] font-medium">
                      <span
                        className={
                          diff > 0
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-[#2E7D32] dark:text-[#6EB894]'
                        }
                      >
                        {diff > 0 ? '+' : ''}
                        {pctDelta}% vs prior month
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
