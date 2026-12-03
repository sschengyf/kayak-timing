import type { WindowResult } from '#/windows/index.js';
import type { SnapshotEntry } from './snapshot.js';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

const minute = (millis: number) => `${new Date(millis).toISOString().slice(0, 16)}Z`;

/** The log line for one location after a successful refresh. */
export function describeSuccess(id: string, result: WindowResult): string {
  const tides = result.windows.length + result.rejected.length;
  return `${id}: ${plural(tides, 'high tide')}, ${plural(result.windows.length, 'good window')}`;
}

/** The log line for one location whose refresh failed; `entry` is what the snapshot now holds. */
export function describeFailure(entry: SnapshotEntry, willRetry: boolean): string {
  const kept =
    entry.lastSuccessAt === null
      ? 'nothing to keep'
      : `keeping ${plural(entry.windows.length, 'window')} from ${minute(entry.lastSuccessAt)}`;
  const next = willRetry ? 'retrying in 60 s' : 'trying again next round';
  return `${entry.id}: failed (${entry.error ?? 'unknown error'}); ${kept}; ${next}`;
}
