// 0112 acceptance test and undo rehearsal, on the disposable local replay DB
// only. Every case runs in a transaction that rolls back.
//
//   capture: before 0112 is applied, record the state it starts from.
//   verify:  after 0112, prove what changed, what did not, and the undo.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import pg from 'pg';

const rawUrl = process.env.TEST_DATABASE_URL;
if (!rawUrl) throw new Error('TEST_DATABASE_URL is required for the disposable local database.');
const parsed = new URL(rawUrl);
if (!['postgres:', 'postgresql:'].includes(parsed.protocol)
  || !['127.0.0.1', '[::1]'].includes(parsed.hostname)
  || !parsed.port || parsed.pathname !== '/postgres' || parsed.search || parsed.hash) {
  throw new Error('Refusing to test 0112 against a non-local database.');
}
const mode = process.argv[2];
if (mode !== 'capture' && mode !== 'verify') throw new Error('usage: week-limits-0112.mjs capture|verify');
const file = process.env.WEEK_LIMITS_FILE ?? '/tmp/week-limits-before-0112.json';

const migration = readFileSync('supabase-b1-b2/migrations/0112_week_limits_1_32.sql', 'utf8');
const undo = readFileSync('docs/rollouts/week-limits-0112-undo.sql', 'utf8');
const TABLES = [
  'week_grammar_attempts', 'week_vocabulary_attempts', 'week_input_answers',
  'week_skill_completions', 'week_sentence_practice', 'week_speaking_attempts',
  'week_speaking_flows', 'week_speaking_takes', 'week_speaking_checks',
];
const CLAIM = 'public.claim_week_sentence_check(uuid,smallint,text,text,text,smallint)';
const RESERVE = 'public.reserve_week_speaking_take(uuid,smallint,uuid,text,text,jsonb,jsonb,uuid)';
const GUARD = 'public.guard_week_speaking_storage_object()';
const OLD_CAN_DO = 'say how sure I am about what is happening or has happened, and report what others said';
const NEW_CAN_DO = 'say how sure I am about what is happening, and report what others said';
const ACCEPTED = [1, 4, 5, 32];
const REFUSED = [0, 33];
const CHECK_VIOLATION = '23514';
const NOT_ALLOWED = '42501';
const INVALID = '22023';

const client = new pg.Client({ connectionString: rawUrl });
await client.connect();
const all = async (sql, values) => (await client.query(sql, values)).rows;
const one = async (sql, values) => (await all(sql, values))[0];

/** Everything 0112 could touch: functions, limits, grants, policies, triggers, syllabus. */
async function state() {
  return JSON.parse(JSON.stringify({
    functions: Object.fromEntries((await all(`select p.oid::regprocedure::text as name, pg_get_functiondef(p.oid) as definition,
        p.proowner::regrole::text as owner, p.prosecdef as definer, p.proconfig::text as config, p.proacl::text as grants
      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
        and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') order by 1`)).map(({ name, ...rest }) => [name, rest])),
    checks: Object.fromEntries((await all(`select conrelid::regclass::text || '.' || conname as name, pg_get_constraintdef(oid) as rule, convalidated as valid
      from pg_constraint where connamespace = 'public'::regnamespace order by 1`)).map(({ name, ...rest }) => [name, rest])),
    tables: await all(`select c.oid::regclass::text as name, c.relowner::regrole::text as owner, c.relacl::text as grants, c.relrowsecurity, c.relforcerowsecurity
      from pg_class c where c.relnamespace in ('public'::regnamespace, 'storage'::regnamespace) and c.relkind in ('r', 'v') order by 1`),
    policies: await all(`select * from pg_policies where schemaname in ('public', 'storage') order by schemaname, tablename, policyname`),
    triggers: await all(`select tgrelid::regclass::text as name, pg_get_triggerdef(oid) as definition, tgenabled
      from pg_trigger where not tgisinternal order by 1, 2`),
    buckets: await all('select id, public, file_size_limit, allowed_mime_types from storage.buckets order by 1'),
    weeks: await all('select * from public.syllabus_weeks order by week_number'),
    course: await all('select * from public.syllabus_course order by key'),
  }));
}

