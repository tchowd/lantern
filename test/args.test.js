const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseArgs } = require('../dist/cli/args');

test('parses a plain boolean flag', () => {
  assert.deepEqual(parseArgs(['--replay']).flags, { replay: true });
});

test('parses --flag=value and --flag value forms', () => {
  assert.deepEqual(parseArgs(['--project=foo']).flags, { project: 'foo' });
  assert.deepEqual(parseArgs(['--project', 'foo']).flags, { project: 'foo' });
});

test('--no-x negates to {x: false}, not {"no-x": true}', () => {
  // Regression test for the dashboard --no-open bug: dashboard.ts used to
  // check flags['no-open'] directly, a key this parser never sets. Any
  // future --no-* flag must check flags[name] === false instead.
  assert.deepEqual(parseArgs(['--no-open']).flags, { open: false });
  assert.deepEqual(parseArgs(['--no-replay']).flags, { replay: false });
});

test('collects positionals separately from flags', () => {
  const result = parseArgs(['init', '--yes', '--project', 'demo']);
  assert.deepEqual(result.positionals, ['init']);
  assert.deepEqual(result.flags, { yes: true, project: 'demo' });
});

test('short flags set independently', () => {
  assert.deepEqual(parseArgs(['-y']).flags, { y: true });
});

test('--no-banner negates to {banner: false}', () => {
  assert.deepEqual(parseArgs(['--no-banner']).flags, { banner: false });
});
