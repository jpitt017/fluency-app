import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { askNewPassphrase, assertStrongPassphrase, confirmYes, terminalAsk } from '../../scripts/private-backup/lib/ask.mjs';
import { checkBackup, rowCounter } from '../../scripts/private-backup/lib/check-backup.mjs';
import { guardSecret, LIVE_PROJECT_REF, readOptions, refuseOnlineRunner, withoutSecrets } from '../../scripts/private-backup/lib/common.mjs';
import { addToDeletedList, DELETED_LIST, deletedSince, readDeletedList } from '../../scripts/private-backup/lib/deleted-list.mjs';
import { NOT_NEEDED } from '../../scripts/private-backup/lib/inspect.mjs';
import { assertBackupKey, liveTarget, practiceTarget, readStoredFile, startDump } from '../../scripts/private-backup/lib/live-read.mjs';
import { assertPrivateFolder, finishBackupFolder, listBackups, startBackupFolder } from '../../scripts/private-backup/lib/places.mjs';
import { programEnv } from '../../scripts/private-backup/lib/programs.mjs';
import { finishDeletions } from '../../scripts/private-backup/lib/restore-ask.mjs';
import { assertKey, assertLocalTarget, assertRightBackup, assertTarget, LOCAL, newProjectId, onlineTarget } from '../../scripts/private-backup/lib/restore-target.mjs';
import { adaptStructure, assertEmpty, assertNewProject, deleteAgain, restoreBackup, restoreDatabase } from '../../scripts/private-backup/lib/restore.mjs';
import { deriveKey, newBackupSalt, openFromFile, sealToFile } from '../../scripts/private-backup/lib/seal.mjs';
import { asPlainCommand, withoutAddedCr, withoutCtrlZ } from '../../scripts/private-backup/lib/windows-text.mjs';

