import { describe, expect, it } from 'vitest';
import { locationStatus } from './status.js';

const HOUR = 3_600_000;
const now = new Date('2026-12-04T19:00:00Z');
const hoursAgo = (hours: number) => now.getTime() - hours * HOUR;

describe('locationStatus', () => {
  it('is ok after a recent success', () => {
    expect(locationStatus({ lastSuccessAt: hoursAgo(1), error: null }, now, 6)).toBe('ok');
  });

  it('is stale while the last attempt failed but the last success is recent enough', () => {
    expect(locationStatus({ lastSuccessAt: hoursAgo(6), error: 'weather: x' }, now, 6)).toBe(
      'stale',
    );
  });

  it('turns to error after max_stale_hours without a success, even with no recorded failure', () => {
    const justOver = now.getTime() - 6 * HOUR - 1;
    expect(locationStatus({ lastSuccessAt: justOver, error: 'weather: x' }, now, 6)).toBe('error');
    expect(locationStatus({ lastSuccessAt: justOver, error: null }, now, 6)).toBe('error');
  });

  it('is error when it never succeeded', () => {
    expect(locationStatus({ lastSuccessAt: null, error: 'tides: x' }, now, 6)).toBe('error');
  });
});
