#!/usr/bin/env node
/**
 * Puts the options of every fixed-choice exercise in a mixed, balanced order (see
 * lib/curriculum/option-order.mjs). Run it after adding or changing choice
 * questions; running it again changes nothing. An index that names the right
 * option moves with it, and so does the list of options in the teacher's review of
 * each question (lib/curriculum/input-detail-review.json).
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { answerSets, rightOption } from '../lib/curriculum/answer-sets.mjs';
import { weekDetails } from '../lib/curriculum/content/week-details.mjs';
import { balancedPositions, keepsNaturalOrder, placeAnswer, positionCounts } from '../lib/curriculum/option-order.mjs';

// import() gives the same objects that the loaders joined, so a change to an item
// below is a change to the file it came from.
const folder = new URL('../supabase-b1-b2/content/curriculum/', import.meta.url);
const files = [];
for (const name of readdirSync(folder).filter((file) => file.endsWith('.json'))) {
  const url = new URL(name, folder);
  const { default: data } = await import(url.href, { with: { type: 'json' } });
  files.push({ url, data, before: JSON.stringify(data) });
}

for (const { name, weeks } of answerSets()) {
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
for (const { url, data, before } of files) if (JSON.stringify(data) !== before) writeFileSync(url, `${JSON.stringify(data, null, 2)}\n`);

// The review of a question holds for the same options in a new order, never for new options.
const reviewUrl = new URL('../lib/curriculum/input-detail-review.json', import.meta.url);
const review = JSON.parse(readFileSync(reviewUrl, 'utf8'));
const questions = new Map([...weekDetails.reading.weeks, ...weekDetails.listening.weeks].flatMap((week) => week.questions).map((item) => [item.id, item]));
const sorted = (options) => JSON.stringify([...options].sort());
for (const entry of review.items) {
  const question = questions.get(entry.id);
  if (question && entry.question === question.question && sorted(entry.options) === sorted(question.options)) entry.options = [...question.options];
}
writeFileSync(reviewUrl, `${JSON.stringify(review, null, 2)}\n`);