/** The state 0112 must give: the state before it, with only the limits and the can-do new. */
function expectedAfter(before) {
  const after = structuredClone(before);
  const swap = (name, from, to) => {
    const key = Object.keys(after.functions).find((entry) => entry.startsWith(`${name}(`));
    assert.equal(after.functions[key].definition.split(from).length, 2, name);
    after.functions[key].definition = after.functions[key].definition.replace(from, to);
  };
  swap('claim_week_sentence_check', 'not between 1 and 4', 'not between 1 and 32');
  swap('reserve_week_speaking_take', 'not between 1 and 4', 'not between 1 and 32');
  swap('guard_week_speaking_storage_object', '/[1-4]/', '/([1-9]|[12][0-9]|3[0-2])/');
  for (const table of TABLES) {
    const check = after.checks[`${table}.${table}_week_number_check`];
    assert.equal(check.rule, 'CHECK (((week_number >= 1) AND (week_number <= 4)))', table);
    check.rule = 'CHECK (((week_number >= 1) AND (week_number <= 32)))';
  }
  const week5 = after.weeks.find((week) => week.week_number === 5);
  assert.equal(week5.cefr.canDo, OLD_CAN_DO);
  week5.cefr.canDo = NEW_CAN_DO;
  after.course = JSON.parse(JSON.stringify(after.course).replaceAll(OLD_CAN_DO, NEW_CAN_DO));
  return after;
}

async function rehearse(name, run) {
  await client.query('begin');
  try { await run(); } finally { await client.query('rollback'); }
  console.log(`ok - ${name}`);
}
/** Run as a signed-in learner, or as the app's server role. */
async function as(role, run) {
  await client.query("select set_config('request.jwt.claim.sub', $1, true)", [role === 'service_role' ? '' : role]);
  await client.query(`set local role ${role === 'service_role' ? 'service_role' : 'authenticated'}`);
  try { return await run(); } finally {
    // After an error the transaction is only usable again from its savepoint.
    await client.query('reset role').catch(() => {});
  }
}
/** The statement must fail with this code, and the transaction goes on. */
async function refused(run, code, label) {
  await client.query('savepoint attempt');
  await assert.rejects(run, (error) => { assert.equal(error.code, code, `${label}: ${error.message}`); return true; }, `${label} was accepted`);
  await client.query('rollback to savepoint attempt');
}
async function learner(name) {
  const id = randomUUID();
  await client.query(`insert into auth.users(id, email, raw_user_meta_data, raw_app_meta_data, aud, role)
    values ($1, $2, '{}', '{}', 'authenticated', 'authenticated')`, [id, `week-limits-${name}@example.test`]);
  return id;
}

