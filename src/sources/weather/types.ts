import { z } from 'zod';

const reading = z.number().nullable();

/** One forecast hour. A null reading is missing data (stage 4 treats it as not good enough). */
export const HourlyWeatherSchema = z.strictObject({
  /** UTC milliseconds at the start of the hour. */
  time: z.number(),
  windKmh: reading,
  /** Degrees the wind comes from, clockwise from north. */
  windFromDeg: reading,
  gustKmh: reading,
  precipPct: reading,
  /** WMO weather code; 95, 96 and 99 are thunderstorms. */
  weatherCode: reading,
  visibilityM: reading,
  airTempC: reading,
});

export const DailySunSchema = z.strictObject({
  /** YYYY-MM-DD in the location's timezone. */
  date: z.string(),
  /** UTC milliseconds; null where the sun does not rise or set that day. */
  sunrise: reading,
  sunset: reading,
});

export const ForecastSchema = z.strictObject({
  /** From the coordinates, as Open-Meteo reports it (e.g. Pacific/Auckland). */
  timezone: z.string(),
  hourly: z.array(HourlyWeatherSchema),
  daily: z.array(DailySunSchema),
});

export type HourlyWeather = z.output<typeof HourlyWeatherSchema>;
export type DailySun = z.output<typeof DailySunSchema>;
export type Forecast = z.output<typeof ForecastSchema>;
