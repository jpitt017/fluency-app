import pg from 'pg';
import { once } from 'node:events';
import { Writable } from 'node:stream';
import { createClient } from '@supabase/supabase-js';
import { beginOrResumeDeletion, finishDeletion } from '../../../lib/b1b2/retryable-data-deletion.mjs';
import { checkBackup, openBackup } from './check-backup.mjs';
import { BackupProblem, LIVE_PROJECT_REF } from './common.mjs';
import { readRules } from './inspect.mjs';
import { meter } from './seal.mjs';
import { connection, programEnv, startProgram } from './programs.mjs';
import { assertKey, assertTarget, LOCAL } from './restore-target.mjs';
import { asPlainCommand, withoutCtrlZ } from './windows-text.mjs';

/** Only psql and this function write to the database, and `storage` to the files. */
async function withDatabase(target, work) {
  assertTarget(target);
  const client = new pg.Client(connection(target.db, target.password));
  client.on('error', () => {}); // the next query reports it
  try { await client.connect(); } catch (error) {
    if (target.kind === 'local') throw new BackupProblem('The local test setup is not running. Start it with: supabase start');
    if (error.code === '28P01' || /password|SASL/i.test(error.message)) throw new BackupProblem('The database password of the NEW project is not right.');
    if (/tenant|user not found/i.test(error.message)) throw new BackupProblem('This project was not found at this host. Copy the Project ID and the host again, both from the NEW project.');
    throw new BackupProblem(`Could not connect to the new database safely (${error.code ?? 'connection problem'}). Check the internet and the host.`);
  }
  try {
    await client.query("set search_path = ''"); // full names, as when the backup was made
    return await work(async (sql, values) => (await client.query(sql, values)).rows);
  } finally { await client.end(); }
}

/** Tables, functions, accounts and buckets: a new project has none of these. */
const USED = `(select count(*) from pg_catalog.pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p','v'))
  + (select count(*) from pg_catalog.pg_proc p where p.pronamespace = 'public'::regnamespace and not exists (select 1 from pg_catalog.pg_depend d where d.objid = p.oid and d.classid = 'pg_catalog.pg_proc'::regclass and d.deptype = 'e'))
  + (select count(*) from auth.users) + (select count(*) from storage.buckets)`;

const notEmpty = (target) => new BackupProblem(target.kind === 'local'
  ? 'The local test setup is NOT EMPTY. To clear it, run "supabase stop --no-backup" and then "supabase start".'
  : 'This project is NOT EMPTY, so nothing was changed. Is it the right project? Use a new one, and do not turn on "automatic RLS" when you make it.');

/** A restore never writes over anything: the place must be new and empty. */
export async function assertEmpty(target) {
  await withDatabase(target, async (read) => {
    const [{ used, version }] = await read(`select ${USED} as used, current_setting('server_version_num')::int as version`);
    if (version < 170000) throw new BackupProblem('This project has an old PostgreSQL version. Make a new project with version 17.');
    if (Number(used) !== 0) throw notEmpty(target);
  });
}

/** Before anything is written: the key must open this project, and it must be empty. */
export async function assertNewProject(target, key) {
  assertTarget(target);
  assertKey(target, key);
  let response;
  try { response = await fetch(`${target.api}/storage/v1/bucket`, { headers: { apikey: key }, redirect: 'error', signal: AbortSignal.timeout(60_000) }); } catch { throw new BackupProblem(target.kind === 'local' ? 'The local test setup does not answer. Start it with: supabase start' : 'Could not reach the new project. Check the project ID and the internet. A new project needs a few minutes.'); }
  const buckets = response.ok ? await response.json() : null;
  if (!Array.isArray(buckets)) throw new BackupProblem(`This key does not belong to ${target.label} (${response.status}). Nothing was changed.`);
  if (buckets.length) throw notEmpty(target);
  await assertEmpty(target);
}

