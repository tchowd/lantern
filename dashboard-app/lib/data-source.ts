import { createClient } from '@supabase/supabase-js';
import { createFakeClient } from './fake-client';
import { getDemoTables, DEMO_PROJECT } from './demo-data';
import { listProjects, type QueryClient } from './queries';

export function isDemoMode(): boolean {
  return process.env.LANTERN_DEMO === '1';
}

export interface DataSource {
  client: QueryClient;
  readOnly: boolean;
}

export function getDataSource(): DataSource {
  if (isDemoMode()) {
    return { client: createFakeClient(getDemoTables()), readOnly: false };
  }
  const url = process.env.ANALYTICS_SUPABASE_URL;
  const anon = process.env.ANALYTICS_SUPABASE_ANON_KEY;
  const key = anon || process.env.ANALYTICS_SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      'Missing Supabase credentials. Set ANALYTICS_SUPABASE_URL and ANALYTICS_SUPABASE_SERVICE_ROLE_KEY ' +
        '(or ANALYTICS_SUPABASE_ANON_KEY) in .env.local, or run `lantern dashboard --demo` instead.'
    );
  }
  return {
    client: createClient(url, key, { auth: { persistSession: false } }) as unknown as QueryClient,
    // Same key order as vanilla: anon wins when set, and that key has no user_id grant.
    readOnly: Boolean(anon),
  };
}

export function getClient(): QueryClient {
  return getDataSource().client;
}

/** Honor `?project=` when it exists in the live project list; otherwise the
 *  first alphabetical slug (vanilla's default). Demo is always `demo`. */
export async function resolveProject(client: QueryClient, requested: string | null): Promise<string | null> {
  if (isDemoMode()) return DEMO_PROJECT;
  const projects = await listProjects(client);
  if (requested && projects.includes(requested)) return requested;
  return projects[0] ?? null;
}
