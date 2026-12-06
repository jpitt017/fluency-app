import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearUserStorage, clearUsersStorage, removeStoragePaths } from '../../lib/b1b2/delete-user-storage.mjs';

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
