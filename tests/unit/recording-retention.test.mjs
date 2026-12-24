import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { clearExpiredFiles, removeListedFiles } from '../../lib/b1b2/recording-cleanup.mjs';
import { deletedRecordings, isOlderThanRetention, recordingRetentionMode, retentionCutoff } from '../../lib/b1b2/recording-retention.mjs';
import { isPart3ConversationFinished, part3TurnPath, part3TurnsUsed, projectPart3Conversation } from '../../lib/b1b2/speaking-part3.mjs';
import { deletedWeekRecordings } from '../../lib/b1b2/week-speaking-recordings.mjs';
import { speakingWorkCards } from '../../lib/curriculum/portfolio-speaking.mjs';
import { weekSavedSpeakingItems } from '../../lib/curriculum/week-saved-speaking.mjs';
import { labConversationFor } from '../../lib/curriculum/lab-topic-rotation.mjs';

const read = (path) => readFileSync(path, 'utf8');
const NOW = new Date('2028-03-10T12:00:00.000Z');
const USER = '11111111-1111-4111-8111-111111111111';
const id = (n) => `f0000000-0000-8000-8000-${String(n).padStart(12, '0')}`;

/* ---------------------------------------------------------------- the rule */

test('older than 12 months: the same moment as the database, and no date means keep', () => {
  assert.equal(retentionCutoff(NOW).toISOString(), '2027-03-10T12:00:00.000Z');
  assert.equal(retentionCutoff(new Date('2028-02-29T08:00:00Z')).toISOString(), '2027-02-28T08:00:00.000Z', 'as Postgres counts it');
  assert.equal(isOlderThanRetention('2027-03-10T11:59:59.999+00:00', NOW), true);
  assert.equal(isOlderThanRetention('2027-03-10T12:00:00+00:00', NOW), false, 'exactly 12 months is not older');
  assert.equal(isOlderThanRetention('2027-03-11T12:00:00+00:00', NOW), false, 'one day under 12 months');
  for (const value of [null, undefined, '', 'not a date', 0, {}]) assert.equal(isOlderThanRetention(value, NOW), false);
});

test('the setting: missing or unknown means count', () => {
  assert.equal(recordingRetentionMode('off'), 'off');
  assert.equal(recordingRetentionMode('delete'), 'delete');
  for (const value of [undefined, '', 'count', 'DELETE', ' delete', 'true', 'yes']) assert.equal(recordingRetentionMode(value), 'count');
});

/* ------------------------------------------------- what the pages call deleted */

function storage({ gone = [], dates = {}, error = null } = {}) {
  const asked = [];
  return { asked, storage: { from: () => ({
    createSignedUrls: async (paths) => {
      asked.push(...paths);
      if (error) return { data: null, error };
      return { data: paths.map((path) => (gone.includes(path)
        ? { path, signedUrl: null, error: 'Either the object does not exist or you do not have access to it' }
        : { path, signedUrl: 'https://example.test/x', error: null })), error: null };
    },
    info: async (path) => (dates[path] ? { data: dates[path], error: null } : { data: null, error: { message: 'offline' } }),
  }) } };
}
const OLD = '2027-01-01T00:00:00+00:00';
const NEW = '2028-02-01T00:00:00+00:00';
const deletedKeys = async (client, items, mode) => [...await deletedRecordings(client, items, { mode, now: NOW })].sort();

test('Practice and Part 3: deleted only when over 12 months old AND the file is gone, in every mode', async () => {
  const items = [
    { key: 'old gone', path: 'a', createdAt: OLD }, { key: 'old there', path: 'b', createdAt: OLD },
    { key: 'new gone', path: 'c', createdAt: NEW }, { key: 'no date', path: 'd', createdAt: null },
  ];
  for (const mode of ['off', 'count', 'delete']) {
    const client = storage({ gone: ['a', 'c', 'd'] });
    assert.deepEqual(await deletedKeys(client, items, mode), ['old gone'], mode);
    assert.deepEqual(client.asked, ['a', 'b'], 'Storage is asked only about old recordings');
  }
  assert.deepEqual(await deletedKeys(storage({ gone: ['a'], error: { message: 'offline' } }), items, 'delete'), [], 'no answer is not "deleted"');
});

