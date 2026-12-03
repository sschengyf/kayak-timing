import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  fakeFetch,
  jsonResponse,
  makeTempDir,
  readFixture,
  recordingLogger,
} from '../../../test/helpers.js';
import { getHolidays, yearsInRange } from './get-holidays.js';

const AUCKLAND = 'Pacific/Auckland';
// 4 January 2027, 16:00 in Auckland.
const JAN_4 = new Date('2027-01-04T03:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;

const nz = async (year: number) => jsonResponse(await readFixture(`nager-nz-${year}.json`));

async function setup(...responses: Response[]) {
  const fetch = fakeFetch(...responses);
  return { fetch, deps: { fetch, dataDir: await makeTempDir(), log: recordingLogger() } };
}

const options = (now: Date, region = 'NZ-AUK') => ({
  now,
  homeTimezone: AUCKLAND,
  forecastDays: 3,
  region,
});

describe('yearsInRange', () => {
  it('includes next year when the forecast crosses New Year in the user timezone', () => {
    // A 3-day forecast from 30 Dec (Auckland) covers 30 Dec to 1 Jan.
    expect(yearsInRange(new Date('2026-12-30T03:00:00Z'), AUCKLAND, 3)).toEqual([2026, 2027]);
    // From 29 Dec it ends on 31 Dec.
    expect(yearsInRange(new Date('2026-12-29T03:00:00Z'), AUCKLAND, 3)).toEqual([2026]);
    // Already 1 Jan 2027 in Auckland while UTC is still in 2026.
    expect(yearsInRange(new Date('2026-12-31T12:00:00Z'), AUCKLAND, 3)).toEqual([2027]);
  });
});

describe('getHolidays', () => {
  it('keeps national holidays and those of the user region only', async () => {
    const { deps } = await setup(await nz(2027));
    const result = await getHolidays(deps, options(JAN_4));
    if (!result.ok) throw new Error(result.reason);
    const names = result.data.map((holiday) => holiday.name);
    expect(names).toContain('Auckland Anniversary Day');
    expect(names).toContain('Matariki');
    expect(names).not.toContain('Wellington Anniversary Day');
    expect(result.data).toContainEqual({ date: '2027-02-01', name: 'Auckland Anniversary Day' });
  });

  it('fetches both years at the end of December', async () => {
    const { fetch, deps } = await setup(await nz(2026), await nz(2027));
    const result = await getHolidays(deps, options(new Date('2026-12-30T03:00:00Z')));
    expect(fetch.calls.map((call) => call.url.slice(-7))).toEqual(['2026/NZ', '2027/NZ']);
    expect(result.ok && result.data.map((holiday) => holiday.date)).toContain('2027-01-04');
  });

  it('serves a changed region from the cache and refetches after 30 days', async () => {
    const { fetch, deps } = await setup(await nz(2027), await nz(2027));
    await getHolidays(deps, options(JAN_4));
    const wellington = await getHolidays(deps, options(JAN_4, 'NZ-WGN'));
    expect(wellington.ok && wellington.data.map((holiday) => holiday.name)).toContain(
      'Wellington Anniversary Day',
    );
    expect(fetch.calls).toHaveLength(1);
    await getHolidays(deps, options(new Date(JAN_4.getTime() + 30 * DAY_MS)));
    expect(fetch.calls).toHaveLength(2);
  });

  it('keeps using an old cache when the refetch fails', async () => {
    const { deps } = await setup(await nz(2027), jsonResponse('down', 503));
    await getHolidays(deps, options(JAN_4));
    const later = await getHolidays(deps, options(new Date(JAN_4.getTime() + 31 * DAY_MS)));
    expect(later.ok).toBe(true);
    expect(deps.log.lines).toEqual([
      'warn Nager.Date: HTTP 503: down; using NZ 2027 holidays fetched earlier',
    ]);
  });

  it('fails when a year can be neither fetched nor read from the cache', async () => {
    const { deps } = await setup(jsonResponse('down', 503));
    expect(await getHolidays(deps, options(JAN_4))).toEqual({
      ok: false,
      reason: 'Nager.Date: HTTP 503: down',
    });
  });
});

describe('a corrupt holiday cache', () => {
  it('is ignored with a warning and fetched again', async () => {
    const { fetch, deps } = await setup(await nz(2027));
    await mkdir(join(deps.dataDir, 'holidays'));
    await writeFile(join(deps.dataDir, 'holidays', 'NZ-2027.json'), '{}');
    expect((await getHolidays(deps, options(JAN_4))).ok).toBe(true);
    expect(fetch.calls).toHaveLength(1);
    expect(deps.log.lines[0]).toContain('is corrupt');
  });
});
