import { DateTime } from 'luxon';
import type { DailySun, HourlyWeather, TideExtreme } from '#/sources/index.js';
import type { WindowInput } from '#/windows/index.js';

export const AUCKLAND = 'Pacific/Auckland';
const HOUR_MS = 3_600_000;

/** UTC milliseconds for a local time in Auckland, e.g. at('2026-12-05T10:14'). */
export const at = (local: string, zone = AUCKLAND) => DateTime.fromISO(local, { zone }).toMillis();

export const high = (local: string, heightM = 2.8, zone = AUCKLAND): TideExtreme => ({
  time: at(local, zone),
  heightM,
  type: 'high',
});

export const low = (local: string, heightM = 0.5): TideExtreme => ({
  time: at(local),
  heightM,
  type: 'low',
});

export const GOOD_HOUR: Omit<HourlyWeather, 'time'> = {
  windKmh: 8,
  windFromDeg: 220,
  gustKmh: 15,
  precipPct: 5,
  weatherCode: 1,
  visibilityM: 24_000,
  airTempC: 18,
};

/** Good weather every hour from one local time up to (not including) another. */
export function hoursBetween(fromLocal: string, toLocal: string, zone = AUCKLAND): HourlyWeather[] {
  const from = at(fromLocal, zone);
  const count = (at(toLocal, zone) - from) / HOUR_MS;
  return Array.from({ length: count }, (_, index) => ({
    ...GOOD_HOUR,
    time: from + index * HOUR_MS,
  }));
}

/** The same sunrise and sunset (local clock) on each date. */
export function sunDays(
  dates: readonly string[],
  sunrise = '05:58',
  sunset = '20:31',
  zone = AUCKLAND,
): DailySun[] {
  return dates.map((date) => ({
    date,
    sunrise: at(`${date}T${sunrise}`, zone),
    sunset: at(`${date}T${sunset}`, zone),
  }));
}

const ALL_DAY = [{ startMinute: 0, endMinute: 1440 }];

/** Friday 4 to Monday 7 December 2026 in Auckland, good weather throughout, rest days only. */
export function baseInput(overrides: Partial<WindowInput> = {}): WindowInput {
  return {
    location: {
      id: 'browns-bay',
      minTideM: undefined,
      avoidWindFrom: [],
      thresholds: {
        beforeMinutes: 60,
        afterMinutes: 60,
        maxWindKmh: 15,
        maxGustKmh: 25,
        maxPrecipPct: 30,
        minVisibilityM: 2000,
        minAirTempC: undefined,
      },
    },
    timezone: AUCKLAND,
    tides: [],
    weather: {
      hourly: hoursBetween('2026-12-04T00:00', '2026-12-08T00:00'),
      daily: sunDays(['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07']),
    },
    holidays: [],
    settings: {
      restDaysOnly: true,
      extraRestDays: [],
      availability: { workday: ALL_DAY, restDay: ALL_DAY },
    },
    // Friday 08:00.
    now: new Date(at('2026-12-04T08:00')),
    forecastDays: 3,
    ...overrides,
  };
}
