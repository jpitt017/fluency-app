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
import { readDeletionGeneration, requireUploadEpochForFencedRequest } from '../../lib/b1b2/deletion-generation.mjs';
import * as deletedElsewhere from '../../lib/b1b2/data-deleted-elsewhere.mjs';
import * as speakingPart3 from '../../lib/b1b2/speaking-part3.mjs';
import * as verbatimTranscription from '../../lib/b1b2/verbatim-transcription.mjs';
import * as learnerTranscription from '../../lib/b1b2/learner-transcription.mjs';
import * as pronunciationFlags from '../../lib/b1b2/pronunciation-flags.mjs';
import * as pronunciationSupport from '../../lib/curriculum/pronunciation-support.mjs';

const require = createRequire(import.meta.url);
const { NextRequest, NextResponse } = require('next/server');
const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const OLD = '33333333-3333-4333-8333-333333333333';
const NEW = '44444444-4444-4444-8444-444444444444';
const cookie = (gen = OLD, owner = USER) => `${epoch.DELETION_EPOCH_COOKIE}=${owner}.${gen}`;

function loadTs(file, modules, globals = {}) {
  const compiled = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, { exports, Headers, URL, Request, console, ...globals, require(name) {
    if (!(name in modules)) throw new Error(`Unexpected module ${name}`);
    return modules[name];
  } });
  return exports;
}

test('generation parsing and direct browser writes fail closed and preserve explicit workflow epochs', async () => {
  assert.deepEqual(epoch.parseDeletionEpoch(`${USER}.${OLD}`), { owner: USER, generation: OLD });
  assert.equal(epoch.parseDeletionEpoch(`${USER}.bad`), null);
  assert.equal(epoch.parseDeletionEpoch(`${USER}.${OLD}.extra`), null);
  assert.equal(epoch.browserDeletionGeneration(`another=1; ${cookie()}`), OLD);
  assert.equal(epoch.browserDeletionGeneration('unrelated=value'), 'missing');
  assert.equal(epoch.browserDeletionGeneration(`${epoch.DELETION_EPOCH_COOKIE}=%broken`), 'missing');
  let current = cookie();
  const seen = [];
  const fetch = epoch.browserDeletionFetch(async (url, init) => {
    seen.push({ url, method: init.method, headers: new Headers(init.headers) });
    return { ok: true };
  }, 'https://fixture.supabase.co', () => current);
  await fetch('https://fixture.supabase.co/rest/v1/writing_submissions', { method: 'POST', headers: { authorization: 'Bearer synthetic' } });
  current = cookie(NEW);
  await fetch('https://fixture.supabase.co/rest/v1/profiles', { method: 'PATCH', headers: { [epoch.DELETION_EPOCH_HEADER]: OLD } });
  await fetch('https://fixture.supabase.co/rest/v1/profiles', { method: 'GET' });
  await fetch('https://fixture.supabase.co/auth/v1/user', { method: 'POST' });
  assert.equal(seen[0].headers.get(epoch.DELETION_EPOCH_HEADER), OLD);
  assert.equal(seen[0].headers.get('authorization'), 'Bearer synthetic');
  assert.equal(seen[1].headers.get(epoch.DELETION_EPOCH_HEADER), OLD);
  assert.equal(seen[2].headers.has(epoch.DELETION_EPOCH_HEADER), false);
  assert.equal(seen[3].headers.has(epoch.DELETION_EPOCH_HEADER), false);
  const missing = epoch.browserDeletionFetch(async (_url, init) => new Headers(init.headers), 'https://fixture.supabase.co', () => { throw new Error('blocked'); });
  assert.equal((await missing('https://fixture.supabase.co/rest/v1/example', { method: 'POST' })).get(epoch.DELETION_EPOCH_HEADER), 'missing');
});

