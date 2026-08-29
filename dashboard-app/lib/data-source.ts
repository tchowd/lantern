import { createClient } from '@supabase/supabase-js';
import { createFakeClient } from './fake-client';
import { getDemoTables, DEMO_PROJECT } from './demo-data';
import { listProjects, type QueryClient } from './queries';

export function isDemoMode(): boolean {
  return process.env.LANTERN_DEMO === '1';
}

export function getClient(): QueryClient {
  if (isDemoMode()) {
    return createFakeClient(getDemoTables());
  }
  const url = process.env.ANALYTICS_SUPABASE_URL;
  const key = process.env.ANALYTICS_SUPABASE_ANON_KEY || process.env.ANALYTICS_SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      'Missing Supabase credentials. Set ANALYTICS_SUPABASE_URL and ANALYTICS_SUPABASE_SERVICE_ROLE_KEY ' +
        '(or ANALYTICS_SUPABASE_ANON_KEY) in .env.local, or run `lantern dashboard --demo` instead.'
    );
  }
  return createClient(url, key, { auth: { persistSession: false } }) as unknown as QueryClient;
}

/** The first project found, alphabetically — this app doesn't have a
 *  project switcher yet (the vanilla dashboard's is a dropdown; that UI
 *  hasn't been ported). Fine for --demo (always exactly one project) and
 *  for most real setups (one site per Supabase project is the common case). */
export async function getProject(client: QueryClient): Promise<string | null> {
  if (isDemoMode()) return DEMO_PROJECT;
  const projects = await listProjects(client);
  return projects[0] ?? null;
}
