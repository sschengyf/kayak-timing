import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fail, ok, type Result } from '#/infra/index.js';
import { makeTempDir, recordingLogger } from '../../../test/helpers.js';
import { getTides, type TideLocation } from './get-tides.js';
import type { TideExtreme, TideRequest, TideSource } from './types.js';

const brownsBay: TideLocation = {
  id: 'browns-bay',
  latitude: -36.716,
  longitude: 174.75,
  tideSource: undefined,
};

const extremes: TideExtreme[] = [
  { time: Date.UTC(2026, 11, 1, 0, 28), heightM: 2.89, type: 'high' },
  { time: Date.UTC(2026, 11, 1, 6, 49), heightM: 0.51, type: 'low' },
];

// 16:00 on 1 December in Auckland (UTC+13).
const DEC_1 = new Date('2026-12-01T03:00:00Z');
const DEC_2 = new Date('2026-12-02T03:00:00Z');

function fakeSource(...answers: Result<TideExtreme[]>[]) {
  const requests: TideRequest[] = [];
  const source: TideSource = {
    name: 'niwa',
    datum: 'LAT',
    dayZone: 'Pacific/Auckland',
    async fetchTides(request) {
      requests.push(request);
      return answers.shift() ?? fail('no more answers');
    },
  };
  return { source, requests };
}

async function setup(...answers: Result<TideExtreme[]>[]) {
  const dataDir = await makeTempDir();
  const log = recordingLogger();
  const { source, requests } = fakeSource(...answers);
  const deps = { dataDir, log, sources: { niwa: source } };
  return { dataDir, log, deps, requests };
}

const options = (now: Date) => ({ now, forecastDays: 3 });

describe('getTides', () => {
  it('fetches a week from today in the location timezone and caches it', async () => {
    const { deps, requests, dataDir } = await setup(ok(extremes));
    expect(await getTides(deps, brownsBay, options(DEC_1))).toEqual(ok(extremes));
    expect(requests).toEqual([
      { latitude: -36.716, longitude: 174.75, startDate: '2026-12-01', days: 7 },
    ]);
    const cache = JSON.parse(await readFile(join(dataDir, 'tides', 'browns-bay.json'), 'utf8'));
    expect(cache).toMatchObject({
      version: 1,
      fetchedOn: '2026-12-01',
      source: 'niwa',
      datum: 'LAT',
      start: Date.UTC(2026, 10, 30, 11),
      end: Date.UTC(2026, 11, 7, 11),
    });
  });

  it('uses the cache for the rest of the day and fetches again the next day', async () => {
    const { deps, requests } = await setup(ok(extremes), ok(extremes));
    await getTides(deps, brownsBay, options(DEC_1));
    await getTides(deps, brownsBay, options(new Date('2026-12-01T10:59:00Z')));
    expect(requests).toHaveLength(1);
    await getTides(deps, brownsBay, options(new Date('2026-12-01T11:00:00Z'))); // midnight
    expect(requests.map((request) => request.startDate)).toEqual(['2026-12-01', '2026-12-02']);
  });

  it('fetches again when the coordinates change', async () => {
    const { deps, requests } = await setup(ok(extremes), ok(extremes));
    await getTides(deps, brownsBay, options(DEC_1));
    await getTides(deps, { ...brownsBay, latitude: -36.7 }, options(DEC_1));
    expect(requests).toHaveLength(2);
  });

  it('fetches again when the source or datum changes', async () => {
    const { deps, dataDir } = await setup(ok(extremes));
    await getTides(deps, brownsBay, options(DEC_1));
    const msl = fakeSource(ok(extremes));
    const mslDeps = { ...deps, sources: { niwa: { ...msl.source, datum: 'MSL' } } };
    await getTides(mslDeps, brownsBay, options(DEC_1));
    expect(msl.requests).toHaveLength(1);
    const cache = JSON.parse(await readFile(join(dataDir, 'tides', 'browns-bay.json'), 'utf8'));
    expect(cache.datum).toBe('MSL');
  });

  it('falls back to an older cache that still reaches the last forecast day', async () => {
    const { deps, log } = await setup(ok(extremes), fail('NIWA: HTTP 500: oops'));
    await getTides(deps, brownsBay, options(DEC_1));
    expect(await getTides(deps, brownsBay, options(DEC_2))).toEqual(ok(extremes));
    expect(log.lines).toEqual([
      'warn browns-bay: NIWA: HTTP 500: oops; using tides fetched on 2026-12-01',
    ]);
  });

  it('fails when the old cache no longer reaches the last forecast day', async () => {
    const { deps } = await setup(ok(extremes), fail('NIWA: HTTP 500: oops'));
    await getTides(deps, brownsBay, options(DEC_1));
    // Fetched on 1 Dec, the cache ends on 8 Dec; a 3-day forecast from 6 Dec needs 9 Dec.
    const dec6 = new Date('2026-12-06T03:00:00Z');
    expect(await getTides(deps, brownsBay, options(dec6))).toEqual(fail('NIWA: HTTP 500: oops'));
  });

  it('fetches again when the cache is corrupt', async () => {
    const { deps, dataDir, requests, log } = await setup(ok(extremes));
    await mkdir(join(dataDir, 'tides'));
    await writeFile(join(dataDir, 'tides', 'browns-bay.json'), '{"version":');
    expect(await getTides(deps, brownsBay, options(DEC_1))).toEqual(ok(extremes));
    expect(requests).toHaveLength(1);
    expect(log.lines[0]).toContain('is corrupt');
  });

  it('still returns the fetched tides when the cache cannot be written', async () => {
    const { deps, dataDir, log } = await setup(ok(extremes));
    // A directory where the cache file should be.
    await mkdir(join(dataDir, 'tides', 'browns-bay.json'), { recursive: true });
    expect(await getTides(deps, brownsBay, options(DEC_1))).toEqual(ok(extremes));
    expect(log.lines.map((line) => line.split(' (')[0])).toEqual([
      `warn ${join(dataDir, 'tides', 'browns-bay.json')} cannot be read`,
      `warn ${join(dataDir, 'tides', 'browns-bay.json')} cannot be written`,
    ]);
  });

  it('needs a source that covers the location', async () => {
    const { deps, requests } = await setup();
    const sydney = { ...brownsBay, latitude: -33.86, longitude: 151.21 };
    expect(await getTides(deps, sydney, options(DEC_1))).toEqual(
      fail('tides not supported at this location yet'),
    );
    expect(requests).toEqual([]);
  });
});
