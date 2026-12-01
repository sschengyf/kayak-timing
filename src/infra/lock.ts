import { readFileSync, unlinkSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { link, readFile, unlink, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { fail, ok, type Result } from './result.js';

const LockSchema = z.object({ pid: z.number(), hostname: z.string(), startedAt: z.string() });

export type LockOwner = z.output<typeof LockSchema>;

export interface Lock {
  /** Removes the lock file if it is still ours. Never throws. */
  release(): Promise<void>;
  /** The same, for an exit that cannot wait. */
  releaseSync(): void;
}

export interface LockIdentity {
  pid: number;
  hostname: string;
  now: Date;
  isAlive: (pid: number) => boolean;
}

/** Whether a process with this pid exists on this host. */
export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it exists but belongs to someone else.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function parseOwner(text: string): LockOwner | undefined {
  try {
    const parsed = LockSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A lock left behind by a process that is gone. Only decidable on the same
 * host: a container and the Mac have different hostnames and pids, so a lock
 * from the other side is never taken over without the user deleting it.
 * Our own pid counts as gone: in a restarted container it is always 1.
 */
function isLeftOver(owner: LockOwner | undefined, self: LockIdentity): boolean {
  if (owner === undefined) return true;
  if (owner.hostname !== self.hostname) return false;
  return owner.pid === self.pid || !self.isAlive(owner.pid);
}

/**
 * Writes the owner to a temp file and links it into place, which fails if the
 * lock exists. The lock therefore never exists without its content, so an
 * unreadable one is damage, not another instance halfway through creating it.
 */
async function create(path: string, owner: LockOwner): Promise<'created' | 'exists'> {
  const tempPath = `${path}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    await writeFile(tempPath, `${JSON.stringify(owner)}\n`, 'utf8');
    await link(tempPath, path);
    return 'created';
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return 'exists';
    throw error;
  } finally {
    await unlink(tempPath).catch(() => undefined);
  }
}

const isOurs = (text: string, owner: LockOwner) => {
  const found = parseOwner(text);
  return (
    found?.pid === owner.pid &&
    found.hostname === owner.hostname &&
    found.startedAt === owner.startedAt
  );
};

function lockFor(path: string, owner: LockOwner): Lock {
  return {
    async release() {
      try {
        if (isOurs(await readFile(path, 'utf8'), owner)) await unlink(path);
      } catch {
        // Already gone or unreadable: nothing of ours to remove.
      }
    },
    releaseSync() {
      try {
        if (isOurs(readFileSync(path, 'utf8'), owner)) unlinkSync(path);
      } catch {
        // As above.
      }
    },
  };
}

/** Makes sure only one service uses a data directory; see PLAN.md, stage 5a. */
export async function acquireLock(path: string, self: LockIdentity): Promise<Result<Lock>> {
  const owner: LockOwner = {
    pid: self.pid,
    hostname: self.hostname,
    startedAt: self.now.toISOString(),
  };
  try {
    if ((await create(path, owner)) === 'created') return ok(lockFor(path, owner));
    const existing = parseOwner(await readFile(path, 'utf8'));
    if (isLeftOver(existing, self)) {
      await unlink(path);
      if ((await create(path, owner)) === 'created') return ok(lockFor(path, owner));
    }
    const holder =
      existing === undefined
        ? 'unknown owner'
        : `pid ${existing.pid} on ${existing.hostname} since ${existing.startedAt}`;
    return fail(
      `another kayak instance is using this data directory (${holder}); if none is running, delete ${path}`,
    );
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? String(error);
    return fail(`${path} cannot be created (${code})`);
  }
}
