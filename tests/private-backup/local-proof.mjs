/**
 * Proof of backup and restore on the LOCAL Supabase test setup, with invented
 * learners only. It is run by hand, never by GitHub Actions (rule: no backup,
 * not even an invented one, on an online service). Between the two parts the
 * local setup is cleared with `supabase stop --no-backup` + `supabase start`.
 *
 *   PROOF_DIR=<folder outside the repo> LOCAL_SECRET_KEY=... LOCAL_ANON_KEY=... \
 *     node tests/private-backup/local-proof.mjs before   # migrated, empty setup
 *   ... clear and start the local setup ...
 *     node tests/private-backup/local-proof.mjs after    # new, empty setup
 */
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, cpSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { chromium } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { beginOrResumeDeletion, finishDeletion } from '../../lib/b1b2/retryable-data-deletion.mjs';
import { checkBackup, openBackup } from '../../scripts/private-backup/lib/check-backup.mjs';
import { LIVE_PROJECT_REF } from '../../scripts/private-backup/lib/common.mjs';
import { deletedSince } from '../../scripts/private-backup/lib/deleted-list.mjs';
import { openReadOnly, practiceTarget } from '../../scripts/private-backup/lib/live-read.mjs';
import { makeBackup } from '../../scripts/private-backup/lib/make-backup.mjs';
import { findProgram } from '../../scripts/private-backup/lib/programs.mjs';
import { LOCAL } from '../../scripts/private-backup/lib/restore-target.mjs';
import { assertEmpty, deleteAgain, restoreBackup } from '../../scripts/private-backup/lib/restore.mjs';

const { PROOF_DIR: dir, LOCAL_SECRET_KEY: secret, LOCAL_ANON_KEY: anon } = process.env;
const stateFile = path.join(dir, 'state.json');
const passphrase = 'invented words for a local test only';
const learnerPassword = 'Invented-Learner-1!';
const LIVE_AUDIO = `https://${LIVE_PROJECT_REF}.supabase.co/storage/v1/object/public/course-audio/`;
const quiet = { say() {}, tick() {} };
const progress = { say: (text) => console.log(`    ${text.trim()}`), tick(text, { force } = {}) { if (force) console.log(`      ${text}`); } };
const api = (key) => createClient(LOCAL.api, key, { auth: { persistSession: false } });
const must = (result) => { if (result.error) throw result.error; return result.data; };
const ok = (text) => console.log(`ok  ${text}`);

async function sql(work) {
  const client = new pg.Client({ ...LOCAL.db, database: 'postgres', password: LOCAL.password });
  await client.connect();
  try { return await work((text, values) => client.query(text, values)); } finally { await client.end(); }
}

/** One hash of every row in the app, login and file tables. */
const contents = () => sql(async (query) => {
  const { rows } = await query(`select format('%I.%I', schemaname, tablename) as name from pg_tables where schemaname in ('public', 'auth', 'storage') order by 1`);
  const hash = createHash('sha256');
  for (const { name } of rows) hash.update(name).update(JSON.stringify((await query(`select md5(coalesce(string_agg(t::text, '|' order by t::text), '')) as h, count(*) from ${name} t`)).rows));
  return hash.digest('hex');
});

/** A real two-second tone, so that a browser can really play it. */
async function tone() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
  try {
    const page = await browser.newPage();
    return Buffer.from(await page.evaluate(async () => {
      const context = new AudioContext();
      const to = context.createMediaStreamDestination();
      const sound = context.createOscillator();
      sound.connect(to); sound.start();
      const recorder = new MediaRecorder(to.stream, { mimeType: 'audio/webm;codecs=opus' });
      const parts = [];
      recorder.ondataavailable = (event) => parts.push(event.data);
      recorder.start();
      await new Promise((resolve) => setTimeout(resolve, 2000));
      await new Promise((resolve) => { recorder.onstop = resolve; recorder.stop(); });
      return [...new Uint8Array(await new Blob(parts).arrayBuffer())];
    }));
  } finally { await browser.close(); }
}

async function learner(admin, name, audio) {
  const email = `${name}@example.invalid`;
  const { user } = must(await admin.auth.admin.createUser({ email, password: learnerPassword, email_confirm: true, user_metadata: { adult_confirmed_at: '2026-01-01T00:00:00.000Z', adult_confirmation_version: 1 } }));
  const takeId = randomUUID();
  const take = must(await admin.rpc('reserve_week_speaking_take', { p_user_id: user.id, p_week_number: 1, p_take_id: takeId, p_kind: 'first', p_extension: 'webm', p_notes: [], p_phrases: [], p_source_take_id: null }));
  must(await admin.storage.from('speaking-recordings').upload(take.path, audio, { contentType: 'audio/webm', upsert: false }));
  assert.equal(must(await admin.rpc('finish_week_speaking_upload', { p_user_id: user.id, p_take_id: takeId, p_success: true })), true);
  const picture = `${user.id}/report-${randomUUID()}.png`;
  must(await admin.storage.from('issue-attachments').upload(picture, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), { contentType: 'image/png' }));
  // Tabs, new lines, a backslash and accents test the saved text format.
  const message = `Invented report from ${name}\n\\.\n\tcafé “quotes”`;
  must(await admin.from('issue_reports').insert({ user_id: user.id, type: 'idea', message, page_url: '/test', screenshot_path: picture }));
  must(await admin.from('week_sentence_practice').insert({ user_id: user.id, week_number: 1, item_id: 'W1-U2', kind: 'grammar-use-it', first_answer: `Invented sentence by ${name}.`, first_feedback: { corrected: `Invented sentence by ${name}.` }, first_on_target: true }));
  return { id: user.id, email, takeId, take: take.path, picture, message };
}

