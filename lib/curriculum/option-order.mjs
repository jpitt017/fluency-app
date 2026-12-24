/**
 * The order of the options in fixed-choice exercises (task 49e).
 *
 * The order is written into the content files by scripts/mix-answer-order.mjs, so
 * it is the same on every page, in the page data and after a reload. Nothing on
 * the page reorders them. In each set the right answer is spread evenly over the
 * positions and is never in the same place more than MAX_RUN times in a row.
 *
 * Marking compares the option's text, so moving an option never changes a mark.
 */

export const MAX_RUN = 3;

const NUMBER_WORDS = new Set(['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']);
const clean = (option) => String(option).trim().toLowerCase();
const isNumber = (option) => /^\d+(?:[.,:]\d+)?%?$/.test(clean(option)) || NUMBER_WORDS.has(clean(option));

/** True/False, Yes/No and number options keep their natural order. */
export function keepsNaturalOrder(options) {
  const set = options.map(clean);
  return set.join('|') === 'true|false' || set.join('|') === 'yes|no' || (set.length > 1 && options.every(isNumber));
}

function hash(text) {
  let value = 2166136261;
  for (const character of String(text)) value = Math.imul(value ^ character.codePointAt(0), 16777619) >>> 0;
  // Final mixing: short ids that differ in one character must still spread out.
  value = Math.imul(value ^ (value >>> 16), 2246822507);
  value = Math.imul(value ^ (value >>> 13), 3266489909);
  return (value ^ (value >>> 16)) >>> 0;
}

function randomFrom(seed) {
  let step = 0;
  return () => hash(`${seed}#${step++}`) / 0x100000000;
}

const spread = (counts) => Math.max(...counts) - Math.min(...counts);

/** The longest run of the right answer in one place, counted from the start and from the end. */
export function longestRun(items) {
  let longest = 0;
  for (const place of [(item) => item.position, (item) => item.size - item.position]) {
    let run = 0;
    items.forEach((item, index) => {
      run = index > 0 && place(items[index - 1]) === place(item) ? run + 1 : 1;
      longest = Math.max(longest, run);
    });
  }
  return longest;
}

/** How often each position is right, for each number of options: { 3: [2, 1, 2] }. */
export function positionCounts(items, start = {}) {
  const counts = structuredClone(start);
  for (const { size, position } of items) {
    counts[size] ??= Array(size).fill(0);
    counts[size][position] += 1;
  }
  return counts;
}

/**
 * Where the right answer goes in each question of one set. `items` are in the
 * order the learner meets them: { size, fixed, part }, with `fixed` the position
 * of a right answer that must not move. `before` holds the counts of the earlier
 * weeks, so a new week never changes the order of an old one.
 */
export function balancedPositions(items, seed, before = {}) {
  const random = randomFrom(seed);
  let best = null;
  for (let attempt = 0; attempt < 3000; attempt += 1) {
    const placed = items.map(({ size, fixed, part }) => ({ size, part, position: fixed ?? Math.floor(random() * size) }));
    const parts = Map.groupBy(placed, (item) => item.part);
    const cost = Math.max(0, longestRun(placed) - MAX_RUN) * 1000
      + Object.values(positionCounts(placed)).reduce((sum, counts) => sum + spread(counts) ** 2 * 10, 0)
      + Object.values(positionCounts(placed, before)).reduce((sum, counts) => sum + spread(counts) ** 2 * 3, 0)
      + [...parts.values()].reduce((sum, part) => sum + Object.values(positionCounts(part)).reduce((total, counts) => total + spread(counts), 0), 0);
    if (!best || cost < best.cost) best = { cost, placed };
  }
  return (best?.placed ?? []).map((item) => item.position);
}

/** The options with the right one at `position` and the others in a mixed order. */
export function placeAnswer(options, answer, position, seed) {
  const others = options.filter((option) => option !== answer)
    .sort((a, b) => hash(`${seed}|${a}`) - hash(`${seed}|${b}`) || (a < b ? -1 : 1));
  return [...others.slice(0, position), answer, ...others.slice(position)];
}

/** Where a short practice round starts its cycle of positions; the same items always give the same place. */
export function startPosition(seed) {
  return hash(seed) % 60;
}
