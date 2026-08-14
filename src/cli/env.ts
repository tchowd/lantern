import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Minimal .env parser (no external dependency). */
export function parseEnv(contents: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of contents.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key) out[key] = value;
  }
  return out;
}

/**
 * Load env vars from the process and common dotenv files in `root`.
 * Process env wins; among files, later files in the list win.
 */
export function loadEnv(root: string): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const name of ['.env', '.env.local', '.env.development.local']) {
    const p = join(root, name);
    if (existsSync(p)) {
      try {
        Object.assign(merged, parseEnv(readFileSync(p, 'utf8')));
      } catch {
        // ignore unreadable env files
      }
    }
  }
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === 'string') merged[key] = value;
  }
  return merged;
}

export interface SupabaseCreds {
  url: string | null;
  serviceRoleKey: string | null;
  readKey: string | null;
}

export function getSupabaseCreds(env: Record<string, string>): SupabaseCreds {
  return {
    url: env.ANALYTICS_SUPABASE_URL || env.SUPABASE_URL || null,
    serviceRoleKey:
      env.ANALYTICS_SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY || null,
    readKey:
      env.ANALYTICS_SUPABASE_ANON_KEY ||
      env.ANALYTICS_SUPABASE_READONLY_KEY ||
      env.SUPABASE_ANON_KEY ||
      null,
  };
}
