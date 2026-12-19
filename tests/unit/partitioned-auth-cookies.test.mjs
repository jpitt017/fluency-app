import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
import * as epoch from '../../lib/b1b2/deletion-epoch.mjs';
import * as auth from '../../lib/auth/partitioned-auth-cookies.mjs';

// Login cookies used to be Partitioned whenever a request arrived cross-site,
// including a top-level navigation from an email link. Chrome then kept a
// Partitioned and an unpartitioned `sb-…` session side by side: the browser
// client read one, the server the other. These tests pin the narrower rule and
// the one-time clean-up of the extra copy.

const require = createRequire(import.meta.url);
const { NextRequest, NextResponse } = require('next/server');
const USER = '11111111-1111-4111-8111-111111111111';
const GEN = '44444444-4444-4444-8444-444444444444';
const AUTH = 'sb-fixture-auth-token';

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

const env = { process: { env: { NEXT_PUBLIC_SUPABASE_URL: 'https://fixture.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'fixture' } } };

function proxyFixture({ refresh = false } = {}) {
  return loadTs('src/proxy.ts', {
    'next/server': { NextResponse },
    '@/lib/b1b2/deletion-epoch.mjs': epoch,
    '@/lib/auth/partitioned-auth-cookies.mjs': auth,
    '@supabase/ssr': { createServerClient: (_url, _key, options) => ({
      auth: { getUser: async () => {
        if (refresh) options.cookies.setAll([{ name: AUTH, value: 'refreshed', options: { path: '/', sameSite: 'lax' } }]);
        return { data: { user: { id: USER } } };
      } },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { data_deletion_generation: GEN }, error: null }) }) }) }),
    }) },
  }, env).proxy;
}

const request = (cookie, headers = {}, base = 'https://app.example.test') =>
  new NextRequest(`${base}/week/1`, { headers: { cookie, ...headers } });
const setCookies = (response) => response.headers.getSetCookie();
// Login-cookie clears only; the epoch cookie has its own clean-up (#204).
const partitionedClears = (response) => setCookies(response)
  .filter((v) => v.startsWith('sb-') && /Max-Age=0/.test(v) && /Partitioned/.test(v));
// Cookies that would create or refresh a value, not expire one.
const issuedCookies = (response) => setCookies(response).filter((v) => !/Max-Age=0/.test(v));

test('a top-level page that arrived cross-site gets unpartitioned login cookies', () => {
  const crossSiteLink = new Headers({ 'sec-fetch-site': 'cross-site', 'sec-fetch-dest': 'document' });
  assert.equal(auth.isEmbeddedFrameRequest(crossSiteLink, true), false);
  assert.deepEqual({ ...auth.authCookiePartitionPatch(crossSiteLink, true) }, {});

  const frame = new Headers({ 'sec-fetch-site': 'cross-site', 'sec-fetch-dest': 'iframe' });
  assert.equal(auth.isEmbeddedFrameRequest(frame, true), true);
  assert.deepEqual({ ...auth.authCookiePartitionPatch(frame, true) }, { sameSite: 'none', secure: true, partitioned: true });
  // Partitioned cookies need https; plain-http development never partitions.
  assert.deepEqual({ ...auth.authCookiePartitionPatch(frame, false) }, {});
});

test('duplicate login cookies are detected from the raw Cookie header', () => {
  assert.deepEqual([...auth.duplicateAuthCookieNames(`${AUTH}=a; other=1; ${AUTH}=b`)], [AUTH]);
  assert.deepEqual([...auth.duplicateAuthCookieNames(`${AUTH}.0=a; ${AUTH}.1=b; ${AUTH}.0=c`)], [`${AUTH}.0`]);
  assert.deepEqual([...auth.duplicateAuthCookieNames(`${AUTH}=a; theme=x; theme=y`)], []);
  assert.deepEqual([...auth.duplicateAuthCookieNames('')], []);
  assert.deepEqual([...auth.duplicateAuthCookieNames(undefined)], []);
});

test('two copies: only the Partitioned copy of each login cookie is expired', () => {
  const header = `${AUTH}.0=a; ${AUTH}.1=b; ${AUTH}.0=c; fluency-data-generation=x`;
  const clears = [...auth.stalePartitionedAuthCookieClears(header, { embedded: false, isHttps: true })];
  // Every chunk is cleared: the two copies may differ in chunk count.
  assert.equal(clears.length, 2);
  for (const value of clears) {
    assert.match(value, /^sb-fixture-auth-token\.[01]=; Path=\/; Max-Age=0; /);
    assert.match(value, /; Secure; SameSite=None; Partitioned$/);
  }
  // One copy, a real frame, or plain http: nothing to expire.
  assert.deepEqual([...auth.stalePartitionedAuthCookieClears(`${AUTH}=a`, { embedded: false, isHttps: true })], []);
  assert.deepEqual([...auth.stalePartitionedAuthCookieClears(header, { embedded: true, isHttps: true })], []);
  assert.deepEqual([...auth.stalePartitionedAuthCookieClears(header, { embedded: false, isHttps: false })], []);
});

