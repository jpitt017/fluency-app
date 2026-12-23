/**
 * Extra listening and reading outside the course (task 49 · 5.7).
 *
 * It is optional: nothing here is read by the rule that opens the next week.
 * The database (0109) keeps the same limits, and only the learner can read a
 * note. Before 0109 is live, `supported` is false and the page shows nothing.
 */
import { extraWordsMissing } from './extra-words.mjs';

export const EXTRA_INPUT_TARGET = 60;
export const EXTRA_INPUT_MINIMUM = 40;
export const EXTRA_INPUT_MAX_MINUTES = 180;
export const EXTRA_INPUT_MAX_NOTE = 200;
/** The database (0109) refuses an 11th entry on one day, Spanish time. */
export const EXTRA_INPUT_A_DAY = 10;
export const EXTRA_INPUT_DAY_FULL = `You've added ${EXTRA_INPUT_A_DAY} entries today, which is the limit. You can add more tomorrow.`;

/** The Monday of this week in Spain, as YYYY-MM-DD: the database's own week. */
export function madridWeekStart(now = new Date()) {
  const [year, month, day] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(now).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

/** From 40 minutes the card adds "Goal reached ✓". */
export const extraInputGoalReached = (minutes) => minutes >= EXTRA_INPUT_MINIMUM;

/** "20 minutes this week · Goal: 40–60" */
export function extraInputText(minutes) {
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} this week · Goal: ${EXTRA_INPUT_MINIMUM}–${EXTRA_INPUT_TARGET}`;
}

/** The entry to save, or null when the form is not filled in correctly. */
export function extraInputEntry(body) {
  const { id, skill, minutes, note = '' } = body ?? {};
  if (typeof id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return null;
  if (skill !== 'listening' && skill !== 'reading') return null;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > EXTRA_INPUT_MAX_MINUTES) return null;
  if (typeof note !== 'string') return null;
  const line = note.replace(/\s+/g, ' ').trim();
  if (Array.from(line).length > EXTRA_INPUT_MAX_NOTE) return null;
  return { id, skill, minutes, note: line };
}

/** This week's entries, newest first, read as the learner. */
export async function loadExtraInput(client, userId, now = new Date()) {
  const { data, error } = await client.from('extra_input_log').select('id, skill, minutes, note, logged_on')
    .eq('user_id', userId).gte('logged_on', madridWeekStart(now)).order('created_at', { ascending: false });
  if (error) {
    if (!extraWordsMissing(error)) console.error('[extra-input] could not read minutes:', error.message);
    return { supported: false, minutes: 0, entries: [] };
  }
  return { supported: true, minutes: data.reduce((total, entry) => total + entry.minutes, 0), entries: data };
}

/** Save one entry. A repeated tap sends the same id, so it is saved once. */
export async function saveExtraInput(client, entry) {
  const { error } = await client.from('extra_input_log').insert(entry);
  if (!error || error.code === '23505') return { ok: true, supported: true };
  if (extraWordsMissing(error)) return { ok: false, supported: false };
  if (/daily extra practice limit/i.test(String(error.message ?? ''))) return { ok: false, supported: true, dayFull: true };
  console.error('[extra-input] could not save minutes:', error.message);
  return { ok: false, supported: true };
}