test('weekly lessons: old recordings play in off and count, and show the message in delete', async () => {
  const attempt = '33333333-3333-4333-8333-333333333333';
  const base = `${USER}/week-speaking/1/${attempt}`;
  const attempts = [{ id: attempt, user_id: USER, week_number: 1, created_at: OLD, first_recording_path: `${base}/take-1.webm`, second_recording_path: `${base}/take-2.webm` }];
  const take = (n, createdAt) => ({ id: id(n), user_id: USER, week_number: 1, attempt_id: attempt, kind: 'retry', sequence: n, status: 'checked', recording_path: `${base}/recording-${id(n)}.webm`, created_at: createdAt });
  const takes = [take(1, OLD), take(2, NEW)];
  const dates = {
    [`${base}/take-1.webm`]: { createdAt: OLD, updatedAt: OLD },
    // An old attempt can hold a newer second recording.
    [`${base}/take-2.webm`]: { createdAt: NEW, updatedAt: NEW },
  };
  const run = async (options, mode) => [...await deletedWeekRecordings(storage(options), attempts, takes, { mode, now: NOW })].sort();
  assert.deepEqual(await run({ dates }, 'off'), []);
  assert.deepEqual(await run({ dates }, 'count'), []);
  assert.deepEqual(await run({ dates }, 'delete'), [`${attempt}:1`, id(1)].sort());
  assert.deepEqual(await run({}, 'delete'), [id(1)], 'an unknown file date means keep');
  // Set back to "count" after some files were deleted: the message is still true.
  assert.deepEqual(await run({ dates, gone: [takes[0].recording_path] }, 'count'), [id(1)]);
});

/* ---------------------------------------------------------- the daily clean-up */

/** A list function like 0110's: files that exist, oldest first, after a cursor. */
function database(files, { fails = () => false, error = null } = {}) {
  const left = new Map(files.map((file) => [file.object_name, file]));
  const calls = [];
  const order = (file) => `${file.file_created_at}|${file.object_name}`;
  return { left, calls, admin: {
    rpc: async (name, args) => {
      calls.push({ name, ...args });
      if (error) return { data: null, error };
      const after = args.p_after_created_at === null ? '' : `${args.p_after_created_at}|${args.p_after_name}`;
      const data = [...left.values()].filter((file) => order(file) > after).sort((a, b) => (order(a) < order(b) ? -1 : 1)).slice(0, args.p_limit);
      return { data, error: null };
    },
    storage: { from: (bucket) => { assert.equal(bucket, 'speaking-recordings'); return { remove: async (paths) => {
      calls.push({ remove: paths.length });
      const data = [];
      for (const path of paths) if (!fails(path) && left.delete(path)) data.push({ name: path });
      return { data, error: null };
    } }; } },
  } };
}
const weekly = (n, at) => ({ object_name: `${USER}/week-speaking/1/${id(1)}/recording-${id(n)}.webm`, file_created_at: at ?? `2020-01-01T00:00:00.${String(n).padStart(6, '0')}+00:00` });
const many = (count) => Array.from({ length: count }, (_, index) => weekly(index + 1));
const clean = (admin, options = {}) => clearExpiredFiles(admin, { list: 'list_expired_week_speaking_files', remove: true, limit: 200, deadline: Date.now() + 30_000, now: NOW, ...options });

test('count deletes nothing and reports every expired file', async () => {
  const { admin, left, calls } = database(many(1203));
  assert.deepEqual(await clean(admin, { remove: false }), { found: 1203, deleted: 0, failed: 0, waiting: 1203, finished: true });
  assert.equal(left.size, 1203);
  assert.equal(calls.some((call) => call.remove), false);
});

test('200 deletions end the run, and the next run goes on', async () => {
  const { admin, left, calls } = database(many(450));
  assert.deepEqual(await clean(admin), { found: 450, deleted: 200, failed: 0, waiting: 250, finished: true });
  assert.ok(calls.filter((call) => call.remove).every((call) => call.remove <= 100));
  assert.equal([...left.keys()][0], weekly(201).object_name, 'the oldest went first');
  assert.equal((await clean(admin)).deleted, 200);
  assert.deepEqual(await clean(admin), { found: 50, deleted: 50, failed: 0, waiting: 0, finished: true });
});