function proxyFixture({ generation = NEW, error = null, user = USER, refresh = false } = {}) {
  const reads = [];
  const proxy = loadTs('src/proxy.ts', {
    'next/server': { NextResponse },
    '@/lib/b1b2/deletion-epoch.mjs': epoch,
    '@/lib/auth/partitioned-auth-cookies.mjs': partitionedAuthCookies,
    '@supabase/ssr': { createServerClient: (_url, _key, options) => ({
      auth: { getUser: async () => {
        if (refresh) options.cookies.setAll([{ name: 'sb-test-auth-token', value: 'refreshed', options: { path: '/', httpOnly: true } }]);
        return { data: { user: user ? { id: user } : null } };
      } },
      from: (table) => ({ select: () => ({ eq: (_column, id) => ({ maybeSingle: async () => {
        reads.push({ table, id });
        return { data: error ? null : { data_deletion_generation: generation }, error };
      } }) }) }),
    }) },
  }, { process: { env: { NEXT_PUBLIC_SUPABASE_URL: 'https://fixture.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'fixture' } } }).proxy;
  return { proxy, reads };
}

function inbound(path, { method = 'GET', value = cookie(), headers = {}, authenticated = true } = {}) {
  const list = [authenticated ? 'sb-test-auth-token=old-session' : '', value].filter(Boolean).join('; ');
  return new NextRequest(`https://app.example.test${path}`, { method, headers: { cookie: list, ...headers } });
}
const forwarded = (response, name) => response.headers.get(`x-middleware-request-${name}`);

test('proxy issues a fresh epoch only on page navigation and preserves refreshed auth cookies', async () => {
  const f = proxyFixture({ refresh: true });
  const response = await f.proxy(inbound('/privacy', { headers: { [epoch.DELETION_OWNER_HEADER]: OTHER, [epoch.DELETION_EPOCH_HEADER]: OLD } }));
  assert.equal(forwarded(response, epoch.DELETION_OWNER_HEADER), USER);
  assert.equal(forwarded(response, epoch.DELETION_EPOCH_HEADER), NEW);
  assert.equal(response.cookies.get(epoch.DELETION_EPOCH_COOKIE).value, `${USER}.${NEW}`);
  assert.equal(response.cookies.get('sb-test-auth-token').value, 'refreshed');
  assert.deepEqual(f.reads, [{ table: 'profiles', id: USER }]);

  const oldSchema = proxyFixture({ error: { code: '42703' } });
  const compatible = await oldSchema.proxy(inbound('/privacy', { value: '' }));
  assert.equal(forwarded(compatible, epoch.DELETION_EPOCH_HEADER), 'missing');
  assert.equal(compatible.cookies.get(epoch.DELETION_EPOCH_COOKIE), undefined);
});

test('proxy pins POSTs to the pre-deletion cookie or explicit recording epoch, never a new database read', async () => {
  const f = proxyFixture();
  const post = await f.proxy(inbound('/api/writing/correct', { method: 'POST', value: cookie(OLD), headers: {
    [epoch.DELETION_OWNER_HEADER]: OTHER, [epoch.DELETION_UPLOAD_EXPLICIT_HEADER]: '1',
  } }));
  assert.equal(forwarded(post, epoch.DELETION_OWNER_HEADER), USER);
  assert.equal(forwarded(post, epoch.DELETION_EPOCH_HEADER), OLD);
  assert.equal(forwarded(post, epoch.DELETION_UPLOAD_EXPLICIT_HEADER), '0', 'a client cannot forge the internal marker');
  assert.equal(f.reads.length, 0);
  const recorded = await f.proxy(inbound('/api/week/speaking/capture', {
    method: 'POST', value: cookie(NEW), headers: { [epoch.DELETION_EPOCH_HEADER]: OLD },
  }));
  assert.equal(forwarded(recorded, epoch.DELETION_EPOCH_HEADER), OLD);
  assert.equal(forwarded(recorded, epoch.DELETION_UPLOAD_EXPLICIT_HEADER), '1');
  const invalid = await f.proxy(inbound('/api/week/speaking/capture', {
    method: 'POST', value: cookie(NEW), headers: { [epoch.DELETION_EPOCH_HEADER]: 'bad', [epoch.DELETION_UPLOAD_EXPLICIT_HEADER]: '1' },
  }));
  assert.equal(forwarded(invalid, epoch.DELETION_EPOCH_HEADER), 'missing');
  assert.equal(forwarded(invalid, epoch.DELETION_UPLOAD_EXPLICIT_HEADER), '0');
  const wrongOwner = await f.proxy(inbound('/api/week/input', { method: 'POST', value: cookie(OLD, OTHER) }));
  assert.equal(forwarded(wrongOwner, epoch.DELETION_EPOCH_HEADER), 'missing');
  const unverified = await proxyFixture({ user: null }).proxy(inbound('/api/week/input', { method: 'POST' }));
  assert.equal(forwarded(unverified, epoch.DELETION_OWNER_HEADER), 'unverified');
  const anonymous = await f.proxy(inbound('/api/week/input', {
    method: 'POST', authenticated: false, value: '', headers: { [epoch.DELETION_OWNER_HEADER]: USER, [epoch.DELETION_EPOCH_HEADER]: NEW },
  }));
  assert.equal(forwarded(anonymous, epoch.DELETION_OWNER_HEADER), null);
  assert.equal(forwarded(anonymous, epoch.DELETION_EPOCH_HEADER), null);
  assert.equal(forwarded(anonymous, epoch.DELETION_UPLOAD_EXPLICIT_HEADER), null);
});

test('late uploads retain their start epoch; the contract rejects a stale tab even with a fresh shared cookie', async () => {
  const client = (data, error = null, fence = false, configError = null) => ({
    from: (table) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => table === 'profiles'
      ? { data, error } : { data: configError ? null : { enforce_legacy_fence: fence }, error: configError } }) }) }),
  });
  const marker = { data_deletion_generation: NEW, data_deletion_completed_at: '2026-01-01T00:00:00Z' };
  const headers = new Headers({ [epoch.DELETION_OWNER_HEADER]: USER, [epoch.DELETION_EPOCH_HEADER]: OLD,
    [epoch.DELETION_UPLOAD_EXPLICIT_HEADER]: '1' });
  assert.equal(await readDeletionGeneration(client(marker, null, true), USER, headers), OLD);
  await assert.rejects(() => readDeletionGeneration(client(marker), USER, new Headers()), /Refresh/);
  const untouched = { ...marker, data_deletion_completed_at: null };
  assert.equal(await readDeletionGeneration(client(untouched), USER, new Headers()), NEW);
  const staleTab = new Headers({ [epoch.DELETION_OWNER_HEADER]: USER, [epoch.DELETION_EPOCH_HEADER]: NEW,
    [epoch.DELETION_UPLOAD_EXPLICIT_HEADER]: '0' });
  assert.equal(await readDeletionGeneration(client(untouched), USER, staleTab), NEW);
  await assert.rejects(() => readDeletionGeneration(client(untouched, null, true), USER, staleTab), /Refresh/);
  await assert.rejects(() => readDeletionGeneration(client(untouched, null, false, { code: 'network' }), USER, staleTab), /unavailable/);
  assert.equal(await readDeletionGeneration(client(null, { code: '42703' }), USER, headers), null);
  await assert.rejects(() => readDeletionGeneration(client(null, { code: 'network' }), USER, headers), /unavailable/);
});

