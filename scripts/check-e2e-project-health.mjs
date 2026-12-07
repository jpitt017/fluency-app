#!/usr/bin/env node
/**
 * Read-only preflight: if the isolated E2E project is down, stop before the
 * lock, migrations, Playwright, or cleanup can pile more load onto it.
 */
import { pathToFileURL } from 'node:url';
import { assertE2ESupabaseApiTarget } from './assert-e2e-supabase-target.mjs';

const DEFAULT_TIMEOUT_MS = 8_000;

function unhealthyMessage(projectRef, detail) {
  return (
    `Isolated E2E project ${projectRef} is unhealthy (${detail}). `
    + 'Not starting Playwright, migrations, or cleanup. '
    + 'Restore the project to ACTIVE_HEALTHY before rerunning.'
  );
}

async function fetchWithTimeout(fetchImpl, url, { headers, timeoutMs }) {
  try {
    return await fetchImpl(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError' || /aborted|timed? ?out/i.test(message)) {
      throw new Error(`timed out after ${timeoutMs}ms`);
    }
    throw error;
  }
}

async function probe(fetchImpl, name, url, { headers, timeoutMs }) {
  const response = await fetchWithTimeout(fetchImpl, url, { headers, timeoutMs });
  if (!response.ok) throw new Error(`${name} HTTP ${response.status}`);
  return response;
}

/**
 * Fail closed unless Auth and PostgREST answer quickly on the pinned E2E
 * project. Optional management-API status is used when a token is present.
 */
export async function checkE2EProjectHealth({
  fetchImpl = fetch,
  env = process.env,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  const { projectRef, projectUrl, anonKey, serviceRoleKey } = assertE2ESupabaseApiTarget(env);
  try {
    await probe(fetchImpl, 'Auth', `${projectUrl}/auth/v1/health`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
      timeoutMs,
    });
    // Service role: anon OpenAPI on /rest/v1/ is 401 on this project and is
    // not a health signal. A one-row profiles read is the PostgREST+DB ping.
    await probe(fetchImpl, 'PostgREST', `${projectUrl}/rest/v1/profiles?select=id&limit=1`, {
      headers: { apikey: serviceRoleKey, Authorization: `Bearer ${serviceRoleKey}` },
      timeoutMs,
    });
  } catch (error) {
    throw new Error(unhealthyMessage(projectRef, error instanceof Error ? error.message : String(error)));
  }

  const token = env.SUPABASE_ACCESS_TOKEN || env.E2E_SUPABASE_ACCESS_TOKEN;
  if (token) {
    try {
      const response = await fetchWithTimeout(fetchImpl, `https://api.supabase.com/v1/projects/${projectRef}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        timeoutMs,
      });
      if (!response.ok) throw new Error(`Management API HTTP ${response.status}`);
      const body = await response.json();
      const status = typeof body?.status === 'string' ? body.status : '';
      if (status && status !== 'ACTIVE_HEALTHY') {
        throw new Error(`status ${status}`);
      }
    } catch (error) {
      throw new Error(unhealthyMessage(projectRef, error instanceof Error ? error.message : String(error)));
    }
  }
  return { projectRef, healthy: true };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { projectRef } = await checkE2EProjectHealth();
    console.log(`PASS: isolated E2E project ${projectRef} is healthy.`);
  } catch (error) {
    console.error(`::error title=E2E project unhealthy::${error.message}`);
    process.exitCode = 1;
  }
}
