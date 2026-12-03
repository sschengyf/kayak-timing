import { join } from 'node:path';
import { z } from 'zod';
import { type Logger, readCacheFile, writeCacheFile } from '#/infra/index.js';
import { GoodWindowSchema } from '#/windows/index.js';

const SnapshotEntrySchema = z.object({
  id: z.string(),
  /** null until the timezone is known (configured, or from a first successful weather fetch). */
  timezone: z.string().nullable(),
  /** UTC milliseconds. */
  lastAttemptAt: z.number(),
  lastSuccessAt: z.number().nullable(),
  /** Why the last attempt failed (English, redacted); null when it succeeded. */
  error: z.string().nullable(),
  /** From the last success; kept while later attempts fail. */
  windows: z.array(GoodWindowSchema),
});

/** data/snapshot.json: the last result for every active location. */
const SnapshotFileSchema = z.object({
  version: z.literal(1),
  holidays: z.enum(['ok', 'unavailable']),
  locations: z.array(SnapshotEntrySchema),
});

export type SnapshotEntry = z.output<typeof SnapshotEntrySchema>;
export type Snapshot = Omit<z.output<typeof SnapshotFileSchema>, 'version'>;

export const EMPTY_SNAPSHOT: Snapshot = { holidays: 'ok', locations: [] };

const snapshotPath = (dataDir: string) => join(dataDir, 'snapshot.json');

/** The saved snapshot; empty when there is none yet or it is corrupt (it is recalculated anyway). */
export async function readSnapshot(dataDir: string, log: Pick<Logger, 'warn'>): Promise<Snapshot> {
  const saved = await readCacheFile(
    snapshotPath(dataDir),
    SnapshotFileSchema,
    log,
    'recalculating',
  );
  if (saved === undefined) return EMPTY_SNAPSHOT;
  const { version, ...snapshot } = saved;
  return snapshot;
}

/** Never throws: a snapshot that cannot be written is rebuilt by the next refresh. */
export function writeSnapshot(
  dataDir: string,
  snapshot: Snapshot,
  log: Pick<Logger, 'warn'>,
): Promise<void> {
  return writeCacheFile(
    snapshotPath(dataDir),
    { version: 1, ...snapshot },
    log,
    'the next refresh writes it again',
  );
}

/** Only the entries for these locations, in this order. */
export function keepLocations(snapshot: Snapshot, ids: readonly string[]): Snapshot {
  const byId = new Map(snapshot.locations.map((entry) => [entry.id, entry]));
  return {
    ...snapshot,
    locations: ids.flatMap((id) => {
      const entry = byId.get(id);
      return entry === undefined ? [] : [entry];
    }),
  };
}
