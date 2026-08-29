import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { playBanner } from './banner';
import { detectSetup, isLanternPackage } from './detect';
import {
  appendEnvLocal,
  getSupabaseCreds,
  isHttpsUrl,
  loadEnv,
  looksLikeSupabaseUrl,
  normalizeUrl,
} from './env';
import { collectInitOptions, scaffold } from './init';
import { runDoctor } from './doctor';
import { runMigrate, canApplyDirectly } from './migrate';
import { runDashboard } from './dashboard';
import { CORE_TABLES, probeTable } from './schema-verify';
import {
  PromptCancelled,
  ask,
  askSecret,
  canPrompt,
  closePrompts,
  confirm,
  select,
} from './prompt';
import { BOLD, color, fail, findProjectRoot, info, ok, readIfExists, warn } from './util';
import type { CliArgs } from './args';

const URL_KEY = 'ANALYTICS_SUPABASE_URL';
const SERVICE_KEY = 'ANALYTICS_SUPABASE_SERVICE_ROLE_KEY';

function step(n: number, total: number, label: string): void {
  console.log(color(BOLD, `\n${n}/${total}  ${label}`));
}

/** Best-effort: is `.env.local` covered by .gitignore so secrets don't get committed? */
function envLocalIgnored(root: string): boolean {
  const gi = readIfExists(join(root, '.gitignore'));
  if (!gi) return false;
  return gi.split('\n').some((raw) => {
    const line = raw.trim();
    return (
      line === '.env.local' ||
      line === '.env*' ||
      line === '.env.*' ||
      line === '.env' ||
      line === '*.local'
    );
  });
}

async function promptUrl(): Promise<string> {
  for (;;) {
    const url = normalizeUrl(await ask('Supabase project URL (https://<ref>.supabase.co)'));
    if (!url) {
      console.log(warn('A URL is required.'));
      continue;
    }
    if (!isHttpsUrl(url)) {
      console.log(warn('That must be an https:// URL.'));
      continue;
    }
    if (!looksLikeSupabaseUrl(url)) {
      const useAnyway = await confirm("That doesn't look like a supabase.co URL. Use it anyway?", false);
      if (!useAnyway) continue;
    }
    return url;
  }
}

async function promptServiceKey(): Promise<string> {
  for (;;) {
    const key = await askSecret('Service-role key (server-only, never NEXT_PUBLIC_)');
    if (key) return key;
    console.log(warn('The service-role key is required.'));
  }
}

type CredsOutcome = 'ok' | 'missing';

/**
 * Ensure the server credentials exist. Writes any missing values to
 * `.env.local` (never echoing the key). In non-interactive mode it does not
 * prompt: it reports what's missing and returns 'missing'.
 */
async function ensureCredentials(
  root: string,
  nonInteractive: boolean
): Promise<CredsOutcome> {
  let creds = getSupabaseCreds(loadEnv(root));
  if (creds.url && creds.serviceRoleKey) {
    console.log(ok('Supabase credentials found.'));
    return 'ok';
  }

  if (nonInteractive) {
    console.log(fail('Missing Supabase credentials.'));
    if (!creds.url) console.log(info(`Set ${URL_KEY} in .env.local`));
    if (!creds.serviceRoleKey) console.log(info(`Set ${SERVICE_KEY} in .env.local (server-only)`));
    return 'missing';
  }

  console.log(info('lantern writes to Supabase with the service-role key. It stays server-only —'));
  console.log(info('never prefixed with NEXT_PUBLIC_ and never sent to the browser.'));

  const entries: Record<string, string> = {};
  if (!creds.url) entries[URL_KEY] = await promptUrl();
  if (!creds.serviceRoleKey) entries[SERVICE_KEY] = await promptServiceKey();
  closePrompts();

  const result = appendEnvLocal(root, entries);
  for (const key of result.written) console.log(ok(`wrote ${key} to ${result.path}`));
  for (const key of result.skipped) console.log(info(`${key} already set — left as-is`));
  for (const key of result.refused) console.log(warn(`refused to write ${key} (NEXT_PUBLIC_ is client-exposed)`));

  if (result.written.length > 0 && !envLocalIgnored(root)) {
    console.log(warn('.env.local does not appear to be gitignored. Add it before committing.'));
  }

  creds = getSupabaseCreds(loadEnv(root));
  return creds.url && creds.serviceRoleKey ? 'ok' : 'missing';
}

