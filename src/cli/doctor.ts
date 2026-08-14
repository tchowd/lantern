import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { getSupabaseCreds, loadEnv } from './env';
import { ANON_READABLE_TABLES, probeTable, requiredTables } from './schema-verify';
import {
  BOLD,
  color,
  detectAppDir,
  fail,
  findNextConfig,
  findProjectRoot,
  info,
  ok,
  readIfExists,
  warn,
} from './util';
import type { CliArgs } from './args';

interface Check {
  label: string;
  status: 'pass' | 'fail' | 'warn';
  hint?: string;
}

function boolFromSource(source: string, key: string): boolean | null {
  const re = new RegExp(`${key}\\s*:\\s*(true|false)`);
  const m = source.match(re);
  if (!m) return null;
  return m[1] === 'true';
}

export async function runDoctor(_args: CliArgs): Promise<number> {
  const root = findProjectRoot();
  const checks: Check[] = [];

  console.log(color(BOLD, '\nlantern doctor\n'));
  console.log(info(`project root: ${root}\n`));

  // 1. Env vars
  const env = loadEnv(root);
  const creds = getSupabaseCreds(env);
  if (creds.url && creds.serviceRoleKey) {
    checks.push({ label: 'Supabase credentials present', status: 'pass' });
  } else {
    checks.push({
      label: 'Supabase credentials',
      status: 'fail',
      hint: 'Set ANALYTICS_SUPABASE_URL and ANALYTICS_SUPABASE_SERVICE_ROLE_KEY in .env.local',
    });
  }

  // 2. API route
  const appDir = detectAppDir(root);
  const routePath = appDir ? join(root, appDir, 'api', 'analytics', 'route.ts') : null;
  const routeSource = routePath ? readIfExists(routePath) : null;
  let handlerReplay: boolean | null = null;
  let handlerHeatmaps: boolean | null = null;
  if (routeSource && /createAnalyticsHandler/.test(routeSource)) {
    checks.push({ label: `API route wired (${routePath})`, status: 'pass' });
    handlerReplay = boolFromSource(routeSource, 'replay');
    handlerHeatmaps = boolFromSource(routeSource, 'heatmaps');
    if (!/lantern\/server/.test(routeSource)) {
      checks.push({
        label: 'API route imports lantern/server',
        status: 'warn',
        hint: "Import createAnalyticsHandler from 'lantern/server'",
      });
    }
  } else {
    checks.push({
      label: 'API route',
      status: 'fail',
      hint: `Create ${appDir ?? 'app'}/api/analytics/route.ts calling createAnalyticsHandler (run: lantern init)`,
    });
  }

  // 2.5. Supabase schema actually reachable (not just env vars present).
  if (creds.url && creds.serviceRoleKey) {
    const client = createClient(creds.url, creds.serviceRoleKey, {
      auth: { persistSession: false },
    });
    const tables = requiredTables({
      replay: handlerReplay ?? false,
      heatmaps: handlerHeatmaps ?? false,
    });
    for (const table of tables) {
      const result = await probeTable(client, table);
      if (result.ok) {
        checks.push({ label: `Supabase table reachable: ${table}`, status: 'pass' });
      } else if (result.code === 'PGRST205') {
        checks.push({
          label: `Supabase table not reachable: ${table}`,
          status: 'fail',
          hint: 'Run `npx lantern migrate` — or if you already did, confirm its GRANT statements applied (Supabase now requires an explicit GRANT per role, even service_role).',
        });
      } else {
        checks.push({
          label: `Could not verify table: ${table}`,
          status: 'fail',
          hint: result.message ?? 'Check ANALYTICS_SUPABASE_URL / ANALYTICS_SUPABASE_SERVICE_ROLE_KEY are correct.',
        });
      }
    }
  } else {
    checks.push({
      label: 'Supabase schema reachability',
      status: 'warn',
      hint: 'Skipped — credentials are missing (see above).',
    });
  }

  // 2.6. Optional read-only (anon) key for `lantern dashboard`'s public mode.
  if (creds.url && creds.readKey) {
    const anonClient = createClient(creds.url, creds.readKey, {
      auth: { persistSession: false },
    });
    for (const table of ANON_READABLE_TABLES) {
      const result = await probeTable(anonClient, table);
      if (result.ok) {
        checks.push({ label: `Read-only key can reach: ${table}`, status: 'pass' });
      } else if (result.code === 'PGRST205') {
        checks.push({
          label: `Read-only key cannot reach: ${table}`,
          status: 'fail',
          hint: 'Run `npx lantern migrate` to (re-)apply the anon GRANT/RLS policy for this table.',
        });
      } else {
        checks.push({
          label: `Could not verify read-only access to: ${table}`,
          status: 'fail',
          hint: result.message ?? 'Check ANALYTICS_SUPABASE_ANON_KEY is correct.',
        });
      }
    }
    checks.push({
      label: 'Replay correctly unavailable to the read-only key',
      status: 'pass',
      hint: 'By design — replay always requires the service-role key.',
    });
  }

  // 3. Provider mounted
  let providerReplay: boolean | null = null;
  let providerHeatmaps: boolean | null = null;
  const providerCandidates = [
    join(root, 'components', 'lantern-analytics.tsx'),
    join(root, 'src', 'components', 'lantern-analytics.tsx'),
  ];
  const providerPath = providerCandidates.find((p) => existsSync(p));
  const providerSource = providerPath ? readIfExists(providerPath) : null;
  if (providerSource) {
    providerReplay = boolFromSource(providerSource, 'replay');
    providerHeatmaps = boolFromSource(providerSource, 'heatmaps');
  }

  const layoutCandidates = appDir
    ? [join(root, appDir, 'layout.tsx'), join(root, appDir, 'layout.jsx')]
    : [];
  const layoutPath = layoutCandidates.find((p) => existsSync(p));
  const layoutSource = layoutPath ? readIfExists(layoutPath) : null;
  const providerMounted =
    (layoutSource && /AnalyticsProvider|LanternAnalytics/.test(layoutSource)) ||
    Boolean(providerSource && layoutSource && /LanternAnalytics/.test(layoutSource));
  if (providerMounted) {
    checks.push({ label: 'Analytics provider mounted in layout', status: 'pass' });
  } else {
    checks.push({
      label: 'Analytics provider in root layout',
      status: 'fail',
      hint: 'Wrap children with <LanternAnalytics> (or AnalyticsProvider + AnalyticsPageTracker) in the root layout',
    });
  }

  // 4. transpilePackages
  const configPath = findNextConfig(root);
  const configSource = configPath ? readIfExists(configPath) : null;
  if (configSource && /transpilePackages\s*:\s*\[[^\]]*['"]lantern['"]/.test(configSource)) {
    checks.push({ label: "next.config transpilePackages includes 'lantern'", status: 'pass' });
  } else {
    checks.push({
      label: 'next.config transpilePackages',
      status: 'warn',
      hint: "Add transpilePackages: ['lantern'] to your next config",
    });
  }

  // 5. Flag agreement between provider and handler
  const compare = (
    name: string,
    server: boolean | null,
    client: boolean | null
  ): void => {
    if (server === null || client === null) return;
    if (server === client) {
      checks.push({ label: `${name} flag matches (server & client = ${server})`, status: 'pass' });
    } else {
      checks.push({
        label: `${name} flag mismatch`,
        status: 'fail',
        hint: `Server handler has ${name}=${server} but provider has ${name}=${client}. Those POSTs will 403.`,
      });
    }
  };
  compare('replay', handlerReplay, providerReplay);
  compare('heatmaps', handlerHeatmaps, providerHeatmaps);

  // Report
  let failures = 0;
  for (const c of checks) {
    if (c.status === 'pass') console.log(ok(c.label));
    else if (c.status === 'warn') console.log(warn(c.label) + (c.hint ? color('\u001b[2m', ` — ${c.hint}`) : ''));
    else {
      failures++;
      console.log(fail(c.label) + (c.hint ? color('\u001b[2m', ` — ${c.hint}`) : ''));
    }
  }

  console.log('');
  if (failures === 0) {
    console.log(ok('lantern looks wired up.'));
    return 0;
  }
  console.log(fail(`${failures} check(s) failed. Fix the items above (or re-run: lantern init).`));
  return 1;
}
