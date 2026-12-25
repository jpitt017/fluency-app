#!/usr/bin/env node
// Restore a backup, ONLY into the Supabase test setup on this computer.
import path from 'node:path';
import { confirmYes, normalPassphrase, terminalAsk } from './lib/ask.mjs';
import { openBackup } from './lib/check-backup.mjs';
import { BackupProblem, makeProgress, readOptions, refuseOnlineRunner, runTool } from './lib/common.mjs';
import { deletedSince, readDeletedList } from './lib/deleted-list.mjs';
import { assertPrivateFolder, chooseBackup, defaultFolder, listBackups } from './lib/places.mjs';
import { findProgram } from './lib/programs.mjs';
import { assertEmpty, assertLocalKey, deleteAgain, LOCAL, restoreLocal } from './lib/restore-local.mjs';

await runTool(async () => {
  const options = readOptions(process.argv.slice(2), { values: ['folder'] });
  refuseOnlineRunner();
  const ask = terminalAsk();
  const progress = makeProgress();
  const folder = assertPrivateFolder(options.folder ?? defaultFolder());
  const psql = findProgram('psql');
  progress.say('PRACTICE RESTORE. This writes only to the test setup on this computer (127.0.0.1). It cannot write to the live app.\n');
  await assertEmpty(LOCAL);
  const list = await readDeletedList(folder);
  const backup = await chooseBackup(ask, progress.say, folder);
  const passphrase = normalPassphrase(await ask.hidden('Passphrase of this backup'));
  const { list: old } = await openBackup(backup, passphrase);

  // The newest backup knows who deleted their data after the old one was made.
  const newestName = (await listBackups(folder)).finished[0];
  let newest = old;
  if (newestName !== path.basename(backup)) {
    progress.say('Your newest backup shows who deleted their data later.');
    newest = (await openBackup(path.join(folder, newestName), normalPassphrase(await ask.hidden('Passphrase of your NEWEST backup')))).list;
  }
  const localKey = (await ask.hidden('LOCAL secret key (from "supabase status")')).trim();
  assertLocalKey(localKey);
  await confirmYes(ask, `Restore ${path.basename(backup)} into the test setup on this computer?`);
  await restoreLocal({ folder: backup, passphrase, psql, localKey, progress });

  const people = deletedSince({ old, newest, list });
  if (people.length) {
    progress.say(`\n${people.length} learner(s) deleted their data after this backup. The restore brought it back:`);
    for (const person of people) progress.say(`  ${person.userId}${person.accountToo ? ' (the login account was removed too)' : ''}`);
    if (await ask.text('Delete it again now? Type YES') !== 'YES') throw new BackupProblem('The deleted data is BACK in this copy. Nobody may use it. Clear it with "supabase stop --no-backup".');
    await deleteAgain({ people, localKey, progress });
  } else progress.say('\nNobody on your lists deleted their data after this backup.');
  progress.say('\nCOMPLETE. The app data is in the test setup on this computer.');
  progress.say('It is a real copy. When you finish, clear it with: supabase stop --no-backup');
});
