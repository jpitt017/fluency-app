// "Delete my learning data" on device A, then device B (same account) keeps
// recording on its week page. Live incident 2026-12-18: B got 409
// [upload-epoch] "epoch_changed" from /api/speaking/evaluate, a reload did not
// help, and only clearing site data did. These tests pin the fix end to end
// with fake clients only — nothing here talks to a real database.
import { weekAccessFor } from '../helpers/week-access.mjs';
import assert from 'node:assert/strict';
import { groqClientModules } from '../helpers/groq-client-modules.mjs';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
import * as epoch from '../../lib/b1b2/deletion-epoch.mjs';
import * as partitionedAuthCookies from '../../lib/auth/partitioned-auth-cookies.mjs';
import { weekSavedSpeakingItems } from '../../lib/curriculum/week-saved-speaking.mjs';
import * as deletedElsewhere from '../../lib/b1b2/data-deleted-elsewhere.mjs';
import { explicitEpochWasReplaced, requireCurrentDeletionGeneration } from '../../lib/b1b2/deletion-generation.mjs';

const require = createRequire(import.meta.url);
const { NextRequest, NextResponse } = require('next/server');
const USER = '11111111-1111-4111-8111-111111111111';
const OLD = '33333333-3333-4333-8333-333333333333';
const NEW = '44444444-4444-4444-8444-444444444444';
const cookieFor = (gen) => `${epoch.DELETION_EPOCH_COOKIE}=${USER}.${gen}`;

function loadTs(file, modules, globals = {}) {
  const compiled = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, { exports, Headers, URL, Request, Response, console, ...globals, require(name) {
    if (!(name in modules)) throw new Error(`Unexpected module ${name}`);
    return modules[name];
  } });
  return exports;
}

test('the server-loaded page epoch wins over a duplicated, stale epoch cookie', async () => {
  // Chrome can hold a Partitioned and an unpartitioned copy; the old one first.
  const duplicated = `${cookieFor(OLD)}; sb-x=1; ${cookieFor(NEW)}`;
  assert.deepEqual(epoch.cookieDeletionGenerations(duplicated), [OLD, NEW]);
  assert.equal(epoch.browserDeletionGeneration(duplicated), OLD, 'the cookie alone reads the stale copy — the bug');
  const token = epoch.setPageDeletionGeneration(NEW.toUpperCase());
  try {
    assert.equal(epoch.pageDeletionGeneration(), NEW);
    // Every recorder calls browserDeletionGeneration() with no argument.
    const globalDocument = globalThis.document;
    globalThis.document = { cookie: duplicated };
    try { assert.equal(epoch.browserDeletionGeneration(), NEW); }
    finally { globalThis.document = globalDocument; }
    const seen = [];
    const fetch = epoch.browserDeletionFetch(async (_url, init) => { seen.push(new Headers(init.headers)); return { ok: true }; },
      'https://fixture.supabase.co', () => duplicated);
    await fetch('https://fixture.supabase.co/rest/v1/week_input_answers', { method: 'POST' });
    await fetch('https://fixture.supabase.co/rest/v1/week_input_answers', { method: 'POST', headers: { [epoch.DELETION_EPOCH_HEADER]: OLD } });
    assert.equal(seen[0].get(epoch.DELETION_EPOCH_HEADER), NEW);
    assert.equal(seen[1].get(epoch.DELETION_EPOCH_HEADER), OLD, 'an epoch pinned at a workflow start is kept');
  } finally {
    epoch.clearPageDeletionGeneration(token);
  }
  assert.equal(epoch.pageDeletionGeneration(), null);
  assert.equal(epoch.setPageDeletionGeneration('not-a-uuid') > 0, true);
  assert.equal(epoch.pageDeletionGeneration(), null, 'an invalid value never becomes the page epoch');
  const first = epoch.setPageDeletionGeneration(OLD);
  epoch.setPageDeletionGeneration(NEW);
  epoch.clearPageDeletionGeneration(first);
  assert.equal(epoch.pageDeletionGeneration(), NEW, 'an older unmount does not clear the newer page value');
  epoch.clearPageDeletionGeneration();
});

