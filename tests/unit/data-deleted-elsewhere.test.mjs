// "Delete my learning data" on device A, then device B (same account) keeps
// recording on its week page. Live incident 2026-12-18: B got 409
// [upload-epoch] "epoch_changed" from /api/speaking/evaluate, a reload did not
// help, and only clearing site data did. These tests pin the fix end to end
// with fake clients only — nothing here talks to a real database.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
import * as epoch from '../../lib/b1b2/deletion-epoch.mjs';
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
  for (const file of ['src/app/week/[n]/page.tsx', 'src/app/labs/page.tsx', 'src/app/review/page.tsx', 'src/app/onboarding/placement/page.tsx']) {
    const source = readFileSync(file, 'utf8');
    assert.match(source, /loadPageDeletionEpoch\(\)/, file);
    assert.match(source, /<DeletionEpochSync generation=\{deletionEpoch\?\.generation \?\? null\} completedAt=\{deletionEpoch\?\.completedAt \?\? null\} \/>/, file);
  }
  const week = readFileSync('src/app/week/[n]/page.tsx', 'utf8');
  assert.equal(week.match(/<DeletionEpochSync /g).length, 2, 'both week layouts (with and without activities)');
  assert.match(week, /export const dynamic = 'force-dynamic'/);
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
  const week = readFileSync('src/app/week/[n]/page.tsx', 'utf8');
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
  const removed = deletedElsewhere.clearLearnerBrowserState({ storages: [local, session], doc, secure: true });
  assert.equal(removed.length, 5);
  assert.deepEqual([...local.map.keys()].sort(), ['fluency:more-feedback-open', `learning-data-deletion:${USER}`]);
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
    'src/app/api/speaking/part3/turn/route.ts', 'src/app/api/speaking/improved-tts/route.ts', 'src/app/api/week/speaking/capture/route.ts']) {
    const source = readFileSync(route, 'utf8');
    assert.match(source, /uploadEpochFailure\(error, '/, route);
    assert.match(source, /NextResponse\.json\(epochFailure\.body/, route);
  }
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
});
