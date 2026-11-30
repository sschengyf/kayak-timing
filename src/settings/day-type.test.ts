import { describe, expect, it } from 'vitest';
import { dayType, type Holiday } from './day-type.js';

const holidays: Holiday[] = [
  { date: '2027-01-25', name: 'Auckland Anniversary Day' }, // a Monday
  { date: '2026-12-26', name: 'Boxing Day' }, // a Saturday
];

describe('dayType', () => {
  it('treats Monday to Friday as workdays', () => {
    expect(dayType('2026-12-02', holidays, [])).toEqual({ type: 'workday' }); // Wednesday
  });

  it('treats Saturday and Sunday as rest days', () => {
    expect(dayType('2026-12-05', holidays, [])).toEqual({ type: 'rest_day', reason: 'weekend' });
    expect(dayType('2026-12-06', holidays, [])).toEqual({ type: 'rest_day', reason: 'weekend' });
  });

  it('names the holiday, even when it falls on a weekend', () => {
    expect(dayType('2027-01-25', holidays, [])).toEqual({
      type: 'rest_day',
      reason: 'holiday',
      holidayName: 'Auckland Anniversary Day',
    });
    expect(dayType('2026-12-26', holidays, [])).toMatchObject({ reason: 'holiday' });
  });

  it("counts the user's own days off, after weekends", () => {
    expect(dayType('2026-12-24', holidays, ['2026-12-24'])).toEqual({
      type: 'rest_day',
      reason: 'extra',
    });
    expect(dayType('2026-12-05', holidays, ['2026-12-05'])).toMatchObject({ reason: 'weekend' });
  });

  it('works without holiday data (when the holiday source is down)', () => {
    expect(dayType('2027-01-25', [], [])).toEqual({ type: 'workday' });
  });
});
