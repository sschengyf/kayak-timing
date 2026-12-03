import { afterEach, describe, expect, it } from 'vitest';
import {
  clearSecretsForTesting,
  createLogger,
  formatLine,
  type LogLevel,
  redact,
  registerSecrets,
} from './logger.js';

const NOW = new Date('2026-12-05T21:14:00Z');

afterEach(() => clearSecretsForTesting());

describe('redact', () => {
  it('replaces every registered secret', () => {
    registerSecrets(['niwa-key-123456', 'token-abcdef']);
    expect(redact('x-apikey: niwa-key-123456, again niwa-key-123456; token-abcdef')).toBe(
      'x-apikey: ***, again ***; ***',
    );
  });

  it('replaces a secret that contains another one whole', () => {
    registerSecrets(['abcdef', 'abcdef-longer']);
    expect(redact('abcdef-longer')).toBe('***');
  });

  it('ignores missing and very short values', () => {
    registerSecrets([undefined, null, '', 'abc']);
    expect(redact('abc stays')).toBe('abc stays');
  });
});

describe('formatLine', () => {
  it('prefixes a UTC timestamp and the level', () => {
    expect(formatLine('warn', 'Tide fetch failed', ['browns-bay'], NOW)).toBe(
      '2026-12-05T21:14:00.000Z [WARN] Tide fetch failed browns-bay',
    );
  });

  it('includes error causes and redacts them', () => {
    registerSecrets(['secret-value']);
    const error = new Error('outer', { cause: new Error('inner secret-value') });
    const line = formatLine('error', 'Failed', [error], NOW);
    expect(line).toContain('outer');
    expect(line).toContain('Caused by: Error: inner ***');
    expect(line).not.toContain('secret-value');
  });

  it('keeps the message of an error nested in an object', () => {
    const line = formatLine(
      'warn',
      'Refresh failed',
      [{ location: 'hahei-beach', error: new TypeError('fetch failed') }],
      NOW,
    );
    expect(line).toContain('{"location":"hahei-beach","error":"TypeError: fetch failed"}');
  });

  it('stops following a cause chain that loops', () => {
    const error = new Error('loop');
    error.cause = error;
    expect(formatLine('error', 'Failed', [error], NOW).split('Caused by:')).toHaveLength(6);
  });

  it('serialises objects as JSON', () => {
    expect(formatLine('info', 'state', [{ windows: 2 }], NOW)).toBe(
      '2026-12-05T21:14:00.000Z [INFO] state {"windows":2}',
    );
  });
});

describe('createLogger', () => {
  it('sends each level to the writer', () => {
    const lines: [LogLevel, string][] = [];
    const log = createLogger(
      (level, line) => lines.push([level, line]),
      () => NOW,
    );
    log.info('a');
    log.error('b');
    expect(lines).toEqual([
      ['info', '2026-12-05T21:14:00.000Z [INFO] a'],
      ['error', '2026-12-05T21:14:00.000Z [ERROR] b'],
    ]);
  });
});
