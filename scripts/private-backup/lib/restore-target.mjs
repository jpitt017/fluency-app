import { BackupProblem, LIVE_PROJECT_REF } from './common.mjs';

/**
 * Where a restore may write. There are only two kinds of place:
 *  - LOCAL: the Supabase test setup on this computer, with a fixed address;
 *  - a NEW online project, whose addresses are all built from its typed ID.
 * Every write checks its target here again. The live project is always refused.
 */
export const LOCAL = Object.freeze({
  kind: 'local', api: 'http://127.0.0.1:54321', password: 'postgres', label: 'the test setup on this computer',
  again: 'Run "supabase stop --no-backup" and "supabase start", then try again.',
  db: Object.freeze({ host: '127.0.0.1', port: 54322, user: 'postgres', tls: false }),
});

const LIVE = 'Refused: this is the LIVE project. A restore can never write to it.';
const namesLive = (text) => String(text).toLowerCase().includes(LIVE_PROJECT_REF);

export function assertLocalTarget(target) {
  const text = JSON.stringify(target);
  let api;
  try { api = new URL(target.api); } catch { throw new BackupProblem('Refused: this is not the local test setup.'); }
  if (namesLive(text)) throw new BackupProblem(LIVE);
  if (/supabase\.(co|com|in|net)/i.test(text) || api.origin !== 'http://127.0.0.1:54321' || target.db?.host !== '127.0.0.1' || target.db?.port !== 54322 || target.db?.user !== 'postgres') {
    throw new BackupProblem('Refused: a restore works only on the Supabase test setup on this computer.');
  }
}

const PROJECT_ID = /^[a-z0-9]{20}$/;
const POOLER = /^[a-z0-9-]+\.pooler\.supabase\.com$/;

/** The typed ID of the new project. An address, a key or the live ID is refused. */
export function newProjectId(typed) {
  const id = String(typed).trim().toLowerCase();
  if (namesLive(id)) throw new BackupProblem(LIVE);
  if (!PROJECT_ID.test(id)) throw new BackupProblem('This is not a project ID. It has 20 letters. In the NEW project, open Settings, General, and copy only the Project ID.');
  return id;
}

/** The pooler host is the same for many projects: the ID in the user name decides. */
export function onlineTarget(typedId, typedHost) {
  const ref = newProjectId(typedId);
  const host = String(typedHost).trim().toLowerCase();
  if (namesLive(host)) throw new BackupProblem(LIVE);
  if (!POOLER.test(host)) throw new BackupProblem('This is not a session pooler host. It looks like aws-0-eu-west-1.pooler.supabase.com. Copy only the host.');
  const target = Object.freeze({
    kind: 'online', ref, api: `https://${ref}.supabase.co`, label: `the new project ${ref}`,
    again: `Nobody may use the project ${ref}. Make another new project and start again. If you delete this one, read its ID twice first.`,
    db: Object.freeze({ host, port: 5432, user: `postgres.${ref}`, tls: true }),
  });
  assertOnlineTarget(target);
  return target;
}

export function assertOnlineTarget(target) {
  if (namesLive(JSON.stringify(target))) throw new BackupProblem(LIVE);
  const { ref, api, db } = target;
  if (!PROJECT_ID.test(ref) || api !== `https://${ref}.supabase.co` || !POOLER.test(db?.host) || db.port !== 5432 || db.user !== `postgres.${ref}` || db.tls !== true) {
    throw new BackupProblem('Refused: the addresses of the new project do not belong together.');
  }
}

export function assertTarget(target) {
  if (target?.kind === 'online') assertOnlineTarget(target); else assertLocalTarget(target);
}

/** Only the old keys (eyJ...) say which project they are from. */
function projectOfKey(key) {
  try { return JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8')).ref ?? null; } catch { return null; }
}
const SECRET_KEY = /^sb_secret_[\w-]{20,}$/;

export function assertKey(target, key) {
  if (namesLive(key) || projectOfKey(key) === LIVE_PROJECT_REF) throw new BackupProblem('Refused: this key is from the LIVE project.');
  if (target.kind === 'online') {
    // A new secret key does not name its project. The first request, to the new
    // project only, shows if it belongs there: see `assertNewProject`.
    if (!SECRET_KEY.test(key)) throw new BackupProblem('This is not a secret key. In the NEW project, make a temporary key called restore_temp. It begins with sb_secret_');
    return;
  }
  if (!SECRET_KEY.test(key) && !/^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(key)) throw new BackupProblem('This is not the local secret key. Run "supabase status" and copy it.');
  if (projectOfKey(key)) throw new BackupProblem('Refused: this key is from an online project.');
}

/**
 * The backup knows where it came from, so this lock works even if the live ID
 * written in this repo is ever out of date. Practice and real never mix.
 */
export function assertRightBackup(target, list, { practice = false } = {}) {
  const invented = list.project === 'local-practice';
  if (target.ref === list.project) throw new BackupProblem('Refused: this backup came from that project. A restore needs a NEW project.');
  if (practice && !invented) throw new BackupProblem('Refused: this is a REAL backup. For practice, use only the practice backup with invented learners.');
  if (!practice && invented) throw new BackupProblem('Refused: this is only a practice backup. To practise, add --practice to the command.');
}