test('transient speaking endpoints reject old tabs before reading audio or charging quota', async () => {
  let fence = true;
  let oldSchema = false;
  let formReads = 0;
  let quota = 0;
  const admin = { from: (table) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => {
    if (table === 'profiles') return oldSchema ? { data: null, error: { code: '42703' } }
      : { data: { data_deletion_generation: NEW, data_deletion_completed_at: null }, error: null };
    assert.equal(table, 'data_deletion_safety_config');
    return { data: { enforce_legacy_fence: fence }, error: null };
  } }) }) }) };
  const modules = {
    'next/server': { NextResponse: { json: (body, init = {}) => ({ body, status: init.status ?? 200 }) } },
    ...groqClientModules(),
    '@/utils/supabase/server': { createServerSupabase: async () => ({}) },
    '@/utils/supabase/admin': { createAdminSupabase: () => admin },
    '@/lib/b1b2/deletion-generation.mjs': { requireUploadEpochForFencedRequest },
    '@/lib/b1b2/data-deleted-elsewhere.mjs': deletedElsewhere,
    '@/lib/b1b2/transcription': { transcribeAudio: async () => { throw new Error('provider must not be called'); } },
    '@/lib/curriculum/week-access': weekAccessFor(1),
    '@/lib/b1b2/ai-guard': { enforceAiUsage: async () => { quota += 1; return { allowed: true, userId: USER, headers: {} }; } },
    '@/lib/b1b2/feedback-schema': {},
    '@/lib/b1b2/speaking-evaluation': {}, '@/lib/b1b2/model-marks.mjs': {},
    '@/lib/b1b2/speaking-feedback.mjs': {},
    '@/lib/b1b2/observability': { logAiRequest: async () => {}, logTranscriptionBackup: async () => {} },
    '@/lib/b1b2/provider-failure-response': { providerFailureResponse: async ({ error }) => { throw error; } },
    '@/lib/curriculum/learner-week': {},
    '@/lib/curriculum/syllabus': { getWeek: () => null },
    '@/lib/curriculum/week-speaking-support': {},
    '@/lib/curriculum/week-models': {},
    '@/lib/b1b2/prompt-guard': { sanitizeLearnerText: () => ({ text: '' }) },
    '@/lib/b1b2/talk-length.mjs': { talkPartLabel: () => '' },
    '@/lib/b1b2/speaking-part3.mjs': speakingPart3,
    '@/lib/b1b2/part3-feedback.mjs': { buildPart3Feedback: () => ({}) },
    '@/lib/b1b2/verbatim-transcription.mjs': verbatimTranscription,
    '@/lib/b1b2/learner-transcription.mjs': learnerTranscription,
    '@/lib/b1b2/pronunciation-flags.mjs': pronunciationFlags,
    '@/lib/curriculum/pronunciation-support.mjs': pronunciationSupport,
    '@/lib/curriculum/learner-grammar': { learnerGrammar: () => null },
  };
  const evaluate = loadTs('src/app/api/speaking/evaluate/route.ts', modules, { process: { env: {} } }).POST;
  const transcribe = loadTs('src/app/api/speaking/transcribe/route.ts', modules, { process: { env: {} } }).POST;
  const request = (explicit = false) => ({
    headers: new Headers({ 'content-type': 'multipart/form-data', [epoch.DELETION_OWNER_HEADER]: USER,
      [epoch.DELETION_EPOCH_HEADER]: NEW, [epoch.DELETION_UPLOAD_EXPLICIT_HEADER]: explicit ? '1' : '0' }),
    formData: async () => { formReads += 1; return { get: () => null }; },
  });
  for (const route of [evaluate, transcribe]) {
    assert.equal((await route(request())).status, 409);
    assert.equal(formReads, 0);
    assert.equal(quota, 0);
  }
  for (const route of [evaluate, transcribe]) {
    assert.equal((await route(request(true))).status, 400); // current request reaches validation
  }
  assert.equal(formReads, 2);
  assert.equal(quota, 1); // transcription checks quota before validating its body
  const staleRecording = request(true);
  staleRecording.headers.set(epoch.DELETION_EPOCH_HEADER, OLD);
  assert.equal((await evaluate(staleRecording)).status, 409);
  assert.equal((await transcribe(staleRecording)).status, 409);
  assert.equal(formReads, 2, 'a recording begun before deletion is not sent to AI');
  fence = false;
  assert.equal((await evaluate(request())).status, 400); // legacy overlap
  fence = true; oldSchema = true;
  assert.equal((await evaluate(request())).status, 400); // 0080 has no marker or fence
  await assert.rejects(() => requireUploadEpochForFencedRequest(admin, new Headers({
    [epoch.DELETION_OWNER_HEADER]: 'unverified',
  })), /Refresh/);
});

