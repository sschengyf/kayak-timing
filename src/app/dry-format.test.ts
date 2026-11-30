import { describe, expect, it } from 'vitest';
import { describeHour, describeSun, describeTide } from './dry-format.js';

const AUCKLAND = 'Pacific/Auckland';

// Runs under TZ=UTC and TZ=Pacific/Auckland; the output must be the same.
describe('dry-run output', () => {
  it('shows tides in the location time', () => {
    const extreme = { time: Date.UTC(2026, 10, 30, 11, 55), heightM: 2.63, type: 'high' as const };
    expect(describeTide(extreme, AUCKLAND)).toBe('Tue 1 Dec 00:55  high 2.63 m');
    expect(describeTide(extreme, 'Australia/Sydney')).toBe('Mon 30 Nov 22:55  high 2.63 m');
  });

  it('shows sunrise and sunset, or a gap where there is none', () => {
    const sun = { date: '2026-11-30', sunrise: 1795971387000, sunset: null };
    expect(describeSun(sun, AUCKLAND)).toBe('2026-11-30: sunrise 05:56, sunset --:--');
  });

  it('shows every reading of an hour, with n/a for missing ones', () => {
    const hour = {
      time: Date.UTC(2026, 10, 30, 3),
      windKmh: 12.6,
      windFromDeg: 359,
      gustKmh: 33.1,
      precipPct: 25,
      weatherCode: 51,
      visibilityM: 8340,
      airTempC: null,
    };
    expect(describeHour(hour, AUCKLAND)).toBe(
      'Mon 30 Nov 16:00, wind 12.6 km/h from 359° N, gusts 33.1 km/h, rain 25%, code 51, visibility 8.3 km, n/a',
    );
  });
});
