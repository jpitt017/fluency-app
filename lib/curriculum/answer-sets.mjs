/**
 * Every fixed-choice set in the course files, in the order a learner meets it
 * (task 49e). scripts/mix-answer-order.mjs orders the options of these sets, and
 * tests/unit/answer-order.test.mjs checks them and fails for a choice exercise
 * that is not listed here. Server and scripts only: it reads the answers.
 */
import assessments from '../../supabase-b1-b2/content/curriculum/assessments.json' with { type: 'json' };
import { listeningSupport } from './content/listening-support.mjs';
import { readingSupport } from './content/reading-support.mjs';
import { speakingSupport } from './content/speaking-support.mjs';
import { vocabularyExercises } from './content/vocabulary-exercises.mjs';
import { vocabularyReview } from './content/vocabulary-review.mjs';
import { weekDetails } from './content/week-details.mjs';

const isChoice = (item) => Array.isArray(item.options) && item.options.length > 1;

/** The option that is right: the key's text, or the option its index names. */
export function rightOption(item) {
  const index = item.answerIndex ?? item.answer_index;
  if (Number.isInteger(index)) return item.options[index];
  const key = Array.isArray(item.key) ? item.key.join(' ... ') : item.key ?? item.answer;
  // "False (she only needs…)" and "Can (Could)" add a note after the option.
  return item.options.find((option) => option === key)
    ?? item.options.find((option) => String(key).startsWith(`${option} (`));
}

const weekly = (weeks, itemsOf, part = () => '') => weeks.map((week) => ({
  week: week.week ?? week.number,
  items: (itemsOf(week) ?? []).filter(isChoice).map((item) => ({ item, part: part(item) })),
}));

const byWeekId = (items) => [...Map.groupBy(items, (item) => item.week ?? Number(/-W(\d+)-/.exec(item.id)[1]))]
  .sort(([a], [b]) => a - b).map(([week, list]) => ({ week, items: list }));

/** The items are those of the loaded course files, not copies. */
export function answerSets() {
  return [
    { name: 'grammar', weeks: weekly(weekDetails.weeks, (week) => week.grammar.practice.items, (item) => item.step) },
    { name: 'say it', weeks: weekly(weekDetails.weeks, (week) => week.grammar.sayItChecks) },
    { name: 'reading', weeks: weekly(weekDetails.reading.weeks, (week) => week.questions) },
    { name: 'listening', weeks: weekly(weekDetails.listening.weeks, (week) => week.questions) },
    { name: 'reading words', weeks: weekly(readingSupport.weeks, (week) => week.glossCheck) },
    { name: 'listening words', weeks: weekly(listeningSupport.weeks, (week) => week.glossCheck) },
    { name: 'speaking focus', weeks: weekly(speakingSupport.weeks, (week) => (week.focusQuestion ? [week.focusQuestion] : [])) },
    { name: 'choose the verb', weeks: weekly(vocabularyExercises.weeks, (week) => week.chooseVerb) },
    { name: 'word forms', weeks: weekly(vocabularyExercises.weeks, (week) => week.wordForms) },
    { name: 'vocabulary review', weeks: weekly(byWeekId(vocabularyReview.items), (week) => week.items) },
    { name: 'checkpoint 1', weeks: weekly([{ week: 4, items: assessments.checkpoint1.items }], (week) => week.items) },
  ];
}
