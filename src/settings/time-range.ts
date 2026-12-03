import { z } from 'zod';

/** Minutes after local midnight; end may be 1440 ("24:00"). */
export interface TimeRange {
  startMinute: number;
  endMinute: number;
}

export const ALL_DAY: readonly TimeRange[] = [{ startMinute: 0, endMinute: 1440 }];

const RANGE_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)-(?:([01]\d|2[0-3]):([0-5]\d)|(24):(00))$/;

/** Parses "06:00-08:30"; null when the text is not a valid range. */
export function parseTimeRange(text: string): TimeRange | null {
  const match = RANGE_PATTERN.exec(text);
  if (!match) return null;
  const [, startHour, startMin, endHour, endMin, endOfDay] = match;
  const startMinute = Number(startHour) * 60 + Number(startMin);
  const endMinute = endOfDay ? 1440 : Number(endHour) * 60 + Number(endMin);
  return endMinute > startMinute ? { startMinute, endMinute } : null;
}

export const TimeRangeSchema = z.string().transform((text, context) => {
  const range = parseTimeRange(text);
  if (range === null) {
    context.addIssue({
      code: 'custom',
      message: `"${text}" is not a time range like "06:00-08:30" (end after start, "24:00" allowed as end)`,
    });
    return z.NEVER;
  }
  return range;
});
