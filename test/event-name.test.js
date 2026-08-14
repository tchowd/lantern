const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeEventName, isStandardEventName } = require('../dist/event-name');

test('normalizeEventName lowercases and dot-separates non-alphanumeric runs', () => {
  assert.equal(normalizeEventName('Sign Up!!'), 'sign.up');
  assert.equal(normalizeEventName('signup.click'), 'signup.click');
  assert.equal(normalizeEventName('  Checkout--Started  '), 'checkout.started');
});

test('normalizeEventName strips leading/trailing separators and collapses repeats', () => {
  assert.equal(normalizeEventName('...weird...name...'), 'weird.name');
});

test('normalizeEventName returns null for a name with no alphanumeric characters', () => {
  assert.equal(normalizeEventName('!!!'), null);
  assert.equal(normalizeEventName(''), null);
});

test('isStandardEventName accepts dot.case names only', () => {
  assert.equal(isStandardEventName('signup.click'), true);
  assert.equal(isStandardEventName('a.b.c'), true);
  assert.equal(isStandardEventName('Signup.Click'), false);
  assert.equal(isStandardEventName('signup click'), false);
  assert.equal(isStandardEventName('signup..click'), false);
  assert.equal(isStandardEventName(''), false);
});
