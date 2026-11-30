import type { AvailabilityConfig, RestDaysConfig, SettingsFile } from './schema.js';
import { ALL_DAY, type TimeRange } from './time-range.js';

export interface Settings {
  restDaysOnly: boolean;
  restDaysOnlySource: 'config' | 'runtime';
  holidayRegion: string;
  extraRestDays: readonly string[];
  availability: {
    workday: readonly TimeRange[];
    restDay: readonly TimeRange[];
  };
}

/** Runtime changes in settings.json win over config.toml. */
export function effectiveSettings(
  restDays: RestDaysConfig,
  availability: AvailabilityConfig | undefined,
  file: SettingsFile | undefined,
): Settings {
  const runtime = file?.restDaysOnly;
  return {
    restDaysOnly: runtime ?? restDays.restDaysOnly,
    restDaysOnlySource: runtime === undefined ? 'config' : 'runtime',
    holidayRegion: restDays.holidayRegion,
    extraRestDays: restDays.extraRestDays,
    // A day type left out is available all day.
    availability: {
      workday: availability?.workday ?? ALL_DAY,
      restDay: availability?.restDay ?? ALL_DAY,
    },
  };
}
