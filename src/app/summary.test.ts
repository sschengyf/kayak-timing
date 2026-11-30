import { describe, expect, it } from 'vitest';
import type { Location } from '#/locations/index.js';
import type { Settings } from '#/settings/index.js';
import { describeLocation, describeSettings } from './summary.js';

const location: Location = {
  id: 'hahei-beach',
  name: 'Hahei Beach',
  latitude: -36.957,
  longitude: 175.8,
  timezone: undefined,
  tideSource: undefined,
  minTideM: undefined,
  avoidWindFrom: [],
  thresholds: {
    beforeMinutes: 60,
    afterMinutes: 60,
    maxWindKmh: 12,
    maxGustKmh: 25,
    maxPrecipPct: 30,
    minVisibilityM: 2000,
    minAirTempC: undefined,
  },
  overrides: ['maxWindKmh'],
  source: 'config',
  expires: undefined,
  paused: false,
};

describe('describeLocation', () => {
  it('shows what the user needs to check in one line', () => {
    expect(describeLocation(location, 'active')).toBe(
      'hahei-beach "Hahei Beach" (-36.957, 175.8) | active | from config.toml | timezone: from coordinates | tides: auto | overrides: max_wind_kmh=12',
    );
  });

  it('adds the optional parts only when set', () => {
    const holidaySpot: Location = {
      ...location,
      source: 'runtime',
      timezone: 'Australia/Brisbane',
      minTideM: 1.2,
      avoidWindFrom: [{ from: 45, to: 135, maxKmh: 8 }],
      overrides: [],
      expires: '2027-01-15',
    };
    expect(describeLocation(holidaySpot, 'paused')).toBe(
      'hahei-beach "Hahei Beach" (-36.957, 175.8) | paused | from locations.json | timezone: Australia/Brisbane | tides: auto | min tide 1.2 m | 1 wind sector(s) | thresholds: defaults | expires 2027-01-15',
    );
  });
});

describe('describeSettings', () => {
  it('lists the rest-day rules and availability', () => {
    const settings: Settings = {
      restDaysOnly: true,
      restDaysOnlySource: 'config',
      holidayRegion: 'NZ-AUK',
      extraRestDays: [],
      availability: {
        workday: [
          { startMinute: 360, endMinute: 510 },
          { startMinute: 1020, endMinute: 1260 },
        ],
        restDay: [{ startMinute: 0, endMinute: 1440 }],
      },
    };
    expect(describeSettings(settings)).toBe(
      'rest days only: on (from config.toml); holiday region: NZ-AUK; extra rest days: none; available on workdays: 06:00-08:30, 17:00-21:00; on rest days: 00:00-24:00',
    );
  });
});
