#!/usr/bin/env node
/**
 * Writes the small lists that browser code uses in place of the course files:
 *
 * - lib/b1b2/week-vocabulary-words.json: every word each week teaches, in
 *   alphabetical order, for the level checks in lib/b1b2/level-guard.mjs.
 * - lib/b1b2/plan-phrases.json: the plan phrases and step names that
 *   lib/b1b2/plan-phrase-guard.mjs protects.
 * - lib/curriculum/pronunciation-focus.json: each week's pronunciation focus
 *   and key phrases.
 * - lib/curriculum/week-grammar-labels.json: the names of each week's grammar.
 * - lib/curriculum/speaking-routes.json: each week's speaking plan.
 *
 * Words, key phrases and speaking plans come from published weeks only. After you change a
 * week's status, run this again.
 *
 * Reading the course files in the browser put answer keys and model answers into
 * a script anyone can open. These lists give nothing away. Run this again after
 * changing the content: tests/unit/answer-bundle.test.mjs fails until they are
 * up to date.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { C1_BLOCKED_WORDS, tokenizeWords } from '../lib/b1b2/level-guard.mjs';
import { speakingRoutes } from '../lib/curriculum/content/speaking-routes.mjs';
import { vocabularyExercises } from '../lib/curriculum/content/vocabulary-exercises.mjs';
import { weekDetails } from '../lib/curriculum/content/week-details.mjs';
import { STRUCTURE_PROFILES } from '../lib/curriculum/week-grammar-profiles.mjs';
import { splitLabels } from '../lib/curriculum/week-grammar-structures.mjs';
import { isLearnerVisibleWeek } from '../lib/curriculum/week-content-status.mjs';
import { DISCOURSE_MARKERS, FUNCTION_WORDS, wordsOf } from '../lib/b1b2/plan-phrase-guard.mjs';

const read = (file) => JSON.parse(readFileSync(new URL(`../supabase-b1-b2/content/curriculum/${file}`, import.meta.url), 'utf8'));

function collectWords(value, into) {
  if (typeof value === 'string') {
    for (const token of tokenizeWords(value)) {
      const word = token.toLowerCase();
      if (!C1_BLOCKED_WORDS.has(word)) into.add(word);
    }
  } else if (value && typeof value === 'object') {
    // A clip address ("/audio/….mp3") teaches no words.
    for (const [key, item] of Object.entries(value)) if (key !== 'audioUrl') collectWords(item, into);
  }
}

export function weekVocabularyWords(details = weekDetails, exercises = vocabularyExercises) {
  return Object.fromEntries(details.weeks.filter((week) => isLearnerVisibleWeek(week.number)).map((week) => {
    const words = new Set();
    collectWords([week.vocabulary, week.linkers, week.speaking?.usefulPhrases, week.writing?.usefulLanguage], words);
    collectWords(exercises.weeks.find((entry) => entry.week === week.number), words);
    return [week.number, [...words].sort()];
  }));
}

const LABEL_START = new Set(['the', 'a', 'an', 'my', 'your', 'our', 'one', 'something', 'another', 'next', 'first']);
const SLOT = /…|\.\.\./;

/** Fixed pieces of one plan line: the whole line when it has no slot, and
 * every comma-ended opener of up to six words ("All in all," "Every year,"),
 * which counts only where the learner also follows it with a comma. */
function fixedPieces(line) {
  const pieces = [];
  for (const part of String(line ?? '').split('·')) {
    const text = part.trim();
    if (!text) continue;
    if (!SLOT.test(text) && !text.includes('/')) pieces.push({ text, needsComma: false });
    // " / " joins two starters in one line: each can open with a fixed phrase.
    for (const starter of text.split(' / ')) {
      const opener = starter.match(/^([^,…/]+),/);
      if (opener && wordsOf(opener[1]).length <= 6) pieces.push({ text: opener[1], needsComma: true });
    }
  }
  return pieces;
}

