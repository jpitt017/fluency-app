import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BackupProblem, withoutSecrets } from './common.mjs';

/** Supabase's public root certificate, already pinned in this repo. */
export const SUPABASE_CA = fileURLToPath(new URL('../../../.github/certs/supabase-prod-ca-2021.crt', import.meta.url));
const VERSION = 17;

/** Find version 17 of pg_dump or psql, also where the Windows installer puts it. */
export function findProgram(name, env = process.env) {
  const windows = process.platform === 'win32';
  const folders = (env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean);
  if (windows) folders.unshift(path.join(env.ProgramFiles ?? 'C:\\Program Files', 'PostgreSQL', String(VERSION), 'bin'));
  for (const folder of folders) {
    const file = path.join(folder, windows ? `${name}.exe` : name);
    if (!existsSync(file)) continue;
    const found = spawnSync(file, ['--version'], { encoding: 'utf8', windowsHide: true });
    if (Number(/(\d+)\.\d+/.exec(found.stdout ?? '')?.[1]) === VERSION) return file;
  }
  throw new BackupProblem(`${name} version ${VERSION} is not installed. See "Install once" in docs/PRIVATE_BACKUP.md.`);
}

/**
 * The password goes to the program in its private environment, never in the
 * command. No other PG... setting on this computer can change the target.
 */
export function programEnv(db, password, env = process.env) {
  const kept = {};
  for (const name of ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'HOME']) if (env[name]) kept[name] = env[name];
  return {
    ...kept, PGHOST: db.host, PGPORT: String(db.port), PGUSER: db.user, PGDATABASE: 'postgres', PGPASSWORD: password,
    PGCLIENTENCODING: 'UTF8', PGCONNECT_TIMEOUT: '30',
    ...(db.tls ? { PGSSLMODE: 'verify-full', PGSSLROOTCERT: SUPABASE_CA } : { PGSSLMODE: 'disable' }),
  };
}

/** The same connection rules for this tool itself: always encrypted and checked. */
export function connection(db, password) {
  return {
    host: db.host, port: db.port, user: db.user, password, database: 'postgres', connectionTimeoutMillis: 30_000, keepAlive: true,
    ssl: db.tls ? { ca: readFileSync(SUPABASE_CA, 'utf8'), rejectUnauthorized: true, servername: db.host } : false,
  };
}

export function startProgram(file, args, env) {
  const child = spawn(file, args, { env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let problems = '';
  child.stderr.setEncoding('utf8').on('data', (text) => { problems = (problems + text).slice(-4000); });
  const done = new Promise((resolve, reject) => {
    child.on('error', () => reject(new BackupProblem(`${path.basename(file)} could not start.`)));
    child.on('close', (code) => (code === 0 ? resolve()
      // Only the headline: the detail lines can quote a learner's row.
      : reject(new BackupProblem(`${path.basename(file)} stopped with a problem: ${withoutSecrets(problems.split(/\r?\n/).find((line) => /error|fatal/i.test(line)) ?? `code ${code}`)}`))));
  });
  done.catch(() => {});
  return { child, done };
}
