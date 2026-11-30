import type { Location } from '#/locations/index.js';
import type { DayType, Holiday, Settings } from '#/settings/index.js';
import type { DailySun, HourlyWeather, TideExtreme } from '#/sources/index.js';
import type { CompassPoint } from './compass.js';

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

/** One hour that passed every check; times are UTC milliseconds. */
export interface WindowHour {
  time: number;
  windKmh: number;
  gustKmh: number;
  windFromDeg: number;
  windFrom: CompassPoint;
  precipPct: number;
  weatherCode: number;
  /** null when the weather model has no visibility here. */
  visibilityM: number | null;
  /** null when not forecast and min_air_temp_c is not set. */
  airTempC: number | null;
}

export interface Range {
  min: number;
  max: number;
}

export interface GoodWindow {
  /** <location id>:<high tide, UTC, to the minute>, e.g. browns-bay:2026-12-05T21:14Z */
  id: string;
  start: number;
  end: number;
  highTide: { time: number; heightM: number };
  sunrise: number;
  sunset: number;
  startsBeforeSunrise: boolean;
  endsAfterSunset: boolean;
  day: DayType;
  windKmh: Range;
  maxGustKmh: number;
  /** Directions in the order they occur, without repeats. */
  windFrom: CompassPoint[];
  maxPrecipPct: number;
  airTempC: Range | null;
  minVisibilityM: number | null;
  /** WMO codes in the order they occur, without repeats. */
  weatherCodes: number[];
  checks: { visibility: 'ok' | 'unavailable' };
  hours: WindowHour[];
}

export interface RejectedTide {
  highTide: { time: number; heightM: number };
  reasons: string[];
}

export interface WindowResult {
  windows: GoodWindow[];
  rejected: RejectedTide[];
}
