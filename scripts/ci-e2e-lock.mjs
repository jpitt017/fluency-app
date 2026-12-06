import { pathToFileURL } from 'node:url';
import {
  DEFAULT_E2E_JOB_NAME,
  e2eJobKey,
  waitForE2EProjectLock,
} from './lib/e2e-job-lock.mjs';

/**
 * GitHub-backed lock step for the shared isolated E2E project.
 *
 * It waits for older `playwright-e2e` jobs instead of using a global
 * `concurrency` group, so a third branch can never cancel the branch that is
 * already queued. A same-branch `concurrency` group in ci.yml still cancels
 * superseded commits.
 *
 * Required env: GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_RUN_ID,
 * GITHUB_RUN_ATTEMPT. Optional: GITHUB_API_URL, E2E_LOCK_JOB_NAME,
 * E2E_LOCK_WORKFLOW_FILE, E2E_LOCK_POLL_SECONDS, E2E_LOCK_TIMEOUT_SECONDS.
 */

const API_VERSION = '2022-11-28';

function required(env, name) {
  const value = env[name];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Missing required GitHub configuration: ${name}`);
  }
  return value;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nextLink(header) {
  if (typeof header !== 'string') return null;
  for (const part of header.split(',')) {
    const match = part.match(/<([^>]+)>;\s*rel="next"/);
    if (match) return match[1];
  }
  return null;
}

/**
 * Small GitHub REST client with ETag caching and rate-limit/backoff handling.
 * `fetchImpl` is injectable for tests.
 */
export function createGithubApi({ token, baseUrl, fetchImpl = fetch }) {
  const cache = new Map();

  async function get(pathOrUrl) {
    const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${baseUrl}${pathOrUrl}`;
    const cached = cache.get(url);
    const headers = {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'user-agent': 'fluency-ci-e2e-lock',
      'x-github-api-version': API_VERSION,
    };
    if (cached?.etag) headers['if-none-match'] = cached.etag;

    let lastError;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      let response;
      try {
        response = await fetchImpl(url, { headers });
      } catch (error) {
        lastError = error;
        await sleep(Math.min(30_000, 1000 * 2 ** attempt));
        continue;
      }

      if (response.status === 304 && cached) return cached.data;
      if (response.status === 403 || response.status === 429) {
        const remaining = response.headers.get('x-ratelimit-remaining');
        const reset = Number(response.headers.get('x-ratelimit-reset'));
        const retryAfter = Number(response.headers.get('retry-after'));
        if (remaining === '0' && Number.isFinite(reset)) {
          const waitMs = Math.max(1000, reset * 1000 - Date.now() + 1000);
          await sleep(Math.min(waitMs, 5 * 60_000));
          continue;
        }
        if (Number.isFinite(retryAfter) && retryAfter > 0) {
          await sleep(Math.min(retryAfter * 1000, 5 * 60_000));
          continue;
        }
      }
      if (response.status >= 500) {
        lastError = new Error(`GitHub API ${response.status} for ${url}`);
        await sleep(Math.min(30_000, 1000 * 2 ** attempt));
        continue;
      }
      if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(`GitHub API ${response.status} for ${url}: ${body.slice(0, 300)}`);
      }
      const data = await response.json();
      const etag = response.headers.get('etag');
      if (etag) cache.set(url, { etag, data });
      return data;
    }
    throw lastError instanceof Error ? lastError : new Error(`GitHub API request failed for ${url}`);
  }

  async function getAll(path) {
    const items = [];
    let next = path;
    while (next) {
      const url = next.startsWith('http') ? next : `${baseUrl}${next}`;
      // Re-implement the page fetch so the Link header is available.
      const cached = cache.get(url);
      const headers = {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'user-agent': 'fluency-ci-e2e-lock',
        'x-github-api-version': API_VERSION,
      };
      if (cached?.etag) headers['if-none-match'] = cached.etag;
      let response;
      let lastError;
      for (let attempt = 0; attempt < 6; attempt += 1) {
        try {
          response = await fetchImpl(url, { headers });
        } catch (error) {
          lastError = error;
          await sleep(Math.min(30_000, 1000 * 2 ** attempt));
          continue;
        }
        if (response.status === 304 && cached) break;
        if ((response.status === 403 || response.status === 429) && response.headers.get('x-ratelimit-remaining') === '0') {
          const reset = Number(response.headers.get('x-ratelimit-reset'));
          const waitMs = Number.isFinite(reset) ? Math.max(1000, reset * 1000 - Date.now() + 1000) : 60_000;
          await sleep(Math.min(waitMs, 5 * 60_000));
          continue;
        }
        if (response.status >= 500) {
          lastError = new Error(`GitHub API ${response.status} for ${url}`);
          await sleep(Math.min(30_000, 1000 * 2 ** attempt));
          continue;
        }
        break;
      }
      if (!response) throw lastError ?? new Error(`GitHub API request failed for ${url}`);
      if (response.status === 304 && cached) {
        items.push(...cached.data.items);
        next = cached.data.next;
        continue;
      }
      if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(`GitHub API ${response.status} for ${url}: ${body.slice(0, 300)}`);
      }
      const data = await response.json();
      const pageItems = Array.isArray(data) ? data : data[Object.keys(data).find((key) => Array.isArray(data[key])) ?? ''] ?? [];
      items.push(...pageItems);
      const link = nextLink(response.headers.get('link'));
      const etag = response.headers.get('etag');
      if (etag) cache.set(url, { etag, data: { items: pageItems, next: link } });
      next = link;
    }
    return items;
  }

  return { get, getAll };
}

