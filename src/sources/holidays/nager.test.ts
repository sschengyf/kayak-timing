import { describe, expect, it } from 'vitest';
import { fakeFetch, jsonResponse, readFixture } from '../../../test/helpers.js';
import { fetchNationalHolidays, parseNager } from './nager.js';

describe('parseNager', () => {
  it('keeps the date, the English name and the regions', async () => {
    const result = parseNager(JSON.parse(await readFixture('nager-nz-2026.json')));
    if (!result.ok) throw new Error(result.reason);
    expect(result.data).toHaveLength(23);
    expect(result.data).toContainEqual({
      date: '2026-01-26',
      name: 'Auckland Anniversary Day',
      regions: ['NZ-AUK', 'NZ-NTL', 'NZ-WKO', 'NZ-GIS', 'NZ-BOP'],
    });
    // The observed day off: Anzac Day 2026 falls on a Saturday.
    expect(result.data).toContainEqual({ date: '2026-04-27', name: 'Anzac Day', regions: null });
    expect(result.data).toContainEqual({ date: '2026-07-10', name: 'Matariki', regions: null });
  });

  it('drops holidays that are not public holidays', () => {
    const bank = { date: '2026-08-03', name: 'Bank Holiday', counties: null, types: ['Bank'] };
    expect(parseNager([bank])).toEqual({ ok: true, data: [] });
    expect(parseNager({ title: 'nope' }).ok).toBe(false);
  });
});

describe('fetchNationalHolidays', () => {
  it('asks for one country and year', async () => {
    const fetch = fakeFetch(jsonResponse(await readFixture('nager-nz-2027.json')));
    expect((await fetchNationalHolidays(fetch, 2027, 'NZ')).ok).toBe(true);
    expect(fetch.calls[0]?.url).toBe('https://date.nager.at/api/v3/PublicHolidays/2027/NZ');
  });
});
