import { randomBytes } from 'node:crypto';

/** Identify fixtures from one isolated GitHub Actions run and attempt. */
export function e2eFixtureScope(env) {
  const runId = env.E2E_RUN_ID;
  const runAttempt = env.E2E_RUN_ATTEMPT;
  if (!/^[a-z0-9-]{1,24}$/i.test(runId ?? '') || !/^[1-9][0-9]{0,3}$/.test(runAttempt ?? '')) {
    throw new Error('Invalid isolated E2E fixture run or attempt');
  }
  return { runId, runAttempt, emailPrefix: `e2e-fixture-${runId}-${runAttempt}-`.toLowerCase() };
}

export function newE2EFixtureEmail(scope) {
  return `${scope.emailPrefix}${Date.now()}-${randomBytes(4).toString('hex')}@example.test`;
}

/** Require both the run-scoped address and server-controlled app metadata. */
export function isE2EFixture(user, scope) {
  const email = typeof user?.email === 'string' ? user.email.toLowerCase() : '';
  if (!email.startsWith(scope.emailPrefix)) return false;
  const suffix = email.slice(scope.emailPrefix.length);
  return /^[0-9]{13}-[0-9a-f]{8}@example\.test$/.test(suffix)
    && user.app_metadata?.arena_e2e_fixture === true
    && user.app_metadata?.arena_e2e_run_id === scope.runId
    && user.app_metadata?.arena_e2e_run_attempt === scope.runAttempt;
}

const SEED_EMAIL = /^e2e-([0-9]+)-([1-9][0-9]*)@example\.invalid$/;
const TAGGED_FIXTURE_EMAIL = /^e2e-fixture-([a-z0-9-]{1,24})-([1-9][0-9]{0,3})-([0-9]{13})-([0-9a-f]{8})@example\.test$/;

/**
 * Identify a fixture from *any* CI run, not just the current one. This is the
 * only predicate allowed to select users for stale-fixture cleanup, so it
 * requires the reserved example domain and, for tagged fixtures, the
 * server-controlled metadata written by createTestUser().
 */
export function e2eFixtureIdentity(user) {
  const email = typeof user?.email === 'string' ? user.email.toLowerCase() : '';
  const seed = email.match(SEED_EMAIL);
  if (seed) return { kind: 'seed', runId: seed[1], runAttempt: seed[2] };

  const tagged = email.match(TAGGED_FIXTURE_EMAIL);
  if (!tagged) return null;
  if (user?.app_metadata?.arena_e2e_fixture !== true) return null;
  if (user.app_metadata?.arena_e2e_run_id !== tagged[1]) return null;
  if (user.app_metadata?.arena_e2e_run_attempt !== tagged[2]) return null;
  return { kind: 'tagged', runId: tagged[1], runAttempt: tagged[2] };
}

/** A fixture is stale only when it is positively identified and older than maxAgeMs. */
export function isStaleE2EFixture(user, { now = Date.now(), maxAgeMs = 2 * 60 * 60 * 1000 } = {}) {
  if (!e2eFixtureIdentity(user)) return false;
  const createdAt = Date.parse(user?.created_at ?? '');
  if (!Number.isFinite(createdAt)) return false;
  return now - createdAt > maxAgeMs;
}

export function selectStaleE2EFixtures(users, options) {
  return (Array.isArray(users) ? users : []).filter((user) => isStaleE2EFixture(user, options));
}
