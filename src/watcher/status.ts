import type { SnapshotEntry } from './snapshot.js';

export type LocationStatus = 'ok' | 'stale' | 'error';

const HOUR_MS = 60 * 60 * 1000;

/**
 * Decided when read, from the wall clock, so a location turns to error once
 * max_stale_hours pass without a success even if refreshing itself is stuck.
 * An error location shows no windows.
 */
export function locationStatus(
  entry: Pick<SnapshotEntry, 'lastSuccessAt' | 'error'>,
  now: Date,
  maxStaleHours: number,
): LocationStatus {
  if (entry.lastSuccessAt === null) return 'error';
  if (now.getTime() - entry.lastSuccessAt > maxStaleHours * HOUR_MS) return 'error';
  return entry.error === null ? 'ok' : 'stale';
}
