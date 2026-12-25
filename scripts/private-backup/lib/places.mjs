import { existsSync, realpathSync } from 'node:fs';
import { mkdir, readdir, rename } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BackupProblem } from './common.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const UNFINISHED = 'NOT-COMPLETE_';
const FINISHED = 'backup_';
const FINISHED_NAME = /^backup_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/;
const SYNCED = /^(onedrive|dropbox|google ?drive|my drive|icloud ?drive|icloud|mobile documents|box|box sync|mega|megasync)( .*)?$/i;

export const defaultFolder = () => path.join(os.homedir(), 'FluencyBackups');

/** The real place of a folder, even if part of it does not exist yet. */
function realPlace(folder) {
  let existing = path.resolve(folder);
  const missing = [];
  while (!existsSync(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) throw new BackupProblem('This drive or folder does not exist.');
    missing.unshift(path.basename(existing));
    existing = parent;
  }
  return path.join(realpathSync.native(existing), ...missing);
}

/** Stop if the folder is in a git repo, or in a folder that is copied online. */
export function assertPrivateFolder(folder, { env = process.env } = {}) {
  if (/^[\\/]{2}/.test(folder)) throw new BackupProblem('Choose a folder on this computer or a USB drive, not a network folder.');
  const place = realPlace(folder);
  const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
  const online = [env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial].filter(Boolean).map((item) => path.resolve(item));
  for (let here = place; ; here = path.dirname(here)) {
    if (existsSync(path.join(here, '.git')) || same(here, realpathSync.native(REPO))) {
      throw new BackupProblem('This folder is inside a git repo. The repo is public, so a backup must never be there. Choose another folder.');
    }
    if (SYNCED.test(path.basename(here)) || online.some((item) => same(here, item))) {
      throw new BackupProblem('This folder is copied to an online service (such as OneDrive). Choose another folder.');
    }
    if (path.dirname(here) === here) break;
  }
  return place;
}

/** A new backup starts as NOT-COMPLETE and gets its real name only at the end. */
export async function startBackupFolder(folder, now = new Date()) {
  const stamp = now.toISOString().slice(0, 19).replace('T', '_').replaceAll(':', '-');
  const working = path.join(folder, `${UNFINISHED}${stamp}`);
  await mkdir(folder, { recursive: true });
  await mkdir(working);
  await mkdir(path.join(working, 'files'));
  return { working, finished: path.join(folder, `${FINISHED}${stamp}`) };
}

export async function finishBackupFolder({ working, finished }) {
  // A virus scanner on Windows can hold a new file for a moment.
  for (let attempt = 1; ; attempt += 1) {
    try { await rename(working, finished); return finished; } catch (error) {
      if (attempt === 10) throw new BackupProblem(`The backup is saved, but its folder could not be renamed (${error.code}). Treat it as NOT COMPLETE and make a new one.`);
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

export const isFinishedName = (folder) => FINISHED_NAME.test(path.basename(folder));

/** Newest first. */
export async function listBackups(folder) {
  if (!existsSync(folder)) return { finished: [], unfinished: [] };
  const names = (await readdir(folder)).sort().reverse();
  return { finished: names.filter((name) => FINISHED_NAME.test(name)), unfinished: names.filter((name) => name.startsWith(UNFINISHED)) };
}

export async function chooseBackup(ask, say, folder) {
  const { finished, unfinished } = await listBackups(folder);
  if (unfinished.length) say(`NOT COMPLETE, do not use: ${unfinished.join(', ')}`);
  if (!finished.length) throw new BackupProblem(`There is no complete backup in ${folder}`);
  finished.forEach((name, index) => say(`  ${index + 1}. ${name}${index === 0 ? '  (newest)' : ''}`));
  const answer = await ask.text('Which number? (Enter = 1)');
  const chosen = finished[answer === '' ? 0 : /^\d+$/.test(answer) ? Number(answer) - 1 : -1];
  if (!chosen) throw new BackupProblem('That number is not in the list.');
  return path.join(folder, chosen);
}
