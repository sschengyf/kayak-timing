import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeTempDir, recordingLogger } from '../../test/helpers.js';
import { forgetLocation } from './forget.js';

async function write(path: string, value: unknown) {
  await mkdir(join(path, '..'), { recursive: true });
  await writeFile(path, JSON.stringify(value));
}

describe('forgetLocation', () => {
  it('removes the tide and weather caches and the timezone entry, keeping other locations', async () => {
    const dataDir = await makeTempDir();
    const log = recordingLogger();
    for (const id of ['hahei', 'browns-bay']) {
      await write(join(dataDir, 'tides', `${id}.json`), {});
      await write(join(dataDir, 'weather', `${id}.json`), {});
    }
    const entry = { timezone: 'Pacific/Auckland', latitude: -36.9, longitude: 175.8 };
    await write(join(dataDir, 'timezones.json'), {
      version: 1,
      locations: { hahei: entry, 'browns-bay': entry },
    });

    await forgetLocation({ dataDir, log }, 'hahei');

    expect(await readdir(join(dataDir, 'tides'))).toEqual(['browns-bay.json']);
    expect(await readdir(join(dataDir, 'weather'))).toEqual(['browns-bay.json']);
    const timezones = JSON.parse(await readFile(join(dataDir, 'timezones.json'), 'utf8'));
    expect(Object.keys(timezones.locations)).toEqual(['browns-bay']);
    expect(log.lines).toEqual([]);
  });

  it('does nothing when there is nothing cached', async () => {
    const dataDir = await makeTempDir();
    const log = recordingLogger();
    await forgetLocation({ dataDir, log }, 'hahei');
    expect(await readdir(dataDir)).toEqual([]);
    expect(log.lines).toEqual([]);
  });
});
