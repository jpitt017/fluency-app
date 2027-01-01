import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PROBE_OBJECTS,
  TRIAL_PREFIX,
  assertDeletableKeys,
  assertCourseWeek,
  assertProbeObject,
  assertNotReleased,
  assertTrialObjectKey,
  assertTrialTrackKey,
  assertWrittenWeek,
  isConfirmed,
  isTrialFileName,
  trialObjectKeys,
  assertCleanedKey,
  assertReviewKey,
  assertSayItKey,
  assertSpeakingTrackKey,
  assertVocabKey,
  speakingObjectKeys,
  trialFolder,
} from '../../scripts/lib/course-audio/delete-guard.mjs';
import { publishReleasedTrial } from '../../scripts/lib/course-audio/listening-trial.mjs';
import { planTrialDeletion, runTrialDeletion } from '../../scripts/lib/course-audio/delete-plan.mjs';
import { deleteProbeObjects, deleteReleasedFiles, deleteReleasedSpeakingFiles, publishToPublicBucket, uploadToBucket } from '../../scripts/lib/course-audio/publish.mjs';

const workflow = readFileSync(new URL('../../.github/workflows/course-audio.yml', import.meta.url), 'utf8');
const cli = readFileSync(new URL('../../scripts/generate-course-audio.mjs', import.meta.url), 'utf8');

/**
 * Fake Supabase: storage with removable objects, and approval rows. Records every
 * call so the tests can prove mutation never happened.
 */
function fakeSupabase(rows = {}, files = {}) {
  const objects = new Map(Object.entries(files));
  const calls = { remove: [], list: [], select: [], update: [], buckets: [] };
  return {
    objects,
    calls,
    rows,
    client: {
      storage: {
        from(bucket) {
          calls.buckets.push(bucket);
          assert.ok(
            ['course-audio', 'course-audio-review'].includes(bucket),
            `only the pipeline's two buckets are touched, not ${bucket}`,
          );
          // Objects are held in one map, so a test can seed a public copy too.
          return {
            async remove(keys) {
              calls.remove.push([...keys]);
              const removed = keys.filter((key) => objects.has(key));
              removed.forEach((key) => objects.delete(key));
              return { data: removed.map((name) => ({ name })), error: null };
            },
            async list(prefix) {
              calls.list.push(prefix);
              return {
                data: [...objects.keys()]
                  .filter((key) => key.startsWith(`${prefix}/`))
                  .map((key) => ({ name: key.slice(prefix.length + 1) })),
                error: null,
              };
            },
          };
        },
      },
      from(table) {
        assert.equal(table, 'listening_audio_trials');
        return {
          select(fields) {
            calls.select.push(fields);
            return {
              eq(column, value) {
                assert.equal(column, 'week');
                return {
                  async maybeSingle() {
                    return { data: rows[value] ?? null, error: null };
                  },
                };
              },
            };
          },
          update(values) {
            calls.update.push(values);
            return { eq: async (column, value) => (calls.update.push({ [column]: value }), { error: null }) };
          },
        };
      },
    },
  };
}

const seed = (week) => Object.fromEntries(trialObjectKeys(week).map((key) => [key, 'bytes']));

// ---------------------------------------------------------------- paths (1)

