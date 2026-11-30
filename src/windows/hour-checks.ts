import type { Thresholds, WindSector } from '#/locations/index.js';
import type { HourlyWeather } from '#/sources/index.js';
import { toCompass } from './compass.js';
import type { WindowHour } from './types.js';
import { THUNDERSTORM_CODES } from './weather-codes.js';

export interface HourRules {
  thresholds: Thresholds;
  avoidWindFrom: readonly WindSector[];
  /** The weather model has no visibility for this location at all. */
  visibilityUnavailable: boolean;
}

/** Whether a direction lies in a sector; from > to wraps past north. */
export function inSector(degrees: number, sector: Pick<WindSector, 'from' | 'to'>): boolean {
  return sector.from <= sector.to
    ? degrees >= sector.from && degrees <= sector.to
    : degrees >= sector.from || degrees <= sector.to;
}

/** The wind limit for a direction: the lowest of max_wind_kmh and every matching sector. */
export function windLimit(
  degrees: number,
  maxWindKmh: number,
  sectors: readonly WindSector[],
): number {
  return Math.min(
    maxWindKmh,
    ...sectors.filter((sector) => inSector(degrees, sector)).map((sector) => sector.maxKmh),
  );
}

type Check = (hour: WindowHour, rules: HourRules) => string | undefined;

// Two decimals, so 15.04 never reads as "15 > 15".
const fmt = (value: number) => String(Math.round(value * 100) / 100);

// Each check names the problem, or returns undefined when the hour passes.
const CHECKS: readonly Check[] = [
  (hour, { thresholds, avoidWindFrom }) => {
    const limit = windLimit(hour.windFromDeg, thresholds.maxWindKmh, avoidWindFrom);
    return hour.windKmh > limit
      ? `wind ${fmt(hour.windKmh)} km/h from ${hour.windFrom} > ${fmt(limit)}`
      : undefined;
  },
  (hour, { thresholds }) =>
    hour.gustKmh > thresholds.maxGustKmh
      ? `gusts ${fmt(hour.gustKmh)} km/h > ${fmt(thresholds.maxGustKmh)}`
      : undefined,
  (hour, { thresholds }) =>
    hour.precipPct > thresholds.maxPrecipPct
      ? `rain chance ${fmt(hour.precipPct)}% > ${fmt(thresholds.maxPrecipPct)}`
      : undefined,
  (hour) =>
    THUNDERSTORM_CODES.includes(hour.weatherCode)
      ? `thunderstorm (code ${hour.weatherCode})`
      : undefined,
  (hour, { thresholds, visibilityUnavailable }) =>
    !visibilityUnavailable &&
    hour.visibilityM !== null &&
    hour.visibilityM < thresholds.minVisibilityM
      ? `visibility ${fmt(hour.visibilityM)} m < ${fmt(thresholds.minVisibilityM)}`
      : undefined,
  (hour, { thresholds }) =>
    thresholds.minAirTempC !== undefined &&
    hour.airTempC !== null &&
    hour.airTempC < thresholds.minAirTempC
      ? `air ${fmt(hour.airTempC)} °C < ${fmt(thresholds.minAirTempC)}`
      : undefined,
];

/** Readings missing from an hour that the checks need; any one makes the hour fail. */
function missingReadings(hour: HourlyWeather, rules: HourRules): string[] {
  const required: [string, number | null][] = [
    ['wind', hour.windKmh],
    ['wind direction', hour.windFromDeg],
    ['gusts', hour.gustKmh],
    ['rain chance', hour.precipPct],
    ['weather code', hour.weatherCode],
    ...(rules.visibilityUnavailable
      ? []
      : [['visibility', hour.visibilityM] as [string, number | null]]),
    ...(rules.thresholds.minAirTempC === undefined
      ? []
      : [['air temperature', hour.airTempC] as [string, number | null]]),
  ];
  return required.filter(([, value]) => value === null).map(([name]) => name);
}

export type HourVerdict = { ok: true; hour: WindowHour } | { ok: false; problems: string[] };

export function checkHour(hour: HourlyWeather, rules: HourRules): HourVerdict {
  const missing = missingReadings(hour, rules);
  if (missing.length > 0) return { ok: false, problems: [`no ${missing.join(', ')} data`] };
  // missingReadings guarantees these are present.
  const windFromDeg = hour.windFromDeg as number;
  const full: WindowHour = {
    time: hour.time,
    windKmh: hour.windKmh as number,
    gustKmh: hour.gustKmh as number,
    windFromDeg,
    windFrom: toCompass(windFromDeg),
    precipPct: hour.precipPct as number,
    weatherCode: hour.weatherCode as number,
    visibilityM: rules.visibilityUnavailable ? null : hour.visibilityM,
    airTempC: hour.airTempC,
  };
  const problems = CHECKS.map((check) => check(full, rules)).filter(
    (problem): problem is string => problem !== undefined,
  );
  return problems.length === 0 ? { ok: true, hour: full } : { ok: false, problems };
}