/** One plain row for a table, written the way the app's server role writes it. */
async function insertRow(table, user, week) {
  const attempt = async () => {
    const id = randomUUID();
    // The parent row is always a Week 1 row, so only the tested table can refuse.
    await client.query('insert into public.week_speaking_attempts(id, user_id, week_number) values ($1, $2, 1)', [id, user]);
    return id;
  };
  const take = async () => {
    const id = randomUUID();
    await client.query(`insert into public.week_speaking_takes(id, user_id, week_number, attempt_id, kind, sequence, recording_path)
      values ($1, $2, 1, $3, 'first', 1, $4)`, [id, user, await attempt(), `test/${id}`]);
    return id;
  };
  const rows = {
    week_grammar_attempts: () => ["(user_id, week_number, item_id, answer, correct) values ($1, $2, 'item', '\"a\"', true)", []],
    week_vocabulary_attempts: () => ["(user_id, week_number, item_id, answer, correct) values ($1, $2, 'item', 'a', true)", []],
    week_input_answers: () => ["(user_id, week_number, skill, item_id, answer, correct) values ($1, $2, 'reading', 'item', 'a', true)", []],
    week_skill_completions: () => ["(user_id, week_number, skill) values ($1, $2, 'grammar')", []],
    week_sentence_practice: () => ["(user_id, week_number, item_id, kind) values ($1, $2, 'item', 'grammar-use-it')", []],
    week_speaking_attempts: () => ['(user_id, week_number, id) values ($1, $2, $3)', [randomUUID()]],
    week_speaking_flows: async () => ['(user_id, week_number, attempt_id) values ($1, $2, $3)', [await attempt()]],
    week_speaking_takes: async () => ["(user_id, week_number, id, attempt_id, kind, sequence, recording_path) values ($1, $2, $3, $4, 'first', 1, $5)",
      [randomUUID(), await attempt(), `test/${randomUUID()}`]],
    week_speaking_checks: async () => ['(user_id, week_number, id, take_id) values ($1, $2, $3, $4)', [randomUUID(), await take()]],
  };
  const [text, values] = await rows[table]();
  await client.query(`insert into public.${table} ${text}`, [user, week, ...values]);
}
const claim = (user, week) => one(`select public.claim_week_sentence_check($1, $2::smallint, $3, 'grammar-use-it', 'It must be broken.', 1::smallint) as r`,
  [user, week, `W${week}-U1`]);
const reserve = async (user, week, take = randomUUID()) =>
  (await one(`select public.reserve_week_speaking_take($1, $2::smallint, $3, 'first', 'webm', '[]', '[]', null) as r`, [user, week, take])).r;
const upload = (path) => client.query("insert into storage.objects(bucket_id, name) values ('speaking-recordings', $1)", [path]);
const recordingPath = (user, week) => `${user}/week-speaking/${week}/${randomUUID()}/recording-${randomUUID()}.webm`;

/** Real Week 5 work in all nine tables, with an uploaded and checked recording. */
async function weekFiveWork(user) {
  return as('service_role', async () => {
    for (const table of TABLES.slice(0, 4)) await insertRow(table, user, 5);
    assert.equal((await claim(user, 5)).r.status, 'claimed');
    const take = randomUUID();
    const { path } = await reserve(user, 5, take);
    await upload(path);
    await client.query('select public.finish_week_speaking_upload($1, $2, true)', [user, take]);
    const check = randomUUID();
    await client.query('select public.reserve_week_speaking_check($1, $2, $3)', [user, take, check]);
    await client.query(`select public.finish_week_speaking_check($1, $2, 'succeeded', 'It must be a scam.', '{"cuePoints":[]}')`, [user, check]);
    return path;
  });
}
const counts = async (user) => {
  const out = {};
  for (const table of TABLES) out[table] = (await one(`select count(*)::int as n from public.${table} where user_id = $1 and week_number = 5`, [user])).n;
  return out;
};
const each = (n) => Object.fromEntries(TABLES.map((table) => [table, n]));

