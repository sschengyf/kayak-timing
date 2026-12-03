import { describe, expect, it } from 'vitest';
import { makeTempDir } from '../../test/helpers.js';
import { readLocationsFile, writeLocationsFile } from './store.js';

describe('locations.json', () => {
  it('round-trips runtime locations and paused ids', async () => {
    const dir = await makeTempDir();
    expect(await readLocationsFile(dir)).toEqual({ ok: true, data: undefined });
    const file = {
      version: 1 as const,
      locations: [
        {
          id: 'noosa',
          name: 'Noosa',
          latitude: -26.39,
          longitude: 153.09,
          expires: '2027-01-15',
          avoidWindFrom: [],
        },
      ],
      paused: ['browns-bay'],
    };
    await writeLocationsFile(dir, file);
    expect(await readLocationsFile(dir)).toEqual({ ok: true, data: file });
  });
});
