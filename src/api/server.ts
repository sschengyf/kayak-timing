import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { fail, ok, type Result } from '#/infra/index.js';
import { WatcherStoppedError } from '#/watcher/index.js';
import { isAuthorized } from './auth.js';
import { matchRoute } from './routes.js';
import { type ApiDeps, type ApiResponse, errorResponse } from './types.js';

/** PLAN.md section 4: request bodies are small JSON objects. */
export const MAX_BODY_BYTES = 16 * 1024;

export interface ApiServer {
  listen(port: number, host: string): Promise<Result<{ port: number }>>;
  /** Stops accepting connections; requests in progress may finish. */
  close(): void;
}

type Body = { kind: 'ok'; value: unknown } | { kind: 'too-large' } | { kind: 'invalid' };

async function readBody(request: IncomingMessage): Promise<Body> {
  if (Number(request.headers['content-length'] ?? 0) > MAX_BODY_BYTES) return { kind: 'too-large' };
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) return { kind: 'too-large' };
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (text.trim() === '') return { kind: 'ok', value: undefined };
  try {
    return { kind: 'ok', value: JSON.parse(text) as unknown };
  } catch {
    return { kind: 'invalid' };
  }
}

const WITH_BODY = new Set(['PUT', 'PATCH']);

async function respond(
  request: IncomingMessage,
  deps: ApiDeps & { token: string },
): Promise<ApiResponse> {
  const url = URL.parse(request.url ?? '/', 'http://localhost');
  // E.g. "//": not a path the URL parser accepts.
  if (url === null) return errorResponse(400, 'malformed path');
  const match = matchRoute(url.pathname);
  if (match.kind === 'bad-path') return errorResponse(400, 'malformed path');
  const isPublic = match.kind === 'found' && match.route.public === true;
  // Checked before anything else, so the API's shape is not revealed without a token.
  if (!isPublic && !isAuthorized(request.headers.authorization, deps.token)) {
    return errorResponse(401, 'missing or invalid bearer token');
  }
  if (match.kind === 'not-found') return errorResponse(404, `no such path: ${url.pathname}`);
  const method = request.method ?? 'GET';
  const handler = match.route.methods[method];
  if (handler === undefined) {
    const allow = Object.keys(match.route.methods).join(', ');
    return { ...errorResponse(405, `use ${allow} here`), headers: { allow } };
  }
  const unknownParam = match.route.query === true ? undefined : [...url.searchParams.keys()][0];
  if (unknownParam !== undefined) {
    return errorResponse(400, `unknown query parameter "${unknownParam}"`);
  }
  let body: unknown;
  if (WITH_BODY.has(method)) {
    const read = await readBody(request);
    if (read.kind === 'too-large') {
      return errorResponse(413, `request body over ${MAX_BODY_BYTES / 1024} KB`);
    }
    if (read.kind === 'invalid') return errorResponse(400, 'request body is not valid JSON');
    body = read.value;
  }
  return handler({ method, params: match.params, query: url.searchParams, body }, deps);
}

function send(response: ServerResponse, result: ApiResponse): void {
  const headers = { ...result.headers };
  if (result.body === undefined) {
    response.writeHead(result.status, headers).end();
    return;
  }
  response
    .writeHead(result.status, { ...headers, 'content-type': 'application/json; charset=utf-8' })
    .end(`${JSON.stringify(result.body)}\n`);
}

export function createApiServer(deps: ApiDeps & { token: string }): ApiServer {
  const { log } = deps;
  let closing = false;
  const server = createServer((request, response) => {
    const started = Date.now();
    void respond(request, deps)
      .catch((error: unknown): ApiResponse => {
        // A change dropped from the queue because the service is stopping.
        if (error instanceof WatcherStoppedError) {
          return errorResponse(503, 'the service is shutting down');
        }
        log.error(`${request.method} ${request.url} failed`, error);
        return errorResponse(500, 'internal error; see the service log');
      })
      .then((result) => {
        if (closing) response.setHeader('connection', 'close');
        send(response, result);
        if (request.url !== '/health') {
          log.info(`${request.method} ${request.url} ${result.status} ${Date.now() - started} ms`);
        }
      });
  });

  return {
    listen(port, host) {
      return new Promise((resolve) => {
        server.once('error', (error: NodeJS.ErrnoException) => {
          resolve(
            fail(
              error.code === 'EADDRINUSE'
                ? `port ${port} is already in use; is another service running? (change [service] port in config.toml)`
                : `cannot listen on ${host}:${port} (${error.code ?? error.message})`,
            ),
          );
        });
        server.listen(port, host, () => {
          const address = server.address();
          resolve(ok({ port: typeof address === 'object' && address ? address.port : port }));
        });
      });
    },
    close() {
      closing = true;
      server.close();
      server.closeIdleConnections();
    },
  };
}
