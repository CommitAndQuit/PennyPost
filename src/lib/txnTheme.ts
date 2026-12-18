import type { ExpenseCategory, PaymentMode } from '../types';

export interface MethodVisual {
  label: string;
  bg: string;
  fg: string;
  letter: string;
}

export const BRAND_COLORS = {
  cream: '#F5F5EE',
  lime: '#C8E63C',
  yellow: '#F5D90A',
  navy: '#1A2332',
  teal: '#2EC4B6',
  ink: '#1A1A2E',
  muted: '#888888',
  hairline: '#D8D8CE',
  darkBg: '#14171F',
  darkSurface: '#1E2430',
  darkMuted: '#A8A8A0',
  darkHairline: '#2A2F3A',
} as const;

export function getMethodVisual(mode: PaymentMode): MethodVisual {
  switch (mode) {
    case 'Credit Card':
      return { label: 'Credit Card', bg: BRAND_COLORS.lime, fg: BRAND_COLORS.ink, letter: 'C' };
    case 'UPI':
      return { label: 'UPI', bg: BRAND_COLORS.yellow, fg: BRAND_COLORS.ink, letter: 'U' };
    case 'Debit Card':
      return { label: 'Debit Card', bg: BRAND_COLORS.navy, fg: BRAND_COLORS.cream, letter: 'D' };
    case 'NetBanking':
      return { label: 'Net Banking', bg: BRAND_COLORS.navy, fg: BRAND_COLORS.cream, letter: 'N' };
    default:
      return { label: 'Other', bg: BRAND_COLORS.teal, fg: BRAND_COLORS.ink, letter: '•' };
  }
}

export interface CategoryVisual {
  label: string;
  badge: string;
  color: string;
  onColor: string;
}

const CATEGORY_VISUALS: Record<ExpenseCategory, CategoryVisual> = {
  'Food & Dining': { label: 'Food & Dining', badge: 'FD', color: '#FF9800', onColor: '#FFFFFF' },
  Groceries: { label: 'Groceries', badge: 'GR', color: '#689F38', onColor: '#FFFFFF' },
  'Transport & Fuel': { label: 'Transport & Fuel', badge: 'TR', color: '#00897B', onColor: '#FFFFFF' },
  Shopping: { label: 'Shopping', badge: 'SH', color: '#E91E63', onColor: '#FFFFFF' },
  'Bills & Utilities': { label: 'Bills & Utilities', badge: 'BL', color: '#0288D1', onColor: '#FFFFFF' },
  Entertainment: { label: 'Entertainment', badge: 'EN', color: '#8E24AA', onColor: '#FFFFFF' },
  Travel: { label: 'Travel', badge: 'TV', color: '#00ACC1', onColor: '#FFFFFF' },
  'Health & Wellness': { label: 'Health & Wellness', badge: 'HL', color: '#D32F2F', onColor: '#FFFFFF' },
  Transfers: { label: 'Transfers', badge: 'TF', color: '#3949AB', onColor: '#FFFFFF' },
  'Credit Card Payment': { label: 'Card Payment', badge: 'CC', color: '#7E57C2', onColor: '#FFFFFF' },
  'Salary & Income': { label: 'Salary & Income', badge: 'SL', color: '#2E7D32', onColor: '#FFFFFF' },
  Other: { label: 'Other', badge: 'OT', color: '#546E7A', onColor: '#FFFFFF' },
};

export function getCategoryVisual(category: ExpenseCategory | string): CategoryVisual {
  if (category in CATEGORY_VISUALS) {
    return CATEGORY_VISUALS[category as ExpenseCategory];
  }
  const clean = category.trim() || 'Other';
  return {
    label: clean,
    badge: clean.slice(0, 2).toUpperCase(),
    color: '#546E7A',
    onColor: '#FFFFFF',
  };
}

export interface BudgetPieLayout {
  ringCount: number;
  percentage: number;
  ringProgresses: number[];
}

export function calculateBudgetPieLayout(
  fraction: number,
  isOverBudget: boolean
): BudgetPieLayout {
  const safeFraction = Number.isFinite(fraction) ? Math.max(0, fraction) : 0;
  const percentage = Math.round(safeFraction * 100);
  const fullTurns = Math.floor(safeFraction);
  const remainder = safeFraction - fullTurns;

  const ringCount = !isOverBudget
    ? 1
    : Math.min(3, Math.max(1, fullTurns + (remainder > 0.005 ? 1 : 0)));

  const ringProgresses =
    ringCount === 1
      ? [Math.min(1, Math.max(0, safeFraction))]
      : Array.from({ length: ringCount }, (_, i) => {
          if (i === ringCount - 1 && safeFraction >= ringCount) {
            return remainder > 0.005 ? remainder : 1;
          }
          return Math.min(1, Math.max(0, safeFraction - i));
        });

  return { ringCount, percentage, ringProgresses };
}

export function formatMonthYearLabel(monthKey: string, style: 'long' | 'short' = 'long'): string {
  if (monthKey === 'ALL') return 'All Months';
  if (!/^\d{4}-\d{2}$/.test(monthKey)) return monthKey;
  const [y, m] = monthKey.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, 1));
  return date.toLocaleString('en-US', {
    month: style,
    year: style === 'long' ? 'numeric' : undefined,
    timeZone: 'UTC',
  });
}

export function formatCompactDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatFullDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function getRecentMonthKeys(count = 24, anchor: Date = new Date()): string[] {
  const result: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(anchor.getFullYear(), anchor.getMonth() - i, 1);
    result.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return result;
}

export function getTrailingMonthKeys(anchorMonth: string, count = 6): string[] {
  const [y, m] = /^\d{4}-\d{2}$/.test(anchorMonth)
    ? anchorMonth.split('-').map(Number)
    : [new Date().getFullYear(), new Date().getMonth() + 1];
  const result: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(y, m - 1 - i, 1);
    result.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return result;
}