async function writeIsRefused() {
  const target = practiceTarget();
  const id = (await sql((query) => query('select id from public.profiles limit 1'))).rows[0].id;
  // The same user CAN write in a normal connection, so the refusal is real.
  await sql(async (query) => { await query('begin'); assert.equal((await query('update public.profiles set current_week = current_week where id = $1', [id])).rowCount, 1); await query('rollback'); });
  ok('a normal connection with the same password can write');
  for (const [what, text] of [['insert', "insert into storage.buckets (id, name) values ('x', 'x')"], ['update', 'update public.profiles set current_week = 9'], ['delete', 'delete from public.profiles'], ['truncate', 'truncate public.profiles cascade'], ['drop', 'drop table public.profiles'], ['switch', 'set transaction read write'], ['two in one', 'select 1; delete from public.profiles']]) {
    const database = await openReadOnly(target, LOCAL.password);
    await assert.rejects(database.read(text), /can only read|cannot insert multiple commands/, what);
    await database.close();
  }
  ok('the tool refuses insert, update, delete, truncate, drop, read-write mode and two commands in one');
  // Inside a SELECT the text looks harmless; here PostgreSQL itself must refuse.
  for (const text of [`select public.begin_week_speaking_deletion('${id}'::uuid, gen_random_uuid())`, "select pg_catalog.nextval('public.ai_request_logs_id_seq')"]) {
    const database = await openReadOnly(target, LOCAL.password);
    await assert.rejects(database.read(text), (error) => { assert.equal(error.code, '25006', error.message); console.log(`      PostgreSQL said: ${error.message}`); return true; });
    await database.close();
  }
  ok('PostgreSQL itself refuses a write that is hidden inside a SELECT (error 25006)');
}

async function before() {
  const admin = api(secret);
  const audio = await tone();
  const [anna, ben, cara] = [await learner(admin, 'anna', audio), await learner(admin, 'ben', audio), await learner(admin, 'cara', audio)];
  ok('made 3 invented learners, each with a recording, a report picture and written work');
  // Links to recordings in the live project, as the real course rows have them.
  // Not released, and only in this local test database.
  await sql(async (query) => {
    await query("insert into public.listening_audio_trials (week, audio_url, captions_url, released) values (1, $1, $2, false) on conflict (week) do update set audio_url = excluded.audio_url, captions_url = excluded.captions_url", [`${LIVE_AUDIO}a.mp3`, `${LIVE_AUDIO}a.vtt`]);
    assert.ok((await query("update public.syllabus_week_details set payload = jsonb_set(payload, '{speaking,audioUrl}', to_jsonb($1::text)) returning 1", [`${LIVE_AUDIO}b.mp3`])).rowCount > 0);
  });
  await writeIsRefused();

  const start = await contents();
  const common = { folder: path.join(dir, 'backups'), password: LOCAL.password, storageKey: secret, passphrase, pgDump: findProgram('pg_dump'), progress };
  // The first backup goes through Supabase's pooler, like a live backup.
  const pooler = { ...practiceTarget(), db: { host: '127.0.0.1', port: 54329, user: 'postgres.pooler-dev', tls: false } };
  const old = await makeBackup({ ...common, target: pooler, now: new Date(Date.now() - 5 * 86_400_000) });
  assert.equal(await contents(), start);
  ok('backup 1 is complete, and not one row in the project changed');

  // No learner text can be read in the saved files.
  for (const name of readdirSync(old.folder, { recursive: true, withFileTypes: true }).filter((item) => item.isFile())) {
    const bytes = readFileSync(path.join(name.parentPath, name.name));
    for (const text of ['anna', 'Invented', 'example.invalid', 'COPY', 'webm', anna.id]) assert.equal(bytes.includes(text), false, name.name);
  }
  ok('no name, email, ID or text can be read in the saved files');

  // A recording that cannot be read: the backup must stop and say so.
  let count = 0;
  await assert.rejects(makeBackup({ ...common, progress: quiet, target: practiceTarget(), now: new Date(Date.now() - 4 * 86_400_000), fetchImpl: (...args) => (++count > 3 ? Promise.resolve(new Response('no', { status: 404 })) : fetch(...args)) }), /File 3 of 6/);
  const names = readdirSync(common.folder).sort();
  assert.equal(names.length, 2);
  assert.match(names[0], /^NOT-COMPLETE_/);
  await assert.rejects(checkBackup({ folder: path.join(common.folder, names[0]), passphrase, progress: quiet }), /NOT COMPLETE/);
  ok('a backup that stops halfway is called NOT-COMPLETE, and the check refuses it');

  // Damage a copy in different ways: the check must find each one.
  const damage = async (label, change, words = passphrase) => {
    const copy = path.join(dir, `damaged-${label}`, path.basename(old.folder));
    cpSync(old.folder, copy, { recursive: true });
    change(copy);
    await assert.rejects(checkBackup({ folder: copy, passphrase: words, progress: quiet }), /NOT COMPLETE|Could not open/, label);
  };
  const flip = (file) => { const bytes = readFileSync(file); bytes[bytes.length - 40] ^= 1; writeFileSync(file, bytes); };
  await damage('one-bit-file', (copy) => flip(path.join(copy, 'files/000002.enc')));
  await damage('one-bit-rows', (copy) => flip(path.join(copy, 'rows.sql.gz.enc')));
  await damage('two-files-swapped', (copy) => { copyFileSync(path.join(copy, 'files/000001.enc'), path.join(copy, 'x')); copyFileSync(path.join(copy, 'files/000002.enc'), path.join(copy, 'files/000001.enc')); copyFileSync(path.join(copy, 'x'), path.join(copy, 'files/000002.enc')); });
  await damage('cut-short', (copy) => writeFileSync(path.join(copy, 'rows.sql.gz.enc'), readFileSync(path.join(copy, 'rows.sql.gz.enc')).subarray(0, -100)));
  await damage('added-bytes', (copy) => appendFileSync(path.join(copy, 'files/000001.enc'), 'x'));
  await damage('wrong-passphrase', () => {}, 'another long passphrase here');
  ok('the check finds one changed bit, swapped files, a cut file, extra bytes and a wrong passphrase');

  // Later, Ben deletes his data and Cara's data and account are removed.
  for (const person of [ben, cara]) assert.equal((await finishDeletion(admin, person.id, await beginOrResumeDeletion(admin, person.id))).deleted, true);
  must(await admin.auth.admin.deleteUser(cara.id));
  const newest = await makeBackup({ ...common, progress: quiet, target: practiceTarget() });
  ok('Ben deleted his data and Cara\'s account was removed; backup 2 is complete');
  writeFileSync(stateFile, JSON.stringify({ anna, ben, cara, old: old.folder, newest: newest.folder }));
}

