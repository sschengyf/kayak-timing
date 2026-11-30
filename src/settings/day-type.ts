import { DateTime } from 'luxon';

/** A public holiday that applies to the user (already filtered to their region). */
export interface Holiday {
  date: string;
  name: string;
}

export type DayType =
  | { type: 'workday' }
  | { type: 'rest_day'; reason: 'holiday'; holidayName: string }
  | { type: 'rest_day'; reason: 'weekend' | 'extra' };

const SATURDAY = 6;

/**
 * Whether a calendar date (YYYY-MM-DD, already in the right timezone) is a rest
 * day. A named holiday wins over the weekend, which wins over the user's own
 * days off, so the most informative reason is shown.
 */
export function dayType(
  date: string,
  holidays: readonly Holiday[],
  extraRestDays: readonly string[],
): DayType {
  const holiday = holidays.find((candidate) => candidate.date === date);
  if (holiday) return { type: 'rest_day', reason: 'holiday', holidayName: holiday.name };
  // The date has no time, so any fixed zone gives the right weekday.
  if (DateTime.fromISO(date, { zone: 'UTC' }).weekday >= SATURDAY) {
    return { type: 'rest_day', reason: 'weekend' };
  }
  if (extraRestDays.includes(date)) return { type: 'rest_day', reason: 'extra' };
  return { type: 'workday' };
}
