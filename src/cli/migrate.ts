import { execFileSync, execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { getSupabaseCreds, loadEnv, type SupabaseCreds } from './env';
import { ALL_TABLES, probeTable } from './schema-verify';
import {
  BOLD,
  color,
  fail,
  findProjectRoot,
  info,
  ok,
  schemaPath,
  warn,
} from './util';
import type { CliArgs } from './args';

/** Confirms every table the schema creates is actually reachable via the Data
 *  API — running the SQL successfully doesn't guarantee that on its own; a
 *  missing GRANT or a not-yet-refreshed PostgREST schema cache both look
 *  identical to "psql exited 0" but leave every write silently failing. */
async function verifyTables(creds: SupabaseCreds): Promise<number> {
  if (!creds.url || !creds.serviceRoleKey) {
    console.log(warn('Skipping reachability check — no Supabase credentials found to verify with.'));
    return 0;
  }
  console.log(info('Verifying tables are reachable via the Data API...'));
  const client = createClient(creds.url, creds.serviceRoleKey, {
    auth: { persistSession: false },
  });
  let allOk = true;
  for (const table of ALL_TABLES) {
    const result = await probeTable(client, table, { retries: 4, delayMs: 1000 });
    if (result.ok) {
      console.log(ok(`  ${table}`));
    } else {
      allOk = false;
      const reason =
        result.code === 'PGRST205'
          ? 'not exposed to the Data API — grant may be missing or the schema cache is still stale'
          : result.message ?? 'unknown error';
      console.log(fail(`  ${table} — ${reason}`));
    }
  }
  if (!allOk) {
    console.log(
      warn(
        'Some tables applied but are not yet reachable. Re-run `npx lantern doctor` in a few seconds, or check that the GRANT statements in sql/schema.sql applied cleanly.'
      )
    );
    return 1;
  }
  console.log(ok('all tables reachable.'));
  return 0;
}

export function hasPsql(): boolean {
  try {
    execSync('psql --version', { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** The Postgres connection string migrate would use, from flags then env. */
export function resolveDbUrl(env: Record<string, string>, args: CliArgs): string {
  return (
    (typeof args.flags['db-url'] === 'string' ? (args.flags['db-url'] as string) : '') ||
    env.ANALYTICS_SUPABASE_DB_URL ||
    env.SUPABASE_DB_URL ||
    env.DATABASE_URL ||
    ''
  );
}

/** True when migrate can apply the schema itself (direct DB URL + psql present). */
export function canApplyDirectly(env: Record<string, string>, args: CliArgs): boolean {
  return Boolean(resolveDbUrl(env, args)) && hasPsql();
}

function projectRefFromUrl(url: string | null): string | null {
  if (!url) return null;
  const m = url.match(/^https?:\/\/([a-z0-9]+)\.supabase\./i);
  return m ? m[1] : null;
}

export async function runMigrate(args: CliArgs): Promise<number> {
  const root = findProjectRoot();
  const file = schemaPath();
  let sql: string;
  try {
    sql = readFileSync(file, 'utf8');
  } catch {
    console.log(fail(`Could not read bundled schema at ${file}`));
    return 1;
  }

  // --print emits only the SQL so it can be piped/redirected cleanly.
  if (args.flags.print) {
    process.stdout.write(sql);
    return 0;
  }

  console.log(color(BOLD, '\nlantern migrate\n'));
  console.log(info(`schema: ${file}\n`));

  const env = loadEnv(root);
  const creds = getSupabaseCreds(env);
  const dbUrl = resolveDbUrl(env, args);

  if (args.flags['dry-run']) {
    console.log(info('Dry run — no changes applied.'));
    console.log(info(`Would apply ${sql.split('\n').length} lines of SQL.`));
    return 0;
  }

  // Preferred path: a direct Postgres connection string + psql.
  if (dbUrl) {
    if (!hasPsql()) {
      console.log(
        warn('A database URL was found but `psql` is not installed. Install PostgreSQL client tools, or use the manual path below.')
      );
    } else {
      try {
        console.log(info('Applying schema via psql...'));
        execFileSync('psql', [dbUrl, '-v', 'ON_ERROR_STOP=1', '-f', file], {
          stdio: 'inherit',
        });
        console.log(ok('schema applied.'));
        return await verifyTables(creds);
      } catch {
        console.log(fail('psql failed to apply the schema. See output above.'));
        return 1;
      }
    }
  }

  // Fallback: guide the user to the Supabase SQL editor.
  const ref = projectRefFromUrl(creds.url);
  console.log(warn('No usable database connection was found, so nothing was applied automatically.'));
  console.log('');
  console.log(color(BOLD, 'Apply the schema one of these ways:\n'));
  console.log('  A. Supabase SQL editor (easiest):');
  if (ref) {
    console.log(color('\u001b[2m', `       https://supabase.com/dashboard/project/${ref}/sql/new`));
  } else {
    console.log(color('\u001b[2m', '       Supabase dashboard → your project → SQL editor → New query'));
  }
  console.log(color('\u001b[2m', `       Paste the contents of ${file} and run it.`));
  console.log('');
  console.log('  B. Pipe it yourself with psql:');
  console.log(color('\u001b[2m', `       psql "$ANALYTICS_SUPABASE_DB_URL" -f ${file}`));
  console.log('');
  console.log('  C. Print the SQL to stdout:');
  console.log(color('\u001b[2m', '       npx lantern migrate --print'));
  console.log('');
  console.log(
    info('Set ANALYTICS_SUPABASE_DB_URL (or DATABASE_URL) to let `lantern migrate` apply it automatically next time.')
  );
  return 0;
}