function proxyFixture(generation) {
  return loadTs('src/proxy.ts', {
    'next/server': { NextResponse },
    '@/lib/b1b2/deletion-epoch.mjs': epoch,
    '@/lib/auth/partitioned-auth-cookies.mjs': partitionedAuthCookies,
    '@supabase/ssr': { createServerClient: () => ({
      auth: { getUser: async () => ({ data: { user: { id: USER } } }) },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { data_deletion_generation: generation() }, error: null }) }) }) }),
    }) },
  }, { process: { env: { NEXT_PUBLIC_SUPABASE_URL: 'https://fixture.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'fixture' } } }).proxy;
}
const page = (path, headers = {}, value = cookieFor(OLD)) => new NextRequest(`https://app.example.test${path}`, {
  headers: { cookie: `sb-test-auth-token=s; ${value}`, ...headers },
});
const setCookies = (response) => response.headers.getSetCookie().filter((line) => line.startsWith(`${epoch.DELETION_EPOCH_COOKIE}=`));

test('a top-level page never gets a Partitioned epoch copy, and an old one is expired', async () => {
  const proxy = proxyFixture(() => NEW);
  // Arriving from a link in another site: sec-fetch-site is cross-site, but
  // the page is top-level. It used to get a second, Partitioned cookie.
  const linked = await proxy(page('/week/1', { 'sec-fetch-site': 'cross-site', 'sec-fetch-dest': 'document' }));
  const lines = setCookies(linked);
  assert.equal(lines.length, 2);
  assert.match(lines[0], new RegExp(`^${epoch.DELETION_EPOCH_COOKIE}=${encodeURIComponent(`${USER}.${NEW}`).replace(/\./g, '\\.')}`));
  assert.doesNotMatch(lines[0], /Partitioned/i);
  assert.match(lines[0], /SameSite=lax/i);
  assert.equal(lines[1], epoch.STALE_PARTITIONED_EPOCH_COOKIE);
  assert.match(lines[1], /Max-Age=0/);
  assert.match(lines[1], /Partitioned/);
  // A reload on the same site: one fresh cookie, the stale copy expired again.
  const reload = setCookies(await proxy(page('/week/1', { 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': 'document' })));
  assert.equal(reload.length, 2);
  // A document actually framed by another site keeps its Partitioned cookie.
  const framed = setCookies(await proxy(page('/week/1', { 'sec-fetch-site': 'cross-site', 'sec-fetch-dest': 'iframe' })));
  assert.equal(framed.length, 1);
  assert.match(framed[0], /Partitioned/i);
  assert.match(framed[0], /SameSite=none/i);
});

test('the server loader reads the epoch from profiles on each render, and fails soft', async () => {
  let generation = OLD;
  let reads = 0;
  let failure = null;
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: USER } } }) },
    from: (table) => {
      assert.equal(table, 'profiles');
      return { select: (columns) => {
        assert.equal(columns, 'data_deletion_generation,data_deletion_completed_at');
        return { eq: (_c, id) => ({ maybeSingle: async () => {
          assert.equal(id, USER);
          reads += 1;
          return failure ? { data: null, error: failure } : { data: { data_deletion_generation: generation, data_deletion_completed_at: generation === NEW ? '2026-12-18T20:40:00Z' : null }, error: null };
        } }) };
      } };
    },
  };
  let serverClient = client;
  const { loadPageDeletionEpoch } = loadTs('lib/b1b2/page-deletion-epoch.ts', {
    'server-only': {},
    '@/utils/supabase/server': { createServerSupabase: async () => serverClient },
    './deletion-epoch.mjs': epoch,
  });
  const plain = async () => JSON.parse(JSON.stringify(await loadPageDeletionEpoch()));
  assert.deepEqual(await plain(), { generation: OLD, completedAt: null });
  generation = NEW; // device A deletes
  assert.deepEqual(await plain(), { generation: NEW, completedAt: '2026-12-18T20:40:00Z' });
  assert.equal(reads, 2, 'no caching between renders');
  failure = { code: '42703' };
  assert.equal(await loadPageDeletionEpoch(), null);
  serverClient = null;
  assert.equal(await loadPageDeletionEpoch(), null);
});

test('every page that records or saves learner work renders the server epoch', () => {
  for (const file of ['src/app/week/[n]/page.tsx', 'src/app/week/[n]/[task]/page.tsx', 'src/app/labs/page.tsx', 'src/app/labs/[tool]/page.tsx', 'src/app/review/page.tsx', 'src/app/onboarding/placement/page.tsx']) {
    const source = readFileSync(file, 'utf8');
    assert.match(source, /loadPageDeletionEpoch\(\)/, file);
    assert.match(source, /<DeletionEpochSync generation=\{deletionEpoch\?\.generation \?\? null\} completedAt=\{deletionEpoch\?\.completedAt \?\? null\} \/>/, file);
  }
  // One layout per page now, with or without activities, so one sync each.
  for (const file of ['src/app/week/[n]/page.tsx', 'src/app/week/[n]/[task]/page.tsx']) {
    const week = readFileSync(file, 'utf8');
    assert.equal(week.match(/<DeletionEpochSync /g).length, week.match(/<main /g).length, file);
    assert.match(week, /export const dynamic = 'force-dynamic'/, file);
  }
  const sync = readFileSync('components/b1b2/DeletionEpochSync.tsx', 'utf8');
  assert.match(sync, /useLayoutEffect/);
  assert.match(sync, /clearPageDeletionGeneration\(token\)/);
});

