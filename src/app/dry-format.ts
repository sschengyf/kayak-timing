import { DateTime } from 'luxon';
import type { Holiday } from '#/settings/index.js';
import type { DailySun, HourlyWeather, TideExtreme } from '#/sources/index.js';

// A fixed locale, so the output never depends on the host.
const at = (millis: number, zone: string) => DateTime.fromMillis(millis, { zone, locale: 'en-NZ' });

const day = (millis: number, zone: string) => at(millis, zone).toFormat('ccc d LLL');
const clock = (millis: number | null, zone: string) =>
  millis === null ? '--:--' : at(millis, zone).toFormat('HH:mm');
const dayAndClock = (millis: number, zone: string) => `${day(millis, zone)} ${clock(millis, zone)}`;

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const compass = (degrees: number) => COMPASS[Math.round(degrees / 45) % COMPASS.length] ?? '';

const value = (reading: number | null, unit: string) =>
  reading === null ? 'n/a' : `${reading}${unit}`;

export function describeSun(sun: DailySun, zone: string): string {
  return `${sun.date}: sunrise ${clock(sun.sunrise, zone)}, sunset ${clock(sun.sunset, zone)}`;
}

export function describeTide(extreme: TideExtreme, zone: string): string {
  return `${dayAndClock(extreme.time, zone)}  ${extreme.type.padEnd(4)} ${extreme.heightM.toFixed(2)} m`;
}

export function describeHour(hour: HourlyWeather, zone: string): string {
  const direction =
    hour.windFromDeg === null ? 'n/a' : `${hour.windFromDeg}° ${compass(hour.windFromDeg)}`;
  const visibility =
    hour.visibilityM === null ? 'n/a' : `${(hour.visibilityM / 1000).toFixed(1)} km`;
  return [
    dayAndClock(hour.time, zone),
    `wind ${value(hour.windKmh, ' km/h')} from ${direction}`,
    `gusts ${value(hour.gustKmh, ' km/h')}`,
    `rain ${value(hour.precipPct, '%')}`,
    `code ${value(hour.weatherCode, '')}`,
    `visibility ${visibility}`,
    `${value(hour.airTempC, ' °C')}`,
  ].join(', ');
}

export function describeHoliday(holiday: Holiday): string {
  return `${holiday.date} ${holiday.name}`;
}
