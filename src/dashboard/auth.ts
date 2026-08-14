import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const AUTH_COOKIE = 'lantern_auth';
const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface AuthConfig {
  /** When null, auth is disabled (localhost-only mode). */
  password: string | null;
  secret: string;
  ttlMs: number;
}

export function createAuthConfig(password: string | null, secret?: string, ttlMs?: number): AuthConfig {
  return {
    password: password && password.length > 0 ? password : null,
    // A random per-process secret is fine: it simply invalidates existing
    // login cookies on restart. Set LANTERN_DASHBOARD_SECRET to persist them.
    secret: secret && secret.length > 0 ? secret : randomBytes(32).toString('hex'),
    ttlMs: ttlMs ?? DEFAULT_TTL_MS,
  };
}

export function isLoopbackHost(host: string): boolean {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '::ffff:127.0.0.1';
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

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(value);
      } catch {
        out[key] = value;
      }
    }
  }
  return out;
}

export function sessionCookie(cfg: AuthConfig, secure: boolean): string {
  const maxAge = Math.floor(cfg.ttlMs / 1000);
  const flags = [
    `${AUTH_COOKIE}=${makeToken(cfg)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${maxAge}`,
  ];
  if (secure) flags.push('Secure');
  return flags.join('; ');
}

export function clearCookie(): string {
  return `${AUTH_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}

export function isAuthenticated(cookieHeader: string | undefined, cfg: AuthConfig): boolean {
  if (!cfg.password) return true;
  const token = parseCookies(cookieHeader)[AUTH_COOKIE];
  return typeof token === 'string' && verifyToken(token, cfg);
}

export function loginPageHtml(error: boolean): string {
  const errorBlock = error
    ? '<p class="err">Incorrect password.</p>'
    : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>lantern — sign in</title>
<style>
  body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center;
    background:#0b0d12; color:#e6e9ef; font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; }
  .box { background:#141821; border:1px solid #232a38; border-radius:14px; padding:28px; width:320px; }
  .brand { font-weight:700; letter-spacing:0.5px; font-size:18px; margin-bottom:4px; }
  .brand .dot { color:#f5a623; }
  p.sub { color:#8b95a7; margin:0 0 18px; }
  label { display:block; color:#8b95a7; font-size:12px; text-transform:uppercase; letter-spacing:0.5px; margin-bottom:6px; }
  input { width:100%; box-sizing:border-box; background:#1b2130; color:#e6e9ef; border:1px solid #232a38;
    border-radius:8px; padding:10px 12px; font-size:14px; }
  button { margin-top:16px; width:100%; background:#f5a623; color:#0b0d12; border:none; border-radius:8px;
    padding:10px; font-size:14px; font-weight:700; cursor:pointer; }
  .err { color:#ff6b6b; margin:0 0 14px; }
</style></head>
<body>
  <form class="box" method="POST" action="/login">
    <div class="brand">lantern<span class="dot">.</span></div>
    <p class="sub">Enter the dashboard password.</p>
    ${errorBlock}
    <label for="password">Password</label>
    <input id="password" name="password" type="password" autofocus autocomplete="current-password" />
    <button type="submit">Sign in</button>
  </form>
</body></html>`;
}
