import { DateTime } from 'luxon';
import { z } from 'zod';

/** A public holiday that applies to the user (already filtered to their region). */
export interface Holiday {
  date: string;
  name: string;
}

export const DayTypeSchema = z.union([
  z.object({ type: z.literal('workday') }),
  z.object({ type: z.literal('rest_day'), reason: z.literal('holiday'), holidayName: z.string() }),
  z.object({ type: z.literal('rest_day'), reason: z.enum(['weekend', 'extra']) }),
]);

export type DayType = z.output<typeof DayTypeSchema>;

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
