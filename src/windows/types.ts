import type { Location } from '#/locations/index.js';
import { z } from 'zod';
import { DayTypeSchema, type Holiday, type Settings } from '#/settings/index.js';
import type { DailySun, HourlyWeather, TideExtreme } from '#/sources/index.js';
import { COMPASS_POINTS } from './compass.js';

export interface WindowInput {
  location: Pick<Location, 'id' | 'minTideM' | 'avoidWindFrom' | 'thresholds'>;
  /** Resolved: configured or from the coordinates. */
  timezone: string;
  tides: readonly TideExtreme[];
  weather: { hourly: readonly HourlyWeather[]; daily: readonly DailySun[] };
  /** undefined when the holiday source is unavailable: only weekends and extra days count. */
  holidays: readonly Holiday[] | undefined;
  settings: Pick<Settings, 'restDaysOnly' | 'extraRestDays' | 'availability'>;
  now: Date;
  forecastDays: number;
}

const RangeSchema = z.object({ min: z.number(), max: z.number() });

/** One hour that passed every check; times are UTC milliseconds. */
export const WindowHourSchema = z.object({
  time: z.number(),
  windKmh: z.number(),
  gustKmh: z.number(),
  windFromDeg: z.number(),
  windFrom: z.enum(COMPASS_POINTS),
  precipPct: z.number(),
  weatherCode: z.number(),
  /** null when the weather model has no visibility here. */
  visibilityM: z.number().nullable(),
  /** null when not forecast and min_air_temp_c is not set. */
  airTempC: z.number().nullable(),
});

/** A good window as computed; the snapshot stores it as it is. */
export const GoodWindowSchema = z.object({
  /** <location id>:<high tide, UTC, to the minute>, e.g. browns-bay:2026-12-05T21:14Z */
  id: z.string(),
  start: z.number(),
  end: z.number(),
  highTide: z.object({ time: z.number(), heightM: z.number() }),
  sunrise: z.number(),
  sunset: z.number(),
  startsBeforeSunrise: z.boolean(),
  endsAfterSunset: z.boolean(),
  day: DayTypeSchema,
  windKmh: RangeSchema,
  maxGustKmh: z.number(),
  /** Directions in the order they occur, without repeats. */
  windFrom: z.array(z.enum(COMPASS_POINTS)),
  maxPrecipPct: z.number(),
  airTempC: RangeSchema.nullable(),
  minVisibilityM: z.number().nullable(),
  /** WMO codes in the order they occur, without repeats. */
  weatherCodes: z.array(z.number()),
  checks: z.object({ visibility: z.enum(['ok', 'unavailable']) }),
  hours: z.array(WindowHourSchema),
});

export type Range = z.output<typeof RangeSchema>;
export type WindowHour = z.output<typeof WindowHourSchema>;
export type GoodWindow = z.output<typeof GoodWindowSchema>;

export interface RejectedTide {
  highTide: { time: number; heightM: number };
  reasons: string[];
}

export interface WindowResult {
  windows: GoodWindow[];
  rejected: RejectedTide[];
}
