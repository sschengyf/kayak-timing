import { describe, expect, it } from 'vitest';
import { ok } from '#/infra/index.js';
import { selectTideSource } from './select.js';
import type { TideSource } from './types.js';

const niwa: TideSource = {
  name: 'niwa',
  datum: 'LAT',
  dayZone: 'Pacific/Auckland',
  fetchTides: async () => ok([]),
};

describe('selectTideSource', () => {
  it('picks NIWA for New Zealand coordinates', () => {
    const location = { latitude: -36.716, longitude: 174.75, tideSource: undefined };
    expect(selectTideSource(location, { niwa })).toEqual(ok(niwa));
  });

  it('has nothing for overseas coordinates yet', () => {
    const location = { latitude: -33.86, longitude: 151.21, tideSource: undefined };
    expect(selectTideSource(location, { niwa })).toEqual({
      ok: false,
      reason: 'tides not supported at this location yet',
    });
  });

  it('uses tide_source when set, whatever the coordinates', () => {
    const location = { latitude: -33.86, longitude: 151.21, tideSource: 'niwa' as const };
    expect(selectTideSource(location, { niwa })).toEqual(ok(niwa));
  });
});