test('the week page lists speaking saved on another device, as My work does', () => {
  const items = weekSavedSpeakingItems([
    { recordingUrl: '/api/week/speaking/take/a', source: 'week', kind: 'take', transcript: 'Part 2 take', feedback: null, createdAt: '2026-12-18T10:00:00Z' },
    { recordingUrl: '', source: 'labs', kind: 'attempt', transcript: 'I live in Girona.', feedback: { partType: 'questions_about_you' }, createdAt: '2026-12-18T20:45:00Z' },
    { recordingUrl: '/api/speaking/part3/turn/x', source: 'labs', kind: 'part3', transcript: 'I think the park.', feedback: null, createdAt: '2026-12-18T20:46:00Z' },
    { recordingUrl: '/api/checkpoints/recording/z', source: 'labs', kind: 'attempt', transcript: '', feedback: { partType: 'follow_up' }, createdAt: '2026-12-18T20:47:00Z' },
    { recordingUrl: '', source: 'labs', kind: 'attempt', transcript: '   ', feedback: null, createdAt: '2026-12-18T20:48:00Z' },
  ]);
  assert.deepEqual(items.map((item) => item.label), ['Part 4 answer', 'Part 3 turn', 'Part 1 answer']);
  assert.equal(items[0].href, '/api/checkpoints/recording/z');
  assert.equal(items[2].href, null);
  assert.equal(items[2].transcript, 'I live in Girona.');
  const week = readFileSync('src/app/week/[n]/[task]/page.tsx', 'utf8');
  assert.match(week, /<WeekSavedSpeaking items=\{weekSavedSpeakingItems\(savedWork\.recordings\)\} \/>/);
});

class MemoryStorage {
  constructor(entries = {}) { this.map = new Map(Object.entries(entries)); }
  get length() { return this.map.size; }
  key(index) { return [...this.map.keys()][index] ?? null; }
  getItem(key) { return this.map.has(key) ? this.map.get(key) : null; }
  setItem(key, value) { this.map.set(key, String(value)); }
  removeItem(key) { this.map.delete(key); }
}

test('only a completed deletion elsewhere maps to the "reload" answer', () => {
  const stale = (reason) => Object.assign(new Error('x'), { code: 'upload_epoch_stale', reason });
  const changed = deletedElsewhere.uploadEpochFailure(stale('epoch_changed'), 'Refresh, please.');
  assert.equal(changed.status, 409);
  assert.deepEqual({ ...changed.body }, { error: 'Your learning data was deleted on another device. Please reload to start again.', code: 'data_deleted_elsewhere' });
  for (const reason of ['no_explicit_epoch', 'owner_unverified', 'no_epoch_after_deletion', undefined]) {
    const other = deletedElsewhere.uploadEpochFailure(stale(reason), 'Refresh, please.');
    assert.equal(other.status, 409);
    assert.equal(other.body.code, undefined, String(reason));
    assert.equal(other.body.error, 'Refresh, please.');
  }
  const down = deletedElsewhere.uploadEpochFailure(Object.assign(new Error('x'), { code: 'upload_epoch_unavailable', reason: 'epoch_changed' }));
  assert.equal(down.status, 503, 'a server problem is never reported as a deletion');
  assert.equal(down.body.code, undefined);
  assert.equal(deletedElsewhere.isDataDeletedElsewhere(409, changed.body), true);
  assert.equal(deletedElsewhere.isDataDeletedElsewhere(503, changed.body), false);
  assert.equal(deletedElsewhere.isDataDeletedElsewhere(409, { error: 'x' }), false);
  assert.equal(deletedElsewhere.isDataDeletedElsewhere(409, null), false);
});

test('the notice clears this page\'s stored learner state and the epoch cookie, once, and keeps preferences', () => {
  const local = new MemoryStorage({
    'fluency:writing-draft:week:1': JSON.stringify({ text: 'Dear Sam', planNotes: [], updatedAt: '2026-12-18T20:00:00Z', generation: OLD }),
    [`fluency:grammar-position:v1:user:${USER}:week-1`]: '{"item":"g3"}',
    'fluency:steps:week-1-speaking': '["plan"]',
    'fluency:listening-trial-plays:week-1': '2',
    'fluency:more-feedback-open': '1',
    [`learning-data-deletion:${USER}`]: 'receipt',
  });
  const session = new MemoryStorage({ 'fluency:writing-draft:labs:none': '{}' });
  const cookies = [];
  const doc = { set cookie(value) { cookies.push(value); }, get cookie() { return ''; } };
  local.setItem('fluency:grammar-position:v1:user:another-learner:week-1', '{"item":"g1"}');
  const removed = deletedElsewhere.clearLearnerBrowserState({ storages: [local, session], doc, secure: true });
  assert.equal(removed.length, 4);
  // Grammar positions are per learner: the generic clear never touches any
  // account's (DeleteDataButton clears the deleting learner's own).
  assert.deepEqual([...local.map.keys()].sort(), [
    `fluency:grammar-position:v1:user:${USER}:week-1`,
    'fluency:grammar-position:v1:user:another-learner:week-1',
    'fluency:more-feedback-open',
    `learning-data-deletion:${USER}`,
  ]);
  assert.equal(session.length, 0);
  assert.equal(cookies.length, 2);
  assert.ok(cookies.every((line) => line.startsWith(`${epoch.DELETION_EPOCH_COOKIE}=;`) && /Max-Age=0/.test(line)));
  assert.match(cookies[1], /Partitioned/);
  // Never throws, even with storage that refuses every call.
  const hostile = { get length() { throw new Error('denied'); }, key() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };
  assert.deepEqual(deletedElsewhere.clearLearnerBrowserState({ storages: [hostile, null], doc: { set cookie(_v) { throw new Error('off'); } } }), []);
});

