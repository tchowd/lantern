const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  color,
  GREEN,
  RESET,
  detectAppDir,
  detectPackageManager,
  findNextConfig,
  installCommand,
  isNextProject,
} = require('../dist/cli/util');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'lantern-util-test-'));
}

function withTmpDir(fn) {
  const dir = tmpDir();
  try {
    fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('color wraps text in ANSI codes unless NO_COLOR is set', () => {
  const prevNoColor = process.env.NO_COLOR;
  try {
    delete process.env.NO_COLOR;
    assert.equal(color(GREEN, 'hi'), `${GREEN}hi${RESET}`);
    process.env.NO_COLOR = '1';
    assert.equal(color(GREEN, 'hi'), 'hi');
  } finally {
    if (prevNoColor === undefined) delete process.env.NO_COLOR;
    else process.env.NO_COLOR = prevNoColor;
  }
});

test('detectAppDir finds app/ at the root', () => {
  withTmpDir((dir) => {
    fs.mkdirSync(path.join(dir, 'app'));
    assert.equal(detectAppDir(dir), 'app');
  });
});

test('detectAppDir finds src/app when app/ is absent', () => {
  withTmpDir((dir) => {
    fs.mkdirSync(path.join(dir, 'src', 'app'), { recursive: true });
    assert.equal(detectAppDir(dir), path.join('src', 'app'));
  });
});

test('detectAppDir returns null when neither exists', () => {
  withTmpDir((dir) => {
    assert.equal(detectAppDir(dir), null);
  });
});

test('detectPackageManager identifies pnpm, yarn, and bun from lockfiles', () => {
  withTmpDir((dir) => {
    assert.equal(detectPackageManager(dir), 'npm');
    fs.writeFileSync(path.join(dir, 'pnpm-lock.yaml'), '');
    assert.equal(detectPackageManager(dir), 'pnpm');
  });
  withTmpDir((dir) => {
    fs.writeFileSync(path.join(dir, 'yarn.lock'), '');
    assert.equal(detectPackageManager(dir), 'yarn');
  });
  withTmpDir((dir) => {
    fs.writeFileSync(path.join(dir, 'bun.lock'), '');
    assert.equal(detectPackageManager(dir), 'bun');
  });
});

test('findNextConfig prefers .ts, then .mjs, then .js, then .cjs', () => {
  withTmpDir((dir) => {
    assert.equal(findNextConfig(dir), null);
    fs.writeFileSync(path.join(dir, 'next.config.cjs'), '');
    assert.equal(findNextConfig(dir), path.join(dir, 'next.config.cjs'));
    fs.writeFileSync(path.join(dir, 'next.config.js'), '');
    assert.equal(findNextConfig(dir), path.join(dir, 'next.config.js'));
    fs.writeFileSync(path.join(dir, 'next.config.mjs'), '');
    assert.equal(findNextConfig(dir), path.join(dir, 'next.config.mjs'));
    fs.writeFileSync(path.join(dir, 'next.config.ts'), '');
    assert.equal(findNextConfig(dir), path.join(dir, 'next.config.ts'));
  });
});

test('isNextProject checks dependencies and devDependencies for next', () => {
  withTmpDir((dir) => {
    assert.equal(isNextProject(dir), false);
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { next: '^15.0.0' } }));
    assert.equal(isNextProject(dir), true);
  });
  withTmpDir((dir) => {
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ devDependencies: { next: '^15.0.0' } }));
    assert.equal(isNextProject(dir), true);
  });
  withTmpDir((dir) => {
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { react: '^19.0.0' } }));
    assert.equal(isNextProject(dir), false);
  });
  withTmpDir((dir) => {
    fs.writeFileSync(path.join(dir, 'package.json'), '{ not valid json');
    assert.equal(isNextProject(dir), false);
  });
});

test('installCommand generates the right invocation per package manager', () => {
  assert.equal(installCommand('npm', ['lantern']), 'npm install lantern');
  assert.equal(installCommand('pnpm', ['lantern']), 'pnpm add lantern');
  assert.equal(installCommand('yarn', ['lantern']), 'yarn add lantern');
  assert.equal(installCommand('bun', ['lantern', 'rrweb']), 'bun add lantern rrweb');
});
