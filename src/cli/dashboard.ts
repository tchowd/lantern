import { execSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { getSupabaseCreds, loadEnv } from './env';
import { startDashboard } from '../dashboard/server';
import { isLoopbackHost } from '../dashboard/auth';
import {
  BOLD,
  color,
  dashboardAppTemplatePath,
  detectPackageManager,
  fail,
  findProjectRoot,
  info,
  installAllCommand,
  ok,
  warn,
} from './util';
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

/**
 * The Next.js dashboard preview (todo.md item 11). Scaffolds dashboard-app/
 * into <root>/.lantern/dashboard the first time it's run (same scaffold-in-
 * place philosophy as `init`, not a binary bundled into the npm package —
 * see todo.md's measured 40MB-vs-57KB reasoning), then runs it. Opt-in via
 * --next: the scaffold is still a UI skeleton with no real data wiring, so
 * making it the default would regress the working vanilla dashboard for
 * everyone. Flip that default once items 4/5 in the todo land.
 */
async function runNextDashboard(args: CliArgs): Promise<number> {
  const root = findProjectRoot();
  const env = loadEnv(root);
  const creds = getSupabaseCreds(env);
  const demo = Boolean(args.flags.demo);

  console.log(color(BOLD, '\nlantern dashboard (Next.js preview)\n'));
  if (demo) console.log(info('Demo mode — showing generated sample data. No Supabase project needed.'));

  const targetDir = join(root, '.lantern', 'dashboard');
  const port = typeof args.flags.port === 'string' ? args.flags.port : '4321';
  const host = typeof args.flags.host === 'string' ? args.flags.host : '127.0.0.1';

  const needsScaffold = !existsSync(targetDir);
  const needsInstall = needsScaffold || !existsSync(join(targetDir, 'node_modules'));

  if (needsScaffold) {
    const templateDir = dashboardAppTemplatePath();
    if (!existsSync(templateDir)) {
      console.log(fail(`Could not find the bundled dashboard-app template at ${templateDir}`));
      return 1;
    }
    console.log(info(`Scaffolding a Next.js dashboard into ${targetDir}...`));
    mkdirSync(join(root, '.lantern'), { recursive: true });
    cpSync(templateDir, targetDir, { recursive: true });
    console.log(ok('scaffolded.'));
  }

  if (needsInstall) {
    const pm = detectPackageManager(root);
    console.log(info(`Installing dependencies (${pm})...`));
    try {
      execSync(installAllCommand(pm), { cwd: targetDir, stdio: 'inherit' });
    } catch {
      console.log(fail('Dependency install failed. See output above.'));
      return 1;
    }
  }

  const childEnv: NodeJS.ProcessEnv = { ...process.env };
  if (demo) {
    childEnv.LANTERN_DEMO = '1';
  } else {
    if (creds.url) childEnv.ANALYTICS_SUPABASE_URL = creds.url;
    if (creds.serviceRoleKey) childEnv.ANALYTICS_SUPABASE_SERVICE_ROLE_KEY = creds.serviceRoleKey;
    if (creds.readKey) childEnv.ANALYTICS_SUPABASE_ANON_KEY = creds.readKey;
  }
  if (env.LANTERN_DASHBOARD_PASSWORD) childEnv.LANTERN_DASHBOARD_PASSWORD = env.LANTERN_DASHBOARD_PASSWORD;
  if (env.LANTERN_DASHBOARD_SECRET) childEnv.LANTERN_DASHBOARD_SECRET = env.LANTERN_DASHBOARD_SECRET;

  const nextBin = join(
    targetDir,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'next.cmd' : 'next'
  );
  if (!existsSync(nextBin)) {
    console.log(fail(`next binary not found at ${nextBin} — dependency install may have failed.`));
    return 1;
  }

  console.log(info('Starting the Next.js dev server...'));
  const child = spawn(nextBin, ['dev', '-p', port, '-H', host], {
    cwd: targetDir,
    env: childEnv,
    stdio: 'inherit',
  });

  return await new Promise<number>((resolve) => {
    let settled = false;
    const finish = (code: number) => {
      if (settled) return;
      settled = true;
      resolve(code);
    };
    const shutdown = () => child.kill('SIGTERM');
    child.on('exit', (code) => finish(code ?? 0));
    child.on('error', (err) => {
      console.log(fail(`Could not start the Next.js dev server: ${err.message}`));
      finish(1);
    });
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  });
}

export async function runDashboard(args: CliArgs): Promise<number> {
  if (args.flags.next || args.flags.demo) return runNextDashboard(args);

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
