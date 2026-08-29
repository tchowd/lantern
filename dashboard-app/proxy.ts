import { NextRequest, NextResponse } from 'next/server';
import { AUTH_COOKIE, createAuthConfig, isAuthenticated } from './lib/auth';

// Next.js 16 renamed "middleware" to "proxy" (same mechanism) and Proxy
// always runs on the Node.js runtime now (no more Edge-by-default) — a
// runtime override here is actually a build error, not just unnecessary.
// That's what makes node:crypto in lib/auth.ts work at all; confirmed the
// old middleware.ts convention needed an explicit nodejs opt-in for this.
export const config = {
  matcher: ['/((?!login|logout|_next/static|_next/image|favicon.ico).*)'],
};

export function proxy(request: NextRequest) {
  const password = process.env.LANTERN_DASHBOARD_PASSWORD || null;
  if (!password) return NextResponse.next();

  const auth = createAuthConfig(password, process.env.LANTERN_DASHBOARD_SECRET);
  const token = request.cookies.get(AUTH_COOKIE)?.value;
  if (isAuthenticated(token, auth)) return NextResponse.next();

  return NextResponse.redirect(new URL('/login', request.url));
}
