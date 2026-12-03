import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { formatIssues } from './issues.js';

const Schema = z.strictObject({
  restDays: z.strictObject({ restDaysOnly: z.boolean() }),
  locations: z.array(z.strictObject({ maxWindKmh: z.number() })),
});

const issuesOf = (value: unknown) => {
  const result = Schema.safeParse(value);
  if (result.success) throw new Error('expected a failure');
  return result.error.issues;
};

describe('formatIssues', () => {
  const issues = issuesOf({
    restDays: { restDaysOnly: 'yes' },
    locations: [{ maxWindKmh: 10 }, { maxWindKmh: 'x', maxWndKmh: 3 }],
  });

  it('writes paths in snake_case for config.toml', () => {
    const text = formatIssues(issues, 'snake');
    expect(text).toContain('  - rest_days.rest_days_only: Invalid input: expected boolean');
    expect(text).toContain('  - locations[1].max_wind_kmh: Invalid input: expected number');
    expect(text).toContain('  - locations[1]: unknown key "max_wnd_kmh"');
  });

  it('keeps camelCase for JSON files', () => {
    const text = formatIssues(issues, 'camel');
    expect(text).toContain('restDays.restDaysOnly');
    expect(text).toContain('unknown key "maxWndKmh"');
  });
});
