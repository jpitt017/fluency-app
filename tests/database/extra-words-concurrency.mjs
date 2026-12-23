// 0109: the weekly limit holds when two tabs save at the same moment.
// Runs only against the disposable replay database; it removes its own user.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const url = process.env.TEST_DATABASE_URL;
assert.ok(url && ['127.0.0.1', 'localhost'].includes(new URL(url).hostname), 'local database only');

const user = randomUUID();
const clients = await Promise.all(Array.from({ length: 6 }, async () => {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  return client;
}));
const [admin, ...tabs] = clients;
const words = (prefix, count) => JSON.stringify(Array.from({ length: count }, (_, n) => ({ word_key: `${prefix}${n}`, term: `${prefix}${n}` })));
const add = (client, source, list) => client.query('select public.add_extra_words($1, $2, 1::smallint, $3, $4::jsonb) as r', [user, source, 'reading', list]);
const counts = async () => (await admin.query(
  `select count(*) filter (where counted_week = public.extra_word_week())::int as counted,
          count(*) filter (where source = 'personal')::int as saved, count(*)::int as total
     from public.learner_extra_words where user_id = $1`, [user])).rows[0];

try {
  await admin.query(`insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data, aud, role)
    values ($1, $2, '{}', '{}', 'authenticated', 'authenticated')`, [user, `extra-race-${user.slice(0, 8)}@example.test`]);

  // Two quick taps on one word make one card.
  await Promise.all([add(tabs[0], 'personal', words('tap', 1)), add(tabs[1], 'personal', words('tap', 1))]);
  assert.equal((await counts()).total, 1);

  // Five tabs save different words together: five saved words at most.
  await Promise.all(tabs.map((tab, index) => add(tab, 'personal', words(`s${index}-`, 2))));
  assert.equal((await counts()).saved, 5);

  // Five tabs finish texts together: 15 places used, every other word waits.
  await Promise.all(tabs.map((tab, index) => add(tab, 'words_to_know', words(`w${index}-`, 5))));
  assert.deepEqual(await counts(), { counted: 15, saved: 5, total: 30 });

  // Raw writes race too: the trigger stops them, not only the function.
  const waiting = (await admin.query(`select id from public.learner_extra_words where user_id = $1 and status = 'waiting' limit 5`, [user])).rows;
  await admin.query(`delete from public.learner_extra_words where id = (select id from public.learner_extra_words where user_id = $1 and status = 'active' limit 1)`, [user]);
  const raced = await Promise.allSettled(tabs.map((tab, index) => tab.query(
    `update public.learner_extra_words set status = 'active', counted_week = public.extra_word_week() where id = $1`, [waiting[index].id])));
  assert.equal(raced.filter((result) => result.status === 'fulfilled').length, 1, 'one free place takes one word');
  assert.equal((await counts()).counted, 15);

  // Ten extra listening and reading entries a day, however many tabs are open.
  const log = (await Promise.all(tabs.map(async (tab) => {
    const results = [];
    for (let n = 0; n < 3; n += 1) {
      results.push(...await Promise.allSettled([tab.query(
        `insert into public.extra_input_log (user_id, skill, minutes) values ($1, 'reading', 5)`, [user])]));
    }
    return results;
  }))).flat();
  assert.equal(log.filter((result) => result.status === 'fulfilled').length, 10, 'ten entries a day');
  for (const result of log) if (result.status === 'rejected') assert.equal(result.reason.message, 'Daily extra practice limit reached');
  console.log('0109 concurrency: the weekly and daily limits held');
} finally {
  await admin.query('delete from auth.users where id = $1', [user]);
  await Promise.all(clients.map((client) => client.end()));
}
