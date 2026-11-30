import { describe, expect, it } from 'vitest';
import { locationState } from './state.js';

const AUCKLAND = 'Pacific/Auckland';

describe('locationState', () => {
  it('is active unless paused or expired', () => {
    const now = new Date('2026-12-05T00:00:00Z');
    expect(
      locationState({ paused: false, expires: undefined, timezone: undefined }, now, AUCKLAND),
    ).toBe('active');
    expect(
      locationState({ paused: true, expires: undefined, timezone: undefined }, now, AUCKLAND),
    ).toBe('paused');
  });

  it('stays valid through the whole expiry day and expires the next day, in the location zone', () => {
    const spot = { paused: false, expires: '2027-01-15', timezone: AUCKLAND };
    // 23:59 on 15 January in Auckland (NZDT, UTC+13) is still that day.
    expect(locationState(spot, new Date('2027-01-15T10:59:00Z'), 'UTC')).toBe('active');
    // 00:00 on 16 January in Auckland, while it is still the 15th in UTC.
    expect(locationState(spot, new Date('2027-01-15T11:00:00Z'), 'UTC')).toBe('expired');
  });

  it("uses the home timezone while the location's timezone is not known", () => {
    const spot = { paused: false, expires: '2027-01-15', timezone: undefined };
    const midnightInAuckland = new Date('2027-01-15T11:00:00Z');
    expect(locationState(spot, midnightInAuckland, AUCKLAND)).toBe('expired');
    expect(locationState(spot, midnightInAuckland, 'UTC')).toBe('active');
  });

  it('reports expired before paused', () => {
    const spot = { paused: true, expires: '2027-01-15', timezone: undefined };
    expect(locationState(spot, new Date('2027-02-01T00:00:00Z'), AUCKLAND)).toBe('expired');
  });
});
