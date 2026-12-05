#!/usr/bin/env node
/**
 * Content check across ALL weeks:
 *   1. Every vocabulary gap-fill word (`text.items` and `typeTheWord.items`)
 *      must appear earlier in that week (Step 1 word cards or Step 2 match).
 *   2. Every `typeTheWord.items` entry must have an authored `sentence` field
 *      with a gap. Any week without sentences is listed.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { termForExercise } from '../lib/curriculum/vocabulary-review-link.mjs';

const DEFAULT_BANK = new URL('../supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json', import.meta.url);
const DEFAULT_DETAILS = new URL('../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url);

function normalizeTerm(value) {
  return String(value ?? '').trim().toLocaleLowerCase('en-GB');
}

/** Return gap-fill items whose word does not appear in Step 1 (cards) or Step 2 (match) of that week. */
export function findGapFillOrderViolations(bank, details) {
  const violations = [];
  for (const week of bank?.weeks ?? []) {
    const detailsWeek = (details?.weeks ?? []).find((entry) => entry.number === week.week);
    const step1Words = [
      ...(detailsWeek?.vocabulary?.core ?? []),
      ...(detailsWeek?.vocabulary?.collocations ?? []),
      ...(detailsWeek?.vocabulary?.optional ?? []),
    ].map((entry) => normalizeTerm(entry.target));
    const step2Words = (week.match?.items ?? []).map((entry) => normalizeTerm(entry.word));
    const earlier = new Set([...step1Words, ...step2Words]);

    const gapItems = [
      ...(week.text?.items ?? []).map((item) => ({ ...item, section: 'complete the text' })),
      ...(week.typeTheWord?.items ?? []).map((item) => ({ ...item, section: 'type the word' })),
    ];
    for (const item of gapItems) {
      const linked = termForExercise(week, item.id);
      const key = normalizeTerm(item.key);
      const covered = earlier.has(key) || (linked ? earlier.has(normalizeTerm(linked)) : false);
      if (!covered) {
        violations.push({ week: week.week, id: item.id, key: item.key, section: item.section });
      }
    }
  }
  return violations;
}

/** Return weeks/items missing an authored `sentence` in `typeTheWord.items`. */
export function findMissingTypeWordSentences(bank) {
  const missing = [];
  for (const week of bank?.weeks ?? []) {
    for (const item of week.typeTheWord?.items ?? []) {
      const sentence = typeof item.sentence === 'string' ? item.sentence.trim() : '';
      if (!sentence || !/_+/.test(sentence)) {
        missing.push({ week: week.week, id: item.id });
      }
    }
  }
  return missing;
}

export function formatVocabularySupportReport(orderViolations, missingSentences) {
  const lines = [];
  if (orderViolations.length) {
    lines.push('Vocabulary gap-fill words not introduced earlier in the same week:');
    for (const v of orderViolations) {
      lines.push(`- Week ${v.week} ${v.id} (${v.section}): "${v.key}"`);
    }
  }
  if (missingSentences.length) {
    const weeks = [...new Set(missingSentences.map((entry) => entry.week))];
    lines.push(`Weeks missing "Type the word" sentences: ${weeks.map((w) => `Week ${w}`).join(', ')}`);
    for (const m of missingSentences) {
      lines.push(`- Week ${m.week} ${m.id} (type the word sentence missing)`);
    }
  }
  if (!lines.length) {
    return 'Every vocabulary gap-fill word appears earlier in its week and every "Type the word" item has an authored sentence.';
  }
  return lines.join('\n');
}

function run(bankPath, detailsPath) {
  const bank = JSON.parse(readFileSync(bankPath, 'utf8'));
  const details = JSON.parse(readFileSync(detailsPath, 'utf8'));
  const orderViolations = findGapFillOrderViolations(bank, details);
  const missingSentences = findMissingTypeWordSentences(bank);
  const report = formatVocabularySupportReport(orderViolations, missingSentences);
  if (orderViolations.length || missingSentences.length) {
    console.error(report);
    process.exitCode = 1;
    return;
  }
  console.log(report);
}

const invoked = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (invoked) {
  run(
    process.argv[2] ? resolve(process.argv[2]) : DEFAULT_BANK,
    process.argv[3] ? resolve(process.argv[3]) : DEFAULT_DETAILS,
  );
}