const SAFE_START = `
begin;
set local statement_timeout = 0;
do $$ begin if ${USED} <> 0 then raise exception 'this project is NOT EMPTY, so nothing was changed'; end if; end $$;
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

/** Everything goes to psql in one transaction, for a local and an online restore. */
export async function restoreDatabase({ target, psql, list, open }) {
  assertTarget(target);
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

/** Tries again when the internet is slow. The same file twice does no harm. */
async function storage(target, key, method, file, options = {}) {
  assertTarget(target);
  const place = `${method === 'GET' ? 'authenticated/' : ''}${[file.bucket, ...file.path.split('/')].map(encodeURIComponent).join('/')}`;
  for (let attempt = 1; ; attempt += 1) {
    let status = 'connection problem';
    try {
      const response = await fetch(`${target.api}/storage/v1/object/${place}`, { method, redirect: 'error', headers: { apikey: key, ...options.headers }, body: options.body, signal: AbortSignal.timeout(10 * 60_000) });
      const bytes = Buffer.from(await response.arrayBuffer());
      if (response.ok) return bytes;
      status = response.status;
    } catch { /* try again */ }
    if (attempt === 4 || (typeof status === 'number' && status < 500 && status !== 429)) throw new BackupProblem(`The file store refused a file (${status}).`);
    await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
  }
}

/**
 * Rows of course content hold the full address of recordings in the old project.
 * Point them to the new one. Returns how many links moved in each table.
 */
async function moveLinks(run, target, list) {
  const moved = new Map();
  if (target.kind !== 'online') return moved;
  const columns = await run(`select format('%I.%I', n.nspname, c.relname) as "table", quote_ident(a.attname) as "column", format_type(a.atttypid, null) as type
    from pg_catalog.pg_attribute a join pg_catalog.pg_class c on c.oid = a.attrelid join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
      and format_type(a.atttypid, null) in ('text', 'character varying', 'json', 'jsonb', 'text[]') order by 1, 2`);
  for (const ref of new Set([LIVE_PROJECT_REF, list.project].filter((item) => /^[a-z0-9]{20}$/.test(item)))) {
    const old = `https://${ref}.supabase.co/`;
    for (const { table, column, type } of columns) {
      const changed = await run(`update ${table} set ${column} = replace(${column}::text, $1, $2)::${type} where strpos(${column}::text, $1) > 0 returning 1`, [old, `${target.api}/`]);
      if (changed.length) moved.set(table, (moved.get(table) ?? 0) + changed.length);
    }
  }
  return moved;
}

/** After new tables, the web address of the database needs a moment. */
async function waitForApi(target, key) {
  assertTarget(target);
  for (let attempt = 1; attempt <= 30; attempt += 1) {
    const response = await fetch(`${target.api}/rest/v1/profiles?select=id&limit=1`, { headers: { apikey: key }, redirect: 'error', signal: AbortSignal.timeout(30_000) }).catch(() => null);
    await response?.body?.cancel();
    if (response?.ok) return;
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new BackupProblem('The new database does not answer the app yet.');
}

async function readFileFromBackup(open, file) {
  const parts = [];
  await open(file.stored, [new Writable({ write(data, _encoding, done) { parts.push(data); done(); } })]);
  return Buffer.concat(parts);
}

export async function restoreBackup({ folder, passphrase, psql, key, progress, target = LOCAL }) {
  assertTarget(target);
  assertKey(target, key);
  progress.say('Step 1 of 4: checking the whole backup first');
  await checkBackup({ folder, passphrase, progress });
  await assertNewProject(target, key);
  const { list, open } = await openBackup(folder, passphrase);
  try {
    progress.say('Step 2 of 4: putting back the database');
    await restoreDatabase({ target, psql, list, open });

    progress.say('Step 3 of 4: putting back the files');
    for (const [index, file] of list.files.entries()) {
      await storage(target, key, 'POST', file, { headers: { 'content-type': file.type || 'application/octet-stream', 'x-upsert': 'true' }, body: await readFileFromBackup(open, file) });
      progress.tick(`file ${index + 1} of ${list.files.length}`);
    }
    progress.tick(`${list.files.length} files`, { force: true });
    let moved = new Map();
    await withDatabase(target, async (run) => {
      await run('begin');
      await run('set local session_replication_role = replica');
      await run(`update storage.objects o set owner = w.owner, owner_id = w.owner_id, user_metadata = w.user_metadata, created_at = w.created_at,
        updated_at = w.updated_at, last_accessed_at = w.last_accessed_at from restore_work.objects w where w.id = o.id`);
      await run('drop schema restore_work cascade');
      for (const sql of list.extras.sql) await run(sql);
      moved = await moveLinks(run, target, list);
      await run("notify pgrst, 'reload schema'");
      await run('commit');
    });
    for (const [table, links] of moved) progress.say(`  ${table}: ${links} place(s) with the old address now have the new one`);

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
      counted.end(await storage(target, key, 'GET', file));
      for await (const part of counted) void part;
      if (counted.result().sha256 !== file.sha256) wrong.push(`file ${index + 1} is different`);
    }
    if (wrong.length) throw new BackupProblem(`the restored app is not the same as the backup:\n - ${wrong.slice(0, 20).join('\n - ')}`);
    await waitForApi(target, key);
    progress.tick(`${list.tables.length} tables, ${list.files.length} files and all access rules are the same`, { force: true });
    return list;
  } catch (error) {
    progress.say(`\nThis restore is NOT COMPLETE. ${target.again}`);
    throw error;
  }
}

/** Delete again with the same code as the "Delete my learning data" button. */
export async function deleteAgain({ people, key, progress, target = LOCAL }) {
  assertTarget(target);
  assertKey(target, key);
  const admin = createClient(target.api, key, { auth: { persistSession: false, autoRefreshToken: false } });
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
