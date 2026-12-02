import type { Logger } from '#/infra/index.js';
import type { Watcher } from '#/watcher/index.js';
import type { Store } from './store.js';

export interface ApiRequest {
  method: string;
  /** Decoded path parameters, e.g. the location id. */
  params: Record<string, string>;
  query: URLSearchParams;
  /** Parsed JSON; undefined for requests without a body. */
  body: unknown;
}

export interface ApiResponse {
  status: number;
  /** Sent as JSON; none for 204. */
  body?: unknown;
  headers?: Record<string, string>;
}

/** What the handlers use; the service wires the real ones, tests their own. */
export interface ApiDeps {
  store: Store;
  watcher: Pick<Watcher, 'snapshot' | 'run' | 'refresh' | 'recompute'>;
  /** Removes a deleted location's caches. */
  forgetLocation: (id: string) => Promise<void>;
  homeTimezone: string;
  forecastDays: number;
  maxStaleHours: number;
  clock: () => Date;
  log: Logger;
}

export type Handler = (request: ApiRequest, deps: ApiDeps) => ApiResponse | Promise<ApiResponse>;

export const json = (status: number, body: unknown): ApiResponse => ({ status, body });

export const errorResponse = (status: number, error: string): ApiResponse => ({
  status,
  body: { error },
});
