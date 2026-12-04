#!/usr/bin/env node
/**
 * Content check: every vocabulary gap-fill item must have an example sentence
 * before it can be revealed to a learner.
 *
 * Run by CI. When an author adds a new item, the failure lists the exact week,
 * item and exercise so they can write the example rather than hunting for it.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_BANK = new URL('../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json', import.meta.url);

const SECTIONS = [
  ['complete the text', (week) => week.text?.items ?? []],
  ['type the word', (week) => week.typeTheWord?.items ?? []],
];

/** Return one entry per gap-fill item with no usable example sentence. */
export function findMissingVocabularyExamples(bank) {
  const missing = [];
  for (const week of bank?.weeks ?? []) {
    for (const [section, itemsFor] of SECTIONS) {
      for (const item of itemsFor(week)) {
        if (typeof item.example !== 'string' || !item.example.trim()) {
          missing.push({ week: week.week, id: item.id, section });
        }
      }
    }
  }
  return missing;
}

/** The complete CI message: one line per item, so authors can write them all. */
export function formatMissingVocabularyExamples(missing) {
  if (!missing.length) return 'Every vocabulary gap-fill item has an example sentence.';
  return [
    'Vocabulary gap-fill items missing an example sentence:',
    ...missing.map(({ week, id, section }) => `- Week ${week} ${id} (${section})`),
  ].join('\n');
}

function run(bankPath) {
  const bank = JSON.parse(readFileSync(bankPath, 'utf8'));
  const missing = findMissingVocabularyExamples(bank);
  if (missing.length) {
    console.error(formatMissingVocabularyExamples(missing));
    process.exitCode = 1;
    return;
  }
  console.log(formatMissingVocabularyExamples(missing));
}

// Importing the helpers in a unit test must not run the check.
const invoked = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (invoked) run(process.argv[2] ? resolve(process.argv[2]) : DEFAULT_BANK);
