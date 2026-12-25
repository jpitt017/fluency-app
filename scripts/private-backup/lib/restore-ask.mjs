import path from 'node:path';
import { normalPassphrase } from './ask.mjs';
import { openBackup } from './check-backup.mjs';
import { BackupProblem } from './common.mjs';
import { deletedSince, readDeletedList } from './deleted-list.mjs';
import { chooseBackup, listBackups } from './places.mjs';
import { deleteAgain } from './restore.mjs';
import { assertRightBackup } from './restore-target.mjs';

/** Which backup, and who deleted their data after it was made? */
export async function askForBackup({ ask, progress, folder, target, practice }) {
  const list = await readDeletedList(folder);
  const backup = await chooseBackup(ask, progress.say, folder);
  const passphrase = normalPassphrase(await ask.hidden('Passphrase of this backup'));
  const { list: old } = await openBackup(backup, passphrase);
  assertRightBackup(target, old, { practice });

  // The newest backup knows who deleted their data after the old one was made.
  const newestName = (await listBackups(folder)).finished[0];
  let newest = old;
  if (newestName !== path.basename(backup)) {
    progress.say('Your newest backup shows who deleted their data later.');
    newest = (await openBackup(path.join(folder, newestName), normalPassphrase(await ask.hidden('Passphrase of your NEWEST backup')))).list;
    assertRightBackup(target, newest, { practice });
    if (newest.project !== old.project) throw new BackupProblem('These two backups come from different projects.');
  }
  return { backup, passphrase, people: deletedSince({ old, newest, list }) };
}

/** A restore brings deleted data back, so it is not finished until this is done. */
export async function finishDeletions({ ask, progress, people, key, target }) {
  if (!people.length) { progress.say('\nNobody on your lists deleted their data after this backup.'); return; }
  progress.say(`\n${people.length} learner(s) deleted their data after this backup. The restore brought it back:`);
  for (const person of people) progress.say(`  ${person.userId}${person.accountToo ? ' (the login account was removed too)' : ''}`);
  const back = `NOT COMPLETE. The deleted data is BACK in ${target.label}. ${target.again}`;
  if (await ask.text('Delete it again now? Type YES') !== 'YES') throw new BackupProblem(back);
  try { await deleteAgain({ people, key, progress, target }); } catch (error) {
    throw new BackupProblem(`${error.message}\n${back}`);
  }
}
