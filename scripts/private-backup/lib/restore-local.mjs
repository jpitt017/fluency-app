import pg from 'pg';
import { once } from 'node:events';
import { Writable } from 'node:stream';
import { createClient } from '@supabase/supabase-js';
import { beginOrResumeDeletion, finishDeletion } from '../../../lib/b1b2/retryable-data-deletion.mjs';
import { checkBackup, openBackup } from './check-backup.mjs';
import { BackupProblem, LIVE_PROJECT_REF } from './common.mjs';
import { readRules } from './inspect.mjs';
import { meter } from './seal.mjs';
import { programEnv, startProgram } from './programs.mjs';
import { asPlainCommand, withoutCtrlZ } from './windows-text.mjs';

/**
 * The only place a backup can be restored to: the Supabase test setup on this
 * computer. The address is fixed here. No option, setting or answer changes it.
 */
export const LOCAL = Object.freeze({
  api: 'http://127.0.0.1:54321', password: 'postgres',
  db: Object.freeze({ host: '127.0.0.1', port: 54322, user: 'postgres', tls: false }),
});

/** A second lock, in case the address above is ever changed by mistake. */
export function assertLocalTarget(target) {
  const text = JSON.stringify(target);
  let api;
  try { api = new URL(target.api); } catch { throw new BackupProblem('Refused: this is not the local test setup.'); }
  if (text.includes(LIVE_PROJECT_REF)) throw new BackupProblem('Refused: this is the LIVE project. A restore can never write to it.');
  if (/supabase\.(co|com|in|net)/i.test(text) || api.origin !== 'http://127.0.0.1:54321' || target.db?.host !== '127.0.0.1' || target.db?.port !== 54322 || target.db?.user !== 'postgres') {
    throw new BackupProblem('Refused: a restore works only on the Supabase test setup on this computer.');
  }
}

