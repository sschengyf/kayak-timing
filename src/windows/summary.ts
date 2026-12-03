import type { GoodWindow, Range, WindowHour } from './types.js';

type Summary = Pick<
  GoodWindow,
  | 'windKmh'
  | 'maxGustKmh'
  | 'windFrom'
  | 'maxPrecipPct'
  | 'airTempC'
  | 'minVisibilityM'
  | 'weatherCodes'
>;

const range = (values: readonly number[]): Range => ({
  min: Math.min(...values),
  max: Math.max(...values),
});

/** First occurrences in order: "SW, SW, S" becomes "SW, S". */
const distinct = <T>(values: readonly T[]): T[] =>
  values.filter((value, index) => values.indexOf(value) === index);

const present = (values: readonly (number | null)[]) =>
  values.filter((value): value is number => value !== null);

/** The window at a glance; `hours` keeps the detail. Needs at least one hour. */
export function summarizeHours(hours: readonly WindowHour[]): Summary {
  const temps = present(hours.map((hour) => hour.airTempC));
  const visibilities = present(hours.map((hour) => hour.visibilityM));
  return {
    windKmh: range(hours.map((hour) => hour.windKmh)),
    maxGustKmh: Math.max(...hours.map((hour) => hour.gustKmh)),
    windFrom: distinct(hours.map((hour) => hour.windFrom)),
    maxPrecipPct: Math.max(...hours.map((hour) => hour.precipPct)),
    airTempC: temps.length === hours.length ? range(temps) : null,
    minVisibilityM: visibilities.length === hours.length ? Math.min(...visibilities) : null,
    weatherCodes: distinct(hours.map((hour) => hour.weatherCode)),
  };
}
