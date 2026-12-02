import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { configLocation } from '../../test/api-setup.js';
import { makeTempDir } from '../../test/helpers.js';
import { baseInput } from '../../test/windows-data.js';
import { createStore, type StoreOptions } from './store.js';

async function storeIn(dataDir: string, extra: Partial<StoreOptions> = {}) {
  const created = createStore({
    dataDir,
    configLocations: [configLocation('browns-bay')],
    defaults: { ...baseInput().location.thresholds },
    restDays: { restDaysOnly: true, holidayRegion: 'NZ-AUK', extraRestDays: [] },
    availability: undefined,
    locationsFile: undefined,
    settingsFile: undefined,
    ...extra,
  });
  if (!created.ok) throw new Error(created.reason);
  return created.data;
}

const HAHEI = {
  id: 'hahei',
  name: 'Hahei',
  latitude: -36.94,
  longitude: 175.8,
  avoidWindFrom: [],
};

describe('createStore', () => {
  it('changes nothing in memory when the file cannot be written', async () => {
    // A file where the data directory should be: every write fails.
    const dir = await makeTempDir();
    const dataDir = join(dir, 'not-a-dir');
    await writeFile(dataDir, '');
    const store = await storeIn(dataDir);
    await expect(store.putLocation(HAHEI)).rejects.toThrow();
    await expect(store.setPaused('browns-bay', true)).rejects.toThrow();
    await expect(store.setRestDaysOnly(false)).rejects.toThrow();
    expect(store.locations().map((item) => [item.id, item.paused])).toEqual([
      ['browns-bay', false],
    ]);
    expect(store.settings().restDaysOnly).toBe(true);
  });

  it('fails to start from files whose ids clash, as at startup', () => {
    const created = createStore({
      dataDir: '/unused',
      configLocations: [configLocation('hahei')],
      defaults: { ...baseInput().location.thresholds },
      restDays: { restDaysOnly: true, holidayRegion: 'NZ-AUK', extraRestDays: [] },
      availability: undefined,
      locationsFile: { version: 1, locations: [HAHEI], paused: [] },
      settingsFile: undefined,
    });
    expect(created.ok).toBe(false);
  });

  it('drops a deleted location from the paused list', async () => {
    const store = await storeIn(await makeTempDir());
    await store.putLocation(HAHEI);
    await store.setPaused('hahei', true);
    await store.deleteLocation('hahei');
    await store.putLocation(HAHEI);
    expect(store.locations().find((item) => item.id === 'hahei')?.paused).toBe(false);
  });
});
