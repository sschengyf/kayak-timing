import { IANAZone, DateTime } from 'luxon';
import { z } from 'zod';
import { fail, ok, type Result } from '#/infra/index.js';
import { type Fetch, getJson } from '../http.js';
import type { Forecast } from './types.js';

const URL_BASE = 'https://api.open-meteo.com/v1/forecast';

const HOURLY = {
  wind_speed_10m: 'windKmh',
  wind_direction_10m: 'windFromDeg',
  wind_gusts_10m: 'gustKmh',
  precipitation_probability: 'precipPct',
  weather_code: 'weatherCode',
  visibility: 'visibilityM',
  temperature_2m: 'airTempC',
} as const;

type HourlyVariable = keyof typeof HOURLY;
const HOURLY_VARIABLES = Object.keys(HOURLY) as HourlyVariable[];

const series = z.array(z.number().nullable());

const OpenMeteoSchema = z.object({
  timezone: z.string(),
  // Built from HOURLY so the variable list exists once; zod cannot type a computed shape.
  hourly: z.object({
    time: z.array(z.number()),
    ...Object.fromEntries(HOURLY_VARIABLES.map((name) => [name, series])),
  }) as unknown as z.ZodType<{ time: number[] } & Record<HourlyVariable, (number | null)[]>>,
  daily: z.object({ time: z.array(z.number()), sunrise: series, sunset: series }),
});

/**
 * timeformat=unixtime makes every time a UTC timestamp, independent of the
 * timezone parameter; timezone=auto adds the zone the coordinates are in and
 * aligns days to its midnight.
 */
export function openMeteoUrl(latitude: number, longitude: number, days: number): string {
  const query = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    hourly: HOURLY_VARIABLES.join(','),
    daily: 'sunrise,sunset',
    timezone: 'auto',
    timeformat: 'unixtime',
    wind_speed_unit: 'kmh',
    forecast_days: String(days),
  });
  return `${URL_BASE}?${query}`;
}

const toMillis = (seconds: number | null | undefined) =>
  seconds === null || seconds === undefined ? null : seconds * 1000;

export function parseOpenMeteo(body: unknown): Result<Forecast> {
  const parsed = OpenMeteoSchema.safeParse(body);
  if (!parsed.success) return fail('Open-Meteo: unexpected response format');
  const { timezone, hourly, daily } = parsed.data;
  if (!IANAZone.isValidZone(timezone)) return fail(`Open-Meteo: unknown timezone "${timezone}"`);
  const hours = hourly.time.length;
  const ragged =
    HOURLY_VARIABLES.some((name) => hourly[name].length !== hours) ||
    daily.sunrise.length !== daily.time.length ||
    daily.sunset.length !== daily.time.length;
  if (ragged) return fail('Open-Meteo: series of different lengths in the response');
  return ok({
    timezone,
    hourly: hourly.time.map((time, index) => ({
      time: time * 1000,
      ...(Object.fromEntries(
        HOURLY_VARIABLES.map((name) => [HOURLY[name], hourly[name][index] ?? null]),
      ) as Record<(typeof HOURLY)[HourlyVariable], number | null>),
    })),
    daily: daily.time.map((time, index) => ({
      date: DateTime.fromSeconds(time, { zone: timezone }).toISODate() ?? '',
      sunrise: toMillis(daily.sunrise[index]),
      sunset: toMillis(daily.sunset[index]),
    })),
  });
}

export async function fetchForecast(
  fetchFn: Fetch,
  latitude: number,
  longitude: number,
  days: number,
): Promise<Result<Forecast>> {
  const result = await getJson(fetchFn, openMeteoUrl(latitude, longitude, days));
  return result.ok ? parseOpenMeteo(result.data) : fail(`Open-Meteo: ${result.reason}`);
}
