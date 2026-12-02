import { ok, type Result } from '#/infra/index.js';
import {
  type ConfigLocation,
  type DefaultsConfig,
  type Location,
  type LocationsFile,
  mergeLocations,
  type RuntimeLocation,
  writeLocationsFile,
} from '#/locations/index.js';
import {
  type AvailabilityConfig,
  effectiveSettings,
  type RestDaysConfig,
  type Settings,
  type SettingsFile,
  writeSettingsFile,
} from '#/settings/index.js';

export interface StoreOptions {
  dataDir: string;
  configLocations: readonly ConfigLocation[];
  defaults: DefaultsConfig;
  restDays: RestDaysConfig;
  availability: AvailabilityConfig | undefined;
  locationsFile: LocationsFile | undefined;
  settingsFile: SettingsFile | undefined;
}

/** A change the request cannot make; the status is the HTTP status to answer with. */
export interface Refusal {
  status: 404 | 409;
  reason: string;
}

export type Change<T> = { ok: true; data: T } | ({ ok: false } & Refusal);

export interface Store {
  locations(): readonly Location[];
  settings(): Settings;
  putLocation(entry: RuntimeLocation): Promise<Change<'created' | 'replaced'>>;
  setPaused(id: string, paused: boolean): Promise<Change<'changed' | 'unchanged'>>;
  deleteLocation(id: string): Promise<Change<void>>;
  setRestDaysOnly(value: boolean): Promise<void>;
}

const refuse = (status: Refusal['status'], reason: string): Change<never> => ({
  ok: false,
  status,
  reason,
});

const done = <T>(data: T): Change<T> => ({ ok: true, data });

const notFound = (id: string) => refuse(404, `location "${id}" not found`);

/**
 * The locations and settings in effect, changed at runtime through the API.
 * Each change writes its file first and only then replaces what is in memory,
 * so a failed write (it throws) changes nothing. The caller runs changes one
 * at a time (the watcher queue).
 */
export function createStore(options: StoreOptions): Result<Store> {
  const merge = (file: LocationsFile) =>
    mergeLocations(options.configLocations, file, options.defaults);
  const settingsFrom = (file: SettingsFile | undefined) =>
    effectiveSettings(options.restDays, options.availability, file);

  let locationsFile: LocationsFile = options.locationsFile ?? {
    version: 1,
    locations: [],
    paused: [],
  };
  const initial = merge(locationsFile);
  if (!initial.ok) return initial;
  let locations = initial.data;
  let settings = settingsFrom(options.settingsFile);

  const configIds = new Set(options.configLocations.map((entry) => entry.id));

  async function saveLocations(file: LocationsFile): Promise<void> {
    const merged = merge(file);
    // The checks before every change rule this out; a failure here is a bug.
    if (!merged.ok) throw new Error(merged.reason);
    await writeLocationsFile(options.dataDir, file);
    locationsFile = file;
    locations = merged.data;
  }

  return ok({
    locations: () => locations,
    settings: () => settings,

    async putLocation(entry) {
      if (configIds.has(entry.id)) {
        return refuse(
          409,
          `location "${entry.id}" is defined in config.toml; change it there instead`,
        );
      }
      const exists = locationsFile.locations.some((item) => item.id === entry.id);
      await saveLocations({
        ...locationsFile,
        locations: exists
          ? locationsFile.locations.map((item) => (item.id === entry.id ? entry : item))
          : [...locationsFile.locations, entry],
      });
      return done(exists ? 'replaced' : 'created');
    },

    async setPaused(id, paused) {
      const location = locations.find((item) => item.id === id);
      if (location === undefined) return notFound(id);
      if (location.paused === paused) return done('unchanged');
      const others = locationsFile.paused.filter((item) => item !== id);
      await saveLocations({ ...locationsFile, paused: paused ? [...others, id] : others });
      return done('changed');
    },

    async deleteLocation(id) {
      if (configIds.has(id)) {
        return refuse(409, `location "${id}" is defined in config.toml; remove it there instead`);
      }
      if (!locationsFile.locations.some((item) => item.id === id)) return notFound(id);
      await saveLocations({
        ...locationsFile,
        locations: locationsFile.locations.filter((item) => item.id !== id),
        paused: locationsFile.paused.filter((item) => item !== id),
      });
      return done(undefined);
    },

    async setRestDaysOnly(value) {
      const file: SettingsFile = { version: 1, restDaysOnly: value };
      await writeSettingsFile(options.dataDir, file);
      settings = settingsFrom(file);
    },
  });
}
