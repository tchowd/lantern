const { test } = require('node:test');
const assert = require('node:assert/strict');
const { anonymizeIpAddress, isEuCountry, resolveStoredIp } = require('../dist/ip');

test('anonymizeIpAddress zeroes the last IPv4 octet', () => {
  assert.equal(anonymizeIpAddress('203.0.113.45'), '203.0.113.0');
});

test('anonymizeIpAddress keeps the first /48 of an IPv6 address', () => {
  assert.equal(anonymizeIpAddress('2001:db8:1234:5678::1'), '2001:db8:1234::');
});

test('isEuCountry recognizes EU/EEA/UK codes case-insensitively', () => {
  assert.equal(isEuCountry('DE'), true);
  assert.equal(isEuCountry('de'), true);
  assert.equal(isEuCountry('GB'), true);
  assert.equal(isEuCountry('US'), false);
  assert.equal(isEuCountry(null), false);
});

test('resolveStoredIp never stores an IP for EU/EEA/UK visitors, regardless of anonymize', () => {
  assert.equal(resolveStoredIp('203.0.113.45', 'DE', false), null);
  assert.equal(resolveStoredIp('203.0.113.45', 'DE', true), null);
});

test('resolveStoredIp anonymizes non-EU IPs only when asked', () => {
  assert.equal(resolveStoredIp('203.0.113.45', 'US', false), '203.0.113.45');
  assert.equal(resolveStoredIp('203.0.113.45', 'US', true), '203.0.113.0');
});

test('resolveStoredIp returns null when there is no IP to store', () => {
  assert.equal(resolveStoredIp(null, 'US', true), null);
});
