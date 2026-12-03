import { describe, expect, it } from 'vitest';
import { parseTimeRange, TimeRangeSchema } from './time-range.js';

describe('parseTimeRange', () => {
  it('turns HH:MM-HH:MM into minutes after midnight', () => {
    expect(parseTimeRange('06:00-08:30')).toEqual({ startMinute: 360, endMinute: 510 });
    expect(parseTimeRange('00:00-24:00')).toEqual({ startMinute: 0, endMinute: 1440 });
  });

  it('rejects malformed, empty and backwards ranges', () => {
    for (const text of [
      '6:00-8:30',
      '06:00',
      '08:30-06:00',
      '06:00-06:00',
      '24:00-24:00',
      '06:00-24:30',
      '25:00-26:00',
    ]) {
      expect(parseTimeRange(text), text).toBeNull();
    }
  });
});

describe('TimeRangeSchema', () => {
  it('explains what a valid range looks like', () => {
    const result = TimeRangeSchema.safeParse('17:00-9:00');
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain(
      '"17:00-9:00" is not a time range like "06:00-08:30"',
    );
  });
});
