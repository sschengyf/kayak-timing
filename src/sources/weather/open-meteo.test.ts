import { describe, expect, it } from 'vitest';
import { fakeFetch, jsonResponse, readFixture } from '../../../test/helpers.js';
import { fetchForecast, openMeteoUrl, parseOpenMeteo } from './open-meteo.js';

describe('parseOpenMeteo', () => {
  // Runs under TZ=UTC and TZ=Pacific/Auckland: the result must not depend on the host zone.
  it('turns the recorded response into hours and days in UTC milliseconds', async () => {
    const result = parseOpenMeteo(JSON.parse(await readFixture('open-meteo-browns-bay.json')));
    if (!result.ok) throw new Error(result.reason);
    const { timezone, hourly, daily } = result.data;
    expect(timezone).toBe('Pacific/Auckland');
    expect(hourly).toHaveLength(96);
    // Hours start at midnight 30 November in Auckland (UTC+13).
    expect(hourly[0]?.time).toBe(Date.UTC(2026, 10, 29, 11));
    expect(hourly[16]).toEqual({
      time: Date.UTC(2026, 10, 30, 3),
      windKmh: 12.6,
      windFromDeg: 359,
      gustKmh: 33.1,
      precipPct: 25,
      weatherCode: 51,
      visibilityM: 8340,
      airTempC: 23.7,
    });
    expect(daily.map((day) => day.date)).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
    ]);
    expect(daily[0]).toEqual({
      date: '2026-11-30',
      sunrise: 1795971387000,
      sunset: 1796023412000,
    });
  });

  it('keeps missing readings as null', async () => {
    const body = JSON.parse(await readFixture('open-meteo-browns-bay.json'));
    body.hourly.visibility = body.hourly.visibility.map(() => null);
    const result = parseOpenMeteo(body);
    expect(result.ok && result.data.hourly.every((hour) => hour.visibilityM === null)).toBe(true);
  });

  it('refuses series of different lengths, unknown zones and other formats', async () => {
    const body = JSON.parse(await readFixture('open-meteo-browns-bay.json'));
    expect(parseOpenMeteo({ ...body, timezone: 'Mars/Olympus' })).toEqual({
      ok: false,
      reason: 'Open-Meteo: unknown timezone "Mars/Olympus"',
    });
    body.hourly.wind_gusts_10m.pop();
    expect(parseOpenMeteo(body)).toEqual({
      ok: false,
      reason: 'Open-Meteo: series of different lengths in the response',
    });
    expect(parseOpenMeteo({ hourly: {} }).ok).toBe(false);
  });
});

describe('fetchForecast', () => {
  it('asks for unix times, the zone from the coordinates and every variable', async () => {
    const fetch = fakeFetch(jsonResponse(await readFixture('open-meteo-browns-bay.json')));
    expect((await fetchForecast(fetch, -36.716, 174.75, 4)).ok).toBe(true);
    expect(fetch.calls[0]?.url).toBe(openMeteoUrl(-36.716, 174.75, 4));
    const query = new URL(openMeteoUrl(-36.716, 174.75, 4)).searchParams;
    expect(Object.fromEntries(query)).toEqual({
      latitude: '-36.716',
      longitude: '174.75',
      hourly:
        'wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation_probability,weather_code,visibility,temperature_2m',
      daily: 'sunrise,sunset',
      timezone: 'auto',
      timeformat: 'unixtime',
      wind_speed_unit: 'kmh',
      forecast_days: '4',
    });
  });

  it('reports HTTP errors', async () => {
    const fetch = fakeFetch(jsonResponse({ reason: 'bad', error: true }, 400));
    expect(await fetchForecast(fetch, 0, 0, 4)).toEqual({
      ok: false,
      reason: 'Open-Meteo: HTTP 400: {"reason":"bad","error":true}',
    });
  });
});
