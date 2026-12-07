import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { E2E_LOCAL_PROJECT_URL, LIVE_PROJECT_REF } from './assert-e2e-supabase-target.mjs';

/**
 * Read `supabase status -o json` for the local stack this CI job started and
 * print the `KEY=value` lines to append to `$GITHUB_ENV`.
 *
 * Fail closed: the status must describe the loopback stack the job's own
 * target guard accepts — the API URL is exactly `http://127.0.0.1:54321`, the
 * database URL is a loopback Postgres URL, and both keys are present. A
 * surprising status (wrong port, a hosted URL, a missing key) stops the job
 * before migrations, seeding or browser tests can run against it.
 */

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

function pick(status, ...keys) {
  for (const key of keys) {
    const value = status[key];
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return '';
}

function assertLoopbackDatabaseUrl(databaseUrl) {
  let parsed;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error('supabase status did not print a valid DB_URL');
  }
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const allowedQuery = [...parsed.searchParams.entries()]
    .every(([name, value]) => name === 'sslmode' && ['disable', 'allow'].includes(value));
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !LOOPBACK_HOSTS.has(hostname)
      || parsed.pathname !== '/postgres' || parsed.hash || !allowedQuery
      || databaseUrl.includes(LIVE_PROJECT_REF)) {
    throw new Error(`supabase status printed a database URL this job may not use: ${parsed.protocol}//${parsed.hostname}${parsed.port ? `:${parsed.port}` : ''}${parsed.pathname}`);
  }
}

export function exportLocalSupabaseEnv(status, { stdout = process.stdout } = {}) {
  if (!status || typeof status !== 'object' || Array.isArray(status)) {
    throw new Error('supabase status output must be a JSON object');
  }
  const apiUrl = pick(status, 'API_URL', 'api_url');
  const anonKey = pick(status, 'ANON_KEY', 'anon_key');
  const serviceRoleKey = pick(status, 'SERVICE_ROLE_KEY', 'service_role_key');
  const dbUrl = pick(status, 'DB_URL', 'db_url');
  if (!apiUrl || !anonKey || !serviceRoleKey || !dbUrl) {
    throw new Error('supabase status is missing API_URL, ANON_KEY, SERVICE_ROLE_KEY or DB_URL');
  }
  if (apiUrl !== E2E_LOCAL_PROJECT_URL) {
    throw new Error(`Refusing local E2E API URL: expected ${E2E_LOCAL_PROJECT_URL}, got ${apiUrl}`);
  }
  assertLoopbackDatabaseUrl(dbUrl);
  for (const [name, value] of [['ANON_KEY', anonKey], ['SERVICE_ROLE_KEY', serviceRoleKey], ['DB_URL', dbUrl]]) {
    if (/[\r\n]/.test(value)) throw new Error(`${name} contains a newline; refusing to export it`);
  }
  const lines = [
    `E2E_SUPABASE_URL=${apiUrl}`,
    `E2E_SUPABASE_ANON_KEY=${anonKey}`,
    `E2E_SUPABASE_SERVICE_ROLE_KEY=${serviceRoleKey}`,
    `E2E_SUPABASE_DB_URL=${dbUrl}`,
    `NEXT_PUBLIC_SUPABASE_ANON_KEY=${anonKey}`,
  ];
  stdout.write(`${lines.join('\n')}\n`);
  return lines;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const file = process.argv[2];
    if (!file) throw new Error('Usage: node scripts/export-local-supabase-env.mjs <supabase-status.json>');
    exportLocalSupabaseEnv(JSON.parse(readFileSync(file, 'utf8')));
  } catch (error) {
    console.error(`::error title=Local Supabase status::${error.message}`);
    process.exitCode = 1;
  }
}
