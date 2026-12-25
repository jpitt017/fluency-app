#!/usr/bin/env node
// Make an encrypted backup. It only reads the project. See docs/PRIVATE_BACKUP.md.
import { askNewPassphrase, confirmYes, terminalAsk } from './lib/ask.mjs';
import { BackupProblem, makeProgress, readOptions, refuseOnlineRunner, runTool } from './lib/common.mjs';
import { printList } from './lib/check-backup.mjs';
import { assertBackupKey, liveTarget, practiceTarget } from './lib/live-read.mjs';
import { makeBackup } from './lib/make-backup.mjs';
import { assertPrivateFolder, defaultFolder } from './lib/places.mjs';
import { findProgram } from './lib/programs.mjs';

await runTool(async () => {
  const options = readOptions(process.argv.slice(2), { flags: ['practice'], values: ['folder'] });
  refuseOnlineRunner();
  const ask = terminalAsk();
  const progress = makeProgress();
  const folder = assertPrivateFolder(options.folder ?? defaultFolder());
  const pgDump = findProgram('pg_dump');

  progress.say('PRIVATE BACKUP. This tool only reads. It cannot change your app.\n');
  const target = options.practice ? practiceTarget() : liveTarget(await ask.text('Session pooler host (from Supabase, Connect)'));
  progress.say(`\n  It will read:  ${target.name}`);
  progress.say(`  Project ID:    ${target.ref}`);
  progress.say(`  Database host: ${target.db.host}`);
  progress.say(`  It will save:  ${folder}\n`);
  await confirmYes(ask, 'Is this right?');

  const password = await ask.hidden('Database password');
  if (!password) throw new BackupProblem('You did not type a password.');
  const storageKey = (await ask.hidden('Temporary key (backup_temp)')).trim();
  assertBackupKey(storageKey);
  const passphrase = await askNewPassphrase(ask, progress.say);

  const stop = () => { progress.say('\nYou stopped the tool. This backup is NOT COMPLETE. Do not use it.'); process.exit(1); };
  process.on('SIGINT', stop);
  const result = await makeBackup({ target, folder, password, storageKey, passphrase, pgDump, progress });
  printList(result.list, progress.say);
  progress.say(`\nCOMPLETE. The backup is in:\n  ${result.folder}`);
  progress.say('\nNow do two things:');
  progress.say('  1. Delete the key backup_temp in Supabase (only that key).');
  progress.say('  2. Check that the passphrase is in your password manager.');
});
