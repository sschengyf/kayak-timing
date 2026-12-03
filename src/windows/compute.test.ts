import { describe, expect, it } from 'vitest';
import {
  at,
  baseInput,
  GOOD_HOUR,
  high,
  hoursBetween,
  low,
  sunDays,
} from '../../test/windows-data.js';
import { computeWindows, coveredHours, windowId } from './compute.js';
import type { WindowInput } from './types.js';

// Saturday 5 December 2026, 10:14 in Auckland.
const SATURDAY = high('2026-12-05T10:14', 3.1);
const FRIDAY = high('2026-12-04T10:30');

const run = (overrides: Partial<WindowInput>) => computeWindows(baseInput(overrides));
const ids = (overrides: Partial<WindowInput>) => run(overrides).windows.map((window) => window.id);
const reasons = (overrides: Partial<WindowInput>) =>
  run(overrides).rejected.flatMap((rejected) => rejected.reasons);

/** The base weather with some hours changed, by local start time. */
function weatherWith(changes: Record<string, Partial<typeof GOOD_HOUR> | 'missing'>) {
  const base = baseInput().weather;
  const byTime = new Map(Object.entries(changes).map(([local, change]) => [at(local), change]));
  return {
    ...base,
    hourly: base.hourly.flatMap((hour) => {
      const change = byTime.get(hour.time);
      if (change === 'missing') return [];
      return [{ ...hour, ...change }];
    }),
  };
}

