import type { ExpenseCategory } from '../types';

export const DEFAULT_BUDGET_ALERT_THRESHOLD_PCT = 80;
export const MIN_BUDGET_ALERT_THRESHOLD_PCT = 50;
export const MAX_BUDGET_ALERT_THRESHOLD_PCT = 100;
export const MAX_MONTHLY_BUDGET_LIMIT = 100_000_000;

export type BudgetStatus = 'unset' | 'on_track' | 'approaching' | 'exceeded';

export interface EvaluateBudgetInput {
  spent: number;
  target: number | null | undefined;
  alertThresholdPct?: number | null;
  monthKey?: string;
  now?: Date;
}

export interface MonthlyBudgetEvaluation {
  status: BudgetStatus;
  hasBudget: boolean;
  spent: number;
  target: number;
  alertThresholdPct: number;
  rawPercent: number;
  percentUsed: number;
  barPercent: number;
  remaining: number;
  overage: number;
  isApproaching: boolean;
  isExceeded: boolean;
  monthElapsedPct: number | null;
}

export function normalizeBudgetTarget(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  const rounded = Math.round(num * 100) / 100;
  return Math.min(rounded, MAX_MONTHLY_BUDGET_LIMIT);
}

export function normalizeAlertThresholdPct(value: number | null | undefined): number {
  if (value === null || value === undefined) return DEFAULT_BUDGET_ALERT_THRESHOLD_PCT;
  const num = Math.round(Number(value));
  if (!Number.isFinite(num)) return DEFAULT_BUDGET_ALERT_THRESHOLD_PCT;
  return Math.min(
    MAX_BUDGET_ALERT_THRESHOLD_PCT,
    Math.max(MIN_BUDGET_ALERT_THRESHOLD_PCT, num)
  );
}

export function computeMonthElapsedPct(monthKey?: string, now: Date = new Date()): number | null {
  if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return null;
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const monthIndex = Number(monthStr) - 1;
  if (!Number.isFinite(year) || !Number.isFinite(monthIndex) || monthIndex < 0 || monthIndex > 11) {
    return null;
  }

  const currentYear = now.getFullYear();
  const currentMonthIndex = now.getMonth();

  if (year < currentYear || (year === currentYear && monthIndex < currentMonthIndex)) {
    return 100;
  }
  if (year > currentYear || (year === currentYear && monthIndex > currentMonthIndex)) {
    return 0;
  }

  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const dayOfMonth = Math.max(1, Math.min(daysInMonth, now.getDate()));
  return Math.round((dayOfMonth / daysInMonth) * 1000) / 10;
}

export function evaluateMonthlyBudget(input: EvaluateBudgetInput): MonthlyBudgetEvaluation {
  const spent = Math.max(0, Math.round((Number(input.spent) || 0) * 100) / 100);
  const target = normalizeBudgetTarget(input.target);
  const alertThresholdPct = normalizeAlertThresholdPct(input.alertThresholdPct);
  const monthElapsedPct = computeMonthElapsedPct(input.monthKey, input.now);

  if (target === null) {
    return {
      status: 'unset',
      hasBudget: false,
      spent,
      target: 0,
      alertThresholdPct,
      rawPercent: 0,
      percentUsed: 0,
      barPercent: 0,
      remaining: 0,
      overage: 0,
      isApproaching: false,
      isExceeded: false,
      monthElapsedPct,
    };
  }

  const rawPercent = (spent / target) * 100;
  const percentUsed = Math.round(rawPercent * 10) / 10;
  const barPercent = Math.min(100, Math.max(0, rawPercent));
  const remaining = Math.max(0, Math.round((target - spent) * 100) / 100);
  const overage = Math.max(0, Math.round((spent - target) * 100) / 100);

  const isExceeded = spent > target;
  const isApproaching = !isExceeded && rawPercent >= alertThresholdPct;

  let status: BudgetStatus = 'on_track';
  if (isExceeded) {
    status = 'exceeded';
  } else if (isApproaching) {
    status = 'approaching';
  }

  return {
    status,
    hasBudget: true,
    spent,
    target,
    alertThresholdPct,
    rawPercent,
    percentUsed,
    barPercent,
    remaining,
    overage,
    isApproaching,
    isExceeded,
    monthElapsedPct,
  };
}

export interface CategoryBudgetImpact {
  category: ExpenseCategory;
  amount: number;
  count: number;
  budgetPercent: number;
}

export function computeCategoryBudgetImpacts(
  breakdown: Array<{ category: ExpenseCategory; amount: number; count: number }>,
  target: number | null | undefined,
  maxItems = 4
): CategoryBudgetImpact[] {
  const normalizedTarget = normalizeBudgetTarget(target);
  if (!normalizedTarget) return [];

  return breakdown.slice(0, maxItems).map((item) => ({
    category: item.category,
    amount: item.amount,
    count: item.count,
    budgetPercent: Math.round((item.amount / normalizedTarget) * 1000) / 10,
  }));
}
