/** Read-only owner view of a native sync. Kept out of persisted HealthData and role summaries. */
export type MiHealthSnapshot = {
  schemaVersion: 1;
  source: 'xiaomi';
  date: string;
  syncedAt: number;
  steps: number | null;
  sleep: { date: string; start: string; end: string; minutes: number | null } | null;
  workouts: { date: string; start: string; minutes: number }[];
  workoutsTruncated: boolean;
};

export type MiHealthState = {
  phase: string;
  connected: boolean;
  busy: boolean;
  error: string | null;
  snapshot: MiHealthSnapshot | null;
};

const asObject = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const day = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value));
const time = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  && Number.isFinite(Date.parse(value));
const count = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

const phases = new Set([
  'DISCONNECTED', 'RESTORING', 'QR_LOADING', 'QR_WAITING', 'EXCHANGING',
  'CONNECTED', 'SYNCING', 'SYNCED', 'CLEARING', 'CANCELLED', 'FAILED',
]);

export function parseMiHealthState(raw: string): MiHealthState | null {
  try {
    const data = asObject(JSON.parse(raw));
    if (!data || typeof data.phase !== 'string' || !phases.has(data.phase)
      || typeof data.connected !== 'boolean' || typeof data.busy !== 'boolean') return null;
    return {
      phase: data.phase,
      connected: data.connected,
      busy: data.busy,
      error: typeof data.error === 'string' && /^[A-Z0-9_]{1,50}$/.test(data.error) ? data.error : null,
      snapshot: data.connected ? parseSnapshot(data.snapshot) : null,
    };
  } catch {
    return null;
  }
}

function parseSnapshot(raw: unknown): MiHealthSnapshot | null {
  const data = asObject(raw);
  if (!data || data.schemaVersion !== 1 || data.source !== 'xiaomi' || !day(data.date) || !count(data.syncedAt)
    || !Number.isFinite(new Date(data.syncedAt).getTime()) || !Array.isArray(data.workouts)) return null;
  const sleep = asObject(data.sleep);
  const validSleep = sleep && day(sleep.date) && time(sleep.start) && time(sleep.end)
    && sleep.end.startsWith(sleep.date + 'T') && Date.parse(sleep.end) > Date.parse(sleep.start)
    ? { date: sleep.date, start: sleep.start, end: sleep.end, minutes: count(sleep.minutes) ? sleep.minutes : null }
    : null;
  const seen = new Set<string>();
  const workouts: MiHealthSnapshot['workouts'] = [];
  for (const raw of data.workouts.slice(0, 200)) {
    const row = asObject(raw);
    if (!row || !day(row.date) || !time(row.start) || !row.start.startsWith(row.date + 'T') || !count(row.minutes)) continue;
    const key = `${Date.parse(row.start)}:${row.minutes}`;
    if (seen.has(key)) continue;
    seen.add(key);
    workouts.push({ date: row.date, start: row.start, minutes: row.minutes });
  }
  return {
    schemaVersion: 1, source: 'xiaomi', date: data.date, syncedAt: data.syncedAt,
    steps: count(data.steps) ? data.steps : null,
    sleep: validSleep, workouts, workoutsTruncated: data.workoutsTruncated === true,
  };
}
