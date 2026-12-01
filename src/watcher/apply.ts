import type { Result } from '#/infra/index.js';
import type { GoodWindow } from '#/windows/index.js';
import { keepLocations, type Snapshot, type SnapshotEntry } from './snapshot.js';

/** What one location's refresh came to. */
export interface Outcome {
  id: string;
  timezone: string | null;
  windows: Result<GoodWindow[]>;
}

/** A success replaces the windows; a failure keeps the last good ones and records why. */
export function nextEntry(
  previous: SnapshotEntry | undefined,
  outcome: Outcome,
  now: Date,
): SnapshotEntry {
  const at = now.getTime();
  const { id, windows } = outcome;
  const timezone = outcome.timezone ?? previous?.timezone ?? null;
  if (windows.ok) {
    return {
      id,
      timezone,
      lastAttemptAt: at,
      lastSuccessAt: at,
      error: null,
      windows: windows.data,
    };
  }
  return {
    id,
    timezone,
    lastAttemptAt: at,
    lastSuccessAt: previous?.lastSuccessAt ?? null,
    error: windows.reason,
    windows: previous?.windows ?? [],
  };
}

/**
 * The snapshot after refreshing some locations. `activeIds` is every location
 * still being watched, in order: entries for any other id are dropped, and
 * entries not refreshed this time are kept as they were.
 */
export function applyOutcomes(
  snapshot: Snapshot,
  outcomes: readonly Outcome[],
  activeIds: readonly string[],
  holidays: Snapshot['holidays'],
  now: Date,
): Snapshot {
  const previous = new Map(snapshot.locations.map((entry) => [entry.id, entry]));
  const refreshed = outcomes.map((outcome) => nextEntry(previous.get(outcome.id), outcome, now));
  const untouched = snapshot.locations.filter(
    (entry) => !outcomes.some((outcome) => outcome.id === entry.id),
  );
  return keepLocations({ holidays, locations: [...refreshed, ...untouched] }, activeIds);
}
