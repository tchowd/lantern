import { spawn } from 'node:child_process';
import { getSupabaseCreds, loadEnv } from './env';
import { startDashboard } from '../dashboard/server';
import { isLoopbackHost } from '../dashboard/auth';
import { BOLD, color, fail, findProjectRoot, info, ok, warn } from './util';
import type { CliArgs } from './args';

function openBrowser(url: string): void {
  const platform = process.platform;
  const cmd = platform === 'darwin' ? 'open' : platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
    child.unref();
  } catch {
    /* ignore — the URL is printed anyway */
  }
}

export async function runDashboard(args: CliArgs): Promise<number> {
  const root = findProjectRoot();
  const env = loadEnv(root);
  const creds = getSupabaseCreds(env);

  const url = creds.url;
  // Locally the service-role key is convenient; a read-only key is preferred
  // if one is configured. The key never leaves this Node process.
  const key = creds.readKey || creds.serviceRoleKey;

  console.log(color(BOLD, '\nlantern dashboard\n'));

  if (!url || !key) {
    console.log(fail('Missing Supabase credentials.'));
    console.log(
      info('Set ANALYTICS_SUPABASE_URL and ANALYTICS_SUPABASE_SERVICE_ROLE_KEY (or ANALYTICS_SUPABASE_ANON_KEY) in .env.local.')
    );
    return 1;
  }

  const port = typeof args.flags.port === 'string' ? Number(args.flags.port) : 4321;
  const host = typeof args.flags.host === 'string' ? args.flags.host : '127.0.0.1';
  const password = env.LANTERN_DASHBOARD_PASSWORD || null;
  const cookieSecret = env.LANTERN_DASHBOARD_SECRET || undefined;
  const loopback = isLoopbackHost(host);

  if (!loopback && !password) {
    console.log(fail(`Refusing to bind to ${host} without a login gate.`));
    console.log(info('Set LANTERN_DASHBOARD_PASSWORD to enable login, or drop --host to stay local-only.'));
    return 1;
  }

  try {
    const handle = await startDashboard({
      supabaseUrl: url,
      supabaseKey: key,
      port: Number.isFinite(port) ? port : 4321,
      host,
      password,
      cookieSecret,
      readOnly: Boolean(creds.readKey),
    });
    console.log(ok(`dashboard running at ${color(BOLD, handle.url)}`));
    console.log(info('Reads only. Press Ctrl+C to stop.'));
    if (handle.authEnabled) console.log(info('Login required (LANTERN_DASHBOARD_PASSWORD).'));
    if (creds.readKey) console.log(info('Using read-only key (replay tab unavailable — requires the service-role key).'));
    else if (loopback) console.log(info('Using service-role key (local only).'));
    else console.log(warn('Using service-role key on a public host. Use a read-only key (ANALYTICS_SUPABASE_ANON_KEY) instead.'));

    // Only auto-open for local, browsable hosts. parseArgs turns --no-open
    // into flags.open = false (not flags['no-open'] = true) — see args.test.js.
    const shouldOpen = args.flags.open !== false;
    if (shouldOpen && loopback) openBrowser(handle.url);

    return await new Promise<number>((resolve) => {
      const shutdown = () => {
        void handle.close().then(() => resolve(0));
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    });
  } catch (err) {
    console.log(fail(`Could not start dashboard: ${err instanceof Error ? err.message : String(err)}`));
    return 1;
  }
}
