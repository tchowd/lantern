import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// Ported from lantern's src/dashboard/auth.ts (the vanilla dashboard's login
// gate). Verified in this project that node:crypto works correctly under
// Next.js's nodejs-runtime middleware (not the Edge runtime default, which
// does not support it) — see middleware.ts's `export const config`.

export const AUTH_COOKIE = 'lantern_auth';
const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface AuthConfig {
  /** When null, auth is disabled. */
  password: string | null;
  secret: string;
  ttlMs: number;
}

export function createAuthConfig(password: string | null, secret?: string, ttlMs?: number): AuthConfig {
  return {
    password: password && password.length > 0 ? password : null,
    // A random per-process secret simply invalidates existing login cookies
    // on restart. Set LANTERN_DASHBOARD_SECRET to persist them.
    secret: secret && secret.length > 0 ? secret : randomBytes(32).toString('hex'),
    ttlMs: ttlMs ?? DEFAULT_TTL_MS,
  };
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

/** Constant-time password comparison that does not leak length. */
export function passwordMatches(input: string, expected: string): boolean {
  const a = createHmac('sha256', 'lantern-pw').update(input).digest();
  const b = createHmac('sha256', 'lantern-pw').update(expected).digest();
  return timingSafeEqual(a, b);
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

export function makeToken(cfg: AuthConfig): string {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + cfg.ttlMs })).toString('base64url');
  return `${payload}.${sign(payload, cfg.secret)}`;
}

export function verifyToken(token: string, cfg: AuthConfig): boolean {
  const idx = token.lastIndexOf('.');
  if (idx <= 0) return false;
  const payload = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  if (!safeEqual(sig, sign(payload, cfg.secret))) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { exp?: number };
    return typeof parsed.exp === 'number' && Date.now() < parsed.exp;
  } catch {
    return false;
  }
}

/** Next's cookie APIs (middleware, route handlers, server actions) all take
 *  an options object rather than a raw Set-Cookie string, unlike the vanilla
 *  dashboard's hand-joined header — same flags, Next's native shape. */
export function sessionCookieOptions(cfg: AuthConfig, secure: boolean) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    maxAge: Math.floor(cfg.ttlMs / 1000),
    secure,
  };
}

/** Takes the already-extracted cookie value (Next's cookie jar parses the
 *  header for you), not a raw Cookie header string. */
export function isAuthenticated(token: string | undefined | null, cfg: AuthConfig): boolean {
  if (!cfg.password) return true;
  return typeof token === 'string' && verifyToken(token, cfg);
}