test('object keys are confined to the week folders and reject traversal', () => {
  assert.equal(TRIAL_PREFIX, 'weeks-01-04/ai-trial/');
  assert.deepEqual(trialObjectKeys(2), [
    'weeks-01-04/ai-trial/week-2-listening.mp3',
    'weeks-01-04/ai-trial/week-2-listening.vtt',
  ]);

  const refused = [
    'weeks-01-04/ai-trial/../../other/week-1-listening.mp3',
    'weeks-01-04/ai-trial/week-1-listening.mp3/../../../x',
    'weeks-01-04/ai-trial/..',
    '../../speaking-recordings/user-1/recording.webm',
    'speaking-recordings/user-1/recording.webm',
    'week-1-listening.mp3',
    '/weeks-01-04/ai-trial/week-1-listening.mp3',
    'weeks-01-04/ai-trial/nested/week-1-listening.mp3',
    'weeks-01-04/ai-trial//week-1-listening.mp3',
    'weeks-01-04/ai-trial/week%2e%2e%2fsecret.mp3',
    'weeks-01-04/ai-trial/week-1-listening.mp3\0.png',
    'weeks-01-04\\ai-trial\\week-1-listening.mp3',
    'weeks-01-04/ai-trial/',
    '',
  ];
  for (const key of refused) {
    assert.throws(() => assertTrialObjectKey(key), /Refusing/, `should refuse ${JSON.stringify(key)}`);
  }
  for (const key of trialObjectKeys(1).concat(trialObjectKeys(4))) {
    assert.equal(assertTrialObjectKey(key), key);
  }
  // Well-formed names that are not one of the eight trial track files are also refused.
  for (const key of [
    'weeks-01-04/ai-trial/week-1-listening.wav',
    'weeks-01-04/ai-trial/week-5-listening.mp3',
    'weeks-01-04/ai-trial/notes.txt',
    'weeks-01-04/ai-trial/week-1-listening.mp3.bak',
  ]) {
    assert.throws(() => assertTrialTrackKey(key), /Refusing/, `should refuse ${key}`);
  }
  for (const key of trialObjectKeys(1).concat(trialObjectKeys(4))) {
    assert.equal(assertTrialTrackKey(key), key);
  }

  assert.throws(() => assertDeletableKeys([]), /Refusing to delete nothing/);
  assert.throws(() => assertDeletableKeys(['weeks-01-04/ai-trial/../../x']), /Refusing/);
  assert.deepEqual(assertDeletableKeys(trialObjectKeys(3)), trialObjectKeys(3));
});

test('a review key is a track, a voice check, or a per-speaker sample — nothing else', () => {
  for (const key of [
    'weeks-01-04/ai-trial/week-3-listening.mp3',
    'weeks-01-04/ai-trial/week-3-listening.vtt',
    'weeks-01-04/ai-trial/voice-check-Marta.mp3',
    'weeks-01-04/ai-trial/week-3-sample-Dan.mp3',
    'weeks-01-04/ai-trial/week-3-sample-Marta.mp3',
    'weeks-01-04/ai-trial/speaking-week-1-model.mp3',
    'weeks-01-04/ai-trial/speaking-week-4-shadowing-3.mp3',
  ]) {
    assert.equal(assertReviewKey(key), key);
  }
  for (const key of [
    'weeks-01-04/ai-trial/week-3-sample-Dan.wav',
    'weeks-01-04/ai-trial/week-5-sample-Dan.mp3',
    'weeks-01-04/ai-trial/week-3-sample-Dan.mp3.bak',
    'weeks-01-04/ai-trial/sample-Dan.mp3',
    'weeks-01-04/ai-trial/voice-check-Marta.wav',
    'weeks-01-04/ai-trial/speaking-week-5-model.mp3',
    'weeks-01-04/ai-trial/speaking-week-1-shadowing-4.mp3',
    'weeks-01-04/ai-trial/notes.txt',
  ]) {
    assert.throws(() => assertReviewKey(key), /Refusing/, `should refuse ${key}`);
  }
  // A sample is audition material, so it can never be uploaded to the live bucket.
  assert.throws(
    () => assertReviewKey('weeks-01-04/ai-trial/week-3-sample-Dan.mp3', 'course-audio'),
    /Refusing/,
  );
  assert.equal(
    assertSpeakingTrackKey('weeks-01-04/ai-trial/speaking-week-2-shadowing-1.mp3', 'course-audio'),
    'weeks-01-04/ai-trial/speaking-week-2-shadowing-1.mp3',
  );
  assert.throws(
    () => assertSpeakingTrackKey('weeks-01-04/ai-trial/speaking-week-2-shadowing-4.mp3', 'course-audio'),
    /Refusing/,
  );
  assert.throws(
    () => assertSpeakingTrackKey('weeks-01-04/ai-trial/speaking-week-2-model.mp3', 'other-bucket'),
    /Refusing/,
  );
  assert.throws(
    () => assertReviewKey('weeks-01-04/ai-trial/speaking-week-2-model.mp3', 'course-audio'),
    /Refusing/,
  );
});

