// TOML uses snake_case; code and JSON use camelCase. Keys are converted on the
// way in and error paths on the way back, so each schema exists only once.

export const camelCase = (key: string): string =>
  key.replace(/_([a-z0-9])/g, (_match, char: string) => char.toUpperCase());

export const snakeCase = (key: string): string =>
  key.replace(/[A-Z]/g, (char) => `_${char.toLowerCase()}`);

const SNAKE_KEY = /^[a-z0-9]+(_[a-z0-9]+)*$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date)
  );
}

/**
 * The path of the first key that is not snake_case, e.g. `defaults.maxWindKmh`.
 * Such keys must be refused before camelizing: `maxWindKmh` would otherwise
 * pass as `max_wind_kmh`, or silently override it when both are written.
 */
export function findNonSnakeKey(value: unknown, path = ''): string | undefined {
  const entries = Array.isArray(value)
    ? value.map((inner, index) => [`${path}[${index}]`, inner, true] as const)
    : isPlainObject(value)
      ? Object.entries(value).map(
          ([key, inner]) =>
            [path === '' ? key : `${path}.${key}`, inner, SNAKE_KEY.test(key)] as const,
        )
      : [];
  for (const [innerPath, inner, keyOk] of entries) {
    if (!keyOk) return innerPath;
    const found = findNonSnakeKey(inner, innerPath);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Returns a copy with every object key, at any depth, in camelCase. */
export function camelizeKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(camelizeKeys);
  if (!isPlainObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [camelCase(key), camelizeKeys(inner)]),
  );
}
