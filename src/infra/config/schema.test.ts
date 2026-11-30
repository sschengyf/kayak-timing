import { describe, expect, it } from 'vitest';
import { IsoDateSchema, ServiceSchema, TimezoneSchema } from './schema.js';

describe('TimezoneSchema', () => {
  it('accepts IANA names as spelled in the database, and UTC', () => {
    for (const name of ['Pacific/Auckland', 'Australia/Brisbane', 'Etc/GMT+12', 'UTC']) {
      expect(TimezoneSchema.safeParse(name).success, name).toBe(true);
    }
  });

  it('refuses other spellings Intl would accept, offsets and abbreviations', () => {
    for (const name of [
      'Pacific/Atlantis',
      'pacific/auckland',
      'Pacific/AUCKLAND',
      'utc',
      '+13:00',
      'EST',
      'NZDT',
    ]) {
      expect(TimezoneSchema.safeParse(name).success, name).toBe(false);
    }
  });
});

describe('IsoDateSchema', () => {
  it('accepts real YYYY-MM-DD dates only', () => {
    expect(IsoDateSchema.safeParse('2026-12-24').success).toBe(true);
    expect(IsoDateSchema.safeParse('2026-02-30').success).toBe(false);
    expect(IsoDateSchema.safeParse('24/12/2026').success).toBe(false);
    expect(IsoDateSchema.safeParse('2026-12-24T00:00').success).toBe(false);
  });
});

describe('ServiceSchema', () => {
  it('fills in defaults and limits forecast_days to the 7-day tide cache', () => {
    expect(ServiceSchema.parse({})).toEqual({
      port: 8787,
      refreshMinutes: 60,
      forecastDays: 3,
      maxStaleHours: 6,
    });
    expect(ServiceSchema.safeParse({ forecastDays: 8 }).success).toBe(false);
  });

  it('needs max_stale_hours longer than one refresh interval', () => {
    const result = ServiceSchema.safeParse({ refreshMinutes: 1440, maxStaleHours: 6 });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['maxStaleHours']);
    expect(ServiceSchema.safeParse({ refreshMinutes: 300, maxStaleHours: 6 }).success).toBe(true);
  });
});