export type AfterMigrateAction = 'fail' | 'confirm-sql' | 'continue';

/**
 * What to do after `runMigrate` returns. Direct-apply failures (psql error or
 * post-apply verify failure) must stop the wizard; the SQL-editor confirm
 * loop only runs when migrate printed the manual guide (exit 0, no psql).
 */
export function afterMigrateAction(opts: {
  migrateCode: number;
  appliedDirectly: boolean;
  nonInteractive: boolean;
}): AfterMigrateAction {
  if (opts.migrateCode !== 0) return 'fail';
  if (!opts.appliedDirectly && !opts.nonInteractive) return 'confirm-sql';
  return 'continue';
}

export interface SchemaStepDeps {
  migrate: () => Promise<number>;
  confirmSqlApplied: () => Promise<boolean>;
  waitForTables: () => Promise<void>;
}

/**
 * Schema step for the wizard. Already-wired projects skip migrate entirely.
 * A non-zero migrate exit aborts before doctor. The SQL-editor confirm loop
 * is keyed on migrate's outcome, not a pre-flight `canApplyDirectly` guess.
 */
export async function runSchemaStep(
  opts: {
    wired: boolean;
    nonInteractive: boolean;
    appliedDirectly: boolean;
  },
  deps: SchemaStepDeps
): Promise<number> {
  if (opts.wired) {
    console.log(info('Schema already expected to exist — skipping migrate. Run `lantern migrate` if tables are missing.'));
    return 0;
  }

  const migrateCode = await deps.migrate();
  const action = afterMigrateAction({
    migrateCode,
    appliedDirectly: opts.appliedDirectly,
    nonInteractive: opts.nonInteractive,
  });

  if (action === 'fail') {
    console.log(fail('Schema apply failed. Fix the error above, then re-run: lantern migrate'));
    return migrateCode;
  }

  if (action === 'confirm-sql') {
    for (;;) {
      const done = await deps.confirmSqlApplied();
      if (done) break;
      console.log(info('No rush — choose Yes once the SQL has run (Ctrl+C to stop).'));
    }
  }

  await deps.waitForTables();
  return 0;
}

/**
 * Quietly wait for the core tables to become reachable via the Data API.
 * PostgREST's schema cache can lag several seconds behind a fresh migration,
 * so a freshly applied schema often reads as PGRST205 for a moment.
 */
async function waitForCoreTables(root: string): Promise<void> {
  const creds = getSupabaseCreds(loadEnv(root));
  if (!creds.url || !creds.serviceRoleKey) return;
  const client = createClient(creds.url, creds.serviceRoleKey, {
    auth: { persistSession: false },
  });
  console.log(info('Waiting for the schema to become reachable...'));
  for (const table of CORE_TABLES) {
    await probeTable(client, table, { retries: 4, delayMs: 2000 });
  }
}

async function handleSelfRepo(nonInteractive: boolean): Promise<number> {
  console.log(warn('This looks like the lantern package itself, not an app that uses it.'));
  console.log(info('Run `npx lantern` from your Next.js app to set analytics up there.'));
  if (nonInteractive) return 0;
  const choice = await select('Meanwhile, from here you can:', [
    { value: 'demo', label: 'Demo the dashboard', hint: 'sample data, no Supabase needed' },
    { value: 'quit', label: 'Quit' },
  ]);
  if (choice === 'demo') {
    return runDashboard({ positionals: ['dashboard'], flags: { demo: true } });
  }
  return 0;
}

