import { z } from 'zod';
import {
  fail,
  formatIssues,
  ok,
  readTomlFile,
  type Result,
  ServiceSchema,
  UserSchema,
} from '#/infra/index.js';
import { ConfigLocationSchema, DefaultsSchema } from '#/locations/index.js';
import { AvailabilitySchema, RestDaysSchema } from '#/settings/index.js';

/** The whole config.toml, assembled from the sections each module owns. */
export const ConfigSchema = z.strictObject({
  user: UserSchema,
  service: ServiceSchema.prefault({}),
  defaults: DefaultsSchema.prefault({}),
  restDays: RestDaysSchema.prefault({}),
  availability: AvailabilitySchema.optional(),
  locations: z.array(ConfigLocationSchema).default([]),
});

export type Config = z.output<typeof ConfigSchema>;

/** Parses already-read TOML content; all problems are reported at once. */
export function parseConfig(content: unknown, path: string): Result<Config> {
  const parsed = ConfigSchema.safeParse(content);
  if (parsed.success) return ok(parsed.data);
  return fail(`${path} has errors:\n${formatIssues(parsed.error.issues, 'snake')}`);
}

export async function loadConfig(path: string): Promise<Result<Config>> {
  const read = await readTomlFile(path);
  return read.ok ? parseConfig(read.data, path) : read;
}
