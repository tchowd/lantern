const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  parseEnv,
  getSupabaseCreds,
  appendEnvLocal,
  isHttpsUrl,
  looksLikeSupabaseUrl,
  normalizeUrl,
  quoteEnvValue,
} = require('../dist/cli/env');

function withTmpDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lantern-env-test-'));
  const prevEnv = { ...process.env };
  // Strip credential vars so process.env doesn't shadow the tmp .env.local.
  for (const k of Object.keys(process.env)) {
    if (k.includes('SUPABASE')) delete process.env[k];
  }
  try {
    fn(dir);
  } finally {
    for (const k of Object.keys(process.env)) delete process.env[k];
    Object.assign(process.env, prevEnv);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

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

test('isHttpsUrl requires https and a real host', () => {
  assert.equal(isHttpsUrl('https://abc.supabase.co'), true);
  assert.equal(isHttpsUrl('https://abc.supabase.co/'), true);
  assert.equal(isHttpsUrl('http://abc.supabase.co'), false);
  assert.equal(isHttpsUrl('abc.supabase.co'), false);
  assert.equal(isHttpsUrl('https://localhost'), false);
  assert.equal(isHttpsUrl('not a url'), false);
});

test('looksLikeSupabaseUrl matches the canonical project host', () => {
  assert.equal(looksLikeSupabaseUrl('https://abcdef.supabase.co'), true);
  assert.equal(looksLikeSupabaseUrl('https://abcdef.supabase.in'), true);
  assert.equal(looksLikeSupabaseUrl('https://example.com'), false);
});

test('normalizeUrl trims and drops trailing slashes', () => {
  assert.equal(normalizeUrl('  https://x.supabase.co/  '), 'https://x.supabase.co');
});

test('quoteEnvValue leaves token-safe values bare and quotes the rest', () => {
  assert.equal(quoteEnvValue('https://x.supabase.co'), 'https://x.supabase.co');
  assert.equal(quoteEnvValue('eyJhbGci.abc-123_x'), 'eyJhbGci.abc-123_x');
  assert.equal(quoteEnvValue('has space'), '"has space"');
  assert.equal(quoteEnvValue('has"quote'), '"has\\"quote"');
});

test('appendEnvLocal writes missing keys and creates the file with a header', () => {
  withTmpDir((dir) => {
    const result = appendEnvLocal(dir, {
      ANALYTICS_SUPABASE_URL: 'https://x.supabase.co',
      ANALYTICS_SUPABASE_SERVICE_ROLE_KEY: 'secret-key',
    });
    assert.deepEqual(result.written.sort(), [
      'ANALYTICS_SUPABASE_SERVICE_ROLE_KEY',
      'ANALYTICS_SUPABASE_URL',
    ]);
    assert.deepEqual(result.skipped, []);
    assert.deepEqual(result.refused, []);
    const contents = fs.readFileSync(path.join(dir, '.env.local'), 'utf8');
    assert.match(contents, /never expose with NEXT_PUBLIC_/);
    assert.match(contents, /ANALYTICS_SUPABASE_URL=https:\/\/x\.supabase\.co/);
    assert.match(contents, /ANALYTICS_SUPABASE_SERVICE_ROLE_KEY=secret-key/);
  });
});

test('appendEnvLocal skips a key that already has a value in .env.local', () => {
  withTmpDir((dir) => {
    fs.writeFileSync(
      path.join(dir, '.env.local'),
      'ANALYTICS_SUPABASE_URL=https://existing.supabase.co\n'
    );
    const result = appendEnvLocal(dir, {
      ANALYTICS_SUPABASE_URL: 'https://new.supabase.co',
      ANALYTICS_SUPABASE_SERVICE_ROLE_KEY: 'secret-key',
    });
    assert.deepEqual(result.skipped, ['ANALYTICS_SUPABASE_URL']);
    assert.deepEqual(result.written, ['ANALYTICS_SUPABASE_SERVICE_ROLE_KEY']);
    const contents = fs.readFileSync(path.join(dir, '.env.local'), 'utf8');
    assert.match(contents, /ANALYTICS_SUPABASE_URL=https:\/\/existing\.supabase\.co/);
    assert.doesNotMatch(contents, /new\.supabase\.co/);
  });
});

test('appendEnvLocal refuses NEXT_PUBLIC_ keys', () => {
  withTmpDir((dir) => {
    const result = appendEnvLocal(dir, {
      NEXT_PUBLIC_ANALYTICS_SUPABASE_SERVICE_ROLE_KEY: 'secret',
    });
    assert.deepEqual(result.refused, ['NEXT_PUBLIC_ANALYTICS_SUPABASE_SERVICE_ROLE_KEY']);
    assert.deepEqual(result.written, []);
    assert.equal(fs.existsSync(path.join(dir, '.env.local')), false);
  });
});

test('appendEnvLocal preserves an existing file body and inserts a newline when needed', () => {
  withTmpDir((dir) => {
    // No trailing newline on the existing content.
    fs.writeFileSync(path.join(dir, '.env.local'), 'EXISTING=1');
    appendEnvLocal(dir, { ANALYTICS_SUPABASE_URL: 'https://x.supabase.co' });
    const contents = fs.readFileSync(path.join(dir, '.env.local'), 'utf8');
    assert.equal(contents, 'EXISTING=1\nANALYTICS_SUPABASE_URL=https://x.supabase.co\n');
  });
});
