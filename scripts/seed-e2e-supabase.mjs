import { createClient } from '@supabase/supabase-js';
import { pathToFileURL } from 'node:url';
import { assertE2ESupabaseTarget, E2E_LOCAL_PROJECT_REF } from './assert-e2e-supabase-target.mjs';
import { ensureE2EUserPool } from './lib/e2e-user-pool.mjs';
import { callWithTransientRetry, findAuthUserByEmail, primeLearnerTablesCache } from './lib/test-user.mjs';

/** Create one second of silent PCM for the disposable listening fixture. */
function silentWav() {
  const samples = 8000;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(samples, 24);
  wav.writeUInt32LE(samples * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);
  return wav;
}

/**
 * Approve a synthetic silent track ONLY inside this runner's disposable local
 * stack. The target guard rejects every hosted project before this fixture can
 * upload or change a release flag. The local stack is destroyed after the run.
 */
export async function seedLocalListeningFixture({ admin, env = process.env }) {
  const target = assertE2ESupabaseTarget(env);
  if (target.projectRef !== E2E_LOCAL_PROJECT_REF || admin?.supabaseUrl !== target.projectUrl) {
    throw new Error('Refusing to seed listening audio outside the isolated local E2E stack');
  }
  const key = 'e2e-fixtures/week-1-silence.wav';
  const bucket = admin.storage.from('course-audio');
  const { error: uploadError } = await bucket.upload(key, silentWav(), { contentType: 'audio/wav', upsert: true });
  if (uploadError) throw new Error(`Could not upload isolated listening fixture: ${uploadError.message}`);
  const publicUrl = bucket.getPublicUrl(key).data?.publicUrl;
  let parsed;
  try { parsed = new URL(publicUrl); } catch { throw new Error('Invalid isolated listening fixture URL'); }
  if (parsed.origin !== target.projectUrl || parsed.pathname !== `/storage/v1/object/public/course-audio/${key}`) {
    throw new Error('Refusing an audio fixture URL outside the isolated local E2E stack');
  }
  const { error } = await admin.from('listening_audio_trials').upsert({
    week: 1, source: 'ai-trial', released: true, audio_url: publicUrl, captions_url: null,
  }, { onConflict: 'week' });
  if (error) throw new Error(`Could not save isolated listening fixture: ${error.message}`);
}

/**
 * Prepare only disposable fixtures after migrations have been applied. The
 * learner identity is unique to this GitHub run and attempt; this script never
 * searches for, deletes, or reuses another run's account. A cleanup step removes
 * exactly this run's learner after Playwright finishes. A minimal writing task
 * and a local-only silent listening track cover their respective E2E journeys;
 * no production rows or recordings are imported.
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
    // Task 47: an adult account (18+), so the one-time confirmation banner
    // does not appear in every E2E page.
    user_metadata: { adult_confirmed_at: '2026-01-01T00:00:00.000Z', adult_confirmation_version: 1 },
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

  await seedLocalListeningFixture({ admin, env });
  console.log('Silent Week 1 listening fixture ready on the disposable local stack.');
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
