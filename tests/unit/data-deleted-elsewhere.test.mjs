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
    assert.match(source, /<DeletionEpochSync generation=\{deletionEpoch\?\.generation \?\? null\} \/>/, file);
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
