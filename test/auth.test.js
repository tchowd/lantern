const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  AUTH_COOKIE,
  createAuthConfig,
  isLoopbackHost,
  passwordMatches,
  makeToken,
  verifyToken,
  parseCookies,
  sessionCookie,
  clearCookie,
  isAuthenticated,
} = require('../dist/dashboard/auth');

test('createAuthConfig treats null/empty password as disabled auth', () => {
  assert.equal(createAuthConfig(null).password, null);
  assert.equal(createAuthConfig('').password, null);
  assert.equal(createAuthConfig('hunter2').password, 'hunter2');
});

test('createAuthConfig generates a random secret when none is given', () => {
  const a = createAuthConfig('pw');
  const b = createAuthConfig('pw');
  assert.match(a.secret, /^[0-9a-f]{64}$/);
  assert.notEqual(a.secret, b.secret);
});

test('createAuthConfig keeps a provided secret and ttl', () => {
  const cfg = createAuthConfig('pw', 'my-secret', 1000);
  assert.equal(cfg.secret, 'my-secret');
  assert.equal(cfg.ttlMs, 1000);
});

test('isLoopbackHost recognizes loopback forms only', () => {
  assert.equal(isLoopbackHost('127.0.0.1'), true);
  assert.equal(isLoopbackHost('localhost'), true);
  assert.equal(isLoopbackHost('::1'), true);
  assert.equal(isLoopbackHost('::ffff:127.0.0.1'), true);
  assert.equal(isLoopbackHost('0.0.0.0'), false);
  assert.equal(isLoopbackHost('example.com'), false);
});

test('passwordMatches compares correctly', () => {
  assert.equal(passwordMatches('hunter2', 'hunter2'), true);
  assert.equal(passwordMatches('hunter2', 'hunter3'), false);
  assert.equal(passwordMatches('short', 'a-much-longer-password'), false);
});

test('makeToken/verifyToken round-trip with the same config', () => {
  const cfg = createAuthConfig('pw', 'secret-a', 60_000);
  const token = makeToken(cfg);
  assert.equal(verifyToken(token, cfg), true);
});

test('verifyToken rejects a tampered token', () => {
  const cfg = createAuthConfig('pw', 'secret-a', 60_000);
  const token = makeToken(cfg);
  const tampered = token.slice(0, -1) + (token.endsWith('a') ? 'b' : 'a');
  assert.equal(verifyToken(tampered, cfg), false);
});

test('verifyToken rejects a token signed with a different secret', () => {
  const cfgA = createAuthConfig('pw', 'secret-a', 60_000);
  const cfgB = createAuthConfig('pw', 'secret-b', 60_000);
  const token = makeToken(cfgA);
  assert.equal(verifyToken(token, cfgB), false);
});

test('verifyToken rejects an expired token', () => {
  const cfg = createAuthConfig('pw', 'secret-a', -1000);
  const token = makeToken(cfg);
  assert.equal(verifyToken(token, cfg), false);
});

test('verifyToken rejects garbage input', () => {
  const cfg = createAuthConfig('pw', 'secret-a', 60_000);
  assert.equal(verifyToken('', cfg), false);
  assert.equal(verifyToken('not-a-real-token', cfg), false);
  assert.equal(verifyToken('.nodotprefix', cfg), false);
});

test('parseCookies handles missing header, multiple cookies, and encoding', () => {
  assert.deepEqual(parseCookies(undefined), {});
  assert.deepEqual(parseCookies(`${AUTH_COOKIE}=abc; other=1`), { [AUTH_COOKIE]: 'abc', other: '1' });
  assert.deepEqual(parseCookies('a=hello%20world'), { a: 'hello world' });
});

test('parseCookies only splits on the first "=" so values may contain it', () => {
  assert.deepEqual(parseCookies('foo=bar=baz'), { foo: 'bar=baz' });
});

test('parseCookies skips malformed segments (no key, or no "=")', () => {
  assert.deepEqual(parseCookies('=novalue; justatoken; ok=1'), { ok: '1' });
});

test('sessionCookie includes the token, security flags, and matching Max-Age', () => {
  const cfg = createAuthConfig('pw', 'secret-a', 3600_000);
  const cookie = sessionCookie(cfg, false);
  assert.match(cookie, new RegExp(`^${AUTH_COOKIE}=`));
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Path=\//);
  assert.match(cookie, /Max-Age=3600/);
  assert.doesNotMatch(cookie, /Secure/);
});

test('sessionCookie adds Secure only when requested', () => {
  const cfg = createAuthConfig('pw', 'secret-a', 3600_000);
  assert.match(sessionCookie(cfg, true), /Secure/);
});

test('clearCookie expires the cookie immediately', () => {
  assert.equal(clearCookie(), `${AUTH_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
});

test('isAuthenticated is always true when no password is configured', () => {
  const cfg = createAuthConfig(null);
  assert.equal(isAuthenticated(undefined, cfg), true);
  assert.equal(isAuthenticated('garbage', cfg), true);
});

test('isAuthenticated requires a valid session cookie when a password is set', () => {
  const cfg = createAuthConfig('pw', 'secret-a', 60_000);
  const cookie = sessionCookie(cfg, false);
  const header = cookie.split(';')[0];
  assert.equal(isAuthenticated(header, cfg), true);
  assert.equal(isAuthenticated(undefined, cfg), false);
  assert.equal(isAuthenticated(`${AUTH_COOKIE}=garbage`, cfg), false);
});
