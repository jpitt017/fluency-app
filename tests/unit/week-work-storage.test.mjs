import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * lib/curriculum/work-storage.ts is server-only TypeScript, so exercise it the
 * way the other server modules are tested: a tiny loader that strips the
 * 'server-only' import and type annotations, against an in-memory Supabase-like
 * client. The fake client can also be told to behave like the pre-0090 schema
 * (a missing column or table), which is the "new app on the old schema" half of
 * the migration contract.
 */

import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const dir = mkdtempSync(join(tmpdir(), 'work-storage-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));

// Plain JavaScript, so no type-stripping is needed for the compat helpers.
writeFileSync(
  join(dir, 'schema-compat.mjs'),
  readFileSync(new URL('../../lib/b1b2/schema-compat.mjs', import.meta.url), 'utf8'),
);
writeFileSync(
  join(dir, 'speaking-part3.mjs'),
  readFileSync(new URL('../../lib/b1b2/speaking-part3.mjs', import.meta.url), 'utf8'),
);
writeFileSync(
  join(dir, 'recording-retention.mjs'),
  readFileSync(new URL('../../lib/b1b2/recording-retention.mjs', import.meta.url), 'utf8'),
);
writeFileSync(
  join(dir, 'week-speaking-checks.mjs'),
  readFileSync(new URL('../../lib/b1b2/week-speaking-checks.mjs', import.meta.url), 'utf8'),
);
writeFileSync(
  join(dir, 'course-weeks.mjs'),
  readFileSync(new URL('../../lib/curriculum/course-weeks.mjs', import.meta.url), 'utf8'),
);
writeFileSync(
  join(dir, 'week-speaking-recordings.mjs'),
  readFileSync(new URL('../../lib/b1b2/week-speaking-recordings.mjs', import.meta.url), 'utf8')
    .replace("from '../curriculum/course-weeks.mjs'", "from './course-weeks.mjs'"),
);

// The module under test is `server-only` TypeScript. Compile it with the real
// TypeScript compiler (the project's own dev dependency) after swapping the
// server-only marker and the path aliases, so the test exercises the shipped
// source rather than a hand-written copy of it.
const written = ts.transpileModule(
  readFileSync(new URL('../../lib/curriculum/work-storage.ts', import.meta.url), 'utf8')
    .replace("import 'server-only';", '')
    .replace("from '@/lib/b1b2/schema-compat.mjs'", "from './schema-compat.mjs'")
    .replace("from '@/lib/b1b2/speaking-part3.mjs'", "from './speaking-part3.mjs'")
    .replace("from '@/lib/b1b2/recording-retention.mjs'", "from './recording-retention.mjs'")
    .replace("from '@/lib/b1b2/week-speaking-recordings.mjs'", "from './week-speaking-recordings.mjs'"),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, verbatimModuleSyntax: false } },
  );
writeFileSync(join(dir, 'work-storage.mjs'), written.outputText);

const storage = await import(pathToFileURL(join(dir, 'work-storage.mjs')).href);

/* -------------------------------------------------------------------------- */
/* A small fake of the bits of the Supabase query builder this module uses.    */
/* -------------------------------------------------------------------------- */