test('announcing dispatches the page event every time and clears stored state only once', () => {
  const events = [];
  const target = { dispatchEvent: (event) => { events.push(event.type); return true; } };
  const globalWindow = globalThis.window;
  const store = new MemoryStorage({ 'fluency:writing-draft:week:2': '{}' });
  globalThis.window = { localStorage: store, sessionStorage: new MemoryStorage() };
  try {
    deletedElsewhere.resetDataDeletedElsewhereForTests();
    deletedElsewhere.announceDataDeletedElsewhere(target);
    assert.equal(store.length, 0);
    store.setItem('fluency:writing-draft:week:2', '{"text":"new words after the notice"}');
    deletedElsewhere.announceDataDeletedElsewhere(target);
    assert.equal(store.length, 1, 'a second announcement does not wipe work typed since');
    assert.deepEqual(events, [deletedElsewhere.DATA_DELETED_ELSEWHERE_EVENT, deletedElsewhere.DATA_DELETED_ELSEWHERE_EVENT]);
  } finally {
    globalThis.window = globalWindow;
    deletedElsewhere.resetDataDeletedElsewhereForTests();
  }
});

test('the Part 2 capture fence refuses a replaced epoch with one marker read and accepts the current one', async () => {
  let reads = 0;
  const admin = { from: (table) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => {
    if (table === 'profiles') { reads += 1; return { data: { data_deletion_generation: NEW, data_deletion_completed_at: '2026-12-18T20:40:00Z' }, error: null }; }
    return { data: { enforce_legacy_fence: true }, error: null };
  } }) }) }) };
  const h = (generation) => new Headers({ [epoch.DELETION_OWNER_HEADER]: USER, [epoch.DELETION_EPOCH_HEADER]: generation, [epoch.DELETION_UPLOAD_EXPLICIT_HEADER]: '1' });
  await assert.rejects(requireCurrentDeletionGeneration(admin, USER, h(OLD)), (error) => error.code === 'upload_epoch_stale' && error.reason === 'epoch_changed');
  assert.equal(reads, 1);
  assert.equal(await requireCurrentDeletionGeneration(admin, USER, h(NEW)), NEW);
  const oldSchema = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { code: '42703' } }) }) }) }) };
  assert.equal(await requireCurrentDeletionGeneration(oldSchema, USER, h(OLD)), null, '0080 keeps working');
});

test('draft autosave is refused only for an explicit epoch a deletion replaced', async () => {
  let current = NEW;
  let error = null;
  const client = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => (error ? { data: null, error } : { data: { data_deletion_generation: current }, error: null }) }) }) }) };
  const h = (generation, explicit = '1') => new Headers({ [epoch.DELETION_OWNER_HEADER]: USER, [epoch.DELETION_EPOCH_HEADER]: generation, [epoch.DELETION_UPLOAD_EXPLICIT_HEADER]: explicit });
  assert.equal(await explicitEpochWasReplaced(client, USER, h(OLD)), true);
  assert.equal(await explicitEpochWasReplaced(client, USER, h(NEW)), false);
  assert.equal(await explicitEpochWasReplaced(client, USER, h(OLD, '0')), false, 'an old page without an explicit epoch saves as before');
  error = { code: 'PGRST301' };
  assert.equal(await explicitEpochWasReplaced(client, USER, h(OLD)), false, 'a read problem never blocks saving');
  assert.equal(await explicitEpochWasReplaced(null, USER, h(OLD)), false);
  current = OLD; error = null;
  assert.equal(await explicitEpochWasReplaced(client, USER, h(OLD)), false);
  const route = readFileSync('src/app/api/writing/draft/route.ts', 'utf8');
  assert.ok(route.indexOf('explicitEpochWasReplaced(') < route.indexOf('saveDraft(supabase'), 'checked before anything is written');
  assert.match(route, /code: DATA_DELETED_ELSEWHERE/);
});

