import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { clearUsersStorage, removeStoragePaths } from '../../lib/b1b2/delete-user-storage.mjs';
import { assertE2ESupabaseApiTarget } from '../assert-e2e-supabase-target.mjs';
import { e2eFixtureScope, newE2EFixtureEmail } from './e2e-fixture-scope.mjs';

/**
 * Shared helpers for production-safe Supabase test users.
 *
 * Two rules, both for one reason: **a test must never send an auth email.** A
 * test address is fake, so every message sent to it bounces, and a project that
 * keeps bouncing mail gets a high bounce rate and a damaged sending domain.
 * Supabase flags exactly this.
 *
 * 1. Users are created with the **admin API** (`auth.admin.createUser`) and
 *    `email_confirm: true`, so the account is confirmed on creation and no
 *    confirmation mail is queued. Sign-in then works with a password.
 * 2. Nothing in a test may call the public `signUp` (or any other flow that
 *    sends mail: magic link, recovery, invite). Tests sign in with a password,
 *    which sends nothing. `no-auth-email.test.mjs` fails the build if a test or
 *    a check ever calls one of those again.
 *
 * Isolated-E2E browser tests do not create/delete an auth user per test any
 * more: they borrow from the fixed pool in `./e2e-user-pool.mjs`
 * (`acquireTestUser`/`releaseTestUser`), which resets the borrower's data with
 * `resetTestUsersData` below. `createTestUser`/`deleteTestUser` remain for
 * production checks and one-off scripts that must own a whole auth account.
 */

/** Every auth flow that sends an email. Kept here so the guard and the docs agree. */
export const EMAIL_SENDING_AUTH_CALLS = [
  'signUp',
  'signInWithOtp',
  'resetPasswordForEmail',
  'inviteUserByEmail',
  'resend',
];

/**
 * The public tables a test user can write to, cleared before the profile row.
 * Keep this in lockstep with `verify_delete_my_learning_data_coverage()`:
 * every public BASE TABLE with a `user_id` column (plus `subscriptions` and
 * `pilot_learners`, which the coverage RPC excludes but pool reset still
 * wipes so a borrowed account is indistinguishable from a fresh one), and every
 * table that owns learner rows through `owner_id` instead (0101's
 * `teacher_feedback`: a teacher writes it, the learner owns it).
 */
export const USER_TABLES = [
  'ai_request_logs',
  'ai_usage_events',
  'ai_usage_resets',
  'pilot_learners',
  'checkpoint_attempts',
  'curriculum_preferences',
  'daily_sessions',
  'enrollments',
  'error_review_cards',
  'learner_errors',
  'lesson_progress',
  'mediation_attempts',
  'practice_attempts',
  'skill_levels',
  'speaking_attempts',
  'subscriptions',
  'user_badges',
  'vocab_cards',
  'vocab_reviews',
  'weekly_reports',
  'week_output_submissions',
  'week_input_submissions',
  'week_vocabulary_attempts',
  'week_grammar_attempts',
  'week_sentence_practice',
  'week_input_answers',
  'week_input_reflections',
  'learner_extra_words',
  'extra_input_log',
  'review_time_daily',
  'external_test_results',
  'week_skill_completions',
  'week_speaking_checks',
  'week_speaking_takes',
  'week_speaking_flows',
  'week_speaking_deletion_locks',
  'week_speaking_attempts',
  'issue_reports',
  'issue_report_attempts',
  'writing_submissions',
  'writing_drafts',
  'speaking_part3_turns',
  'teacher_feedback',
  'xp_events',
];

/**
 * The owner column for a learner-data table. Everything before 0101 keys on
 * `user_id`; `teacher_feedback` deliberately does not, because the teacher and
 * the learner are different people and only one of them may write it.
 */
export const OWNER_COLUMN_BY_TABLE = { teacher_feedback: 'owner_id' };

/** The column a reset/coverage query must filter on for `table`. */
export function ownerColumn(table) {
  return OWNER_COLUMN_BY_TABLE[table] ?? 'user_id';
}

const STORAGE_BUCKETS = ['issue-attachments', 'speaking-recordings'];