test('the probe objects are named exactly, in the bucket each one is in', () => {
  assert.deepEqual(PROBE_OBJECTS, [
    { bucket: 'course-audio-review', key: 'weeks-01-04/ai-trial/probe-big.mp3' },
    { bucket: 'course-audio-review', key: 'weeks-01-04/ai-trial/probe-course-audio-review.txt' },
    { bucket: 'course-audio', key: 'weeks-01-04/ai-trial/probe-course-audio.txt' },
  ]);
  // Only those three pairs are accepted; a probe name in the wrong bucket is not.
  assert.deepEqual(
    assertProbeObject('course-audio', 'weeks-01-04/ai-trial/probe-course-audio.txt'),
    PROBE_OBJECTS[2],
  );
  for (const [bucket, key] of [
    ['course-audio', 'weeks-01-04/ai-trial/probe-big.mp3'],
    ['course-audio-review', 'weeks-01-04/ai-trial/week-1-listening.mp3'],
    ['course-audio-review', 'weeks-01-04/ai-trial/probe-big.wav'],
    ['course-audio-review', 'weeks-01-04/ai-trial/../../probe-big.mp3'],
  ]) {
    assert.throws(() => assertProbeObject(bucket, key), /Refusing/, `should refuse ${bucket}/${key}`);
  }
});

test('a probe delete goes through the Storage API, one exact key at a time', async () => {
  const removed = [];
  const listed = [];
  const files = new Map(PROBE_OBJECTS.map((entry) => [`${entry.bucket}/${entry.key}`, entry]));
  // The public text file is already gone: the delete reports it, deletes nothing.
  files.delete('course-audio/weeks-01-04/ai-trial/probe-course-audio.txt');
  const client = {
    storage: {
      from(bucket) {
        return {
          async list(folder) {
            listed.push({ bucket, folder });
            return {
              data: PROBE_OBJECTS.filter(
                (entry) => entry.bucket === bucket && entry.key.startsWith(`${folder}/`) && files.has(`${entry.bucket}/${entry.key}`),
              ).map((entry) => ({ name: entry.key.split('/').pop() })),
              error: null,
            };
          },
          async remove(keys) {
            removed.push({ bucket, keys });
            return { data: keys.filter((key) => files.delete(`${bucket}/${key}`)).map((key) => ({ name: key })), error: null };
          },
        };
      },
    },
  };
  const lines = [];
  const result = await deleteProbeObjects(client, (message) => lines.push(message));
  assert.equal(result.checked, 3);
  assert.deepEqual(
    result.removed.map((entry) => `${entry.bucket}/${entry.key}`),
    ['course-audio-review/weeks-01-04/ai-trial/probe-big.mp3', 'course-audio-review/weeks-01-04/ai-trial/probe-course-audio-review.txt'],
  );
  assert.deepEqual(
    result.missing.map((entry) => entry.key),
    ['weeks-01-04/ai-trial/probe-course-audio.txt'],
  );
  assert.deepEqual(
    removed.map((item) => `${item.bucket}:${item.keys[0]}`),
    [
      'course-audio-review:weeks-01-04/ai-trial/probe-big.mp3',
      'course-audio-review:weeks-01-04/ai-trial/probe-course-audio-review.txt',
    ],
    'an object that is already gone is never sent to remove()',
  );
  assert.ok(lines.some((line) => line.includes('already gone')));
  assert.equal(files.size, 0, 'nothing is left');
});

test('a probe delete that Storage does not confirm is an error', async () => {
  const client = {
    storage: {
      from: () => ({
        async list() {
          return { data: [{ name: 'probe-big.mp3' }], error: null };
        },
        async remove() {
          return { data: [], error: null };
        },
      }),
    },
  };
  await assert.rejects(() => deleteProbeObjects(client), /Storage did not delete/);
});

