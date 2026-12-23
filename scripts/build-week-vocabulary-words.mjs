#!/usr/bin/env node
/**
 * Writes lib/b1b2/week-vocabulary-words.json: every word each week teaches, in
 * alphabetical order, for the level checks in lib/b1b2/level-guard.mjs.
 *
 * Browser code uses those checks. Reading the words from the course files there
 * put the whole course, answer keys included, into a script anyone can open. A
 * plain word list gives nothing away. Run this again after changing the content:
 * tests/unit/answer-bundle.test.mjs fails until the list is up to date.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { C1_BLOCKED_WORDS, tokenizeWords } from '../lib/b1b2/level-guard.mjs';

const read = (file) => JSON.parse(readFileSync(new URL(`../supabase-b1-b2/content/curriculum/${file}`, import.meta.url), 'utf8'));

function collectWords(value, into) {
  if (typeof value === 'string') {
    for (const token of tokenizeWords(value)) {
      const word = token.toLowerCase();
      if (!C1_BLOCKED_WORDS.has(word)) into.add(word);
    }
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) collectWords(item, into);
  }
}

export function weekVocabularyWords() {
  const exercises = read('vocabulary-exercises-weeks-01-04-v2.json').weeks;
  return Object.fromEntries(read('weeks-01-04-details.json').weeks.map((week) => {
    const words = new Set();
    collectWords([week.vocabulary, week.linkers, week.speaking?.usefulPhrases, week.writing?.usefulLanguage], words);
    collectWords(exercises.find((entry) => entry.week === week.number), words);
    return [week.number, [...words].sort()];
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFileSync(new URL('../lib/b1b2/week-vocabulary-words.json', import.meta.url), `${JSON.stringify(weekVocabularyWords())}\n`);
}
