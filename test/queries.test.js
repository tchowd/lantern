const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  filterOptions,
  listProjects,
  overview,
  sessions,
  events,
  heatmapPaths,
  heatmap,
  demographics,
  replaySessions,
  replayChunks,
} = require('../dist/dashboard/queries');

function daysAgoIso(n) {
  return new Date(Date.now() - n * 86_400_000).toISOString();
}

/** A minimal in-memory stand-in for the chainable Supabase/PostgREST query
 *  builder — enough of .select/.eq/.gte/.in/.order/.limit to exercise the
 *  real aggregation logic in queries.ts against canned rows. */
function makeFakeClient(tables) {
  return {
    from(table) {
      return makeQuery(tables[table] || []);
    },
  };
}

function makeQuery(sourceRows) {
  let rows = sourceRows.slice();
  let cols = null;
  const sortSpecs = [];
  let limitN = null;

  const builder = {
    select(colsArg) {
      cols = colsArg === '*' ? null : colsArg.split(',').map((s) => s.trim());
      return builder;
    },
    eq(col, val) {
      rows = rows.filter((r) => r[col] === val);
      return builder;
    },
    gte(col, val) {
      rows = rows.filter((r) => r[col] >= val);
      return builder;
    },
    in(col, values) {
      const set = new Set(values);
      rows = rows.filter((r) => set.has(r[col]));
      return builder;
    },
    order(col, opts) {
      sortSpecs.push({ col, ascending: opts?.ascending !== false });
      return builder;
    },
    limit(n) {
      limitN = n;
      return builder;
    },
    then(resolve) {
      let result = rows.slice();
      if (sortSpecs.length) {
        result.sort((a, b) => {
          for (const { col, ascending } of sortSpecs) {
            const av = a[col];
            const bv = b[col];
            if (av < bv) return ascending ? -1 : 1;
            if (av > bv) return ascending ? 1 : -1;
          }
          return 0;
        });
      }
      if (limitN != null) result = result.slice(0, limitN);
      if (cols) {
        result = result.map((r) => {
          const o = {};
          for (const c of cols) o[c] = r[c] === undefined ? null : r[c];
          return o;
        });
      }
      resolve({ data: result, error: null });
    },
  };
  return builder;
}

test('overview gap-fills the timeseries and ranks top pages correctly', async () => {
  const client = makeFakeClient({
    analytics_visits: [
      { project: 'p', session_id: 's1', page_path: '/home', referrer: 'https://google.com', duration_seconds: 30, started_at: daysAgoIso(0) },
      { project: 'p', session_id: 's2', page_path: '/home', referrer: null, duration_seconds: 10, started_at: daysAgoIso(0) },
      { project: 'p', session_id: 's3', page_path: '/about', referrer: 'https://google.com', duration_seconds: 0, started_at: daysAgoIso(2) },
    ],
  });

  const result = await overview(client, 'p', 3);

  assert.equal(result.pageviews, 3);
  assert.equal(result.uniqueSessions, 3);
  assert.equal(result.avgDurationSeconds, 20); // (30 + 10) / 2 — the 0-duration row doesn't count

  // 3-day range with the middle day empty must still appear, zeroed.
  assert.equal(result.timeseries.length, 3);
  assert.equal(result.timeseries[1].views, 0);
  assert.equal(result.timeseries[1].visitors, 0);
  assert.equal(result.timeseries[0].views, 1); // 2 days ago: /about
  assert.equal(result.timeseries[2].views, 2); // today: /home x2

  assert.deepEqual(result.topPages[0], { key: '/home', count: 2, visitors: 2, avgDuration: 20 });
  assert.deepEqual(result.topPages[1], { key: '/about', count: 1, visitors: 1, avgDuration: 0 });

  assert.deepEqual(result.topReferrers, [
    { key: 'https://google.com', count: 2 },
    { key: '(none)', count: 1 },
  ]);
});

test('overview only counts positive durations toward the average', async () => {
  const client = makeFakeClient({
    analytics_visits: [
      { project: 'p', session_id: 's1', page_path: '/x', duration_seconds: 0, started_at: daysAgoIso(0) },
      { project: 'p', session_id: 's2', page_path: '/x', duration_seconds: null, started_at: daysAgoIso(0) },
    ],
  });
  const result = await overview(client, 'p', 1);
  assert.equal(result.avgDurationSeconds, 0);
});

test('events gap-fills its own timeseries independently of overview', async () => {
  const client = makeFakeClient({
    analytics_custom_events: [
      { project: 'p', session_id: 's1', event_name: 'signup.click', page_path: '/home', created_at: daysAgoIso(0) },
      { project: 'p', session_id: 's1', event_name: 'signup.click', page_path: '/home', created_at: daysAgoIso(0) },
      { project: 'p', session_id: 's2', event_name: 'checkout.done', page_path: '/cart', created_at: daysAgoIso(2) },
    ],
  });
  const result = await events(client, 'p', 3);
  assert.equal(result.total, 3);
  assert.equal(result.timeseries.length, 3);
  assert.equal(result.timeseries[1].count, 0);
  assert.equal(result.timeseries[0].count, 1);
  assert.equal(result.timeseries[2].count, 2);
  assert.deepEqual(result.byName[0], { key: 'signup.click', count: 2 });
});

