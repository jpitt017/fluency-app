/**
 * Cross-branch queue for the shared isolated E2E project.
 *
 * GitHub's `concurrency` primitive keeps only one *pending* run per group:
 * a third run cancels the run that is already waiting. That makes unrelated
 * branches cancel each other's CI. Instead, the E2E job keeps a per-branch
 * concurrency group (which cancels superseded commits on the same branch) and
 * uses this module as an in-job lock.
 *
 * The lock is the set of currently running `playwright-e2e` jobs. A job may
 * start when no *older* E2E job is running. Queued jobs are deliberately
 * ignored: a queued job starts later, will see this job as running, and will
 * wait for it. Ordering by the server-assigned job start time makes re-runs
 * (which get a fresh start time) queue behind the run they would otherwise
 * jump, and makes the order total, so two branches can never wait on each
 * other.
 */

export const DEFAULT_E2E_JOB_NAME = 'playwright-e2e';

/** Total order: server start time, then run id, attempt and job id. */
export function e2eJobKey(job) {
  const started = Date.parse(job?.started_at ?? '');
  return [
    Number.isFinite(started) ? started : 0,
    Number(job?.run_id ?? 0),
    Number(job?.run_attempt ?? 0),
    Number(job?.id ?? 0),
  ];
}

export function compareE2EJobKeys(left, right) {
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1;
  }
  return 0;
}

function isE2EJob(job, jobName) {
  const name = typeof job?.name === 'string' ? job.name : '';
  return name === jobName || name.startsWith(`${jobName} (`);
}

/**
 * Return the oldest running E2E job that must go first, or null when this job
 * may proceed. `jobs` may include queued/completed jobs; only `in_progress`
 * jobs block. The caller's own job is identified by `me.id`.
 */
export function findBlockingE2EJob(jobs, me, jobName = DEFAULT_E2E_JOB_NAME) {
  const myKey = e2eJobKey(me);
  let blocker = null;
  let blockerKey = null;
  for (const job of jobs) {
    if (!job || job.id === me.id) continue;
    if (!isE2EJob(job, jobName)) continue;
    if (job.status !== 'in_progress') continue;
    const key = e2eJobKey(job);
    if (compareE2EJobKeys(key, myKey) >= 0) continue;
    if (!blocker || compareE2EJobKeys(key, blockerKey) < 0) {
      blocker = job;
      blockerKey = key;
    }
  }
  return blocker;
}

/**
 * Poll until no older E2E job is running. `listJobs` returns every job of the
 * active workflow runs (the caller decides how to fetch them); `sleep` and
 * `now` are injectable so the queue can be tested without waiting.
 */
export async function waitForE2EProjectLock({
  listJobs,
  me,
  jobName = DEFAULT_E2E_JOB_NAME,
  pollMs = 45_000,
  timeoutMs = 90 * 60_000,
  now = () => Date.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = (line) => console.log(line),
}) {
  if (!Number.isFinite(Date.parse(me?.started_at ?? ''))) {
    throw new Error('This E2E job has no server start time; refusing to guess the lock order');
  }
  const deadline = now() + timeoutMs;
  for (;;) {
    const jobs = await listJobs();
    const blocker = findBlockingE2EJob(jobs, me, jobName);
    if (!blocker) {
      log('The shared isolated E2E project is available; taking the lock.');
      return;
    }
    if (now() >= deadline) {
      const label = blocker.html_url || `job ${blocker.id}`;
      throw new Error(`Timed out waiting for the shared E2E project lock held by ${label}`);
    }
    const label = blocker.html_url || `job ${blocker.id}`;
    log(`Waiting for the shared isolated E2E project: ${label} started first (${blocker.started_at}).`);
    await sleep(pollMs);
  }
}