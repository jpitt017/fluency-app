import { readFileSync } from 'node:fs';
import pg from 'pg';
import { BackupProblem, LIVE_PROJECT_NAME, LIVE_PROJECT_REF } from './common.mjs';
import { programEnv, startProgram, SUPABASE_CA } from './programs.mjs';
import { withoutAddedCr } from './windows-text.mjs';

/**
 * Everything the backup tool can do to a project. There is no write function:
 *  - the database is opened in one READ ONLY transaction, so PostgreSQL itself
 *    refuses every change;
 *  - pg_dump only reads, and opens its own READ ONLY transaction;
 *  - files are fetched with GET, and only GET.
 */
export function liveTarget(poolerHost) {
  const host = String(poolerHost).trim().toLowerCase();
  if (!/^[a-z0-9-]+\.pooler\.supabase\.com$/.test(host)) {
    throw new BackupProblem('This is not a session pooler host. It looks like aws-0-eu-west-1.pooler.supabase.com. Copy only the host.');
  }
  return {
    ref: LIVE_PROJECT_REF, name: LIVE_PROJECT_NAME, api: `https://${LIVE_PROJECT_REF}.supabase.co`,
    db: { host, port: 5432, user: `postgres.${LIVE_PROJECT_REF}`, tls: true },
  };
}
export const practiceTarget = () => ({
  ref: 'local-practice', name: 'the practice app on this computer', api: 'http://127.0.0.1:54321',
  db: { host: '127.0.0.1', port: 54322, user: 'postgres', tls: false },
});

export function assertBackupKey(key) {
  if (/^eyJ/.test(key)) throw new BackupProblem('This is an old service_role or anon key. The app may use it. Make a temporary key called backup_temp and use that.');
  if (!/^sb_secret_[\w-]{20,}$/.test(key)) throw new BackupProblem('This is not a secret key. It must begin with sb_secret_');
}

export async function openReadOnly(target, password) {
  const client = new pg.Client({
    host: target.db.host, port: target.db.port, user: target.db.user, password, database: 'postgres',
    connectionTimeoutMillis: 30_000, keepAlive: true,
    ssl: target.db.tls ? { ca: readFileSync(SUPABASE_CA, 'utf8'), rejectUnauthorized: true, servername: target.db.host } : false,
  });
  client.on('error', () => {}); // the next query reports it
  try { await client.connect(); } catch (error) {
    const wrong = error.code === '28P01' || /password|SASL/i.test(error.message);
    throw new BackupProblem(wrong ? 'The database password is not right.' : `Could not connect to the database safely (${error.code ?? 'connection problem'}). Check the internet and the host.`);
  }
  try {
    await client.query('begin transaction isolation level repeatable read, read only');
    const state = await client.query('show transaction_read_only');
    if (state.rows[0]?.transaction_read_only !== 'on') throw new BackupProblem('The database did not switch to read-only, so the tool stopped.');
    await client.query('set local statement_timeout = 0');
    await client.query('set local idle_in_transaction_session_timeout = 0');
    await client.query('set local row_security = off'); // hidden rows cause an error, never a silent gap
    await client.query("set local search_path = ''");
  } catch (error) { await client.end().catch(() => {}); throw error; }
  return {
    // One SELECT at a time: a second statement cannot hide behind the first.
    read: async (sql, values = []) => {
      if (!/^\s*select\b/i.test(sql)) throw new BackupProblem('Refused: the backup tool can only read.');
      return (await client.query({ text: sql, values, queryMode: 'extended' })).rows;
    },
    close: async () => { await client.query('rollback').catch(() => {}); await client.end().catch(() => {}); },
  };
}

/** pg_dump of the same moment as `openReadOnly`. `output` goes only to us, in memory. */
export function startDump(program, target, password, snapshot, args, platform = process.platform) {
  const run = startProgram(program, ['--no-password', '--encoding=UTF8', '--quote-all-identifiers', `--snapshot=${snapshot}`, ...args], programEnv(target.db, password));
  run.child.stdin.end();
  return { ...run, output: platform === 'win32' ? [run.child.stdout, withoutAddedCr()] : [run.child.stdout] };
}

/** The only way to the file store: GET one file, or GET the list of buckets. */
async function storageGet(target, key, place, fetchImpl) {
  return fetchImpl(`${target.api}/storage/v1/${place}`, {
    method: 'GET', headers: { apikey: key }, redirect: 'error', signal: AbortSignal.timeout(10 * 60_000),
  });
}
export async function checkStorageKey(target, key, fetchImpl = fetch) {
  let response;
  try { response = await storageGet(target, key, 'bucket', fetchImpl); } catch { throw new BackupProblem('Could not reach the file store. Check the internet.'); }
  const list = response.ok ? await response.json() : null;
  if (!Array.isArray(list)) throw new BackupProblem(`The temporary key does not work (${response.status}).`);
}

/** Gives the open response of one file. Tries again when the internet is slow. */
export async function readStoredFile(target, key, { bucket, path }, work, { fetchImpl = fetch, wait = 1000 } = {}) {
  const place = `object/authenticated/${encodeURIComponent(bucket)}/${path.split('/').map(encodeURIComponent).join('/')}`;
  for (let attempt = 1; ; attempt += 1) {
    let status = 'connection problem';
    try {
      const response = await storageGet(target, key, place, fetchImpl);
      if (response.ok) return await work(response);
      status = response.status;
      await response.body?.cancel();
    } catch (error) { if (error instanceof BackupProblem || ['ENOSPC', 'EACCES', 'EIO'].includes(error.code)) throw error; }
    if (attempt === 4 || (typeof status === 'number' && status < 500 && status !== 429)) throw new BackupProblem(`could not be read (${status})`);
    await new Promise((resolve) => setTimeout(resolve, wait * 2 ** attempt));
  }
}