export function assertLocalKey(key) {
  if (key.includes(LIVE_PROJECT_REF)) throw new BackupProblem('Refused: this key is from the LIVE project.');
  if (!/^(sb_secret_[\w-]{20,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)$/.test(key)) throw new BackupProblem('This is not the local secret key. Run "supabase status" and copy it.');
  if (key.startsWith('eyJ') && JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8')).ref) throw new BackupProblem('Refused: this key is from an online project.');
}

async function withDatabase(target, work) {
  assertLocalTarget(target);
  const client = new pg.Client({ ...target.db, database: 'postgres', password: target.password, ssl: false });
  try { await client.connect(); } catch { throw new BackupProblem('The local test setup is not running. Start it with: supabase start'); }
  try {
    await client.query("set search_path = ''"); // full names, as when the backup was made
    return await work(async (sql, values) => (await client.query(sql, values)).rows);
  } finally { await client.end(); }
}

/** A restore never writes over anything: the test setup must be new and empty. */
export async function assertEmpty(target) {
  await withDatabase(target, async (read) => {
    const [{ used }] = await read(`select (select count(*) from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r','p','v'))
      + (select count(*) from auth.users) + (select count(*) from storage.buckets) as used`);
    if (Number(used) !== 0) throw new BackupProblem('The local test setup is not empty. To clear it, run "supabase stop --no-backup" and then "supabase start".');
  });
}

const SAFE_START = `
begin;
set local statement_timeout = 0;
set local session_replication_role = replica;
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, service_role;
`;
const name = (value) => `"${value.replaceAll('"', '""')}"`;

/** Leave out lines that only Supabase's own admin may run, that already exist here, or that only psql knows. */
export function adaptStructure(sql) {
  return sql.split('\n').map((line) => {
    if (/^CREATE SCHEMA "[a-z0-9_]+";$/.test(line)) return line.replace('CREATE SCHEMA', 'CREATE SCHEMA IF NOT EXISTS');
    if (/^ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin" /.test(line)) return '';
    if (/^\\(un)?restrict [A-Za-z0-9]+$/.test(line)) return '';
    if (/^(ALTER SCHEMA "public" OWNER|COMMENT ON SCHEMA "public")/.test(line)) return '';
    return line;
  }).join('\n');
}

async function restoreDatabase({ target, psql, list, open }) {
  const run = startProgram(psql, ['--no-psqlrc', '--no-password', '--quiet', '--set=ON_ERROR_STOP=1', '--file=-'], programEnv(target.db, target.password));
  run.child.stdout.resume();
  run.child.stdin.on('error', () => {}); // run.done tells the reason
  const send = async (data) => { if (!run.child.stdin.write(data)) await Promise.race([once(run.child.stdin, 'drain'), run.done]); };
  const copy = () => new Writable({ write(data, _encoding, done) { send(data).then(() => done(), done); } });
  try {
    await send(SAFE_START);
    for (const item of list.extras.extensions) {
      await send(`create schema if not exists ${name(item.schema)};\ncreate extension if not exists ${name(item.name)} with schema ${name(item.schema)};\n`);
    }
    const parts = [];
    await open('structure.sql.gz.enc', [new Writable({ write(data, _encoding, done) { parts.push(data); done(); } })]);
    await send(asPlainCommand(adaptStructure(Buffer.concat(parts).toString('utf8'))));
    await send('\nset local session_replication_role = replica;\n');
    await open('rows.sql.gz.enc', [withoutCtrlZ(), copy()]);
    // Uploading the files changes these rows; the copy puts them back later.
    await send('\ncreate schema restore_work;\ncreate table restore_work.objects as table storage.objects;\n');
    // The commit is sent only now. If anything above stops, nothing is kept.
    await send('commit;\n');
    run.child.stdin.end();
    await run.done;
  } catch (error) {
    run.child.kill();
    await run.done.catch((problem) => { if (problem instanceof BackupProblem && !(error instanceof BackupProblem)) throw problem; });
    throw error;
  }
}

async function storage(target, key, method, file, options = {}) {
  assertLocalTarget(target);
  const place = `${file.bucket}/${file.path}`.split('/').map(encodeURIComponent).join('/');
  const response = await fetch(`${target.api}/storage/v1/object/${place}`, { method, redirect: 'error', headers: { apikey: key, ...options.headers }, body: options.body });
  if (!response.ok) throw new BackupProblem(`The local file store refused a file (${response.status}). Is the local secret key right?`);
  return response;
}

async function readFileFromBackup(open, file) {
  const parts = [];
  await open(file.stored, [new Writable({ write(data, _encoding, done) { parts.push(data); done(); } })]);
  return Buffer.concat(parts);
}

export async function restoreLocal({ folder, passphrase, psql, localKey, progress, target = LOCAL }) {
  assertLocalTarget(target);
  assertLocalKey(localKey);
  progress.say('Step 1 of 4: checking the whole backup first');
  await checkBackup({ folder, passphrase, progress });
  await assertEmpty(target);
  const { list, open } = await openBackup(folder, passphrase);
  try {
    progress.say('Step 2 of 4: putting back the database');
    await restoreDatabase({ target, psql, list, open });

    progress.say('Step 3 of 4: putting back the files');
    for (const [index, file] of list.files.entries()) {
      await storage(target, localKey, 'POST', file, { headers: { 'content-type': file.type || 'application/octet-stream', 'x-upsert': 'true' }, body: await readFileFromBackup(open, file) });
      progress.tick(`file ${index + 1} of ${list.files.length}`);
    }
    await withDatabase(target, async (run) => {
      await run('begin');
      await run('set local session_replication_role = replica');
      await run(`update storage.objects o set owner = w.owner, owner_id = w.owner_id, user_metadata = w.user_metadata, created_at = w.created_at,
        updated_at = w.updated_at, last_accessed_at = w.last_accessed_at from restore_work.objects w where w.id = o.id`);
      await run('drop schema restore_work cascade');
      for (const sql of list.extras.sql) await run(sql);
      await run("notify pgrst, 'reload schema'");
      await run('commit');
    });

    progress.say('Step 4 of 4: comparing the restored app with the backup');
    const wrong = [];
    await withDatabase(target, async (read) => {
      for (const table of list.tables) {
        const [{ rows }] = await read(`select count(*)::float8 as rows from ${table.name}`);
        if (rows !== table.rows) wrong.push(`${table.name.replaceAll('"', '')} has ${rows} rows, not ${table.rows}`);
      }
      const rules = await readRules(read, list.schemas);
      for (const [kind, rule] of Object.entries(list.rules)) if (rules[kind].sha256 !== rule.sha256) wrong.push(`the ${kind} are not the same as in the live app`);
    });
    for (const [index, file] of list.files.entries()) {
      const counted = meter();
      counted.end(Buffer.from(await (await storage(target, localKey, 'GET', file)).arrayBuffer()));
      for await (const part of counted) void part;
      if (counted.result().sha256 !== file.sha256) wrong.push(`file ${index + 1} is different`);
    }
    if (wrong.length) throw new BackupProblem(`the restored app is not the same as the backup:\n - ${wrong.slice(0, 20).join('\n - ')}`);
    progress.tick(`${list.tables.length} tables, ${list.files.length} files and all access rules are the same`, { force: true });
    return list;
  } catch (error) {
    progress.say('\nThis restore is NOT COMPLETE. Run "supabase stop --no-backup" and "supabase start", then try again.');
    throw error;
  }
}

/** Delete again with the same code as the "Delete my learning data" button. */
export async function deleteAgain({ people, localKey, progress, target = LOCAL }) {
  assertLocalTarget(target);
  assertLocalKey(localKey);
  const admin = createClient(target.api, localKey, { auth: { persistSession: false, autoRefreshToken: false } });
  for (const { userId, accountToo } of people) {
    const result = await finishDeletion(admin, userId, await beginOrResumeDeletion(admin, userId));
    if (result.deleted !== true) throw new BackupProblem(`Could not delete the data of ${userId} again.`);
    if (accountToo) {
      const { error } = await admin.auth.admin.deleteUser(userId);
      if (error) throw new BackupProblem(`The learning data of ${userId} is deleted, but the login account is still there.`);
    }
    progress.say(`  Deleted again: ${userId}${accountToo ? ' (and the login account)' : ''}`);
  }
}
