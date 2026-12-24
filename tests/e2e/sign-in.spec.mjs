import { spawn } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';
import { assertE2ESupabaseApiTarget } from '../../scripts/assert-e2e-supabase-target.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { expect, test } from './helpers/isolated-test.mjs';

const url = process.env.E2E_SUPABASE_URL;
const serviceRoleKey = process.env.E2E_SUPABASE_SERVICE_ROLE_KEY;

test('a confirmed learner signs in through the password form', async ({ page }) => {
  test.skip(!url || !serviceRoleKey, 'The isolated E2E Supabase project is required.');
  test.setTimeout(120_000);

  const target = assertE2ESupabaseApiTarget();
  const admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
  const learner = await acquireTestUser(admin, 'cross-browser-sign-in');

  try {
    await page.goto('/login');
    await page.getByLabel(/Email/i).fill(learner.email);
    await page.getByLabel('Password', { exact: true }).fill(learner.password);

    const authResponsePromise = page.waitForResponse((response) => {
      const request = response.request();
      return new URL(response.url()).pathname === '/auth/v1/token' && request.method() === 'POST';
    }, { timeout: 30_000 });
    await page.getByRole('button', { name: /^Sign in$/ }).click();
    const authResponse = await authResponsePromise;
    expect(authResponse.status(), 'the password endpoint should accept the confirmed test learner').toBe(200);

    try {
      await page.waitForURL(/\/dashboard|\/labs/, { timeout: 30_000, waitUntil: 'commit' });
    } catch {
      const alert = await page.getByRole('alert').innerText().catch(() => 'No login error was shown.');
      const hasSessionCookie = (await page.context().cookies()).some(
        (cookie) => cookie.name.startsWith('sb-') && cookie.name.includes('auth-token'),
      );
      throw new Error(
        `Password auth returned 200 but did not navigate from ${page.url()}; `
        + `session cookie present=${hasSessionCookie}; login message=${alert}`,
      );
    }

    await expect(page.getByRole('heading', { name: /^(Start this week|Continue Week \d+ · \d of 6 done)$/ })).toBeVisible();
    const hasSessionCookie = (await page.context().cookies()).some(
      (cookie) => cookie.name.startsWith('sb-') && cookie.name.includes('auth-token'),
    );
    expect(hasSessionCookie, 'the real browser sign-in must persist a Supabase session cookie').toBe(true);
  } finally {
    await releaseTestUser(admin, learner.id);
  }
});

/**
 * A tap or Enter before the page's own code runs must never send the form the
 * browser's way: that would put the email and password in the address.
 */
const EMAIL = 'early.learner@example.invalid';
const PASSWORD = 'early-Passw0rd';
const FORMS = [
  { name: 'sign in', path: '/login', button: 'Sign in' },
  { name: 'sign up', path: '/login?mode=sign-up', button: 'Create account' },
  { name: 'new password', path: '/login?mode=update-password', button: 'Save new password' },
];
const SCRIPTS = '**/_next/static/**/*.js*';

