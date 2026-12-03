import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { makeTempDir, recordingLogger } from '../../test/helpers.js';
import { readCacheFile, readDataFile, writeCacheFile, writeDataFile } from './data-file.js';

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

describe('readCacheFile', () => {
  it('reads a cache written by writeCacheFile, creating its directory', async () => {
    const log = recordingLogger();
    const path = join(await makeTempDir(), 'tides', 'browns-bay.json');
    await writeCacheFile(path, { version: 1 }, log);
    expect(await readCacheFile(path, Schema, log)).toEqual({ version: 1 });
    expect(log.lines).toEqual([]);
  });

  it('treats a missing file as no cache, without a warning', async () => {
    const log = recordingLogger();
    expect(await readCacheFile(join(await makeTempDir(), 'x.json'), Schema, log)).toBeUndefined();
    expect(log.lines).toEqual([]);
  });

  it('warns about a corrupt or invalid file and treats it as no cache', async () => {
    const log = recordingLogger();
    const dir = await makeTempDir();
    await writeFile(join(dir, 'broken.json'), '{"version"');
    await writeFile(join(dir, 'invalid.json'), '{"version": 2}');
    expect(await readCacheFile(join(dir, 'broken.json'), Schema, log)).toBeUndefined();
    expect(await readCacheFile(join(dir, 'invalid.json'), Schema, log)).toBeUndefined();
    expect(log.lines).toEqual([
      `warn ${join(dir, 'broken.json')} is corrupt; ignoring it and fetching again`,
      `warn ${join(dir, 'invalid.json')} is corrupt; ignoring it and fetching again`,
    ]);
  });
});

describe('cache files on a broken disk', () => {
  it('warns instead of throwing when the path cannot be read or written', async () => {
    const log = recordingLogger();
    const dir = await makeTempDir();
    // A directory where the file should be: reading gives EISDIR, writing fails too.
    const path = join(dir, 'tides');
    await mkdir(join(path, 'inner'), { recursive: true });
    expect(await readCacheFile(path, Schema, log)).toBeUndefined();
    await writeCacheFile(path, { version: 1 }, log);
    expect(log.lines).toEqual([
      `warn ${path} cannot be read (EISDIR); fetching again`,
      expect.stringMatching(
        new RegExp(`^warn ${path} cannot be written \\(E[A-Z]+\\); continuing without the cache$`),
      ),
    ]);
  });
});
