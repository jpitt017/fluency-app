import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { Writable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { BackupProblem, megabytes } from './common.mjs';
import { isFinishedName } from './places.mjs';
import { deriveKey, meter, openFromFile, readBackupSalt } from './seal.mjs';

const nothing = () => new Writable({ write(_data, _encoding, done) { done(); } });

/** Counts the rows that are really in the saved data, table by table. */
export function rowCounter() {
  const counts = new Map();
  let table = null;
  let carry = [];
  const line = (bytes) => {
    if (table !== null) {
      if (bytes.length === 2 && bytes[0] === 0x5c && bytes[1] === 0x2e) table = null; // \.
      else counts.set(table, counts.get(table) + 1);
      return;
    }
    if (bytes.length > 5 && bytes.subarray(0, 5).toString() === 'COPY ') {
      const match = /^COPY ("[^"]+"\."[^"]+") (?:\(.*\) )?FROM stdin;$/.exec(bytes.toString('utf8'));
      if (match) { table = match[1]; counts.set(table, 0); }
    }
  };
  const stream = new Writable({
    write(data, _encoding, done) {
      let from = 0;
      for (let end = data.indexOf(10); end !== -1; end = data.indexOf(10, from)) {
        const part = data.subarray(from, end);
        line(carry.length ? Buffer.concat([...carry, part]) : part);
        carry = [];
        from = end + 1;
      }
      if (from < data.length) carry.push(Buffer.from(data.subarray(from)));
      done();
    },
  });
  stream.counts = () => { if (table !== null) throw new BackupProblem('The saved rows stop in the middle of a table.'); return counts; };
  return stream;
}

export async function openBackup(folder, passphrase) {
  const file = path.join(folder, 'list.enc');
  if (!existsSync(file)) throw new BackupProblem('NOT COMPLETE: this backup has no list of its contents. Do not use it.');
  const salt = await readBackupSalt(file);
  const key = await deriveKey(passphrase, salt);
  const parts = [];
  await openFromFile({ file, key, salt, name: 'list.enc', sinks: [new Writable({ write(data, _encoding, done) { parts.push(data); done(); } })] });
  const list = JSON.parse(Buffer.concat(parts).toString('utf8'));
  if (list.format !== 1 || list.complete !== true) throw new BackupProblem('NOT COMPLETE: this backup did not finish. Do not use it.');
  const open = (name, sinks) => openFromFile({ file: path.join(folder, name), key, salt, name, after: name.endsWith('.sql.gz.enc') ? [createGunzip()] : [], sinks });
  return { list, open };
}

/** Decrypts every file, in memory, and compares it with the list inside. */
export async function checkBackup({ folder, passphrase, progress, unfinishedIsFine = false }) {
  if (!unfinishedIsFine && !isFinishedName(folder)) throw new BackupProblem('NOT COMPLETE: this backup stopped before the end. Do not use it.');
  const { list, open } = await openBackup(folder, passphrase);
  const wrong = [];
  const compare = async (name, expected, label, last = nothing()) => {
    const counted = meter();
    try { await open(name, [counted, last]); } catch (error) {
      wrong.push(error?.code === 'ENOENT' ? `${label} is missing` : `${label} cannot be opened`);
      return false;
    }
    const got = counted.result();
    if (got.bytes === expected.bytes && got.sha256 === expected.sha256) return true;
    wrong.push(`${label} is not the same as in the list`);
    return false;
  };

  await compare('structure.sql.gz.enc', list.parts.structure, 'the database structure');
  const counter = rowCounter();
  let rows = 0;
  if (await compare('rows.sql.gz.enc', list.parts.rows, 'the database rows', counter)) {
    const counts = counter.counts();
    for (const table of list.tables) {
      if (counts.get(table.name) !== table.rows) wrong.push(`table ${table.name.replaceAll('"', '')}: ${counts.get(table.name) ?? 'no'} rows, but the list says ${table.rows}`);
      rows += counts.get(table.name) ?? 0;
    }
    if (counts.size !== list.tables.length) wrong.push('the number of tables is different');
  }
  let bytes = 0;
  for (const [index, file] of list.files.entries()) {
    if (await compare(file.stored, file, `file ${index + 1}`)) bytes += file.bytes;
    progress.tick(`opened file ${index + 1} of ${list.files.length}`);
  }
  const expected = new Set(['list.enc', 'structure.sql.gz.enc', 'rows.sql.gz.enc', ...list.files.map((file) => file.stored)]);
  const present = [...(await readdir(folder)).filter((name) => name !== 'files'), ...(await readdir(path.join(folder, 'files'))).map((name) => `files/${name}`)];
  const extra = present.filter((name) => !expected.has(name));
  if (extra.length) wrong.push(`${extra.length} file(s) that do not belong here`);
  if (wrong.length) throw new BackupProblem(`NOT COMPLETE. Do not use this backup.\n - ${wrong.slice(0, 20).join('\n - ')}`);
  progress.tick(`${list.tables.length} tables, ${rows} rows, ${list.accounts.length} login accounts, ${list.files.length} files (${megabytes(bytes)}): all opened, all SHA-256 values are right`, { force: true });
  return { list, rows, bytes };
}

export function printList(list, say, { everything = false } = {}) {
  say('\nRows in each table:');
  for (const table of list.tables) if (table.rows || everything) say(`  ${String(table.rows).padStart(8)}  ${table.name.replaceAll('"', '')}`);
  const empty = list.tables.filter((table) => !table.rows).length;
  if (empty && !everything) say(`  (${empty} more tables are empty)`);
  say('\nFiles:');
  const buckets = new Map();
  for (const file of list.files) buckets.set(file.bucket, (buckets.get(file.bucket) ?? 0) + 1);
  for (const [bucket, count] of buckets) say(`  ${String(count).padStart(8)}  ${bucket}`);
  if (!list.files.length) say('         0  files');
  if (everything) {
    say('\nSHA-256 of each file:');
    for (const [name, part] of Object.entries(list.parts)) say(`  ${part.sha256}  ${name}.sql`);
    for (const file of list.files) say(`  ${file.sha256}  ${file.bucket}/${file.path}`);
  }
  if (list.notSaved.length) {
    say('\nPLEASE NOTE: these are in the project but NOT in the backup:');
    for (const item of list.notSaved) say(`  ${item.name.replaceAll('"', '')} (${item.rows ?? 'unknown'})`);
  }
}
