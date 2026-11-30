import { describe, expect, it } from 'vitest';
import { mergeLocations } from './merge.js';
import { ConfigLocationSchema, DefaultsSchema, LocationsFileSchema } from './schema.js';

const defaults = DefaultsSchema.parse({ minAirTempC: 10 });
const config = [
  ConfigLocationSchema.parse({
    id: 'browns-bay',
    name: 'Browns Bay',
    latitude: -36.716,
    longitude: 174.75,
  }),
  ConfigLocationSchema.parse({
    id: 'hahei-beach',
    name: 'Hahei Beach',
    latitude: -36.957,
    longitude: 175.8,
    maxWindKmh: 12,
    minAirTempC: 14,
  }),
];
const holidaySpot = {
  id: 'noosa',
  name: 'Noosa',
  latitude: -26.39,
  longitude: 153.09,
  expires: '2027-01-15',
};

describe('mergeLocations', () => {
  it('resolves thresholds as location over defaults and records the overrides', () => {
    const result = mergeLocations(config, undefined, defaults);
    if (!result.ok) throw new Error(result.reason);
    const [browns, hahei] = result.data;
    expect(browns?.thresholds).toEqual({ ...defaults, minAirTempC: 10 });
    expect(browns?.overrides).toEqual([]);
    expect(hahei?.thresholds.maxWindKmh).toBe(12);
    expect(hahei?.thresholds.maxGustKmh).toBe(25);
    expect(hahei?.thresholds.minAirTempC).toBe(14);
    expect(hahei?.overrides).toEqual(['maxWindKmh', 'minAirTempC']);
    expect(browns).toMatchObject({ source: 'config', paused: false, expires: undefined });
  });

  it('adds runtime locations after config ones, with their expiry and paused state', () => {
    const file = LocationsFileSchema.parse({
      version: 1,
      locations: [holidaySpot],
      paused: ['browns-bay', 'no-longer-exists'],
    });
    const result = mergeLocations(config, file, defaults);
    if (!result.ok) throw new Error(result.reason);
    expect(result.data.map((location) => [location.id, location.source, location.paused])).toEqual([
      ['browns-bay', 'config', true],
      ['hahei-beach', 'config', false],
      ['noosa', 'runtime', false],
    ]);
    expect(result.data[2]?.expires).toBe('2027-01-15');
  });

  it('refuses an id used twice in config.toml', () => {
    const result = mergeLocations([config[0]!, config[0]!], undefined, defaults);
    expect(!result.ok && result.reason).toBe(
      'Location id "browns-bay" appears twice in config.toml',
    );
  });

  it('refuses an id used twice in locations.json', () => {
    const file = LocationsFileSchema.parse({ version: 1, locations: [holidaySpot, holidaySpot] });
    const result = mergeLocations(config, file, defaults);
    expect(!result.ok && result.reason).toBe('Location id "noosa" appears twice in locations.json');
  });

  it('refuses a runtime location that reuses a config id', () => {
    const file = LocationsFileSchema.parse({
      version: 1,
      locations: [{ ...holidaySpot, id: 'browns-bay' }],
    });
    const result = mergeLocations(config, file, defaults);
    expect(!result.ok && result.reason).toContain(
      '"browns-bay" is in both config.toml and locations.json',
    );
  });
});
