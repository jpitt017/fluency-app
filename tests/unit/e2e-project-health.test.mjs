import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import YAML from 'yaml';
import {
  E2E_PROJECT_REF,
  E2E_PROJECT_URL,
  LIVE_PROJECT_REF,
} from '../../scripts/assert-e2e-supabase-target.mjs';
import { checkE2EProjectHealth } from '../../scripts/check-e2e-project-health.mjs';

const jwt = (ref) => `header.${Buffer.from(JSON.stringify({ ref })).toString('base64url')}.signature`;
const goodEnv = () => ({
  E2E_SUPABASE_PROJECT_REF: E2E_PROJECT_REF,
  E2E_SUPABASE_URL: E2E_PROJECT_URL,
  E2E_SUPABASE_ANON_KEY: jwt(E2E_PROJECT_REF),
  E2E_SUPABASE_SERVICE_ROLE_KEY: jwt(E2E_PROJECT_REF),
});

function jsonResponse(status, body = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return body; },
  };
}

test('health check probes Auth and PostgREST on the pinned E2E project only', async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(String(url));
    return jsonResponse(200);
  };
  assert.deepEqual(await checkE2EProjectHealth({ fetchImpl, env: goodEnv() }), {
    projectRef: E2E_PROJECT_REF, healthy: true,
  });
  assert.deepEqual(urls, [
    `${E2E_PROJECT_URL}/auth/v1/health`,
    `${E2E_PROJECT_URL}/rest/v1/profiles?select=id&limit=1`,
  ]);
});

test('health check stops with a clear message when a service is down or slow', async () => {
  await assert.rejects(
    checkE2EProjectHealth({
      fetchImpl: async () => jsonResponse(503),
      env: goodEnv(),
    }),
    /Isolated E2E project frkciyjvjlnqpaifkwtz is unhealthy \(Auth HTTP 503\).*ACTIVE_HEALTHY/,
  );
  await assert.rejects(
    checkE2EProjectHealth({
      fetchImpl: async () => {
        const error = new Error('The operation was aborted');
        error.name = 'TimeoutError';
        throw error;
      },
      env: goodEnv(),
    }),
    /unhealthy \(timed out after 8000ms\).*Not starting Playwright/,
  );
});

test('health check refuses live-project credentials and reports management UNHEALTHY', async () => {
  const live = goodEnv();
  live.E2E_SUPABASE_URL = `https://${LIVE_PROJECT_REF}.supabase.co`;
  await assert.rejects(
    checkE2EProjectHealth({ fetchImpl: async () => jsonResponse(200), env: live }),
    /URL must target the dedicated project/,
  );

  const env = { ...goodEnv(), SUPABASE_ACCESS_TOKEN: 'token' };
  const fetchImpl = async (url) => {
    if (String(url).includes('api.supabase.com')) {
      return jsonResponse(200, { status: 'UNHEALTHY' });
    }
    return jsonResponse(200);
  };
  await assert.rejects(
    checkE2EProjectHealth({ fetchImpl, env }),
    /unhealthy \(status UNHEALTHY\).*Not starting Playwright/,
  );
});

test('playwright-e2e checks E2E health before the lock and leaves time for full E2E cleanup', () => {
  const workflow = YAML.parse(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const e2e = workflow.jobs['playwright-e2e'];
  assert.equal(e2e['timeout-minutes'], 75);
  const names = e2e.steps.map((step) => step.name);
  const health = names.indexOf('Check isolated E2E project health');
  const lock = names.indexOf('Wait for the shared E2E project');
  const stale = names.indexOf('Delete stale isolated E2E fixture users');
  const playwright = e2e.steps.find((step) => step.name === 'Run Playwright E2E tests');
  const cleanup = e2e.steps.find((step) => step.name === "Delete this run's isolated E2E learner and reset the user pool");
  assert.ok(health >= 0 && lock > health && stale > lock);
  assert.match(e2e.steps[health].run, /node scripts\/check-e2e-project-health\.mjs/);
  assert.equal(e2e.steps[health]['timeout-minutes'], 1);
  assert.equal(playwright['timeout-minutes'], 32);
  assert.equal(cleanup['timeout-minutes'], 5);
  assert.equal(e2e.steps[lock].env.E2E_LOCK_TIMEOUT_SECONDS, '1500');
  assert.ok(Number(e2e.steps[lock].env.E2E_LOCK_TIMEOUT_SECONDS) < e2e['timeout-minutes'] * 60);
  // The job wall clock has to cover the worst case, not just the suite: the
  // queue wait plus Playwright plus setup and the post-suite verifications.
  // A job whose every step passed was cancelled at 35 min because 25 + 26
  // does not fit in 35.
  const lockMinutes = Number(e2e.steps[lock].env.E2E_LOCK_TIMEOUT_SECONDS) / 60;
  const setupAndVerificationMinutes = 8;
  assert.ok(
    lockMinutes + playwright['timeout-minutes'] + setupAndVerificationMinutes <= e2e['timeout-minutes'],
    `the ${e2e['timeout-minutes']}-minute job cannot cover a ${lockMinutes}-minute queue wait plus a ${playwright['timeout-minutes']}-minute suite`,
  );
  const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
  assert.match(ci, /tests\/unit\/e2e-project-health\.test\.mjs/);
});
