import { getHealth } from './health.js';
import { deleteLocation, getLocations, patchLocation, putLocation } from './locations.js';
import { getSettings, patchSettings } from './settings.js';
import type { Handler } from './types.js';
import { getWindows } from './windows.js';

interface Route {
  /** Path segments; ":name" captures one segment as a parameter. */
  path: string[];
  methods: Record<string, Handler>;
  /** Without a token: only the health check, which reveals nothing private. */
  public?: boolean;
  /** Whether query parameters are allowed; elsewhere any is refused as a likely typo. */
  query?: boolean;
}

const ROUTES: Route[] = [
  { path: ['health'], methods: { GET: getHealth }, public: true },
  { path: ['v1', 'windows'], methods: { GET: getWindows }, query: true },
  { path: ['v1', 'locations'], methods: { GET: getLocations } },
  {
    path: ['v1', 'locations', ':id'],
    methods: { PUT: putLocation, PATCH: patchLocation, DELETE: deleteLocation },
  },
  { path: ['v1', 'settings'], methods: { GET: getSettings, PATCH: patchSettings } },
];

export type Match =
  | { kind: 'found'; route: Route; params: Record<string, string> }
  | { kind: 'not-found' }
  | { kind: 'bad-path' };

/** Finds the route for a URL path; segments are percent-decoded. */
export function matchRoute(pathname: string): Match {
  let segments: string[];
  try {
    segments = pathname
      .split('/')
      .filter((part) => part !== '')
      .map(decodeURIComponent);
  } catch {
    return { kind: 'bad-path' };
  }
  for (const route of ROUTES) {
    if (route.path.length !== segments.length) continue;
    const params: Record<string, string> = {};
    const matches = route.path.every((part, index) => {
      const segment = segments[index] ?? '';
      if (part.startsWith(':')) {
        params[part.slice(1)] = segment;
        return true;
      }
      return part === segment;
    });
    if (matches) return { kind: 'found', route, params };
  }
  return { kind: 'not-found' };
}