const TOOLS = fileURLToPath(new URL('../../scripts/private-backup/', import.meta.url));
const REPO = path.resolve(TOOLS, '../..');
const ANNA = '11111111-1111-4111-8111-111111111111';
const BEN = '22222222-2222-4222-8222-222222222222';
const WORDS = 'river candle seven orange desk';
const NEW = 'abcdefghijklmnopqrst';
const HOST = 'aws-0-eu-west-1.pooler.supabase.com';
const jwt = (body) => `eyJh.${Buffer.from(JSON.stringify(body)).toString('base64url')}.sig`;
const quiet = { say() {}, tick() {} };
function temporary(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'private-backup-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const answers = (...list) => ({ text: async () => list.shift(), hidden: async () => list.shift() });

test('the passphrase is asked twice, and a short or easy one is refused', async () => {
  assert.equal(await askNewPassphrase(answers(WORDS, WORDS), () => {}), WORDS);
  await assert.rejects(askNewPassphrase(answers(WORDS, `${WORDS}.`), () => {}), /not the same/);
  await assert.rejects(askNewPassphrase(answers('short', 'short'), () => {}), /too short/);
  assert.throws(() => assertStrongPassphrase('abababababababababab'), /too easy/);
  const said = [];
  await askNewPassphrase(answers(WORDS, WORDS), (text) => said.push(text));
  assert.match(said.join(' '), /password manager NOW.*not keep it next to the backup/);
});

test('nothing starts without YES', async () => {
  await confirmYes(answers('YES'), '');
  for (const no of ['', 'yes', 'y', 'no']) await assert.rejects(confirmYes(answers(no), ''), /nothing was done/);
});

test('a hidden answer is never shown, and a pipe cannot answer', async () => {
  const shown = [];
  let onData;
  const input = { isTTY: true, setRawMode() {}, setEncoding() {}, resume() {}, pause() {}, off() {}, on: (_name, fn) => { onData = fn; } };
  const ask = terminalAsk({ input, output: { write: (text) => shown.push(text) } });
  const waiting = ask.hidden('Password');
  onData('my-secrex'); onData('\x7f'); onData('t\r\nleft over');
  assert.equal(await waiting, 'my-secret');
  assert.doesNotMatch(shown.join(''), /secre|\*/);
  await assert.rejects(terminalAsk({ input: { isTTY: false } }).hidden('Password'), /cannot come from a file/);
});

test('secrets are taken out of every message', () => {
  guardSecret('p@ss word');
  assert.equal(withoutSecrets('bad p@ss word and p%40ss%20word'), 'bad [hidden] and [hidden]');
  assert.equal(withoutSecrets('sb_secret_abc_DEF-123 eyJabc.eyJdef.ghi'), '[hidden] [hidden]');
});

test('an option that is not known stops the tool and is not repeated', () => {
  assert.deepEqual(readOptions(['--folder', 'D:\\b'], { values: ['folder'] }), { folder: 'D:\\b' });
  for (const typed of ['--password=hunter22', '--write', '--url', 'hunter22', `https://${LIVE_PROJECT_REF}.supabase.co`]) {
    assert.throws(() => readOptions([typed], { values: ['folder'] }), (error) => /not allowed/.test(error.message) && !error.message.includes('hunter22'));
  }
});

test('the tools refuse GitHub Actions and other online services', () => {
  refuseOnlineRunner({});
  for (const name of ['CI', 'GITHUB_ACTIONS', 'VERCEL', 'CODESPACES']) assert.throws(() => refuseOnlineRunner({ [name]: 'true' }), /only on your own computer/);
  for (const tool of ['backup', 'check', 'restore-local', 'restore-online', 'deleted']) {
    const run = spawnSync(process.execPath, [path.join(TOOLS, `${tool}.mjs`)], { env: { ...process.env, CI: 'true' }, encoding: 'utf8' });
    assert.equal(run.status, 1, tool);
    assert.match(run.stderr, /never on GitHub Actions/, tool);
  }
  for (const file of readdirSync(path.join(REPO, '.github/workflows'))) {
    assert.doesNotMatch(readFileSync(path.join(REPO, '.github/workflows', file), 'utf8'), /scripts\/private-backup|tests\/private-backup\//, file);
  }
});

test('a folder in a git repo, a copied folder or a network folder is refused', (t) => {
  const dir = temporary(t);
  assert.ok(assertPrivateFolder(path.join(dir, 'new', 'folder'), { env: {} }));
  assert.throws(() => assertPrivateFolder(path.join(REPO, 'my-backups'), { env: {} }), /inside a git repo/);
  mkdirSync(path.join(dir, 'other/.git'), { recursive: true });
  assert.throws(() => assertPrivateFolder(path.join(dir, 'other/deep/er'), { env: {} }), /inside a git repo/);
  mkdirSync(path.join(dir, 'worktree'));
  writeFileSync(path.join(dir, 'worktree/.git'), 'gitdir: x'); // a worktree has a file, not a folder
  assert.throws(() => assertPrivateFolder(path.join(dir, 'worktree'), { env: {} }), /inside a git repo/);
  for (const name of ['OneDrive', 'OneDrive - School', 'Dropbox', 'Google Drive']) assert.throws(() => assertPrivateFolder(path.join(dir, name, 'b'), { env: {} }), /online service/);
  assert.throws(() => assertPrivateFolder(path.join(dir, 'cloud', 'b'), { env: { OneDrive: path.join(dir, 'cloud') } }), /online service/);
  assert.throws(() => assertPrivateFolder('\\\\school\\share', { env: {} }), /network folder/);
});

test('a backup has the name NOT-COMPLETE until the very end', async (t) => {
  const dir = temporary(t);
  const place = await startBackupFolder(dir, new Date('2027-01-31T10:20:30Z'));
  assert.deepEqual(await listBackups(dir), { finished: [], unfinished: ['NOT-COMPLETE_2027-01-31_10-20-30'] });
  await assert.rejects(checkBackup({ folder: place.working, passphrase: WORDS, progress: quiet }), /NOT COMPLETE/);
  await finishBackupFolder(place);
  assert.deepEqual(await listBackups(dir), { finished: ['backup_2027-01-31_10-20-30'], unfinished: [] });
  // Even with the right name, a folder without its list is refused.
  await assert.rejects(checkBackup({ folder: place.finished, passphrase: WORDS, progress: quiet }), /NOT COMPLETE/);
});

test('encryption: nothing readable, and every kind of change is found', async (t) => {
  const dir = temporary(t);
  const salt = newBackupSalt();
  const key = await deriveKey(WORDS, salt);
  const seal = (name, data) => sealToFile(Readable.from([data]), { file: path.join(dir, name), key, salt, name });
  const open = async (name, as = name, usedKey = key) => {
    const parts = [];
    await openFromFile({ file: path.join(dir, name), key: usedKey, salt, name: as, sinks: [new Writable({ write(d, _e, done) { parts.push(d); done(); } })] });
    return Buffer.concat(parts);
  };
  const MB = 1024 * 1024;
  for (const size of [0, 1, MB - 1, MB, MB + 1, 2 * MB]) {
    const data = Buffer.alloc(size, 'learner ');
    await seal(`f${size}`, data);
    assert.ok((await open(`f${size}`)).equals(data), `${size} bytes`);
    assert.equal(readFileSync(path.join(dir, `f${size}`)).includes('learner'), false);
  }
  await assert.rejects(seal('f1', Buffer.from('again')), { code: 'EEXIST' }); // never overwrites
  await assert.rejects(open('f1', 'f0'), /Could not open/); // one file cannot pose as another
  await assert.rejects(open('f1', 'f1', await deriveKey('wrong passphrase', salt)), /Could not open/);
  const whole = readFileSync(path.join(dir, `f${2 * MB}`));
  const variants = { cut: whole.subarray(0, 58 + MB + 16), short: whole.subarray(0, 30), longer: Buffer.concat([whole, Buffer.from('x')]) };
  for (const at of [0, 20, 40, 100, whole.length - 1]) { variants[`bit${at}`] = Buffer.from(whole); variants[`bit${at}`][at] ^= 1; }
  for (const [name, bytes] of Object.entries(variants)) {
    writeFileSync(path.join(dir, name), bytes);
    await assert.rejects(open(name, `f${2 * MB}`), /Could not open/, name);
  }
});

test('the check counts the rows that are really in the saved text', () => {
  const text = 'SET x;\nCOPY "public"."a" ("id", "t") FROM stdin;\n1\tone\\ntwo\n2\t\\\\.\nCOPY "public"."z" ("id") FROM stdin;\n\\.\n\nCOPY "auth"."users" ("id") FROM stdin;\n\\.\n';
  for (const size of [1, 7, 1000]) {
    const counter = rowCounter();
    for (let i = 0; i < text.length; i += size) counter.write(Buffer.from(text.slice(i, i + size)));
    assert.deepEqual([...counter.counts()], [['"public"."a"', 3], ['"auth"."users"', 0]]);
  }
  const broken = rowCounter();
  broken.write(Buffer.from('COPY "public"."a" ("id") FROM stdin;\n1\n'));
  assert.throws(() => broken.counts(), /stop in the middle/);
});

// What pg_dump writes on Linux: a CRLF and a lone CR in a function body, an
// escaped \\r in a row, Ctrl-Z, a row that is only an escaped "\\.", and an empty table.
const DUMP = [
  '--', '-- PostgreSQL database dump', '--', '',
  'CREATE FUNCTION "public"."f"() RETURNS "text" LANGUAGE "sql" AS $$ select\r', " 'a\r\r b'::text $$;", '',
  'COPY "public"."a" ("id", "t") FROM stdin;', '1\tInvented\\r\\nwords', '2\tctrl-z \x1a é', '3\t\\\\.', '\\.', '',
  'COPY "public"."empty" ("id") FROM stdin;', '\\.', '', 'COPY "auth"."users" ("id") FROM stdin;', '1', '\\.', '',
].join('\n');
const onWindows = (text) => text.replaceAll('\n', '\r\n'); // the C runtime: one CR before each LF
const chunks = (text, size) => { const all = Buffer.from(text); return Array.from({ length: Math.ceil(all.length / size) }, (_, i) => all.subarray(i * size, (i + 1) * size)); };
const collect = async (stream) => { const parts = []; for await (const part of stream) parts.push(part); return Buffer.concat(parts).toString('utf8'); };
const countRows = (text) => { const counter = rowCounter(); counter.write(Buffer.from(text)); return [...counter.counts()]; };
const ROWS = [['"public"."a"', 3], ['"public"."empty"', 0], ['"auth"."users"', 1]];

test('Windows: exactly one CR goes from each line, wherever the text is split', async () => {
  assert.deepEqual(countRows(DUMP), ROWS);
  assert.deepEqual(countRows(onWindows(DUMP)), [], 'the problem of the first real run: no table is found');
  for (let size = 1; size <= 40; size += 1) {
    assert.equal(await collect(Readable.from(chunks(onWindows(DUMP), size)).pipe(withoutAddedCr())), DUMP, `chunks of ${size}`);
  }
  const fix = (...parts) => collect(Readable.from(parts.map((part) => Buffer.from(part))).pipe(withoutAddedCr()));
  assert.equal(await fix('--\r', '\na\r\r', '\nb\rc\r\n\r'), '--\na\r\nb\rc\n\r');
  assert.equal(await fix(DUMP), DUMP, 'a pg_dump that adds no CR: the CRLF in the function stays');
  await assert.rejects(fix('--\r\na\n'), /mixed line endings/);
});

test('Windows: the saved dump has the same bytes and SHA-256 as on Linux', { skip: process.platform === 'win32' }, async (t) => {
  const dir = temporary(t);
  const salt = newBackupSalt();
  const key = await deriveKey(WORDS, salt);
  const save = async (text, platform) => {
    const program = path.join(dir, `pg_dump-${platform}`);
    writeFileSync(program, `#!${process.execPath}\nprocess.stdout.write(Buffer.from('${Buffer.from(text).toString('base64')}', 'base64'));\n`, { mode: 0o755 });
    const run = startDump(program, practiceTarget(), 'x', 'snapshot', [], platform);
    const name = `rows-${platform}`;
    const saved = await sealToFile(run.output, { file: path.join(dir, name), key, salt, name });
    await run.done;
    const counter = rowCounter();
    await openFromFile({ file: path.join(dir, name), key, salt, name, sinks: [counter] });
    assert.equal(readFileSync(path.join(dir, name)).includes('Invented'), false);
    return { ...saved, rows: [...counter.counts()] };
  };
  const linux = await save(DUMP, 'linux');
  assert.deepEqual(linux.rows, ROWS);
  assert.deepEqual(await save(onWindows(DUMP), 'win32'), linux);
  assert.match(readFileSync(path.join(TOOLS, 'lib/make-backup.mjs'), 'utf8'), /await seal\(run\.output, /);
});

test('Windows: a restore sends psql no raw CR and no Ctrl-Z, and loses nothing', async () => {
  const rows = DUMP.slice(DUMP.indexOf('COPY'));
  for (let size = 1; size <= 20; size += 1) {
    const sent = await collect(Readable.from(chunks(rows, size)).pipe(withoutCtrlZ()));
    assert.equal(sent, rows.replaceAll('\x1a', '\\x1A'));
    assert.doesNotMatch(sent, /[\r\x1a]/);
  }
  const sql = `${DUMP.slice(0, DUMP.indexOf('COPY'))}-- \x1a é`;
  const command = asPlainCommand(sql);
  assert.match(command, /^[\x20-\x7e\n]+$/);
  assert.equal(Buffer.from(/decode\('([^']+)'/.exec(command)[1], 'base64').toString('utf8'), sql);
  const source = readFileSync(path.join(TOOLS, 'lib/restore.mjs'), 'utf8');
  assert.match(source, /send\(asPlainCommand\(adaptStructure\(/);
  assert.match(source, /open\('rows\.sql\.gz\.enc', \[withoutCtrlZ\(\), copy\(\)\]\)/);
  assert.equal(adaptStructure('\\restrict aB3\nSELECT 1;\n\\unrestrict aB3\n'), '\nSELECT 1;\n\n');
});

test('Windows: a local AND an online restore reach psql whole, each at its own address', { skip: process.platform === 'win32' }, async (t) => {
  const dir = temporary(t);
  const psql = path.join(dir, 'psql');
  // Reads like psql on Windows: a CR before an LF is dropped, and Ctrl-Z ends the input without an error.
  writeFileSync(psql, `#!${process.execPath}
const parts = [];
process.stdin.on('data', (part) => parts.push(part)).on('end', () => {
  const raw = Buffer.concat(parts).toString('utf8');
  const { PGHOST, PGPORT, PGUSER, PGSSLMODE } = process.env;
  require('node:fs').writeFileSync(${JSON.stringify(path.join(dir, 'got.json'))}, JSON.stringify({ raw, read: raw.replaceAll('\\r\\n', '\\n').split('\\x1a')[0], to: [PGHOST, PGPORT, PGUSER, PGSSLMODE] }));
});
`, { mode: 0o755 });
  const structure = `\\restrict aB3\n${DUMP.slice(0, DUMP.indexOf('COPY'))}-- \x1a é\n\\unrestrict aB3\n`;
  const saved = { 'structure.sql.gz.enc': structure, 'rows.sql.gz.enc': DUMP.slice(DUMP.indexOf('COPY')) };
  const open = async (name, sinks) => { await pipeline(Readable.from(chunks(saved[name], 7)), ...sinks); };
  const list = { extras: { extensions: [{ schema: 'extensions', name: 'pgcrypto' }] } };
  const online = { ...onlineTarget(NEW, HOST.replace('aws-0', 'aws-1')), password: 'x' };
  const places = [[LOCAL, ['127.0.0.1', '54322', 'postgres', 'disable']], [online, ['aws-1-eu-west-1.pooler.supabase.com', '5432', `postgres.${NEW}`, 'verify-full']]];
  for (const [target, address] of places) {
    await restoreDatabase({ target, psql, list, open });
    const got = JSON.parse(readFileSync(path.join(dir, 'got.json'), 'utf8'));
    assert.deepEqual(got.to, address);
    assert.equal(got.read, got.raw, 'psql on Windows reads all of it, and changes nothing');
    assert.match(got.read, /^\nbegin;\nset local statement_timeout = 0;\n/);
    assert.match(got.read, /\ncommit;\n$/);
    assert.ok(got.read.includes(saved['rows.sql.gz.enc'].replaceAll('\x1a', '\\x1A')));
    const sent = Buffer.from(/decode\('([^']+)'/.exec(got.read)[1], 'base64').toString('utf8');
    assert.equal(sent, adaptStructure(structure));
    assert.doesNotMatch(sent, /restrict/);
    rmSync(path.join(dir, 'got.json'));
  }
  // The live project is refused here too, before psql starts.
  for (const target of [liveTarget(HOST), { ...online, db: liveTarget(HOST).db }, { ...online, api: liveTarget(HOST).api }]) {
    await assert.rejects(restoreDatabase({ target, psql, list, open }), /LIVE project/);
  }
  assert.equal(existsSync(path.join(dir, 'got.json')), false);
});

test('Windows: a folder with a space, and a list that was changed in Notepad', async (t) => {
  assert.deepEqual(readOptions(['--folder', 'C:\\Users\\First Last\\My Backups"'], { values: ['folder'] }), { folder: 'C:\\Users\\First Last\\My Backups' });
  const dir = path.join(temporary(t), 'First Last');
  assert.equal(assertPrivateFolder(dir, { env: {} }).endsWith('First Last'), true);
  mkdirSync(dir);
  writeFileSync(path.join(dir, DELETED_LIST), `\ufeff${ANNA},2027-01-31\r\n${BEN},2027-02-01`);
  assert.equal(await addToDeletedList(dir, ANNA, '2027-02-02'), true);
  assert.deepEqual((await readDeletedList(dir)).map((item) => item.date), ['2027-01-31', '2027-02-01', '2027-02-02']);
});

test('files are only ever fetched with GET, with the key in a header', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => { calls.push({ url, ...options }); return calls.length < 3 ? new Response('busy', { status: 503 }) : new Response('audio'); };
  const text = await readStoredFile(liveTarget('aws-0-eu-west-1.pooler.supabase.com'), 'sb_secret_test', { bucket: 'speaking-recordings', path: 'a b/c?.webm' }, (r) => r.text(), { fetchImpl, wait: 0 });
  assert.equal(text, 'audio');
  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.equal(call.method, 'GET');
    assert.equal(call.body, undefined);
    assert.equal(call.redirect, 'error'); // the key never follows a redirect
    assert.doesNotMatch(call.url, /sb_secret/);
    assert.match(call.url, /\/a%20b\/c%3F\.webm$/);
  }
  const source = ['live-read', 'make-backup', 'inspect'].map((name) => readFileSync(path.join(TOOLS, `lib/${name}.mjs`), 'utf8')).join('\n');
  assert.doesNotMatch(source, /createClient|method: '(?!GET)|\.(upload|remove|insert|upsert|delete|update)\(\{?'/);
});

test('the live target is fixed, encrypted and checked, and other PG settings are dropped', () => {
  const target = liveTarget('aws-0-eu-west-1.pooler.supabase.com');
  assert.equal(target.db.user, `postgres.${LIVE_PROJECT_REF}`);
  for (const bad of ['evil.com', 'x.pooler.supabase.com.evil.com', 'postgresql://u:p@aws-0.pooler.supabase.com', 'a b.pooler.supabase.com', '']) assert.throws(() => liveTarget(bad), /not a session pooler host/);
  const env = programEnv(target.db, 'pw', { PATH: '/bin', PGOPTIONS: '-c x', PGSERVICE: 'other', PGHOSTADDR: '1.2.3.4', GROQ_API_KEY: 'x' });
  assert.equal(env.PGSSLMODE, 'verify-full');
  assert.match(env.PGSSLROOTCERT, /supabase-prod-ca-2021\.crt$/);
  for (const name of ['PGOPTIONS', 'PGSERVICE', 'PGHOSTADDR', 'GROQ_API_KEY']) assert.equal(env[name], undefined);
});

test("only a new-style temporary key is accepted, so the app's old key is not used by mistake", () => {
  assertBackupKey('sb_secret_abcdefghijklmnopqrstuvwxyz');
  assert.throws(() => assertBackupKey('eyJhbGciOi.eyJyb2xlIjoi.abc'), /old service_role/);
  assert.throws(() => assertBackupKey('sb_publishable_abcdefghijklmnopqrstuvwxyz'), /not a secret key/);
});

test('a local restore refuses the live project and every other online project', async () => {
  assertLocalTarget(LOCAL);
  assert.ok(Object.isFrozen(LOCAL) && Object.isFrozen(LOCAL.db));
  const live = liveTarget('aws-0-eu-west-1.pooler.supabase.com');
  for (const target of [live, { ...LOCAL, api: live.api }, { ...LOCAL, db: live.db }, { ...LOCAL, db: { ...LOCAL.db, user: `postgres.${LIVE_PROJECT_REF}` } }]) {
    assert.throws(() => assertLocalTarget(target), /LIVE project/);
    await assert.rejects(restoreBackup({ folder: '/none', passphrase: WORDS, psql: 'psql', key: 'x', progress: quiet, target }), /LIVE project/);
  }
  for (const target of [{ ...LOCAL, api: 'https://other.supabase.co' }, { ...LOCAL, api: 'http://127.0.0.1:54321@evil.com' }, { ...LOCAL, db: { ...LOCAL.db, host: '10.0.0.1' } }, { ...LOCAL, db: { ...LOCAL.db, port: 5432 } }]) {
    assert.throws(() => assertLocalTarget(target), /only on the Supabase test setup/);
  }
  assertKey(LOCAL, jwt({ role: 'service_role', iss: 'supabase-demo' }));
  assert.throws(() => assertKey(LOCAL, jwt({ ref: LIVE_PROJECT_REF })), /LIVE project/);
  assert.throws(() => assertKey(LOCAL, jwt({ ref: NEW })), /online project/);
  const env = { ...process.env }; delete env.CI; delete env.GITHUB_ACTIONS;
  const run = spawnSync(process.execPath, [path.join(TOOLS, 'restore-local.mjs'), '--url', `https://${LIVE_PROJECT_REF}.supabase.co`], { env, encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /not allowed/);
});

test('the live project cannot be chosen: not by ID, address, host, user or key', async (t) => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url) => { requests.push(String(url)); return new Response('no', { status: 401 }); });
  const live = LIVE_PROJECT_REF;
  for (const typed of [live, ` ${live}\n`, live.toUpperCase(), `https://${live}.supabase.co`, `https://supabase.com/dashboard/project/${live}`, `db.${live}.supabase.co`, `postgres.${live}`]) {
    assert.throws(() => newProjectId(typed), /LIVE project/, typed);
    assert.throws(() => onlineTarget(typed, HOST), /LIVE project/, typed);
    assert.throws(() => onlineTarget(NEW, typed), /LIVE project/, typed);
  }
  for (const typed of ['', 'abc', `${NEW}x`, `https://${NEW}.supabase.co`, '\u0435bzmkhrssgnzmixfsuso']) assert.throws(() => newProjectId(typed), /not a project ID/, typed);
  for (const typed of ['', 'evil.com', `${HOST}.evil.com`, `db.${NEW}.supabase.co`, `postgresql://postgres.${NEW}:x@${HOST}:5432/postgres`]) assert.throws(() => onlineTarget(NEW, typed), /not a session pooler host/, typed);
  for (const host of [HOST, HOST.replace('aws-0', 'aws-1')]) assert.equal(onlineTarget(NEW, host).db.host, host);

  const target = onlineTarget(` ${NEW.toUpperCase()} `, HOST);
  assert.equal(target.api, `https://${NEW}.supabase.co`);
  assert.deepEqual({ ...target.db }, { host: HOST, port: 5432, user: `postgres.${NEW}`, tls: true });
  assert.ok(Object.isFrozen(target) && Object.isFrozen(target.db));
  assert.throws(() => assertKey(target, jwt({ ref: live })), /LIVE project/);
  for (const key of ['', jwt({ ref: NEW }), 'sb_publishable_abcdefghijklmnopqrstuvwxyz']) assert.throws(() => assertKey(target, key), /not a secret key/);

  // A changed target is refused at every step that could write, with no request sent.
  const key = 'sb_secret_abcdefghijklmnopqrstuvwxyz';
  const changed = [
    [{ ...target, api: `https://${live}.supabase.co` }, /LIVE project/], [{ ...target, db: { ...target.db, user: `postgres.${live}` } }, /LIVE project/],
    [{ ...target, api: 'https://bcdefghijklmnopqrstu.supabase.co' }, /do not belong together/], [{ ...target, db: { ...target.db, user: 'postgres' } }, /do not belong together/],
    [{ ...target, db: { ...target.db, tls: false } }, /do not belong together/], [{ ...target, kind: 'other' }, /only on the Supabase test setup/],
  ];
  for (const [bad, reason] of changed) {
    assert.throws(() => assertTarget(bad), reason);
    await assert.rejects(assertEmpty(bad), reason);
    await assert.rejects(assertNewProject(bad, key), reason);
    await assert.rejects(restoreBackup({ folder: '/none', passphrase: WORDS, psql: 'psql', key, progress: quiet, target: bad }), reason);
    await assert.rejects(deleteAgain({ people: [{ userId: ANNA }], key, progress: quiet, target: bad }), reason);
  }
  assert.deepEqual(requests, []);

  // A new secret key does not name its project. A key of the live project goes
  // only to the NEW project, which refuses it before anything is written.
  await assert.rejects(assertNewProject(target, key), new RegExp(`does not belong to the new project ${NEW} \\(401\\)`));
  assert.deepEqual(requests, [`https://${NEW}.supabase.co/storage/v1/bucket`]);
});

test('a project with files is never written to, and its answer is not trusted blindly', async (t) => {
  const target = onlineTarget(NEW, HOST);
  let answer;
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(answer)));
  answer = [{ id: 'speaking-recordings' }];
  await assert.rejects(assertNewProject(target, 'sb_secret_abcdefghijklmnopqrstuvwxyz'), /NOT EMPTY/);
  answer = { message: 'hello' };
  await assert.rejects(assertNewProject(target, 'sb_secret_abcdefghijklmnopqrstuvwxyz'), /does not belong/);
  // The transaction that writes checks again, before its first change.
  const source = readFileSync(path.join(TOOLS, 'lib/restore.mjs'), 'utf8');
  assert.match(source, /const SAFE_START = `\nbegin;\nset local statement_timeout = 0;\ndo \$\$ begin if \$\{USED\} <> 0 then raise exception/);
});

test('a real backup and practice never mix, and a backup never goes back into its own project', () => {
  const target = onlineTarget(NEW, HOST);
  assertRightBackup(target, { project: LIVE_PROJECT_REF });
  assertRightBackup(target, { project: 'local-practice' }, { practice: true });
  assertRightBackup(LOCAL, { project: LIVE_PROJECT_REF });
  assert.throws(() => assertRightBackup(target, { project: LIVE_PROJECT_REF }, { practice: true }), /REAL backup/);
  assert.throws(() => assertRightBackup(target, { project: 'local-practice' }), /only a practice backup/);
  // This lock does not need the live ID in this repo to be up to date.
  assert.throws(() => assertRightBackup(target, { project: NEW }), /came from that project/);
});

test('without YES, deleted data that came back means NOT COMPLETE', async () => {
  const target = onlineTarget(NEW, HOST);
  const common = { progress: quiet, key: 'sb_secret_abcdefghijklmnopqrstuvwxyz', target };
  await finishDeletions({ ...common, ask: answers(), people: [] });
  await assert.rejects(finishDeletions({ ...common, ask: answers('no'), people: [{ userId: ANNA, accountToo: false }] }), new RegExp(`NOT COMPLETE.*BACK in the new project ${NEW}`));
});

test('the help page says first: do not hurry, and lists every file with the live address', () => {
  const page = readFileSync(path.join(REPO, 'docs/RESTORE_ONLINE.md'), 'utf8');
  assert.match(page, /cd \/d "%USERPROFILE%\\fluency-app-main"/);
  assert.match(page, /`aws-0` or `aws-1`/);
  assert.match(page, /^# .+\n\n\*\*Don't hurry\. Make a new backup first, if you can\.\*\*\n/);
  const found = spawnSync('git', ['grep', '-lF', LIVE_PROJECT_REF, '--', '.', ':!docs', ':!tests', ':!*.md', ':!supabase-b1-b2/migrations'], { cwd: REPO, encoding: 'utf8' });
  assert.equal(found.status, 0, found.stderr);
  for (const file of found.stdout.trim().split('\n')) assert.ok(page.includes(`\`${file}\``), `docs/RESTORE_ONLINE.md does not name ${file}`);
});