async function closingAsk(root: string, args: CliArgs): Promise<number> {
  const creds = getSupabaseCreds(loadEnv(root));
  const canLive = Boolean(creds.url && (creds.readKey || creds.serviceRoleKey));

  const options: { value: string; label: string; hint?: string }[] = [];
  if (canLive) options.push({ value: 'live', label: 'Open the dashboard', hint: 'live data' });
  options.push({ value: 'demo', label: 'Demo the dashboard', hint: 'sample data, no extra config' });
  options.push({ value: 'done', label: 'Done' });

  const choice = await select('What next?', options);
  if (choice === 'live') {
    return runDashboard({ positionals: ['dashboard'], flags: { open: args.flags.open } });
  }
  if (choice === 'demo') {
    return runDashboard({ positionals: ['dashboard'], flags: { demo: true } });
  }
  console.log(info('All set. Re-run any step with: lantern migrate | doctor | dashboard'));
  return 0;
}

/**
 * The default `npx lantern` experience: a guided, linear setup that chains the
 * existing init / migrate / doctor / dashboard steps with a credential pause in
 * the middle. Named subcommands stay available for CI and scripting.
 */
export async function runWizard(args: CliArgs, printHelp: () => void): Promise<number> {
  const nonInteractive = Boolean(args.flags.yes || args.flags.y);
  const root = findProjectRoot();

  // Never hang a non-interactive shell that didn't opt in with --yes.
  if (!nonInteractive && !canPrompt()) {
    printHelp();
    return 0;
  }

  try {
    await playBanner(args.flags);

    if (isLanternPackage(root)) {
      return await handleSelfRepo(nonInteractive);
    }

    const total = 4;
    let state = detectSetup(root);

    // 1. Scaffold (skipped when already wired).
    step(1, total, 'Project setup');
    if (state.wired) {
      console.log(ok('lantern is already wired into this project.'));
      if (!state.transpileOk) {
        console.log(warn("next.config is missing transpilePackages: ['lantern'] — run `lantern doctor` for details."));
      }
    } else {
      const collected = await collectInitOptions(args, root);
      closePrompts();
      scaffold(
        root,
        { project: collected.project, replay: collected.replay, heatmaps: collected.heatmaps },
        collected.resolvedAppDir,
        { force: Boolean(args.flags.force), skipInstall: Boolean(args.flags['skip-install']) }
      );
      state = detectSetup(root);
    }

    // 2. Credentials.
    step(2, total, 'Supabase credentials');
    const creds = await ensureCredentials(root, nonInteractive);
    if (creds === 'missing') {
      console.log('');
      console.log(fail('Cannot continue without Supabase credentials.'));
      console.log(info('Add them to .env.local, then re-run: lantern migrate && lantern doctor'));
      return 1;
    }

    // 3. Schema — skipped when already wired; aborts on migrate failure.
    step(3, total, 'Database schema');
    const schemaCode = await runSchemaStep(
      {
        wired: state.wired,
        nonInteractive,
        appliedDirectly: canApplyDirectly(loadEnv(root), args),
      },
      {
        migrate: () => runMigrate({ positionals: ['migrate'], flags: { ...args.flags } }),
        confirmSqlApplied: () => confirm('Have you run the schema SQL in the Supabase editor?', false),
        waitForTables: () => waitForCoreTables(root),
      }
    );
    if (schemaCode !== 0) return schemaCode;

    // 4. Verify.
    step(4, total, 'Verify the wiring');
    const doctorCode = await runDoctor({ positionals: ['doctor'], flags: {} });

    // Closing.
    if (nonInteractive) return doctorCode;
    console.log('');
    return await closingAsk(root, args);
  } catch (err) {
    if (err instanceof PromptCancelled) return 0;
    throw err;
  }
}
