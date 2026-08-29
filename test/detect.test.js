const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { detectSetup, isLanternPackage } = require('../dist/cli/detect');

function withTmpDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lantern-detect-test-'));
  const prevEnv = { ...process.env };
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

function write(dir, rel, contents) {
  const p = path.join(dir, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, contents);
}

test('isLanternPackage is true only for the lantern checkout', () => {
  withTmpDir((dir) => {
    assert.equal(isLanternPackage(dir), false);
    write(dir, 'package.json', JSON.stringify({ name: 'lantern' }));
    // name matches but the CLI source is missing
    assert.equal(isLanternPackage(dir), false);
    write(dir, 'src/cli/index.ts', '// cli');
    assert.equal(isLanternPackage(dir), true);
  });
});

test('isLanternPackage is false for a consuming app named something else', () => {
  withTmpDir((dir) => {
    write(dir, 'package.json', JSON.stringify({ name: 'my-app' }));
    write(dir, 'src/cli/index.ts', '// unrelated');
    assert.equal(isLanternPackage(dir), false);
  });
});

test('detectSetup reports a bare project as not wired', () => {
  withTmpDir((dir) => {
    write(dir, 'package.json', JSON.stringify({ dependencies: { next: '^15' } }));
    fs.mkdirSync(path.join(dir, 'app'), { recursive: true });
    const state = detectSetup(dir);
    assert.equal(state.isNext, true);
    assert.equal(state.appDir, 'app');
    assert.equal(state.hasRoute, false);
    assert.equal(state.layoutMounted, false);
    assert.equal(state.wired, false);
    assert.equal(state.hasUrl, false);
    assert.equal(state.hasServiceRole, false);
  });
});

test('detectSetup detects a fully wired project', () => {
  withTmpDir((dir) => {
    write(dir, 'package.json', JSON.stringify({ dependencies: { next: '^15' } }));
    write(
      dir,
      'app/api/analytics/route.ts',
      "import { createAnalyticsHandler } from 'lantern/server';\nexport const { POST } = createAnalyticsHandler({ project: 'x' });\n"
    );
    write(
      dir,
      'app/layout.tsx',
      "import { LanternAnalytics } from '@/components/lantern-analytics';\nexport default function L({children}){return <html><body><LanternAnalytics>{children}</LanternAnalytics></body></html>;}\n"
    );
    write(dir, 'components/lantern-analytics.tsx', "export function LanternAnalytics() {}");
    write(dir, 'next.config.mjs', "const nextConfig = { transpilePackages: ['lantern'] };\nexport default nextConfig;\n");
    write(dir, '.env.local', 'ANALYTICS_SUPABASE_URL=https://x.supabase.co\nANALYTICS_SUPABASE_SERVICE_ROLE_KEY=k\n');

    const state = detectSetup(dir);
    assert.equal(state.hasRoute, true);
    assert.equal(state.layoutMounted, true);
    assert.equal(state.transpileOk, true);
    assert.equal(state.wired, true);
    assert.equal(state.hasUrl, true);
    assert.equal(state.hasServiceRole, true);
  });
});

test('detectSetup finds src/app and is not wired with only a route', () => {
  withTmpDir((dir) => {
    write(dir, 'package.json', JSON.stringify({ dependencies: { next: '^15' } }));
    write(
      dir,
      'src/app/api/analytics/route.ts',
      "import { createAnalyticsHandler } from 'lantern/server';\n"
    );
    const state = detectSetup(dir);
    assert.equal(state.appDir, path.join('src', 'app'));
    assert.equal(state.hasRoute, true);
    assert.equal(state.layoutMounted, false);
    assert.equal(state.wired, false);
  });
});
