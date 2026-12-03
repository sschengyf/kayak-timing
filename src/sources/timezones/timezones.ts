import { join } from 'node:path';
import { z } from 'zod';
import { type Logger, readCacheFile, writeCacheFile } from '#/infra/index.js';
import { type Location, sameCoordinates } from '#/locations/index.js';

const EntrySchema = z.strictObject({
  /** From the coordinates, as the weather source reported it. */
  timezone: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  /** The location's own timezone setting when this was recorded, to notice it changing. */
  configuredTimezone: z.string().optional(),
});

/** data/timezones.json: location id → timezone from its coordinates. */
const TimezonesFileSchema = z.strictObject({
  version: z.literal(1),
  locations: z.record(z.string(), EntrySchema),
});

export type TimezonesFile = z.output<typeof TimezonesFileSchema>;

type TimezoneLocation = Pick<Location, 'id' | 'latitude' | 'longitude' | 'timezone'>;

const FILE_NAME = 'timezones.json';
const EMPTY: TimezonesFile = { version: 1, locations: {} };

export async function readTimezones(deps: {
  dataDir: string;
  log: Pick<Logger, 'warn'>;
}): Promise<TimezonesFile> {
  return (
    (await readCacheFile(join(deps.dataDir, FILE_NAME), TimezonesFileSchema, deps.log)) ?? EMPTY
  );
}

export function writeTimezones(
  deps: { dataDir: string; log: Pick<Logger, 'warn'> },
  file: TimezonesFile,
): Promise<void> {
  return writeCacheFile(join(deps.dataDir, FILE_NAME), file, deps.log);
}

/**
 * Records the timezone the coordinates are in. A configured timezone that
 * disagrees usually means mistyped coordinates; the warning comes once, when
 * first seen or when either side changes, not on every refresh.
 */
export function recordTimezone(
  file: TimezonesFile,
  location: TimezoneLocation,
  coordinateTimezone: string,
): { file: TimezonesFile; warning: string | undefined } {
  const previous = file.locations[location.id];
  const entry = {
    timezone: coordinateTimezone,
    latitude: location.latitude,
    longitude: location.longitude,
    ...(location.timezone === undefined ? {} : { configuredTimezone: location.timezone }),
  };
  const mismatch = location.timezone !== undefined && location.timezone !== coordinateTimezone;
  const changed =
    previous?.timezone !== entry.timezone ||
    previous.configuredTimezone !== entry.configuredTimezone;
  const warning =
    mismatch && changed
      ? `${location.id}: timezone is set to ${location.timezone}, but its coordinates are in ${coordinateTimezone}; check the coordinates (latitude and longitude swapped?)`
      : undefined;
  return { file: { ...file, locations: { ...file.locations, [location.id]: entry } }, warning };
}

export type ResolvedTimezone = { timezone: string; source: 'config' | 'coordinates' };

/** The configured timezone, else the one recorded for the current coordinates. */
export function resolveTimezone(
  location: TimezoneLocation,
  file: TimezonesFile,
): ResolvedTimezone | undefined {
  if (location.timezone !== undefined) return { timezone: location.timezone, source: 'config' };
  const entry = file.locations[location.id];
  if (entry === undefined || !sameCoordinates(entry, location)) return undefined;
  return { timezone: entry.timezone, source: 'coordinates' };
}
