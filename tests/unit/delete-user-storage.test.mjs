import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearUserStorage,
  clearUsersStorage,
  collectUserStoragePaths,
  removeStoragePaths,
} from '../../lib/b1b2/delete-user-storage.mjs';

function fakeStorage(initial) {
  const objects = new Set(initial);
  const client = {
    async list(prefix, { limit, offset = 0 }) {
      const names = new Map();
      for (const path of objects) {
        if (!path.startsWith(`${prefix}/`)) continue;
        const rest = path.slice(prefix.length + 1);
        const [name, ...parts] = rest.split('/');
        names.set(name, { name, id: parts.length ? null : name });
      }
      return { data: [...names.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(offset, offset + limit), error: null };
    },
    async remove(paths) { for (const path of paths) objects.delete(path); return { data: paths.map(name => ({ name })), error: null }; },
  };
  return { objects, storage: { from: () => client } };
}

test('removes nested and paginated user files without touching other users', async () => {
  const paths = Array.from({ length: 120 }, (_, i) => `user/${i}.wav`);
  const fake = fakeStorage([...paths, 'user/sub/one.wav', 'someone/recording.wav']);
  assert.equal(await clearUserStorage(fake.storage, 'speaking-recordings', 'user'), 121);
  assert.deepEqual([...fake.objects], ['someone/recording.wav']);
});

test('checks the claim after listing and before deleting a snapshot', async () => {
  const fake = fakeStorage(['user/old.wav', 'user/sub/old.webm']);
  await assert.rejects(clearUserStorage(fake.storage, 'speaking-recordings', 'user', {
    beforeDelete: async () => { throw new Error('expired'); },
  }), /expired/);
  assert.deepEqual([...fake.objects], ['user/old.wav', 'user/sub/old.webm']);
});

test('batch clearing lists each known owner prefix once and removes across owners in batches', async () => {
  const paths = [
    ...Array.from({ length: 120 }, (_, i) => `user-a/${i}.wav`),
    'user-a/sub/one.wav',
    'user-b/week-speaking/1/attempt/one.webm',
    'someone/recording.wav',
  ];
  const fake = fakeStorage(paths);
  const listedPrefixes = [];
  const baseFrom = fake.storage.from;
  fake.storage.from = (bucket) => {
    const client = baseFrom(bucket);
    return {
      ...client,
      list: async (prefix, options) => { listedPrefixes.push(prefix); return client.list(prefix, options); },
    };
  };
  assert.equal(await clearUsersStorage(fake.storage, 'speaking-recordings', ['user-a', 'user-b']), 122);
  assert.deepEqual([...fake.objects], ['someone/recording.wav']);
  // Owner prefixes plus nested folders, then a verify listing of the empty
  // owner prefixes. Never a bucket-wide scan.
  assert.equal(listedPrefixes.includes('someone'), false);
  assert.ok(listedPrefixes.includes('user-a/sub'));
  assert.ok(listedPrefixes.includes('user-b/week-speaking/1/attempt'));
  assert.ok(listedPrefixes.filter((prefix) => prefix === 'user-a').length >= 2);
  assert.ok(listedPrefixes.filter((prefix) => prefix === 'user-b').length >= 2);
});

test('list-based delete retries once then reports remaining count and prefixes', async () => {
  const fake = fakeStorage(['user-a/keep.wav', 'someone/recording.wav']);
  fake.storage.from = () => ({
    list: async (prefix, { limit, offset = 0 } = {}) => {
      const names = new Map();
      for (const path of fake.objects) {
        if (!path.startsWith(`${prefix}/`)) continue;
        const rest = path.slice(prefix.length + 1);
        const [name, ...parts] = rest.split('/');
        names.set(name, { name, id: parts.length ? null : name });
      }
      return { data: [...names.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(offset, offset + (limit ?? 1000)), error: null };
    },
    remove: async () => ({ data: [], error: null }),
  });
  await assert.rejects(
    clearUsersStorage(fake.storage, 'speaking-recordings', ['user-a']),
    /Storage deletion incomplete for speaking-recordings: 1 object\(s\) remain under prefix\(es\) user-a/,
  );
  assert.equal(fake.objects.has('user-a/keep.wav'), true);
});

test('removeStoragePaths deletes exact keys without listing', async () => {
  const fake = fakeStorage(['user-a/week-speaking/1/att/rec.webm', 'user-a/other.wav', 'someone/recording.wav']);
  const listed = [];
  const baseFrom = fake.storage.from;
  fake.storage.from = (bucket) => {
    const client = baseFrom(bucket);
    return {
      ...client,
      list: async (prefix, options) => { listed.push(prefix); return client.list(prefix, options); },
    };
  };
  assert.equal(await removeStoragePaths(fake.storage, 'speaking-recordings', ['user-a/week-speaking/1/att/rec.webm']), 1);
  assert.deepEqual([...fake.objects].sort(), ['someone/recording.wav', 'user-a/other.wav']);
  assert.deepEqual(listed, []);
});

test('recorded-path removal treats already-missing keys as cleaned', async () => {
  const fake = fakeStorage(['keep/file.wav']);
  const originalRemove = fake.storage.from('speaking-recordings').remove;
  fake.storage.from = () => ({
    list: async () => ({ data: [], error: null }),
    remove: async (paths) => {
      await originalRemove(paths);
      return { data: [], error: null };
    },
  });
  await assert.rejects(removeStoragePaths(fake.storage, 'speaking-recordings', ['gone/file.webm']), /Storage deletion incomplete/);
  assert.equal(await removeStoragePaths(fake.storage, 'speaking-recordings', ['gone/file.webm'], { missingOk: true }), 1);
});

test('fails closed on storage listing or deletion errors', async () => {
  const badList = { from: () => ({ list: async () => ({ error: new Error('list failed') }) }) };
  await assert.rejects(clearUserStorage(badList, 'bucket', 'user'), /list failed/);
  const badRemove = { from: () => ({ list: async () => ({ data: [{ id: 'id', name: 'a' }] }), remove: async () => ({ error: new Error('remove failed') }) }) };
  await assert.rejects(clearUserStorage(badRemove, 'bucket', 'user'), /remove failed/);
});

/**
 * A gateway that only answers the flat list-v2 known-prefix endpoint: one
 * page of full keys per owner prefix, cursor pagination, and an optional
 * injected failure so the unsupported-endpoint fallback can be exercised.
 */
function fakeStorageListV2(initial, { pageSize = 1000, failV2 = null, injectForeign = null } = {}) {
  const objects = new Set(initial);
  const v1ListCalls = [];
  const v2ListCalls = [];
  const client = {
    async listV2({ prefix, limit = 1000, cursor } = {}) {
      v2ListCalls.push({ prefix, cursor });
      if (failV2) return { data: null, error: failV2 };
      let owned = [...objects].filter((path) => path === prefix || path.startsWith(`${prefix}/`)).sort();
      if (injectForeign && prefix === 'user') owned = [...owned, injectForeign].sort();
      const start = cursor ? owned.indexOf(cursor) + 1 : 0;
      const size = Math.min(limit, pageSize);
      const page = owned.slice(start, start + size);
      const hasNext = start + size < owned.length;
      return {
        data: {
          objects: page.map((name) => ({ name, id: `id-${name}` })),
          folders: [],
          hasNext,
          nextCursor: hasNext ? page[page.length - 1] : undefined,
        },
        error: null,
      };
    },
    async list(prefix, { limit, offset = 0 } = {}) {
      v1ListCalls.push(prefix);
      const names = new Map();
      for (const path of objects) {
        if (!path.startsWith(`${prefix}/`)) continue;
        const rest = path.slice(prefix.length + 1);
        const [name, ...parts] = rest.split('/');
        names.set(name, { name, id: parts.length ? null : name });
      }
      return { data: [...names.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(offset, offset + limit), error: null };
    },
    async remove(paths) {
      for (const path of paths) objects.delete(path);
      return { data: paths.map((name) => ({ name })), error: null };
    },
  };
  return { objects, v1ListCalls, v2ListCalls, storage: { from: () => client } };
}

test('clears through flat list-v2 known-prefix pages and never calls the Storage search endpoint', async () => {
  const paths = Array.from({ length: 120 }, (_, i) => `user/${i}.wav`);
  const fake = fakeStorageListV2([...paths, 'user/sub/one.wav', 'someone/recording.wav'], { pageSize: 40 });
  assert.equal(await clearUsersStorage(fake.storage, 'speaking-recordings', ['user']), 121);
  assert.deepEqual([...fake.objects], ['someone/recording.wav']);
  // Every listing is a known owner prefix (pages plus the verify pass); the
  // recursive one-level endpoint (which executes storage.search server-side)
  // is never touched.
  assert.ok(fake.v2ListCalls.length >= 2, 'initial listing plus the verify listing');
  assert.ok(fake.v2ListCalls.every((call) => call.prefix === 'user'));
  assert.equal(fake.v1ListCalls.length, 0);
});

test('falls back to the recursive known-prefix listing when the gateway has no list-v2 endpoint', async () => {
  const fake = fakeStorageListV2(['user/old.wav', 'user/sub/old.webm', 'someone/recording.wav'], {
    failV2: { status: 404, message: 'Not Found' },
  });
  assert.equal(await clearUsersStorage(fake.storage, 'speaking-recordings', ['user']), 2);
  assert.deepEqual([...fake.objects], ['someone/recording.wav']);
  assert.equal(fake.v2ListCalls.length, 1, 'the failed probe is not repeated in this process');
  assert.ok(fake.v1ListCalls.includes('user'));
  assert.ok(fake.v1ListCalls.includes('user/sub'));
});

test('the beforeDelete fence follows the list-v2 snapshot', async () => {
  const fake = fakeStorageListV2(['user/old.wav', 'user/sub/old.webm']);
  await assert.rejects(clearUserStorage(fake.storage, 'speaking-recordings', 'user', {
    beforeDelete: async () => { throw new Error('expired'); },
  }), /expired/);
  assert.deepEqual([...fake.objects].sort(), ['user/old.wav', 'user/sub/old.webm']);
});

test('list-v2 results outside the requested owner prefix fail closed', async () => {
  const fake = fakeStorageListV2(['user/own.wav'], { injectForeign: 'user2/foreign.wav' });
  await assert.rejects(
    clearUserStorage(fake.storage, 'speaking-recordings', 'user'),
    /outside the requested owner prefix/,
  );
  assert.equal(fake.objects.has('user/own.wav'), true, 'nothing is deleted after a bad listing');
});

test('collectUserStoragePaths returns full keys from the flat known-prefix listing', async () => {
  const fake = fakeStorageListV2(['user/a.wav', 'user/sub/b.wav', 'someone/recording.wav']);
  assert.deepEqual(await collectUserStoragePaths(fake.storage, 'speaking-recordings', 'user'), ['user/a.wav', 'user/sub/b.wav']);
  assert.equal(fake.v1ListCalls.length, 0);
});