function jobNameMatches(job, jobName) {
  const name = typeof job?.name === 'string' ? job.name : '';
  return name === jobName || name.startsWith(`${jobName} (`);
}

async function findOwnJob(api, { repo, runId, runAttempt, jobName }) {
  const jobs = await api.getAll(`/repos/${repo}/actions/runs/${runId}/attempts/${runAttempt}/jobs?per_page=100`);
  const own = jobs.find((job) => jobNameMatches(job, jobName) && job.status === 'in_progress');
  if (!own) throw new Error(`Could not find this run's in-progress ${jobName} job`);
  if (!Number.isFinite(Date.parse(own.started_at ?? ''))) {
    throw new Error(`This run's ${jobName} job has no server start time yet`);
  }
  return { ...own, run_id: Number(runId), run_attempt: Number(runAttempt) };
}

async function listActiveJobs(api, { repo, workflowFile, jobName, runId, runAttempt }) {
  const runs = [];
  for (const status of ['in_progress', 'queued']) {
    runs.push(...await api.getAll(`/repos/${repo}/actions/workflows/${workflowFile}/runs?status=${status}&per_page=100`));
  }
  const seenRuns = new Set();
  const jobs = [];
  for (const run of runs) {
    if (!run?.id || seenRuns.has(run.id)) continue;
    seenRuns.add(run.id);
    const attempt = Number(run.run_attempt ?? 1);
    if (Number(run.id) === Number(runId) && attempt === Number(runAttempt)) continue;
    const runJobs = await api.getAll(`/repos/${repo}/actions/runs/${run.id}/attempts/${attempt}/jobs?per_page=100`);
    for (const job of runJobs) {
      if (jobNameMatches(job, jobName)) jobs.push({ ...job, run_id: Number(run.id), run_attempt: attempt });
    }
  }
  return jobs;
}

export async function runE2EJobLock({ env = process.env, fetchImpl = fetch, log = console.log, sleep, now } = {}) {
  const token = required(env, 'GITHUB_TOKEN');
  const repo = required(env, 'GITHUB_REPOSITORY');
  const runId = required(env, 'GITHUB_RUN_ID');
  const runAttempt = required(env, 'GITHUB_RUN_ATTEMPT');
  const baseUrl = (env.GITHUB_API_URL || 'https://api.github.com').replace(/\/$/, '');
  const jobName = env.E2E_LOCK_JOB_NAME || DEFAULT_E2E_JOB_NAME;
  const workflowFile = env.E2E_LOCK_WORKFLOW_FILE || 'ci.yml';
  const pollMs = Math.max(5, Number(env.E2E_LOCK_POLL_SECONDS || 45)) * 1000;
  const timeoutMs = Math.max(1, Number(env.E2E_LOCK_TIMEOUT_SECONDS || 1500)) * 1000;

  const api = createGithubApi({ token, baseUrl, fetchImpl });
  const me = await findOwnJob(api, { repo, runId, runAttempt, jobName });
  log(`E2E lock candidate: run ${runId} attempt ${runAttempt}, job ${me.id}, started ${me.started_at}.`);
  await waitForE2EProjectLock({
    listJobs: () => listActiveJobs(api, { repo, workflowFile, jobName, runId, runAttempt }),
    me,
    jobName,
    pollMs,
    timeoutMs,
    log,
    ...(sleep ? { sleep } : {}),
    ...(now ? { now } : {}),
  });
  log(`E2E lock acquired by run ${runId} attempt ${runAttempt}; this job is the oldest active ${jobName} job.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await runE2EJobLock();
  } catch (error) {
    console.error(`::error title=E2E project lock::${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

// Keep the key helper reachable for callers that want to log the same order.
export { e2eJobKey };