test('a week must be a whole number from 1 to 32, so it cannot smuggle a path', () => {
  for (const kind of ['listening', 'speaking']) for (const good of [1, 2, 3, 4, 5]) assert.equal(assertWrittenWeek(good, kind), good);
  for (const good of [1, 4, 5, 32]) assert.equal(assertCourseWeek(good), good);
  // Release and revoke take only a week that has its text.
  for (const later of [6, 32]) assert.throws(() => assertWrittenWeek(later, 'listening'), /it has no listening text yet/);
  const bad = [
    0,
    33,
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    '1',
    '../x',
    '../../speaking-recordings/x',
    '1/../../x',
    '1e3',
    null,
    undefined,
  ];
  for (const week of bad) {
    assert.throws(() => assertWrittenWeek(week, 'listening'), /Refusing week/, `should refuse ${String(week)}`);
    assert.throws(() => assertCourseWeek(week), /Refusing week/, `should refuse ${String(week)}`);
    assert.throws(() => trialObjectKeys(week), /Refusing week/, `trialObjectKeys should refuse ${String(week)}`);
  }
});

test('storage listing names are filtered, so a weird name cannot steer a later call', () => {
  assert.equal(isTrialFileName('week-1-listening.mp3'), true);
  for (const name of ['../week-1-listening.mp3', 'nested/week-1-listening.mp3', '', '.hidden', 'week 1.mp3']) {
    assert.equal(isTrialFileName(name), false, `should reject ${JSON.stringify(name)}`);
  }
});

// -------------------------------------------------------------- dry run (2)

test('only a literal true confirms a delete', () => {
  assert.equal(isConfirmed(true), true);
  assert.equal(isConfirmed('true'), true);
  for (const value of [false, 'false', 'TRUE', 'yes', 1, '1', '', null, undefined, {}]) {
    assert.equal(isConfirmed(value), false, `should not confirm ${JSON.stringify(value)}`);
  }
});

test('without confirmation the delete is a dry run: nothing is removed or updated', async () => {
  const fake = fakeSupabase({ 1: { week: 1, released: false } }, seed(1));

  for (const confirmed of [undefined, false, 'false', 'yes', 1]) {
    const result = await runTrialDeletion([1], fake.client, { confirmed });
    assert.equal(result.confirmed, false);
    assert.deepEqual(result.deleted, []);
    assert.match(result.previews.join('\n'), /Week 1: would delete 2 file\(s\)/);
  }
  assert.deepEqual(fake.calls.remove, [], 'storage.remove is never called');
  assert.deepEqual(fake.calls.update, [], 'the approval row is never updated');
  assert.equal(fake.objects.size, 2, 'the files are still in the bucket');
});

test('a dry run still reports released weeks as blocked', async () => {
  const fake = fakeSupabase({ 2: { week: 2, released: true } }, seed(2));
  const result = await runTrialDeletion([2], fake.client, { confirmed: false });
  assert.match(result.previews.join('\n'), /Week 2: BLOCKED - released for learners/);
  assert.deepEqual(fake.calls.remove, []);
});

// ------------------------------------------------------------------ released (3)

test('a released week is refused even when the delete is confirmed', async () => {
  const fake = fakeSupabase({ 1: { week: 1, released: true }, 2: { week: 2, released: false } }, {
    ...seed(1),
    ...seed(2),
  });

  await assert.rejects(
    () => runTrialDeletion([1, 2], fake.client, { confirmed: true }),
    /Refusing to delete released week\(s\) 1\b.*Revoke/,
  );
  assert.deepEqual(fake.calls.remove, [], 'nothing is deleted when one week in the batch is live');
  assert.deepEqual(fake.calls.update, [], 'no approval rows are touched');
  assert.equal(fake.objects.size, 4);
});

