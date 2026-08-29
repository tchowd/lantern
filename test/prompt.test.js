const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseSelectKey, wrapIndex, canPrompt, PromptCancelled } = require('../dist/cli/prompt');

test('parseSelectKey maps arrows, vim keys, enter, esc, and digits', () => {
  assert.deepEqual(parseSelectKey('\u001b[A'), { type: 'up' });
  assert.deepEqual(parseSelectKey('\u001b[B'), { type: 'down' });
  assert.deepEqual(parseSelectKey('k'), { type: 'up' });
  assert.deepEqual(parseSelectKey('j'), { type: 'down' });
  assert.deepEqual(parseSelectKey('\r'), { type: 'enter' });
  assert.deepEqual(parseSelectKey('\n'), { type: 'enter' });
  assert.deepEqual(parseSelectKey('\u001b'), { type: 'cancel' });
  assert.deepEqual(parseSelectKey('\u0003'), { type: 'cancel' });
  assert.deepEqual(parseSelectKey('1'), { type: 'index', value: 0 });
  assert.deepEqual(parseSelectKey('3'), { type: 'index', value: 2 });
  assert.deepEqual(parseSelectKey('x'), { type: 'none' });
});

test('parseSelectKey accepts a Buffer', () => {
  assert.deepEqual(parseSelectKey(Buffer.from('\u001b[A')), { type: 'up' });
});

test('wrapIndex wraps around both ends', () => {
  assert.equal(wrapIndex(0, -1, 4), 3);
  assert.equal(wrapIndex(3, 1, 4), 0);
  assert.equal(wrapIndex(1, 1, 4), 2);
  assert.equal(wrapIndex(0, 0, 0), 0);
});

test('canPrompt is false in CI', () => {
  const prev = process.env.CI;
  process.env.CI = '1';
  try {
    assert.equal(canPrompt(), false);
  } finally {
    if (prev === undefined) delete process.env.CI;
    else process.env.CI = prev;
  }
});

test('PromptCancelled is an Error subclass named PromptCancelled', () => {
  const err = new PromptCancelled();
  assert.equal(err.name, 'PromptCancelled');
  assert.ok(err instanceof Error);
});