test('every recorder and saver on these pages turns the code into the page notice', () => {
  const wiring = {
    'components/labs/SpeakingLab.tsx': /noticeDataDeletedElsewhere\(response\.status, data\)/,
    'components/labs/ConversationalSpeakingLab.tsx': /noticeDataDeletedElsewhere\(res\.status, data\)/,
    'components/b1b2/WeekSpeakingSupport.tsx': /noticeDataDeletedElsewhere\(response\.status, data\)/,
    'components/b1b2/MediationTask.tsx': /noticeDataDeletedElsewhere\(transcription\.status, data\)/,
    'components/labs/useWorkDraft.ts': /noticeDataDeletedElsewhere\(response\.status, data\)/,
    'lib/b1b2/speech.ts': /noticeDataDeletedElsewhere\(409/,
  };
  for (const [file, pattern] of Object.entries(wiring)) assert.match(readFileSync(file, 'utf8'), pattern, file);
  const layout = readFileSync('src/app/layout.tsx', 'utf8');
  assert.match(layout, /<DataDeletedElsewhereNotice \/>/);
  const notice = readFileSync('components/b1b2/DataDeletedElsewhereNotice.tsx', 'utf8');
  assert.match(notice, /role="alert"/);
  assert.match(notice, /window\.location\.reload\(\)/);
  assert.match(notice, />Reload</);
  for (const route of ['src/app/api/speaking/evaluate/route.ts', 'src/app/api/speaking/transcribe/route.ts',
    'src/app/api/speaking/part3/turn/route.ts', 'src/app/api/speaking/improved-tts/route.ts']) {
    const source = readFileSync(route, 'utf8');
    assert.match(source, /uploadEpochFailure\(error, '/, route);
    assert.match(source, /NextResponse\.json\(epochFailure\.body/, route);
  }
  const capture = readFileSync('src/app/api/week/speaking/capture/route.ts', 'utf8');
  assert.match(capture, /reason !== 'epoch_changed'\) throw error;/, 'other stale cases keep the contract 503');
  assert.match(capture, /NextResponse\.json\(epochFailure\.body/);
});

test('a local writing backup from before a deletion is dropped, a current one kept', () => {
  const token = epoch.setPageDeletionGeneration(NEW, '2026-12-18T20:40:00Z');
  try {
    assert.equal(epoch.pageDeletionCompletedAt(), '2026-12-18T20:40:00Z');
    assert.equal(epoch.storedCopyIsCurrent({ generation: OLD, updatedAt: '2026-12-18T21:00:00Z' }), false);
    assert.equal(epoch.storedCopyIsCurrent({ generation: NEW, updatedAt: '2026-12-18T10:00:00Z' }), true);
    // Copies made by older code carry no generation: judge by their time.
    assert.equal(epoch.storedCopyIsCurrent({ updatedAt: '2026-12-18T20:00:00Z' }), false);
    assert.equal(epoch.storedCopyIsCurrent({ updatedAt: '2026-12-18T20:50:00Z' }), true);
    assert.equal(epoch.storedCopyIsCurrent({ updatedAt: 'garbage' }), false);
  } finally { epoch.clearPageDeletionGeneration(token); }
  // Without a server epoch (signed out, offline, old schema) the backup stays.
  assert.equal(epoch.storedCopyIsCurrent({ generation: OLD, updatedAt: '2026-12-18T20:00:00Z' }), true);
  const never = epoch.setPageDeletionGeneration(NEW, null);
  try { assert.equal(epoch.storedCopyIsCurrent({ updatedAt: '2020-01-01T00:00:00Z' }), true, 'no deletion ever: keep'); }
  finally { epoch.clearPageDeletionGeneration(never); }
  const hook = readFileSync('components/labs/useWorkDraft.ts', 'utf8');
  assert.match(hook, /if \(local && !storedCopyIsCurrent\(local\)\) \{\n\s+clearLocalDraft\(focus, weekNumber\);/);
  assert.match(hook, /\.\.\.\(generation \? \{ generation \} : \{\}\)/);
});

test('the device that deletes clears its own stored state, only after the server confirms', () => {
  const source = readFileSync('components/b1b2/DeleteDataButton.tsx', 'utf8');
  const confirmed = source.indexOf('if (!res.ok || !data?.deleted)');
  const cleared = source.indexOf('clearLearnerBrowserState();');
  const refreshed = source.indexOf('router.refresh();');
  assert.ok(confirmed > 0 && cleared > confirmed, 'nothing is cleared before the deletion is confirmed');
  assert.ok(refreshed > cleared, 'the refresh after clearing fetches the new epoch');
  assert.match(source.slice(cleared - 400, cleared), /if \(!data\.alreadyCompleted\)/, 'a replayed receipt for an older deletion keeps newer local work');
  // The deletion receipt is not in the cleared prefixes: it is removed on its own.
  assert.ok(!deletedElsewhere.LEARNER_STORAGE_PREFIXES.some((prefix) => 'learning-data-deletion:x'.startsWith(prefix)));
  assert.ok(!deletedElsewhere.LEARNER_STORAGE_PREFIXES.some((prefix) => 'fluency:grammar-position:v1:user:x:'.startsWith(prefix)),
    'another learner\'s grammar positions survive (grammar-item-position.spec.mjs)');
  assert.match(source, /clearGrammarPositions\(window\.localStorage, userId\)/);
});

// ---------------------------------------------------------------------------
// The epoch only changes on a real deletion.
// ---------------------------------------------------------------------------
import { readdirSync } from 'node:fs';
import * as recordingRetention from '../../lib/b1b2/recording-retention.mjs';
import * as speakingPart3 from '../../lib/b1b2/speaking-part3.mjs';
import * as weekSpeakingRecordings from '../../lib/b1b2/week-speaking-recordings.mjs';
import * as schemaCompat from '../../lib/b1b2/schema-compat.mjs';
import * as verbatimTranscription from '../../lib/b1b2/verbatim-transcription.mjs';
import * as learnerTranscription from '../../lib/b1b2/learner-transcription.mjs';
import * as pronunciationFlags from '../../lib/b1b2/pronunciation-flags.mjs';
import * as pronunciationSupport from '../../lib/curriculum/pronunciation-support.mjs';
import * as deletionGeneration from '../../lib/b1b2/deletion-generation.mjs';

test('the only write to a profile\'s generation is the rotation after a completed deletion', () => {
  const dir = 'supabase-b1-b2/migrations';
  const writes = [];
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.sql')).sort()) {
    const sql = readFileSync(`${dir}/${file}`, 'utf8');
    for (const match of sql.matchAll(/update\s+public\.profiles\s+set[^;]*data_deletion_generation\s*=/gi)) writes.push({ file, index: match.index, sql });
  }
  assert.equal(writes.length, 1, writes.map((write) => write.file).join(', '));
  const [{ file, index, sql }] = writes;
  assert.equal(file, '0081_retryable_learning_data_deletion.sql');
  const fnStart = sql.lastIndexOf('create or replace function public.finish_week_speaking_deletion', index);
  assert.ok(fnStart > 0, 'the rotation sits inside finish_week_speaking_deletion');
  const body = sql.slice(fnStart, index);
  assert.match(body, /result := public\.delete_my_learning_data\(\);/);
  assert.match(body, /if result->>'deleted' <> 'true' then raise exception/, 'no rotation unless the deletion really completed');
  assert.match(body, /Deletion lease expired/, 'a lapsed or foreign lease cannot rotate it');
  assert.match(sql.slice(index, index + 200), /data_deletion_generation = gen_random_uuid\(\), data_deletion_completed_at = clock_timestamp\(\)/);
  // No later migration redefines that function (0103 only pins search_path).
  for (const later of readdirSync(dir).filter((name) => name.endsWith('.sql') && name > file)) {
    assert.doesNotMatch(readFileSync(`${dir}/${later}`, 'utf8'), /create (or replace )?function public\.finish_week_speaking_deletion/i, later);
  }
  // And a learner's own session cannot change the marker directly.
  assert.match(sql, /new\.data_deletion_generation is distinct from old\.data_deletion_generation[\s\S]*?Deletion security markers cannot be changed directly/);
});

test('no app code writes a profile generation; the browser only ever forgets one', () => {
  const roots = ['src', 'lib', 'components', 'utils'];
  const files = [];
  const walk = (path) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const next = `${path}/${entry.name}`;
      if (entry.isDirectory()) walk(next);
      else if (/\.(?:ts|tsx|mjs)$/.test(entry.name) && !entry.name.endsWith('.d.mts')) files.push(next);
    }
  };
  roots.forEach(walk);
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /from\(['"]profiles['"]\)\s*\.\s*(?:update|upsert|insert)\([^)]*data_deletion_generation/s, file);
    if (file !== 'lib/b1b2/retryable-data-deletion.mjs') {
      assert.doesNotMatch(source, /['"]finish_week_speaking_deletion['"]/, `${file}: only the deletion worker finishes a deletion`);
    }
  }
  // The proxy and the page loader only select it.
  for (const file of ['src/proxy.ts', 'lib/b1b2/page-deletion-epoch.ts']) {
    const source = readFileSync(file, 'utf8');
    assert.match(source, /\.select\('data_deletion_generation/);
    assert.doesNotMatch(source, /\.(?:update|upsert|insert)\(/);
  }
  // Handling epoch_changed clears the cookie (Max-Age=0); it never sets one.
  const client = readFileSync('lib/b1b2/data-deleted-elsewhere.mjs', 'utf8');
  for (const line of client.match(/doc\.cookie = `[^`]*`/g)) assert.match(line, /=; Path=\/; Max-Age=0/);
});

/** An in-memory account shared by two devices, behind the app's real code. */
function sharedAccount() {
  const db = {
    generation: OLD, completedAt: null,
    speaking_attempts: [{ id: 'a-before', user_id: USER, week_number: 1, source: 'labs', transcript: 'Before the deletion.', feedback: { partType: 'questions_about_you' }, audio_path: null, created_at: '2026-12-18T19:00:00Z' }],
  };
  const query = (table) => {
    const filters = [];
    const chain = {
      select: () => chain, order: () => chain, limit: () => chain, in: () => chain,
      eq: (column, value) => { filters.push([column, value]); return chain; },
      maybeSingle: async () => (table === 'profiles'
        ? { data: { data_deletion_generation: db.generation, data_deletion_completed_at: db.completedAt }, error: null }
        : { data: { enforce_legacy_fence: true }, error: null }),
      then: (resolve) => resolve({
        data: (db[table] ?? []).filter((row) => filters.every(([column, value]) => row[column] === value)), error: null,
      }),
    };
    return chain;
  };
  const client = { auth: { getUser: async () => ({ data: { user: { id: USER } } }) }, from: query };
  return {
    db, client,
    /** "Delete my learning data" finishing on device A (the worker RPC's effect). */
    deleteOnDeviceA() {
      db.speaking_attempts = [];
      db.generation = NEW;
      db.completedAt = '2026-12-18T20:40:00Z';
    },
    /** A recording made on the computer afterwards. */
    recordOnDeviceA(transcript) {
      db.speaking_attempts.push({ id: 'a-after', user_id: USER, week_number: 1, source: 'labs', transcript, feedback: { partType: 'follow_up' }, audio_path: null, created_at: '2026-12-18T20:45:00Z' });
    },
  };
}

/** A phone: its own cookie jar (two copies, as Chrome kept) and localStorage. */
function phone() {
  const jar = { plain: `${USER}.${OLD}`, partitioned: `${USER}.${OLD}` };
  return {
    jar,
    storage: new MemoryStorage({
      'fluency:writing-draft:week:1': JSON.stringify({ text: 'Old essay', planNotes: [], updatedAt: '2026-12-18T19:30:00Z' }),
      'fluency:steps:week-1-speaking': '["plan"]',
    }),
    cookieHeader() {
      return [jar.partitioned && `${epoch.DELETION_EPOCH_COOKIE}=${jar.partitioned}`, jar.plain && `${epoch.DELETION_EPOCH_COOKIE}=${jar.plain}`].filter(Boolean).join('; ');
    },
    /** Apply the proxy's Set-Cookie lines like a browser with CHIPS. */
    receive(response) {
      for (const line of response.headers.getSetCookie()) {
        if (!line.startsWith(`${epoch.DELETION_EPOCH_COOKIE}=`)) continue;
        const value = decodeURIComponent(line.slice(epoch.DELETION_EPOCH_COOKIE.length + 1).split(';')[0]);
        const key = /;\s*Partitioned/i.test(line) ? 'partitioned' : 'plain';
        jar[key] = /Max-Age=0/i.test(line) ? '' : value;
      }
    },
  };
}

test('delete on device A → device B reload → week page shows server state and recording succeeds', async () => {
  const account = sharedAccount();
  const b = phone();
  const proxy = loadTs('src/proxy.ts', {
    'next/server': { NextResponse }, '@/lib/b1b2/deletion-epoch.mjs': epoch,
    '@/lib/auth/partitioned-auth-cookies.mjs': partitionedAuthCookies,
    '@supabase/ssr': { createServerClient: () => account.client },
  }, { process: { env: { NEXT_PUBLIC_SUPABASE_URL: 'https://fixture.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'fixture' } } }).proxy;
  const { loadPageDeletionEpoch } = loadTs('lib/b1b2/page-deletion-epoch.ts', {
    'server-only': {}, '@/utils/supabase/server': { createServerSupabase: async () => account.client }, './deletion-epoch.mjs': epoch,
  });
  const { loadRecordings } = loadTs('lib/curriculum/work-storage.ts', {
    'server-only': {}, '@/lib/b1b2/schema-compat.mjs': schemaCompat,
    '@/lib/b1b2/recording-retention.mjs': recordingRetention, '@/lib/b1b2/speaking-part3.mjs': speakingPart3, '@/lib/b1b2/week-speaking-recordings.mjs': weekSpeakingRecordings,
  });
  let routeReachedAudio = false;
  let reachedQuota = 0;
  const evaluate = loadTs('src/app/api/speaking/evaluate/route.ts', {
    'next/server': { NextResponse: { json: (body, init = {}) => ({ body, status: init.status ?? 200 }) } },
    ...groqClientModules(),
    '@/utils/supabase/server': { createServerSupabase: async () => account.client },
    '@/utils/supabase/admin': { createAdminSupabase: () => account.client },
    '@/lib/b1b2/deletion-generation.mjs': deletionGeneration,
    '@/lib/b1b2/data-deleted-elsewhere.mjs': deletedElsewhere,
    // The step right after the epoch gate and the audio checks. Stopping here
    // keeps the test off any AI provider; the E2E spec covers a real save.
    '@/lib/curriculum/week-access': weekAccessFor(1),
    '@/lib/b1b2/ai-guard': { enforceAiUsage: async () => { reachedQuota += 1; return { allowed: false, userId: USER, response: { status: 299, body: { reached: 'ai-quota' } } }; } },
    '@/lib/b1b2/feedback-schema': {}, '@/lib/b1b2/speaking-evaluation': {}, '@/lib/b1b2/model-marks.mjs': {},
    '@/lib/b1b2/speaking-feedback.mjs': {}, '@/lib/b1b2/observability': { logAiRequest: async () => {}, logTranscriptionBackup: async () => {} },
    '@/lib/b1b2/provider-failure-response': { providerFailureResponse: async ({ error }) => { throw error; } },
    '@/lib/curriculum/learner-week': {}, '@/lib/curriculum/syllabus': { getWeek: () => null },
    '@/lib/curriculum/week-speaking-support': {}, '@/lib/curriculum/week-models': {},
    '@/lib/b1b2/prompt-guard': { sanitizeLearnerText: () => ({ text: '' }) },
    '@/lib/b1b2/talk-length.mjs': { talkPartLabel: () => '' },
    '@/lib/b1b2/speaking-part3.mjs': speakingPart3, '@/lib/b1b2/part3-feedback.mjs': { buildPart3Feedback: () => ({}) },
    '@/lib/b1b2/verbatim-transcription.mjs': verbatimTranscription, '@/lib/b1b2/learner-transcription.mjs': learnerTranscription,
    '@/lib/b1b2/pronunciation-flags.mjs': pronunciationFlags, '@/lib/curriculum/pronunciation-support.mjs': pronunciationSupport,
    '@/lib/curriculum/learner-grammar': { learnerGrammar: () => null },
  }, { process: { env: {} }, console: { ...console, error: () => {} } }).POST;

  /** Device B opens /week/1: proxy, then the page's own server reads. */
  async function openWeekPage() {
    const response = await proxy(new NextRequest('https://app.example.test/week/1', {
      headers: { cookie: `sb-test-auth-token=s; ${b.cookieHeader()}`, 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': 'document' },
    }));
    b.receive(response);
    const pageEpoch = await loadPageDeletionEpoch();
    epoch.setPageDeletionGeneration(pageEpoch?.generation, pageEpoch?.completedAt); // DeletionEpochSync
    const rows = JSON.parse(JSON.stringify(await loadRecordings(account.client, USER, { weekNumber: 1, limit: 20 })));
    const saved = weekSavedSpeakingItems(rows);
    return { pageEpoch, saved };
  }
  /** Press Record → Stop on the week page: the recorder pins the epoch at start. */
  async function recordOnB() {
    const pinned = epoch.browserDeletionGeneration();
    // The proxy forwards an explicit, owner-bound epoch for this POST.
    const forwarded = await proxy(new NextRequest('https://app.example.test/api/speaking/evaluate', {
      method: 'POST', headers: { cookie: `sb-test-auth-token=s; ${b.cookieHeader()}`, [epoch.DELETION_EPOCH_HEADER]: pinned },
    }));
    const headers = new Headers({ 'content-type': 'multipart/form-data' });
    for (const name of [epoch.DELETION_OWNER_HEADER, epoch.DELETION_EPOCH_HEADER, epoch.DELETION_UPLOAD_EXPLICIT_HEADER]) {
      headers.set(name, forwarded.headers.get(`x-middleware-request-${name}`));
    }
    const response = await evaluate({ headers, formData: async () => {
      routeReachedAudio = true; // the epoch gate let the recording through
      return { get: (key) => (key === 'audio' ? new File(['synthetic'], 'a.webm', { type: 'audio/webm' }) : null) };
    } });
    return { pinned, response };
  }

  const globalWindow = globalThis.window;
  const events = [];
  globalThis.window = { localStorage: b.storage, sessionStorage: new MemoryStorage(), dispatchEvent: (event) => events.push(event.type) };
  deletedElsewhere.resetDataDeletedElsewhereForTests();
  try {
    // 1. Device B has the week page open from before the deletion.
    const before = await openWeekPage();
    assert.equal(before.pageEpoch.generation, OLD);
    assert.deepEqual(before.saved.map((item) => item.transcript), ['Before the deletion.']);

    // 2. Device A deletes the learning data, then records on the computer.
    account.deleteOnDeviceA();
    account.recordOnDeviceA('Recorded on the computer.');

    // 3. B records on the page it already had open: refused, and told why.
    const stale = await recordOnB();
    assert.equal(stale.pinned, OLD);
    assert.equal(routeReachedAudio, false, 'old audio is never read');
    assert.equal(reachedQuota, 0, 'and never charges quota or reaches AI');
    assert.equal(stale.response.status, 409);
    assert.equal(stale.response.body.code, 'data_deleted_elsewhere');
    assert.equal(stale.response.body.error, 'Your learning data was deleted on another device. Please reload to start again.');
    // The recorder hands it to the page notice: stored state is cleared.
    assert.equal(deletedElsewhere.noticeDataDeletedElsewhere(stale.response.status, stale.response.body), true);
    assert.deepEqual(events, [deletedElsewhere.DATA_DELETED_ELSEWHERE_EVENT]);
    assert.equal(b.storage.getItem('fluency:writing-draft:week:1'), null, 'the deleted draft cannot be re-sent');
    assert.equal(b.storage.getItem('fluency:steps:week-1-speaking'), null);

    // 4. B presses Reload — a normal reload, no site-data clearing. Even
    //    with the stale Partitioned cookie still in the jar it works:
    b.jar.partitioned = `${USER}.${OLD}`;
    b.jar.plain = `${USER}.${OLD}`;
    const after = await openWeekPage();
    assert.equal(after.pageEpoch.generation, NEW, 'the epoch comes from the server');
    assert.equal(b.jar.plain, `${USER}.${NEW}`);
    assert.equal(b.jar.partitioned, '', 'the stale Partitioned copy is expired');
    assert.deepEqual(after.saved.map((item) => item.transcript), ['Recorded on the computer.'], 'shows the computer recording, not the deleted one');
    assert.equal(after.saved[0].label, 'Part 4 answer');

    // 5. Recording on B now passes the epoch gate.
    const fresh = await recordOnB();
    assert.equal(fresh.pinned, NEW);
    assert.equal(routeReachedAudio, true);
    assert.equal(reachedQuota, 1, 'the recording went on to be checked');
    assert.equal(fresh.response.status, 299);

    // 6. Reloading again does not change the epoch: only a deletion does.
    const again = await openWeekPage();
    assert.equal(again.pageEpoch.generation, NEW);
    assert.equal(account.db.generation, NEW);
  } finally {
    globalThis.window = globalWindow;
    epoch.clearPageDeletionGeneration();
    deletedElsewhere.resetDataDeletedElsewhereForTests();
  }
});
