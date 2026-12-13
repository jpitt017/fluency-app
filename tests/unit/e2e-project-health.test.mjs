import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import YAML from 'yaml';
import {
  E2E_LOCAL_PROJECT_REF,
  E2E_LOCAL_PROJECT_URL,
  LIVE_PROJECT_REF,
} from '../../scripts/assert-e2e-supabase-target.mjs';
import { checkE2EProjectHealth } from '../../scripts/check-e2e-project-health.mjs';

const jwt = (ref) => `header.${Buffer.from(JSON.stringify({ ref })).toString('base64url')}.signature`;
const goodEnv = () => ({
  E2E_SUPABASE_PROJECT_REF: E2E_LOCAL_PROJECT_REF,
  E2E_SUPABASE_URL: E2E_LOCAL_PROJECT_URL,
  E2E_SUPABASE_ANON_KEY: jwt(E2E_LOCAL_PROJECT_REF),
  E2E_SUPABASE_SERVICE_ROLE_KEY: jwt(E2E_LOCAL_PROJECT_REF),
});

function jsonResponse(status, body = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return body; },
  };
}

test('health check probes Auth and PostgREST on the job-local E2E stack only', async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(String(url));
    return jsonResponse(200);
  };
  assert.deepEqual(await checkE2EProjectHealth({ fetchImpl, env: goodEnv() }), {
    projectRef: E2E_LOCAL_PROJECT_REF, healthy: true,
  });
  assert.deepEqual(urls, [
    `${E2E_LOCAL_PROJECT_URL}/auth/v1/health`,
    `${E2E_LOCAL_PROJECT_URL}/rest/v1/profiles?select=id&limit=1`,
  ]);
});

test('health check stops with a clear message when a service is down or slow', async () => {
  await assert.rejects(
    checkE2EProjectHealth({
      fetchImpl: async () => jsonResponse(503),
      env: goodEnv(),
    }),
    /Isolated E2E project local-e2e is unhealthy \(Auth HTTP 503\).*ACTIVE_HEALTHY/,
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
    /local mode only accepts/,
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

test('playwright-e2e checks the local stack before touching the schema and keeps the budgets', () => {
  const workflow = YAML.parse(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const e2e = workflow.jobs['playwright-e2e'];
  // 95 = the original 75-minute budget plus the task-37 before/after
  // screenshot pass (a base-branch build and a second capture); the sum
  // below still has to fit inside it.
  assert.equal(e2e['timeout-minutes'], 95);
  const names = e2e.steps.map((step) => step.name);
  const start = names.indexOf('Start the local Supabase stack for this job');
  const health = names.indexOf('Check isolated E2E project health');
  const replay = names.indexOf('Replay every migration from this tree into the local stack');
  const seed = names.indexOf('Seed isolated E2E learner and minimal fixture');
  const playwright = e2e.steps.find((step) => step.name === 'Run Playwright E2E tests');
  const cleanup = e2e.steps.find((step) => step.name === "Delete this run's isolated E2E learner and reset the user pool");
  const verify = names.indexOf('Verify isolated E2E Supabase configuration');
  assert.ok(start >= 0 && verify > start && replay > verify && health > replay && seed > health,
    'start -> guard -> replay -> health -> seed: health reads the replayed schema');
  assert.match(e2e.steps[health].run, /node scripts\/check-e2e-project-health\.mjs/);
  assert.equal(e2e.steps[health]['timeout-minutes'], 1);
  assert.equal(playwright['timeout-minutes'], 32);
  assert.equal(cleanup['timeout-minutes'], 5);
  // There is no lock wait any more, but the wall clock still has to cover
  // the worst case, not just the suite: stack start and image pulls, a full
  // migration replay, seed and build, plus Playwright and the post-suite
  // verifications. A job whose every step passed was once cancelled at
  // 35 minutes, so keep the generous budget.
  // The 8-minute screenshot capture (every learner page at 375 px AND at
  // desktop width) runs in the same job, so the verification budget covers it
  // too — as does the task-37 "before" pass, which builds the PR base and
  // captures the same set against it for the before/after artifact pair.
  const screens = e2e.steps.find((step) => step.name === 'Capture every learner page at 375 px and desktop');
  assert.ok(screens, 'the phone and desktop screenshot sets have their own step');
  assert.equal(screens['timeout-minutes'], 8);
  assert.match(screens.run, /playwright-screens\.config\.mjs/);
  const upload = e2e.steps.find((step) => step.name === 'Upload the 375 px learner screenshots');
  assert.ok(upload, 'the phone screenshot set is uploaded as an artifact');
  assert.equal(upload.with.name, 'learner-screens-375');
  assert.match(upload.with.path, /learner-screens\/375$/);
  const desktopUpload = e2e.steps.find((step) => step.name === 'Upload the desktop learner screenshots');
  assert.ok(desktopUpload, 'the desktop screenshot set is uploaded as an artifact');
  assert.equal(desktopUpload.with.name, 'learner-screens-desktop');
  assert.match(desktopUpload.with.path, /learner-screens\/desktop$/);
  const before = e2e.steps.find((step) => step.name === 'Capture the base branch learner pages (before)');
  assert.ok(before, 'the before half of the before/after pair has its own step');
  assert.equal(before['timeout-minutes'], 20);
  assert.match(before.run, /playwright-screens\.config\.mjs/);
  assert.match(before.run, /SCREENS_OUT=test-results\/learner-screens-before/);
  assert.match(before.if, /github\.event_name == 'pull_request'/, 'a push build has no base to compare against');
  const beforeUpload = e2e.steps.find((step) => step.name === 'Upload the base branch learner screenshots (before)');
  assert.ok(beforeUpload, 'the before screenshots are uploaded as an artifact');
  assert.equal(beforeUpload.with.name, 'learner-screens-before');
  const setupMinutes = 25;
  const verificationMinutes = 8 + screens['timeout-minutes'] + before['timeout-minutes'];
  assert.ok(
    setupMinutes + playwright['timeout-minutes'] + verificationMinutes <= e2e['timeout-minutes'],
    `the ${e2e['timeout-minutes']}-minute job cannot cover ${setupMinutes} min of setup + a ${playwright['timeout-minutes']}-minute suite + ${verificationMinutes} min of verification`,
  );
  const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
  assert.match(ci, /tests\/unit\/e2e-project-health\.test\.mjs/);
  // The lock wait it used to pin is gone with the shared project.
  assert.doesNotMatch(ci, /Wait for hosted E2E|E2E_LOCK_TIMEOUT_SECONDS/);
});
