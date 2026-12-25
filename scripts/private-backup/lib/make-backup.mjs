import { rm, statfs, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { createGzip } from 'node:zlib';
import { checkBackup } from './check-backup.mjs';
import { BackupProblem, megabytes } from './common.mjs';
import { inspectDatabase } from './inspect.mjs';
import { checkStorageKey, openReadOnly, readStoredFile, startDump } from './live-read.mjs';
import { finishBackupFolder, startBackupFolder } from './places.mjs';
import { deriveKey, newBackupSalt, sealToFile } from './seal.mjs';

export const storedName = (index) => `files/${String(index + 1).padStart(6, '0')}.enc`;

/** Read the project, write one encrypted backup, then open and check all of it. */
export async function makeBackup({ target, folder, password, storageKey, passphrase, pgDump, progress, fetchImpl = fetch, now = new Date() }) {
  progress.say('\nStep 1 of 5: checking the password and the key');
  await checkStorageKey(target, storageKey, fetchImpl);
  const database = await openReadOnly(target, password);
  let place = null;
  try {
    progress.say('  Both work. The database is open for reading only.');
    progress.say('Step 2 of 5: counting the rows and files');
    const [{ snapshot }] = await database.read('select pg_catalog.pg_export_snapshot() as snapshot');
    const found = await inspectDatabase(database.read, (name) => progress.tick(name.replaceAll('"', '')));
    const rows = found.tables.reduce((sum, table) => sum + table.rows, 0);
    const fileBytes = found.files.reduce((sum, file) => sum + (file.size ?? 0), 0);
    progress.tick(`${found.tables.length} tables, ${rows} rows, ${found.accounts.length} login accounts, ${found.files.length} files (${megabytes(fileBytes)})`, { force: true });

    place = await startBackupFolder(folder, now);
    const disk = await statfs(place.working);
    const [{ size }] = await database.read('select pg_catalog.pg_database_size(pg_catalog.current_database())::float8 as size');
    if (disk.bavail * disk.bsize < fileBytes + size + 100 * 1048576) throw new BackupProblem('There is not enough free space on this disk.');
    const salt = newBackupSalt();
    const key = await deriveKey(passphrase, salt);
    const seal = (source, name, options = {}) => sealToFile(source, { file: path.join(place.working, name), key, salt, name, ...options });

    progress.say('Step 3 of 5: saving the database');
    const parts = {};
    const dump = async (name, args) => {
      const run = startDump(pgDump, target, password, snapshot, args);
      const saved = await seal(run.child.stdout, `${name}.sql.gz.enc`, { before: [createGzip()], onBytes: (bytes) => progress.tick(`${name}: ${megabytes(bytes)}`) });
      await run.done; // a dump that broke off is never accepted
      parts[name] = saved;
      progress.tick(`${name}: ${megabytes(saved.bytes)}`, { force: true });
    };
    await dump('structure', ['--schema-only', ...found.schemas.map((name) => `--schema=${name}`)]);
    await dump('rows', ['--data-only', ...found.schemas.map((name) => `--table=${name}.*`), ...found.tables
      .filter((table) => /^"(auth|storage)"/.test(table.name)).map((table) => `--table=${table.name}`)]);
    await database.close();

    progress.say('Step 4 of 5: saving the recordings and other files');
    const files = [];
    let done = 0;
    for (const [index, file] of found.files.entries()) {
      const name = storedName(index);
      let attempt = 0;
      const saved = await readStoredFile(target, storageKey, file, async (response) => {
        // Each try needs its own new file: an old one is never overwritten.
        if (attempt++) await rm(path.join(place.working, name), { force: true });
        return { ...await seal(Readable.fromWeb(response.body), name, { onBytes: (bytes) => progress.tick(`file ${index + 1} of ${found.files.length}, ${megabytes(done + bytes)} of ${megabytes(fileBytes)}`) }), type: response.headers.get('content-type') };
      }, { fetchImpl }).catch((error) => {
        throw error instanceof BackupProblem ? new BackupProblem(`File ${index + 1} of ${found.files.length} (${file.bucket}) ${error.message}. If a learner deleted it a moment ago, just start again.`) : error;
      });
      if (file.size !== null && saved.bytes !== file.size) throw new BackupProblem(`File ${index + 1} of ${found.files.length} (${file.bucket}) has the wrong size. Please start again.`);
      done += saved.bytes;
      files.push({ bucket: file.bucket, path: file.path, stored: name, ...saved });
    }
    progress.tick(`${files.length} files, ${megabytes(done)}`, { force: true });

    // The list is written last. Without it, the check always fails.
    const list = {
      format: 1, complete: true, createdAt: now.toISOString(), project: target.ref, schemas: found.schemas,
      tables: found.tables, notSaved: found.notSaved, accounts: found.accounts, deletions: found.deletions,
      extras: found.extras, rules: found.rules, parts, files,
    };
    await seal(Readable.from([Buffer.from(JSON.stringify(list))]), 'list.enc');

    progress.say('Step 5 of 5: opening the new backup to check it');
    const result = await checkBackup({ folder: place.working, passphrase, progress, unfinishedIsFine: true });
    return { folder: await finishBackupFolder(place), ...result };
  } catch (error) {
    if (place) {
      await writeFile(path.join(place.working, 'NOT-COMPLETE.txt'), 'This backup stopped before the end. Do not use it. You can delete this folder.\n').catch(() => {});
      progress.say('\nThis backup is NOT COMPLETE. Do not use it. You can delete the folder with NOT-COMPLETE in its name.');
    }
    throw error;
  } finally { await database.close(); }
}
