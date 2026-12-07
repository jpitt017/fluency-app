import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  assertDeletionCoverage,
  learnerDataTables,
  primeLearnerTablesCache,
  USER_TABLES,
} from '../../scripts/lib/test-user.mjs';

/**
 * The pool used to call verify_delete_my_learning_data_coverage() on every
 * acquire (1,762 calls, up to 5 s each on the shared E2E project). CI primes
 * the cache once at seed time and every later acquire reads the file.
 */

function fakeAdmin({ covered = true, missing = [], rpcError = null } = {}) {
  let calls = 0;
  return {
    get rpcCalls() { return calls; },
    async rpc(name) {
      calls += 1;
      assert.equal(name, 'verify_delete_my_learning_data_coverage');
      if (rpcError) return { data: null, error: { message: rpcError } };
      return { data: { covered, missing_tables: missing }, error: null };
    },
  };
}

async function withCachePath(fn) {
  const dir = await mkdtemp(path.join(tmpdir(), 'e2e-tables-cache-'));
  const cachePath = path.join(dir, 'learner-tables.json');
  try {
    await fn(cachePath, path.join(dir, 'nested'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('one prime per run serves every later acquire without another RPC call', async () => {
  await withCachePath(async (cachePath) => {
    const env = { E2E_LEARNER_TABLES_CACHE: cachePath };
    const admin = fakeAdmin({ missing: ['brand_new_table'] });

    const primed = await primeLearnerTablesCache(admin, { env });
    assert.equal(admin.rpcCalls, 1);
    assert.ok(primed.includes('brand_new_table'));
    assert.equal(primed.length, USER_TABLES.length + 1);

    const cached = JSON.parse(await readFile(cachePath, 'utf8'));
    assert.equal(cached.covered, true);
    assert.deepEqual(cached.tables, primed);

    // Every later path reads the file: no further RPC calls, and the
    // newly added table is still wiped (the cache carries it).
    assert.deepEqual(await learnerDataTables(admin, USER_TABLES, { env }), primed);
    await assertDeletionCoverage(admin, { env });
    assert.equal(admin.rpcCalls, 1, 'the coverage RPC ran exactly once for this run');
  });
});

test('a coverage failure fails the prime and is never cached', async () => {
  await withCachePath(async (cachePath) => {
    const env = { E2E_LEARNER_TABLES_CACHE: cachePath };
    const admin = fakeAdmin({ covered: false, missing: ['uncovered_table'] });
    await assert.rejects(
      primeLearnerTablesCache(admin, { env }),
      /missing user_id tables: \["uncovered_table"\]/,
    );
    await assert.rejects(readFile(cachePath, 'utf8'));
    // The later callers keep the original fail-closed behaviour.
    await assert.rejects(assertDeletionCoverage(admin, { env }), /missing user_id tables/);
    assert.equal(admin.rpcCalls, 2);
  });
});

test('without a cache path every call still hits the RPC, exactly as before', async () => {
  const env = {};
  const admin = fakeAdmin();
  await learnerDataTables(admin, USER_TABLES, { env });
  await learnerDataTables(admin, USER_TABLES, { env });
  await assertDeletionCoverage(admin, { env });
  assert.equal(admin.rpcCalls, 3);
});

test('a corrupt or partial cache file is ignored and re-primed from the RPC', async () => {
  await withCachePath(async (cachePath) => {
    const env = { E2E_LEARNER_TABLES_CACHE: cachePath };
    await writeFile(cachePath, '{not json');
    const admin = fakeAdmin();
    assert.deepEqual(await learnerDataTables(admin, USER_TABLES, { env }), [...USER_TABLES]);
    assert.equal(admin.rpcCalls, 1, 'the RPC re-ran because the cache was unusable');

    await writeFile(cachePath, JSON.stringify({ covered: false, tables: ['x'] }));
    assert.deepEqual(await learnerDataTables(admin, USER_TABLES, { env }), [...USER_TABLES]);
    assert.equal(admin.rpcCalls, 2, 'a covered=false cache entry is never trusted');

    await writeFile(cachePath, JSON.stringify({ covered: true, tables: [] }));
    assert.deepEqual(await learnerDataTables(admin, USER_TABLES, { env }), [...USER_TABLES]);
    assert.equal(admin.rpcCalls, 3, 'an empty table list is never trusted');
  });
});

test('an RPC outage keeps the original soft-fallback for resets but not for the prime', async () => {
  await withCachePath(async (cachePath) => {
    const env = { E2E_LEARNER_TABLES_CACHE: cachePath };
    const broken = fakeAdmin({ rpcError: 'gateway timeout' });
    assert.deepEqual(await learnerDataTables(broken, USER_TABLES, { env }), [...USER_TABLES]);
    await assert.rejects(primeLearnerTablesCache(broken, { env }), /gateway timeout/);
    await assert.rejects(assertDeletionCoverage(broken, { env }), /gateway timeout/);
  });
});

test('the prime writes through a nested cache directory atomically', async () => {
  await withCachePath(async (_cachePath, nestedPath) => {
    const cachePath = path.join(nestedPath, 'deep', 'tables.json');
    const env = { E2E_LEARNER_TABLES_CACHE: cachePath };
    await primeLearnerTablesCache(fakeAdmin(), { env });
    const cached = JSON.parse(await readFile(cachePath, 'utf8'));
    assert.equal(cached.covered, true);
    assert.deepEqual(cached.tables, [...USER_TABLES]);
  });
});
