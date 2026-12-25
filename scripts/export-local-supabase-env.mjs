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
 *
 * The local stack has both Supabase key types. The default is the new type
 * (publishable and secret); `--keys=old` uses the anon and service_role JWTs.
 * The setting names are the same for both, as they are on Vercel and GitHub.
 */

const KEY_FIELDS = {
  new: { public: ['PUBLISHABLE_KEY', 'publishable_key'], server: ['SECRET_KEY', 'secret_key'] },
  old: { public: ['ANON_KEY', 'anon_key'], server: ['SERVICE_ROLE_KEY', 'service_role_key'] },
};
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

export function exportLocalSupabaseEnv(status, { stdout = process.stdout, keys = 'new' } = {}) {
  const fields = Object.hasOwn(KEY_FIELDS, keys) ? KEY_FIELDS[keys] : null;
  if (!fields) throw new Error('--keys must be new or old');
  const otherFields = KEY_FIELDS[keys === 'new' ? 'old' : 'new'];
  if (!status || typeof status !== 'object' || Array.isArray(status)) {
    throw new Error('supabase status output must be a JSON object');
  }
  const apiUrl = pick(status, 'API_URL', 'api_url');
  const anonKey = pick(status, ...fields.public);
  const serviceRoleKey = pick(status, ...fields.server);
  // For the key-change browser test only: the same stack's other key type.
  const otherServerKey = pick(status, ...otherFields.server);
  const dbUrl = pick(status, 'DB_URL', 'db_url');
  if (!apiUrl || !anonKey || !serviceRoleKey || !dbUrl) {
    throw new Error(`supabase status is missing API_URL, ${fields.public[0]}, ${fields.server[0]} or DB_URL`);
  }
  if (apiUrl !== E2E_LOCAL_PROJECT_URL) {
    throw new Error(`Refusing local E2E API URL: expected ${E2E_LOCAL_PROJECT_URL}, got ${apiUrl}`);
  }
  assertLoopbackDatabaseUrl(dbUrl);
  for (const [name, value] of [[fields.public[0], anonKey], [fields.server[0], serviceRoleKey], [otherFields.server[0], otherServerKey], ['DB_URL', dbUrl]]) {
    if (/[\r\n]/.test(value)) throw new Error(`${name} contains a newline; refusing to export it`);
  }
  const lines = [
    `E2E_SUPABASE_URL=${apiUrl}`,
    `E2E_SUPABASE_ANON_KEY=${anonKey}`,
    `E2E_SUPABASE_SERVICE_ROLE_KEY=${serviceRoleKey}`,
    `E2E_SUPABASE_DB_URL=${dbUrl}`,
    `NEXT_PUBLIC_SUPABASE_ANON_KEY=${anonKey}`,
    ...(otherServerKey ? [`E2E_SUPABASE_OTHER_SERVICE_ROLE_KEY=${otherServerKey}`] : []),
  ];
  stdout.write(`${lines.join('\n')}\n`);
  return lines;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [file, option = '--keys=new'] = process.argv.slice(2);
    if (!file || !option.startsWith('--keys=')) throw new Error('Usage: node scripts/export-local-supabase-env.mjs <supabase-status.json> [--keys=new|old]');
    exportLocalSupabaseEnv(JSON.parse(readFileSync(file, 'utf8')), { keys: option.slice('--keys='.length) });
  } catch (error) {
    console.error(`::error title=Local Supabase status::${error.message}`);
    process.exitCode = 1;
  }
}