test.describe('the login form before the page is ready', () => {
  test.use({ serviceWorkers: 'block' });
  let server;
  let origin;

  // Public sign-up is closed on the suite's own server, so its form is not there.
  test.beforeAll(async ({}, testInfo) => {
    const port = 3160 + testInfo.parallelIndex;
    origin = `http://127.0.0.1:${port}`;
    server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', String(port)], {
      env: { ...process.env, NEXT_PUBLIC_SIGNUPS_ENABLED: 'true' }, stdio: 'ignore',
    });
    await expect.poll(() => fetch(`${origin}/login`).then((response) => response.ok, () => false), { timeout: 60_000 }).toBe(true);
  });
  test.afterAll(() => { server?.kill(); });

  /** Every address the page goes to or asks for, so a quick reload cannot hide one. */
  function watchAddresses(page) {
    const seen = [];
    page.on('request', (request) => seen.push(request.url()));
    page.on('framenavigated', (frame) => seen.push(frame.url()));
    return () => {
      const text = decodeURIComponent([...seen, page.url()].join('\n'));
      expect(text).not.toContain(EMAIL);
      expect(text).not.toContain(PASSWORD);
      expect(text).not.toMatch(/[?&](email|password)=/);
    };
  }

  async function fillEarly(page, form) {
    if (form.name !== 'new password') await page.locator('#email').fill(EMAIL);
    await page.locator('#password').fill(PASSWORD);
    // A real click, without the wait for a "stable" box: that wait needs two
    // animation frames, and WebKit can draw none while the scripts are held.
    // check() still fails if the click does not tick the box.
    if (form.name === 'sign up') await page.locator('#adult-confirmation').check({ force: true });
  }

  /** What the learner put in is still in the boxes. */
  async function expectKept(page, form) {
    await expect(page.locator('#password')).toHaveValue(PASSWORD);
    if (form.name !== 'new password') await expect(page.locator('#email')).toHaveValue(EMAIL);
    if (form.name === 'sign up') await expect(page.locator('#adult-confirmation')).toBeChecked();
  }

  for (const form of FORMS) {
    for (const how of ['tap', 'Enter']) {
      const send = async (page) => {
        if (how === 'Enter') await page.locator('#password').press('Enter');
        else await page.getByRole('button', { name: form.button, exact: true }).click({ force: true });
      };

      test(`${form.name}, ${how}: slow scripts`, async ({ page }) => {
        const check = watchAddresses(page);
        let release;
        const held = new Promise((resolve) => { release = resolve; });
        await page.route(SCRIPTS, async (route) => { await held; await route.continue(); });
        await page.goto(`${origin}${form.path}`, { waitUntil: 'commit' });
        const button = page.getByRole('button', { name: form.button, exact: true });
        await fillEarly(page, form);
        await expect(button).toBeDisabled();
        await page.evaluate(() => { window.samePage = true; });
        await send(page);
        await page.waitForTimeout(500);
        await expectKept(page, form);
        release();
        await expect(button).toBeEnabled({ timeout: 20_000 });
        await expectKept(page, form);
        expect(await page.evaluate(() => window.samePage), 'the button comes on without a reload').toBe(true);
        check();
      });

      test(`${form.name}, ${how}: scripts blocked`, async ({ page }) => {
        const check = watchAddresses(page);
        await page.route(SCRIPTS, (route) => route.abort());
        await page.goto(`${origin}${form.path}`, { waitUntil: 'commit' });
        const button = page.getByRole('button', { name: form.button, exact: true });
        await fillEarly(page, form);
        await send(page);
        await page.waitForTimeout(500);
        await expect(button).toBeDisabled();
        await expectKept(page, form);
        check();
        // The second protection on its own: even with the button on, the plain
        // submit is a POST.
        await button.evaluate((element) => { element.disabled = false; });
        const sent = page.waitForRequest((request) => request.isNavigationRequest() && request.method() === 'POST');
        await send(page);
        await sent;
        await page.waitForTimeout(500);
        check();
      });
    }
  }

  test('text typed before slow scripts load signs the learner in', async ({ page }) => {
    test.skip(!url || !serviceRoleKey, 'The isolated E2E Supabase project is required.');
    const target = assertE2ESupabaseApiTarget();
    const admin = createClient(target.projectUrl, target.serviceRoleKey, { auth: { persistSession: false } });
    const learner = await acquireTestUser(admin, 'slow-script-sign-in');
    try {
      await page.route(SCRIPTS, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 2_000));
        await route.continue();
      });
      await page.goto('/login', { waitUntil: 'commit' });
      await page.locator('#email').fill(learner.email);
      await page.locator('#password').fill(learner.password);
      const button = page.getByRole('button', { name: 'Sign in', exact: true });
      await expect(button).toBeDisabled();
      // One normal tap: it waits for the button to come on.
      await button.click();
      await page.waitForURL(/\/dashboard|\/labs/, { waitUntil: 'commit' });
      expect(page.url()).not.toMatch(/email|password/);
    } finally {
      await releaseTestUser(admin, learner.id);
    }
  });
});
