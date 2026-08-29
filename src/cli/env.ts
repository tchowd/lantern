import { appendFileSync, existsSync, readFileSync } from 'node:fs';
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

/** Trim and drop a trailing slash so `https://x.supabase.co/` and `.co` match. */
export function normalizeUrl(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

/** A usable Supabase URL: https with a real host. */
export function isHttpsUrl(value: string): boolean {
  try {
    const u = new URL(normalizeUrl(value));
    return u.protocol === 'https:' && u.hostname.includes('.');
  } catch {
    return false;
  }
}

/** Heuristic for the canonical `https://<ref>.supabase.co` shape. */
export function looksLikeSupabaseUrl(value: string): boolean {
  return /^https:\/\/[a-z0-9]+\.supabase\./i.test(normalizeUrl(value));
}

/** Quote an env value only when it contains characters a naive parser trips on. */
export function quoteEnvValue(value: string): string {
  if (/^[A-Za-z0-9_.:/@+-]*$/.test(value)) return value;
  return '"' + value.replace(/(["\\])/g, '\\$1') + '"';
}

export interface EnvWriteResult {
  path: string;
  /** Keys appended to .env.local. */
  written: string[];
  /** Keys skipped because they already had a non-empty value somewhere. */
  skipped: string[];
  /** Keys refused for being client-exposed (NEXT_PUBLIC_*). */
  refused: string[];
}

/**
 * Append missing credential lines to `.env.local`, never overwriting a key
 * that already resolves to a non-empty value (in .env / .env.local / process
 * env). Refuses any `NEXT_PUBLIC_` key — these secrets must stay server-only.
 */
export function appendEnvLocal(root: string, entries: Record<string, string>): EnvWriteResult {
  const path = join(root, '.env.local');
  const existing = loadEnv(root);
  const written: string[] = [];
  const skipped: string[] = [];
  const refused: string[] = [];
  const lines: string[] = [];

  for (const [key, rawValue] of Object.entries(entries)) {
    if (key.startsWith('NEXT_PUBLIC_')) {
      refused.push(key);
      continue;
    }
    const value = rawValue.trim();
    if (!value) {
      skipped.push(key);
      continue;
    }
    if (existing[key] && existing[key].length > 0) {
      skipped.push(key);
      continue;
    }
    lines.push(`${key}=${quoteEnvValue(value)}`);
    written.push(key);
  }

  if (lines.length > 0) {
    let prefix = '';
    if (existsSync(path)) {
      const current = readFileSync(path, 'utf8');
      if (current.length > 0 && !current.endsWith('\n')) prefix = '\n';
    } else {
      lines.unshift('# lantern analytics — server-only credentials (never expose with NEXT_PUBLIC_)');
    }
    appendFileSync(path, prefix + lines.join('\n') + '\n', 'utf8');
  }

  return { path, written, skipped, refused };
}
