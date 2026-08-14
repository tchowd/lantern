const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseFilters } = require('../dist/dashboard/server');

test('parseFilters maps query params to filter keys, including userId, when not read-only', () => {
  const params = new URLSearchParams({
    page: '/home',
    referrer: 'https://google.com',
    user: 'user-123',
    utm_source: 'newsletter',
  });
  assert.deepEqual(parseFilters(params, false), {
    pagePath: '/home',
    referrer: 'https://google.com',
    userId: 'user-123',
    utmSource: 'newsletter',
  });
});

test('parseFilters drops the userId filter entirely in read-only mode', () => {
  // Regression test: analytics_visits.user_id has no anon SELECT grant, and
  // Postgres requires SELECT privilege on a column to filter by it too — so
  // letting this through would 500 every filtered request under the
  // read-only (anon) key, not just omit the field.
  const params = new URLSearchParams({ page: '/home', user: 'user-123' });
  const filters = parseFilters(params, true);
  assert.deepEqual(filters, { pagePath: '/home' });
  assert.equal('userId' in filters, false);
});

test('parseFilters omits keys for params that are absent or empty', () => {
  assert.deepEqual(parseFilters(new URLSearchParams(), false), {});
  assert.deepEqual(parseFilters(new URLSearchParams({ page: '' }), false), {});
});

test('parseFilters covers all UTM params', () => {
  const params = new URLSearchParams({
    utm_source: 'a',
    utm_medium: 'b',
    utm_campaign: 'c',
    utm_content: 'd',
    utm_term: 'e',
  });
  assert.deepEqual(parseFilters(params, false), {
    utmSource: 'a',
    utmMedium: 'b',
    utmCampaign: 'c',
    utmContent: 'd',
    utmTerm: 'e',
  });
});
