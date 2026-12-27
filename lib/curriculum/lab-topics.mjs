/**
 * Speaking lab long-turn topics (task 36).
 *
 * The lab (/labs) is extra practice outside the week pages. Its default topic
 * is the learner's current week's Part 2 task (A1), and an "Another topic"
 * button cycles through other unlocked weeks' tasks first, then a bank of
 * extra general B1–B2 topics (A2). Every topic carries its own 5-step plan
 * and key phrases, and the grammar focus and pronunciation tip always match
 * the topic's week (A3) — they are resolved here from the syllabus, never
 * copied from the current week.
 *
 * Sources (single source of truth for each):
 * - Weeks 1–4 week tasks: the authored Part 2 prompt/plan from
 *   `content/speaking-routes.mjs` and the phrase bank from
 *   `content/week-details.mjs` — the same content the week pages use.
 * - Extra topics: `lab-topics.json`, at least three per week theme for all
 *   32 weeks, in British English at B1–B2 wording.
 * - Theme and grammar focus: `two-stage-syllabus.json`.
 * - Pronunciation tip: the week's own focus in `pronunciation-focus.json`.
 *
 * Pure content module: JSON imports only, no server-only code, so unit tests
 * and the server can load it. Rotation itself lives in
 * `lab-topic-rotation.mjs` (no imports) so the browser bundle stays small.
 */
import bankJson from '../../supabase-b1-b2/content/curriculum/lab-topics.json' with { type: 'json' };
import { weekDetails as detailsJson } from './content/week-details.mjs';
import { speakingRoutes as routesJson } from './content/speaking-routes.mjs';
import syllabusJson from '../../supabase-b1-b2/content/curriculum/two-stage-syllabus.json' with { type: 'json' };
import { pronunciationFocusForWeek } from './pronunciation-support.mjs';

import { talkLength } from '../b1b2/talk-length.mjs';

export const LAB_TOPIC_MIN_PER_WEEK = 3;

const bankByWeek = new Map((bankJson.weeks ?? []).map((row) => [row.week, row.topics ?? []]));
const detailByWeek = new Map((detailsJson.weeks ?? []).map((row) => [row.number, row]));
const routeByWeek = new Map((routesJson.weeks ?? []).map((row) => [row.week, row]));
const syllabusByWeek = new Map((syllabusJson.weeks ?? []).map((row) => [row.number, row]));

function syllabusWeek(week) {
  return syllabusByWeek.get(week) ?? null;
}

/** The week's own focus, as in the weekly speaking task. */
function pronunciationTipForWeek(week) {
  return pronunciationFocusForWeek(week)?.focus ?? '';
}

/** The authored Part 2 task for weeks 1–4, or null while a week is draft. */
export function labWeekTaskTopic(week) {
  const detail = detailByWeek.get(week);
  if (!detail) return null;
  const route = routeByWeek.get(week) ?? null;
  const prompt = route?.prompt || detail.speaking?.prompt || '';
  const plan = Array.isArray(route?.route) ? route.route : [];
  const phrases = Array.isArray(detail.speaking?.phraseBank) ? detail.speaking.phraseBank : [];
  const checklist = Array.isArray(route?.checklist) ? route.checklist : [];
  if (!prompt || plan.length !== 5 || phrases.length === 0) return null;
  return {
    id: `week-${week}-task`,
    week,
    source: 'week',
    prompt,
    plan,
    phrases,
    checklist,
    ...(route?.safetyNote ? { safetyNote: route.safetyNote } : {}),
  };
}

/** The extra bank topics for one week (at least three per week theme). */
export function labBankTopicsForWeek(week) {
  return (bankByWeek.get(week) ?? []).map((topic, index) => ({
    id: `extra-${week}-${index + 1}`,
    week,
    source: 'extra',
    prompt: topic.prompt,
    plan: topic.plan,
    phrases: topic.phrases,
    checklist: topic.checklist,
  }));
}

/**
 * Attach the week-matched source label, grammar focus and pronunciation tip.
 * A topic from a later week keeps the talk length of the learner's own week, so
 * a learner in Weeks 1–4 always sees 60–90 seconds.
 */
function resolveTopic(topic, currentWeek) {
  const row = syllabusWeek(topic.week);
  const theme = row?.theme ?? '';
  const talkWeek = Math.min(topic.week, currentWeek ?? topic.week);
  const topicLength = talkLength(topic.week).text;
  return {
    ...topic,
    talkWeek,
    checklist: topic.checklist.map((item) => (item === topicLength ? talkLength(talkWeek).text : item)),
    sourceLabel: topic.source === 'week'
      ? `Topic from Week ${topic.week} · ${theme}`
      : `Extra topic · ${theme}`,
    grammarFocus: row?.mainGrammar ?? '',
    pronunciationTip: pronunciationTipForWeek(topic.week),
  };
}

/**
 * The rotation pool for a learner: other unlocked weeks' Part 2 tasks first,
 * then the extra bank topics from those same weeks. Weeks outside
 * `unlockedWeeks` never appear, so locked content is never offered.
 */
export function labTopicPool(unlockedWeeks, currentWeek) {
  const unlocked = [...new Set((unlockedWeeks ?? []).filter(
    (week) => Number.isInteger(week) && week >= 1 && week <= 32,
  ))].sort((a, b) => a - b);
  const orderedWeeks = currentWeek != null && unlocked.includes(currentWeek)
    ? [currentWeek, ...unlocked.filter((week) => week !== currentWeek)]
    : unlocked;
  const weekTasks = orderedWeeks.flatMap((week) => {
    const topic = labWeekTaskTopic(week);
    return topic ? [resolveTopic(topic, currentWeek)] : [];
  });
  const bank = orderedWeeks.flatMap((week) => labBankTopicsForWeek(week).map((topic) => resolveTopic(topic, currentWeek)));
  return [...weekTasks, ...bank];
}

/**
 * The default topic: the learner's current week's Part 2 task (A1). A draft
 * current week falls back to that week's first bank topic, then to the pool.
 */
export function defaultLabTopic(pool, currentWeek) {
  const list = Array.isArray(pool) ? pool : [];
  return list.find((topic) => topic.week === currentWeek && topic.source === 'week')
    ?? list.find((topic) => topic.week === currentWeek)
    ?? list[0]
    ?? null;
}

/** Build the pool and the default topic id for the lab page. */
export function buildLabTopics({ unlockedWeeks, currentWeek }) {
  const pool = labTopicPool(unlockedWeeks, currentWeek);
  const fallback = defaultLabTopic(pool, currentWeek);
  return { pool, defaultTopicId: fallback?.id ?? null };
}
