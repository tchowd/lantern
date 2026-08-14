const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  routeTemplate,
  providerTemplate,
  nextConfigTemplate,
  envExampleTemplate,
  providerImportPath,
} = require('../dist/cli/templates');

test('routeTemplate embeds the project slug and flags, importing from lantern/server', () => {
  const out = routeTemplate({ project: 'my-site', replay: true, heatmaps: false });
  assert.match(out, /from 'lantern\/server'/);
  assert.match(out, /project: "my-site"/);
  assert.match(out, /replay: true/);
  assert.match(out, /heatmaps: false/);
});

test('providerTemplate embeds the flags and imports from lantern', () => {
  const out = providerTemplate({ project: 'my-site', replay: false, heatmaps: true });
  assert.match(out, /from 'lantern'/);
  assert.match(out, /replay: false, heatmaps: true/);
  assert.match(out, /export function LanternAnalytics/);
});

test('nextConfigTemplate sets transpilePackages for lantern', () => {
  assert.match(nextConfigTemplate(), /transpilePackages: \['lantern'\]/);
});

test('envExampleTemplate documents the required server-only vars and warns against NEXT_PUBLIC_', () => {
  const out = envExampleTemplate();
  assert.match(out, /ANALYTICS_SUPABASE_URL/);
  assert.match(out, /ANALYTICS_SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(out, /never expose.*NEXT_PUBLIC_/);
  assert.doesNotMatch(out, /^NEXT_PUBLIC_/m);
});

test('providerImportPath uses the @ alias when components and layout are on the same side of src/', () => {
  assert.equal(providerImportPath(true, true), '@/components/lantern-analytics');
  assert.equal(providerImportPath(false, false), '@/components/lantern-analytics');
});

test('providerImportPath falls back to a relative import when they differ', () => {
  assert.equal(providerImportPath(false, true), '../components/lantern-analytics');
  assert.equal(providerImportPath(true, false), './components/lantern-analytics');
});