function fakeClient({ tables = {}, missing = null } = {}) {
  const writes = [];
  function builder(table) {
    const rows = (tables[table] ?? []);
    const state = { filters: {}, update: null, upsert: null, deleting: false, limit: Infinity };

    function missingError() {
      if (missing?.table !== table) return null;
      if (missing.column) return { code: '42703', message: `column ${missing.column} does not exist` };
      return { code: '42P01', message: `relation "public.${table}" does not exist` };
    }
    function matched() {
      return rows.filter((row) =>
        Object.entries(state.filters).every(([column, value]) =>
          column === 'in'
            ? (value[1] ?? []).includes(row[value[0]])
            : (value === null ? row[column] === null : row[column] === value)));
    }
    function finish() {
      const error = missingError();
      if (error) return Promise.resolve({ data: null, error });
      if (state.update) {
        const hits = matched();
        writes.push({ table, update: state.update, filters: state.filters, hits: hits.length });
        for (const row of hits) Object.assign(row, state.update);
        // A real UPDATE with no matching row returns an empty array, which is
        // how the module knows to insert instead.
        return Promise.resolve({ data: hits, error: null });
      }
      if (state.upsert) {
        const columns = String(state.upsert.options?.onConflict ?? '').split(',').filter(Boolean);
        const row = state.upsert.row;
        const existing = rows.find((candidate) => columns.length && columns.every((column) => candidate[column] === row[column]));
        const saved = existing ?? { ...row, updated_at: '2026-12-09T12:00:00.000Z' };
        if (existing) Object.assign(existing, row, { updated_at: '2026-12-09T12:00:00.000Z' });
        else rows.push(saved);
        writes.push({ table, upsert: row, conflict: columns.join(',') });
        return Promise.resolve({ data: existing ?? saved, error: null });
      }
      if (state.deleting) {
        const hits = matched();
        writes.push({ table, deleting: true, filters: state.filters, hits: hits.length });
        const keep = rows.filter((row) => !hits.includes(row));
        rows.splice(0, rows.length, ...keep);
        return Promise.resolve({ data: null, error: null });
      }
      return Promise.resolve({ data: matched().slice(0, state.limit), error: null });
    }
    const api = {
      select: () => api,
      eq: (column, value) => { state.filters[column] = value; return api; },
      is: (column, value) => { state.filters[column] = value; return api; },
      in: (column, values) => { state.filters.in = [column, values]; return api; },
      order: () => api,
      limit: (value) => { state.limit = value; return api; },
      maybeSingle: () => finish().then(({ data, error }) => ({ data: Array.isArray(data) ? data[0] ?? null : data, error })),
      then: (resolve, reject) => finish().then(resolve, reject),
      update: (values) => { state.update = values; return api; },
      upsert: (values, options) => { state.upsert = { row: values, options }; return api; },
      delete: () => { state.deleting = true; return api; },
      insert: (values) => {
        writes.push({ table, values });
        const error = missingError();
        if (!error) rows.push({ ...values });
        return Promise.resolve({ error });
      },
    };
    return api;
  }
  return { from: (table) => builder(table), __writes: writes };
}

const USER = '11111111-1111-4111-8111-111111111111';

test('a draft round-trips on the account and is created once', async () => {
  const client = fakeClient({ tables: { writing_drafts: [] } });
  const first = await storage.saveDraft(client, USER, { source: 'week', weekNumber: 4 }, 'First words', ['plan']);
  assert.equal(first.ok, true);
  // No row existed, so the update matched nothing and a row was inserted.
  const insert = client.__writes.find((write) => write.values);
  assert.equal(insert.table, 'writing_drafts');
  assert.equal(insert.values.week_number, 4);
  assert.equal(insert.values.source, 'week');
  assert.equal(insert.values.text, 'First words');

  // Now that the row exists, a second save updates instead of inserting.
  const second = fakeClient({ tables: { writing_drafts: [{ user_id: USER, week_number: 4, source: 'week', text: 'First words', plan_notes: [], updated_at: '2026-12-05T10:00:00.000Z' }] } });
  const updated = await storage.saveDraft(second, USER, { source: 'week', weekNumber: 4 }, 'Second words');
  assert.equal(updated.ok, true);
  const update = second.__writes.find((write) => write.update);
  assert.equal(update.update.text, 'Second words');
  assert.equal(second.__writes.filter((w) => w.values).length, 0, 'no duplicate row is inserted');
});

test('free practice drafts use an empty source and no week', async () => {
  const client = fakeClient({ tables: { writing_drafts: [] } });
  await storage.saveDraft(client, USER, { source: 'free', weekNumber: null }, 'Free writing');
  const insert = client.__writes.find((write) => write.values);
  assert.equal(insert.values.source, '');
  assert.equal(insert.values.week_number, null);
});

