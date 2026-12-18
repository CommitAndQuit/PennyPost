import React, { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { formatCurrency } from '../lib/api';
import {
  DEFAULT_BUDGET_ALERT_THRESHOLD_PCT,
  evaluateMonthlyBudget,
  MAX_MONTHLY_BUDGET_LIMIT,
} from '../lib/budget';
import type { DashboardSummary, UserProfile } from '../types';

interface BudgetTargetCardProps {
  user: UserProfile;
  selectedMonth: string;
  budgetMonthKey: string;
  budgetSummary: DashboardSummary | null;
  onSaveBudget: (params: {
    monthlyBudgetLimit: number | null;
    alertThresholdPct: number;
  }) => Promise<void>;
}

const PRESET_AMOUNTS = [10000, 20000, 35000, 50000];
const THRESHOLD_OPTIONS = [70, 80, 85, 90];

function formatMonthLabel(monthKey: string): string {
  if (!/^\d{4}-\d{2}$/.test(monthKey)) return 'Current month';
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });
}

function describePieWedgePath(cx: number, cy: number, r: number, pct: number): string {
  const clamped = Math.max(0, Math.min(100, pct));
  const angleRad = -Math.PI / 2 + (clamped / 100) * 2 * Math.PI;
  const x = cx + r * Math.cos(angleRad);
  const y = cy + r * Math.sin(angleRad);
  const largeArcFlag = clamped > 50 ? 1 : 0;
  return `M ${cx} ${cy} L ${cx} ${cy - r} A ${r} ${r} 0 ${largeArcFlag} 1 ${x.toFixed(3)} ${y.toFixed(3)} Z`;
}

