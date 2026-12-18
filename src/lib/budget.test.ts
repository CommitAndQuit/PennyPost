import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCategoryBudgetImpacts,
  computeMonthElapsedPct,
  DEFAULT_BUDGET_ALERT_THRESHOLD_PCT,
  evaluateMonthlyBudget,
  normalizeAlertThresholdPct,
  normalizeBudgetTarget,
} from './budget';

test('normalizeBudgetTarget treats null, zero, and negative limits as unset', () => {
  assert.equal(normalizeBudgetTarget(null), null);
  assert.equal(normalizeBudgetTarget(undefined), null);
  assert.equal(normalizeBudgetTarget(0), null);
  assert.equal(normalizeBudgetTarget(-500), null);
  assert.equal(normalizeBudgetTarget(Number.NaN), null);
  assert.equal(normalizeBudgetTarget(25000.456), 25000.46);
});

test('normalizeAlertThresholdPct clamps between 50 and 100 with default 80', () => {
  assert.equal(normalizeAlertThresholdPct(null), DEFAULT_BUDGET_ALERT_THRESHOLD_PCT);
  assert.equal(normalizeAlertThresholdPct(20), 50);
  assert.equal(normalizeAlertThresholdPct(150), 100);
  assert.equal(normalizeAlertThresholdPct(85.4), 85);
});

test('evaluateMonthlyBudget handles unset, on_track, approaching, and exceeded states', () => {
  const unset = evaluateMonthlyBudget({ spent: 9553, target: null });
  assert.equal(unset.status, 'unset');
  assert.equal(unset.hasBudget, false);

  const onTrack = evaluateMonthlyBudget({
    spent: 9553,
    target: 20000,
    alertThresholdPct: 80,
    monthKey: '2026-12',
    now: new Date(2026, 11, 15),
  });
  assert.equal(onTrack.status, 'on_track');
  assert.equal(onTrack.isApproaching, false);
  assert.equal(onTrack.isExceeded, false);
  assert.equal(onTrack.percentUsed, 47.8);
  assert.equal(onTrack.remaining, 10447);
  assert.equal(onTrack.overage, 0);

  const approaching = evaluateMonthlyBudget({
    spent: 9553,
    target: 11000,
    alertThresholdPct: 80,
  });
  assert.equal(approaching.status, 'approaching');
  assert.equal(approaching.isApproaching, true);
  assert.equal(approaching.isExceeded, false);
  assert.equal(approaching.percentUsed, 86.8);
  assert.equal(approaching.remaining, 1447);

  const exactThreshold = evaluateMonthlyBudget({
    spent: 8000,
    target: 10000,
    alertThresholdPct: 80,
  });
  assert.equal(exactThreshold.status, 'approaching');
  assert.equal(exactThreshold.isApproaching, true);

  const exceeded = evaluateMonthlyBudget({
    spent: 9553,
    target: 8000,
    alertThresholdPct: 80,
  });
  assert.equal(exceeded.status, 'exceeded');
  assert.equal(exceeded.isExceeded, true);
  assert.equal(exceeded.isApproaching, false);
  assert.equal(exceeded.barPercent, 100);
  assert.equal(exceeded.percentUsed, 119.4);
  assert.equal(exceeded.remaining, 0);
  assert.equal(exceeded.overage, 1553);
});

test('computeMonthElapsedPct handles past, current, future, and ALL months', () => {
  const now = new Date(2026, 11, 15); // Dec 15, 2026 (31 days -> ~48.4%)
  assert.equal(computeMonthElapsedPct('ALL', now), null);
  assert.equal(computeMonthElapsedPct('2026-11', now), 100);
  assert.equal(computeMonthElapsedPct('2027-01', now), 0);
  assert.equal(computeMonthElapsedPct('2026-12', now), 48.4);
});

test('computeCategoryBudgetImpacts calculates percentage of monthly budget consumed per category', () => {
  const impacts = computeCategoryBudgetImpacts(
    [
      { category: 'Shopping', amount: 5949, count: 2 },
      { category: 'Bills & Utilities', amount: 1299, count: 1 },
    ],
    10000
  );
  assert.equal(impacts.length, 2);
  assert.equal(impacts[0].budgetPercent, 59.5);
  assert.equal(impacts[1].budgetPercent, 13);
});
