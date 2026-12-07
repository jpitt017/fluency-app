import { pathToFileURL } from 'node:url';

// This guard intentionally pins Playwright to a verified target. Two targets
// are ever accepted, and nothing else:
//
// - the dedicated hosted project (legacy/nightly mode), pinned below — if it
//   is ever recreated, update the allowlist deliberately before running any
//   migrations or browser tests;
// - the per-runner local `supabase start` stack this CI job starts itself,
//   identified by E2E_LOCAL_PROJECT_REF and pinned to the loopback API URL.
//
// Every other ref/URL combination fails closed, so a workflow typo can never
// point migrations or browser tests at live or at a foreign project.
export const E2E_PROJECT_REF = 'frkciyjvjlnqpaifkwtz';
export const E2E_PROJECT_URL = `https://${E2E_PROJECT_REF}.supabase.co`;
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
 * Local mode: the E2E job starts its own `supabase start` stack on the
 * runner, so the only accepted API target is the loopback gateway this job
 * started. Hosted URLs (including live and the legacy shared project) and any
 * other host/port fail closed; hosted project keys are refused too, because a
 * local stack only ever speaks with the keys `supabase status` printed for it.
 */
function assertLocalE2ESupabaseApiTarget({ projectRef, projectUrl, anonKey, serviceRoleKey, env }) {
  let parsedProjectUrl;
  try {
    parsedProjectUrl = new URL(projectUrl);
  } catch {
    throw new Error('E2E_SUPABASE_URL must be a valid URL');
  }
  if (parsedProjectUrl.origin !== E2E_LOCAL_PROJECT_URL || parsedProjectUrl.pathname !== '/') {
    throw new Error(`Refusing E2E API access: local mode only accepts ${E2E_LOCAL_PROJECT_URL}`);
  }
  if (projectUrl.includes(LIVE_PROJECT_REF)) {
    throw new Error('Refusing E2E API access: the live project is not an E2E target');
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
    if (keyRef === LIVE_PROJECT_REF || keyRef === E2E_PROJECT_REF) {
      throw new Error(`Refusing E2E access: ${name} belongs to a hosted Supabase project, not the local stack`);
    }
  }
  return { projectRef, projectUrl: E2E_LOCAL_PROJECT_URL, anonKey, serviceRoleKey };
}

export function assertE2ESupabaseApiTarget(env = process.env) {
  const projectRef = required(env, 'E2E_SUPABASE_PROJECT_REF');
  const projectUrl = required(env, 'E2E_SUPABASE_URL');
  const anonKey = required(env, 'E2E_SUPABASE_ANON_KEY');
  const serviceRoleKey = required(env, 'E2E_SUPABASE_SERVICE_ROLE_KEY');
  if (env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_LIVE_URL || env.SUPABASE_LIVE_ANON_KEY) {
    throw new Error('Refusing E2E configuration with legacy production Supabase credentials');
  }

  if (projectRef === E2E_LOCAL_PROJECT_REF) {
    return assertLocalE2ESupabaseApiTarget({ projectRef, projectUrl, anonKey, serviceRoleKey, env });
  }

  if (projectRef !== E2E_PROJECT_REF) {
    throw new Error(`Refusing E2E database access: expected dedicated project ${E2E_PROJECT_REF}`);
  }

  let parsedProjectUrl;
  try {
    parsedProjectUrl = new URL(projectUrl);
  } catch {
    throw new Error('E2E_SUPABASE_URL must be a valid URL');
  }
  if (parsedProjectUrl.origin !== E2E_PROJECT_URL || parsedProjectUrl.pathname !== '/') {
    throw new Error(`Refusing E2E API access: URL must target the dedicated project ${E2E_PROJECT_REF}`);
  }
  if (projectUrl.includes(LIVE_PROJECT_REF)) {
    throw new Error('Refusing E2E API access: the live project is not an E2E target');
  }
  if (env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_URL !== E2E_PROJECT_URL) {
    throw new Error('Refusing E2E app configuration: NEXT_PUBLIC_SUPABASE_URL must target the dedicated E2E project');
  }
  if (env.NEXT_PUBLIC_SUPABASE_ANON_KEY && env.NEXT_PUBLIC_SUPABASE_ANON_KEY !== anonKey) {
    throw new Error('Refusing E2E app configuration: public anon key must match E2E_SUPABASE_ANON_KEY');
  }

  for (const [name, key] of [
    ['E2E_SUPABASE_ANON_KEY', anonKey],
    ['E2E_SUPABASE_SERVICE_ROLE_KEY', serviceRoleKey],
  ]) {
    const keyRef = jwtProjectRef(key);
    if (keyRef && keyRef !== E2E_PROJECT_REF) {
      throw new Error(`Refusing E2E access: ${name} belongs to a different Supabase project`);
    }
  }

  return { projectRef: E2E_PROJECT_REF, projectUrl: E2E_PROJECT_URL, anonKey, serviceRoleKey };
}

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

  if (projectRef === E2E_LOCAL_PROJECT_REF) {
    // Local mode: the database this job's own `supabase start` printed, and
    // nothing else. Loopback host + fixed database name only; a live/foreign
    // host, a non-postgres user, or any libpq override fails closed.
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

  // The E2E workflow applies migrations incrementally to this project (it
  // never resets the schema; full replays run only on disposable local
  // Postgres). A substring match is not enough: a live/foreign host could be
  // paired with the E2E ref in the username, or a libpq query parameter could
  // override a verified host/user. Accept only Supabase's direct project host
  // or its shared session pooler with this exact project as tenant. Unknown
  // shapes fail closed.
  const username = decodeURIComponent(parsedDatabaseUrl.username);
  const hostname = parsedDatabaseUrl.hostname.toLowerCase();
  const direct = hostname === `db.${projectRef}.supabase.co` && username === 'postgres';
  const pooler = /^aws-\d+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(hostname)
    && username === `postgres.${projectRef}`;
  const allowedQuery = [...parsedDatabaseUrl.searchParams.entries()]
    .every(([name, value]) => name === 'sslmode' && ['require', 'verify-ca', 'verify-full'].includes(value));
  if (!['postgres:', 'postgresql:'].includes(parsedDatabaseUrl.protocol) || !(direct || pooler)
      || !['', '5432'].includes(parsedDatabaseUrl.port) || parsedDatabaseUrl.pathname !== '/postgres'
      || parsedDatabaseUrl.hash || !allowedQuery || databaseUrl.includes(LIVE_PROJECT_REF)) {
    throw new Error(`Refusing E2E migration access: database URL must target project ${projectRef}`);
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