export const BudgetTargetCard: React.FC<BudgetTargetCardProps> = ({
  user,
  selectedMonth,
  budgetMonthKey,
  budgetSummary,
  onSaveBudget,
}) => {
  const [editing, setEditing] = useState(false);
  const [limitInput, setLimitInput] = useState('');
  const [thresholdInput, setThresholdInput] = useState<number>(
    user.budget_alert_threshold_pct ?? DEFAULT_BUDGET_ALERT_THRESHOLD_PCT
  );
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!editing) {
      setLimitInput(
        user.monthly_budget_limit && user.monthly_budget_limit > 0
          ? String(user.monthly_budget_limit)
          : ''
      );
      setThresholdInput(user.budget_alert_threshold_pct ?? DEFAULT_BUDGET_ALERT_THRESHOLD_PCT);
      setFormError(null);
    }
  }, [user.monthly_budget_limit, user.budget_alert_threshold_pct, editing]);

  const spent = budgetSummary?.totalDebit ?? 0;
  const evaluation = evaluateMonthlyBudget({
    spent,
    target: user.monthly_budget_limit,
    alertThresholdPct: user.budget_alert_threshold_pct,
    monthKey: budgetMonthKey,
  });

  const monthLabel = formatMonthLabel(budgetMonthKey);
  const isAllMonthsView = selectedMonth === 'ALL';

  const remainingPct =
    evaluation.hasBudget && evaluation.target > 0
      ? Math.max(0, Math.min(100, (evaluation.remaining / evaluation.target) * 100))
      : 0;

  const remainingSliceColor =
    evaluation.status === 'approaching' ? '#d97706' : '#23533E';

  const handleToggleEditor = () => {
    if (editing) {
      setEditing(false);
      return;
    }
    setLimitInput(
      user.monthly_budget_limit && user.monthly_budget_limit > 0
        ? String(user.monthly_budget_limit)
        : ''
    );
    setThresholdInput(user.budget_alert_threshold_pct ?? DEFAULT_BUDGET_ALERT_THRESHOLD_PCT);
    setFormError(null);
    setEditing(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const parsedLimit = Number(limitInput.trim());
    if (!limitInput.trim() || !Number.isFinite(parsedLimit) || parsedLimit <= 0) {
      setFormError('Enter a monthly budget target greater than ₹0.');
      return;
    }
    if (parsedLimit > MAX_MONTHLY_BUDGET_LIMIT) {
      setFormError('Budget target must be ₹10,00,00,000 or less.');
      return;
    }

    setSaving(true);
    try {
      await onSaveBudget({
        monthlyBudgetLimit: parsedLimit,
        alertThresholdPct: thresholdInput,
      });
      setEditing(false);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Could not save budget target.');
    } finally {
      setSaving(false);
    }
  };

  const handleClearBudget = async () => {
    setFormError(null);
    setSaving(true);
    try {
      await onSaveBudget({
        monthlyBudgetLimit: null,
        alertThresholdPct: thresholdInput,
      });
      setEditing(false);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Could not remove budget target.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-labelledby="monthly-budget-heading"
      className="rounded-[6px] border border-[#191B1A]/12 bg-white px-4 py-4 sm:px-6 sm:py-5 shadow-[0_4px_16px_rgba(0,0,0,0.02)] dark:border-white/10 dark:bg-[#1B1E1C]"
    >
      <div className="flex flex-col items-center justify-between gap-4 sm:flex-row sm:gap-6">
        {/* Current Month Spends */}
        <div className="w-full text-center sm:w-auto sm:text-left">
          <div className="min-w-0">
            <div
              id="monthly-budget-heading"
              className="label-tag text-[#191B1A]/55 dark:text-[#F2EFE9]/55"
            >
              {isAllMonthsView
                ? `Current Month Spends (${monthLabel})`
                : 'Current Month Spends'}
            </div>
            <div className="mt-1 font-mono-tabular text-2xl sm:text-[1.75rem] font-bold tracking-tight text-[#191B1A] dark:text-[#F2EFE9] break-words">
              {formatCurrency(evaluation.spent)}
            </div>
          </div>
        </div>

        {/* Remaining budget pie chart / Set Monthly Budget trigger */}
        <button
          type="button"
          onClick={handleToggleEditor}
          aria-expanded={editing}
          aria-label={
            evaluation.hasBudget
              ? `Edit monthly budget (${Math.round(remainingPct)}% remaining)`
              : 'Set Monthly Budget'
          }
          title={evaluation.hasBudget ? 'Click to edit monthly budget' : 'Set Monthly Budget'}
          className="group relative flex min-h-[44px] min-w-[44px] shrink-0 flex-col items-center justify-center rounded-xl px-2 py-1 transition-transform hover:scale-[1.02] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#23533E]"
        >
          {!evaluation.hasBudget ? (
            <span className="font-mono-tabular text-xs font-bold tracking-wider text-[#23533E] group-hover:underline dark:text-[#6EB894]">
              SET LIMIT
            </span>
          ) : (
            <>
              {remainingPct > 0.01 && (
                <div className="relative h-24 w-24 sm:h-28 sm:w-28">
                  <svg viewBox="0 0 100 100" className="h-full w-full" aria-hidden="true">
                    {remainingPct >= 99.99 ? (
                      <circle cx="50" cy="50" r="45" fill={remainingSliceColor} />
                    ) : (
                      <path
                        d={describePieWedgePath(50, 50, 45, remainingPct)}
                        fill={remainingSliceColor}
                      />
                    )}
                  </svg>
                </div>
              )}

              <span
                className={`${remainingPct > 0.01 ? 'mt-1.5 ' : ''}font-mono-tabular text-[11px] font-bold uppercase tracking-wider ${
                  evaluation.status === 'exceeded'
                    ? 'text-red-700 dark:text-red-400'
                    : evaluation.status === 'approaching'
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-[#23533E] dark:text-[#6EB894]'
                }`}
              >
                {evaluation.status === 'exceeded'
                  ? '0% remaining'
                  : `${Math.round(remainingPct)}% remaining`}
              </span>
            </>
          )}
        </button>
      </div>

      {/* Inline Target Editor */}
      {editing && (
        <form
          onSubmit={handleSubmit}
          className="mt-5 rounded-[4px] border border-[#191B1A]/12 bg-[#FAF8F5] p-4 dark:border-white/10 dark:bg-[#161918]"
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            <div className="md:col-span-6">
              <label
                htmlFor="budget-limit-input"
                className="label-tag block text-[#191B1A]/70 dark:text-[#F2EFE9]/70"
              >
                Monthly spend target (INR)
              </label>
              <input
                id="budget-limit-input"
                type="number"
                min="1"
                step="1"
                value={limitInput}
                onChange={(e) => setLimitInput(e.target.value)}
                placeholder="e.g. 25000"
                className="mt-1.5 w-full min-h-[42px] rounded-[4px] border border-[#191B1A]/15 bg-white px-3 font-mono-tabular text-sm font-bold text-[#191B1A] focus:border-[#23533E] focus:outline-none dark:border-white/15 dark:bg-[#1B1E1C] dark:text-[#F2EFE9]"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {PRESET_AMOUNTS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setLimitInput(String(preset))}
                    className="rounded-[3px] border border-[#191B1A]/15 bg-white px-2.5 py-1 font-mono-tabular text-[11px] font-bold text-[#191B1A]/75 hover:border-[#23533E] hover:text-[#23533E] dark:border-white/15 dark:bg-[#1B1E1C] dark:text-[#F2EFE9]/80 dark:hover:border-[#6EB894]"
                  >
                    {formatCurrency(preset)}
                  </button>
                ))}
              </div>
            </div>

            <div className="md:col-span-6">
              <span className="label-tag block text-[#191B1A]/70 dark:text-[#F2EFE9]/70">
                Alert threshold (% of target)
              </span>
              <div className="mt-1.5 grid grid-cols-4 gap-2">
                {THRESHOLD_OPTIONS.map((pct) => {
                  const selected = thresholdInput === pct;
                  return (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setThresholdInput(pct)}
                      aria-pressed={selected}
                      className={`min-h-[42px] rounded-[4px] border font-mono-tabular text-xs font-bold transition-colors ${
                        selected
                          ? 'border-[#23533E] bg-[#E8F0EA] text-[#23533E] dark:border-[#6EB894] dark:bg-[#23533E]/30 dark:text-[#6EB894]'
                          : 'border-[#191B1A]/15 bg-white text-[#191B1A]/70 hover:bg-[#F7F5F0] dark:border-white/15 dark:bg-[#1B1E1C] dark:text-[#F2EFE9]/75'
                      }`}
                    >
                      {pct}%
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs italic text-[#191B1A]/60 dark:text-[#F2EFE9]/60">
                Highlights the chart once monthly debits reach {thresholdInput}% of your target.
              </p>
            </div>
          </div>

          {formError && (
            <div
              role="alert"
              className="mt-3 rounded-[4px] border border-red-200 bg-red-50 px-3 py-2 font-mono-tabular text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              {formError}
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#191B1A]/10 pt-3 dark:border-white/10">
            <div>
              {evaluation.hasBudget && (
                <button
                  type="button"
                  onClick={handleClearBudget}
                  disabled={saving}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[4px] border border-red-200 bg-white px-3 font-mono-tabular text-xs font-bold text-red-700 hover:bg-red-50 disabled:opacity-60 dark:border-red-900/60 dark:bg-[#1B1E1C] dark:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Remove Target</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="min-h-[38px] rounded-[4px] border border-[#191B1A]/20 bg-white px-3.5 font-mono-tabular text-xs font-bold text-[#191B1A] hover:bg-[#F7F5F0] dark:border-white/15 dark:bg-[#1B1E1C] dark:text-[#F2EFE9]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[38px] rounded-[4px] bg-[#23533E] px-4 font-mono-tabular text-xs font-bold text-white hover:bg-[#1A3E2E] disabled:opacity-60 transition-colors"
              >
                {saving ? 'Saving...' : 'Save Budget'}
              </button>
            </div>
          </div>
        </form>
      )}
    </section>
  );
};
