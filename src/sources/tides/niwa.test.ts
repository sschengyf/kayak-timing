import { describe, expect, it } from 'vitest';
import { fakeFetch, jsonResponse, readFixture } from '../../../test/helpers.js';
import { createNiwaSource, isInNiwaCoverage, parseNiwa } from './niwa.js';

const KEY = 'n'.repeat(32);
const request = { latitude: -36.716, longitude: 174.75, startDate: '2026-12-01', days: 7 };

describe('parseNiwa', () => {
  it('turns the recorded response into highs and lows in UTC milliseconds', async () => {
    const result = parseNiwa(JSON.parse(await readFixture('niwa-browns-bay.json')));
    if (!result.ok) throw new Error(result.reason);
    expect(result.data).toHaveLength(27);
    expect(result.data.slice(0, 2)).toEqual([
      { time: Date.UTC(2026, 10, 30, 11, 55), heightM: 2.63, type: 'high' },
      { time: Date.UTC(2026, 10, 30, 18, 4), heightM: 0.4, type: 'low' },
    ]);
    // The last point has no next neighbour and is compared with the one before.
    expect(result.data.at(-1)).toEqual({
      time: Date.UTC(2026, 11, 7, 5, 43),
      heightM: 2.5,
      type: 'high',
    });
    const types = result.data.map((extreme) => extreme.type);
    expect(types.every((type, index) => index === 0 || type !== types[index - 1])).toBe(true);
  });

  it('refuses a response in another datum or format', () => {
    const point = { time: '2026-12-01T00:28:00Z', value: 1 };
    expect(parseNiwa({ metadata: { datum: 'MSL' }, values: [point, point] })).toEqual({
      ok: false,
      reason: 'NIWA: expected heights relative to LAT, got MSL',
    });
    expect(parseNiwa({ values: 'nope' }).ok).toBe(false);
  });
});

describe('createNiwaSource', () => {
  it('asks for LAT from the start date, with the key in a header only', async () => {
    const fetch = fakeFetch(jsonResponse(await readFixture('niwa-browns-bay.json')));
    const result = await createNiwaSource(fetch, KEY).fetchTides(request);
    expect(result.ok).toBe(true);
    const [call] = fetch.calls;
    expect(call?.url).toBe(
      'https://api.niwa.co.nz/tides/data?lat=-36.716&long=174.75&startDate=2026-12-01&numberOfDays=7&datum=LAT',
    );
    expect(call?.headers).toEqual({ 'x-apikey': KEY });
  });

  it('explains a rejected key, a used-up quota and coordinates out of range', async () => {
    const fetch = fakeFetch(
      jsonResponse({ fault: { faultstring: 'Invalid ApiKey' } }, 401),
      jsonResponse({}, 429),
      jsonResponse(await readFixture('niwa-out-of-range.json'), 422),
      jsonResponse('oops', 500),
    );
    const source = createNiwaSource(fetch, KEY);
    const reasons = [];
    for (let i = 0; i < 4; i += 1) {
      const result = await source.fetchTides(request);
      reasons.push(result.ok ? 'ok' : result.reason);
    }
    expect(reasons).toEqual([
      'NIWA rejected the API key (HTTP 401); check NIWA_API_KEY in .env',
      'NIWA: request quota used up (HTTP 429); will retry later',
      'NIWA refused the request: Value error, Longitude must be between 160 and 180, or between -180 and -175',
      'NIWA: HTTP 500: oops',
    ]);
  });
});

describe('NIWA validation errors', () => {
  it('lists every problem, however long the error body is', async () => {
    const detail = ['lat', 'long'].map((field) => ({
      type: 'value_error',
      loc: [field],
      msg: `Value error, ${field} is out of range`,
      input: 'x'.repeat(200),
    }));
    const fetch = fakeFetch(jsonResponse({ detail }, 422));
    expect(await createNiwaSource(fetch, KEY).fetchTides(request)).toEqual({
      ok: false,
      reason:
        'NIWA refused the request: Value error, lat is out of range; Value error, long is out of range',
    });
  });
});

describe('isInNiwaCoverage', () => {
  it('covers New Zealand, including across the date line, and nothing else', () => {
    expect(isInNiwaCoverage(-36.837, 175.807)).toBe(true);
    expect(isInNiwaCoverage(-44, -176.5)).toBe(true); // Chatham Islands
    expect(isInNiwaCoverage(-33.86, 151.21)).toBe(false); // Sydney
    expect(isInNiwaCoverage(-25, 170)).toBe(false);
    expect(isInNiwaCoverage(21.3, -157.85)).toBe(false); // Honolulu
  });
});
