import type { z } from 'zod';
import { formatIssues } from './config/issues.js';
import { readJsonFile, writeFileAtomic } from './fs.js';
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
