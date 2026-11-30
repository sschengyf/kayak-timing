import { readFile, stat } from 'node:fs/promises';
import { parse, TomlDate, TomlError } from 'smol-toml';
import { isNotFound } from '../fs.js';
import { fail, ok, type Result } from '../result.js';
import { camelizeKeys, findNonSnakeKey } from './keys.js';

/** Unquoted TOML dates (extra_rest_days = [2026-12-24]) become the same YYYY-MM-DD strings as quoted ones. */
function datesToText(value: unknown): unknown {
  if (value instanceof TomlDate) return value.toISOString();
  if (Array.isArray(value)) return value.map(datesToText);
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [key, datesToText(inner)]),
    );
  }
  return value;
}

async function readText(path: string): Promise<Result<string>> {
  try {
    if ((await stat(path)).isDirectory()) {
      // Docker creates a directory when a bind-mounted file does not exist yet.
      return fail(
        `${path} is a directory, not a file. Docker creates one when the file is missing: remove it and copy config.example.toml to config.toml.`,
      );
    }
    return ok(await readFile(path, 'utf8'));
  } catch (error) {
    if (isNotFound(error)) {
      return fail(`${path} not found. Copy config.example.toml to config.toml and edit it.`);
    }
    const code = (error as NodeJS.ErrnoException).code ?? String(error);
    return fail(`${path} cannot be read (${code})`);
  }
}

/** Reads a TOML file and returns its content with camelCase keys. */
export async function readTomlFile(path: string): Promise<Result<unknown>> {
  const text = await readText(path);
  if (!text.ok) return text;
  let content: unknown;
  try {
    content = parse(text.data);
  } catch (error) {
    if (!(error instanceof TomlError)) throw error;
    return fail(
      `${path} is not valid TOML (line ${error.line}, column ${error.column}): ${error.message.split('\n')[0]}`,
    );
  }
  const badKey = findNonSnakeKey(content);
  if (badKey !== undefined) {
    return fail(`${path}: keys are written in snake_case, e.g. max_wind_kmh; found "${badKey}"`);
  }
  return ok(camelizeKeys(datesToText(content)));
}
