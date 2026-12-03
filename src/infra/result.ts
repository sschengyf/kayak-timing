/** Expected failures are values, not exceptions; data sources use the same shape. */
export type Result<T> = { ok: true; data: T } | { ok: false; reason: string };

export const ok = <T>(data: T): Result<T> => ({ ok: true, data });

export const fail = <T = never>(reason: string): Result<T> => ({ ok: false, reason });
