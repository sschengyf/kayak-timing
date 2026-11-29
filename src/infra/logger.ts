export type LogLevel = 'info' | 'warn' | 'error';

export interface Logger {
  info(message: string, ...details: unknown[]): void;
  warn(message: string, ...details: unknown[]): void;
  error(message: string, ...details: unknown[]): void;
}

type Writer = (level: LogLevel, line: string) => void;

const REDACTED = '***';

// Very short values would redact unrelated text, so they are not registered.
const MIN_SECRET_LENGTH = 6;

const secrets = new Set<string>();

export function registerSecrets(values: Iterable<string | undefined | null>): void {
  for (const value of values) {
    if (value && value.length >= MIN_SECRET_LENGTH) secrets.add(value);
  }
}

export function clearSecretsForTesting(): void {
  secrets.clear();
}

export function redact(text: string): string {
  // Longest first, so a secret that contains another is replaced whole.
  const ordered = [...secrets].sort((a, b) => b.length - a.length);
  return ordered.reduce((result, secret) => result.split(secret).join(REDACTED), text);
}

// Guards against cause chains that loop back on themselves.
const MAX_CAUSE_DEPTH = 5;

function formatError(error: Error, depth: number): string {
  const own = error.stack ?? `${error.name}: ${error.message}`;
  if (error.cause === undefined || depth >= MAX_CAUSE_DEPTH) return own;
  return `${own}\nCaused by: ${formatDetail(error.cause, depth + 1)}`;
}

// JSON.stringify turns an Error into {}; keep its name and message instead.
const errorsAsText = (_key: string, value: unknown) =>
  value instanceof Error ? `${value.name}: ${value.message}` : value;

function formatDetail(detail: unknown, depth = 0): string {
  if (detail instanceof Error) return formatError(detail, depth);
  if (typeof detail === 'string') return detail;
  try {
    return JSON.stringify(detail, errorsAsText);
  } catch {
    return String(detail);
  }
}

export function formatLine(level: LogLevel, message: string, details: unknown[], now: Date) {
  const parts = [message, ...details.map(formatDetail)];
  return redact(`${now.toISOString()} [${level.toUpperCase()}] ${parts.join(' ')}`);
}

const consoleWriter: Writer = (level, line) => {
  if (level === 'info') console.log(line);
  else console.error(line);
};

export function createLogger(
  writer: Writer = consoleWriter,
  clock: () => Date = () => new Date(),
): Logger {
  const log =
    (level: LogLevel) =>
    (message: string, ...details: unknown[]) =>
      writer(level, formatLine(level, message, details, clock()));
  return { info: log('info'), warn: log('warn'), error: log('error') };
}

export const logger = createLogger();
