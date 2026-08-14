import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createClient } from '@supabase/supabase-js';
import { DASHBOARD_HTML } from './html';
import {
  AUTH_COOKIE,
  clearCookie,
  createAuthConfig,
  isAuthenticated,
  isLoopbackHost,
  passwordMatches,
  sessionCookie,
  loginPageHtml,
  type AuthConfig,
} from './auth';
import {
  demographics,
  events,
  filterOptions,
  heatmap,
  heatmapPaths,
  listProjects,
  overview,
  replayChunks,
  replaySessions,
  sessions,
  type Filters,
} from './queries';

export interface DashboardOptions {
  supabaseUrl: string;
  supabaseKey: string;
  port?: number;
  host?: string;
  /** When set, the dashboard requires login and may bind to a public host. */
  password?: string | null;
  /** Optional persistent cookie-signing secret. */
  cookieSecret?: string;
  /** True when supabaseKey is the read-only (anon) key, not service_role.
   *  Disables replay and the user_id filter, both outside that key's grant. */
  readOnly?: boolean;
}

export interface DashboardHandle {
  url: string;
  authEnabled: boolean;
  close: () => Promise<void>;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

function redirect(res: ServerResponse, location: string, cookie?: string): void {
  const headers: Record<string, string> = { Location: location };
  if (cookie) headers['Set-Cookie'] = cookie;
  res.writeHead(302, headers);
  res.end();
}

function readBody(req: IncomingMessage, maxBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Body too large'));
        req.destroy();
        return;
      }
      data += chunk.toString('utf8');
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function isSecureRequest(req: IncomingMessage): boolean {
  const proto = req.headers['x-forwarded-proto'];
  const value = Array.isArray(proto) ? proto[0] : proto;
  return value === 'https';
}

/** `readOnly` (anon key) drops the userId filter — analytics_visits.user_id
 *  has no anon SELECT grant, and even filtering *by* an ungranted column
 *  (a WHERE clause reads its value) fails the whole query in Postgres. */
export function parseFilters(params: URLSearchParams, readOnly: boolean): Filters {
  const filters: Filters = {};
  const map: [string, keyof Filters][] = [
    ['page', 'pagePath'],
    ['referrer', 'referrer'],
    ['utm_source', 'utmSource'],
    ['utm_medium', 'utmMedium'],
    ['utm_campaign', 'utmCampaign'],
    ['utm_content', 'utmContent'],
    ['utm_term', 'utmTerm'],
  ];
  if (!readOnly) map.push(['user', 'userId']);
  for (const [param, key] of map) {
    const value = params.get(param);
    if (value) filters[key] = value;
  }
  return filters;
}

export function startDashboard(options: DashboardOptions): Promise<DashboardHandle> {
  const client = createClient(options.supabaseUrl, options.supabaseKey, {
    auth: { persistSession: false },
  });
  const host = options.host ?? '127.0.0.1';
  const startPort = options.port ?? 4321;
  const auth: AuthConfig = createAuthConfig(options.password ?? null, options.cookieSecret);

  // Refuse to expose analytics to a network without a login gate.
  if (!isLoopbackHost(host) && !auth.password) {
    return Promise.reject(
      new Error(
        `Refusing to bind to ${host} without auth. Set LANTERN_DASHBOARD_PASSWORD to enable login, ` +
          'or bind to 127.0.0.1 for local-only use.'
      )
    );
  }

  const readOnly = Boolean(options.readOnly);
  const replayUnavailable = {
    unavailable: true,
    reason: 'Replay requires the service-role key (this dashboard is running with a read-only key).',
  };

  async function handleApi(pathname: string, params: URLSearchParams, res: ServerResponse): Promise<void> {
    const project = params.get('project') ?? '';
    const days = Math.max(1, Math.min(365, Number(params.get('days')) || 7));
    const filters = parseFilters(params, readOnly);
    try {
      switch (pathname) {
        case '/api/projects':
          return sendJson(res, 200, await listProjects(client));
        case '/api/filters':
          return sendJson(res, 200, await filterOptions(client, project, days, readOnly));
        case '/api/overview':
          return sendJson(res, 200, await overview(client, project, days, filters));
        case '/api/demographics':
          return sendJson(res, 200, await demographics(client, project, days, filters));
        case '/api/sessions': {
          const limit = Math.max(1, Math.min(500, Number(params.get('limit')) || 100));
          return sendJson(res, 200, await sessions(client, project, limit, filters));
        }
        case '/api/events':
          return sendJson(res, 200, await events(client, project, days, filters));
        case '/api/heatmap/paths':
          return sendJson(res, 200, await heatmapPaths(client, project));
        case '/api/heatmap':
          return sendJson(res, 200, await heatmap(client, project, params.get('path') ?? ''));
        case '/api/replay/sessions':
          if (readOnly) return sendJson(res, 200, replayUnavailable);
          return sendJson(res, 200, await replaySessions(client, project));
        case '/api/replay/chunks':
          if (readOnly) return sendJson(res, 200, replayUnavailable);
          return sendJson(res, 200, await replayChunks(client, params.get('session') ?? ''));
        default:
          return sendJson(res, 404, { error: 'Not found' });
      }
    } catch (err) {
      return sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
    }
  }

  function serveHtml(res: ServerResponse): void {
    const injected = DASHBOARD_HTML.replace(
      '</head>',
      `<script>window.__lanternAuth=${auth.password ? 'true' : 'false'};window.__lanternReadOnly=${readOnly ? 'true' : 'false'};</script></head>`
    );
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(injected);
  }

  async function onRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const parsed = new URL(req.url ?? '/', `http://${host}`);
    const pathname = parsed.pathname;
    const method = req.method ?? 'GET';

    // Auth routes (only meaningful when a password is configured).
    if (auth.password) {
      if (pathname === '/login' && method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(loginPageHtml(parsed.searchParams.get('error') === '1'));
        return;
      }
      if (pathname === '/login' && method === 'POST') {
        let body = '';
        try {
          body = await readBody(req, 4096);
        } catch {
          redirect(res, '/login?error=1');
          return;
        }
        const submitted = new URLSearchParams(body).get('password') ?? '';
        if (submitted && passwordMatches(submitted, auth.password)) {
          redirect(res, '/', sessionCookie(auth, isSecureRequest(req)));
        } else {
          redirect(res, '/login?error=1');
        }
        return;
      }
      if (pathname === '/logout') {
        redirect(res, '/login', clearCookie());
        return;
      }
      if (!isAuthenticated(req.headers.cookie, auth)) {
        if (pathname.startsWith('/api/')) {
          sendJson(res, 401, { error: 'Unauthorized' });
        } else {
          redirect(res, '/login');
        }
        return;
      }
    }

    if (pathname === '/' || pathname === '/index.html') {
      serveHtml(res);
      return;
    }
    if (pathname.startsWith('/api/')) {
      await handleApi(pathname, parsed.searchParams, res);
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  }

  return new Promise<DashboardHandle>((resolve, reject) => {
    const server = createServer((req, res) => {
      void onRequest(req, res).catch(() => {
        if (!res.headersSent) sendJson(res, 500, { error: 'Internal server error' });
      });
    });

    let attempts = 0;
    const tryListen = (port: number): void => {
      server.once('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE' && attempts < 10) {
          attempts++;
          tryListen(port + 1);
        } else {
          reject(err);
        }
      });
      server.listen(port, host, () => {
        const displayHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
        resolve({
          url: `http://${displayHost}:${port}`,
          authEnabled: Boolean(auth.password),
          close: () =>
            new Promise<void>((res) => {
              server.close(() => res());
            }),
        });
      });
    };
    tryListen(startPort);
  });
}

export { AUTH_COOKIE };