test('assertNotReleased is the last line of defence', () => {
  assert.equal(assertNotReleased(1, false), 1);
  assert.equal(assertNotReleased(1, undefined), 1);
  assert.equal(assertNotReleased(1, null), 1);
  assert.throws(() => assertNotReleased(1, true), /it is released for learners/);
});

// ----------------------------------------------------------------- the real run

test('a confirmed delete removes both files, clears the row and re-lists to prove it', async () => {
  const fake = fakeSupabase({ 1: { week: 1, released: false } }, { ...seed(1), ...seed(2) });

  const result = await runTrialDeletion([1], fake.client, { confirmed: true });
  assert.equal(result.confirmed, true);
  // The review copy and the public copy are both removed; neither has to exist.
  assert.deepEqual(result.deleted, trialObjectKeys(1));
  assert.deepEqual(fake.calls.remove, [trialObjectKeys(1), trialObjectKeys(1)]);
  assert.equal(fake.objects.has('weeks-01-04/ai-trial/week-1-listening.mp3'), false);
  assert.equal(fake.objects.has('weeks-01-04/ai-trial/week-1-listening.vtt'), false);
  assert.equal(fake.objects.size, 2, 'week 2 is untouched');

  const cleared = fake.calls.update[0];
  assert.equal(cleared.audio_url, null);
  assert.equal(cleared.captions_url, null);
  assert.equal(cleared.released, false);
  assert.deepEqual(fake.calls.update[1], { week: 1 });
  assert.ok(fake.calls.list.length >= 2, 'listed before and after deleting');
  assert.deepEqual(new Set(fake.calls.buckets), new Set(['course-audio-review', 'course-audio']));
});

test('a week with no approval row counts as unreleased and can be cleaned up', async () => {
  const fake = fakeSupabase({}, seed(3));
  const plan = await planTrialDeletion([3], fake.client);
  assert.equal(plan[0].released, false);
  assert.equal(plan[0].present.length, 2);
  const result = await runTrialDeletion([3], fake.client, { confirmed: true });
  assert.equal(result.deleted.length, 2);
});

// ------------------------------------------------------------- Weeks 5–32

test('each group of four weeks has its own folder', () => {
  assert.deepEqual([1, 4, 5, 8, 9, 12, 13, 29, 32].map(trialFolder), [
    'weeks-01-04/ai-trial/', 'weeks-01-04/ai-trial/', 'weeks-05-08/ai-trial/', 'weeks-05-08/ai-trial/', 'weeks-09-12/ai-trial/',
    'weeks-09-12/ai-trial/', 'weeks-13-16/ai-trial/', 'weeks-29-32/ai-trial/', 'weeks-29-32/ai-trial/',
  ]);
  assert.deepEqual(trialObjectKeys(5), ['weeks-05-08/ai-trial/week-5-listening.mp3', 'weeks-05-08/ai-trial/week-5-listening.vtt']);
});

test('a later week can be deleted before its release, and only its own two files', async () => {
  for (const week of [5, 8, 9, 32]) {
    const files = { ...seed(week), ...seed(1), [`${trialFolder(week)}speaking-week-${week}-model.mp3`]: 'bytes' };
    const dry = fakeSupabase({ [week]: { week, released: false } }, files);
    assert.match((await runTrialDeletion([week], dry.client, {})).previews.join(), new RegExp(`Week ${week}: would delete 2 file`));
    assert.deepEqual([dry.calls.remove, dry.calls.update], [[], []]);
    const fake = fakeSupabase({ [week]: { week, released: false } }, files);
    assert.deepEqual((await runTrialDeletion([week], fake.client, { confirmed: true })).deleted, trialObjectKeys(week));
    assert.deepEqual([...fake.objects.keys()], [...trialObjectKeys(1), `${trialFolder(week)}speaking-week-${week}-model.mp3`]);
  }
});