test('proxy: a request carrying both copies expires the Partitioned one and keeps the session', async () => {
  const proxy = proxyFixture({ refresh: true });
  const response = await proxy(request(`${AUTH}=partitioned-copy; ${AUTH}=plain-copy`, {
    'sec-fetch-site': 'same-origin', 'sec-fetch-dest': 'document',
  }));
  const clears = partitionedClears(response);
  assert.equal(clears.length, 1);
  assert.match(clears[0], /^sb-fixture-auth-token=; Path=\/; Max-Age=0;/);
  // The refreshed session is still written, unpartitioned, after the clear is
  // queued: clearing the duplicate does not sign the learner out.
  const refreshed = setCookies(response).find((v) => v.startsWith(`${AUTH}=refreshed`));
  assert.ok(refreshed, 'refreshed session cookie is kept');
  assert.doesNotMatch(refreshed, /Partitioned/i);
  // The epoch cookie survives the raw append as well.
  assert.ok(setCookies(response).some((v) => v.startsWith(`${epoch.DELETION_EPOCH_COOKIE}=`)));
});

test('proxy: a cross-site top-level link no longer creates a Partitioned login cookie', async () => {
  const proxy = proxyFixture({ refresh: true });
  const response = await proxy(request(`${AUTH}=old`, { 'sec-fetch-site': 'cross-site', 'sec-fetch-dest': 'document' }));
  for (const value of issuedCookies(response)) assert.doesNotMatch(value, /Partitioned/i, value);
  assert.deepEqual(partitionedClears(response), []);
});

test('proxy: the real iframe case is unchanged', async () => {
  const proxy = proxyFixture({ refresh: true });
  // Inside a frame both copies are expected; the Partitioned one is the frame's
  // own session, so nothing is expired and new cookies stay Partitioned.
  const response = await proxy(request(`${AUTH}=partitioned-copy; ${AUTH}=plain-copy`, {
    'sec-fetch-site': 'cross-site', 'sec-fetch-dest': 'iframe',
  }));
  assert.deepEqual(partitionedClears(response), []);
  const refreshed = setCookies(response).find((v) => v.startsWith(`${AUTH}=refreshed`));
  assert.match(refreshed, /Partitioned/i);
  assert.match(refreshed, /SameSite=none/i);
  assert.match(refreshed, /Secure/i);
});

test('proxy: plain-http development never sends a Partitioned clear', async () => {
  const proxy = proxyFixture();
  const response = await proxy(request(`${AUTH}=a; ${AUTH}=b`, {}, 'http://localhost:3000'));
  assert.deepEqual(partitionedClears(response), []);
});

test('server client partitions only inside a real frame', async () => {
  const written = [];
  const load = (headers) => loadTs('utils/supabase/server.ts', {
    '@supabase/ssr': { createServerClient: (_url, _key, config) => {
      config.cookies.setAll([{ name: AUTH, value: 'v', options: { path: '/', sameSite: 'lax' } }]);
      return {};
    } },
    'next/headers': { headers: async () => new Headers(headers), cookies: async () => ({
      getAll: () => [], set: (name, value, options) => written.push({ name, value, options: { ...options } }),
    }) },
    '@/lib/b1b2/deletion-epoch.mjs': epoch,
    '@/lib/auth/partitioned-auth-cookies.mjs': auth,
  }, env).createServerSupabase();

  await load({ 'x-forwarded-proto': 'https', 'sec-fetch-site': 'cross-site', 'sec-fetch-dest': 'document' });
  await load({ 'x-forwarded-proto': 'https', 'sec-fetch-site': 'cross-site', 'sec-fetch-dest': 'iframe' });
  assert.equal(written[0].options.partitioned, undefined);
  assert.equal(written[0].options.sameSite, 'lax');
  assert.equal(written[1].options.partitioned, true);
  assert.equal(written[1].options.sameSite, 'none');
});

test('browser client already used the real-frame rule; the server now agrees', () => {
  const client = readFileSync('utils/supabase/client.ts', 'utf8');
  assert.match(client, /window\.self !== window\.top/);
  for (const file of ['src/proxy.ts', 'utils/supabase/server.ts']) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /sec-fetch-site/, `${file} must not partition on sec-fetch-site`);
  }
});
