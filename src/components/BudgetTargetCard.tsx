import React, { useEffect, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Pencil,
  Target,
  Trash2,
} from 'lucide-react';
import { formatCurrency } from '../lib/api';
import {
  computeCategoryBudgetImpacts,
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

  const categoryImpacts = computeCategoryBudgetImpacts(
    budgetSummary?.categoryBreakdown ?? [],
    user.monthly_budget_limit,
    4
  );

  const monthLabel = formatMonthLabel(budgetMonthKey);
  const isAllMonthsView = selectedMonth === 'ALL';

  const handleOpenEditor = () => {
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

  const statusBarClass =
    evaluation.status === 'exceeded'
      ? 'bg-red-600 dark:bg-red-500'
      : evaluation.status === 'approaching'
        ? 'bg-amber-500 dark:bg-amber-400'
        : 'bg-emerald-600 dark:bg-emerald-500';

  const paceWarning =
    evaluation.hasBudget &&
    evaluation.monthElapsedPct !== null &&
    evaluation.monthElapsedPct > 0 &&
    evaluation.percentUsed > evaluation.monthElapsedPct + 12;

  return (
    <section
      aria-labelledby="monthly-budget-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
              evaluation.status === 'exceeded'
                ? 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-400'
                : evaluation.status === 'approaching'
                  ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400'
                  : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
            }`}
          >
            <Target className="h-5 w-5" />
          </div>
          <div>
            <h3
              id="monthly-budget-heading"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Monthly Budget Target
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {isAllMonthsView
                ? `Tracking ${monthLabel} expenses while All Months view is active`
                : `Spend progress and limit alerts for ${monthLabel} (excludes card bill payments)`}
            </p>
          </div>
        </div>

        {(evaluation.hasBudget || editing) && (
          <button
            type="button"
            onClick={() => (editing ? setEditing(false) : handleOpenEditor())}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Pencil className="h-3.5 w-3.5" />
            <span>{editing ? 'Close' : 'Edit Budget'}</span>
          </button>
        )}
      </div>

      {/* Inline Target Editor */}
      {editing && (
        <form
          onSubmit={handleSubmit}
          className="mt-5 rounded-lg border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/60"
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            <div className="md:col-span-6">
              <label
                htmlFor="budget-limit-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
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
                className="mt-1.5 w-full min-h-[42px] rounded-lg border border-slate-200 bg-white px-3 font-mono-tabular text-sm font-medium text-slate-900 focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {PRESET_AMOUNTS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setLimitInput(String(preset))}
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-mono-tabular text-[11px] font-medium text-slate-600 hover:border-emerald-600 hover:text-emerald-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-emerald-500"
                  >
                    {formatCurrency(preset)}
                  </button>
                ))}
              </div>
            </div>

            <div className="md:col-span-6">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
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
                      className={`min-h-[42px] rounded-lg border font-mono-tabular text-xs font-semibold transition-colors ${
                        selected
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/70 dark:text-emerald-300'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      {pct}%
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                Shows a warning alert once monthly debits reach {thresholdInput}% of your target.
              </p>
            </div>
          </div>

          {formError && (
            <div
              role="alert"
              className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              {formError}
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-3 dark:border-slate-800">
            <div>
              {evaluation.hasBudget && (
                <button
                  type="button"
                  onClick={handleClearBudget}
                  disabled={saving}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-60 dark:border-red-900/60 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/40"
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
                className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[38px] rounded-lg bg-emerald-700 px-4 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-60 transition-colors"
              >
                {saving ? 'Saving...' : 'Save Budget'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Body: Unset vs Active Progress Bars & Alerts */}
      {!evaluation.hasBudget ? (
        !editing && (
          <div className="mt-5 flex flex-col justify-between gap-4 border-t border-slate-100 pt-4 sm:flex-row sm:items-center dark:border-slate-800">
            <div>
              <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
                Current spend:{' '}
                <span className="font-mono-tabular font-semibold">
                  {formatCurrency(evaluation.spent)}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Configure a monthly budget limit to activate visual spend bars and approaching-limit warnings.
              </p>
            </div>
            <button
              type="button"
              onClick={handleOpenEditor}
              className="inline-flex min-h-[40px] items-center justify-center rounded-lg bg-emerald-700 px-4 text-xs font-medium text-white hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0"
            >
              Set Monthly Budget
            </button>
          </div>
        )
      ) : (
        <div className="mt-5 space-y-5 border-t border-slate-100 pt-5 dark:border-slate-800">
          {/* Status & Warning Alert Banner */}
          {evaluation.status === 'exceeded' && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50/90 px-4 py-3 text-red-900 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200"
            >
              <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
              <div className="text-xs leading-relaxed">
                <div className="font-semibold">
                  Monthly budget exceeded by{' '}
                  <span className="font-mono-tabular">{formatCurrency(evaluation.overage)}</span>
                </div>
                <div className="mt-0.5 text-red-800 dark:text-red-300">
                  Spent{' '}
                  <span className="font-mono-tabular font-medium">
                    {formatCurrency(evaluation.spent)}
                  </span>{' '}
                  against your{' '}
                  <span className="font-mono-tabular font-medium">
                    {formatCurrency(evaluation.target)}
                  </span>{' '}
                  target ({evaluation.percentUsed}% used).
                </div>
              </div>
            </div>
          )}

          {evaluation.status === 'approaching' && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50/90 px-4 py-3 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="text-xs leading-relaxed">
                <div className="font-semibold">
                  {evaluation.remaining === 0
                    ? 'Monthly budget limit reached (100% used)'
                    : `Approaching budget limit — ${evaluation.percentUsed}% of monthly target used`}
                </div>
                <div className="mt-0.5 text-amber-900 dark:text-amber-300">
                  <span className="font-mono-tabular font-medium">
                    {formatCurrency(evaluation.remaining)}
                  </span>{' '}
                  remaining before you hit your{' '}
                  <span className="font-mono-tabular font-medium">
                    {formatCurrency(evaluation.target)}
                  </span>{' '}
                  limit (alert threshold: {evaluation.alertThresholdPct}%).
                </div>
              </div>
            </div>
          )}

          {evaluation.status === 'on_track' && (
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                On track ·{' '}
                <span className="font-mono-tabular">{formatCurrency(evaluation.remaining)}</span>{' '}
                remaining
              </span>
            </div>
          )}

          {/* Primary Budget Progress Bar */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                <span className="font-mono-tabular text-lg font-semibold">
                  {formatCurrency(evaluation.spent)}
                </span>{' '}
                <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                  of{' '}
                  <span className="font-mono-tabular font-medium text-slate-700 dark:text-slate-300">
                    {formatCurrency(evaluation.target)}
                  </span>
                </span>
              </div>
              <div
                className={`font-mono-tabular text-sm font-semibold ${
                  evaluation.status === 'exceeded'
                    ? 'text-red-700 dark:text-red-400'
                    : evaluation.status === 'approaching'
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {evaluation.percentUsed}% used
              </div>
            </div>

            <div className="relative h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                role="progressbar"
                aria-label="Monthly budget usage"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(evaluation.barPercent)}
                className={`h-full rounded-full transition-all duration-300 ${statusBarClass}`}
                style={{ width: `${evaluation.barPercent}%` }}
              />
              {evaluation.alertThresholdPct < 100 && (
                <div
                  aria-hidden="true"
                  title={`Alert threshold: ${evaluation.alertThresholdPct}%`}
                  className="absolute top-0 bottom-0 w-0.5 bg-slate-900/35 dark:bg-white/45"
                  style={{ left: `${evaluation.alertThresholdPct}%` }}
                />
              )}
            </div>
          </div>

          {/* Secondary Progress Bars: Month Pace + Category Share of Budget */}
          <div className="grid grid-cols-1 gap-5 border-t border-slate-100 pt-4 md:grid-cols-12 dark:border-slate-800">
            {evaluation.monthElapsedPct !== null && (
              <div className="space-y-2 md:col-span-5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    Calendar Pace ({monthLabel})
                  </span>
                  <span className="font-mono-tabular font-medium text-slate-600 dark:text-slate-300">
                    {evaluation.monthElapsedPct}% elapsed
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    role="progressbar"
                    aria-label="Month calendar elapsed"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(evaluation.monthElapsedPct)}
                    className="h-full rounded-full bg-slate-500 dark:bg-slate-400 transition-all duration-300"
                    style={{ width: `${evaluation.monthElapsedPct}%` }}
                  />
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {paceWarning
                    ? 'Spend pace is running ahead of calendar days elapsed.'
                    : 'Spend pace is aligned with calendar days elapsed.'}
                </p>
              </div>
            )}

            <div
              className={`space-y-2.5 ${
                evaluation.monthElapsedPct !== null ? 'md:col-span-7' : 'md:col-span-12'
              }`}
            >
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Top Categories vs. Monthly Limit
              </div>
              {categoryImpacts.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No debit expenses recorded for {monthLabel} yet.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {categoryImpacts.map((cat) => (
                    <div key={cat.category} className="space-y-1">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                          {cat.category}
                        </span>
                        <span className="font-mono-tabular text-[11px] text-slate-600 dark:text-slate-400 shrink-0">
                          {formatCurrency(cat.amount)} · {cat.budgetPercent}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className={`h-full rounded-full ${
                            cat.budgetPercent >= evaluation.alertThresholdPct
                              ? 'bg-amber-500 dark:bg-amber-400'
                              : 'bg-slate-700 dark:bg-slate-300'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(3, cat.budgetPercent))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