test('a released later week is never deleted, alone or with others', async () => {
  for (const weeks of [[5], [5, 6], [6, 5]]) {
    const fake = fakeSupabase({ 5: { week: 5, released: true }, 6: { week: 6, released: false } }, { ...seed(5), ...seed(6) });
    await assert.rejects(runTrialDeletion(weeks, fake.client, { confirmed: true }), /Refusing to delete released week\(s\) 5\b/);
    assert.deepEqual([fake.calls.remove, fake.calls.update, fake.objects.size], [[], [], 4]);
  }
});

test('a week in the folder of another group, and every other path, is refused', () => {
  for (const key of [
    'weeks-05-08/ai-trial/week-1-listening.mp3',
    'weeks-05-08/ai-trial/week-9-listening.mp3',
    'weeks-09-12/ai-trial/week-5-listening.mp3',
    'weeks-05-08/ai-trial/speaking-week-1-model.mp3',
    'weeks-05-08/ai-trial/speaking-week-5-model-2.mp3',
    'weeks-05-08/ai-trial/voice-check-Marta.mp3',
    'weeks-05-08/ai-trial/week-3-sample-Dan.mp3',
  ]) assert.throws(() => assertReviewKey(key), /Refusing/, key);
  for (const key of [
    'weeks-33-36/ai-trial/week-33-listening.mp3',
    'weeks-05-09/ai-trial/week-5-listening.mp3',
    'weeks-5-8/ai-trial/week-5-listening.mp3',
    'weeks-05-08/week-5-listening.mp3',
    'weeks-05-08/ai-trial/../../speaking-recordings/x.webm',
    'weeks-05-08/ai-trial/nested/week-5-listening.mp3',
    'weeks-05-08/ai-trial/week%2e%2e%2fx.mp3',
    '/weeks-05-08/ai-trial/week-5-listening.mp3',
    'weeks-05-08/ai-trial/',
  ]) assert.throws(() => assertDeletableKeys([trialObjectKeys(5)[0], key]), /Refusing/, key);
  for (const key of [...trialObjectKeys(5), ...speakingObjectKeys(5)]) assert.equal(assertReviewKey(key), key);
});

test('the public bucket takes only the exact files of a written week, in its own folder', async () => {
  const client = new Proxy({}, { get: () => { throw new Error('no service may be called'); } });
  const reached = /no service may be called/;
  const upload = (key) => uploadToBucket(client, { bucket: 'course-audio', key, body: '' });
  // The guard lets these through: only then is the client asked for anything.
  for (const key of [...trialObjectKeys(5), ...speakingObjectKeys(5), 'weeks-05-08/ai-trial/say-it-w5-s1.mp3', 'weeks-05-08/ai-trial/vocab-w5-scam.mp3', 'weeks-01-04/ai-trial/say-it-w1-s1.mp3']) {
    await assert.rejects(upload(key), reached, key);
  }
  const names = [...trialObjectKeys(5), ...speakingObjectKeys(5)].map((key) => key.split('/').pop());
  for (const key of [
    // The wrong folder, in both directions.
    ...[...names, 'say-it-w5-s1.mp3', 'vocab-w5-scam.mp3'].flatMap((name) => ['weeks-01-04', 'weeks-09-12'].map((folder) => `${folder}/ai-trial/${name}`)),
    ...['week-1-listening.mp3', 'speaking-week-1-model.mp3', 'speaking-week-4-model-2.mp3', 'say-it-w1-s1.mp3', 'vocab-w1-regret.mp3', 'week-4-listening-cleaned.mp3'].map((name) => `weeks-05-08/ai-trial/${name}`),
    // A week with no text yet.
    ...trialObjectKeys(6), ...speakingObjectKeys(9), 'weeks-05-08/ai-trial/say-it-w6-s1.mp3', 'weeks-05-08/ai-trial/vocab-w6-scam.mp3',
    // Well formed, but not a file that Week 5 has: c1 says a line, so it uses that line's clip.
    'weeks-05-08/ai-trial/say-it-w5-c1.mp3', 'weeks-05-08/ai-trial/say-it-w5-s7.mp3', 'weeks-05-08/ai-trial/vocab-w5-goal.mp3',
    'weeks-05-08/ai-trial/speaking-week-5-model-2.mp3', 'weeks-05-08/ai-trial/speaking-week-5-shadowing-4.mp3', 'weeks-05-08/ai-trial/week-5-listening-cleaned.mp3',
    // Private audition clips, probes and other paths.
    ...['voice-check-Marta.mp3', 'week-3-sample-Dan.mp3', 'tom-two-lines.mp3', 'probe-course-audio.txt', 'notes.txt', '../week-1-listening.mp3', 'nested/week-1-listening.mp3'].map((name) => `weeks-01-04/ai-trial/${name}`),
    'weeks-05-08/ai-trial/voice-check-Kirsty.mp3', 'weeks-05-08/ai-trial/week-5-sample-Kirsty.mp3', 'week-5-listening.mp3', 'speaking-recordings/user/x.webm',
  ]) await assert.rejects(upload(key), /Refusing/, key);
  for (const assertKey of [assertSayItKey, assertVocabKey]) for (const key of trialObjectKeys(5)) assert.throws(() => assertKey(key), /Refusing/);
  await assert.rejects(publishReleasedTrial(client, 6), /Refusing week 6/);
  await assert.rejects(publishToPublicBucket(client, 6, { audio: '' }), /Refusing week 6/);
  await assert.rejects(deleteReleasedFiles(client, 6), /Refusing week 6/);
  await assert.rejects(deleteReleasedSpeakingFiles(client, 6), /Refusing week 6/);
});

