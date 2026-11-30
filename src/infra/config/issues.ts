import type { z } from 'zod';
import { snakeCase } from './keys.js';

export type KeyStyle = 'snake' | 'camel';

function formatPath(path: readonly PropertyKey[], style: KeyStyle): string {
  return path.reduce<string>((text, segment) => {
    if (typeof segment === 'number') return `${text}[${segment}]`;
    const key = style === 'snake' ? snakeCase(String(segment)) : String(segment);
    return text === '' ? key : `${text}.${key}`;
  }, '');
}

function formatIssue(issue: z.core.$ZodIssue, style: KeyStyle): string {
  const where = formatPath(issue.path, style);
  // zod names unknown keys in its message; rebuild it so the names match the file.
  const message =
    issue.code === 'unrecognized_keys'
      ? `unknown key${issue.keys.length > 1 ? 's' : ''} ${issue.keys
          .map((key) => `"${style === 'snake' ? snakeCase(key) : key}"`)
          .join(', ')}`
      : issue.message;
  return where === '' ? message : `${where}: ${message}`;
}

/** One line per issue, with paths in the style of the file the user edits. */
export function formatIssues(issues: readonly z.core.$ZodIssue[], style: KeyStyle): string {
  return issues.map((issue) => `  - ${formatIssue(issue, style)}`).join('\n');
}