test('server and service-role clients propagate only request-scoped generation context', async () => {
  const seen = [];
  let inboundHeaders = new Headers({ [epoch.DELETION_OWNER_HEADER]: USER, [epoch.DELETION_EPOCH_HEADER]: OLD });
  const fakeFetch = async (input, init) => { seen.push({ input, headers: new Headers(init?.headers) }); return { ok: true }; };
  let options;
  const { createAdminSupabase } = loadTs('utils/supabase/admin.ts', {
    '@supabase/supabase-js': { createClient: (_url, _key, config) => { options = config; return {}; } },
    'next/headers': { headers: async () => inboundHeaders },
    '@/lib/b1b2/deletion-epoch.mjs': epoch,
    '@/lib/auth/partitioned-auth-cookies.mjs': partitionedAuthCookies,
  }, { process: { env: { NEXT_PUBLIC_SUPABASE_URL: 'https://fixture.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'synthetic' } }, fetch: fakeFetch });
  createAdminSupabase();
  await options.global.fetch('https://fixture.supabase.co/rest/v1/week_input_submissions', { method: 'POST', headers: { authorization: 'Bearer service' } });
  assert.equal(seen[0].headers.get(epoch.DELETION_OWNER_HEADER), USER);
  assert.equal(seen[0].headers.get(epoch.DELETION_EPOCH_HEADER), OLD);
  assert.equal(seen[0].headers.get('authorization'), 'Bearer service');
  inboundHeaders = new Headers(); // trusted cron has no learner actor
  await options.global.fetch('https://fixture.supabase.co/rest/v1/rpc/cleanup', { method: 'POST' });
  assert.equal(seen[1].headers.has(epoch.DELETION_OWNER_HEADER), false);

  let serverOptions;
  const { createServerSupabase } = loadTs('utils/supabase/server.ts', {
    '@supabase/ssr': { createServerClient: (_url, _key, config) => { serverOptions = config; return {}; } },
    'next/headers': { headers: async () => new Headers({ [epoch.DELETION_OWNER_HEADER]: USER, [epoch.DELETION_EPOCH_HEADER]: OLD }), cookies: async () => ({ getAll: () => [] }) },
    '@/lib/b1b2/deletion-epoch.mjs': epoch,
    '@/lib/auth/partitioned-auth-cookies.mjs': partitionedAuthCookies,
  }, { process: { env: { NEXT_PUBLIC_SUPABASE_URL: 'https://fixture.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'synthetic' } } });
  await createServerSupabase();
  assert.equal(serverOptions.global.headers[epoch.DELETION_OWNER_HEADER], USER);
  assert.equal(serverOptions.global.headers[epoch.DELETION_EPOCH_HEADER], OLD);
});

test('live bug: a server-side epoch failure is 503 with a logged reason, never "refresh"; a stale page stays 409', async () => {
  // Every case the learner hit as "Please refresh the page before recording
  // again", even after a hard refresh. A refresh fixes only the stale ones.
  const headers = (generation = NEW, explicit = true, owner = USER) => new Headers({
    [epoch.DELETION_OWNER_HEADER]: owner, [epoch.DELETION_EPOCH_HEADER]: generation,
    [epoch.DELETION_UPLOAD_EXPLICIT_HEADER]: explicit ? '1' : '0',
  });
  const adminWith = ({ profile = { data: { data_deletion_generation: NEW, data_deletion_completed_at: null }, error: null }, config = { data: { enforce_legacy_fence: true }, error: null } } = {}) => ({
    from: (table) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => (table === 'profiles' ? profile : config) }) }) }),
  });
  const failure = async (admin, h) => {
    try { await requireUploadEpochForFencedRequest(admin, h); return null; }
    catch (error) { return { code: error.code, reason: error.reason }; }
  };
  assert.deepEqual(await failure(null, headers()), { code: 'upload_epoch_unavailable', reason: 'admin_client_missing' });
  assert.deepEqual(await failure(adminWith({ profile: { data: null, error: { code: 'PGRST301' } } }), headers()), { code: 'upload_epoch_unavailable', reason: 'marker_read_failed' });
  assert.deepEqual(await failure(adminWith({ profile: { data: null, error: null } }), headers()), { code: 'upload_epoch_unavailable', reason: 'profile_missing' });
  assert.deepEqual(await failure(adminWith({ config: { data: null, error: { code: '42501' } } }), headers(NEW, false)), { code: 'upload_epoch_unavailable', reason: 'safety_config_unreadable' });
  assert.deepEqual(await failure(adminWith(), headers(OLD)), { code: 'upload_epoch_stale', reason: 'epoch_changed' });
  assert.deepEqual(await failure(adminWith(), headers('missing', false)), { code: 'upload_epoch_stale', reason: 'no_explicit_epoch' });
  assert.deepEqual(await failure(adminWith(), headers(NEW, true, 'unverified')), { code: 'upload_epoch_stale', reason: 'owner_unverified' });
  assert.equal(await failure(adminWith(), headers()), null);

  // The routes map the two codes and log only the reason.
  const logged = [];
  const quietConsole = { ...console, error: (...args) => logged.push(args.join(' ')) };
  let admin = null;
  const modules = {
    'next/server': { NextResponse: { json: (body, init = {}) => ({ body, status: init.status ?? 200 }) } },
    ...groqClientModules(),
    '@/utils/supabase/server': { createServerSupabase: async () => ({}) },
    '@/utils/supabase/admin': { createAdminSupabase: () => admin },
    '@/lib/b1b2/deletion-generation.mjs': { requireUploadEpochForFencedRequest },
    '@/lib/b1b2/data-deleted-elsewhere.mjs': deletedElsewhere,
    '@/lib/b1b2/transcription': { transcribeAudio: async () => { throw new Error('provider must not be called'); } },
    '@/lib/curriculum/week-access': weekAccessFor(1),
    '@/lib/b1b2/ai-guard': { enforceAiUsage: async () => { throw new Error('quota must not be charged'); } },
    '@/lib/b1b2/feedback-schema': {},
    '@/lib/b1b2/speaking-evaluation': {}, '@/lib/b1b2/model-marks.mjs': {},
    '@/lib/b1b2/speaking-feedback.mjs': {},
    '@/lib/b1b2/observability': { logAiRequest: async () => {}, logTranscriptionBackup: async () => {} },
    '@/lib/b1b2/provider-failure-response': { providerFailureResponse: async ({ error }) => { throw error; } },
    '@/lib/curriculum/learner-week': {},
    '@/lib/curriculum/syllabus': { getWeek: () => null },
    '@/lib/curriculum/week-speaking-support': {},
    '@/lib/curriculum/week-models': {},
    '@/lib/b1b2/prompt-guard': { sanitizeLearnerText: () => ({ text: '' }) },
    '@/lib/b1b2/talk-length.mjs': { talkPartLabel: () => '' },
    '@/lib/b1b2/speaking-part3.mjs': speakingPart3,
    '@/lib/b1b2/part3-feedback.mjs': { buildPart3Feedback: () => ({}) },
    '@/lib/b1b2/verbatim-transcription.mjs': verbatimTranscription,
    '@/lib/b1b2/learner-transcription.mjs': learnerTranscription,
    '@/lib/b1b2/pronunciation-flags.mjs': pronunciationFlags,
    '@/lib/curriculum/pronunciation-support.mjs': pronunciationSupport,
    '@/lib/curriculum/learner-grammar': { learnerGrammar: () => null },
  };
  const globals = { process: { env: {} }, console: quietConsole };
  const evaluate = loadTs('src/app/api/speaking/evaluate/route.ts', modules, globals).POST;
  const transcribe = loadTs('src/app/api/speaking/transcribe/route.ts', modules, globals).POST;
  const request = (h) => { h.set('content-type', 'multipart/form-data'); return { headers: h, formData: async () => { throw new Error('audio must not be read'); } }; };
  for (const route of [evaluate, transcribe]) {
    admin = null; // e.g. the service-role key is not available to this deployment
    const down = await route(request(headers()));
    assert.equal(down.status, 503);
    assert.doesNotMatch(down.body.error, /refresh/i);
    admin = adminWith();
    const old = await route(request(headers(OLD)));
    assert.equal(old.status, 409);
    // A completed deletion on another device: say so, with a code the page
    // turns into one "reload" notice (data-deleted-elsewhere.test.mjs).
    assert.equal(old.body.code, 'data_deleted_elsewhere');
    assert.match(old.body.error, /deleted on another device\. Please reload/);
    const noEpoch = await route(request(headers('missing', false)));
    assert.equal(noEpoch.status, 409);
    assert.match(noEpoch.body.error, /refresh the page/);
    assert.equal(noEpoch.body.code, undefined);
  }
  assert.ok(logged.some((line) => /admin_client_missing/.test(line) && /"status":503/.test(line)));
  assert.ok(logged.some((line) => /epoch_changed/.test(line) && /"status":409/.test(line)));
  assert.ok(logged.every((line) => !line.includes(USER) && !line.includes(NEW)), 'logs carry no ids or epochs');
});
