import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatSyncRecencyLabel,
  getDailySyncLookback,
  getLocalDateKey,
  isDailySyncDue,
  msUntilNextDailySyncCheck,
} from './syncSchedule';

test('isDailySyncDue returns true when never synced and false when disabled', () => {
  assert.equal(isDailySyncDue({ lastSyncedAt: null, lastDailySyncDate: null }), true);
  assert.equal(
    isDailySyncDue({ lastSyncedAt: null, lastDailySyncDate: null, autoDailySync: false }),
    false
  );
});

test('isDailySyncDue returns false when already synced earlier on the same local day', () => {
  const morning = new Date(2026, 11, 14, 8, 30, 0);
  const evening = new Date(2026, 11, 14, 21, 15, 0);
  assert.equal(
    isDailySyncDue({
      lastSyncedAt: morning.toISOString(),
      lastDailySyncDate: getLocalDateKey(morning),
      now: evening,
    }),
    false
  );
});

test('isDailySyncDue returns true on the next calendar day or after 24 hours', () => {
  const lateLastNight = new Date(2026, 11, 14, 23, 45, 0);
  const earlyNextMorning = new Date(2026, 11, 15, 0, 10, 0);
  assert.equal(
    isDailySyncDue({
      lastSyncedAt: lateLastNight.toISOString(),
      lastDailySyncDate: getLocalDateKey(lateLastNight),
      now: earlyNextMorning,
    }),
    true
  );

  const sameDayKeyButOldTimestamp = new Date(2026, 11, 13, 10, 0, 0);
  const twentyFiveHoursLater = new Date(2026, 11, 14, 11, 0, 0);
  assert.equal(
    isDailySyncDue({
      lastSyncedAt: sameDayKeyButOldTimestamp.toISOString(),
      now: twentyFiveHoursLater,
    }),
    true
  );
});

test('getDailySyncLookback chooses 7d for recent syncs and 30d for stale or first syncs', () => {
  const now = new Date(2026, 11, 14, 12, 0, 0);
  const twoDaysAgo = new Date(2026, 11, 12, 12, 0, 0).toISOString();
  const tenDaysAgo = new Date(2026, 11, 4, 12, 0, 0).toISOString();

  assert.equal(getDailySyncLookback(null, now), '30d');
  assert.equal(getDailySyncLookback(twoDaysAgo, now), '7d');
  assert.equal(getDailySyncLookback(tenDaysAgo, now), '30d');
});

test('msUntilNextDailySyncCheck and formatSyncRecencyLabel return valid outputs', () => {
  const now = new Date(2026, 11, 14, 10, 0, 0);
  const ms = msUntilNextDailySyncCheck(now);
  assert.ok(ms >= 60_000 && ms <= 6 * 60 * 60 * 1000);
  assert.equal(formatSyncRecencyLabel(null, now), 'Not synced yet');
  assert.ok(formatSyncRecencyLabel(now.toISOString(), now).startsWith('Synced today'));
});
