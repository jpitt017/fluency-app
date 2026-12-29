/**
 * What the four recording modes share: where the texts come from, which weeks a
 * run may record, and who reads a week's talk, lines and word cards.
 *
 * The texts come from the content loaders, so a week can be recorded as soon as
 * it is written, also while it is a draft. Recording does not open a week.
 */
import { readFile } from 'node:fs/promises';
import { weekDetails } from '../../../lib/curriculum/content/week-details.mjs';
import { TRIAL_WEEKS, assertCourseWeek } from './delete-guard.mjs';

/** The course text. A test may give a file of its own. */
export async function readCourse(file) {
  return file ? JSON.parse(await readFile(file, 'utf8')) : weekDetails;
}

/** The weeks a run records: at least one, named by the owner. There is no default. */
export function assertRecordingWeeks(weeks) {
  if (!weeks?.length) throw new Error('Give the week to record in "weeks", such as 5. Nothing is recorded without it');
  return [...new Set(weeks.map(assertCourseWeek))];
}

/** Aisha reads the odd weeks and the Host the even weeks, as in Weeks 1–4. */
export const weekSpeaker = (week) => (week % 2 ? 'Aisha' : 'Host');

export const isFirstWeek = (week) => TRIAL_WEEKS.includes(week);

/** "Week 5", or "Weeks 5, 6". */
export const weeksLabel = (weeks) => `Week${weeks.length > 1 ? 's' : ''} ${weeks.join(', ')}`;