test('the structure is adapted only where Supabase needs it', () => {
  const sql = ['CREATE SCHEMA "public";', 'ALTER DEFAULT PRIVILEGES FOR ROLE "supabase_admin" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";', 'ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";', 'REVOKE ALL ON TABLE "public"."profiles" FROM "anon";'].join('\n');
  assert.deepEqual(adaptStructure(sql).split('\n'), ['CREATE SCHEMA IF NOT EXISTS "public";', '', ...sql.split('\n').slice(2)]);
});

test('the deleted list holds only a user ID and a date', async (t) => {
  const dir = temporary(t);
  assert.equal(await addToDeletedList(dir, ` ${ANNA.toUpperCase()} `, '2027-01-31'), true);
  assert.equal(await addToDeletedList(dir, ANNA, '2027-01-31'), false);
  assert.equal(readFileSync(path.join(dir, DELETED_LIST), 'utf8'), `${ANNA},2027-01-31\n`);
  await assert.rejects(addToDeletedList(dir, 'anna@example.invalid', '2027-01-31'), /Never write a name or an email/);
  for (const date of ['31/01/2027', '2027-02-30', '']) await assert.rejects(addToDeletedList(dir, BEN, date), /Write the date/);
  writeFileSync(path.join(dir, DELETED_LIST), `${ANNA},2027-01-31,Anna\n`);
  await assert.rejects(readDeletedList(dir), /Line 1/);
});

