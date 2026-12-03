import { describe, expect, it } from 'vitest';
import { camelCase, camelizeKeys, findNonSnakeKey, snakeCase } from './keys.js';

describe('camelCase and snakeCase', () => {
  it('convert between the TOML and code spellings', () => {
    expect(camelCase('max_wind_kmh')).toBe('maxWindKmh');
    expect(camelCase('port')).toBe('port');
    expect(snakeCase('maxWindKmh')).toBe('max_wind_kmh');
    expect(snakeCase('restDaysOnly')).toBe('rest_days_only');
  });
});

describe('findNonSnakeKey', () => {
  it('accepts snake_case keys at any depth', () => {
    expect(
      findNonSnakeKey({ rest_days: { extra_rest_days: [] }, locations: [{ max_wind_kmh: 1 }] }),
    ).toBeUndefined();
  });

  it('points at the first key that is not snake_case, inside tables and arrays', () => {
    expect(findNonSnakeKey({ defaults: { max_wind_kmh: 20, maxWindKmh: 9 } })).toBe(
      'defaults.maxWindKmh',
    );
    expect(findNonSnakeKey({ locations: [{ id: 'a' }, { Max_Wind_Kmh: 1 }] })).toBe(
      'locations[1].Max_Wind_Kmh',
    );
    expect(findNonSnakeKey({ user: { 'home-timezone': 'x' } })).toBe('user.home-timezone');
  });
});

describe('camelizeKeys', () => {
  it('converts keys at every depth, including inside arrays', () => {
    const input = {
      rest_days: { extra_rest_days: ['2026-12-24'] },
      locations: [{ avoid_wind_from: [{ max_kmh: 8 }] }],
    };
    expect(camelizeKeys(input)).toEqual({
      restDays: { extraRestDays: ['2026-12-24'] },
      locations: [{ avoidWindFrom: [{ maxKmh: 8 }] }],
    });
  });

  it('leaves values alone and does not change its input', () => {
    const date = new Date('2026-12-24T00:00:00Z');
    const input = { some_key: 'snake_value', when: date };
    expect(camelizeKeys(input)).toEqual({ someKey: 'snake_value', when: date });
    expect(input).toEqual({ some_key: 'snake_value', when: date });
  });
});
