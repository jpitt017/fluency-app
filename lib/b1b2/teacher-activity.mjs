/**
 * What the teacher page shows about each learner's progress: the last day they
 * did something, and the weeks they have finished.
 *
 * Read with the service-role client, only after the teacher check on the page.
 * A weekly text is read only to count its words. It never leaves this file: the
 * page gets dates and week numbers.
 */
import { weeklyWritingState } from '../curriculum/week-done.mjs';

const PAGE = 1000;
const NEWEST = 500;

/** Saved weekly work. `profiles.last_active_on` does not count these tables. */
const ACTIVITY = [
  ['week_grammar_attempts', 'created_at'],
  ['week_vocabulary_attempts', 'created_at'],
  ['week_input_answers', 'updated_at'],
  ['week_speaking_takes', 'created_at'],
  ['writing_submissions', 'created_at'],
];

const madridDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' });

/** The later of two "2026-12-24" days; either can be missing. */
function laterDay(a, b) {
  if (!a || !b) return a || b || null;
  return a > b ? a : b;
}

/**
 * Weeks finished, by the course's own rule: speaking, writing, and reading or
 * listening. The same three tasks open the next week for the learner.
 * @param {{ speaking: Iterable<number>, writing: Iterable<number>, input: Iterable<number> }} done
 */
export function finishedWeeks({ speaking, writing, input }) {
  const written = new Set(writing);
  const read = new Set(input);
  return [...new Set(speaking)]
    .filter((week) => Number.isInteger(week) && week >= 1 && week <= 32 && written.has(week) && read.has(week))
    .sort((a, b) => a - b);
}

/** Every row, a page at a time: the API returns at most 1,000 at once. */
async function allRows(build) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build().range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return rows;
  }
}

/** The newest date for each learner in one table. */
async function newestDates(admin, table, column, ids) {
  const newest = new Map();
  const { data, error } = await admin.from(table).select(`user_id,${column}`)
    .in('user_id', ids).order(column, { ascending: false }).limit(NEWEST);
  if (error) throw new Error(error.message);
  for (const row of data ?? []) if (!newest.has(row.user_id)) newest.set(row.user_id, row[column]);
  if ((data ?? []).length < NEWEST) return newest;
  // Busier learners filled the list, so ask about the others one by one.
  await Promise.all(ids.filter((id) => !newest.has(id)).map(async (id) => {
    const one = await admin.from(table).select(`user_id,${column}`)
      .eq('user_id', id).order(column, { ascending: false }).limit(1);
    if (one.error) throw new Error(one.error.message);
    if (one.data?.[0]) newest.set(id, one.data[0][column]);
  }));
  return newest;
}

/**
 * Add `last_active_day` and `weeks_finished` to each learner. A value we could
 * not read is `undefined`, so the page says "not available", never "none".
 * @template {{ user_id: string, last_active_on?: string | null }} T
 * @param {any} admin service-role client, or null when it is not set up
 * @param {T[]} learners
 * @param {(week: number) => number} minWordsFor the lowest number of words the week's writing task asks for
 * @returns {Promise<(T & { last_active_day?: string | null, weeks_finished?: number[] })[]>}
 */
export async function addTeacherActivity(admin, learners, minWordsFor) {
  if (!admin || learners.length === 0) return learners;
  const ids = learners.map((learner) => learner.user_id);

  const [dates, weeks] = await Promise.all([
    Promise.all(ACTIVITY.map(([table, column]) => newestDates(admin, table, column, ids))).catch((error) => {
      console.error('teacher last active dates failed:', error.message);
      return null;
    }),
    Promise.all([
      allRows(() => admin.from('week_output_submissions').select('user_id,week_number,skill')
        .in('user_id', ids).order('user_id').order('week_number').order('skill')),
      allRows(() => admin.from('writing_submissions').select('id,user_id,week_number,body')
        .in('user_id', ids).eq('status', 'evaluated').not('week_number', 'is', null).order('id')),
      allRows(() => admin.from('week_input_submissions').select('user_id,week_number,skill')
        .in('user_id', ids).order('user_id').order('week_number').order('skill')),
    ]).catch((error) => {
      console.error('teacher finished weeks failed:', error.message);
      return null;
    }),
  ]);

  return learners.map((learner) => {
    const own = (rows) => rows.filter((row) => row.user_id === learner.user_id);
    const weeksOf = (rows) => rows.map((row) => Number(row.week_number));
    // The learner's own rule, so both see the same result: a text counts from
    // half of the minimum, and work that was already done stays done.
    const writtenWeeks = (texts, markers) => [...new Set(weeksOf(texts))].filter((week) => weeklyWritingState(texts, week, {
      minWords: minWordsFor(week),
      marked: markers.some((row) => row.skill === 'writing' && Number(row.week_number) === week),
    }).done);
    return {
      ...learner,
      last_active_day: dates
        ? dates.reduce((day, newest) => {
          const at = newest.get(learner.user_id);
          return laterDay(day, at ? madridDay.format(new Date(at)) : null);
        }, learner.last_active_on ?? null)
        : undefined,
      weeks_finished: weeks
        ? finishedWeeks({
          speaking: weeksOf(own(weeks[0]).filter((row) => row.skill === 'speaking')),
          writing: writtenWeeks(own(weeks[1]), own(weeks[0])),
          input: weeksOf(own(weeks[2])),
        })
        : undefined,
    };
  });
}

/** "24 December 2026", "No activity yet" or "Not available". */
export function lastActiveText(day) {
  if (day === undefined) return 'Not available';
  if (!day) return 'No activity yet';
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
}

/** "1, 2 and 4", "None yet" or "Not available". */
export function weeksFinishedText(weeks) {
  if (weeks === undefined) return 'Not available';
  if (weeks.length === 0) return 'None yet';
  return new Intl.ListFormat('en-GB').format(weeks.map(String));
}
