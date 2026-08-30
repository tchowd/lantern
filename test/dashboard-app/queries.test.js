const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseDays, parseFilters, pickHeatPath, firstParam } = require('../../dashboard-app/lib/params.ts');
const { createFakeClient } = require('../../dashboard-app/lib/fake-client.ts');
const { overview, events, filterOptions, heatmap } = require('../../dashboard-app/lib/queries.ts');

function daysAgoIso(n) {
  return new Date(Date.now() - n * 86_400_000).toISOString();
}

test('parseDays defaults to 7 and clamps 1–365', () => {
  assert.equal(parseDays(undefined), 7);
  assert.equal(parseDays('30'), 30);
  assert.equal(parseDays(['90']), 90);
  assert.equal(parseDays('0'), 7);
  assert.equal(parseDays('999'), 365);
});

test('parseFilters maps query params and drops user when readOnly', () => {
  const params = {
    page: '/home',
    referrer: 'https://google.com',
    utm_source: 'google',
    user: 'user-alex',
  };
  assert.deepEqual(parseFilters(params, false), {
    pagePath: '/home',
    referrer: 'https://google.com',
    utmSource: 'google',
    userId: 'user-alex',
  });
  const readOnly = parseFilters(params, true);
  assert.deepEqual(readOnly, {
    pagePath: '/home',
    referrer: 'https://google.com',
    utmSource: 'google',
  });
  assert.equal('userId' in readOnly, false);
});

test('pickHeatPath honors a known path and otherwise uses sort-order first', () => {
  assert.equal(pickHeatPath('/pricing', ['/', '/pricing']), '/pricing');
  assert.equal(pickHeatPath(undefined, ['/', '/pricing']), '/');
  assert.equal(pickHeatPath('/missing', ['/', '/pricing']), '/');
  assert.equal(pickHeatPath(undefined, []), null);
});

test('firstParam unwraps string arrays from Next searchParams', () => {
  assert.equal(firstParam('demo'), 'demo');
  assert.equal(firstParam(['demo', 'other']), 'demo');
  assert.equal(firstParam(undefined), null);
});

test('overview applies pagePath filter and still gap-fills days', async () => {
  const client = createFakeClient({
    analytics_visits: [
      { project: 'p', session_id: 's1', page_path: '/home', referrer: 'https://google.com', duration_seconds: 30, started_at: daysAgoIso(0) },
      { project: 'p', session_id: 's2', page_path: '/about', referrer: null, duration_seconds: 10, started_at: daysAgoIso(0) },
      { project: 'p', session_id: 's3', page_path: '/home', referrer: 'https://google.com', duration_seconds: 0, started_at: daysAgoIso(2) },
    ],
  });
  const all = await overview(client, 'p', 3);
  const filtered = await overview(client, 'p', 3, { pagePath: '/home' });
  assert.equal(all.pageviews, 3);
  assert.equal(filtered.pageviews, 2);
  assert.equal(filtered.timeseries.length, 3);
  assert.ok(filtered.pageviews < all.pageviews);
});

test('events applies pagePath filter', async () => {
  const client = createFakeClient({
    analytics_custom_events: [
      { project: 'p', session_id: 's1', event_name: 'signup.click', page_path: '/home', created_at: daysAgoIso(0) },
      { project: 'p', session_id: 's1', event_name: 'signup.click', page_path: '/home', created_at: daysAgoIso(0) },
      { project: 'p', session_id: 's2', event_name: 'checkout.done', page_path: '/cart', created_at: daysAgoIso(2) },
    ],
  });
  const all = await events(client, 'p', 3);
  const filtered = await events(client, 'p', 3, { pagePath: '/home' });
  assert.equal(all.total, 3);
  assert.equal(filtered.total, 2);
});

test('filterOptions returns distinct values and drops user_id in read-only mode', async () => {
  const client = createFakeClient({
    analytics_visits: [
      { project: 'p', page_path: '/b', referrer: 'ref1', user_id: 'user-1', utm_source: 'news', started_at: daysAgoIso(0) },
      { project: 'p', page_path: '/a', referrer: 'ref1', user_id: 'user-2', utm_source: 'news', started_at: daysAgoIso(0) },
    ],
  });
  const full = await filterOptions(client, 'p', 7, false);
  assert.deepEqual(full.pages, ['/a', '/b']);
  assert.deepEqual(full.users.sort(), ['user-1', 'user-2']);
  const readOnly = await filterOptions(client, 'p', 7, true);
  assert.deepEqual(readOnly.users, []);
  assert.deepEqual(readOnly.pages, ['/a', '/b']);
});

test('heatmap returns numeric click coordinates and drops incomplete clicks', async () => {
  const client = createFakeClient({
    analytics_heatmap_events: [
      { project: 'p', page_path: '/', event_type: 'click', x_pct: 40, y_pct: 10, selector: 'nav > a' },
      { project: 'p', page_path: '/', event_type: 'click', x_pct: null, y_pct: 10, selector: 'bad' },
      { project: 'p', page_path: '/', event_type: 'scroll', scroll_depth_pct: 80 },
    ],
  });
  const result = await heatmap(client, 'p', '/');
  assert.equal(result.clickCount, 1);
  assert.equal(result.clicks[0].xPct, 40);
  assert.equal(result.clicks[0].yPct, 10);
  assert.equal(result.avgScrollDepthPct, 80);
});
