// 0111 acceptance test and undo rehearsal, on the disposable local replay DB
// only. Every case runs in a transaction that rolls back.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pg from 'pg';

const rawUrl = process.env.TEST_DATABASE_URL;
if (!rawUrl) throw new Error('TEST_DATABASE_URL is required for the disposable local database.');
const parsed = new URL(rawUrl);
if (!['postgres:', 'postgresql:'].includes(parsed.protocol)
  || !['127.0.0.1', '[::1]'].includes(parsed.hostname)
  || !parsed.port || parsed.pathname !== '/postgres' || parsed.search || parsed.hash) {
  throw new Error('Refusing to test 0111 against a non-local database.');
}

const migration = readFileSync('supabase-b1-b2/migrations/0111_review_card_examples.sql', 'utf8');
const undo = readFileSync('docs/rollouts/review-card-examples-0111-undo.sql', 'utf8');
const OLD = {
  "catch up (with)": "Can we meet after work and catch up? Here: exchange news.",
  "pop round": "Can I pop round after work? Informal BrE; short visit.",
  "break your journey": "We broke our journey with an overnight stay in York. Mainly BrE.",
  "put (something) off": "Don't put off booking the course. With a pronoun: put it off.",
  "invite (someone) round": "Can I invite some friends round on Saturday? BrE.",
};
const NEW = {
  "catch up (with)": "Can we meet after work and catch up?",
  "pop round": "Can I pop round after work?",
  "break your journey": "We broke our journey with an overnight stay in York.",
  "put (something) off": "Don't put off booking the course.",
  "invite (someone) round": "Can I invite some friends round on Saturday?",
};
const TERMS = Object.keys(NEW);

const client = new pg.Client({ connectionString: rawUrl });
await client.connect();
const all = async (sql, values) => (await client.query(sql, values)).rows;

async function examples() {
  const found = await all(`select v.term, v.example from public.vocab_items v join public.vocab_decks d on d.id = v.deck_id
    where d.slug = 'weeks-01-04' and v.term = any($1)`, [TERMS]);
  return Object.fromEntries(found.map((row) => [row.term, row.example]));
}
async function setExamples(texts) {
  for (const [term, example] of Object.entries(texts)) {
    const done = await client.query(`update public.vocab_items v set example = $2 from public.vocab_decks d
      where d.id = v.deck_id and d.slug = 'weeks-01-04' and v.term = $1`, [term, example]);
    assert.equal(done.rowCount, 1, term);
  }
}
/** Every row of every public table, without the example of the five cards. */
async function everythingElse() {
  const out = {};
  for (const { name } of await all("select relname as name from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1")) {
    const row = name === 'vocab_items'
      ? "case when t.term = any($1) then (to_jsonb(t) - 'example')::text else t::text end"
      : "case when $1::text[] is null then '' else t::text end";
    [out[name]] = await all(`select count(*)::int as n, md5(string_agg(x, '|' order by x)) as rows from (select ${row} as x from public."${name}" t) s`, [TERMS]);
  }
  return out;
}
/** Grants (tables and columns), row security and policies of the public schema. */
const security = () => all(`select c.relname, c.relacl::text, c.relrowsecurity, c.relforcerowsecurity,
    (select jsonb_agg(jsonb_build_array(a.attname, a.attacl::text) order by a.attnum) from pg_attribute a where a.attrelid = c.oid and a.attacl is not null) as columns,
    (select jsonb_agg(to_jsonb(p) order by p.policyname) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies
  from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') order by 1`);

async function rehearse(name, run) {
  await client.query('begin');
  try { await run(); } finally { await client.query('rollback'); }
  console.log(`ok - ${name}`);
}
async function refuses(sql, message, unchanged) {
  await client.query('savepoint attempt');
  await assert.rejects(client.query(sql), message);
  await client.query('rollback to savepoint attempt');
  assert.deepEqual(await examples(), unchanged);
}

try {
  assert.deepEqual(await examples(), NEW, 'the replay ends with the new examples');

  await rehearse('old texts become new, twice, and nothing else changes; the undo puts them back', async () => {
    // A fake learner with one of the cards, to prove that the card stays as it is.
    const [{ id }] = await all(`insert into auth.users(id, email, raw_user_meta_data, raw_app_meta_data, aud, role)
      values (gen_random_uuid(), 'examples-0111@example.test', '{}', '{}', 'authenticated', 'authenticated') returning id`);
    await client.query(`insert into public.vocab_cards(user_id, vocab_item_id)
      select $1, v.id from public.vocab_items v where v.term = 'pop round'`, [id]);
    await setExamples(OLD);
    const before = await everythingElse();
    const rules = await security();
    assert.ok(before.vocab_cards.n > 0);
    for (const run of ['first', 'second']) {
      await client.query(migration);
      assert.deepEqual(await examples(), NEW, `${run} run`);
      assert.deepEqual(await everythingElse(), before, `${run} run`);
      assert.deepEqual(await security(), rules, `${run} run`);
    }
    for (const run of ['first', 'second']) {
      await client.query(undo);
      assert.deepEqual(await examples(), OLD, `${run} undo`);
      assert.deepEqual(await everythingElse(), before, `${run} undo`);
      assert.deepEqual(await security(), rules, `${run} undo`);
    }
  });

  await rehearse('a mix of old and new texts ends with the new ones', async () => {
    await setExamples({ 'pop round': OLD['pop round'], 'catch up (with)': OLD['catch up (with)'] });
    await client.query(migration);
    assert.deepEqual(await examples(), NEW);
  });

  await rehearse('any other text stops the file, names the card and changes nothing', async () => {
    for (const term of TERMS) {
      const texts = { ...OLD, [term]: `${OLD[term]} ` };
      await setExamples(texts);
      await refuses(migration, (error) => error.message.includes(`0111 changed nothing: the card "${term}" has an example it does not expect`), texts);
      await refuses(undo, (error) => error.message.includes(`Undo 0111 changed nothing: the card "${term}"`), texts);
    }
  });

  await rehearse('a missing card stops the file and names it', async () => {
    await setExamples(OLD);
    await client.query("update public.vocab_items set term = 'pop round (moved)' where term = 'pop round'");
    const rest = Object.fromEntries(Object.entries(OLD).filter(([term]) => term !== 'pop round'));
    await refuses(migration, /0111 changed nothing: the card "pop round" is missing/, rest);
  });

  await rehearse('a learner reads the new example and still cannot change it', async () => {
    await client.query('set local role authenticated');
    assert.deepEqual(await examples(), NEW);
    await client.query('savepoint attempt');
    const outcome = await client.query("update public.vocab_items set example = 'x' where term = 'pop round'").then((done) => done.rowCount, () => 0);
    await client.query('rollback to savepoint attempt');
    assert.equal(outcome, 0);
  });

  assert.deepEqual(await examples(), NEW, 'the rehearsals changed nothing');
} finally {
  await client.end();
}