/** Object-path columns a previous test may have written. Acquire removes these keys instead of listing Storage. */
const STORAGE_PATH_SOURCES = [
  { table: 'issue_reports', bucket: 'issue-attachments', columns: ['audio_path', 'screenshot_path'] },
  { table: 'speaking_attempts', bucket: 'speaking-recordings', columns: ['audio_path'] },
  { table: 'week_speaking_attempts', bucket: 'speaking-recordings', columns: ['first_recording_path', 'second_recording_path'] },
  { table: 'week_speaking_takes', bucket: 'speaking-recordings', columns: ['recording_path'] },
  { table: 'speaking_part3_turns', bucket: 'speaking-recordings', columns: ['recording_path'] },
];

/** Tables/columns that legitimately do not exist on older schemas (rollout pairs). */
function isMissingSchemaError(error) {
  if (!error) return false;
  if (['42P01', 'PGRST205'].includes(error.code)) return true;
  return /does not exist|could not find the table/i.test(error.message ?? '');
}

function isMissingColumnError(error) {
  if (!error) return false;
  if (['42703', 'PGRST204'].includes(error.code)) return true;
  return /column .* does not exist|could not find the .* column/i.test(error.message ?? '');
}

function chunks(values, size) {
  const out = [];
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size));
  return out;
}

/** Transient infrastructure failures worth a bounded retry (never masking): */
export function isTransientInfraError(message) {
  return /gateway|timed?\s*out|statement timeout|canceling statement|deadlock detected|schema cache|connection.*terminated|server closed|too many connections|\b502\b|\b503\b|\b504\b/i.test(message ?? '');
}

const TRANSIENT_RETRY_DELAYS_MS = [1_000, 3_000, 9_000, 20_000, 40_000];

/**
 * Run `fn` (which resolves to a PostgREST-style `{ error }` or throws) with
 * bounded retries on transient infrastructure errors only. The E2E database
 * can intermittently statement-time-out simple deletes under load;
 * retrying the same idempotent delete is safe, and exhausting the retries
 * still surfaces the error to the caller's strict handling.
 */
export async function callWithTransientRetry(fn, { retryDelaysMs = TRANSIENT_RETRY_DELAYS_MS } = {}) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const result = await fn();
      if (!result?.error || !isTransientInfraError(result.error.message) || attempt >= retryDelaysMs.length) return result;
    } catch (error) {
      if (!isTransientInfraError(error instanceof Error ? error.message : String(error)) || attempt >= retryDelaysMs.length) throw error;
    }
    await new Promise((resolve) => { setTimeout(resolve, retryDelaysMs[attempt]); });
  }
}

/** Tables the coverage RPC does not require `delete_my_learning_data()` to clear. */
export const COVERAGE_EXCLUDED_TABLES = ['subscriptions', 'pilot_learners'];

/**
 * Per-run cache of `verify_delete_my_learning_data_coverage()`. The pool used
 * to call the RPC on every acquire (1,762 calls and up to 5 s each on the
 * local E2E stack). CI primes the cache once at setup — the seed step calls
 * `primeLearnerTablesCache` — and every later acquire/reset in the same run
 * reads the table list from this file instead. Set
 * `E2E_LEARNER_TABLES_CACHE` to the cache file path; without it (unit tests,
 * local runs) every call still hits the RPC exactly as before.
 */
export function learnerTablesCachePath(env = process.env) {
  const value = env.E2E_LEARNER_TABLES_CACHE;
  return typeof value === 'string' && value ? value : '';
}

