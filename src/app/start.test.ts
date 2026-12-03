import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeFetch, jsonResponse, makeTempDir, readFixture } from '../../test/helpers.js';
import { StartupError } from './setup.js';
import { start } from './start.js';
import { fetchDry } from './fetch-dry.js';
import { windowsDry } from './windows-dry.js';

/** A working directory with the example config and an empty data directory. */
async function workDir() {
  const cwd = await makeTempDir();
  await copyFile(join(import.meta.dirname, '../../config.example.toml'), join(cwd, 'config.toml'));
  const env = { NIWA_API_KEY: 'test-niwa-key', KAYAK_API_TOKEN: 'x'.repeat(32) };
  return { cwd, env, dataDir: join(cwd, 'data') };
}

describe('start', () => {
  it('releases the lock and fails when the port is in use, before fetching anything', async () => {
    const { cwd, env, dataDir } = await workDir();
    const blocker = createServer();
    await new Promise<void>((resolve) => blocker.listen(0, '127.0.0.1', resolve));
    const address = blocker.address();
    const port = typeof address === 'object' && address !== null ? address.port : 0;
    const config = await readFile(join(cwd, 'config.toml'), 'utf8');
    await writeFile(join(cwd, 'config.toml'), config.replace('port = 8787', `port = ${port}`));
    try {
      await expect(start(env, cwd)).rejects.toThrow(`port ${port} is already in use`);
      expect(await readdir(dataDir)).toEqual([]);
    } finally {
      blocker.close();
    }
  });

  it('refuses to start while another instance holds the data directory', async () => {
    const { cwd, env, dataDir } = await workDir();
    await mkdir(dataDir);
    const owner = { pid: 42, hostname: 'some-other-host', startedAt: '2026-12-01T00:00:00Z' };
    await writeFile(join(dataDir, 'app.lock'), JSON.stringify(owner));
    const started = start(env, cwd);
    await expect(started).rejects.toBeInstanceOf(StartupError);
    await expect(started).rejects.toThrow(
      'another kayak instance is using this data directory (pid 42 on some-other-host since 2026-12-01T00:00:00Z)',
    );
  });
});

const recordedFetch = async () =>
  fakeFetch(
    jsonResponse(await readFixture('open-meteo-browns-bay.json')),
    jsonResponse(await readFixture('niwa-browns-bay.json')),
    jsonResponse(await readFixture('nager-nz-2026.json')),
    jsonResponse(await readFixture('nager-nz-2027.json')),
  );

describe('the dry-run commands', () => {
  it('fetch:dry takes no lock and writes no snapshot', async () => {
    const { cwd, env, dataDir } = await workDir();
    const lines: string[] = [];
    await fetchDry(env, cwd, ['browns-bay'], (line) => lines.push(line), await recordedFetch());
    expect(lines.join('\n')).toContain('browns-bay "Browns Bay"');
    const files = await readdir(dataDir);
    expect(files).not.toContain('snapshot.json');
    expect(files).not.toContain('app.lock');
  });

  it('windows:dry takes no lock and writes no snapshot', async () => {
    const { cwd, env, dataDir } = await workDir();
    const fetch = await recordedFetch();
    const lines: string[] = [];
    await windowsDry(env, cwd, ['browns-bay'], (line) => lines.push(line), fetch);
    expect(lines.join('\n')).toContain('== browns-bay "Browns Bay"');
    const files = await readdir(dataDir);
    expect(files).not.toContain('snapshot.json');
    expect(files).not.toContain('app.lock');
  });
});