test('demographics buckets screen widths and counts geo from visits', async () => {
  const client = makeFakeClient({
    analytics_visits: [
      { project: 'p', session_id: 's1', country: 'US', region: 'CA', city: 'SF', started_at: daysAgoIso(0) },
      { project: 'p', session_id: 's2', country: 'US', region: 'NY', city: 'NYC', started_at: daysAgoIso(0) },
      { project: 'p', session_id: 's3', country: 'DE', region: null, city: null, started_at: daysAgoIso(0) },
    ],
    analytics_sessions: [
      { session_id: 's1', device_type: 'mobile', browser: 'Safari', os: 'iOS', screen_width: 390 },
      { session_id: 's2', device_type: 'desktop', browser: 'Chrome', os: 'macOS', screen_width: 1920 },
      { session_id: 's3', device_type: 'desktop', browser: 'Chrome', os: 'Windows', screen_width: 1024 },
    ],
  });

  const result = await demographics(client, 'p', 7);
  assert.deepEqual(result.countries, [
    { key: 'US', count: 2 },
    { key: 'DE', count: 1 },
  ]);
  assert.equal(result.sampledSessions, 3);
  // 390 -> small, 1920 -> large, 1024 -> laptop (boundary is inclusive at 1024).
  const screenLabels = result.screens.map((s) => s.key).sort();
  assert.deepEqual(screenLabels, ['1024–1439 (laptop)', '< 640 (small)', '≥ 1440 (large)'].sort());
});

test('heatmap filters out clicks missing coordinates and averages scroll depth', async () => {
  const client = makeFakeClient({
    analytics_heatmap_events: [
      { project: 'p', page_path: '/home', event_type: 'click', x_pct: 10, y_pct: 20, selector: 'button#buy' },
      { project: 'p', page_path: '/home', event_type: 'click', x_pct: null, y_pct: null, selector: 'div' }, // dropped
      { project: 'p', page_path: '/home', event_type: 'scroll', scroll_depth_pct: 40 },
      { project: 'p', page_path: '/home', event_type: 'scroll', scroll_depth_pct: 80 },
    ],
  });
  const result = await heatmap(client, 'p', '/home');
  assert.equal(result.clickCount, 1);
  assert.equal(result.clicks[0].selector, 'button#buy');
  assert.equal(result.avgScrollDepthPct, 60);
  assert.equal(result.scrollSamples, 2);
});

test('sessions resolves distinct session ids and respects the limit', async () => {
  const client = makeFakeClient({
    analytics_visits: [
      { project: 'p', session_id: 's1', started_at: daysAgoIso(0) },
      { project: 'p', session_id: 's2', started_at: daysAgoIso(1) },
      { project: 'p', session_id: 's3', started_at: daysAgoIso(2) },
    ],
    analytics_sessions: [
      { session_id: 's1', device_type: 'desktop', session_start: daysAgoIso(0) },
      { session_id: 's2', device_type: 'mobile', session_start: daysAgoIso(1) },
      { session_id: 's3', device_type: 'tablet', session_start: daysAgoIso(2) },
    ],
  });
  const result = await sessions(client, 'p', 2);
  assert.equal(result.length, 2);
  // Most recent first.
  assert.equal(result[0].session_id, 's1');
});

test('sessions returns an empty array without querying analytics_sessions when there are no visits', async () => {
  const client = makeFakeClient({ analytics_visits: [] });
  assert.deepEqual(await sessions(client, 'p', 10), []);
});

test('filterOptions returns distinct sorted values and drops user_id in read-only mode', async () => {
  const client = makeFakeClient({
    analytics_visits: [
      { project: 'p', page_path: '/b', referrer: 'ref1', user_id: 'user-1', utm_source: 'news', started_at: daysAgoIso(0) },
      { project: 'p', page_path: '/a', referrer: 'ref1', user_id: 'user-2', utm_source: 'news', started_at: daysAgoIso(0) },
    ],
  });
  const full = await filterOptions(client, 'p', 7, false);
  assert.deepEqual(full.pages, ['/a', '/b']); // sorted
  assert.deepEqual(full.users, ['user-1', 'user-2']);

  const readOnly = await filterOptions(client, 'p', 7, true);
  assert.deepEqual(readOnly.users, []);
  assert.deepEqual(readOnly.pages, ['/a', '/b']);
});

test('listProjects merges distinct projects from both visits and custom_events', async () => {
  const client = makeFakeClient({
    analytics_visits: [{ project: 'alpha' }, { project: 'beta' }],
    analytics_custom_events: [{ project: 'beta' }, { project: 'gamma' }],
  });
  assert.deepEqual(await listProjects(client), ['alpha', 'beta', 'gamma']);
});

test('heatmapPaths returns distinct sorted page paths', async () => {
  const client = makeFakeClient({
    analytics_heatmap_events: [
      { project: 'p', page_path: '/b' },
      { project: 'p', page_path: '/a' },
      { project: 'p', page_path: '/a' },
    ],
  });
  assert.deepEqual(await heatmapPaths(client, 'p'), ['/a', '/b']);
});

test('replaySessions groups chunks per session and counts them', async () => {
  const client = makeFakeClient({
    analytics_replay_chunks: [
      { project: 'p', session_id: 's1', page_path: '/home', seq: 0, created_at: daysAgoIso(0) },
      { project: 'p', session_id: 's1', page_path: '/home', seq: 1, created_at: daysAgoIso(0) },
      { project: 'p', session_id: 's2', page_path: '/cart', seq: 0, created_at: daysAgoIso(1) },
    ],
  });
  const result = await replaySessions(client, 'p');
  const s1 = result.find((r) => r.sessionId === 's1');
  assert.equal(s1.chunks, 2);
  assert.equal(result.find((r) => r.sessionId === 's2').chunks, 1);
});

test('replayChunks flattens events across chunks in seq order', async () => {
  const client = makeFakeClient({
    analytics_replay_chunks: [
      { session_id: 's1', seq: 1, events: ['b', 'c'] },
      { session_id: 's1', seq: 0, events: ['a'] },
    ],
  });
  assert.deepEqual(await replayChunks(client, 's1'), ['a', 'b', 'c']);
});
