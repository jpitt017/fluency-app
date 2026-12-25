#!/usr/bin/env node
// Restore a backup into a NEW, EMPTY online project. See docs/RESTORE_ONLINE.md.
import path from 'node:path';
import { terminalAsk } from './lib/ask.mjs';
import { BackupProblem, LIVE_PROJECT_REF, makeProgress, readOptions, refuseOnlineRunner, runTool } from './lib/common.mjs';
import { assertPrivateFolder, defaultFolder } from './lib/places.mjs';
import { findProgram } from './lib/programs.mjs';
import { askForBackup, finishDeletions } from './lib/restore-ask.mjs';
import { assertKey, newProjectId, onlineTarget } from './lib/restore-target.mjs';
import { assertNewProject, restoreBackup } from './lib/restore.mjs';

await runTool(async () => {
  const options = readOptions(process.argv.slice(2), { flags: ['practice'], values: ['folder'] });
  refuseOnlineRunner();
  const ask = terminalAsk();
  const progress = makeProgress();
  const folder = assertPrivateFolder(options.folder ?? defaultFolder());
  const psql = findProgram('psql');
  const practice = Boolean(options.practice);
  progress.say(practice ? 'PRACTICE with invented learners, in a new online project.' : 'RESTORE into a new online project.');
  progress.say(`Do not hurry. This tool cannot write to the live project (${LIVE_PROJECT_REF}),`);
  progress.say('and it stops if the new project is not empty.\n');

  const id = newProjectId(await ask.text('Project ID of the NEW project (Settings, General)'));
  const place = onlineTarget(id, await ask.text('Session pooler host of the NEW project (from Connect)'));
  const { backup, passphrase, people } = await askForBackup({ ask, progress, folder, target: place, practice });
  const password = await ask.hidden('Database password of the NEW project');
  if (!password) throw new BackupProblem('You did not type a password.');
  const target = Object.freeze({ ...place, password });
  const key = (await ask.hidden('Temporary key of the NEW project (restore_temp)')).trim();
  assertKey(target, key);
  await assertNewProject(target, key);

  progress.say('\nThe password and the key work, and the project is empty.');
  progress.say(`  From this backup: ${path.basename(backup)}`);
  progress.say(`  Into NEW project: ${id}`);
  if ((await ask.text('Type the ID of the new project again to start')).toLowerCase() !== id) throw new BackupProblem('This is not the same ID, so nothing was done.');

  const stop = () => { progress.say(`\nYou stopped the tool. This restore is NOT COMPLETE. ${target.again}`); process.exit(1); };
  process.on('SIGINT', stop);
  await restoreBackup({ folder: backup, passphrase, psql, key, progress, target });
  await finishDeletions({ ask, progress, people, key, target });

  progress.say(`\nCOMPLETE. The data and files are in the new project ${id}.`);
  progress.say('Now delete the key restore_temp in the NEW project.');
  if (practice) progress.say(`This was practice. In Supabase, delete the project ${id}. Read its ID twice first.`);
  else {
    progress.say('Learners still use the old project. Go on with step 4 of docs/RESTORE_ONLINE.md.');
    progress.say(`The new address for Vercel is: ${target.api}`);
  }
});
