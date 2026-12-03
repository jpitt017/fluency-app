import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareE2EJobKeys,
  e2eJobKey,
  findBlockingE2EJob,
  waitForE2EProjectLock,
} from '../../scripts/lib/e2e-job-lock.mjs';

const job = (overrides) => ({
  id: 1,
  run_id: 100,
  run_attempt: 1,
  name: 'playwright-e2e',
  status: 'in_progress',
  started_at: '2026-12-03T10:00:00Z',
  html_url: 'https://example.test/job/1',
  ...overrides,
});

const me = job({ id: 10, run_id: 200, started_at: '2026-12-03T10:05:00Z' });

test('the oldest running E2E job goes first, regardless of branch', () => {
  const older = job({ id: 11, run_id: 150, started_at: '2026-12-03T10:04:00Z' });
  const newer = job({ id: 12, run_id: 250, started_at: '2026-12-03T10:06:00Z' });
  assert.equal(findBlockingE2EJob([me, newer, older], me)?.id, 11);
  assert.equal(findBlockingE2EJob([me, newer], me), null);
});

test('queued and completed jobs never block: they start later and will wait for us', () => {
  const queued = job({ id: 11, run_id: 150, status: 'queued', started_at: null });
  const completed = job({ id: 12, run_id: 160, status: 'completed', started_at: '2026-12-03T09:00:00Z' });
  assert.equal(findBlockingE2EJob([me, queued, completed], me), null);
});

test('a re-run gets a fresh start time and queues behind the current holder', () => {
  const rerun = job({ id: 11, run_id: 150, run_attempt: 2, started_at: '2026-12-03T10:07:00Z' });
  assert.equal(findBlockingE2EJob([me, rerun], me), null, 'the newer re-run waits for us');
  const earlier = job({ id: 12, run_id: 300, started_at: '2026-12-03T10:04:30Z' });
  assert.equal(findBlockingE2EJob([me, earlier], me)?.id, 12);
});

test('identical start times are ordered deterministically by run, attempt and job id', () => {
  const sameStart = '2026-12-03T10:05:00Z';
  const lowerRun = job({ id: 99, run_id: 199, started_at: sameStart });
  const higherRun = job({ id: 1, run_id: 201, started_at: sameStart });
  assert.equal(findBlockingE2EJob([me, higherRun], me), null);
  assert.equal(findBlockingE2EJob([me, lowerRun], me)?.id, 99);
  assert.ok(compareE2EJobKeys(e2eJobKey(lowerRun), e2eJobKey(me)) < 0);
});

test('only the E2E job blocks; other jobs in the same workflow do not', () => {
  const other = job({ id: 11, run_id: 150, name: 'build-and-offline-evals', started_at: '2026-12-03T09:00:00Z' });
  assert.equal(findBlockingE2EJob([me, other], me), null);
});

test('waits until the older job finishes, then takes the lock', async () => {
  let polls = 0;
  const older = job({ id: 11, run_id: 150, started_at: '2026-12-03T10:04:00Z' });
  const messages = [];
  await waitForE2EProjectLock({
    listJobs: async () => {
      polls += 1;
      return polls < 3 ? [me, older] : [me, { ...older, status: 'completed' }];
    },
    me,
    pollMs: 1,
    sleep: async () => {},
    log: (line) => messages.push(line),
  });
  assert.equal(polls, 3);
  assert.ok(messages.some((line) => /Waiting/.test(line)));
  assert.ok(messages.some((line) => /available/.test(line)));
});

test('fails rather than proceeding when the wait times out', async () => {
  const older = job({ id: 11, run_id: 150, started_at: '2026-12-03T10:04:00Z' });
  let clock = 0;
  await assert.rejects(
    waitForE2EProjectLock({
      listJobs: async () => [me, older],
      me,
      pollMs: 1,
      timeoutMs: 5,
      now: () => clock,
      sleep: async (ms) => { clock += ms; },
      log: () => {},
    }),
    /Timed out waiting for the shared E2E project lock/,
  );
});
test('the GitHub lock step finds this job and waits for an older E2E job only', async () => {
  const { runE2EJobLock } = await import('../../scripts/ci-e2e-lock.mjs');
  const me = {
    id: 10,
    run_id: 200,
    run_attempt: 1,
    name: 'playwright-e2e',
    status: 'in_progress',
    started_at: '2026-12-03T10:05:00Z',
    html_url: 'https://example.test/job/10',
  };
  const older = {
    id: 11,
    run_id: 150,
    run_attempt: 1,
    name: 'playwright-e2e',
    status: 'in_progress',
    started_at: '2026-12-03T10:04:00Z',
    html_url: 'https://example.test/job/11',
  };
  let olderStatus = 'in_progress';
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    const body = (value) => new Response(JSON.stringify(value), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
    if (url.includes('/runs/200/attempts/1/jobs')) return body({ total_count: 1, jobs: [me] });
    if (url.includes('/workflows/ci.yml/runs') && url.includes('status=in_progress')) {
      return body({ total_count: 2, workflow_runs: [{ id: 150, run_attempt: 1 }, { id: 200, run_attempt: 1 }] });
    }
    if (url.includes('/workflows/ci.yml/runs') && url.includes('status=queued')) {
      return body({ total_count: 0, workflow_runs: [] });
    }
    if (url.includes('/runs/150/attempts/1/jobs')) {
      return body({ total_count: 1, jobs: [{ ...older, status: olderStatus }] });
    }
    throw new Error(`Unexpected URL ${url}`);
  };
  const messages = [];
  let clock = 0;
  await runE2EJobLock({
    env: {
      GITHUB_TOKEN: 'token',
      GITHUB_REPOSITORY: 'owner/repo',
      GITHUB_RUN_ID: '200',
      GITHUB_RUN_ATTEMPT: '1',
      GITHUB_API_URL: 'https://api.github.test',
      E2E_LOCK_POLL_SECONDS: '5',
      E2E_LOCK_TIMEOUT_SECONDS: '60',
    },
    fetchImpl,
    log: (line) => messages.push(line),
    sleep: async (ms) => { clock += ms; olderStatus = 'completed'; },
    now: () => clock,
  });
  assert.ok(messages.some((line) => /Waiting for the shared isolated E2E project/.test(line)));
  assert.ok(messages.some((line) => /lock acquired/.test(line)));
  assert.ok(calls.some((url) => url.includes('/runs/150/attempts/1/jobs')));
});
