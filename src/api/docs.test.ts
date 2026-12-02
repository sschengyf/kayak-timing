import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  ErrorResponseSchema,
  HealthResponseSchema,
  LocationsResponseSchema,
  PatchLocationBodySchema,
  PatchSettingsBodySchema,
  PutLocationBodySchema,
  SettingsResponseSchema,
  WindowsResponseSchema,
} from './schemas.js';

const SCHEMAS: Record<string, z.ZodType> = {
  ErrorResponse: ErrorResponseSchema,
  HealthResponse: HealthResponseSchema,
  WindowsResponse: WindowsResponseSchema,
  LocationsResponse: LocationsResponseSchema,
  PutLocationBody: PutLocationBodySchema,
  PatchLocationBody: PatchLocationBodySchema,
  SettingsResponse: SettingsResponseSchema,
  PatchSettingsBody: PatchSettingsBodySchema,
};

/** Each `<!-- schema: Name -->` marker and the JSON block after it. */
async function examples(): Promise<{ name: string; json: string }[]> {
  const text = await readFile(join(import.meta.dirname, '../../docs/api.md'), 'utf8');
  return [...text.matchAll(/<!-- schema: (\w+) -->\s*```json\n([\s\S]*?)```/g)].map((match) => ({
    name: match[1] ?? '',
    json: match[2] ?? '',
  }));
}

describe('docs/api.md', () => {
  it('has an example for every schema, and each one passes it', async () => {
    const found = await examples();
    expect(found.map((example) => example.name).sort()).toEqual(Object.keys(SCHEMAS).sort());
    for (const { name, json } of found) {
      const result = SCHEMAS[name]?.safeParse(JSON.parse(json));
      expect(result?.error, name).toBeUndefined();
    }
  });
});
