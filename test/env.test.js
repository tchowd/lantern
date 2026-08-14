const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseEnv, getSupabaseCreds } = require('../dist/cli/env');

test('parseEnv reads KEY=value pairs, skipping comments and blank lines', () => {
  const out = parseEnv(`
# a comment
FOO=bar

BAZ=qux
`);
  assert.deepEqual(out, { FOO: 'bar', BAZ: 'qux' });
});

test('parseEnv unwraps single and double quoted values', () => {
  const out = parseEnv(`A="double quoted"\nB='single quoted'\nC=bare`);
  assert.deepEqual(out, { A: 'double quoted', B: 'single quoted', C: 'bare' });
});

test('parseEnv only splits on the first "=" so values may contain it', () => {
  const out = parseEnv('URL=postgres://user:pass@host:5432/db?sslmode=require');
  assert.equal(out.URL, 'postgres://user:pass@host:5432/db?sslmode=require');
});

test('parseEnv trims surrounding whitespace around keys and values', () => {
  const out = parseEnv('  FOO   =   bar  ');
  assert.deepEqual(out, { FOO: 'bar' });
});

test('getSupabaseCreds prefers ANALYTICS_-prefixed vars over the bare SUPABASE_ ones', () => {
  const creds = getSupabaseCreds({
    ANALYTICS_SUPABASE_URL: 'https://analytics.supabase.co',
    SUPABASE_URL: 'https://bare.supabase.co',
    ANALYTICS_SUPABASE_SERVICE_ROLE_KEY: 'analytics-key',
    SUPABASE_SERVICE_ROLE_KEY: 'bare-key',
  });
  assert.equal(creds.url, 'https://analytics.supabase.co');
  assert.equal(creds.serviceRoleKey, 'analytics-key');
});

test('getSupabaseCreds falls back to the bare SUPABASE_ vars when ANALYTICS_ ones are absent', () => {
  const creds = getSupabaseCreds({
    SUPABASE_URL: 'https://bare.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'bare-key',
  });
  assert.equal(creds.url, 'https://bare.supabase.co');
  assert.equal(creds.serviceRoleKey, 'bare-key');
});

test('getSupabaseCreds readKey precedence: ANON_KEY > READONLY_KEY > bare SUPABASE_ANON_KEY', () => {
  assert.equal(
    getSupabaseCreds({
      ANALYTICS_SUPABASE_ANON_KEY: 'anon',
      ANALYTICS_SUPABASE_READONLY_KEY: 'readonly',
      SUPABASE_ANON_KEY: 'bare-anon',
    }).readKey,
    'anon'
  );
  assert.equal(
    getSupabaseCreds({
      ANALYTICS_SUPABASE_READONLY_KEY: 'readonly',
      SUPABASE_ANON_KEY: 'bare-anon',
    }).readKey,
    'readonly'
  );
  assert.equal(getSupabaseCreds({ SUPABASE_ANON_KEY: 'bare-anon' }).readKey, 'bare-anon');
});

test('getSupabaseCreds returns nulls when nothing is set', () => {
  assert.deepEqual(getSupabaseCreds({}), { url: null, serviceRoleKey: null, readKey: null });
});
