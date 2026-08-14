const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  CORE_TABLES,
  REPLAY_TABLE,
  HEATMAP_TABLE,
  ALL_TABLES,
  ANON_READABLE_TABLES,
  requiredTables,
  probeTable,
} = require('../dist/cli/schema-verify');

test('requiredTables always includes the core tables', () => {
  assert.deepEqual(requiredTables({}), CORE_TABLES);
});

test('requiredTables adds the replay table only when replay is enabled', () => {
  assert.deepEqual(requiredTables({ replay: true }), [...CORE_TABLES, REPLAY_TABLE]);
});

test('requiredTables adds the heatmap table only when heatmaps is enabled', () => {
  assert.deepEqual(requiredTables({ heatmaps: true }), [...CORE_TABLES, HEATMAP_TABLE]);
});

test('requiredTables with both flags matches ALL_TABLES', () => {
  assert.deepEqual(requiredTables({ replay: true, heatmaps: true }), ALL_TABLES);
});

test('ANON_READABLE_TABLES deliberately excludes the replay table', () => {
  assert.equal(ANON_READABLE_TABLES.includes(REPLAY_TABLE), false);
  for (const table of CORE_TABLES) assert.equal(ANON_READABLE_TABLES.includes(table), true);
  assert.equal(ANON_READABLE_TABLES.includes(HEATMAP_TABLE), true);
});

/** A minimal fake matching only the `.from(table).select(cols, opts)` shape
 *  probeTable actually calls. `responses` is consumed one per call; the last
 *  entry repeats once exhausted. */
function makeFakeClient(responses) {
  let callCount = 0;
  return {
    getCallCount: () => callCount,
    from() {
      return {
        select() {
          const response = responses[Math.min(callCount, responses.length - 1)];
          callCount++;
          return Promise.resolve(response);
        },
      };
    },
  };
}

test('probeTable succeeds immediately with no retry when there is no error', async () => {
  const client = makeFakeClient([{ data: [], error: null }]);
  const result = await probeTable(client, 'analytics_visits');
  assert.deepEqual(result, { table: 'analytics_visits', ok: true });
  assert.equal(client.getCallCount(), 1);
});

test('probeTable does not retry a non-PGRST205 error', async () => {
  const client = makeFakeClient([{ data: null, error: { code: '42501', message: 'permission denied' } }]);
  const result = await probeTable(client, 'analytics_sessions');
  assert.equal(result.ok, false);
  assert.equal(result.code, '42501');
  assert.equal(result.message, 'permission denied');
  assert.equal(client.getCallCount(), 1);
});

test('probeTable retries on PGRST205 and succeeds once the schema cache catches up', async () => {
  const client = makeFakeClient([
    { data: null, error: { code: 'PGRST205', message: 'not found' } },
    { data: null, error: { code: 'PGRST205', message: 'not found' } },
    { data: [], error: null },
  ]);
  const result = await probeTable(client, 'analytics_heatmap_events', { retries: 2, delayMs: 5 });
  assert.deepEqual(result, { table: 'analytics_heatmap_events', ok: true });
  assert.equal(client.getCallCount(), 3);
});

test('probeTable gives up after exhausting its retry budget', async () => {
  const client = makeFakeClient([{ data: null, error: { code: 'PGRST205', message: 'still missing' } }]);
  const result = await probeTable(client, 'analytics_custom_events', { retries: 1, delayMs: 5 });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'PGRST205');
  // 1 initial attempt + 1 retry = 2 calls total.
  assert.equal(client.getCallCount(), 2);
});
