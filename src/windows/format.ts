import { DateTime } from 'luxon';
import type { CompassPoint } from './compass.js';
import type { GoodWindow, Range } from './types.js';
import { localClock } from './time.js';
import { describeWeatherCode } from './weather-codes.js';

const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

const DIRECTIONS: Record<CompassPoint, string> = {
  N: '北',
  NE: '东北',
  E: '东',
  SE: '东南',
  S: '南',
  SW: '西南',
  W: '西',
  NW: '西北',
};

export interface FormatContext {
  name: string;
  timezone: string;
  homeTimezone: string;
}

const local = (millis: number, zone: string) => DateTime.fromMillis(millis, { zone });
const weekday = (millis: number, zone: string) => WEEKDAYS[local(millis, zone).weekday - 1] ?? '';

const rounded = ({ min, max }: Range) => {
  const [low, high] = [Math.round(min), Math.round(max)];
  return low === high ? String(low) : `${low}–${high}`;
};

// Rounded first, so 9,960 m reads "10 km", not "10.0 km".
function visibility(metres: number): string {
  const km = Math.round(metres / 100) / 10;
  return km >= 10 ? `${Math.round(km)} km` : `${km.toFixed(1)} km`;
}

function directions(points: readonly CompassPoint[]): string {
  const names = points.map((point) => DIRECTIONS[point]);
  return names.length === 1 ? `${names[0]}风` : names.join('转');
}

function headline(window: GoodWindow, context: FormatContext): string {
  const zone = context.timezone;
  const day = weekday(window.start, zone);
  // The holiday belongs to the high tide's day; name it only when the window starts that day.
  const startsOnTideDay = local(window.start, zone).hasSame(
    local(window.highTide.time, zone),
    'day',
  );
  const holidayName =
    window.day.type === 'rest_day' && window.day.reason === 'holiday' && startsOnTideDay
      ? window.day.holidayName
      : undefined;
  const dayLabel = holidayName === undefined ? day : `${day}（${holidayName}）`;
  const sameDay = local(window.start, zone).hasSame(local(window.end, zone), 'day');
  const endLabel = sameDay
    ? localClock(window.end, zone)
    : `${weekday(window.end, zone)} ${localClock(window.end, zone)}`;
  const localTime = context.timezone === context.homeTimezone ? '' : '（当地时间）';
  return `🛶 ${dayLabel} ${localClock(window.start, zone)}–${endLabel}${localTime} ${context.name} 适合划船`;
}

/**
 * The text the morning brief and the alerts show as they are; the same
 * template everywhere, never rewritten by a model.
 */
export function formatWindow(window: GoodWindow, context: FormatContext): string {
  const zone = context.timezone;
  const lines = [
    headline(window, context),
    `高潮 ${localClock(window.highTide.time, zone)}（${window.highTide.heightM.toFixed(1)} m）`,
  ];
  if (window.startsBeforeSunrise) {
    lines.push(`⚠️ 日出 ${localClock(window.sunrise, zone)}，窗口前段天还没亮`);
  }
  if (window.endsAfterSunset) {
    lines.push(`⚠️ 日落 ${localClock(window.sunset, zone)}，窗口后段天已经黑了`);
  }
  lines.push(
    `风 ${rounded(window.windKmh)} km/h，${directions(window.windFrom)}，阵风最大 ${Math.round(window.maxGustKmh)} km/h`,
  );
  const weather = [
    window.weatherCodes.map(describeWeatherCode).join('转'),
    `降水概率最高 ${Math.round(window.maxPrecipPct)}%`,
    ...(window.airTempC === null ? [] : [`${rounded(window.airTempC)}°C`]),
    ...(window.minVisibilityM === null ? [] : [`能见度 ${visibility(window.minVisibilityM)}`]),
  ];
  lines.push(weather.join('，'));
  return lines.join('\n');
}
