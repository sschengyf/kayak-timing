import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { z } from 'zod';
import { formatIssues } from './config/issues.js';
import { type JsonRead, readJsonFile, writeFileAtomic } from './fs.js';
import type { Logger } from './logger.js';
import { fail, ok, type Result } from './result.js';

/**
 * Reads a user-data JSON file (locations.json, settings.json). Missing means
 * "nothing saved yet"; a corrupt file is reported, never overwritten, because
 * it holds what the user set up.
 */
export async function readDataFile<S extends z.ZodType>(
  path: string,
  schema: S,
): Promise<Result<z.output<S> | undefined>> {
  const read = await readJsonFile(path);
  if (read.kind === 'missing') return ok(undefined);
  const fixHint = 'Fix the file or delete it to start over.';
  if (read.kind === 'corrupt') {
    return fail(`${path} is not valid JSON (${read.reason}). ${fixHint}`);
  }
  const parsed = schema.safeParse(read.data);
  if (!parsed.success) {
    return fail(
      `${path} has invalid content. ${fixHint}\n${formatIssues(parsed.error.issues, 'camel')}`,
    );
  }
  return ok(parsed.data);
}

export function writeDataFile(path: string, value: unknown): Promise<void> {
  return writeFileAtomic(path, `${JSON.stringify(value, null, 2)}\n`);
}

/**
 * Reads a cache file in data/ (tides, weather, holidays, timezones). These can
 * be fetched again, so a corrupt one is logged and treated as missing.
 */
export async function readCacheFile<S extends z.ZodType>(
  path: string,
  schema: S,
  log: Pick<Logger, 'warn'>,
  redo = 'fetching again',
): Promise<z.output<S> | undefined> {
  let read: JsonRead;
  try {
    read = await readJsonFile(path);
  } catch (error) {
    log.warn(`${path} cannot be read (${errorCode(error)}); ${redo}`);
    return undefined;
  }
  if (read.kind === 'missing') return undefined;
  const parsed = read.kind === 'ok' ? schema.safeParse(read.data) : undefined;
  if (parsed?.success) return parsed.data;
  log.warn(`${path} is corrupt; ignoring it and ${redo}`);
  return undefined;
}

/**
 * Writes a cache file, creating its subdirectory (data/tides/ etc.) first.
 * Never throws: a full or read-only disk loses the cache, not the data just fetched.
 */
export async function writeCacheFile(
  path: string,
  value: unknown,
  log: Pick<Logger, 'warn'>,
  lost = 'continuing without the cache',
): Promise<void> {
  try {
    await mkdir(dirname(path), { recursive: true });
    await writeDataFile(path, value);
  } catch (error) {
    log.warn(`${path} cannot be written (${errorCode(error)}); ${lost}`);
  }
}

const errorCode = (error: unknown) =>
  (error as NodeJS.ErrnoException | undefined)?.code ?? String(error);
