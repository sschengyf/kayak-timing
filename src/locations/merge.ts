import { fail, ok, type Result } from '#/infra/index.js';
import {
  type ConfigLocation,
  type DefaultsConfig,
  type LocationsFile,
  type RuntimeLocation,
  THRESHOLD_KEYS,
  type ThresholdKey,
  type Thresholds,
  type WindSector,
} from './schema.js';

/** A location with its thresholds resolved; what the rest of the service works with. */
export interface Location {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  /** Set explicitly; otherwise found from the coordinates (stage 3). */
  timezone: string | undefined;
  tideSource: 'niwa' | undefined;
  minTideM: number | undefined;
  avoidWindFrom: readonly WindSector[];
  thresholds: Thresholds;
  /** Threshold names this location sets itself rather than taking from [defaults]. */
  overrides: readonly ThresholdKey[];
  source: 'config' | 'runtime';
  expires: string | undefined;
  paused: boolean;
}

function resolve(
  entry: ConfigLocation | RuntimeLocation,
  defaults: DefaultsConfig,
  source: Location['source'],
  paused: ReadonlySet<string>,
): Location {
  const overrides = THRESHOLD_KEYS.filter((key) => entry[key] !== undefined);
  // Built from the one threshold list, so a new threshold cannot be missed here.
  const thresholds = Object.fromEntries(
    THRESHOLD_KEYS.map((key) => [key, entry[key] ?? defaults[key]]),
  ) as Thresholds;
  return {
    id: entry.id,
    name: entry.name,
    latitude: entry.latitude,
    longitude: entry.longitude,
    timezone: entry.timezone,
    tideSource: entry.tideSource,
    minTideM: entry.minTideM,
    avoidWindFrom: entry.avoidWindFrom,
    thresholds,
    overrides,
    source,
    expires: 'expires' in entry ? entry.expires : undefined,
    paused: paused.has(entry.id),
  };
}

function firstDuplicate(ids: readonly string[]): string | undefined {
  return ids.find((id, index) => ids.indexOf(id) !== index);
}

/** Combines config.toml locations with those added at runtime; ids must be unique across both. */
export function mergeLocations(
  configLocations: readonly ConfigLocation[],
  file: LocationsFile | undefined,
  defaults: DefaultsConfig,
): Result<Location[]> {
  const runtimeLocations = file?.locations ?? [];
  const configDuplicate = firstDuplicate(configLocations.map((entry) => entry.id));
  if (configDuplicate) return fail(`Location id "${configDuplicate}" appears twice in config.toml`);
  const runtimeDuplicate = firstDuplicate(runtimeLocations.map((entry) => entry.id));
  if (runtimeDuplicate) {
    return fail(`Location id "${runtimeDuplicate}" appears twice in locations.json`);
  }
  const configIds = new Set(configLocations.map((entry) => entry.id));
  const clash = runtimeLocations.find((entry) => configIds.has(entry.id));
  if (clash) {
    return fail(
      `Location id "${clash.id}" is in both config.toml and locations.json; rename or remove one`,
    );
  }
  const paused = new Set(file?.paused ?? []);
  return ok([
    ...configLocations.map((entry) => resolve(entry, defaults, 'config', paused)),
    ...runtimeLocations.map((entry) => resolve(entry, defaults, 'runtime', paused)),
  ]);
}