try {
  if (mode === 'capture') {
    const before = await state();
    expectedAfter(before);
    writeFileSync(file, JSON.stringify(before));
    console.log('captured the state before 0112');
  } else {
    const before = JSON.parse(readFileSync(file, 'utf8'));
    const after = await state();
    assert.deepEqual(after, expectedAfter(before));
    console.log('ok - only nine limits, three functions and the can-do changed; every grant, policy, trigger and setting is the same');

    await rehearse('running 0112 again changes nothing', async () => {
      await client.query(migration);
      assert.deepEqual(await state(), after);
    });

    await rehearse('nine tables: Weeks 1, 4, 5 and 32 are accepted, 0 and 33 are refused', async () => {
      for (const table of TABLES) {
        for (const week of ACCEPTED) {
          const user = await learner(`${table}-${week}`);
          await as('service_role', () => insertRow(table, user, week));
        }
        for (const week of REFUSED) {
          const user = await learner(`${table}-${week}`);
          await refused(() => as('service_role', () => insertRow(table, user, week)), CHECK_VIOLATION, `${table}, Week ${week}`);
        }
      }
    });

    await rehearse('sentence checks and recordings: the same weeks are accepted and refused', async () => {
      for (const week of ACCEPTED) {
        const user = await learner(`rpc-${week}`);
        await as('service_role', async () => {
          assert.equal((await claim(user, week)).r.status, 'claimed', `sentence, Week ${week}`);
          const { path } = await reserve(user, week);
          assert.ok(path.startsWith(`${user}/week-speaking/${week}/`), path);
          await upload(path);
        });
      }
      const user = await learner('rpc-refused');
      for (const week of REFUSED) {
        await refused(() => as('service_role', () => claim(user, week)), INVALID, `sentence, Week ${week}`);
        await refused(() => as('service_role', () => reserve(user, week)), INVALID, `recording, Week ${week}`);
      }
      // The old rule still holds: an item of another week is refused.
      await refused(() => as('service_role', () => client.query(
        "select public.claim_week_sentence_check($1, 5::smallint, 'W4-U1', 'grammar-use-it', 'x', 1::smallint)", [user])), INVALID, 'an item of another week');
    });

    await rehearse('recording addresses of Weeks 1-32 need an active upload, and stop during a deletion', async () => {
      const user = await learner('guard');
      for (let week = 1; week <= 32; week += 1) {
        await refused(() => as('service_role', () => upload(recordingPath(user, week))), 'P0001', `an address with no active upload, Week ${week}`);
      }
      const { path } = await as('service_role', () => reserve(user, 5));
      await client.query(`insert into public.week_speaking_deletion_locks values ($1, $2, now() + interval '5 minutes')`, [user, randomUUID()]);
      await refused(() => as('service_role', () => upload(path)), 'P0001', 'an upload during a deletion');
      await client.query('delete from public.week_speaking_deletion_locks where user_id = $1', [user]);
      await as('service_role', () => upload(path));
      await refused(() => as('service_role', () => client.query('update storage.objects set name = $2 where name = $1',
        [path, `${user}/moved.webm`])), 'P0001', 'moving a Week 5 recording');
    });

    await rehearse("Week 5: a learner can't read or save another learner's work or recordings", async () => {
      const owner = await learner('owner');
      const other = await learner('other');
      const path = await weekFiveWork(owner);
      const files = () => all("select name from storage.objects where bucket_id = 'speaking-recordings' and name = $1", [path]);

      await as(owner, async () => {
        assert.deepEqual(await counts(owner), each(1), 'the owner reads their own work');
        assert.equal((await files()).length, 1, 'the owner reads their own recording');
      });
      await as(other, async () => {
        assert.deepEqual(await counts(owner), each(0), 'the other learner reads no work');
        assert.equal((await files()).length, 0, 'the other learner reads no recording');
        assert.equal((await client.query("update storage.objects set metadata = '{}' where name = $1", [path])).rowCount, 0);
      });
      for (const table of TABLES) {
        await refused(() => as(other, () => client.query(`insert into public.${table}(user_id, week_number) values ($1, 5)`, [owner])), NOT_ALLOWED, `insert into ${table}`);
        await refused(() => as(other, () => client.query(`update public.${table} set week_number = 6 where user_id = $1`, [owner])), NOT_ALLOWED, `update ${table}`);
        await refused(() => as(other, () => client.query(`delete from public.${table} where user_id = $1`, [owner])), NOT_ALLOWED, `delete from ${table}`);
      }
      await refused(() => as(other, () => claim(owner, 5)), NOT_ALLOWED, 'a sentence check for another learner');
      await refused(() => as(other, () => reserve(owner, 5)), NOT_ALLOWED, 'a recording for another learner');
      // Even with an upload of the owner open, the other learner cannot use its address.
      const open = await as('service_role', () => reserve(owner, 6));
      await refused(() => as(other, () => upload(open.path)), NOT_ALLOWED, "an upload to another learner's address");
      assert.deepEqual(await counts(owner), each(1), 'nothing changed');
    });

    await rehearse('Delete my data removes all Week 5 work of that learner only, and names the recording', async () => {
      const owner = await learner('delete');
      const other = await learner('keep');
      const path = await weekFiveWork(owner);
      const kept = await weekFiveWork(other);
      assert.deepEqual(await counts(owner), each(1));
      // Learners can't call it: the server does, with the learner's identity.
      await refused(() => as(owner, () => client.query('select public.delete_my_learning_data()')), NOT_ALLOWED, 'a direct deletion call');
      await client.query("select set_config('request.jwt.claim.sub', $1, true)", [owner]);
      const { r } = await one('select public.delete_my_learning_data() as r');
      assert.ok(JSON.stringify(r).includes(path), 'the recording is in the list of files to delete');
      assert.ok(!JSON.stringify(r).includes(kept));
      assert.deepEqual(await counts(owner), each(0));
      assert.deepEqual(await counts(other), each(1));
    });

    await rehearse('deleting the account removes the Week 5 rows too', async () => {
      const owner = await learner('account');
      await weekFiveWork(owner);
      await client.query('delete from auth.users where id = $1', [owner]);
      assert.deepEqual(await counts(owner), each(0));
    });

    await rehearse('the undo gives the exact state before 0112, and 0112 can follow it', async () => {
      await client.query(undo);
      assert.deepEqual(await state(), before);
      // New app on the old database: Weeks 1-4 work, and Week 5 is refused, not half saved.
      const user = await learner('old-database');
      await as('service_role', async () => {
        for (const week of [1, 4]) {
          assert.equal((await claim(user, week)).r.status, 'claimed');
          await upload((await reserve(user, week)).path);
        }
      });
      await refused(() => as('service_role', () => claim(user, 5)), INVALID, 'sentence, Week 5, old database');
      await refused(() => as('service_role', () => reserve(user, 5)), INVALID, 'recording, Week 5, old database');
      await client.query(migration);
      assert.deepEqual(await state(), after);
    });

    for (const table of TABLES) {
      await rehearse(`the undo stops, and keeps the work, when ${table} has a Week 5 row`, async () => {
        const user = await learner('undo-stops');
        await insertRow(table, user, 5);
        await client.query('savepoint attempt');
        await assert.rejects(client.query(undo), (error) => error.message.includes(`Undo 0112 changed nothing: ${table} holds 1 row(s)`));
        await client.query('rollback to savepoint attempt');
        assert.equal((await counts(user))[table], 1);
        assert.deepEqual(await state(), after);
      });
    }

    await rehearse('a surprise stops 0112 and names it', async () => {
      const stops = async (change, message) => {
        await client.query('savepoint surprise');
        await client.query(undo);
        await client.query(change);
        await assert.rejects(client.query(migration), message);
        await client.query('rollback to savepoint surprise');
      };
      await stops(`alter table public.week_input_answers drop constraint week_input_answers_week_number_check,
        add constraint week_input_answers_week_number_check check (week_number between 1 and 8)`, /0112 changed nothing: week_input_answers/);
      await stops(`update public.syllabus_weeks set cefr = '{"canDo":"another text"}' where week_number = 5`, /0112 changed nothing: Week 5 has a can-do/);
      await stops(`grant execute on function ${CLAIM} to authenticated`, /0112 changed nothing: public\.claim_week_sentence_check.*security settings/);
      await stops(`alter function ${GUARD} set search_path = public`, /0112 changed nothing: public\.guard_week_speaking_storage_object.*security settings/);
      await stops(`do $x$ begin execute replace(pg_get_functiondef('${RESERVE}'::regprocedure), 'between 1 and 4', 'between 1 and 8'); end $x$`,
        /0112 changed nothing: public\.reserve_week_speaking_take.*does not expect/);
    });

    assert.deepEqual(await state(), after, 'the rehearsals changed nothing');
  }
} finally {
  await client.end();
}