test('a cleaned copy is accepted only for a public recording that is named in cleaned-audio.json', () => {
  const config = { 'week-5-listening.mp3': {}, 'week-6-listening.mp3': {}, 'voice-check-Marta.mp3': {}, 'week-5-sample-Kirsty.mp3': {} };
  const key = 'weeks-05-08/ai-trial/week-5-listening-cleaned.mp3';
  assert.equal(assertCleanedKey(key, 'course-audio', config), key);
  assert.throws(() => assertCleanedKey(key, 'course-audio-review', config), /Refusing/);
  for (const bad of ['weeks-01-04/ai-trial/week-5-listening-cleaned.mp3', 'weeks-05-08/ai-trial/week-6-listening-cleaned.mp3', 'weeks-01-04/ai-trial/voice-check-Marta-cleaned.mp3', 'weeks-05-08/ai-trial/week-5-sample-Kirsty-cleaned.mp3']) {
    assert.throws(() => assertCleanedKey(bad, 'course-audio', config), /Refusing/, bad);
  }
});

// ------------------------------------------------------------- wiring checks

test('the workflow cannot delete without an explicit confirm input', () => {
  assert.match(workflow, /confirm:\n\s+description: 'delete \/ delete-probes: actually delete.*\n\s+type: boolean\n\s+default: false/);
  const step = workflow.split('- name: Delete the files from both buckets')[1].split('- name: Approval state')[0];
  assert.match(step, /if \[ "\$\{\{ inputs\.confirm \}\}" = "true" \]/);
  assert.match(step, /--delete-trial --weeks "\$\{\{ inputs\.weeks \}\}" --confirm/, 'confirm is only passed in that branch');
  assert.match(step, /--delete-trial --weeks "\$\{\{ inputs\.weeks \}\}"\n/, 'the default branch has no --confirm');
});

test('the CLI refuses unconfirmed deletes and non-numeric weeks', () => {
  // The dry run is the default path in the CLI, not an extra flag.
  assert.match(cli, /async function deleteTrialFiles\(weeks, confirmed\)/);
  assert.match(cli, /runTrialDeletion\(weeks, client, \{ confirmed \}\)/);
  assert.match(cli, /return deleteTrialFiles\(weekList \?\? \[\], confirmDelete\)/);
  assert.match(cli, /Dry run: nothing was deleted\. Re-run with --confirm/);
  assert.match(cli, /if \(!\/\^\[0-9\]\{1,2\}\$\//, 'week arguments must be digits only');
});
