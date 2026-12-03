import { describe, expect, it } from 'vitest';
import { inSector, windLimit } from './hour-checks.js';

describe('inSector', () => {
  it('includes both ends, with or without wrapping past north', () => {
    const east = { from: 45, to: 135 };
    expect([44, 45, 90, 135, 136].map((degrees) => inSector(degrees, east))).toEqual([
      false,
      true,
      true,
      true,
      false,
    ]);
    const north = { from: 315, to: 45 };
    expect([314, 315, 0, 45, 46].map((degrees) => inSector(degrees, north))).toEqual([
      false,
      true,
      true,
      true,
      false,
    ]);
  });
});

describe('windLimit', () => {
  it('takes the lowest of max_wind_kmh and every matching sector', () => {
    const sectors = [
      { from: 0, to: 90, maxKmh: 10 },
      { from: 45, to: 135, maxKmh: 6 },
      { from: 200, to: 220, maxKmh: 20 },
    ];
    expect(windLimit(30, 15, sectors)).toBe(10);
    expect(windLimit(60, 15, sectors)).toBe(6);
    expect(windLimit(210, 15, sectors)).toBe(15);
    expect(windLimit(300, 15, sectors)).toBe(15);
  });
});
