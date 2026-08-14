#!/usr/bin/env node
import { parseArgs } from './args';
import { runInit } from './init';
import { runDoctor } from './doctor';
import { runMigrate } from './migrate';
import { runDashboard } from './dashboard';
import { BOLD, color, DIM } from './util';
import { closePrompts } from './prompt';

const VERSION = '0.2.0';

function printHelp(): void {
  console.log(`${color(BOLD, 'lantern')} — first-party analytics SDK + CLI

${color(BOLD, 'Usage')}
  npx lantern <command> [options]

${color(BOLD, 'Commands')}
  init        Scaffold the Next.js API route, provider, next.config, and .env.example
  migrate     Apply sql/schema.sql to your Supabase project
  doctor      Verify env vars, route, provider, transpilePackages, and flag agreement
  dashboard   Start a local read-only dashboard for your analytics data

${color(BOLD, 'init options')}
  --project <slug>     Row-tagging project name (unique per site)
  --replay             Enable session replay (rrweb)
  --heatmaps           Enable click + scroll heatmaps
  --no-replay          Disable replay explicitly
  --no-heatmaps        Disable heatmaps explicitly
  --skip-install       Do not run the package manager install
  --force              Overwrite existing files
  --yes, -y            Non-interactive (use defaults / flags)

${color(BOLD, 'migrate options')}
  --db-url <url>       Postgres connection string (else uses env or guides you)
  --print              Print the schema SQL to stdout
  --dry-run            Report what would happen without applying

${color(BOLD, 'dashboard options')}
  --port <n>           Port to bind (default 4321)
  --host <h>           Host to bind (default 127.0.0.1; public hosts require a password)
  --no-open            Do not open a browser

${color(DIM, 'Env: ANALYTICS_SUPABASE_URL, ANALYTICS_SUPABASE_SERVICE_ROLE_KEY (server-only)')}
${color(DIM, 'Dashboard auth: LANTERN_DASHBOARD_PASSWORD (enables login), LANTERN_DASHBOARD_SECRET (persist cookies)')}
`);
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  const args = parseArgs(argv);
  const command = args.positionals[0];

  if (args.flags.version || args.flags.v) {
    console.log(VERSION);
    return 0;
  }
  if (!command || args.flags.help || args.flags.h) {
    printHelp();
    return 0;
  }

  switch (command) {
    case 'init':
      return runInit(args);
    case 'migrate':
      return runMigrate(args);
    case 'doctor':
      return runDoctor(args);
    case 'dashboard':
      return runDashboard(args);
    default:
      console.log(`Unknown command: ${command}\n`);
      printHelp();
      return 1;
  }
}

main()
  .then((code) => {
    closePrompts();
    process.exit(code);
  })
  .catch((err) => {
    closePrompts();
    console.error(err instanceof Error ? err.stack : String(err));
    process.exit(1);
  });
