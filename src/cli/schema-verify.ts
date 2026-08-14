import type { SupabaseClient } from '@supabase/supabase-js';

export const CORE_TABLES = ['analytics_visits', 'analytics_sessions', 'analytics_custom_events'];
export const REPLAY_TABLE = 'analytics_replay_chunks';
export const HEATMAP_TABLE = 'analytics_heatmap_events';
export const ALL_TABLES = [...CORE_TABLES, REPLAY_TABLE, HEATMAP_TABLE];

/** Tables the ANALYTICS_SUPABASE_ANON_KEY dashboard mode can read. Deliberately
 *  excludes REPLAY_TABLE — replay is service_role-only, always. */
export const ANON_READABLE_TABLES = [...CORE_TABLES, HEATMAP_TABLE];

/** Tables a given provider/handler config actually depends on. */
export function requiredTables(opts: { replay?: boolean; heatmaps?: boolean }): string[] {
  const tables: string[] = [...CORE_TABLES];
  if (opts.replay) tables.push(REPLAY_TABLE);
  if (opts.heatmaps) tables.push(HEATMAP_TABLE);
  return tables;
}

export interface TableProbeResult {
  table: string;
  ok: boolean;
  /** Postgrest error code, e.g. 'PGRST205' when the table isn't exposed to the Data API. */
  code?: string;
  message?: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function probeOnce(client: SupabaseClient, table: string): Promise<TableProbeResult> {
  const { error } = await client.from(table).select('*', { head: true });
  if (!error) return { table, ok: true };
  return { table, ok: false, code: (error as { code?: string }).code, message: error.message };
}

/**
 * Probe whether a table is reachable via the Data API (exists, and is
 * GRANTed to the calling role). Retries on PGRST205 — PostgREST's schema
 * cache can lag a few seconds behind a freshly applied migration.
 */
export async function probeTable(
  client: SupabaseClient,
  table: string,
  opts: { retries?: number; delayMs?: number } = {}
): Promise<TableProbeResult> {
  const retries = opts.retries ?? 2;
  const delayMs = opts.delayMs ?? 750;
  let result = await probeOnce(client, table);
  let attempt = 0;
  while (!result.ok && result.code === 'PGRST205' && attempt < retries) {
    await sleep(delayMs);
    result = await probeOnce(client, table);
    attempt++;
  }
  return result;
}
