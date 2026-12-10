import { statSync, readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { assertE2ESupabaseApiTarget } from '../../scripts/assert-e2e-supabase-target.mjs';
import { acquireTestUser, releaseTestUser } from '../../scripts/lib/e2e-user-pool.mjs';
import { expect, test } from './helpers/isolated-test.mjs';
import './verify-app-schema-rpc-audit.cjs';

const auditFile = process.env.E2E_SCHEMA_RPC_LOG_FILE;

function currentLogSize() {
  try { return statSync(auditFile).size; } catch { return 0; }
}

function verifierCallsAfter(offset) {
  const content = readFileSync(auditFile).subarray(offset).toString('utf8').trim();
  if (!content) return [];
  return content.split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

test('home and Week 1 make no verify_app_schema call signed out or signed in', async ({ page }) => {
  test.skip(!auditFile, 'The CI web-server fetch audit is required for this page-load regression.');

  const target = assertE2ESupabaseApiTarget();
  const admin = createClient(target.projectUrl, target.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const learner = await acquireTestUser(admin, 'verify-app-schema-pages');
  const browserVerifierCalls = [];
  const inspectBrowserRequest = (request) => {
    try {
      const url = new URL(request.url());
      if (url.pathname.toLowerCase().endsWith('/rest/v1/rpc/verify_app_schema')) {
        browserVerifierCalls.push({ method: request.method(), pathname: url.pathname });
      }
    } catch {
      // Ignore non-URL request event data.
    }
  };
  page.on('request', inspectBrowserRequest);

  async function visitWithoutVerifier(path) {
    const browserOffset = browserVerifierCalls.length;
    const serverOffset = currentLogSize();
    const response = await page.goto(path);
    expect(response?.status(), `${path} response`).toBe(200);
    await expect(page.locator('main').first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(browserVerifierCalls.slice(browserOffset), `${path} browser verifier requests`).toEqual([]);
    expect(verifierCallsAfter(serverOffset), `${path} server verifier requests`).toEqual([]);
  }

  try {
    // A new Playwright context is signed out at this point.
    await visitWithoutVerifier('/');
    await visitWithoutVerifier('/week/1');

    await page.goto('/login');
    await page.getByLabel(/Email/i).fill(learner.email);
    await page.getByLabel('Password', { exact: true }).fill(learner.password);
    await page.getByRole('button', { name: /Sign in/i }).click();
    await page.waitForURL(/\/dashboard|\/labs|\/teacher/);

    await visitWithoutVerifier('/');
    await visitWithoutVerifier('/week/1');
  } finally {
    page.off('request', inspectBrowserRequest);
    await releaseTestUser(admin, learner.id);
  }
});