async function readLearnerTablesCache(cachePath) {
  if (!cachePath) return null;
  try {
    const parsed = JSON.parse(await readFile(cachePath, 'utf8'));
    if (parsed?.covered === true && Array.isArray(parsed.tables)
        && parsed.tables.length > 0
        && parsed.tables.every((table) => typeof table === 'string' && table)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/** Best-effort atomic write: a cache that cannot be written just means the * next caller re-runs the RPC. */
async function writeLearnerTablesCache(cachePath, entry) {
  if (!cachePath) return;
  try {
    await mkdir(path.dirname(cachePath), { recursive: true });
    const tempPath = `${cachePath}.${process.pid}.tmp`;
    await writeFile(tempPath, `${JSON.stringify(entry, null, 2)}\n`);
    await rename(tempPath, cachePath);
  } catch {
    // Cache is an optimization, never a correctness gate.
  }
}

function tablesFromCoverage(fallback, data) {
  const tables = [...new Set(fallback.filter(Boolean))];
  const missing = Array.isArray(data?.missing_tables) ? data.missing_tables : [];
  for (const table of missing) {
    if (typeof table === 'string' && table && !tables.includes(table)) tables.push(table);
  }
  return tables;
}

function coverageFailureMessage(data) {
  return (
    `delete_my_learning_data() is missing user_id tables: ${JSON.stringify(data?.missing_tables)}. `
    + 'This is an app deletion bug; stop before merging.'
  );
}

/**
 * Run the coverage RPC exactly once per run (the seed step calls this at
 * setup), fail closed if coverage is broken, and cache the resolved table
 * list so no later acquire in the run pays for the RPC again.
 */
export async function primeLearnerTablesCache(admin, { env = process.env, fallback = USER_TABLES } = {}) {
  if (typeof admin?.rpc !== 'function') return [...new Set(fallback.filter(Boolean))];
  const { data, error } = await admin.rpc('verify_delete_my_learning_data_coverage');
  if (error) throw new Error(`Could not verify delete_my_learning_data() coverage: ${error.message}`);
  if (data?.covered === false) throw new Error(coverageFailureMessage(data));
  const tables = tablesFromCoverage(fallback, data ?? {});
  await writeLearnerTablesCache(learnerTablesCachePath(env), {
    covered: true,
    missing_tables: Array.isArray(data?.missing_tables) ? data.missing_tables : [],
    tables,
    checkedAt: new Date().toISOString(),
  });
  return tables;
}

/**
 * Learner-data tables to wipe, in a fixed order so concurrent resets cannot
 * deadlock by locking the same FKs in opposite directions. Starts from
 * `USER_TABLES` and, when the coverage RPC is available, also wipes any
 * newly added `user_id` table the RPC reports as missing — so a new table
 * is covered automatically on the E2E project without a code change. A
 * primed per-run cache short-circuits the RPC; the uncached path is the
 * original behaviour.
 */
export async function learnerDataTables(admin, fallback = USER_TABLES, { env = process.env } = {}) {
  const cached = await readLearnerTablesCache(learnerTablesCachePath(env));
  if (cached) return [...cached.tables];
  const tables = [...new Set(fallback.filter(Boolean))];
  if (typeof admin?.rpc !== 'function') return tables;
  try {
    const { data, error } = await admin.rpc('verify_delete_my_learning_data_coverage');
    if (error || !data) return tables;
    const resolved = tablesFromCoverage(fallback, data);
    if (data.covered !== false) {
      await writeLearnerTablesCache(learnerTablesCachePath(env), {
        covered: true,
        missing_tables: Array.isArray(data.missing_tables) ? data.missing_tables : [],
        tables: resolved,
        checkedAt: new Date().toISOString(),
      });
    }
    return resolved;
  } catch {
    // Unit fakes and older schemas have no coverage RPC; USER_TABLES is enough.
    return tables;
  }
}

/** Fail closed when `delete_my_learning_data()` no longer covers a user_id table. */
export async function assertDeletionCoverage(admin, { env = process.env } = {}) {
  if (typeof admin?.rpc !== 'function') return;
  // A primed cache is the run's one proof of coverage; never re-pay the RPC.
  const cached = await readLearnerTablesCache(learnerTablesCachePath(env));
  if (cached) return;
  const { data, error } = await admin.rpc('verify_delete_my_learning_data_coverage');
  if (error) throw new Error(`Could not verify delete_my_learning_data() coverage: ${error.message}`);
  if (data?.covered === false) throw new Error(coverageFailureMessage(data));
  await writeLearnerTablesCache(learnerTablesCachePath(env), {
    covered: true,
    missing_tables: Array.isArray(data?.missing_tables) ? data.missing_tables : [],
    tables: tablesFromCoverage(USER_TABLES, data ?? {}),
    checkedAt: new Date().toISOString(),
  });
}

/**
 * Belt and braces: `email_confirm: true` is supposed to queue nothing, so
 * check the user really came back confirmed and with no send timestamp. If
 * the admin API ever changes behaviour, the caller fails before mail can bounce.
 */
export function assertUserConfirmedWithoutEmail(user, email) {
  if (!user?.email_confirmed_at) {
    throw new Error(`Test user ${email} was created without email_confirmed_at; refusing to leave an unconfirmed, email-sending account behind.`);
  }
  if (user.confirmation_sent_at || user.invited_at || user.recovery_sent_at) {
    throw new Error(`Test user ${email} had an auth email queued (confirmation/invite/recovery); the bounce would hit the sending domain. Check auth.admin.createUser settings.`);
  }
}

/**
 * Every auth user on the client, collected before any deletion shifts pages.
 * Transient gateway failures (the shared E2E auth service times out under
 * load) are retried a bounded number of times; anything else, or a failure
 * that outlasts the retries, still throws — enumeration never silently
 * returns a partial list that cleanup would trust.
 */
export async function listAllAuthUsers(admin, { retryDelaysMs = TRANSIENT_RETRY_DELAYS_MS } = {}) {
  const users = [];
  for (let page = 1; ; page += 1) {
    let data;
    let error;
    for (let attempt = 0; ; attempt += 1) {
      ({ data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 }));
      const transient = error && isTransientInfraError(error.message);
      if (!error || !transient || attempt >= retryDelaysMs.length) break;
      await new Promise((resolve) => { setTimeout(resolve, retryDelaysMs[attempt]); });
    }
    if (error || !Array.isArray(data?.users)) {
      throw new Error(`Could not enumerate auth users: ${error?.message ?? 'invalid response'}`);
    }
    users.push(...data.users);
    if (data.users.length < 1000) return users;
    if (page >= 1000) throw new Error('Too many auth users to safely enumerate');
  }
}

/**
 * Look up one auth user by exact email. Never paginates the whole auth
 * directory: the unit fake (and any client that exposes it) uses
 * `getUserByEmail`; production uses the profile row plus `getUserById`.
 */
export async function findAuthUserByEmail(admin, email, { retryDelaysMs = TRANSIENT_RETRY_DELAYS_MS } = {}) {
  if (typeof email !== 'string' || !email) return null;
  const wanted = email.toLowerCase();

  if (typeof admin.auth?.admin?.getUserByEmail === 'function') {
    const { data, error } = await callWithTransientRetry(
      () => admin.auth.admin.getUserByEmail(email),
      { retryDelaysMs },
    );
    if (error) throw new Error(`Could not look up auth user ${email}: ${error.message}`);
    const user = data?.user ?? null;
    if (user && user.email?.toLowerCase() !== wanted) return null;
    return user;
  }

  const profile = await callWithTransientRetry(
    () => admin.from('profiles').select('id,email').eq('email', email).maybeSingle(),
    { retryDelaysMs },
  );
  if (profile.error) throw new Error(`Could not look up profile for ${email}: ${profile.error.message}`);
  if (!profile.data?.id) return null;
  if (typeof admin.auth?.admin?.getUserById !== 'function') return null;

  const { data, error } = await callWithTransientRetry(
    () => admin.auth.admin.getUserById(profile.data.id),
    { retryDelaysMs },
  );
  if (error) {
    if (/not found/i.test(error.message ?? '')) return null;
    throw new Error(`Could not look up auth user ${email}: ${error.message}`);
  }
  const user = data?.user ?? null;
  if (user && user.email?.toLowerCase() !== wanted) return null;
  return user;
}

function isOwnedStoragePath(path, ids) {
  return ids.some((id) => path === id || path.startsWith(`${id}/`));
}

async function clearRecordedUserStorage(admin, ids, tables, report, retryDelaysMs) {
  const wanted = new Set(tables);
  const byBucket = new Map();
  for (const source of STORAGE_PATH_SOURCES) {
    if (!wanted.has(source.table)) continue;
    for (const chunk of chunks(ids, 100)) {
      try {
        const { data, error } = await callWithTransientRetry(
          () => admin.from(source.table).select(source.columns.join(',')).in('user_id', chunk),
          { retryDelaysMs },
        );
        if (error && !isMissingSchemaError(error) && !isMissingColumnError(error)) {
          report(`Could not read ${source.table} storage paths for test user(s) ${chunk.join(', ')}: ${error.message}`);
          continue;
        }
        for (const row of data ?? []) {
          for (const column of source.columns) {
            const path = row[column];
            if (typeof path !== 'string' || !path || !isOwnedStoragePath(path, ids)) continue;
            if (!byBucket.has(source.bucket)) byBucket.set(source.bucket, []);
            byBucket.get(source.bucket).push(path);
          }
        }
      } catch (error) {
        report(`Could not read ${source.table} storage paths for test user(s) ${chunk.join(', ')}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  for (const [bucket, paths] of byBucket) {
    try {
      await callWithTransientRetry(async () => {
        await removeStoragePaths(admin.storage, bucket, paths, { missingOk: true });
        return { error: null };
      }, { retryDelaysMs });
    } catch (error) {
      report(`Could not clear ${bucket} for test user(s) ${ids.join(', ')}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

/**
 * Provision a throwaway learner the admin way: confirmed on creation, so no
 * confirmation email is sent.
 *
 * Returns the password as well as the email, because a test signs in with a
 * password rather than following a link from an inbox.
 */
export async function createTestUser(admin, prefix, env = process.env) {
  let email = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
  let appMetadata;
  if (env.E2E_TAG_TEST_USERS === 'true') {
    // The final CI cleanup can discover fixtures even if a browser test times
    // out before its finally block. Never tag users on an unverified client.
    const target = assertE2ESupabaseApiTarget(env);
    if (admin.supabaseUrl !== target.projectUrl) throw new Error('Refusing to create a tagged fixture on a different Supabase client');
    const scope = e2eFixtureScope(env);
    email = newE2EFixtureEmail(scope);
    appMetadata = {
      arena_e2e_fixture: true, arena_e2e_run_id: scope.runId, arena_e2e_run_attempt: scope.runAttempt,
      arena_e2e_fixture_kind: prefix,
    };
  }
  const password = `Test!${Math.random().toString(36).slice(2)}${Date.now()}`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    ...(appMetadata ? { app_metadata: appMetadata } : {}),
    // Task 47: adult (18+) test accounts; no one-time confirmation banner.
    user_metadata: { adult_confirmed_at: '2026-01-01T00:00:00.000Z', adult_confirmation_version: 1 },
  });
  if (error || !data.user) throw new Error(`Could not create ${email}: ${error?.message ?? 'no user returned'}`);
  const user = data.user;
  assertUserConfirmedWithoutEmail(user, email);
  return { id: user.id, email, password };
}

/**
 * The `handle_new_user` trigger defaults for a profiles row. Pool reset
 * restores these (for columns the current schema actually has) instead of
 * deleting the row, because the app reads profiles on every signed-in page
 * and nothing recreates a deleted profile for an existing auth user.
 */
function profileTriggerDefaults(email) {
  return {
    email,
    full_name: null,
    avatar_url: null,
    learner_band: 'B1_low',
    target_band: 'B2_solid',
    xp_total: 0,
    streak_days: 0,
    longest_streak: 0,
    last_active_on: null,
    daily_word_goal: 10,
    timezone: 'Europe/Madrid',
    onboarding_completed: false,
    placement_result: null,
    role: 'learner',
    current_week: 1,
    stripe_customer_id: null,
    stripe_subscription_id: null,
    subscription_status: null,
    current_period_end: null,
    data_deletion_generation: randomUUID(),
    data_deletion_completed_at: null,
  };
}

const CORE_PROFILE_COLUMNS = [
  'email', 'full_name', 'avatar_url', 'learner_band', 'target_band', 'xp_total',
  'streak_days', 'longest_streak', 'last_active_on', 'daily_word_goal', 'timezone',
  'onboarding_completed', 'placement_result', 'role', 'current_week',
];

async function restoreProfiles(admin, ids, emailsById, report, retryDelaysMs) {
  for (const chunk of chunks(ids, 100)) {
    const { data: rows, error } = await admin.from('profiles').select('*').in('id', chunk);
    if (error) {
      report(`Could not read profiles for test user(s) ${chunk.join(', ')}: ${error.message}`);
      continue;
    }
    const byId = new Map((rows ?? []).map((row) => [row.id, row]));
    for (const id of chunk) {
      const existing = byId.get(id);
      const email = existing?.email ?? emailsById?.[id];
      const defaults = profileTriggerDefaults(email);
      if (existing) {
        // Only columns this schema has, so the same reset works against the
        // pre-0081 schema in the rollout pair and the current schema.
        const payload = Object.fromEntries(
          Object.entries(defaults).filter(([column]) => column in existing),
        );
        const { error: updateError } = await callWithTransientRetry(
          () => admin.from('profiles').update(payload).eq('id', id),
          { retryDelaysMs },
        );
        if (updateError) report(`Could not reset the profile for test user ${id}: ${updateError.message}`);
        continue;
      }
      if (!email) {
        report(`Could not reset the profile for test user ${id}: no profile row and no known email to recreate it with`);
        continue;
      }
      let insert = await callWithTransientRetry(
        () => admin.from('profiles').insert({ id, ...defaults }),
        { retryDelaysMs },
      );
      if (insert.error && isMissingColumnError(insert.error)) {
        const core = Object.fromEntries(CORE_PROFILE_COLUMNS.map((column) => [column, defaults[column]]));
        insert = await callWithTransientRetry(
          () => admin.from('profiles').insert({ id, ...core }),
          { retryDelaysMs },
        );
      }
      if (insert.error) report(`Could not recreate the profile for test user ${id}: ${insert.error.message}`);
    }
  }
}

/**
 * Reset the trigger-created rows to fresh-account defaults in place.
 * `skill_levels` and `enrollments` are excluded from the delete sweep in
 * restore mode (see resetTestUsersData), so this is one update per table
 * rather than a delete plus reinsert (and no default-course lookup). The
 * app does not read these legacy tables, but keeping them at trigger
 * defaults makes a pooled user indistinguishable from a fresh one.
 */
async function restoreTriggerRows(admin, ids, report, retryDelaysMs) {
  const resets = [
    ['skill_levels', { score: 0, xp: 0, lessons_completed: 0 }],
    ['enrollments', { current_lesson_number: 1, target_completion_date: null, completed_at: null }],
  ];
  for (const chunk of chunks(ids, 100)) {
    for (const [table, payload] of resets) {
      try {
        const { error } = await callWithTransientRetry(
          () => admin.from(table).update(payload).in('user_id', chunk),
          { retryDelaysMs },
        );
        if (error && !isMissingSchemaError(error)) {
          report(`Could not reset ${table} for test user(s) ${chunk.join(', ')}: ${error.message}`);
        }
      } catch (error) {
        report(`Could not reset ${table} for test user(s) ${chunk.join(', ')}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}

/**
 * Remove every row and private file linked to the given test users, in
 * batches: one known-prefix Storage listing per owner per bucket with shared
 * remove batches, and one `.in()` delete per table per 100 owners.
 *
 * `profileMode: 'delete'` (the pre-auth-deletion path) removes profile rows.
 * `profileMode: 'restore-defaults'` (the pool path) resets profiles and the
 * trigger-created rows to fresh-account defaults so the auth user can be
 * borrowed again. In strict mode any failure throws after all work was
 * attempted, so callers can leave the auth account discoverable for a retry.
 *
 * Pool acquire always lists known owner prefixes (never recorded-path-only
 * and never a prefix-scoped subset of tables). Deletes run in a fixed table
 * order, one table at a time, so concurrent resets cannot deadlock. After
 * the sweep, any remaining learner row fails the reset.
 */
export async function resetTestUsersData(admin, idsInput, {
  strict = process.env.E2E_TAG_TEST_USERS === 'true',
  profileMode = 'delete',
  emailsById = {},
  retryDelaysMs,
  tables,
  storageMode = 'list',
} = {}) {
  const ids = [...new Set((Array.isArray(idsInput) ? idsInput : [idsInput]).filter((id) => typeof id === 'string' && id))];
  if (!ids.length) return { cleared: 0 };
  const failures = [];
  const report = (message) => {
    if (strict) failures.push(message);
    else console.warn(message);
  };
  const allowed = new Set(USER_TABLES);
  const requestedTables = tables === undefined
    ? await learnerDataTables(admin)
    : [...new Set((Array.isArray(tables) ? tables : USER_TABLES).filter((table) => allowed.has(table) || typeof table === 'string'))];

  if (storageMode === 'recorded-paths') {
    await clearRecordedUserStorage(admin, ids, requestedTables, report, retryDelaysMs);
  } else if (storageMode !== 'none') {
    // Weekly takes are nested under <user id>/week-speaking/...; clear both
    // private buckets so a failed test leaves no orphaned audio.
    for (const bucket of STORAGE_BUCKETS) {
      try {
        await callWithTransientRetry(async () => {
          await clearUsersStorage(admin.storage, bucket, ids);
          return { error: null };
        }, { retryDelaysMs });
      } catch (error) {
        report(`Could not clear ${bucket} for test user(s) ${ids.join(', ')}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  // In restore mode the trigger-created tables are reset in place below
  // instead of deleted, saving a reinsert (and a course lookup) per reset.
  const restoreTrigger = profileMode === 'restore-defaults'
    && (requestedTables.includes('skill_levels') || requestedTables.includes('enrollments')
      || requestedTables.length >= USER_TABLES.length);
  const sweepTables = (profileMode === 'restore-defaults'
    ? requestedTables.filter((table) => table !== 'skill_levels' && table !== 'enrollments')
    : requestedTables);
  // Fixed order, one table at a time: never reset tables in parallel (that
  // was the week_speaking_attempts deadlock) and never reset a user another
  // test currently holds (the caller must already hold the pool lease).
  for (const table of sweepTables) {
    for (const chunk of chunks(ids, 100)) {
      try {
        const { error } = await callWithTransientRetry(
          () => admin.from(table).delete().in(ownerColumn(table), chunk),
          { retryDelaysMs },
        );
        // Some deployments may not have every optional table; ignore "not found".
        if (error && !isMissingSchemaError(error)) {
          report(`Could not clear ${table} for test user(s) ${chunk.join(', ')}: ${error.message}`);
        }
      } catch (error) {
        report(`Could not clear ${table} for test user(s) ${chunk.join(', ')}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  if (profileMode === 'restore-defaults') {
    await restoreProfiles(admin, ids, emailsById, report, retryDelaysMs);
    if (restoreTrigger) await restoreTriggerRows(admin, ids, report, retryDelaysMs);
  } else {
    for (const chunk of chunks(ids, 100)) {
      try {
        const { error } = await callWithTransientRetry(
          () => admin.from('profiles').delete().in('id', chunk),
          { retryDelaysMs },
        );
        if (error) report(`Could not clear the profile for test user(s) ${chunk.join(', ')}: ${error.message}`);
      } catch (error) {
        report(`Could not clear the profile for test user(s) ${chunk.join(', ')}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  await assertNoRemainingLearnerRows(admin, ids, sweepTables, report, retryDelaysMs);

  if (failures.length) throw new Error(failures.join('; '));
  return { cleared: ids.length };
}

async function assertNoRemainingLearnerRows(admin, ids, tables, report, retryDelaysMs) {
  for (const table of tables) {
    for (const chunk of chunks(ids, 100)) {
      try {
        const column = ownerColumn(table);
        const { data, error } = await callWithTransientRetry(
          () => admin.from(table).select(column).in(column, chunk).limit(1),
          { retryDelaysMs },
        );
        if (error && !isMissingSchemaError(error)) {
          report(`Could not verify ${table} is empty for test user(s) ${chunk.join(', ')}: ${error.message}`);
          continue;
        }
        if ((data ?? []).length) {
          report(`Reset left rows in ${table} for test user(s) ${chunk.join(', ')}`);
        }
      } catch (error) {
        report(`Could not verify ${table} is empty for test user(s) ${chunk.join(', ')}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}

/** Remove every row linked to a test user, then delete the auth user itself. */
export async function deleteTestUser(admin, id, { strict = process.env.E2E_TAG_TEST_USERS === 'true' } = {}) {
  if (!id) return;
  await resetTestUsersData(admin, [id], { strict, profileMode: 'delete' });
  const { error } = await callWithTransientRetry(() => admin.auth.admin.deleteUser(id));
  if (error) throw new Error(`Could not delete test user ${id}: ${error.message}`);
}
