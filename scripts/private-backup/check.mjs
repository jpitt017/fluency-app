#!/usr/bin/env node
// Open, decrypt and check a backup. It needs no internet. See docs/PRIVATE_BACKUP.md.
import { normalPassphrase, terminalAsk } from './lib/ask.mjs';
import { checkBackup, printList } from './lib/check-backup.mjs';
import { makeProgress, readOptions, refuseOnlineRunner, runTool } from './lib/common.mjs';
import { assertPrivateFolder, chooseBackup, defaultFolder } from './lib/places.mjs';

await runTool(async () => {
  const options = readOptions(process.argv.slice(2), { flags: ['list'], values: ['folder'] });
  refuseOnlineRunner();
  const ask = terminalAsk();
  const progress = makeProgress();
  const backup = await chooseBackup(ask, progress.say, assertPrivateFolder(options.folder ?? defaultFolder()));
  const passphrase = normalPassphrase(await ask.hidden('Passphrase of this backup'));
  progress.say('Opening every file in the backup...');
  const { list } = await checkBackup({ folder: backup, passphrase, progress });
  printList(list, progress.say, { everything: options.list });
  progress.say(`\nCOMPLETE. This backup was made on ${list.createdAt.slice(0, 16).replace('T', ' ')} (UTC) from ${list.project}.`);
});
