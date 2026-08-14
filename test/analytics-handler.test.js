const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const supabaseJs = require('@supabase/supabase-js');
const { createAnalyticsHandler } = require('../dist/server');

/** A minimal fake matching only what createAnalyticsHandler actually calls:
 *  .from(table).insert(rows), .from(table).update(payload).eq()...limit(),
 *  and .rpc(name, args). Records every call so tests can assert on the
 *  actual wire contract — what would have been written and with what shape. */
function makeFakeClient(overrides = {}) {
  const inserts = [];
  const updates = [];
  const rpcCalls = [];
  return {
    inserts,
    updates,
    rpcCalls,
    from(table) {
      return {
        insert(payload) {
          inserts.push({ table, payload });
          const error = overrides.insertError ? overrides.insertError(table, payload) : null;
          return Promise.resolve({ error });
        },
        update(payload) {
          const filters = {};
          const chain = {
            eq(col, val) {
              filters[col] = val;
              return chain;
            },
            order() {
              return chain;
            },
            limit() {
              updates.push({ table, payload, filters });
              return Promise.resolve({ error: null });
            },
          };
          return chain;
        },
      };
    },
    rpc(name, args) {
      rpcCalls.push({ name, args });
      return Promise.resolve({ error: null });
    },
  };
}

// createAnalyticsHandler always constructs its own client via the real
// createClient() — there's no injection seam — so we intercept the shared,
// cached @supabase/supabase-js module export instead. `currentFakeClient` is
// swapped per test before each handler is exercised.
let currentFakeClient = null;
mock.method(supabaseJs, 'createClient', () => currentFakeClient);

function makeHandler(config) {
  currentFakeClient = makeFakeClient(config.__fake);
  const handler = createAnalyticsHandler({
    supabaseUrl: 'https://fake.supabase.co',
    supabaseServiceRoleKey: 'fake-key',
    project: 'test-project',
    ...config,
  });
  return { handler, client: currentFakeClient };
}

function postRequest(body, headers) {
  return new Request('http://localhost/api/analytics', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

test('a valid pageview inserts into analytics_visits and upserts the session', async () => {
  const { handler, client } = makeHandler({});
  const res = await handler.POST(postRequest({ type: 'pageview', sessionId: 's1', pagePath: '/home' }));
  assert.equal(res.status, 200);
  assert.equal(client.inserts.length, 1);
  assert.equal(client.inserts[0].table, 'analytics_visits');
  assert.equal(client.inserts[0].payload.page_path, '/home');
  assert.equal(client.inserts[0].payload.project, 'test-project');
  assert.equal(client.rpcCalls.length, 1);
  assert.equal(client.rpcCalls[0].name, 'upsert_analytics_session');
  assert.equal(client.rpcCalls[0].args.p_action, 'pageview');
});

test('missing type/sessionId is rejected before touching the database', async () => {
  const { handler, client } = makeHandler({});
  const res = await handler.POST(postRequest({}));
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'Missing required fields: type, sessionId');
  assert.equal(client.inserts.length, 0);
});

test('an oversized sessionId is rejected', async () => {
  const { handler } = makeHandler({});
  const res = await handler.POST(postRequest({ type: 'pageview', sessionId: 'x'.repeat(129), pagePath: '/home' }));
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'Invalid sessionId');
});

test('a payload over the per-type size limit is rejected with 413', async () => {
  const { handler, client } = makeHandler({});
  const oversized = {
    type: 'pageview',
    sessionId: 's1',
    pagePath: '/home',
    padding: 'x'.repeat(5000),
  };
  const res = await handler.POST(postRequest(oversized));
  assert.equal(res.status, 413);
  assert.equal(client.inserts.length, 0);
});

test('invalid JSON body is rejected with 400', async () => {
  const { handler } = makeHandler({});
  const res = await handler.POST(postRequest('{ not valid json'));
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'Invalid JSON');
});