function planChunks(routesJson, labTopicsJson, writingBankJson) {
  const labels = [];
  const lines = [];
  for (const week of routesJson.weeks ?? []) for (const step of week.route ?? []) { labels.push(step.step); lines.push(step.language); }
  for (const week of labTopicsJson.weeks ?? []) for (const topic of week.topics ?? []) {
    for (const step of topic.plan ?? []) { labels.push(step.step); lines.push(step.language); }
    lines.push(...(topic.phrases ?? []));
  }
  for (const task of writingBankJson.tasks ?? []) for (const step of task.plan ?? []) {
    // A bare starter ("I hope") is a frame the learner continues: a slot.
    lines.push(`${step.starter ?? ''}…`);
    for (const starter of step.starters ?? []) lines.push(starter.phrase);
  }
  const seen = new Map();
  const add = (words, needsComma) => {
    if (words.length < 2 || !words.some((w) => !FUNCTION_WORDS.has(w))) return;
    const key = words.join(' ');
    // A phrase that is also a slot-free line or a label needs no comma.
    seen.set(key, { words, needsComma: needsComma && (seen.get(key)?.needsComma ?? true) });
  };
  // Only labels that name a thing ("Something optional", "A comparison", "My
  // advice"); question labels ("What I would like", "Used for") are clause
  // fragments a learner's sentence can contain alongside a real error.
  for (const label of labels) if (LABEL_START.has(wordsOf(label)[0])) add(wordsOf(label), false);
  for (const line of lines) for (const piece of fixedPieces(line)) add(wordsOf(piece.text), piece.needsComma);
  for (const marker of DISCOURSE_MARKERS) if (!seen.has(wordsOf(marker).join(' '))) seen.set(wordsOf(marker).join(' '), { words: wordsOf(marker), needsComma: true });
  return [...seen.values()].map(({ words, needsComma }) => ({ text: words.join(' '), needsComma }));
}

function planStepWords(routesJson, labTopicsJson) {
  const labels = [];
  for (const week of routesJson.weeks ?? []) for (const step of week.route ?? []) labels.push(step.step);
  for (const week of labTopicsJson.weeks ?? []) for (const topic of week.topics ?? []) for (const step of topic.plan ?? []) labels.push(step.step);
  return [...new Set(labels.flatMap(wordsOf).filter((w) => !FUNCTION_WORDS.has(w) && w.length > 2))];
}

export function planPhrases(routes = speakingRoutes) {
  const topics = read('lab-topics.json');
  const plans = publishedSpeakingRoutes(routes);
  return { chunks: planChunks(plans, topics, read('writing-lab-bank-draft.json')), stepWords: planStepWords(plans, topics) };
}

export function publishedSpeakingRoutes(routes = speakingRoutes) {
  return { weeks: routes.weeks.filter((week) => isLearnerVisibleWeek(week.week)) };
}

export function pronunciationFocus() {
  return Object.fromEntries(read('pronunciation-weeks-01-32.json').weeks
    .filter((week) => isLearnerVisibleWeek(week.week))
    .map((week) => [week.week, { focus: week.focus, keyPhrases: (week.keyPhrases ?? []).map((item) => item.phrase).filter(Boolean) }]));
}

/** Grammar names only: the full outline has the themes and tasks of every week. */
export function weekGrammarLabels() {
  return Object.fromEntries(read('two-stage-syllabus.json').weeks
    .map((week) => [week.number, { mainGrammar: week.mainGrammar, secondaryGrammar: week.secondaryGrammar,
      ownProfile: [...splitLabels(week.mainGrammar), ...splitLabels(week.secondaryGrammar)].filter((label) => Object.hasOwn(STRUCTURE_PROFILES, label)) }]));
}

/** Each generated file, from the repository root, and what belongs in it. */
export const BROWSER_CONTENT = {
  'lib/b1b2/week-vocabulary-words.json': weekVocabularyWords,
  'lib/b1b2/plan-phrases.json': planPhrases,
  'lib/curriculum/pronunciation-focus.json': pronunciationFocus,
  'lib/curriculum/week-grammar-labels.json': weekGrammarLabels,
  'lib/curriculum/speaking-routes.json': publishedSpeakingRoutes,
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const [file, build] of Object.entries(BROWSER_CONTENT)) {
    writeFileSync(new URL(`../${file}`, import.meta.url), `${JSON.stringify(build())}\n`);
  }
}