async function after() {
  const state = JSON.parse(readFileSync(stateFile, 'utf8'));
  await assertEmpty(LOCAL);
  const old = await restoreBackup({ folder: state.old, passphrase, psql: findProgram('psql'), key: secret, progress });
  ok('restored backup 1 into a new, empty local setup');
  await assert.rejects(restoreBackup({ folder: state.old, passphrase, psql: findProgram('psql'), key: secret, progress: quiet }), /NOT EMPTY/);
  ok('a second restore is refused, because the setup is not empty');

  const admin = api(secret);
  const rowsOf = async (id) => (must(await admin.from('issue_reports').select('id').eq('user_id', id))).length + (must(await admin.from('week_speaking_takes').select('id').eq('user_id', id))).length;
  const filesOf = (id) => sql(async (query) => (await query('select count(*)::int as n from storage.objects where name like $1', [`${id}/%`])).rows[0].n);
  for (const person of [state.ben, state.cara]) { assert.equal(await rowsOf(person.id), 2); assert.equal(await filesOf(person.id), 2); }
  ok('as expected, the old backup brought back the deleted data of Ben and Cara');

  const { list: newest } = await openBackup(state.newest, passphrase);
  const people = deletedSince({ old, newest, list: [] });
  assert.deepEqual(people, [{ userId: state.ben.id, accountToo: false }, { userId: state.cara.id, accountToo: true }].sort((a, b) => a.userId.localeCompare(b.userId)));
  await deleteAgain({ people, key: secret, progress });
  for (const person of [state.ben, state.cara]) { assert.equal(await rowsOf(person.id), 0); assert.equal(await filesOf(person.id), 0); }
  assert.ok((await admin.auth.admin.getUserById(state.cara.id)).error);
  must(await admin.auth.admin.getUserById(state.ben.id));
  ok('the tool found both learners and deleted their data again (and Cara\'s account)');

  const anna = api(anon);
  must(await anna.auth.signInWithPassword({ email: state.anna.email, password: learnerPassword }));
  assert.equal(must(await anna.from('issue_reports').select('message')).map((row) => row.message).join(), state.anna.message);
  assert.equal(must(await anna.from('week_sentence_practice').select('first_answer')).length, 1);
  const signed = must(await anna.storage.from('speaking-recordings').createSignedUrl(state.anna.take, 60));
  assert.equal((await fetch(signed.signedUrl)).status, 200);
  assert.ok((await anna.storage.from('speaking-recordings').createSignedUrl(state.ben.take, 60)).error);
  ok('Anna signs in with her old password, sees only her own work and opens her recording');
}

if (process.argv[2] === 'before') await before();
else if (process.argv[2] === 'after') await after();
else throw new Error('Use: before | after');
