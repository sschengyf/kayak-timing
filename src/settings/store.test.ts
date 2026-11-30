import { describe, expect, it } from 'vitest';
import { makeTempDir } from '../../test/helpers.js';
import { readSettingsFile, writeSettingsFile } from './store.js';

describe('settings.json', () => {
  it('round-trips the runtime settings', async () => {
    const dir = await makeTempDir();
    expect(await readSettingsFile(dir)).toEqual({ ok: true, data: undefined });
    await writeSettingsFile(dir, { version: 1, restDaysOnly: false });
    expect(await readSettingsFile(dir)).toEqual({
      ok: true,
      data: { version: 1, restDaysOnly: false },
    });
  });
});
