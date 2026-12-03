import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeTempDir } from '../../test/helpers.js';
import { ensureDataDir, isNotFound, readJsonFile, writeFileAtomic } from './fs.js';

describe('writeFileAtomic', () => {
  it('creates and replaces files', async () => {
    const dir = await makeTempDir();
    const path = join(dir, 'snapshot.json');
    await writeFileAtomic(path, 'first');
    await writeFileAtomic(path, 'second');
    expect(await readFile(path, 'utf8')).toBe('second');
    expect(await readdir(dir)).toEqual(['snapshot.json']);
  });

  it('leaves the original untouched and cleans up when writing fails midway', async () => {
    const dir = await makeTempDir();
    const path = join(dir, 'locations.json');
    await writeFile(path, '{"original":true}');

    // Invalid content makes the write itself throw after the temp file is open.
    await expect(writeFileAtomic(path, 42 as unknown as string)).rejects.toThrow();

    expect(await readFile(path, 'utf8')).toBe('{"original":true}');
    expect(await readdir(dir)).toEqual(['locations.json']);
  });

  it('cleans up when the final rename fails', async () => {
    const dir = await makeTempDir();
    const target = join(dir, 'occupied');
    await mkdir(join(target, 'child'), { recursive: true });

    await expect(writeFileAtomic(target, 'data')).rejects.toThrow();
    expect(await readdir(dir)).toEqual(['occupied']);
  });
});

describe('readJsonFile', () => {
  it('tells missing, valid and corrupt files apart', async () => {
    const dir = await makeTempDir();
    expect(await readJsonFile(join(dir, 'missing.json'))).toEqual({ kind: 'missing' });
    await writeFile(join(dir, 'ok.json'), '{"a":1}');
    expect(await readJsonFile(join(dir, 'ok.json'))).toEqual({ kind: 'ok', data: { a: 1 } });
    await writeFile(join(dir, 'bad.json'), '{');
    expect((await readJsonFile(join(dir, 'bad.json'))).kind).toBe('corrupt');
  });
});

describe('ensureDataDir', () => {
  it('creates nested directories', async () => {
    const dir = join(await makeTempDir(), 'a', 'b');
    expect(await ensureDataDir(dir)).toEqual({ ok: true, data: undefined });
    expect(await readdir(dir)).toEqual([]);
  });

  it('explains when the path cannot be a directory', async () => {
    const file = join(await makeTempDir(), 'file');
    await writeFile(file, '');
    const result = await ensureDataDir(join(file, 'data'));
    expect(!result.ok && result.reason).toContain('check KAYAK_DATA_DIR');
  });
});

describe('isNotFound', () => {
  it('recognises a missing file', async () => {
    const error = await readFile(join(await makeTempDir(), 'missing.json')).catch((e) => e);
    expect(isNotFound(error)).toBe(true);
    expect(isNotFound(new Error('other'))).toBe(false);
  });
});
