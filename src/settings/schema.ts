import { z } from 'zod';
import { IsoDateSchema } from '#/infra/index.js';
import { TimeRangeSchema } from './time-range.js';

export const RestDaysSchema = z.strictObject({
  restDaysOnly: z.boolean().default(true),
  /** Regional holidays (e.g. Auckland Anniversary Day) count only for this region. */
  holidayRegion: z
    .string()
    .regex(/^[A-Z]{2}-[A-Z]{2,3}$/, { error: 'expected a region code like "NZ-AUK"' })
    .default('NZ-AUK'),
  extraRestDays: z.array(IsoDateSchema).default([]),
});

export const AvailabilitySchema = z.strictObject({
  workday: z.array(TimeRangeSchema).optional(),
  restDay: z.array(TimeRangeSchema).optional(),
});

/** data/settings.json: only the settings changed at runtime. */
export const SettingsFileSchema = z.strictObject({
  version: z.literal(1),
  restDaysOnly: z.boolean().optional(),
});

export type RestDaysConfig = z.output<typeof RestDaysSchema>;
export type AvailabilityConfig = z.output<typeof AvailabilitySchema>;
export type SettingsFile = z.output<typeof SettingsFileSchema>;
