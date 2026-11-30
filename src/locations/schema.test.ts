import { describe, expect, it } from 'vitest';
import {
  ConfigLocationSchema,
  DefaultsSchema,
  LocationsFileSchema,
  RuntimeLocationSchema,
  THRESHOLD_KEYS,
} from './schema.js';

const brownsBay = { id: 'browns-bay', name: 'Browns Bay', latitude: -36.716, longitude: 174.75 };

const messagesOf = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.error?.issues.map((issue) => issue.message) ?? [];

describe('DefaultsSchema', () => {
  it('fills in the defaults confirmed by the user', () => {
    expect(DefaultsSchema.parse({})).toEqual({
      beforeMinutes: 60,
      afterMinutes: 60,
      maxWindKmh: 15,
      maxGustKmh: 25,
      maxPrecipPct: 30,
      minVisibilityM: 2000,
    });
  });

  it('refuses min_tide_m, which only makes sense per location', () => {
    expect(messagesOf(DefaultsSchema.safeParse({ minTideM: 2.5 }))).toEqual([
      'min_tide_m can only be set on a single location, not in [defaults]',
    ]);
  });
});

describe('ConfigLocationSchema', () => {
  it('accepts a minimal location and any threshold override', () => {
    expect(ConfigLocationSchema.parse({ ...brownsBay, maxWindKmh: 12 })).toEqual({
      ...brownsBay,
      maxWindKmh: 12,
      avoidWindFrom: [],
    });
  });

  it('checks ids, names, coordinates and timezones', () => {
    for (const bad of [
      { id: 'Browns Bay' },
      { id: 'browns--bay' },
      { id: '-browns' },
      { name: 'Browns\nBay' },
      { name: '' },
      { name: '   ' },
      { name: 'Browns Bay' }, // line separator
      { name: 'Browns‮Bay' }, // right-to-left override
      { name: 'Browns​Bay' }, // zero-width space
      { latitude: -91 },
      { longitude: 181 },
      { timezone: 'Auckland' },
      { tideSource: 'worldtides' },
    ]) {
      expect(
        ConfigLocationSchema.safeParse({ ...brownsBay, ...bad }).success,
        JSON.stringify(bad),
      ).toBe(false);
    }
  });

  it('allows min_tide_m and wind sectors, including one wrapping past north', () => {
    const parsed = ConfigLocationSchema.parse({
      ...brownsBay,
      minTideM: 2.5,
      avoidWindFrom: [{ from: 315, to: 45, maxKmh: 8 }],
    });
    expect(parsed.minTideM).toBe(2.5);
    expect(parsed.avoidWindFrom).toEqual([{ from: 315, to: 45, maxKmh: 8 }]);
  });

  it('does not take an expiry date; only runtime locations expire', () => {
    expect(ConfigLocationSchema.safeParse({ ...brownsBay, expires: '2027-01-15' }).success).toBe(
      false,
    );
    expect(RuntimeLocationSchema.parse({ ...brownsBay, expires: '2027-01-15' }).expires).toBe(
      '2027-01-15',
    );
  });
});

describe('THRESHOLD_KEYS', () => {
  it('lists every [defaults] key except min_tide_m, so no threshold is left out', () => {
    expect([...THRESHOLD_KEYS].sort()).toEqual(
      Object.keys(DefaultsSchema.shape)
        .filter((key) => key !== 'minTideM')
        .sort(),
    );
  });
});

describe('LocationsFileSchema', () => {
  it('needs a version and defaults the lists', () => {
    expect(LocationsFileSchema.parse({ version: 1 })).toEqual({
      version: 1,
      locations: [],
      paused: [],
    });
    expect(LocationsFileSchema.safeParse({ locations: [] }).success).toBe(false);
  });
});
