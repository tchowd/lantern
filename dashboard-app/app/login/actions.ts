'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { AUTH_COOKIE, createAuthConfig, makeToken, passwordMatches, sessionCookieOptions } from '@/lib/auth';

export async function loginAction(formData: FormData): Promise<void> {
  const password = process.env.LANTERN_DASHBOARD_PASSWORD || null;
  if (!password) redirect('/');

  const submitted = String(formData.get('password') ?? '');
  if (!submitted || !passwordMatches(submitted, password)) {
    redirect('/login?error=1');
  }

  const auth = createAuthConfig(password, process.env.LANTERN_DASHBOARD_SECRET);
  const hdrs = await headers();
  const secure = hdrs.get('x-forwarded-proto') === 'https';

  const cookieStore = await cookies();
  cookieStore.set(AUTH_COOKIE, makeToken(auth), sessionCookieOptions(auth, secure));

  redirect('/');
}
