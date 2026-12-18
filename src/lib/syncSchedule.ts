const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function getLocalDateKey(dateInput: Date | string = new Date()): string {
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(date.getTime())) {
    const fallback = new Date();
    return `${fallback.getFullYear()}-${String(fallback.getMonth() + 1).padStart(2, '0')}-${String(fallback.getDate()).padStart(2, '0')}`;
  }
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function isDailySyncDue(params: {
  lastSyncedAt?: string | null;
  lastDailySyncDate?: string | null;
  autoDailySync?: boolean;
  now?: Date;
}): boolean {
  if (params.autoDailySync === false) {
    return false;
  }

  const now = params.now ?? new Date();
  const todayKey = getLocalDateKey(now);

  const explicitDate =
    params.lastDailySyncDate && DATE_KEY_PATTERN.test(params.lastDailySyncDate)
      ? params.lastDailySyncDate
      : null;

  if (!params.lastSyncedAt && !explicitDate) {
    return true;
  }

  const parsedLastSync = params.lastSyncedAt ? new Date(params.lastSyncedAt) : null;
  const hasValidLastSync = parsedLastSync !== null && !Number.isNaN(parsedLastSync.getTime());

  const lastDateKey = explicitDate ?? (hasValidLastSync ? getLocalDateKey(parsedLastSync) : null);
  if (!lastDateKey) {
    return true;
  }

  if (lastDateKey < todayKey) {
    return true;
  }

  if (hasValidLastSync && now.getTime() - parsedLastSync.getTime() >= ONE_DAY_MS) {
    return true;
  }

  return false;
}

export function getDailySyncLookback(
  lastSyncedAt?: string | null,
  now: Date = new Date()
): '7d' | '30d' {
  if (!lastSyncedAt) return '30d';
  const lastTime = new Date(lastSyncedAt).getTime();
  if (Number.isNaN(lastTime)) return '30d';
  const elapsedDays = (now.getTime() - lastTime) / ONE_DAY_MS;
  return elapsedDays <= 6 ? '7d' : '30d';
}

export function msUntilNextDailySyncCheck(now: Date = new Date()): number {
  const nextMidnight = new Date(now);
  nextMidnight.setHours(24, 2, 0, 0);
  const diff = nextMidnight.getTime() - now.getTime();
  const sixHoursMs = 6 * 60 * 60 * 1000;
  return Math.max(60_000, Math.min(diff, sixHoursMs));
}

export function formatSyncRecencyLabel(
  lastSyncedAt?: string | null,
  now: Date = new Date()
): string {
  if (!lastSyncedAt) return 'Not synced yet';
  const parsed = new Date(lastSyncedAt);
  if (Number.isNaN(parsed.getTime())) return 'Not synced yet';

  const todayKey = getLocalDateKey(now);
  const syncKey = getLocalDateKey(parsed);
  if (syncKey === todayKey) {
    return `Synced today · ${parsed.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (syncKey === getLocalDateKey(yesterday)) {
    return 'Synced yesterday';
  }

  return `Last synced ${parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
  })}`;
}
