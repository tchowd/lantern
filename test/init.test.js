const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { slugify, boolFlag, patchLayout, patchNextConfig } = require('../dist/cli/init');

function withTmpDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lantern-init-test-'));
  try {
    fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('slugify lowercases, dashes, trims, and truncates', () => {
  assert.equal(slugify('My Cool Site!'), 'my-cool-site');
  assert.equal(slugify('--already-slug--'), 'already-slug');
  assert.equal(slugify('a'.repeat(100)), 'a'.repeat(64));
});

test('boolFlag passes booleans through directly (this is how --no-x flags arrive)', () => {
  assert.equal(boolFlag({ positionals: [], flags: {} }, 'replay'), undefined);
  assert.equal(boolFlag({ positionals: [], flags: { replay: true } }, 'replay'), true);
  assert.equal(boolFlag({ positionals: [], flags: { replay: false } }, 'replay'), false);
});

test('boolFlag treats "false"/"0"/"no" strings as false and anything else as true', () => {
  const flag = (v) => boolFlag({ positionals: [], flags: { replay: v } }, 'replay');
  assert.equal(flag('false'), false);
  assert.equal(flag('0'), false);
  assert.equal(flag('no'), false);
  assert.equal(flag('true'), true);
  assert.equal(flag('yes'), true);
});

test('patchLayout reports "not found" when the layout file does not exist', () => {
  withTmpDir((dir) => {
    const result = patchLayout(path.join(dir, 'layout.tsx'), '@/components/lantern-analytics');
    assert.deepEqual(result, { patched: false, reason: 'layout not found' });
  });
});

test('patchLayout is a no-op (reports patched) if already wired up', () => {
  withTmpDir((dir) => {
    const layoutPath = path.join(dir, 'layout.tsx');
    const source = `import { LanternAnalytics } from '@/components/lantern-analytics';\nexport default function RootLayout({ children }) {\n  return <html><body><LanternAnalytics>{children}</LanternAnalytics></body></html>;\n}\n`;
    fs.writeFileSync(layoutPath, source);
    const result = patchLayout(layoutPath, '@/components/lantern-analytics');
    assert.deepEqual(result, { patched: true });
    assert.equal(fs.readFileSync(layoutPath, 'utf8'), source);
  });
});

test('patchLayout reports failure when there is no {children} in JSX position', () => {
  withTmpDir((dir) => {
    const layoutPath = path.join(dir, 'layout.tsx');
    fs.writeFileSync(layoutPath, `export default function RootLayout({ children }) {\n  return <html><body>static content only</body></html>;\n}\n`);
    const result = patchLayout(layoutPath, '@/components/lantern-analytics');
    assert.deepEqual(result, { patched: false, reason: 'could not find {children} in JSX' });
  });
});

test('patchLayout wraps JSX {children} without touching the destructured parameter', () => {
  withTmpDir((dir) => {
    const layoutPath = path.join(dir, 'layout.tsx');
    const source =
      `import type { ReactNode } from 'react';\n\n` +
      `export default function RootLayout({ children }: { children: ReactNode }) {\n` +
      `  return (\n    <html lang="en">\n      <body>\n        {children}\n      </body>\n    </html>\n  );\n}\n`;
    fs.writeFileSync(layoutPath, source);

    const result = patchLayout(layoutPath, '@/components/lantern-analytics');
    assert.deepEqual(result, { patched: true });

    const out = fs.readFileSync(layoutPath, 'utf8');
    assert.match(out, /import \{ LanternAnalytics \} from '@\/components\/lantern-analytics';/);
    assert.match(out, /<LanternAnalytics>\{children\}<\/LanternAnalytics>/);
    // The destructured parameter must survive untouched.
    assert.match(out, /\(\{ children \}: \{ children: ReactNode \}\)/);
  });
});

test('patchLayout inserts the import after the LAST existing import, not the first', () => {
  withTmpDir((dir) => {
    const layoutPath = path.join(dir, 'layout.tsx');
    const source =
      `import type { ReactNode } from 'react';\n` +
      `import './globals.css';\n\n` +
      `export default function RootLayout({ children }: { children: ReactNode }) {\n` +
      `  return <html><body>{children}</body></html>;\n}\n`;
    fs.writeFileSync(layoutPath, source);

    patchLayout(layoutPath, '@/components/lantern-analytics');
    const out = fs.readFileSync(layoutPath, 'utf8');
    const lines = out.split('\n');
    const importLine = lines.findIndex((l) => l.includes('LanternAnalytics'));
    const globalsCssLine = lines.findIndex((l) => l.includes('globals.css'));
    const reactImportLine = lines.findIndex((l) => l.includes("from 'react'"));
    assert.ok(importLine > globalsCssLine, 'new import should come after globals.css import');
    assert.ok(importLine > reactImportLine, 'new import should come after the react import');
  });
});

test('patchLayout prepends the import when there are no existing imports at all', () => {
  withTmpDir((dir) => {
    const layoutPath = path.join(dir, 'layout.tsx');
    const source = `export default function RootLayout({ children }) {\n  return <html><body>{children}</body></html>;\n}\n`;
    fs.writeFileSync(layoutPath, source);

    patchLayout(layoutPath, '@/components/lantern-analytics');
    const out = fs.readFileSync(layoutPath, 'utf8');
    assert.ok(out.startsWith("import { LanternAnalytics } from '@/components/lantern-analytics';"));
    assert.match(out, /<LanternAnalytics>\{children\}<\/LanternAnalytics>/);
  });
});

test('patchNextConfig reports "not found" when the config does not exist', () => {
  withTmpDir((dir) => {
    const result = patchNextConfig(path.join(dir, 'next.config.js'));
    assert.deepEqual(result, { patched: false, reason: 'config not found' });
  });
});

test('patchNextConfig is a no-op (reports patched) if lantern is already in transpilePackages', () => {
  withTmpDir((dir) => {
    const configPath = path.join(dir, 'next.config.js');
    const source = `const nextConfig = {\n  transpilePackages: ['lantern', 'other-pkg'],\n};\nmodule.exports = nextConfig;\n`;
    fs.writeFileSync(configPath, source);
    const result = patchNextConfig(configPath);
    assert.deepEqual(result, { patched: true });
    assert.equal(fs.readFileSync(configPath, 'utf8'), source);
  });
});

test('patchNextConfig refuses to touch an existing transpilePackages that lacks lantern', () => {
  withTmpDir((dir) => {
    const configPath = path.join(dir, 'next.config.js');
    fs.writeFileSync(configPath, `const nextConfig = {\n  transpilePackages: ['some-other-pkg'],\n};\nmodule.exports = nextConfig;\n`);
    const result = patchNextConfig(configPath);
    assert.deepEqual(result, { patched: false, reason: 'transpilePackages already set without lantern' });
  });
});

test('patchNextConfig inserts transpilePackages right after the nextConfig object opens', () => {
  withTmpDir((dir) => {
    const configPath = path.join(dir, 'next.config.js');
    fs.writeFileSync(configPath, `const nextConfig = {\n  reactStrictMode: true,\n};\nmodule.exports = nextConfig;\n`);
    const result = patchNextConfig(configPath);
    assert.deepEqual(result, { patched: true });
    const out = fs.readFileSync(configPath, 'utf8');
    assert.match(out, /transpilePackages: \['lantern'\]/);
    // Inserted before the rest of the object body, not appended at the end.
    assert.ok(out.indexOf('transpilePackages') < out.indexOf('reactStrictMode'));
  });
});

test('patchNextConfig fails gracefully when it cannot find a nextConfig object', () => {
  withTmpDir((dir) => {
    const configPath = path.join(dir, 'next.config.js');
    fs.writeFileSync(configPath, `module.exports = { reactStrictMode: true };\n`);
    const result = patchNextConfig(configPath);
    assert.deepEqual(result, { patched: false, reason: 'could not locate nextConfig object' });
  });
});