test('files that keep failing do not stop later ones, are not counted as deleted, and are tried again', async () => {
  const failing = new Set(many(150).map((file) => file.object_name));
  const { admin, left } = database(many(320), { fails: (path) => failing.has(path) });
  assert.deepEqual(await clean(admin), { found: 320, deleted: 170, failed: 150, waiting: 150, finished: true });
  assert.deepEqual(new Set(left.keys()), failing);
  assert.equal((await clean(admin)).failed, 150, 'the next day tries them again');
});

test('the next page starts from the date exactly as the database gave it', async () => {
  const { admin, calls } = database(many(120));
  await clean(admin);
  const pages = calls.filter((call) => call.name);
  assert.equal(pages[0].p_after_created_at, null);
  assert.equal(pages[1].p_after_created_at, '2020-01-01T00:00:00.000100+00:00');
  assert.equal(pages[1].p_after_name, weekly(100).object_name);
});

test('a newer file, a file with no date and a path of the wrong kind are never deleted', async () => {
  const wrong = [weekly(1, '2028-03-01T00:00:00+00:00'), { ...weekly(2), file_created_at: null }, { object_name: `${USER}/practice.webm`, file_created_at: OLD }];
  const { admin, left } = database(wrong);
  assert.equal((await clean(admin)).deleted, 0);
  assert.equal(left.size, 3);
  const practice = database([weekly(1)]);
  assert.equal((await clean(practice.admin, { list: 'list_expired_practice_files' })).deleted, 0, 'the Practice step never deletes a weekly file');
});

test('a run out of time is unfinished, an old schema is "missing", and an error says no path', async () => {
  assert.equal((await clean(database(many(5)).admin, { deadline: Date.now() - 1 })).finished, false);
  assert.equal((await clean(database([], { error: { code: 'PGRST202' } }).admin)).missing, true);
  await assert.rejects(clean(database([], { error: { code: '57014', message: `secret ${USER}` } }).admin), (error) => !error.message.includes(USER));
});

test('before 0110: only files that Storage names count as deleted', async () => {
  const files = many(130);
  const { admin } = database(files, { fails: (path) => path === files[0].object_name });
  assert.deepEqual(await removeListedFiles(admin, files.map((file) => file.object_name)), { found: 130, deleted: 129, failed: 1, waiting: 0, finished: true });
});

/* ------------------------------------------------------------ Part 3 turns */

const turn = (index, createdAt, status = 'ready') => ({
  id: id(index), user_id: USER, week_number: 3, turn_index: index, status, created_at: createdAt,
  recording_path: part3TurnPath({ userId: USER, weekNumber: 3, turnId: id(index), extension: 'webm' }),
  transcript: `turn ${index}`, reply: 'ok',
});
const checked = (row) => ({ status: 'evaluated', audio_path: row.recording_path, feedback: { partType: 'discuss_and_decide' } });

test('turns used: every turn of the last 12 months, failed ones too, whatever its number', () => {
  const rows = [turn(1, OLD), turn(2, OLD), turn(13, NEW), turn(14, NEW, 'failed'), turn(20, NEW)];
  assert.equal(part3TurnsUsed(rows, NOW), 3);
  const shown = projectPart3Conversation(rows, USER, 3, NOW);
  assert.equal(shown.turnsUsed, 3);
  assert.deepEqual(shown.turns.map((item) => item.turnIndex), [13, 20], 'numbers above 12 are shown, last year’s chat is not');
});

