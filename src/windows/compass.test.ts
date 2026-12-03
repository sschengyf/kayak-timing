import { describe, expect, it } from 'vitest';
import { toCompass } from './compass.js';

describe('toCompass', () => {
  it('centres each point on its direction', () => {
    expect([0, 22.4, 22.5, 67.5, 180, 220, 337.4, 337.5, 359, 360].map(toCompass)).toEqual([
      'N',
      'N',
      'NE',
      'E',
      'S',
      'SW',
      'NW',
      'N',
      'N',
      'N',
    ]);
  });
});
