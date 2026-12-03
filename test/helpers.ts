import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Logger } from '#/infra/index.js';

/** A fresh empty directory under the OS temp dir. */
export function makeTempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'kayak-test-'));
}

/** A logger that keeps lines as "<level> <message>" for assertions. */
export function recordingLogger(): Logger & { lines: string[] } {
  const lines: string[] = [];
  const log =
    (level: string) =>
    (message: string, ...details: unknown[]) =>
      lines.push([level, message, ...details.map(String)].join(' '));
  return { lines, info: log('info'), warn: log('warn'), error: log('error') };
}

/** A recorded API response from test/fixtures/, as text. */
export function readFixture(name: string): Promise<string> {
  return readFile(join(import.meta.dirname, 'fixtures', name), 'utf8');
}

export interface FakeFetch {
  (input: string | URL | Request, init?: RequestInit): Promise<Response>;
  calls: { url: string; headers: Record<string, string> }[];
}

/**
 * A fetch that answers each request with the next response in the list and
 * records what was asked. A response may be a function, e.g. to hang until aborted.
 */
export function fakeFetch(
  ...responses: (Response | ((init?: RequestInit) => Promise<Response>))[]
): FakeFetch {
  const queue = [...responses];
  const calls: FakeFetch['calls'] = [];
  const fn = async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(input),
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
    });
    const next = queue.shift();
    if (next === undefined) throw new Error(`unexpected request: ${String(input)}`);
    return typeof next === 'function' ? next(init) : next;
  };
  return Object.assign(fn, { calls });
}

/** A fetch that waits until the request is aborted (by the timeout), like a hung server. */
export const hangUntilAborted = (init?: RequestInit) =>
  new Promise<Response>((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
  });

export const jsonResponse = (body: unknown, status = 200) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
