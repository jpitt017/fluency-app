#!/usr/bin/env node
// Restore a backup, ONLY into the Supabase test setup on this computer.
import path from 'node:path';
import { confirmYes, terminalAsk } from './lib/ask.mjs';
import { makeProgress, readOptions, refuseOnlineRunner, runTool } from './lib/common.mjs';
import { assertPrivateFolder, defaultFolder } from './lib/places.mjs';
import { findProgram } from './lib/programs.mjs';
import { askForBackup, finishDeletions } from './lib/restore-ask.mjs';
import { assertKey, LOCAL } from './lib/restore-target.mjs';
import { assertEmpty, restoreBackup } from './lib/restore.mjs';

await runTool(async () => {
  const options = readOptions(process.argv.slice(2), { values: ['folder'] });
  refuseOnlineRunner();
  const ask = terminalAsk();
  const progress = makeProgress();
  const folder = assertPrivateFolder(options.folder ?? defaultFolder());
  const psql = findProgram('psql');
  progress.say('PRACTICE RESTORE. This writes only to the test setup on this computer (127.0.0.1). It cannot write to the live app.\n');
  await assertEmpty(LOCAL);
  const { backup, passphrase, people } = await askForBackup({ ask, progress, folder, target: LOCAL });
  const key = (await ask.hidden('LOCAL secret key (from "supabase status")')).trim();
  assertKey(LOCAL, key);
  await confirmYes(ask, `Restore ${path.basename(backup)} into the test setup on this computer?`);
  await restoreBackup({ folder: backup, passphrase, psql, key, progress });
  await finishDeletions({ ask, progress, people, key, target: LOCAL });
  progress.say('\nCOMPLETE. The app data is in the test setup on this computer.');
  progress.say('It is a real copy. When you finish, clear it with: supabase stop --no-backup');
});
