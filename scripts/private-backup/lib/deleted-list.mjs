import { existsSync } from 'node:fs';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { BackupProblem } from './common.mjs';

/** The owner's private list: a user ID and a date on each line. Nothing else. */
export const DELETED_LIST = 'deleted-learners.txt';
const USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function deletedEntry(userId, date) {
  const id = String(userId).trim().toLowerCase();
  if (!USER_ID.test(id)) throw new BackupProblem('This is not a user ID. Copy the User UID from Supabase. Never write a name or an email here.');
  const day = new Date(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date) {
    throw new BackupProblem('Write the date like this: 2027-01-31');
  }
  return { userId: id, date };
}

export async function readDeletedList(folder) {
  const file = path.join(folder, DELETED_LIST);
  if (!existsSync(file)) return [];
  const lines = (await readFile(file, 'utf8')).split(/\r?\n/).filter((line) => line.trim());
  return lines.map((line, index) => {
    const parts = line.split(',');
    try { if (parts.length !== 2) throw new Error(); return deletedEntry(parts[0], parts[1].trim()); } catch {
      throw new BackupProblem(`Line ${index + 1} of ${DELETED_LIST} is not "user ID,date". Correct it first. The list must not hold names or emails.`);
    }
  });
}

export async function addToDeletedList(folder, userId, date) {
  const entry = deletedEntry(userId, date);
  const known = await readDeletedList(folder);
  if (known.some((item) => item.userId === entry.userId && item.date === entry.date)) return false;
  await mkdir(folder, { recursive: true });
  const file = path.join(folder, DELETED_LIST);
  // After an edit in Notepad, the last line may have no line ending.
  const joins = existsSync(file) && /[^\n]$/.test(await readFile(file, 'utf8'));
  await appendFile(file, `${joins ? '\n' : ''}${entry.userId},${entry.date}\n`, { mode: 0o600 });
  return true;
}

/**
 * Who asked for deletion after the old backup was made? A date has no time, so
 * the day of the backup and the day before (time zones) count as "after".
 * @returns {{ userId: string, accountToo: boolean }[]}
 */
export function deletedSince({ old, newest, list }) {
  const accounts = new Set(old.accounts);
  const known = new Map(old.deletions.map((item) => [item.userId, item.completedAt]));
  const again = new Map();
  for (const item of newest?.deletions ?? []) {
    if (accounts.has(item.userId) && Date.parse(item.completedAt) > Date.parse(known.get(item.userId) ?? 0)) again.set(item.userId, false);
  }
  const from = new Date(Date.parse(old.createdAt) - 86_400_000).toISOString().slice(0, 10);
  for (const item of list) if (accounts.has(item.userId) && item.date >= from) again.set(item.userId, false);
  if (newest) {
    const still = new Set(newest.accounts);
    for (const id of accounts) if (!still.has(id)) again.set(id, true);
  }
  return [...again].map(([userId, accountToo]) => ({ userId, accountToo })).sort((a, b) => a.userId.localeCompare(b.userId));
}
