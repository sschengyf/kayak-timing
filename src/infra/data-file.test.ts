import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { makeTempDir } from '../../test/helpers.js';
import { readDataFile, writeDataFile } from './data-file.js';

const Schema = z.strictObject({ version: z.literal(1), restDaysOnly: z.boolean().optional() });

describe('readDataFile', () => {
  it('treats a missing file as nothing saved yet', async () => {
    const path = join(await makeTempDir(), 'settings.json');
    expect(await readDataFile(path, Schema)).toEqual({ ok: true, data: undefined });
  });

  it('reads back what writeDataFile wrote', async () => {
    const path = join(await makeTempDir(), 'settings.json');
    await writeDataFile(path, { version: 1, restDaysOnly: false });
    expect(await readFile(path, 'utf8')).toBe('{\n  "version": 1,\n  "restDaysOnly": false\n}\n');
    expect(await readDataFile(path, Schema)).toEqual({
      ok: true,
      data: { version: 1, restDaysOnly: false },
    });
  });

  it('reports a corrupt file and leaves it as it is', async () => {
    const path = join(await makeTempDir(), 'settings.json');
    await writeFile(path, '{"version": 1,');
    const result = await readDataFile(path, Schema);
    expect(!result.ok && result.reason).toContain('is not valid JSON');
    expect(!result.ok && result.reason).toContain('Fix the file or delete it');
    expect(await readFile(path, 'utf8')).toBe('{"version": 1,');
  });

  it('reports content that does not match the schema, with camelCase paths', async () => {
    const path = join(await makeTempDir(), 'settings.json');
    await writeFile(path, '{"version": 1, "restDaysOnly": "yes"}');
    const result = await readDataFile(path, Schema);
    expect(!result.ok && result.reason).toContain('has invalid content');
    expect(!result.ok && result.reason).toContain('restDaysOnly: Invalid input: expected boolean');
  });
});