test('a duration event updates the matching visit row with the right filters', async () => {
  const { handler, client } = makeHandler({});
  const res = await handler.POST(
    postRequest({ type: 'duration', sessionId: 's1', pagePath: '/home', durationSeconds: 42 })
  );
  assert.equal(res.status, 200);
  assert.equal(client.updates.length, 1);
  assert.equal(client.updates[0].table, 'analytics_visits');
  assert.equal(client.updates[0].payload.duration_seconds, 42);
  assert.deepEqual(client.updates[0].filters, { session_id: 's1', page_path: '/home' });
});

test('an out-of-range durationSeconds is rejected', async () => {
  const { handler } = makeHandler({});
  const tooLong = await handler.POST(
    postRequest({ type: 'duration', sessionId: 's1', pagePath: '/home', durationSeconds: 999999 })
  );
  assert.equal(tooLong.status, 400);
  const negative = await handler.POST(
    postRequest({ type: 'duration', sessionId: 's1', pagePath: '/home', durationSeconds: -1 })
  );
  assert.equal(negative.status, 400);
});

test('a custom event name gets normalized before being stored', async () => {
  const { handler, client } = makeHandler({});
  const res = await handler.POST(postRequest({ type: 'event', sessionId: 's1', name: 'Sign Up!!' }));
  assert.equal(res.status, 200);
  assert.equal(client.inserts[0].table, 'analytics_custom_events');
  assert.equal(client.inserts[0].payload.event_name, 'sign.up');
});

test('replay is rejected with 403 when the handler was not configured with replay: true', async () => {
  const { handler, client } = makeHandler({ replay: false });
  const res = await handler.POST(
    postRequest({ type: 'replay', sessionId: 's1', seq: 0, events: [{ type: 1 }] })
  );
  assert.equal(res.status, 403);
  assert.equal(client.inserts.length, 0);
});

test('replay succeeds and is stored when enabled', async () => {
  const { handler, client } = makeHandler({ replay: true });
  const res = await handler.POST(
    postRequest({ type: 'replay', sessionId: 's1', seq: 0, events: [{ type: 1 }] })
  );
  assert.equal(res.status, 200);
  assert.equal(client.inserts[0].table, 'analytics_replay_chunks');
});

test('heatmap is rejected with 403 when the handler was not configured with heatmaps: true', async () => {
  const { handler, client } = makeHandler({ heatmaps: false });
  const res = await handler.POST(
    postRequest({ type: 'heatmap', sessionId: 's1', points: [{ eventType: 'click', pagePath: '/home', xPct: 50, yPct: 50 }] })
  );
  assert.equal(res.status, 403);
  assert.equal(client.inserts.length, 0);
});

test('heatmap points get clamped to valid ranges when stored', async () => {
  const { handler, client } = makeHandler({ heatmaps: true });
  const res = await handler.POST(
    postRequest({
      type: 'heatmap',
      sessionId: 's1',
      points: [{ eventType: 'click', pagePath: '/home', xPct: 150, yPct: -20 }],
    })
  );
  assert.equal(res.status, 200);
  const row = client.inserts[0].payload[0];
  assert.equal(row.x_pct, 100);
  assert.equal(row.y_pct, 0);
});

test('an unknown event type is rejected with 400', async () => {
  const { handler } = makeHandler({});
  const res = await handler.POST(postRequest({ type: 'bogus', sessionId: 's1' }));
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, 'Unknown event type');
});

test('a database error on insert surfaces as a 500, not a crash', async () => {
  const { handler } = makeHandler({
    __fake: { insertError: () => ({ code: 'PGRST205', message: 'relation not found' }) },
  });
  const res = await handler.POST(postRequest({ type: 'pageview', sessionId: 's1', pagePath: '/home' }));
  assert.equal(res.status, 500);
  assert.equal((await res.json()).error, 'Failed to record pageview');
});
