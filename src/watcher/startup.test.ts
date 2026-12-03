import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  fakeFetch,
  jsonResponse,
  makeTempDir,
  readFixture,
  recordingLogger,
} from '../../test/helpers.js';
import type { Location } from '#/locations/index.js';
import type { Fetch } from '#/sources/index.js';
import { gather } from './gather.js';
import { readSnapshot, writeSnapshot } from './snapshot.js';
import { createWatcher } from './watcher.js';

// Real responses recorded on 30 November 2026 (NZ).
const NOW = new Date('2026-11-30T03:00:00Z');
const AUCKLAND = 'Pacific/Auckland';
const ALL_DAY = [{ startMinute: 0, endMinute: 1440 }];

const brownsBay: Location = {
  id: 'browns-bay',
  name: 'Browns Bay',
  latitude: -36.716,
  longitude: 174.75,
  timezone: undefined,
  tideSource: undefined,
  minTideM: undefined,
  avoidWindFrom: [],
  thresholds: {
    beforeMinutes: 60,
    afterMinutes: 60,
    maxWindKmh: 15,
    maxGustKmh: 25,
    maxPrecipPct: 30,
    minVisibilityM: 2000,
    minAirTempC: undefined,
  },
  overrides: [],
  source: 'config',
  expires: undefined,
  paused: false,
};

/** A watcher on real gather and real files, as the service builds it. */
async function serviceWatcher(dataDir: string, fetch: Fetch, now: Date) {
  const log = recordingLogger();
  const context = {
    fetch,
    log,
    dataDir,
    niwaApiKey: 'test-key-123',
    homeTimezone: AUCKLAND,
    forecastDays: 3,
    holidayRegion: 'NZ-AUK',
  };
  return createWatcher({
    initial: await readSnapshot(dataDir, log),
    gather: (picked, options) => gather(context, picked, options),
    saveSnapshot: (next) => writeSnapshot(dataDir, next, log),
    locations: () => [brownsBay],
    settings: () => ({
      restDaysOnly: false,
      restDaysOnlySource: 'config',
      holidayRegion: 'NZ-AUK',
      extraRestDays: [],
      availability: { workday: ALL_DAY, restDay: ALL_DAY },
    }),
    homeTimezone: AUCKLAND,
    forecastDays: 3,
    refreshMinutes: 60,
    log,
    clock: () => now,
    every: () => () => undefined,
  });
}

describe('the service watcher on real data', () => {
  it('writes the snapshot, and after a restart within refresh_minutes refreshes from the caches without fetching', async () => {
    const dataDir = await makeTempDir();
    const firstFetch = fakeFetch(
      jsonResponse(await readFixture('open-meteo-browns-bay.json')),
      jsonResponse(await readFixture('niwa-browns-bay.json')),
      jsonResponse(await readFixture('nager-nz-2026.json')),
    );
    const first = await serviceWatcher(dataDir, firstFetch, NOW);
    await first.start();
    expect(firstFetch.calls).toHaveLength(3);
    const saved = JSON.parse(await readFile(join(dataDir, 'snapshot.json'), 'utf8'));
    expect(saved).toMatchObject({
      version: 1,
      holidays: 'ok',
      locations: [{ id: 'browns-bay', timezone: AUCKLAND, error: null }],
    });

    const later = new Date(NOW.getTime() + 30 * 60_000);
    const noFetch = fakeFetch();
    const restarted = await serviceWatcher(dataDir, noFetch, later);
    // The saved snapshot is there before the first refresh finishes.
    expect(restarted.snapshot()).toEqual(first.snapshot());
    await restarted.start();
    expect(noFetch.calls).toEqual([]);
    expect(restarted.snapshot().locations[0]).toMatchObject({
      error: null,
      lastSuccessAt: later.getTime(),
    });
  });

  it('starts empty when the saved snapshot is corrupt', async () => {
    const dataDir = await makeTempDir();
    const log = recordingLogger();
    const path = join(dataDir, 'snapshot.json');
    await writeFile(path, '{"version": 1');
    expect(await readSnapshot(dataDir, log)).toEqual({ holidays: 'ok', locations: [] });
    expect(log.lines).toEqual([`warn ${path} is corrupt; ignoring it and recalculating`]);
  });
});