test('after a restore, everyone who deleted later is found, from both lists', () => {
  const old = { createdAt: '2027-01-10T12:00:00.000Z', accounts: [ANNA, BEN], deletions: [{ userId: ANNA, completedAt: '2027-01-01T00:00:00.000Z' }] };
  const same = { ...old, createdAt: '2027-01-20T12:00:00.000Z' };
  assert.deepEqual(deletedSince({ old, newest: same, list: [] }), []); // that deletion is already in the old backup
  const again = { ...same, deletions: [{ userId: ANNA, completedAt: '2027-01-15T00:00:00.000Z' }] };
  assert.deepEqual(deletedSince({ old, newest: again, list: [] }), [{ userId: ANNA, accountToo: false }]);
  assert.deepEqual(deletedSince({ old, newest: { ...same, accounts: [ANNA] }, list: [] }), [{ userId: BEN, accountToo: true }]);
  assert.deepEqual(deletedSince({ old, newest: null, list: [{ userId: BEN, date: '2027-01-10' }, { userId: ANNA, date: '2027-01-02' }] }), [{ userId: BEN, accountToo: false }]);
});

test('only sessions, codes, logs and version lists are left out without a warning', () => {
  for (const name of ['"auth"."sessions"', '"auth"."refresh_tokens"', '"auth"."audit_log_entries"', '"storage"."migrations"', '"realtime"."messages"']) assert.match(name, NOT_NEEDED);
  for (const name of ['"vault"."secrets"', '"cron"."job"', '"auth"."sso_providers"', '"auth"."oauth_clients"', '"public"."sessions"']) assert.doesNotMatch(name, NOT_NEEDED);
});