test('a signed-out save is refused without pretending', async () => {
  const result = await storage.saveDraft(null, null, { source: 'week', weekNumber: 4 }, 'words');
  assert.deepEqual(result, { ok: false, reason: 'signed-out' });
});

test('new app on the old schema: a missing draft table is reported, not thrown', async () => {
  storage.resetWorkSupportProbe();
  const client = fakeClient({ missing: { table: 'writing_drafts' } });
  const support = await storage.workSupport(client);
  assert.equal(support.drafts, false, 'the probe reports the old schema');
  const draft = await storage.loadDraft(client, USER, { source: 'week', weekNumber: 4 });
  assert.equal(draft, null);
  const saved = await storage.saveDraft(client, USER, { source: 'week', weekNumber: 4 }, 'words');
  assert.deepEqual(saved, { ok: false, reason: 'unsupported' });
});

test('input reflections upsert by learner/week/skill, restore on the account and clear without affecting another learner', async () => {
  const other = '22222222-2222-4222-8222-222222222222';
  const client = fakeClient({ tables: { week_input_reflections: [
    { user_id: other, week: 2, skill: 'reading', response: 'Private to the other learner', updated_at: '2026-12-08T12:00:00.000Z' },
  ] } });
  const first = await storage.saveInputReflection(client, USER, { week: 2, skill: 'reading', response: 'I noticed a change.' });
  assert.deepEqual(first, { ok: true, supported: true, updatedAt: '2026-12-09T12:00:00.000Z' });
  const second = await storage.saveInputReflection(client, USER, { week: 2, skill: 'reading', response: 'I noticed something different.' });
  assert.equal(second.ok, true);
  const insert = client.__writes.filter((write) => write.upsert);
  assert.equal(insert.length, 2);
  assert.equal(insert[0].conflict, 'user_id,week,skill');

  const restored = await storage.loadInputReflections(client, USER, { weekNumber: 2, limit: 2 });
  assert.equal(restored.supported, true);
  assert.deepEqual(restored.items, [{
    week: 2,
    skill: 'reading',
    response: 'I noticed something different.',
    updatedAt: '2026-12-09T12:00:00.000Z',
  }]);
  const rows = client.__writes;
  const cleared = await storage.saveInputReflection(client, USER, { week: 2, skill: 'reading', response: '  ' });
  assert.deepEqual(cleared, { ok: true, supported: true, updatedAt: null });
  assert.ok(rows.some((write) => write.deleting && write.filters.user_id === USER));
  const otherReflections = await storage.loadInputReflections(client, '22222222-2222-4222-8222-222222222222');
  assert.equal(otherReflections.items[0].response, 'Private to the other learner');
});

test('new app on the old schema: reflection read, save and clear report unsupported rather than failing', async () => {
  const client = fakeClient({ missing: { table: 'week_input_reflections' } });
  assert.deepEqual(await storage.loadInputReflections(client, USER), { items: [], supported: false });
  assert.deepEqual(await storage.saveInputReflection(client, USER, { week: 1, skill: 'listening', response: 'A thought.' }), {
    ok: false,
    supported: false,
  });
  assert.deepEqual(await storage.saveInputReflection(client, USER, { week: 1, skill: 'listening', response: '' }), {
    ok: false,
    supported: false,
  });
  assert.deepEqual(await storage.saveInputReflection(null, null, { week: 1, skill: 'reading', response: 'A thought.' }), {
    ok: false,
    supported: true,
  });
});

test('new app on the old schema: writing falls back to the week-less query', async () => {
  const client = fakeClient({ missing: { table: 'writing_submissions', column: 'week_number' } });
  const rows = await storage.loadWritings(client, USER, { weekNumber: 4 });
  assert.deepEqual(rows, [], 'the legacy query is used and returns the account rows it has');
});

test('loadWritings maps saved versions with their week and source', async () => {
  const client = fakeClient({
    tables: {
      writing_submissions: [
        { id: 'a', user_id: USER, body: 'Answer', word_count: 120, status: 'evaluated', week_number: 4, source: 'week', feedback: { summary: 'ok' }, created_at: '2026-12-05T12:00:00Z', evaluated_at: '2026-12-05T12:00:01Z' },
      ],
    },
  });
  const rows = await storage.loadWritings(client, USER, { weekNumber: 4 });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].weekNumber, 4);
  assert.equal(rows[0].body, 'Answer');
  assert.equal(rows[0].feedback.summary, 'ok');
});

