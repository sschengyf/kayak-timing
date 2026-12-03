import { z } from 'zod';
import { IsoDateSchema, TimezoneSchema } from '#/infra/index.js';

export const DEFAULT_THRESHOLDS = {
  beforeMinutes: 60,
  afterMinutes: 60,
  maxWindKmh: 15,
  maxGustKmh: 25,
  maxPrecipPct: 30,
  minVisibilityM: 2000,
} as const;

/** The single list of thresholds; [defaults], each location and Thresholds all derive from it. */
export const thresholdFields = {
  beforeMinutes: z.number().int().min(0).max(360),
  afterMinutes: z.number().int().min(0).max(360),
  maxWindKmh: z.number().min(0),
  maxGustKmh: z.number().min(0),
  maxPrecipPct: z.number().min(0).max(100),
  minVisibilityM: z.number().min(0),
  minAirTempC: z.number(),
};

export const DefaultsSchema = z.strictObject({
  beforeMinutes: thresholdFields.beforeMinutes.default(DEFAULT_THRESHOLDS.beforeMinutes),
  afterMinutes: thresholdFields.afterMinutes.default(DEFAULT_THRESHOLDS.afterMinutes),
  maxWindKmh: thresholdFields.maxWindKmh.default(DEFAULT_THRESHOLDS.maxWindKmh),
  maxGustKmh: thresholdFields.maxGustKmh.default(DEFAULT_THRESHOLDS.maxGustKmh),
  maxPrecipPct: thresholdFields.maxPrecipPct.default(DEFAULT_THRESHOLDS.maxPrecipPct),
  minVisibilityM: thresholdFields.minVisibilityM.default(DEFAULT_THRESHOLDS.minVisibilityM),
  minAirTempC: thresholdFields.minAirTempC.optional(),
  // Tide heights depend on the spot and the datum, so a global value makes no sense.
  minTideM: z
    .undefined({ error: 'min_tide_m can only be set on a single location, not in [defaults]' })
    .optional(),
});

/** Wind from this sector (degrees the wind comes from, clockwise, may wrap past 0) gets a lower limit. */
const WindSectorSchema = z.strictObject({
  from: z.number().min(0).max(360),
  to: z.number().min(0).max(360),
  maxKmh: z.number().min(0),
});

export const LocationIdSchema = z
  .string()
  .max(40)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, {
    error: 'use lowercase letters, digits and single hyphens, e.g. "browns-bay"',
  });

const locationFields = {
  id: LocationIdSchema,
  // Shown in chat messages: no control or invisible formatting characters
  // (line/paragraph separators, bidi overrides, zero-width spaces), not blank.
  name: z
    .string()
    .max(40)
    .regex(/^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]*$/u, {
      error: 'no line breaks, control or invisible formatting characters',
    })
    .refine((name) => name.trim().length > 0, { error: 'must not be blank' }),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  timezone: TimezoneSchema.optional(),
  tideSource: z.enum(['niwa']).optional(),
  minTideM: z.number().optional(),
  avoidWindFrom: z.array(WindSectorSchema).default([]),
  // Per-location overrides of [defaults].
  beforeMinutes: thresholdFields.beforeMinutes.optional(),
  afterMinutes: thresholdFields.afterMinutes.optional(),
  maxWindKmh: thresholdFields.maxWindKmh.optional(),
  maxGustKmh: thresholdFields.maxGustKmh.optional(),
  maxPrecipPct: thresholdFields.maxPrecipPct.optional(),
  minVisibilityM: thresholdFields.minVisibilityM.optional(),
  minAirTempC: thresholdFields.minAirTempC.optional(),
};

/** A [[locations]] entry in config.toml. */
export const ConfigLocationSchema = z.strictObject(locationFields);

/** A location added at runtime; it may expire (e.g. a holiday spot). */
export const RuntimeLocationSchema = z.strictObject({
  ...locationFields,
  expires: IsoDateSchema.optional(),
});

/** data/locations.json */
export const LocationsFileSchema = z.strictObject({
  version: z.literal(1),
  locations: z.array(RuntimeLocationSchema).default([]),
  /** Ids of paused locations, from config.toml or runtime. */
  paused: z.array(LocationIdSchema).default([]),
});

export type ThresholdKey = keyof typeof thresholdFields;

export const THRESHOLD_KEYS = Object.keys(thresholdFields) as ThresholdKey[];

export type DefaultsConfig = z.output<typeof DefaultsSchema>;

/** Every threshold resolved for one location; only min_air_temp_c may stay unset. */
export type Thresholds = Pick<DefaultsConfig, ThresholdKey>;
export type ConfigLocation = z.output<typeof ConfigLocationSchema>;
export type RuntimeLocation = z.output<typeof RuntimeLocationSchema>;
export type LocationsFile = z.output<typeof LocationsFileSchema>;
export type WindSector = z.output<typeof WindSectorSchema>;