test('after 12 months the chat is empty, and "finished" does not change', () => {
  const lastYear = [turn(1, OLD), turn(2, OLD)];
  assert.deepEqual(projectPart3Conversation(lastYear, USER, 3, NOW), { turns: [], turnsUsed: 0 });
  assert.equal(isPart3ConversationFinished(lastYear, [checked(lastYear[1])], USER, 3), true);
  // Starting again does not undo it, and does not finish an unfinished one.
  const again = [...lastYear, turn(3, NEW)];
  assert.equal(isPart3ConversationFinished(again, [checked(lastYear[1])], USER, 3), true);
  assert.equal(isPart3ConversationFinished(again, [checked(lastYear[0])], USER, 3), false);
  assert.equal(isPart3ConversationFinished(again, [], USER, 3), false);
  // Within one discussion, a newer turn still has to be finished too.
  assert.equal(isPart3ConversationFinished([turn(1, NEW), turn(2, NEW)], [checked(turn(1, NEW))], USER, 3), false);
  assert.equal(isPart3ConversationFinished([turn(1, OLD), turn(2, '2027-01-02T00:00:00+00:00')], [checked(turn(1, OLD))], USER, 3), false, 'and it does not become finished with age');
});

test('a finished discussion from last year still lets the learner speak', () => {
  const saved = { turns: [], turnsUsed: 0, finished: true, shownFinished: false };
  assert.deepEqual(labConversationFor({ week: 3, isOpeningTopic: true, saved, turnsUsedForWeek: 0 }).conversation, saved);
  assert.match(read('components/labs/ConversationalSpeakingLab.tsx'), /useState\(initialConversation\?\.shownFinished \?\? initialConversation\?\.finished/);
});

/* ------------------------------------------------- My work and the week page */

test('comments, transcripts and feedback stay when the audio is gone', () => {
  const part3 = (index, createdAt) => ({ kind: 'part3', weekNumber: 1, source: 'labs', takeKind: null, recordingUrl: `/api/speaking/part3/recording/${id(index)}`, targetKey: `part3:${id(index)}`, deleted: createdAt === OLD, transcript: `turn ${index}`, reply: '', turnIndex: index, feedback: null, createdAt });
  const attempt = (key, createdAt, summary) => ({ kind: 'attempt', weekNumber: 1, source: 'labs', takeKind: null, recordingUrl: '', targetKey: `attempt:${key}`, transcript: 'all', feedback: { partType: 'discuss_and_decide', summary }, createdAt });
  const talk = { kind: 'take', weekNumber: 1, source: 'week', takeKind: 'first', recordingUrl: '/api/week/speaking/take/1', targetKey: 'take:1', deleted: true, transcript: 'one', feedback: null, createdAt: OLD };
  const cards = speakingWorkCards([part3(2, NEW), attempt('new', '2028-02-02T00:00:00+00:00', 'This year.'), part3(1, OLD), attempt('old', '2027-01-02T00:00:00+00:00', 'Last year.'), talk]);
  assert.deepEqual(cards.filter((card) => card.turns.length).map((card) => [card.id, card.feedback.summary, card.turns.map((item) => item.deleted), card.targets]), [
    ['discussion-1-2', 'This year.', [false], [`part3:${id(2)}`, 'attempt:new']],
    ['discussion-1', 'Last year.', [true], [`part3:${id(1)}`, 'attempt:old']],
  ]);
  const card = cards.find((item) => item.recordingUrl);
  assert.deepEqual([card.deleted, card.transcript, card.targets], [true, 'one', ['take:1']]);
  assert.equal(weekSavedSpeakingItems([part3(1, OLD)])[0].deleted, true);
});

test('the message replaces the player, and never asks for a new recording', () => {
  for (const file of ['MyRecording', 'SpeakingRecording']) {
    const source = read(`components/b1b2/${file}.tsx`);
    assert.ok(source.indexOf('if (deleted)') > 0 && source.indexOf('if (deleted)') < source.indexOf('|| failed)'), `${file} shows the expiry first`);
    assert.match(source, /RECORDING_DELETED_MESSAGE/);
  }
  for (const route of ['week/speaking/take/[takeId]', 'week/speaking/recording/[attemptId]/[take]', 'speaking/part3/recording/[turnId]', 'checkpoints/recording/[attemptId]']) {
    const source = read(`src/app/api/${route}/route.ts`);
    assert.ok(source.indexOf('await isRecordingDeleted(') < source.search(/await (?:createWeekSpeakingSignedUrl|readClient\.storage|supabase\.storage)/), `${route} stops before it signs a link`);
    assert.match(source, /410/);
  }
});
