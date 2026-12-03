import { describe, expect, it } from 'vitest';
import { at, AUCKLAND } from '../../test/windows-data.js';
import { formatWindow } from './format.js';
import type { GoodWindow } from './types.js';

// The plan's example window, on Sunday 6 December 2026.
const window: GoodWindow = {
  id: 'browns-bay:2026-12-05T21:14Z',
  start: at('2026-12-06T09:14'),
  end: at('2026-12-06T11:14'),
  highTide: { time: at('2026-12-06T10:14'), heightM: 3.08 },
  sunrise: at('2026-12-06T05:58'),
  sunset: at('2026-12-06T20:31'),
  startsBeforeSunrise: false,
  endsAfterSunset: false,
  day: { type: 'rest_day', reason: 'weekend' },
  windKmh: { min: 6.8, max: 9.2 },
  maxGustKmh: 18.4,
  windFrom: ['SW', 'S'],
  maxPrecipPct: 10,
  airTempC: { min: 17.2, max: 19.4 },
  minVisibilityM: 24_000,
  weatherCodes: [1, 2],
  checks: { visibility: 'ok' },
  hours: [],
};

const home = { name: 'Browns Bay', timezone: AUCKLAND, homeTimezone: AUCKLAND };

describe('formatWindow', () => {
  it('writes the plan example', () => {
    expect(formatWindow(window, home)).toBe(
      [
        '🛶 周日 09:14–11:14 Browns Bay 适合划船',
        '高潮 10:14（3.1 m）',
        '风 7–9 km/h，西南转南，阵风最大 18 km/h',
        '大致晴朗转局部多云，降水概率最高 10%，17–19°C，能见度 24 km',
      ].join('\n'),
    );
  });

  it('warns when the window starts before sunrise or ends after sunset', () => {
    const dark = { ...window, startsBeforeSunrise: true, endsAfterSunset: true };
    const lines = formatWindow(dark, home).split('\n');
    expect(lines.slice(2, 4)).toEqual([
      '⚠️ 日出 05:58，窗口前段天还没亮',
      '⚠️ 日落 20:31，窗口后段天已经黑了',
    ]);
  });

  it('names a public holiday, one steady wind direction and equal ranges once', () => {
    const holiday: GoodWindow = {
      ...window,
      day: { type: 'rest_day', reason: 'holiday', holidayName: 'Auckland Anniversary Day' },
      windFrom: ['W'],
      windKmh: { min: 5, max: 5.2 },
      airTempC: null,
      minVisibilityM: 8340,
      weatherCodes: [0],
    };
    expect(formatWindow(holiday, home).split('\n')).toEqual([
      '🛶 周日（Auckland Anniversary Day） 09:14–11:14 Browns Bay 适合划船',
      '高潮 10:14（3.1 m）',
      '风 5 km/h，西风，阵风最大 18 km/h',
      '晴，降水概率最高 10%，能见度 8.3 km',
    ]);
  });

  it('adds no note for an extra rest day and rounds visibility before choosing decimals', () => {
    const extra: GoodWindow = {
      ...window,
      day: { type: 'rest_day', reason: 'extra' },
      minVisibilityM: 9960,
    };
    const lines = formatWindow(extra, home).split('\n');
    expect(lines[0]).toBe('🛶 周日 09:14–11:14 Browns Bay 适合划船');
    expect(lines[3]).toContain('能见度 10 km');
  });

  it('names the holiday only when the window starts on the high tide day', () => {
    const early: GoodWindow = {
      ...window,
      start: at('2026-12-05T23:30'),
      end: at('2026-12-06T05:30'),
      highTide: { time: at('2026-12-06T00:30'), heightM: 3 },
      day: { type: 'rest_day', reason: 'holiday', holidayName: 'Some Day' },
    };
    expect(formatWindow(early, home).split('\n')[0]).toBe(
      '🛶 周六 23:30–周日 05:30 Browns Bay 适合划船',
    );
  });

  it('marks local time abroad and the end day when the window passes midnight', () => {
    const sydney = 'Australia/Sydney';
    const late: GoodWindow = {
      ...window,
      start: at('2026-12-06T23:00', sydney),
      end: at('2026-12-07T01:00', sydney),
      highTide: { time: at('2026-12-07T00:00', sydney), heightM: 1.5 },
      minVisibilityM: null,
    };
    const lines = formatWindow(late, { name: 'Manly', timezone: sydney, homeTimezone: AUCKLAND });
    expect(lines.split('\n')[0]).toBe('🛶 周日 23:00–周一 01:00（当地时间） Manly 适合划船');
    expect(lines).not.toContain('能见度');
  });
});
