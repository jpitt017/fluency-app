import { pathToFileURL } from 'node:url';

// The E2E job owns one fresh `supabase start` stack per runner. No hosted
// Supabase project is an allowed target.
export const LIVE_PROJECT_REF = 'ebzmkhrssgnzmixfsuso';
export const E2E_LOCAL_PROJECT_REF = 'local-e2e';
export const E2E_LOCAL_PROJECT_URL = 'http://127.0.0.1:54321';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

function required(env, name) {
  const value = env[name];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Missing required E2E configuration: ${name}`);
  }
  return value;
}

// Only the old key type names its project. A new key (sb_...) does not, so for
// those the exact loopback URL check below is what keeps E2E off the live project.
function jwtProjectRef(value) {
  const parts = value.split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return typeof payload.ref === 'string' ? payload.ref : null;
  } catch {
    return null;
  }
}

/**
 * The browser/API side of E2E is local-only. Validate before any Supabase
 * client is constructed so a stale secret or env file cannot send even a
 * read request to a hosted project.
 */
export function assertE2ESupabaseApiTarget(env = process.env) {
  const projectRef = required(env, 'E2E_SUPABASE_PROJECT_REF');
  const projectUrl = required(env, 'E2E_SUPABASE_URL');
  const anonKey = required(env, 'E2E_SUPABASE_ANON_KEY');
  const serviceRoleKey = required(env, 'E2E_SUPABASE_SERVICE_ROLE_KEY');

  if (env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_LIVE_URL || env.SUPABASE_LIVE_ANON_KEY) {
    throw new Error('Refusing E2E configuration with legacy production Supabase credentials');
  }
  if (projectRef !== E2E_LOCAL_PROJECT_REF) {
    throw new Error(`Refusing E2E API access: only ${E2E_LOCAL_PROJECT_REF} is allowed`);
  }

  let parsedProjectUrl;
  try {
    parsedProjectUrl = new URL(projectUrl);
  } catch {
    throw new Error('E2E_SUPABASE_URL must be a valid URL');
  }
  if (parsedProjectUrl.origin !== E2E_LOCAL_PROJECT_URL || parsedProjectUrl.pathname !== '/') {
    throw new Error(`Refusing E2E API access: local mode only accepts ${E2E_LOCAL_PROJECT_URL}`);
  }
  if (env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_URL !== E2E_LOCAL_PROJECT_URL) {
    throw new Error('Refusing E2E app configuration: NEXT_PUBLIC_SUPABASE_URL must target the local E2E stack');
  }
  if (env.NEXT_PUBLIC_SUPABASE_ANON_KEY && env.NEXT_PUBLIC_SUPABASE_ANON_KEY !== anonKey) {
    throw new Error('Refusing E2E app configuration: public anon key must match E2E_SUPABASE_ANON_KEY');
  }

  for (const [name, key] of [
    ['E2E_SUPABASE_ANON_KEY', anonKey],
    ['E2E_SUPABASE_SERVICE_ROLE_KEY', serviceRoleKey],
  ]) {
    const keyRef = jwtProjectRef(key);
    if (keyRef === LIVE_PROJECT_REF) {
      throw new Error(`Refusing E2E access: ${name} belongs to the live Supabase project`);
    }
  }

  return { projectRef, projectUrl: E2E_LOCAL_PROJECT_URL, anonKey, serviceRoleKey };
}

/**
 * Validate the database side of the same per-run local stack. This guard is
 * intentionally stricter than a host substring check: no hosted DB, alternate
 * database, non-postgres user, or libpq override is accepted.
 */
export function assertE2ESupabaseTarget(env = process.env) {
  const { projectRef, projectUrl } = assertE2ESupabaseApiTarget(env);
  const databaseUrl = required(env, 'E2E_SUPABASE_DB_URL');
  const runId = required(env, 'E2E_RUN_ID');
  const runAttempt = required(env, 'E2E_RUN_ATTEMPT');
  const userEmail = required(env, 'E2E_USER_EMAIL');
  required(env, 'E2E_USER_PASSWORD');

  if (userEmail !== `e2e-${runId}-${runAttempt}@example.invalid`) {
    throw new Error('E2E_USER_EMAIL must be unique to this GitHub run and attempt');
  }

  let parsedDatabaseUrl;
  try {
    parsedDatabaseUrl = new URL(databaseUrl);
  } catch {
    throw new Error('E2E_SUPABASE_DB_URL must be a valid Postgres URL');
  }

  const username = decodeURIComponent(parsedDatabaseUrl.username);
  const hostname = parsedDatabaseUrl.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const allowedQuery = [...parsedDatabaseUrl.searchParams.entries()]
    .every(([name, value]) => name === 'sslmode' && ['disable', 'allow'].includes(value));
  if (!['postgres:', 'postgresql:'].includes(parsedDatabaseUrl.protocol)
      || !LOOPBACK_HOSTS.has(hostname) || username !== 'postgres'
      || !/^\d+$/.test(parsedDatabaseUrl.port) || parsedDatabaseUrl.pathname !== '/postgres'
      || parsedDatabaseUrl.hash || !allowedQuery || databaseUrl.includes(LIVE_PROJECT_REF)) {
    throw new Error('Refusing E2E migration access: local mode only accepts this job\'s loopback Postgres URL');
  }

  return { projectRef, projectUrl };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const target = assertE2ESupabaseTarget();
    console.log(`E2E Supabase target verified: ${target.projectRef}; run ${process.env.E2E_RUN_ID}, attempt ${process.env.E2E_RUN_ATTEMPT}`);
  } catch (error) {
    // Put the non-secret reason on the check run itself so CI configuration
    // failures are diagnosable even if Actions log downloads are unavailable.
    console.error(`::error title=E2E Supabase target guard::${error.message}`);
    process.exitCode = 1;
  }
}
