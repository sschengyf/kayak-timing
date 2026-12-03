import { DateTime } from 'luxon';
import { dayType, type DayType, type TimeRange } from '#/settings/index.js';
import type { DailySun, HourlyWeather, TideExtreme } from '#/sources/index.js';
import { checkHour, type HourRules } from './hour-checks.js';
import { summarizeHours } from './summary.js';
import { HOUR_MS, localClock, MINUTE_MS } from './time.js';
import type { GoodWindow, RejectedTide, WindowHour, WindowInput, WindowResult } from './types.js';

/** e.g. browns-bay:2026-12-05T21:14Z; stable because NIWA gives the same minute every day. */
export const windowId = (locationId: string, highTide: number) =>
  `${locationId}:${new Date(highTide).toISOString().slice(0, 16)}Z`;

/**
 * Wall-clock minutes from the start of `day`, going negative or past 1440 on
 * neighbouring days. Wall clock, not elapsed time, so availability ranges mean
 * what they say on daylight-saving days too.
 */
function wallMinutes(millis: number, day: DateTime): number {
  const at = DateTime.fromMillis(millis, { zone: day.zone });
  const dayOffset = Math.round(at.startOf('day').diff(day.startOf('day'), 'days').days);
  return dayOffset * 1440 + at.hour * 60 + at.minute;
}

function withinAvailability(
  start: number,
  end: number,
  day: DateTime,
  ranges: readonly TimeRange[],
): boolean {
  const from = wallMinutes(start, day);
  const to = wallMinutes(end, day);
  return ranges.some((range) => range.startMinute <= from && to <= range.endMinute);
}

/** Every whole hour the window touches, from floor(start) to ceil(end), in the location's zone. */
export function coveredHours(start: number, end: number, zone: string): number[] {
  const first = DateTime.fromMillis(start, { zone }).startOf('hour').toMillis();
  const endHour = DateTime.fromMillis(end, { zone }).startOf('hour').toMillis();
  const last = endHour < end ? endHour + HOUR_MS : endHour;
  return Array.from(
    { length: (last - first) / HOUR_MS + 1 },
    (_, index) => first + index * HOUR_MS,
  );
}

interface TideContext {
  input: WindowInput;
  sunByDate: ReadonlyMap<string, DailySun>;
  hourByTime: ReadonlyMap<number, HourlyWeather>;
  rules: HourRules;
}

type Verdict = { ok: true; window: GoodWindow } | { ok: false; reasons: string[] };

/** Reasons that depend on the day, not the weather: daylight, rest days, availability, tide height. */
function dayReasons(
  highTide: TideExtreme,
  start: number,
  end: number,
  sun: DailySun | undefined,
  day: DayType,
  localDay: DateTime,
  input: WindowInput,
): string[] {
  const zone = input.timezone;
  const reasons: string[] = [];
  if (sun?.sunrise == null || sun.sunset == null) {
    reasons.push('no sunrise/sunset data');
  } else if (highTide.time < sun.sunrise) {
    reasons.push(`high tide before sunrise (${localClock(sun.sunrise, zone)})`);
  } else if (highTide.time > sun.sunset) {
    reasons.push(`high tide after sunset (${localClock(sun.sunset, zone)})`);
  }
  if (input.settings.restDaysOnly && day.type === 'workday') {
    reasons.push('workday (rest days only)');
  }
  const ranges =
    day.type === 'rest_day'
      ? input.settings.availability.restDay
      : input.settings.availability.workday;
  if (!withinAvailability(start, end, localDay, ranges)) {
    reasons.push(`${localClock(start, zone)}-${localClock(end, zone)} outside available times`);
  }
  const minTide = input.location.minTideM;
  if (minTide !== undefined && highTide.heightM < minTide) {
    reasons.push(`high tide ${highTide.heightM} m < min ${minTide} m`);
  }
  return reasons;
}

function judgeTide(highTide: TideExtreme, context: TideContext): Verdict {
  const { input } = context;
  const zone = input.timezone;
  const { beforeMinutes, afterMinutes } = input.location.thresholds;
  const start = highTide.time - beforeMinutes * MINUTE_MS;
  const end = highTide.time + afterMinutes * MINUTE_MS;
  const localDay = DateTime.fromMillis(highTide.time, { zone }).startOf('day');
  const date = localDay.toISODate() ?? '';
  const sun = context.sunByDate.get(date);
  const day = dayType(date, input.holidays ?? [], input.settings.extraRestDays);

  const reasons = dayReasons(highTide, start, end, sun, day, localDay, input);
  if (reasons.length > 0) return { ok: false, reasons };

  const hours: WindowHour[] = [];
  for (const time of coveredHours(start, end, zone)) {
    const weather = context.hourByTime.get(time);
    if (weather === undefined) {
      reasons.push(`${localClock(time, zone)} no weather data`);
      continue;
    }
    const verdict = checkHour(weather, context.rules);
    if (verdict.ok) hours.push(verdict.hour);
    else reasons.push(...verdict.problems.map((problem) => `${localClock(time, zone)} ${problem}`));
  }
  if (reasons.length > 0) return { ok: false, reasons };

  // dayReasons rejected the tide when the sun times were missing.
  const sunrise = sun?.sunrise as number;
  const sunset = sun?.sunset as number;
  return {
    ok: true,
    window: {
      id: windowId(input.location.id, highTide.time),
      start,
      end,
      highTide: { time: highTide.time, heightM: highTide.heightM },
      sunrise,
      sunset,
      startsBeforeSunrise: start < sunrise,
      endsAfterSunset: end > sunset,
      day,
      ...summarizeHours(hours),
      checks: { visibility: context.rules.visibilityUnavailable ? 'unavailable' : 'ok' },
      hours,
    },
  };
}

/**
 * The good kayaking windows for one location: around each high tide from
 * today (location time) for forecast_days days, unless the window is over.
 * Also says why every other high tide was left out.
 */
export function computeWindows(input: WindowInput): WindowResult {
  const zone = input.timezone;
  const today = DateTime.fromJSDate(input.now, { zone }).startOf('day');
  const rangeStart = today.toMillis();
  const rangeEnd = today.plus({ days: input.forecastDays }).toMillis();
  const { hourly, daily } = input.weather;
  const context: TideContext = {
    input,
    sunByDate: new Map(daily.map((sun) => [sun.date, sun])),
    hourByTime: new Map(hourly.map((hour) => [hour.time, hour])),
    rules: {
      thresholds: input.location.thresholds,
      avoidWindFrom: input.location.avoidWindFrom,
      visibilityUnavailable: hourly.every((hour) => hour.visibilityM === null),
    },
  };
  const now = input.now.getTime();
  const { afterMinutes } = input.location.thresholds;
  const highTides = input.tides.filter(
    (extreme) =>
      extreme.type === 'high' &&
      extreme.time >= rangeStart &&
      extreme.time < rangeEnd &&
      extreme.time + afterMinutes * MINUTE_MS > now,
  );
  const windows: GoodWindow[] = [];
  const rejected: RejectedTide[] = [];
  for (const highTide of highTides) {
    const verdict = judgeTide(highTide, context);
    if (verdict.ok) windows.push(verdict.window);
    else {
      rejected.push({
        highTide: { time: highTide.time, heightM: highTide.heightM },
        reasons: verdict.reasons,
      });
    }
  }
  return { windows, rejected };
}
