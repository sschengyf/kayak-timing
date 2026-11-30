import { redact } from '#/infra/index.js';

export type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export type HttpResult =
  | { ok: true; data: unknown }
  /** body: the whole redacted error body, for sources that parse error details. */
  | { ok: false; reason: string; status?: number; body?: string };

const TIMEOUT_MS = 20_000;
// Enough of an error body to see what went wrong without flooding the log.
const BODY_EXCERPT_LENGTH = 300;

function describeError(error: unknown, timeoutMs: number): string {
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return `timed out after ${timeoutMs / 1000} s`;
  }
  if (!(error instanceof Error)) return String(error);
  // fetch reports DNS and connection errors as "fetch failed" with the cause inside.
  const cause = error.cause as NodeJS.ErrnoException | undefined;
  const detail = cause?.code ?? cause?.message;
  return detail ? `${error.message} (${detail})` : error.message;
}

/** GETs JSON. Never throws; failures carry a redacted reason and, for HTTP errors, the status. */
export async function getJson(
  fetchFn: Fetch,
  url: string,
  options: { headers?: Record<string, string>; timeoutMs?: number } = {},
): Promise<HttpResult> {
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
  let status: number;
  let text: string;
  try {
    const response = await fetchFn(url, {
      headers: options.headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    status = response.status;
    text = await response.text();
  } catch (error) {
    return { ok: false, reason: redact(describeError(error, timeoutMs)) };
  }
  if (status < 200 || status >= 300) {
    // Redact before cutting, so a secret across the cut cannot leak its first half.
    const body = redact(text);
    const excerpt = body.slice(0, BODY_EXCERPT_LENGTH);
    return { ok: false, reason: `HTTP ${status}: ${excerpt}`, status, body };
  }
  try {
    return { ok: true, data: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, reason: 'response is not valid JSON' };
  }
}
