import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { stalePartitionedAuthCookieClears } from '../../lib/auth/partitioned-auth-cookies.mjs';
import { assertE2ESupabaseApiTarget } from '../../scripts/assert-e2e-supabase-target.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { expect, test } from './helpers/isolated-test.mjs';

// Login cookies used to be Partitioned whenever a page arrived cross-site (an
// email link), so Chrome could hold two `sb-…` sessions of the same name. The
// proxy now expires the Partitioned copy when a request carries both. A real
// Partitioned cookie needs https and a top-level site, so the second copy is
// simulated by a longer-path cookie (sent first, as Chrome sends the
// Partitioned one) and the request is marked https only for the app's own
// origin, which is what makes the proxy send its clean-up.

const url = process.env.E2E_SUPABASE_URL;
const serviceRoleKey = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;
// The app's service worker would serve page loads past Playwright's routing.
test.use({ serviceWorkers: 'block' });

const isAuthCookie = (cookie) => cookie.name.startsWith('sb-') && cookie.name.includes('auth-token');

test('a learner with two copies of the login cookie has one cleared and stays signed in across refreshes', async ({ page, baseURL }) => {
  test.skip(!url || !serviceRoleKey, 'The isolated E2E Supabase project is required.');
  test.setTimeout(120_000);

  const target = assertE2ESupabaseApiTarget();
  const admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
  const learner = await acquireTestUser(admin, 'partitioned-auth-cookies');
  const appOrigin = new URL(baseURL).origin;

  try {
    await page.goto('/login');
    await page.getByLabel(/Email/i).fill(learner.email);
    await page.getByLabel('Password', { exact: true }).fill(learner.password);
    await page.getByRole('button', { name: /^Sign in$/ }).click();
    await page.waitForURL(/\/dashboard|\/labs/, { timeout: 30_000, waitUntil: 'commit' });
    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { name: /^(Start this week|Continue Week \d+ · \d of 6 done)$/ })).toBeVisible();

    const context = page.context();
    const session = (await context.cookies()).filter(isAuthCookie);
    expect(session.length, 'sign-in must persist a Supabase session cookie').toBeGreaterThan(0);

    // The second copy of every session cookie.
    await context.addCookies(session.map((cookie) => ({
      name: cookie.name, value: cookie.value, domain: cookie.domain, path: '/dashboard',
      sameSite: 'Lax', secure: false, httpOnly: cookie.httpOnly,
    })));
    // Page loads are fetched on the browser's behalf so the test controls the
    // Cookie header exactly as Chrome orders it (longer paths first, putting
    // the extra copy ahead of the original) and marks the request https. The
    // response, Set-Cookie included, is handed back to the browser.
    const clearsByLoad = [];
    await context.route('**/*', async (route) => {
      const request = route.request();
      const target = new URL(request.url());
      if (target.origin !== appOrigin || request.resourceType() !== 'document') return route.fallback();
      const jar = (await context.cookies(request.url()))
        .filter((cookie) => target.pathname.startsWith(cookie.path))
        .sort((a, b) => b.path.length - a.path.length);
      // Fetched outside Playwright's cookie jar, so only the browser applies
      // the Set-Cookie headers, under its own Partitioned-cookie rules.
      const response = await fetch(request.url(), { redirect: 'manual', headers: {
        ...request.headers(),
        cookie: jar.map((cookie) => `${cookie.name}=${cookie.value}`).join('; '),
        'x-forwarded-proto': 'https',
      } });
      const isPartitionedClear = (value) => value.startsWith('sb-') && /Max-Age=0/i.test(value) && /Partitioned/i.test(value);
      const setCookies = response.headers.getSetCookie();
      const clears = setCookies.filter(isPartitionedClear);
      clearsByLoad.push(clears);
      // Plain-http Chromium ignores `Partitioned`, so forwarding the clear
      // would delete the real session. Apply it as https Chrome does instead:
      // to the Partitioned copy only, here the longer-path stand-in. The
      // https behaviour itself is checked by the next test.
      if (clears.length) await context.clearCookies({ path: '/dashboard' });
      const forwarded = setCookies.filter((value) => !isPartitionedClear(value));
      const headers = Object.fromEntries([...response.headers]
        .filter(([name]) => !['set-cookie', 'content-encoding', 'content-length', 'transfer-encoding'].includes(name)));
      if (forwarded.length) headers['set-cookie'] = forwarded.join('\n');
      return route.fulfill({ status: response.status, headers, body: Buffer.from(await response.arrayBuffer()) });
    });

    await page.reload();
    const clears = clearsByLoad.at(-1);
    expect(clears.length, 'a request with two copies must expire the Partitioned one').toBeGreaterThan(0);
    for (const cookie of session) expect(clears.some((value) => value.startsWith(`${cookie.name}=;`))).toBe(true);
    await expect(page.getByRole('heading', { name: /^(Start this week|Continue Week \d+ · \d of 6 done)$/ })).toBeVisible();

    // The Partitioned copy is gone; one session remains and needs no clean-up.
    expect((await context.cookies()).filter(isAuthCookie).map((cookie) => cookie.path)).toEqual(session.map(() => '/'));
    for (let refresh = 0; refresh < 2; refresh += 1) {
      await page.reload();
      expect(clearsByLoad.at(-1), 'one copy needs no clean-up').toEqual([]);
      await expect(page).toHaveURL(/\/dashboard/);
      await expect(page.getByRole('heading', { name: /^(Start this week|Continue Week \d+ · \d of 6 done)$/ })).toBeVisible();
    }
    expect((await context.cookies()).some(isAuthCookie), 'the learner is still signed in').toBe(true);
  } finally {
    await releaseTestUser(admin, learner.id);
  }
});

test('Chrome on https keeps both copies of a cookie and the Partitioned clear removes only its own', async ({ browser, browserName }) => {
  // The premise of the clean-up, checked in the real browser: a top-level page
  // holds a Partitioned and an unpartitioned cookie of one name side by side,
  // and `Max-Age=0; Partitioned` expires the Partitioned one alone. Browsers
  // without CHIPS never hold two copies, so the clean-up never runs there.
  test.skip(browserName !== 'chromium', 'Partitioned cookies (CHIPS) are a Chromium feature.');
  const dir = mkdtempSync(join(tmpdir(), 'chips-'));
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost',
      '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' });
  } catch {
    test.skip(true, 'openssl is needed to serve a local https page.');
  }
  const AUTH = 'sb-fixture-auth-token';
  const received = new Map();
  const responses = {
    '/plain': [`${AUTH}=plain; Path=/; Secure; SameSite=Lax`],
    '/partitioned': [`${AUTH}=partitioned; Path=/; Secure; SameSite=None; Partitioned`],
    '/clear': [stalePartitionedAuthCookieClears(`${AUTH}=plain; ${AUTH}=partitioned`, { embedded: false, isHttps: true })[0]],
  };
  const server = createServer({ key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) }, (req, res) => {
    const path = new URL(req.url, 'https://localhost').pathname;
    if (path !== '/favicon.ico') received.set(path, req.headers.cookie ?? '');
    res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': responses[path] ?? [] });
    res.end('<p>ok</p>');
  });
  await new Promise((resolve) => server.listen(0, 'localhost', resolve));
  const origin = `https://localhost:${server.address().port}`;
  const context = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    for (const path of ['/plain', '/partitioned', '/both', '/clear', '/after']) await page.goto(`${origin}${path}`);
    expect(received.get('/both')).toBe(`${AUTH}=plain; ${AUTH}=partitioned`);
    expect(received.get('/after')).toBe(`${AUTH}=plain`);
  } finally {
    await context.close();
    await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
});
