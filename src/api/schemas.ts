import { z } from 'zod';
import { LocationIdSchema, RuntimeLocationSchema } from '#/locations/index.js';
import { GoodWindowSchema, WindowHourSchema } from '#/windows/index.js';

// Requests.

/** PUT /v1/locations/<id>: a runtime location; the id comes from the path. */
export const PutLocationBodySchema = RuntimeLocationSchema.omit({ id: true });

export const PatchLocationBodySchema = z.strictObject({ paused: z.boolean() });

export const PatchSettingsBodySchema = z.strictObject({ restDaysOnly: z.boolean() });

/** GET /v1/windows; query values are strings, unknown parameters are refused. */
export const windowsQuerySchema = (forecastDays: number) =>
  z.strictObject({
    location: LocationIdSchema.optional(),
    days: z
      .string()
      .regex(/^\d+$/, { error: `expected a whole number from 1 to ${forecastDays}` })
      .transform(Number)
      .pipe(
        z
          .number()
          .min(1)
          .max(forecastDays, { error: `at most ${forecastDays} (forecast_days)` }),
      )
      .optional(),
    include: z.literal('text', { error: 'the only value is "text"' }).optional(),
  });

// Responses. Times are ISO 8601: in the location's timezone with its offset,
// or UTC ("Z") for times that belong to no location.

const IsoTimeSchema = z.iso.datetime({ offset: true });

export const ErrorResponseSchema = z.strictObject({ error: z.string() });

export const HealthResponseSchema = z.strictObject({
  ok: z.boolean(),
  lastRefreshAt: IsoTimeSchema.nullable(),
});

const HourViewSchema = z.strictObject({ ...WindowHourSchema.shape, time: IsoTimeSchema });

export const WindowViewSchema = z.strictObject({
  ...GoodWindowSchema.shape,
  start: IsoTimeSchema,
  end: IsoTimeSchema,
  highTide: z.strictObject({ time: IsoTimeSchema, heightM: z.number() }),
  sunrise: IsoTimeSchema,
  sunset: IsoTimeSchema,
  hours: z.array(HourViewSchema),
  /** Only with include=text. */
  text: z.string().optional(),
});

const LocationWindowsSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  timezone: z.string().nullable(),
  status: z.enum(['ok', 'stale', 'error']),
  /** The last success; null when there has been none. */
  updatedAt: IsoTimeSchema.nullable(),
  /** Why it is stale or in error. */
  error: z.string().optional(),
  windows: z.array(WindowViewSchema),
});

export const WindowsResponseSchema = z.strictObject({
  generatedAt: IsoTimeSchema,
  /** Calendar days covered: the `days` asked for, or forecast_days. */
  days: z.int().positive(),
  restDaysOnly: z.boolean(),
  holidays: z.enum(['ok', 'unavailable']),
  locations: z.array(LocationWindowsSchema),
});

export const LocationViewSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  timezone: z.string().nullable(),
  timezoneSource: z.enum(['config', 'coordinates']).nullable(),
  /** null where no tide source covers the location yet. */
  tideSource: z.enum(['niwa']).nullable(),
  minTideM: z.number().nullable(),
  avoidWindFrom: z.array(z.strictObject({ from: z.number(), to: z.number(), maxKmh: z.number() })),
  thresholds: z.strictObject({
    beforeMinutes: z.number(),
    afterMinutes: z.number(),
    maxWindKmh: z.number(),
    maxGustKmh: z.number(),
    maxPrecipPct: z.number(),
    minVisibilityM: z.number(),
    minAirTempC: z.number().nullable(),
  }),
  source: z.enum(['config', 'runtime']),
  state: z.enum(['active', 'paused', 'expired']),
  expires: z.string().nullable(),
});

export const LocationsResponseSchema = z.strictObject({ locations: z.array(LocationViewSchema) });

export const SettingsResponseSchema = z.strictObject({
  restDaysOnly: z.boolean(),
  restDaysOnlySource: z.enum(['config', 'runtime']),
});

export type WindowsResponse = z.output<typeof WindowsResponseSchema>;
export type LocationWindows = z.output<typeof LocationWindowsSchema>;
export type WindowView = z.output<typeof WindowViewSchema>;
export type LocationView = z.output<typeof LocationViewSchema>;
export type SettingsResponse = z.output<typeof SettingsResponseSchema>;
export type HealthResponse = z.output<typeof HealthResponseSchema>;
export type LocationsResponse = z.output<typeof LocationsResponseSchema>;
