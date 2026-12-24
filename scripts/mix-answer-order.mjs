#!/usr/bin/env node
/**
 * Puts the options of every fixed-choice exercise in a mixed, balanced order (see
 * lib/curriculum/option-order.mjs). Run it after adding or changing choice
 * questions; running it again changes nothing. An index that names the right
 * option moves with it, and so does the list of options in the teacher's review of
 * each question (lib/curriculum/input-detail-review.json).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { answerSets, rightOption } from '../lib/curriculum/answer-sets.mjs';
import { balancedPositions, keepsNaturalOrder, placeAnswer, positionCounts } from '../lib/curriculum/option-order.mjs';

const files = new Map();
const url = (name) => new URL(`../supabase-b1-b2/content/curriculum/${name}.json`, import.meta.url);
function content(name) {
  if (!files.has(name)) files.set(name, JSON.parse(readFileSync(url(name), 'utf8')));
  return files.get(name);
}

for (const { name, weeks } of answerSets(content)) {
  let before = {};
  for (const { week, items } of weeks) {
    const places = items.map(({ item, part }) => ({
      size: item.options.length,
      part,
      ...(keepsNaturalOrder(item.options) ? { fixed: item.options.indexOf(rightOption(item)) } : {}),
    }));
    const positions = balancedPositions(places, `${name} ${week}`, before);
    items.forEach(({ item }, index) => {
      if (keepsNaturalOrder(item.options)) return;
      const right = rightOption(item);
      if (right === undefined) throw new Error(`${name}, week ${week}: no option matches the key of "${item.id ?? item.stem ?? item.question}"`);
      item.options = placeAnswer(item.options, right, positions[index], item.id ?? `${name} ${week} ${index}`);
      for (const field of ['answerIndex', 'answer_index']) if (field in item) item[field] = positions[index];
    });
    before = positionCounts(places.map(({ size }, index) => ({ size, position: positions[index] })), before);
  }
}
for (const [name, data] of files) writeFileSync(url(name), `${JSON.stringify(data, null, 2)}\n`);

// The review of a question holds for the same options in a new order, never for new options.
const reviewUrl = new URL('../lib/curriculum/input-detail-review.json', import.meta.url);
const review = JSON.parse(readFileSync(reviewUrl, 'utf8'));
const details = content('weeks-01-04-details');
const questions = new Map([...details.reading.weeks, ...details.listening.weeks].flatMap((week) => week.questions).map((item) => [item.id, item]));
const sorted = (options) => JSON.stringify([...options].sort());
for (const entry of review.items) {
  const question = questions.get(entry.id);
  if (question && entry.question === question.question && sorted(entry.options) === sorted(question.options)) entry.options = [...question.options];
}
writeFileSync(reviewUrl, `${JSON.stringify(review, null, 2)}\n`);
