// Real-infrastructure verification of sql/schema.sql: spins up Postgres +
// two PostgREST instances via Docker, applies the actual schema file, and
// automates the three things that were verified manually (by hand, via
// Docker + curl) while building the schema this session:
//   1. upsert_analytics_session is atomic under concurrency (no lost updates,
//      no unique-constraint races).
//   2. PostgREST's order+limit-on-UPDATE actually bounds the duration update
//      to a single row (the mechanism server.ts relies on).
//   3. The anon (read-only dashboard) grant is scoped exactly as intended:
//      granted columns readable, ip_address/user_id blocked, replay chunks
//      fully inaccessible.
//
// Opt-in (`npm run test:schema`) rather than part of the default `npm test`:
// Docker adds real seconds per run and not every contributor has it. Skips
// gracefully (not a failure) when Docker isn't available.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execSync, execFile } = require('node:child_process');
const util = require('node:util');
const path = require('node:path');
const execFileAsync = util.promisify(execFile);

const NETWORK = 'lantern-test-schema-net';
const PG_CONTAINER = 'lantern-test-schema-pg';
const PGREST_SERVICE_CONTAINER = 'lantern-test-schema-postgrest-service';
const PGREST_ANON_CONTAINER = 'lantern-test-schema-postgrest-anon';
const PG_PORT = 15433;
const PGREST_SERVICE_PORT = 13010; // PGRST_DB_ANON_ROLE=service_role — mimics the real handler's key
const PGREST_ANON_PORT = 13011; // PGRST_DB_ANON_ROLE=anon — the read-only dashboard key
const SCHEMA_PATH = path.join(__dirname, '..', '..', 'sql', 'schema.sql');

function sh(cmd) {
  return execSync(cmd, { stdio: ['ignore', 'pipe', 'pipe'] }).toString();
}

