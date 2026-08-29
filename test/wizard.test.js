const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { afterMigrateAction, runSchemaStep, runWizard } = require('../dist/cli/wizard');

function withProject(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lantern-wizard-test-'));
  const prevCwd = process.cwd();
  const prevEnv = { ...process.env };
  for (const k of Object.keys(process.env)) {
    if (k.includes('SUPABASE')) delete process.env[k];
  }
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'my-app', dependencies: { next: '^15' } })
  );
  fs.mkdirSync(path.join(dir, 'app'), { recursive: true });
  process.chdir(dir);
  return {
    dir,
    async run() {
      return fn(dir);
    },
    cleanup() {
      process.chdir(prevCwd);
      for (const k of Object.keys(process.env)) delete process.env[k];
      Object.assign(process.env, prevEnv);
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

test('runWizard prints help and does nothing when it cannot prompt and --yes was not passed', async () => {
  const ctx = withProject();
  const prevCi = process.env.CI;
  process.env.CI = '1';
  process.env.LANTERN_NO_BANNER = '1';
  try {
    let printed = false;
    const code = await runWizard({ positionals: [], flags: {} }, () => {
      printed = true;
    });
    assert.equal(code, 0);
    assert.equal(printed, true);
    // Nothing was scaffolded.
    assert.equal(fs.existsSync(path.join(ctx.dir, 'app', 'api', 'analytics', 'route.ts')), false);
  } finally {
    if (prevCi === undefined) delete process.env.CI;
    else process.env.CI = prevCi;
    delete process.env.LANTERN_NO_BANNER;
    ctx.cleanup();
  }
});

test('runWizard --yes without credentials scaffolds then exits 1', async () => {
  const ctx = withProject();
  const prevCi = process.env.CI;
  process.env.CI = '1';
  process.env.LANTERN_NO_BANNER = '1';
  try {
    const code = await runWizard(
      { positionals: [], flags: { yes: true, 'skip-install': true } },
      () => {
        throw new Error('printHelp should not be called in --yes mode');
      }
    );
    assert.equal(code, 1);
    // The scaffold step still ran before the credential gate stopped it.
    assert.equal(fs.existsSync(path.join(ctx.dir, 'app', 'api', 'analytics', 'route.ts')), true);
  } finally {
    if (prevCi === undefined) delete process.env.CI;
    else process.env.CI = prevCi;
    delete process.env.LANTERN_NO_BANNER;
    ctx.cleanup();
  }
});

test('afterMigrateAction fails on a non-zero migrate exit even if psql was available', () => {
  assert.equal(
    afterMigrateAction({ migrateCode: 1, appliedDirectly: true, nonInteractive: false }),
    'fail'
  );
  assert.equal(
    afterMigrateAction({ migrateCode: 1, appliedDirectly: false, nonInteractive: false }),
    'fail'
  );
});

test('afterMigrateAction confirms SQL only on the manual-guide path (exit 0, no psql)', () => {
  assert.equal(
    afterMigrateAction({ migrateCode: 0, appliedDirectly: false, nonInteractive: false }),
    'confirm-sql'
  );
  assert.equal(
    afterMigrateAction({ migrateCode: 0, appliedDirectly: true, nonInteractive: false }),
    'continue'
  );
  assert.equal(
    afterMigrateAction({ migrateCode: 0, appliedDirectly: false, nonInteractive: true }),
    'continue'
  );
});

test('runSchemaStep skips migrate when the project is already wired', async () => {
  let migrateCalls = 0;
  let waitCalls = 0;
  const code = await runSchemaStep(
    { wired: true, nonInteractive: true, appliedDirectly: false },
    {
      migrate: async () => {
        migrateCalls += 1;
        return 0;
      },
      confirmSqlApplied: async () => true,
      waitForTables: async () => {
        waitCalls += 1;
      },
    }
  );
  assert.equal(code, 0);
  assert.equal(migrateCalls, 0);
  assert.equal(waitCalls, 0);
});

test('runSchemaStep returns migrate exit code and does not wait or confirm on failure', async () => {
  let waitCalls = 0;
  let confirmCalls = 0;
  const code = await runSchemaStep(
    { wired: false, nonInteractive: false, appliedDirectly: true },
    {
      migrate: async () => 1,
      confirmSqlApplied: async () => {
        confirmCalls += 1;
        return true;
      },
      waitForTables: async () => {
        waitCalls += 1;
      },
    }
  );
  assert.equal(code, 1);
  assert.equal(confirmCalls, 0);
  assert.equal(waitCalls, 0);
});

test('runSchemaStep confirms SQL after a successful manual migrate, then waits', async () => {
  let migrateCalls = 0;
  let confirmCalls = 0;
  let waitCalls = 0;
  const code = await runSchemaStep(
    { wired: false, nonInteractive: false, appliedDirectly: false },
    {
      migrate: async () => {
        migrateCalls += 1;
        return 0;
      },
      confirmSqlApplied: async () => {
        confirmCalls += 1;
        return confirmCalls >= 2;
      },
      waitForTables: async () => {
        waitCalls += 1;
      },
    }
  );
  assert.equal(code, 0);
  assert.equal(migrateCalls, 1);
  assert.equal(confirmCalls, 2);
  assert.equal(waitCalls, 1);
});
