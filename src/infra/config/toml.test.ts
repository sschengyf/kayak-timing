import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeTempDir } from '../../../test/helpers.js';
import { readTomlFile } from './toml.js';

describe('readTomlFile', () => {
  it('returns the content with camelCase keys', async () => {
    const path = join(await makeTempDir(), 'config.toml');
    await writeFile(path, '[rest_days]\nrest_days_only = false\n');
    expect(await readTomlFile(path)).toEqual({
      ok: true,
      data: { restDays: { restDaysOnly: false } },
    });
  });

  it('refuses keys that are not snake_case instead of letting them override others', async () => {
    const path = join(await makeTempDir(), 'config.toml');
    await writeFile(path, '[defaults]\nmax_wind_kmh = 20\nmaxWindKmh = 9\n');
    const result = await readTomlFile(path);
    expect(!result.ok && result.reason).toContain(
      'keys are written in snake_case, e.g. max_wind_kmh; found "defaults.maxWindKmh"',
    );
  });

  it('reads unquoted dates as YYYY-MM-DD text, like quoted ones', async () => {
    const path = join(await makeTempDir(), 'config.toml');
    await writeFile(path, '[rest_days]\nextra_rest_days = [2026-12-24, "2026-12-29"]\n');
    expect(await readTomlFile(path)).toEqual({
      ok: true,
      data: { restDays: { extraRestDays: ['2026-12-24', '2026-12-29'] } },
    });
  });

  it('says how to create a missing file', async () => {
    const result = await readTomlFile(join(await makeTempDir(), 'config.toml'));
    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toContain('Copy config.example.toml to config.toml');
  });

  it('explains a directory left behind by Docker', async () => {
    const path = join(await makeTempDir(), 'config.toml');
    await mkdir(path);
    const result = await readTomlFile(path);
    expect(!result.ok && result.reason).toContain('is a directory');
  });

  it('reports where the TOML is broken', async () => {
    const path = join(await makeTempDir(), 'config.toml');
    await writeFile(path, '[user]\nhome_timezone = \n');
    const result = await readTomlFile(path);
    expect(!result.ok && result.reason).toMatch(/not valid TOML \(line 2, column \d+\)/);
  });
});