function dockerAvailable() {
  try {
    execSync('docker info', { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

async function psql(sql) {
  // -q suppresses command-tag feedback (e.g. "SET"/"RESET") that -t -A alone
  // does not, which otherwise pollutes output from multi-statement -c calls.
  const { stdout } = await execFileAsync(
    'psql',
    ['-h', '127.0.0.1', '-p', String(PG_PORT), '-U', 'postgres', '-d', 'postgres', '-q', '-t', '-A', '-c', sql],
    { env: { ...process.env, PGPASSWORD: 'test' } }
  );
  return stdout.trim();
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(label, checkFn, { attempts = 30, delayMs = 1000 } = {}) {
  for (let i = 0; i < attempts; i++) {
    try {
      if (await checkFn()) return;
    } catch {
      // not ready yet
    }
    await sleep(delayMs);
  }
  throw new Error(`${label} did not become ready in time`);
}

async function fetchJson(url, opts) {
  const res = await fetch(url, opts);
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

const HAS_DOCKER = dockerAvailable();

if (!HAS_DOCKER) {
  test('schema/RLS/grant verification (skipped — Docker is not available)', { skip: true }, () => {});
} else {
  before(async () => {
    sh(`docker rm -f ${PG_CONTAINER} ${PGREST_SERVICE_CONTAINER} ${PGREST_ANON_CONTAINER} >/dev/null 2>&1 || true`);
    sh(`docker network rm ${NETWORK} >/dev/null 2>&1 || true`);
    sh(`docker network create ${NETWORK}`);
    sh(
      `docker run -d --name ${PG_CONTAINER} --network ${NETWORK} -e POSTGRES_PASSWORD=test -p ${PG_PORT}:5432 postgres:16-alpine`
    );

    await waitFor('postgres', async () => {
      await psql('select 1');
      return true;
    });

    await psql('CREATE EXTENSION IF NOT EXISTS pgcrypto;');
    await psql('CREATE ROLE service_role BYPASSRLS;');
    await psql('CREATE ROLE anon;');

    await execFileAsync('psql', [
      '-h', '127.0.0.1', '-p', String(PG_PORT), '-U', 'postgres', '-d', 'postgres',
      '-v', 'ON_ERROR_STOP=1', '-f', SCHEMA_PATH,
    ], { env: { ...process.env, PGPASSWORD: 'test' } });

    sh(
      `docker run -d --name ${PGREST_SERVICE_CONTAINER} --network ${NETWORK} ` +
        `-e PGRST_DB_URI="postgres://postgres:test@${PG_CONTAINER}:5432/postgres" ` +
        `-e PGRST_DB_SCHEMAS="public" -e PGRST_DB_ANON_ROLE="service_role" ` +
        `-p ${PGREST_SERVICE_PORT}:3000 postgrest/postgrest:v12.2.3`
    );
    sh(
      `docker run -d --name ${PGREST_ANON_CONTAINER} --network ${NETWORK} ` +
        `-e PGRST_DB_URI="postgres://postgres:test@${PG_CONTAINER}:5432/postgres" ` +
        `-e PGRST_DB_SCHEMAS="public" -e PGRST_DB_ANON_ROLE="anon" ` +
        `-p ${PGREST_ANON_PORT}:3000 postgrest/postgrest:v12.2.3`
    );

    await waitFor('postgrest (service_role)', async () => {
      const res = await fetch(`http://127.0.0.1:${PGREST_SERVICE_PORT}/`);
      return res.status === 200;
    });
    await waitFor('postgrest (anon)', async () => {
      const res = await fetch(`http://127.0.0.1:${PGREST_ANON_PORT}/`);
      return res.status === 200;
    });
  }, { timeout: 120_000 });

  after(() => {
    sh(`docker rm -f ${PG_CONTAINER} ${PGREST_SERVICE_CONTAINER} ${PGREST_ANON_CONTAINER} >/dev/null 2>&1 || true`);
    sh(`docker network rm ${NETWORK} >/dev/null 2>&1 || true`);
  });

  test('upsert_analytics_session is atomic under concurrent pageviews', async () => {
    await Promise.all(
      Array.from({ length: 10 }, () =>
        psql(
          `SELECT upsert_analytics_session('race-session', 'pageview', NULL, 'ua', 'ref', 'mobile', 'Chrome', 'Android', 390, 844, 'US', 'CA', 'SF', 37.77, -122.41, '1.2.3.4');`
        )
      )
    );
    const pageViews = await psql(`SELECT page_views FROM analytics_sessions WHERE session_id = 'race-session';`);
    assert.equal(pageViews, '10');
  });

  test('upsert_analytics_session accumulates duration and never overwrites already-known fields', async () => {
    await psql(
      `SELECT upsert_analytics_session('race-session', 'duration', 5, NULL, NULL, 'desktop', 'Firefox', 'Windows', 1920, 1080, 'FR', NULL, NULL, NULL, NULL, NULL);`
    );
    await Promise.all(
      Array.from({ length: 5 }, () =>
        psql(
          `SELECT upsert_analytics_session('race-session', 'duration', 3, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL);`
        )
      )
    );
    const row = await psql(
      `SELECT total_duration || ',' || device_type || ',' || browser || ',' || country FROM analytics_sessions WHERE session_id = 'race-session';`
    );
    // 5 + (5 x 3) = 20; device/browser/country must still be the ORIGINAL
    // values (mobile/Chrome/US), never overwritten by the later duration calls.
    assert.equal(row, '20,mobile,Chrome,US');
  });

  test('PostgREST bounds the duration UPDATE to a single row via order+limit', async () => {
    await psql(
      `INSERT INTO analytics_visits (project, session_id, page_path, started_at) VALUES ('t','revisit-session','/home', NOW() - INTERVAL '10 minutes');`
    );
    await psql(
      `INSERT INTO analytics_visits (project, session_id, page_path, started_at) VALUES ('t','revisit-session','/home', NOW());`
    );

    const url =
      `http://127.0.0.1:${PGREST_SERVICE_PORT}/analytics_visits` +
      `?session_id=eq.revisit-session&page_path=eq.%2Fhome&order=started_at.desc,id.desc&limit=1`;
    const { status } = await fetchJson(url, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify({ duration_seconds: 999 }),
    });
    assert.equal(status, 200);

    const durations = await psql(
      `SELECT string_agg(COALESCE(duration_seconds::text, 'null'), ',' ORDER BY started_at ASC) FROM analytics_visits WHERE session_id = 'revisit-session';`
    );
    // Only the more recent row should have been updated — the older one stays null.
    assert.equal(durations, 'null,999');
  });

  test('the read-only (anon) key can read granted columns on the safe tables', async () => {
    const { status, body } = await fetchJson(
      `http://127.0.0.1:${PGREST_ANON_PORT}/analytics_sessions?select=device_type,browser,country&session_id=eq.race-session`
    );
    assert.equal(status, 200);
    assert.equal(body[0].country, 'US');
  });

  test('the read-only (anon) key cannot read ip_address or user_id even if explicitly requested', async () => {
    const sessions = await fetchJson(`http://127.0.0.1:${PGREST_ANON_PORT}/analytics_sessions?select=device_type,ip_address`);
    assert.equal(sessions.status, 401);
    assert.equal(sessions.body.code, '42501');

    await psql(`INSERT INTO analytics_visits (project, session_id, page_path, user_id) VALUES ('t','uid-session','/home','secret-user');`);
    const visits = await fetchJson(`http://127.0.0.1:${PGREST_ANON_PORT}/analytics_visits?select=page_path,user_id`);
    assert.equal(visits.status, 401);
    assert.equal(visits.body.code, '42501');
  });

  test('the read-only (anon) key cannot reach analytics_replay_chunks at all', async () => {
    const { status, body } = await fetchJson(`http://127.0.0.1:${PGREST_ANON_PORT}/analytics_replay_chunks?select=*`);
    assert.equal(status, 401);
    assert.equal(body.code, '42501');
  });

  test('service_role (BYPASSRLS, matching real Supabase) still sees everything, unaffected by the anon grant', async () => {
    const row = await psql(
      `SET ROLE service_role; SELECT ip_address FROM analytics_sessions WHERE session_id = 'race-session'; RESET ROLE;`
    );
    assert.equal(row, '1.2.3.4');
  });
}
