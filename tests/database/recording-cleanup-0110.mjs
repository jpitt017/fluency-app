// The app's daily clean-up step against the real 0110 list functions, on the
// disposable local replay database only. Fake learners and fake file rows, in
// one transaction that rolls back.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { clearExpiredFiles } from '../../lib/b1b2/recording-cleanup.mjs';

const rawUrl = process.env.TEST_DATABASE_URL;
if (!rawUrl) throw new Error('TEST_DATABASE_URL is required for the disposable local database.');
const parsed = new URL(rawUrl);
if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !['127.0.0.1', '[::1]'].includes(parsed.hostname)
  || !parsed.port || parsed.pathname !== '/postgres' || parsed.search || parsed.hash) {
  throw new Error('Refusing to test the recording clean-up against a non-local database.');
}
const client = new pg.Client({ connectionString: rawUrl });
await client.connect();
try {
  await client.query('begin');
  await client.query("select set_config('storage.allow_delete_query', 'true', true)");
  const user = randomUUID();
  await client.query("insert into auth.users(id, email, raw_user_meta_data, raw_app_meta_data, aud, role) values ($1, 'cleanup-0110@example.test', '{}', '{}', 'authenticated', 'authenticated')", [user]);
  // 1,000 old rows with no file come first. Then 260 files, all inside the same
  // millisecond: only the microseconds tell them apart.
  await client.query(`insert into public.week_speaking_attempts(id, user_id, week_number, first_recording_path, created_at)
    select gen_random_uuid(), $1::uuid, 1, $1::text || '/week-speaking/1/gone/take-1.webm', now() - interval '3 years' from generate_series(1, 1000)`, [user]);
  await client.query(`with new_rows as (select gen_random_uuid() as id, n from generate_series(1, 260) n), saved as (
      insert into public.week_speaking_attempts(id, user_id, week_number, first_recording_path, first_transcript, created_at)
        select id, $1::uuid, 1, $1::text || '/week-speaking/1/' || id || '/take-1.webm', 'fake', now() - interval '2 years' from new_rows)
    insert into storage.objects(bucket_id, name, created_at, updated_at)
      select 'speaking-recordings', $1::text || '/week-speaking/1/' || id || '/take-1.webm',
             date_trunc('second', now() - interval '2 years') + n * interval '1 microsecond', now() - interval '2 years' from new_rows`, [user]);
  const rowsBefore = (await client.query('select md5(jsonb_agg(to_jsonb(x) order by id)::text) as hash from public.week_speaking_attempts x')).rows[0].hash;

  let failNext = 30;
  const listed = [];
  const admin = {
    rpc: async (name, args) => {
      assert.equal(name, 'list_expired_week_speaking_files');
      // As the API sends it: JSON text, with microseconds.
      const { rows } = await client.query(`select coalesce(json_agg(x), '[]')::text as body from public.${name}($1::timestamptz, $2, $3) x`,
        [args.p_after_created_at, args.p_after_name, args.p_limit]);
      const data = JSON.parse(rows[0].body);
      listed.push(...data.map((file) => file.object_name));
      return { data, error: null };
    },
    storage: { from: () => ({ remove: async (paths) => {
      const failed = failNext;
      failNext = 0;
      const { rows } = await client.query("delete from storage.objects where bucket_id = 'speaking-recordings' and name = any($1) returning name", [paths.slice(failed)]);
      return { data: rows, error: null };
    } }) },
  };
  const run = (remove) => clearExpiredFiles(admin, { list: 'list_expired_week_speaking_files', remove, limit: 200, deadline: Date.now() + 60_000 });

  assert.deepEqual(await run(false), { found: 260, deleted: 0, failed: 0, waiting: 260, finished: true });
  listed.length = 0;
  assert.deepEqual(await run(true), { found: 260, deleted: 200, failed: 30, waiting: 60, finished: true });
  assert.equal(new Set(listed).size, listed.length, 'a file was listed twice in one run');
  assert.deepEqual(await run(true), { found: 60, deleted: 60, failed: 0, waiting: 0, finished: true });
  const rowsAfter = (await client.query('select md5(jsonb_agg(to_jsonb(x) order by id)::text) as hash from public.week_speaking_attempts x')).rows[0].hash;
  assert.equal(rowsAfter, rowsBefore, 'the clean-up changed a row');
  console.log('0110 clean-up step: 260 files in one millisecond, none twice, failures passed and retried');
} finally {
  await client.query('rollback');
  await client.end();
}
