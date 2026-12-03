import { describe, expect, it } from 'vitest';
import { effectiveSettings } from './effective.js';
import { AvailabilitySchema, RestDaysSchema } from './schema.js';

const restDays = RestDaysSchema.parse({ holidayRegion: 'NZ-AUK', extraRestDays: ['2026-12-24'] });

describe('effectiveSettings', () => {
  it('takes rest_days_only from config.toml when nothing was switched', () => {
    const settings = effectiveSettings(restDays, undefined, undefined);
    expect(settings.restDaysOnly).toBe(true);
    expect(settings.restDaysOnlySource).toBe('config');
    expect(settings.holidayRegion).toBe('NZ-AUK');
    expect(settings.extraRestDays).toEqual(['2026-12-24']);
  });

  it('lets a runtime switch win over config.toml', () => {
    const settings = effectiveSettings(restDays, undefined, { version: 1, restDaysOnly: false });
    expect(settings.restDaysOnly).toBe(false);
    expect(settings.restDaysOnlySource).toBe('runtime');
  });

  it('makes a missing availability section or day type available all day', () => {
    const all = [{ startMinute: 0, endMinute: 1440 }];
    expect(effectiveSettings(restDays, undefined, undefined).availability).toEqual({
      workday: all,
      restDay: all,
    });
    const onlyWorkday = AvailabilitySchema.parse({ workday: ['17:00-21:00'] });
    expect(effectiveSettings(restDays, onlyWorkday, undefined).availability).toEqual({
      workday: [{ startMinute: 1020, endMinute: 1260 }],
      restDay: all,
    });
  });

  it('keeps an explicitly empty list as never available', () => {
    const availability = AvailabilitySchema.parse({ workday: [] });
    expect(effectiveSettings(restDays, availability, undefined).availability.workday).toEqual([]);
  });
});

describe('RestDaysSchema', () => {
  it('rejects bad region codes and dates', () => {
    expect(RestDaysSchema.safeParse({ holidayRegion: 'Auckland' }).success).toBe(false);
    expect(RestDaysSchema.safeParse({ extraRestDays: ['2026-13-01'] }).success).toBe(false);
  });
});
