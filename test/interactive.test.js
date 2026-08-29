const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MENU_OPTIONS, runInteractive } = require('../dist/cli/interactive');

test('menu options cover every command exactly once', () => {
  const values = MENU_OPTIONS.map((o) => o.value);
  assert.deepEqual(values, [
    'init',
    'migrate',
    'doctor',
    'dashboard',
    'dashboard-next',
    'dashboard-demo',
    'help',
    'quit',
  ]);
  assert.equal(new Set(values).size, values.length);
});

test('runInteractive falls back to help when it cannot prompt', async () => {
  const prev = process.env.CI;
  process.env.CI = '1';
  try {
    let printed = false;
    const code = await runInteractive({ positionals: [], flags: {} }, () => {
      printed = true;
    });
    assert.equal(code, 0);
    assert.equal(printed, true);
  } finally {
    if (prev === undefined) delete process.env.CI;
    else process.env.CI = prev;
  }
});