test('the false done flag: a marker with no writing is not done', async () => {
  const client = fakeClient({ tables: { writing_submissions: [] } });
  assert.equal(await storage.writingDoneForWeek(client, USER, 4), false);
  const withWork = fakeClient({
    tables: {
      writing_submissions: [{ id: 'a', user_id: USER, body: 'x', word_count: 1, status: 'evaluated', week_number: 4, feedback: {}, created_at: '2026-12-05T12:00:00Z' }],
    },
  });
  assert.equal(await storage.writingDoneForWeek(withWork, USER, 4), true);
});

const ATTEMPT_ID = '33333333-3333-4333-8333-333333333333';
const TAKE_ID = '44444444-4444-4444-8444-444444444444';

test('recordings come from weekly takes, legacy attempts and Labs, as private app routes', async () => {
  const client = fakeClient({
    tables: {
      week_speaking_takes: [
        { id: 'take-1', user_id: USER, week_number: 3, kind: 'first', status: 'checked', transcript: 'hi', feedback: {}, created_at: '2026-12-02T15:49:11Z' },
      ],
      week_speaking_attempts: [
        { id: ATTEMPT_ID, user_id: USER, week_number: 1, first_recording_path: `${USER}/week-speaking/1/${ATTEMPT_ID}/take-1.webm`, first_transcript: 'one', first_feedback: {}, second_recording_path: null, created_at: '2026-11-25T11:56:09Z' },
      ],
      speaking_attempts: [
        { id: 'lab-1', user_id: USER, transcript: 'labs', feedback: {}, audio_path: `${USER}/labs/a.webm`, created_at: '2026-12-04T10:00:00Z', week_number: 4, source: 'labs' },
        { id: 'lab-2', user_id: USER, transcript: 'no audio', feedback: {}, audio_path: null, created_at: '2026-12-03T10:00:00Z', week_number: 4, source: 'labs' },
      ],
    },
  });
  const rows = await storage.loadRecordings(client, USER);
  const urls = rows.map((row) => row.recordingUrl);
  assert.ok(urls.includes('/api/week/speaking/take/take-1'), 'weekly takes are playable');
  // The playback route only accepts the numeric take (`1`/`2`); the old
  // `/first`/`/second` shape 404s, so the list must build the numeric one.
  assert.ok(urls.includes(`/api/week/speaking/recording/${ATTEMPT_ID}/1`), 'legacy attempts are playable');
  assert.ok(!urls.some((url) => /\/(first|second)$/.test(url)), 'no /first or /second URL is built');
  assert.ok(urls.includes('/api/checkpoints/recording/lab-1'), 'Labs attempts are playable');
  assert.ok(urls.includes(''), 'an attempt with no recording keeps its transcript but no audio');
  assert.equal(rows[0].createdAt >= rows[rows.length - 1].createdAt, true, 'newest first');
  for (const url of urls.filter(Boolean)) {
    assert.match(url, /^\/api\//, 'only app routes leave this module, never a raw Storage key');
  }
});

test('a mirrored weekly attempt is listed once, through its take', async () => {
  // `finish_week_speaking_check` copies the checked take's `recording-<uuid>`
  // key into the attempt's `first_recording_path`. That key is not a legacy
  // `take-<n>` key, so the attempt must not add a second, unplayable entry.
  const takePath = `${USER}/week-speaking/2/${ATTEMPT_ID}/recording-${TAKE_ID}.webm`;
  const client = fakeClient({
    tables: {
      week_speaking_takes: [
        { id: TAKE_ID, user_id: USER, week_number: 2, kind: 'first', status: 'checked', transcript: 'checked words', feedback: { summary: 'Good', teacherNotes: 'Watch the past simple.' }, created_at: '2026-12-02T15:49:11Z' },
      ],
      week_speaking_attempts: [
        { id: ATTEMPT_ID, user_id: USER, week_number: 2, first_recording_path: takePath, first_transcript: 'checked words', first_feedback: { summary: 'Good' }, second_recording_path: null, created_at: '2026-12-02T15:49:11Z' },
      ],
    },
  });
  const rows = await storage.loadRecordings(client, USER);
  const urls = rows.map((row) => row.recordingUrl);
  assert.deepEqual(urls, [`/api/week/speaking/take/${TAKE_ID}`], 'the recording appears once, via the take');
  assert.equal(rows.length, 1);
  // The teacher note lives in the take's feedback JSON (0101 merges it there),
  // so keeping the take entry keeps the feedback on the right item.
  assert.equal(rows[0].feedback.teacherNotes, 'Watch the past simple.');
  assert.equal(rows[0].transcript, 'checked words');
});

test('a genuine legacy second recording keeps its own playable /2 link', async () => {
  const client = fakeClient({
    tables: {
      week_speaking_attempts: [
        {
          id: ATTEMPT_ID, user_id: USER, week_number: 1,
          first_recording_path: `${USER}/week-speaking/1/${ATTEMPT_ID}/take-1.webm`,
          first_transcript: 'first words', first_feedback: { summary: 'First' },
          second_recording_path: `${USER}/week-speaking/1/${ATTEMPT_ID}/take-2.webm`,
          created_at: '2026-11-25T11:56:09Z',
        },
      ],
    },
  });
  const rows = await storage.loadRecordings(client, USER);
  const urls = rows.map((row) => row.recordingUrl);
  assert.ok(urls.includes(`/api/week/speaking/recording/${ATTEMPT_ID}/1`));
  assert.ok(urls.includes(`/api/week/speaking/recording/${ATTEMPT_ID}/2`));
  const first = rows.find((row) => row.recordingUrl.endsWith('/1'));
  assert.equal(first.transcript, 'first words');
  assert.equal(first.feedback.summary, 'First');
  const second = rows.find((row) => row.recordingUrl.endsWith('/2'));
  assert.equal(second.transcript, null);
});

test('a legacy attempt whose key does not validate is not listed as a broken link', async () => {
  // A malformed or foreign key can never pass the route's own checks, so it
  // must not become a portfolio link that 404s for its owner.
  const client = fakeClient({
    tables: {
      week_speaking_attempts: [
        { id: ATTEMPT_ID, user_id: USER, week_number: 1, first_recording_path: `${USER}/week-speaking/1/a.wav`, first_transcript: 'one', first_feedback: {}, second_recording_path: null, created_at: '2026-11-25T11:56:09Z' },
        { id: ATTEMPT_ID, user_id: USER, week_number: 1, first_recording_path: `99999999-9999-4999-8999-999999999999/week-speaking/1/${ATTEMPT_ID}/take-1.webm`, first_transcript: 'foreign', first_feedback: {}, second_recording_path: null, created_at: '2026-11-25T11:56:09Z' },
      ],
    },
  });
  const rows = await storage.loadRecordings(client, USER);
  assert.deepEqual(rows, [], 'no unplayable legacy link is built');
});

test('spoken Part 3 turns project to their own playback route, never a Storage key', async () => {
  const client = fakeClient({
    tables: {
      speaking_part3_turns: [
        { id: 'f0000000-0000-8000-8000-00000000000a', user_id: USER, week_number: 7, turn_index: 1,
          recording_path: `${USER}/part3/7/f0000000-0000-8000-8000-00000000000a.webm`, transcript: 'option two', status: 'ready', created_at: '2026-12-05T09:00:00Z' },
        { id: 'f0000000-0000-8000-8000-00000000000b', user_id: USER, week_number: 7, turn_index: 2,
          recording_path: `${USER}/part3/7/f0000000-0000-8000-8000-00000000000b.webm`, transcript: 'option three', status: 'uploading', created_at: '2026-12-05T09:05:00Z' },
        { id: 'f0000000-0000-8000-8000-00000000000c', user_id: USER, week_number: 7, turn_index: 3,
          recording_path: `someone-else/part3/7/f0000000-0000-8000-8000-00000000000c.webm`, transcript: 'x', status: 'ready', created_at: '2026-12-05T09:10:00Z' },
      ],
    },
  });
  const rows = await storage.loadRecordings(client, USER, { weekNumber: 7 });
  const part3 = rows.filter((row) => row.kind === 'part3');
  assert.equal(part3.length, 1, 'only the ready, own, canonical turn counts');
  assert.equal(part3[0].recordingUrl, '/api/speaking/part3/recording/f0000000-0000-8000-8000-00000000000a');
  assert.equal(part3[0].weekNumber, 7);
  assert.equal(part3[0].source, 'labs');
  assert.equal(part3[0].transcript, 'option two');
  for (const row of rows) {
    assert.doesNotMatch(row.recordingUrl, /part3\/7\//, 'no raw Storage key leaves the module');
  }
});

test('another learner\'s storage prefix is never turned into a playback route', async () => {
  const client = fakeClient({
    tables: {
      speaking_attempts: [
        { id: 'lab-x', user_id: USER, transcript: 'x', feedback: {}, audio_path: 'someone-else/labs/a.webm', created_at: '2026-12-04T10:00:00Z' },
      ],
    },
  });
  const rows = await storage.loadRecordings(client, USER);
  assert.equal(rows.some((row) => row.recordingUrl.includes('lab-x')), false);
});

test('the portfolio loader returns both halves in one call', async () => {
  const client = fakeClient({
    tables: {
      writing_submissions: [{ id: 'w', user_id: USER, body: 'b', word_count: 3, status: 'evaluated', week_number: 4, source: 'week', feedback: {}, created_at: '2026-12-05T12:00:00Z' }],
      speaking_attempts: [{ id: 's', user_id: USER, transcript: 't', feedback: {}, audio_path: `${USER}/x.webm`, created_at: '2026-12-05T11:00:00Z' }],
    },
  });
  const result = await storage.loadPortfolio(client, USER);
  assert.equal(result.writing.length, 1);
  assert.equal(result.recordings.length, 1);
});

test('signed-out reads return nothing rather than querying', async () => {
  assert.deepEqual(await storage.loadWritings(null, null), []);
  assert.deepEqual(await storage.loadRecordings(null, null), []);
  assert.equal(await storage.writingDoneForWeek(null, null, 4), false);
});

/**
 * The indicator has one job: never claim a save that has not happened. It lives
 * here because it is the same promise as the storage layer, and it is asserted
 * from source because the hook imports React.
 */
test('the save label only says Saved when the server has the words', () => {
  const source = readFileSync(new URL('../../components/labs/useWorkDraft.ts', import.meta.url), 'utf8');
  const label = source.slice(source.indexOf('export function saveLabel'));

  assert.match(label, /LEARNER_SAVE_STATES\.saving/);
  assert.match(label, /LEARNER_MESSAGES\.saveFailed/);
  assert.match(label, /Not saved — sign in to keep this on your other devices/);
  assert.match(label, /LEARNER_MESSAGES\.saved\} \(\$\{hh\}:\$\{mm\}\)/);
  // "Check your connection" is only for a failed save. Before the first save
  // there is nothing to warn about, so the label is blank.
  assert.match(label, /if \(state === 'idle'\) return '';/);
  const idleBranch = label.slice(label.indexOf("if (state === 'idle')"), label.indexOf("if (state === 'saving')"));
  assert.doesNotMatch(idleBranch, /saveFailed|connection/);
  // A signed-in learner with no saved draft starts idle, not 'saved': the first
  // paint must not show a tick before any request has succeeded.
  assert.match(source, /signedIn \? \(initialDraft \? 'saved' : 'idle'\) : 'signed-out'/);
  // A failed request is reported, never swallowed into a success state.
  assert.doesNotMatch(label, /if \(state === 'saved'\)[\s\S]{0,120}offline/);
});
