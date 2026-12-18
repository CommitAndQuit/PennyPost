import React, { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { formatCurrency } from '../lib/api';
import {
  DEFAULT_BUDGET_ALERT_THRESHOLD_PCT,
  evaluateMonthlyBudget,
  MAX_MONTHLY_BUDGET_LIMIT,
} from '../lib/budget';
import { formatMonthYearLabel } from '../lib/txnTheme';
import type { DashboardSummary, UserProfile } from '../types';
import { SpendDonut } from './SpendDonut';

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

export const BudgetTargetCard: React.FC<BudgetTargetCardProps> = ({
  user,
  selectedMonth,
  budgetMonthKey,
  budgetSummary,
  onSaveBudget,
}) => {
  const [editing, setEditing] = useState(!user.monthly_budget_limit);
  const [limitInput, setLimitInput] = useState('');
  const [thresholdInput, setThresholdInput] = useState<number>(
    user.budget_alert_threshold_pct ?? DEFAULT_BUDGET_ALERT_THRESHOLD_PCT
  );
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setLimitInput(
      user.monthly_budget_limit && user.monthly_budget_limit > 0
        ? String(user.monthly_budget_limit)
        : ''
    );
    setThresholdInput(user.budget_alert_threshold_pct ?? DEFAULT_BUDGET_ALERT_THRESHOLD_PCT);
  }, [user.monthly_budget_limit, user.budget_alert_threshold_pct]);

  const spent = budgetSummary?.totalDebit ?? 0;
  const evaluation = evaluateMonthlyBudget({
    spent,
    target: user.monthly_budget_limit,
    alertThresholdPct: user.budget_alert_threshold_pct,
    monthKey: budgetMonthKey,
  });

  const monthLabel = formatMonthYearLabel(budgetMonthKey, 'long');
  const isAllMonthsView = selectedMonth === 'ALL';
  const isOver = evaluation.status === 'exceeded';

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
      setEditing(true);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Could not remove budget target.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-labelledby="monthly-budget-heading"
      className="rounded-[24px] border border-[#D8D8CE] bg-[#F5F5EE]/70 p-5 sm:p-6 dark:border-[#2A2F3A] dark:bg-[#14171F]/70"
    >
      <div className="flex flex-col items-center justify-between gap-4 sm:flex-row">
        <div className="w-full sm:w-auto">
          <div
            id="monthly-budget-heading"
            className="text-[13px] font-medium text-[#888888] dark:text-[#A8A8A0]"
          >
            {isAllMonthsView ? `Spends (${monthLabel})` : monthLabel}
          </div>
          <div className="mt-1 font-tabular text-[30px] font-bold leading-tight text-[#1A1A2E] dark:text-[#F5F5EE]">
            {formatCurrency(evaluation.spent)}
          </div>
          {evaluation.hasBudget && (
            <div className="mt-1 space-y-0.5">
              <div
                className={`text-[13px] font-bold ${
                  isOver
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-[#1A1A2E] dark:text-[#F5F5EE]'
                }`}
              >
                {isOver
                  ? `Crossed budget by ${formatCurrency(evaluation.overage)}`
                  : `${formatCurrency(evaluation.remaining)} remaining`}
              </div>
              <div className="text-[12px] text-[#888888] dark:text-[#A8A8A0]">
                Target: {formatCurrency(evaluation.target)}
              </div>
            </div>
          )}
        </div>

        {evaluation.hasBudget ? (
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className="flex flex-col items-center gap-1 rounded-[18px] p-1 transition-transform hover:scale-[1.02]"
          >
            <SpendDonut
              fraction={evaluation.spent / evaluation.target}
              size={104}
              color={isOver ? '#DC2626' : '#1A2332'}
              trackColor={isOver ? 'rgba(220,38,38,0.2)' : 'rgba(26,35,50,0.15)'}
              budgetMode
              isOverBudget={isOver}
            />
            <span className="text-[11px] font-semibold text-[#888888] dark:text-[#A8A8A0]">
              {editing ? 'Hide editor' : 'Tap to edit'}
            </span>
          </button>
        ) : null}
      </div>

      {editing && (
        <form
          onSubmit={handleSubmit}
          className="mt-5 space-y-4 rounded-[18px] border border-[#D8D8CE] bg-white p-4 dark:border-[#2A2F3A] dark:bg-[#1E2430]"
        >
          <div>
            <label
              htmlFor="budget-limit-input"
              className="block text-[12px] font-semibold text-[#888888] dark:text-[#A8A8A0]"
            >
              Monthly budget (₹)
            </label>
            <input
              id="budget-limit-input"
              type="number"
              min="1"
              step="1"
              value={limitInput}
              onChange={(e) => setLimitInput(e.target.value)}
              placeholder="e.g. 25000"
              className="mt-1.5 min-h-[44px] w-full rounded-[12px] border border-[#D8D8CE] bg-[#F5F5EE] px-3.5 font-tabular text-[15px] font-bold text-[#1A1A2E] focus:border-[#1A2332] focus:outline-none dark:border-[#2A2F3A] dark:bg-[#14171F] dark:text-[#F5F5EE] dark:focus:border-[#2EC4B6]"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {PRESET_AMOUNTS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setLimitInput(String(preset))}
                  className="rounded-full border border-[#D8D8CE] bg-[#F5F5EE] px-3 py-1 font-tabular text-[11px] font-semibold text-[#1A1A2E] hover:border-[#1A2332] dark:border-[#2A2F3A] dark:bg-[#14171F] dark:text-[#F5F5EE]"
                >
                  {formatCurrency(preset)}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-[12px] font-semibold text-[#888888] dark:text-[#A8A8A0]">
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
                    className={`min-h-[40px] rounded-[12px] font-tabular text-[12px] font-bold transition-colors ${
                      selected
                        ? 'bg-[#1A2332] text-[#F5F5EE] dark:bg-[#2EC4B6] dark:text-[#1A2332]'
                        : 'border border-[#D8D8CE] bg-[#F5F5EE] text-[#1A1A2E] dark:border-[#2A2F3A] dark:bg-[#14171F] dark:text-[#F5F5EE]'
                    }`}
                  >
                    {pct}%
                  </button>
                );
              })}
            </div>
          </div>

          {formError && (
            <div
              role="alert"
              className="rounded-[12px] border border-red-200 bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              {formError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {evaluation.hasBudget ? (
              <button
                type="button"
                onClick={handleClearBudget}
                disabled={saving}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-red-200 px-3.5 text-[12px] font-semibold text-red-600 hover:bg-red-50 disabled:opacity-60 dark:border-red-900/60 dark:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear</span>
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              {evaluation.hasBudget && (
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="min-h-[40px] rounded-full border border-[#D8D8CE] px-4 text-[12px] font-semibold text-[#1A1A2E] dark:border-[#2A2F3A] dark:text-[#F5F5EE]"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] rounded-full bg-[#1A2332] px-5 text-[12px] font-semibold text-[#F5F5EE] hover:opacity-90 disabled:opacity-60 dark:bg-[#2EC4B6] dark:text-[#1A2332]"
              >
                {saving ? 'Saving...' : 'Save budget'}
              </button>
            </div>
          </div>
        </form>
      )}
    </section>
  );
};