describe('computeWindows', () => {
  it('finds a window around a daytime high tide on a rest day', () => {
    const { windows, rejected } = run({ tides: [low('2026-12-05T04:00'), SATURDAY] });
    expect(rejected).toEqual([]);
    expect(windows).toHaveLength(1);
    const [window] = windows;
    expect(window).toMatchObject({
      id: 'browns-bay:2026-12-04T21:14Z',
      start: at('2026-12-05T09:14'),
      end: at('2026-12-05T11:14'),
      highTide: { time: at('2026-12-05T10:14'), heightM: 3.1 },
      sunrise: at('2026-12-05T05:58'),
      sunset: at('2026-12-05T20:31'),
      startsBeforeSunrise: false,
      endsAfterSunset: false,
      day: { type: 'rest_day', reason: 'weekend' },
      windKmh: { min: 8, max: 8 },
      maxGustKmh: 15,
      windFrom: ['SW'],
      maxPrecipPct: 5,
      airTempC: { min: 18, max: 18 },
      minVisibilityM: 24_000,
      weatherCodes: [1],
      checks: { visibility: 'ok' },
    });
    // Covered hours: floor(09:14) to ceil(11:14).
    expect(window?.hours.map((hour) => hour.time)).toEqual(
      ['09', '10', '11', '12'].map((hour) => at(`2026-12-05T${hour}:00`)),
    );
  });

  describe('rest days', () => {
    it('leaves out workdays while rest_days_only is on, and keeps them when off', () => {
      expect(reasons({ tides: [FRIDAY] })).toEqual(['workday (rest days only)']);
      const settings = { ...baseInput().settings, restDaysOnly: false };
      const windows = run({ tides: [FRIDAY], settings }).windows;
      expect(windows.map((window) => window.day)).toEqual([{ type: 'workday' }]);
    });

    it('counts public holidays and extra rest days as rest days', () => {
      const holidays = [{ date: '2026-12-04', name: 'Auckland Anniversary Day' }];
      expect(run({ tides: [FRIDAY], holidays }).windows[0]?.day).toEqual({
        type: 'rest_day',
        reason: 'holiday',
        holidayName: 'Auckland Anniversary Day',
      });
      const settings = { ...baseInput().settings, extraRestDays: ['2026-12-04'] };
      expect(run({ tides: [FRIDAY], settings }).windows[0]?.day).toEqual({
        type: 'rest_day',
        reason: 'extra',
      });
    });

    it('goes by weekends and extra days only when holidays are unavailable', () => {
      expect(ids({ tides: [FRIDAY, SATURDAY], holidays: undefined })).toEqual([
        'browns-bay:2026-12-04T21:14Z',
      ]);
      const settings = { ...baseInput().settings, extraRestDays: ['2026-12-04'] };
      expect(ids({ tides: [FRIDAY], holidays: undefined, settings })).toHaveLength(1);
    });

    it('uses the rest-day times on a public holiday', () => {
      const settings = {
        ...baseInput().settings,
        restDaysOnly: false,
        availability: {
          workday: [{ startMinute: 360, endMinute: 510 }], // 06:00-08:30
          restDay: [{ startMinute: 0, endMinute: 1440 }],
        },
      };
      expect(reasons({ tides: [FRIDAY], settings })).toEqual([
        '09:30-11:30 outside available times',
      ]);
      const holidays = [{ date: '2026-12-04', name: 'Some Day' }];
      expect(run({ tides: [FRIDAY], settings, holidays }).windows).toHaveLength(1);
    });
  });

  describe('daylight', () => {
    it('leaves out high tides before sunrise or after sunset', () => {
      const tides = [high('2026-12-05T05:30'), high('2026-12-05T21:00')];
      expect(reasons({ tides })).toEqual([
        'high tide before sunrise (05:58)',
        'high tide after sunset (20:31)',
      ]);
    });

    it('keeps a high tide exactly at sunrise or sunset and flags the window', () => {
      const tides = [high('2026-12-05T05:58'), high('2026-12-06T20:31')];
      const { windows } = run({ tides });
      expect(windows.map((window) => [window.startsBeforeSunrise, window.endsAfterSunset])).toEqual(
        [
          [true, false],
          [false, true],
        ],
      );
    });

    it('needs sunrise and sunset for the day', () => {
      const weather = { ...baseInput().weather, daily: sunDays(['2026-12-04']) };
      expect(reasons({ tides: [SATURDAY], weather })).toEqual(['no sunrise/sunset data']);
    });
  });

  it('needs the whole window inside an available time range', () => {
    const settings = {
      ...baseInput().settings,
      availability: {
        workday: [],
        restDay: [
          { startMinute: 600, endMinute: 720 }, // 10:00-12:00
          { startMinute: 540, endMinute: 675 }, // 09:00-11:15
        ],
      },
    };
    expect(run({ tides: [SATURDAY], settings }).windows).toHaveLength(1);
    const tight = {
      ...settings,
      availability: { workday: [], restDay: [{ startMinute: 600, endMinute: 720 }] },
    };
    expect(reasons({ tides: [SATURDAY], settings: tight })).toEqual([
      '09:14-11:14 outside available times',
    ]);
  });

  describe('weather in every covered hour', () => {
    it('leaves out a window with one bad hour, naming the hour', () => {
      const weather = weatherWith({ '2026-12-05T12:00': { windKmh: 20, gustKmh: 30 } });
      expect(reasons({ tides: [SATURDAY], weather })).toEqual([
        '12:00 wind 20 km/h from SW > 15',
        '12:00 gusts 30 km/h > 25',
      ]);
    });

    it('treats a missing hour or a missing reading as not good enough', () => {
      expect(
        reasons({ tides: [SATURDAY], weather: weatherWith({ '2026-12-05T10:00': 'missing' }) }),
      ).toEqual(['10:00 no weather data']);
      expect(
        reasons({
          tides: [SATURDAY],
          weather: weatherWith({ '2026-12-05T09:00': { gustKmh: null, visibilityM: null } }),
        }),
      ).toEqual(['09:00 no gusts, visibility data']);
    });

    it('skips visibility when the model has none for this location', () => {
      const base = baseInput().weather;
      const weather = {
        ...base,
        hourly: base.hourly.map((hour) => ({ ...hour, visibilityM: null })),
      };
      const [window] = run({ tides: [SATURDAY], weather }).windows;
      expect(window?.checks).toEqual({ visibility: 'unavailable' });
      expect(window?.minVisibilityM).toBeNull();
    });

    it('refuses every thunderstorm code', () => {
      for (const weatherCode of [95, 96, 99]) {
        const weather = weatherWith({ '2026-12-05T10:00': { weatherCode } });
        expect(reasons({ tides: [SATURDAY], weather })).toEqual([
          `10:00 thunderstorm (code ${weatherCode})`,
        ]);
      }
    });

    it('lets values exactly at a limit pass', () => {
      const weather = weatherWith({
        '2026-12-05T09:00': { windKmh: 15, gustKmh: 25, precipPct: 30, visibilityM: 2000 },
      });
      const location = { ...baseInput().location, minTideM: 3.1 };
      expect(run({ tides: [SATURDAY], weather, location }).windows).toHaveLength(1);
    });

    it('refuses thunderstorms, rain and fog', () => {
      const weather = weatherWith({
        '2026-12-05T09:00': { weatherCode: 95 },
        '2026-12-05T10:00': { precipPct: 40 },
        '2026-12-05T11:00': { visibilityM: 800 },
      });
      expect(reasons({ tides: [SATURDAY], weather })).toEqual([
        '09:00 thunderstorm (code 95)',
        '10:00 rain chance 40% > 30',
        '11:00 visibility 800 m < 2000',
      ]);
    });

    it('applies a lower limit for wind from a sector, also one wrapping past north', () => {
      const location = {
        ...baseInput().location,
        avoidWindFrom: [{ from: 315, to: 45, maxKmh: 5 }],
      };
      expect(run({ tides: [SATURDAY], location }).windows).toHaveLength(1); // wind from 220°
      for (const windFromDeg of [350, 10]) {
        const weather = weatherWith({ '2026-12-05T10:00': { windFromDeg } });
        expect(reasons({ tides: [SATURDAY], location, weather })).toEqual([
          '10:00 wind 8 km/h from N > 5',
        ]);
      }
    });

    it('uses the thresholds the location overrides', () => {
      const base = baseInput().location;
      const location = { ...base, thresholds: { ...base.thresholds, maxWindKmh: 6 } };
      expect(reasons({ tides: [SATURDAY], location })).toEqual(
        ['09:00', '10:00', '11:00', '12:00'].map((hour) => `${hour} wind 8 km/h from SW > 6`),
      );
    });

    it('sizes the window with the location before and after minutes', () => {
      const base = baseInput().location;
      const location = {
        ...base,
        thresholds: { ...base.thresholds, beforeMinutes: 30, afterMinutes: 90 },
      };
      const [window] = run({ tides: [SATURDAY], location }).windows;
      expect([window?.start, window?.end]).toEqual([
        at('2026-12-05T09:44'),
        at('2026-12-05T11:44'),
      ]);
    });
  });

  describe('optional limits', () => {
    it('checks min_tide_m only when set', () => {
      const location = { ...baseInput().location, minTideM: 3.2 };
      expect(reasons({ tides: [SATURDAY], location })).toEqual(['high tide 3.1 m < min 3.2 m']);
      expect(run({ tides: [SATURDAY] }).windows).toHaveLength(1);
    });

    it('checks min_air_temp_c only when set, then needing the temperature', () => {
      const base = baseInput().location;
      const location = { ...base, thresholds: { ...base.thresholds, minAirTempC: 20 } };
      expect(reasons({ tides: [SATURDAY], location })).toEqual(
        ['09:00', '10:00', '11:00', '12:00'].map((hour) => `${hour} air 18 °C < 20`),
      );
      const noTemp = weatherWith({ '2026-12-05T09:00': { airTempC: null } });
      expect(run({ tides: [SATURDAY], weather: noTemp }).windows[0]?.airTempC).toBeNull();
      const warm = { ...location, thresholds: { ...location.thresholds, minAirTempC: 15 } };
      expect(reasons({ tides: [SATURDAY], location: warm, weather: noTemp })).toEqual([
        '09:00 no air temperature data',
      ]);
    });
  });

  describe('range', () => {
    it('covers today and the next forecast_days - 1 days, skipping windows already over', () => {
      const tides = [
        high('2026-12-04T07:30'), // runs until 08:30, after now (08:00)
        high('2026-12-04T06:00'), // ended at 07:00
        high('2026-12-06T12:00'),
        high('2026-12-07T12:00'), // Monday: beyond 3 days
      ];
      const settings = { ...baseInput().settings, restDaysOnly: false };
      expect(ids({ tides, settings })).toEqual([
        'browns-bay:2026-12-03T18:30Z',
        'browns-bay:2026-12-05T23:00Z',
      ]);
    });

    it('judges a late window on the last day with the next morning hours', () => {
      const weather = {
        ...baseInput().weather,
        daily: sunDays(['2026-12-04', '2026-12-05', '2026-12-06'], '05:58', '23:50'),
      };
      // Ends at 23:40, so the covered hours run to Monday 00:00.
      const [window] = run({ tides: [high('2026-12-06T22:40')], weather }).windows;
      expect(window?.hours.at(-1)?.time).toBe(at('2026-12-07T00:00'));
    });

    it('gives the same id whichever day the tides were fetched from', () => {
      const fromFriday = [FRIDAY, low('2026-12-04T16:40'), SATURDAY];
      const fromSaturday = [SATURDAY, low('2026-12-05T16:30')];
      const later = { now: new Date(at('2026-12-05T08:00')) };
      expect(ids({ tides: fromFriday })).toEqual(ids({ tides: fromSaturday, ...later }));
      expect(windowId('browns-bay', at('2026-12-05T10:14'))).toBe('browns-bay:2026-12-04T21:14Z');
    });
  });

  describe('daylight-saving days', () => {
    // NZ clocks go forward at 02:00 on 27 September 2026 and back at 03:00 on 5 April 2026.
    it('judges availability by the wall clock on the day clocks go forward', () => {
      const tides = [high('2026-09-27T03:30')]; // window 01:30 NZST to 04:30 NZDT
      const weather = {
        hourly: hoursBetween('2026-09-26T00:00', '2026-09-29T00:00'),
        daily: sunDays(['2026-09-26', '2026-09-27', '2026-09-28'], '00:00', '23:59'),
      };
      const now = new Date(at('2026-09-26T08:00'));
      const settings = (startMinute: number) => ({
        ...baseInput().settings,
        availability: { workday: [], restDay: [{ startMinute, endMinute: 300 }] },
      });
      const accepted = run({ tides, weather, now, settings: settings(60) });
      expect(accepted.windows).toHaveLength(1);
      // 01:00 NZST, then 03:00 and 04:00 NZDT; 02:00 does not exist that day; plus 05:00.
      expect(accepted.windows[0]?.hours).toHaveLength(4);
      expect(reasons({ tides, weather, now, settings: settings(120) })).toEqual([
        '01:30-04:30 outside available times',
      ]);
    });

    it('judges availability by the wall clock on the day clocks go back', () => {
      // 02:30 NZDT, the first of the two 02:30s; the window runs 01:30 NZDT to 02:30 NZST.
      const tides = [{ time: Date.UTC(2026, 3, 4, 13, 30), heightM: 2.8, type: 'high' as const }];
      const weather = {
        hourly: hoursBetween('2026-04-04T00:00', '2026-04-07T00:00'),
        daily: sunDays(['2026-04-04', '2026-04-05', '2026-04-06'], '00:00', '23:59'),
      };
      const now = new Date(at('2026-04-04T08:00'));
      // 01:00-03:00 holds 01:30-02:30 on the clock, though two hours pass.
      const settings = {
        ...baseInput().settings,
        availability: { workday: [], restDay: [{ startMinute: 60, endMinute: 180 }] },
      };
      const { windows } = run({ tides, weather, now, settings });
      expect(windows).toHaveLength(1);
      expect(windows[0]?.hours).toHaveLength(4);
    });

    it('counts the repeated hour on the day clocks go back', () => {
      const start = at('2026-04-05T01:30'); // NZDT
      const end = start + 2 * 3_600_000; // 02:30 NZST
      const hours = coveredHours(start, end, 'Pacific/Auckland');
      expect(hours.map((time) => new Date(time).toISOString())).toEqual([
        '2026-04-04T12:00:00.000Z', // 01:00 NZDT
        '2026-04-04T13:00:00.000Z', // 02:00 NZDT
        '2026-04-04T14:00:00.000Z', // 02:00 NZST
        '2026-04-04T15:00:00.000Z', // 03:00 NZST
      ]);
    });
  });
});
