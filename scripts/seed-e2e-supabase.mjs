import { createClient } from '@supabase/supabase-js';
import { pathToFileURL } from 'node:url';
import { assertE2ESupabaseTarget } from './assert-e2e-supabase-target.mjs';
import { ensureE2EUserPool } from './lib/e2e-user-pool.mjs';
import { callWithTransientRetry, findAuthUserByEmail, primeLearnerTablesCache } from './lib/test-user.mjs';

/**
 * Prepare only disposable fixtures after migrations have been applied. The
 * learner identity is unique to this GitHub run and attempt; this script never
 * searches for, deletes, or reuses another run's account. A cleanup step removes
 * exactly this run's learner after Playwright finishes. One minimal writing task
 * is needed by the issue-report E2E case; no production rows are imported.
 */
export async function seedE2ESupabase({ admin, env = process.env }) {
  assertE2ESupabaseTarget(env);
  // One coverage-RPC call per run: verify delete_my_learning_data() coverage
  // now, at setup, and cache the resolved table list so every later pool
  // acquire in this run reads the file instead of calling the RPC again.
  const coverageTables = await primeLearnerTablesCache(admin, { env });
  console.log(`Deletion coverage verified once for this run: ${coverageTables.length} learner-data tables cached.`);
  const email = env.E2E_USER_EMAIL;
  const password = env.E2E_USER_PASSWORD;

  let { data: created, error: createError } = await callWithTransientRetry(() => admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  }));
  if (createError && /already been registered|already exists/i.test(createError.message ?? '')) {
    // A previous attempt of this same run/attempt left the learner behind
    // (its cleanup timed out). The email is run-scoped, so adopt that
    // account instead of failing; cleanup deletes it by the same email.
    const existing = await findAuthUserByEmail(admin, email);
    if (existing) {
      console.log(`Reusing the E2E learner left by an earlier attempt of this run (${email}).`);
      created = { user: existing };
      createError = null;
    }
  }
  if (createError || !created.user) {
    throw new Error(`Could not create the confirmed E2E learner: ${createError?.message ?? 'no user returned'}`);
  }
  if (!created.user.email_confirmed_at || created.user.confirmation_sent_at || created.user.invited_at || created.user.recovery_sent_at) {
    await admin.auth.admin.deleteUser(created.user.id);
    throw new Error('E2E learner was not confirmed without email; refusing to leave the test account behind.');
  }

  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .select('id')
    .eq('id', created.user.id)
    .maybeSingle();
  if (profileError || !profile) {
    await admin.auth.admin.deleteUser(created.user.id);
    throw new Error(`The isolated E2E learner profile was not created by the auth trigger${profileError ? `: ${profileError.message}` : ''}`);
  }

  // The signed-in CEFR smoke tests deliberately exercise Week 4. Unlock it for
  // this test user only using the same completion rows the progress RPC reads.
  const outputProgress = [1, 2, 3].flatMap((week_number) => [
    { user_id: created.user.id, week_number, skill: 'speaking' },
    { user_id: created.user.id, week_number, skill: 'writing' },
  ]);
  const inputProgress = [1, 2, 3].map((week_number) => ({
    user_id: created.user.id,
    week_number,
    skill: 'reading',
  }));
  const { error: outputError } = await admin
    .from('week_output_submissions')
    .upsert(outputProgress, { onConflict: 'user_id,week_number,skill' });
  if (outputError) throw new Error(`Could not prepare isolated E2E week progress: ${outputError.message}`);
  const { error: inputError } = await admin
    .from('week_input_submissions')
    .upsert(inputProgress, { onConflict: 'user_id,week_number,skill' });
  if (inputError) throw new Error(`Could not prepare isolated E2E week progress: ${inputError.message}`);

  const { data: existingTask, error: taskReadError } = await admin
    .from('writing_tasks')
    .select('id')
    .limit(1)
    .maybeSingle();
  if (taskReadError) throw new Error(`Could not inspect E2E writing-task fixtures: ${taskReadError.message}`);
  if (!existingTask) {
    const { data: module, error: moduleError } = await admin
      .from('modules')
      .select('id')
      .order('module_number', { ascending: true })
      .limit(1)
      .maybeSingle();
    if (moduleError || !module) {
      throw new Error(`Cannot create the minimal E2E writing-task fixture${moduleError ? `: ${moduleError.message}` : ''}`);
    }
    const { error: taskInsertError } = await admin.from('writing_tasks').insert({
      module_id: module.id,
      title: 'E2E issue-report fixture',
      prompt: 'Write one short sentence for this isolated E2E fixture.',
      format: 'paragraph',
      word_min: 1,
      word_max: 100,
    });
    if (taskInsertError) throw new Error(`Could not create the minimal E2E writing-task fixture: ${taskInsertError.message}`);
  }

  // Ensure the fixed reusable pool exists (created once for the project,
  // then reused by every later run). The counts make per-run auth-user
  // creation visible in the CI log: steady state creates only the seeded
  // learner above, never pool accounts.
  const pool = await ensureE2EUserPool(admin, env);
  console.log(`Isolated E2E user pool ready: ${pool.created} created, ${pool.reused} reused (${pool.users.length} slots).`);

  console.log('Isolated E2E learner and minimal writing-task fixture are ready.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const target = assertE2ESupabaseTarget();
    const admin = createClient(target.projectUrl, process.env.E2E_SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    await seedE2ESupabase({ admin });
  } catch (error) {
    console.error(`::error title=E2E Supabase fixture setup::${error.message}`);
    process.exitCode = 1;
  }
}
