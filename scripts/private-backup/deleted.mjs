#!/usr/bin/env node
// Add a learner to your private "deleted" list: only a user ID and a date.
import { terminalAsk } from './lib/ask.mjs';
import { makeProgress, readOptions, refuseOnlineRunner, runTool } from './lib/common.mjs';
import { addToDeletedList, DELETED_LIST } from './lib/deleted-list.mjs';
import { assertPrivateFolder, defaultFolder } from './lib/places.mjs';

await runTool(async () => {
  const options = readOptions(process.argv.slice(2), { values: ['folder'] });
  refuseOnlineRunner();
  const ask = terminalAsk();
  const { say } = makeProgress();
  const folder = assertPrivateFolder(options.folder ?? defaultFolder());
  const userId = await ask.text('User UID (from Supabase, Authentication, Users)');
  const today = new Date().toISOString().slice(0, 10);
  const date = (await ask.text(`Date of deletion (Enter = ${today})`)) || today;
  say(await addToDeletedList(folder, userId, date) ? `Saved in ${DELETED_LIST}: only the ID and the date.` : 'This line is already in your list.');
});
