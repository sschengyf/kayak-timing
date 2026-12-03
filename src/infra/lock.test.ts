import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeTempDir } from '../../test/helpers.js';
import { acquireLock, isProcessAlive, type LockIdentity } from './lock.js';

const now = new Date('2026-12-01T00:00:00Z');
const self: LockIdentity = { pid: 1, hostname: 'kayak', now, isAlive: () => true };

async function lockPath(existing?: object | string) {
  const path = join(await makeTempDir(), 'app.lock');
  if (existing !== undefined) {
    await writeFile(path, typeof existing === 'string' ? existing : JSON.stringify(existing));
  }
  return path;
}

const owner = (pid: number, hostname: string) => ({ pid, hostname, startedAt: 'earlier' });

describe('acquireLock', () => {
  it('creates the lock with who holds it, and removes it on release', async () => {
    const path = await lockPath();
    const lock = await acquireLock(path, self);
    expect(lock.ok).toBe(true);
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({
      pid: 1,
      hostname: 'kayak',
      startedAt: '2026-12-01T00:00:00.000Z',
    });
    if (lock.ok) await lock.data.release();
    await expect(readFile(path)).rejects.toThrow(/ENOENT/);
  });

  it('refuses while another process on this host holds it, and says how to fix it', async () => {
    const path = await lockPath(owner(42, 'kayak'));
    const result = await acquireLock(path, self);
    expect(result).toEqual({
      ok: false,
      reason: `another kayak instance is using this data directory (pid 42 on kayak since earlier); if none is running, delete ${path}`,
    });
  });

  it('refuses a lock from another host even if that pid is not running here', async () => {
    const path = await lockPath(owner(42, 'MacBook'));
    const result = await acquireLock(path, { ...self, isAlive: () => false });
    expect(!result.ok && result.reason).toContain('pid 42 on MacBook');
  });

  it('takes over a lock left by a process that is gone, or by its own pid after a restart', async () => {
    for (const existing of [owner(42, 'kayak'), owner(1, 'kayak'), 'not json']) {
      const path = await lockPath(existing);
      const result = await acquireLock(path, { ...self, isAlive: (pid) => pid !== 42 });
      expect(result.ok, JSON.stringify(existing)).toBe(true);
      expect(JSON.parse(await readFile(path, 'utf8')).startedAt).toBe(now.toISOString());
    }
  });

  it('does not remove a lock that someone else took over meanwhile', async () => {
    const path = await lockPath();
    const lock = await acquireLock(path, self);
    await writeFile(path, JSON.stringify(owner(7, 'kayak')));
    if (lock.ok) {
      await lock.data.release();
      lock.data.releaseSync();
    }
    expect(JSON.parse(await readFile(path, 'utf8')).pid).toBe(7);
  });

  it('reports a data directory where the lock cannot be created', async () => {
    const path = join(await makeTempDir(), 'missing-dir', 'app.lock');
    const result = await acquireLock(path, self);
    expect(!result.ok && result.reason).toBe(`${path} cannot be created (ENOENT)`);
  });
});

describe('isProcessAlive', () => {
  it('knows this process is running', () => {
    expect(isProcessAlive(process.pid)).toBe(true);
  });
});
