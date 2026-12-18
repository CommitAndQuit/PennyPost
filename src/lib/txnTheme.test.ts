import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateBudgetPieLayout,
  getCategoryVisual,
  getMethodVisual,
  getRecentMonthKeys,
  getTrailingMonthKeys,
} from './txnTheme';
import {
  computeMonthCategoryGroups,
  computeMonthlyTotalsMap,
  computeMultiMonthSpendSeries,
} from './localDb';
import type { Transaction } from '../types';

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: overrides.id ?? 'tx_1',
    user_id: 'u1',
    message_id: null,
    amount: overrides.amount ?? 100,
    currency: 'INR',
    transaction_type: overrides.transaction_type ?? 'DEBIT',
    merchant: overrides.merchant ?? 'Merchant',
    category: overrides.category ?? 'Food & Dining',
    payment_mode: overrides.payment_mode ?? 'UPI',
    bank_name: overrides.bank_name ?? 'HDFC Bank',
    payment_instrument: overrides.payment_instrument ?? null,
    transaction_date: overrides.transaction_date ?? '2026-12-10T10:00:00.000Z',
    raw_email_snippet: null,
    parser_source: 'manual',
    notes: null,
    exclude_from_totals: overrides.exclude_from_totals ?? false,
    created_at: '2026-12-10T10:00:00.000Z',
    updated_at: '2026-12-10T10:00:00.000Z',
  };
}

test('calculateBudgetPieLayout renders single ring under budget and multi-ring over budget', () => {
  const under = calculateBudgetPieLayout(0.64, false);
  assert.equal(under.ringCount, 1);
  assert.equal(under.percentage, 64);
  assert.deepEqual(under.ringProgresses, [0.64]);

  const overTwo = calculateBudgetPieLayout(1.45, true);
  assert.equal(overTwo.ringCount, 2);
  assert.equal(overTwo.percentage, 145);
  assert.equal(overTwo.ringProgresses[0], 1);
  assert.ok(Math.abs(overTwo.ringProgresses[1] - 0.45) < 1e-6);

  const overCap = calculateBudgetPieLayout(3.8, true);
  assert.equal(overCap.ringCount, 3);
  assert.equal(overCap.percentage, 380);
});

test('getMethodVisual and getCategoryVisual map PennyPost enums cleanly', () => {
  assert.equal(getMethodVisual('Credit Card').letter, 'C');
  assert.equal(getMethodVisual('Credit Card').bg, '#C8E63C');
  assert.equal(getMethodVisual('UPI').bg, '#F5D90A');
  assert.equal(getMethodVisual('Debit Card').bg, '#1A2332');

  assert.equal(getCategoryVisual('Food & Dining').badge, 'FD');
  assert.equal(getCategoryVisual('Credit Card Payment').badge, 'CC');
});

test('getTrailingMonthKeys and getRecentMonthKeys produce ordered YYYY-MM sequences', () => {
  const trailing = getTrailingMonthKeys('2026-02', 4);
  assert.deepEqual(trailing, ['2025-11', '2025-12', '2026-01', '2026-02']);

  const recent = getRecentMonthKeys(3, new Date(2026, 1, 15));
  assert.deepEqual(recent, ['2025-12', '2026-01', '2026-02']);
});

test('computeMultiMonthSpendSeries and computeMonthlyTotalsMap exclude credits and excluded debits', () => {
  const txns: Transaction[] = [
    makeTx({ id: '1', amount: 500, transaction_date: '2026-11-05T10:00:00.000Z' }),
    makeTx({ id: '2', amount: 1200, transaction_date: '2026-12-02T10:00:00.000Z' }),
    makeTx({
      id: '3',
      amount: 5000,
      category: 'Credit Card Payment',
      exclude_from_totals: true,
      transaction_date: '2026-12-03T10:00:00.000Z',
    }),
    makeTx({
      id: '4',
      amount: 10000,
      transaction_type: 'CREDIT',
      category: 'Salary & Income',
      transaction_date: '2026-12-04T10:00:00.000Z',
    }),
  ];

  const series = computeMultiMonthSpendSeries(txns, '2026-12', 3);
  assert.deepEqual(series, [
    { month: '2026-10', totalDebit: 0, count: 0 },
    { month: '2026-11', totalDebit: 500, count: 1 },
    { month: '2026-12', totalDebit: 1200, count: 1 },
  ]);

  const map = computeMonthlyTotalsMap(txns, ['2026-11', '2026-12']);
  assert.deepEqual(map, { '2026-11': 500, '2026-12': 1200 });
});

test('computeMonthCategoryGroups partitions spends, income, and excluded transactions', () => {
  const txns: Transaction[] = [
    makeTx({ id: '1', amount: 300, category: 'Food & Dining' }),
    makeTx({ id: '2', amount: 200, category: 'Food & Dining' }),
    makeTx({
      id: '3',
      amount: 4000,
      transaction_type: 'CREDIT',
      category: 'Salary & Income',
    }),
    makeTx({
      id: '4',
      amount: 1500,
      category: 'Credit Card Payment',
      exclude_from_totals: true,
    }),
  ];

  const groups = computeMonthCategoryGroups(txns, '2026-12');
  assert.equal(groups.spends.total, 500);
  assert.equal(groups.spends.count, 2);
  assert.equal(groups.spends.subGroups[0].category, 'Food & Dining');
  assert.equal(groups.income.total, 4000);
  assert.equal(groups.excluded.total, 1500);
});
