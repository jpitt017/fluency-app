// Task 49e: the right answer must not sit in a predictable place.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { answerSets, rightOption } from '../../lib/curriculum/answer-sets.mjs';
import { weekDetails } from '../../lib/curriculum/content/week-details.mjs';
import { MAX_RUN, balancedPositions, keepsNaturalOrder, longestRun, placeAnswer, positionCounts } from '../../lib/curriculum/option-order.mjs';
import { markInputAnswer, projectInputQuestions } from '../../lib/curriculum/input-marking.mjs';
import { markFixedGrammarAnswer, projectLearnerGrammar } from '../../lib/curriculum/grammar-marking.mjs';
import { markVocabularyAnswer } from '../../lib/curriculum/vocabulary-marking.mjs';
import { projectVocabularyExercises } from '../../lib/curriculum/vocabulary-exercise-projection.mjs';
import { acceptedParticipleForms, participleFor } from '../../lib/curriculum/past-participles.mjs';
import { deriveWeekParticipleBases, labsParticipleItems, participleCheckItems } from '../../lib/curriculum/participle-practice.mjs';

const folder = new URL('../../supabase-b1-b2/content/curriculum/', import.meta.url);
// import() gives the same objects as the loaders, so an item can be looked up in the sets.
const files = new Map(await Promise.all(readdirSync(folder).filter((name) => name.endsWith('.json'))
  .map(async (name) => [name.replace('.json', ''), (await import(new URL(name, folder).href, { with: { type: 'json' } })).default])));
const content = (name) => files.get(name);
const sets = answerSets();
const details = weekDetails;
const place = ({ item, part }) => ({ size: item.options.length, position: item.options.indexOf(rightOption(item)), part });
const spread = (counts) => Math.max(...counts) - Math.min(...counts);

/** Uneven only as far as the options that may not move make it so. */
function assertEven(entries, label) {
  const fixed = positionCounts(entries.filter(({ item }) => keepsNaturalOrder(item.options)).map(place));
  for (const [size, counts] of Object.entries(positionCounts(entries.map(place)))) {
    const allowed = Math.max(1, fixed[size] ? spread(fixed[size]) : 0);
    assert.ok(spread(counts) <= allowed, `${label}, ${size} options: the right answer is at ${counts.join(' / ')}`);
  }
}

test('every choice question names one of its options as the right one', () => {
  for (const { name, weeks } of sets) for (const { week, items } of weeks) for (const { item } of items) {
    assert.ok(item.options.includes(rightOption(item)), `${name}, week ${week}: ${item.id ?? item.stem}`);
    assert.equal(new Set(item.options).size, item.options.length, `${name}, week ${week}: two options are the same`);
  }
});

test('in each set and week, no place has the right answer much more often than another', () => {
  for (const { name, weeks } of sets) {
    for (const { week, items } of weeks) assertEven(items, `${name}, week ${week}`);
    assertEven(weeks.flatMap((week) => week.items), `${name}, all weeks`);
  }
});

test(`the right answer is never in the same place more than ${MAX_RUN} times in a row`, () => {
  for (const { name, weeks } of sets) for (const { week, items } of weeks) {
    assert.ok(longestRun(items.map(place)) <= MAX_RUN, `${name}, week ${week}: ${items.map((entry) => place(entry).position)}`);
  }
});

test('every exercise with options and an answer in the course files is in a checked set', () => {
  const checked = new Set(sets.flatMap(({ weeks }) => weeks.flatMap(({ items }) => items.map(({ item }) => item))));
  const missed = [];
  const look = (value, file) => {
    if (!value || typeof value !== 'object') return;
    const answered = ['key', 'answer', 'answerIndex', 'answer_index'].some((field) => field in value);
    // grammar.sampleItems are shown to teachers only.
    if (Array.isArray(value.options) && value.options.length > 1 && answered && !checked.has(value)) missed.push(`${file}: ${value.id ?? value.prompt ?? value.question}`);
    for (const [key, item] of Object.entries(value)) if (key !== 'sampleItems') look(item, file);
  };
  for (const file of readdirSync(folder).filter((name) => name.endsWith('.json'))) look(content(file.replace('.json', '')), file);
  assert.deepEqual(missed, [], 'add the exercise to lib/curriculum/answer-sets.mjs');
});

test('True/False, Yes/No and number options stay in their natural order', () => {
  assert.equal(keepsNaturalOrder(['True', 'False']), true);
  assert.equal(keepsNaturalOrder(['one', 'two']), true);
  assert.equal(keepsNaturalOrder(['1890', '1900', '1920']), true);
  assert.equal(keepsNaturalOrder(['every week', 'on Fridays']), false);
  const natural = { true: 0, yes: 0, one: 0, false: 1, no: 1, two: 1 };
  for (const { weeks } of sets) for (const { items } of weeks) for (const { item: { options } } of items) {
    if (options.length === 2 && options.every((option) => option.toLowerCase() in natural)) {
      assert.deepEqual(options.map((option) => natural[option.toLowerCase()]), [0, 1], options.join('/'));
    }
  }
});

test('the files hold the order the script makes, and a new week leaves earlier weeks alone', () => {
  for (const { name, weeks } of sets) {
    let before = {};
    for (const { week, items } of weeks) {
      const places = items.map(({ item, part }) => ({ size: item.options.length, part, ...(keepsNaturalOrder(item.options) ? { fixed: place({ item }).position } : {}) }));
      const wanted = balancedPositions(places, `${name} ${week}`, before);
      assert.deepEqual(items.map((entry) => place(entry).position), wanted, `${name}, week ${week}: run node scripts/mix-answer-order.mjs`);
      before = positionCounts(items.map(place), before);
    }
  }
  const options = ['right', 'b', 'c'];
  assert.deepEqual(placeAnswer(options, 'right', 1, 'x'), placeAnswer(['c', 'right', 'b'], 'right', 1, 'x'), 'the old order leaves no trace');
});

test('the page gets the mixed order as it is, with no answer, and does not reorder it', () => {
  for (const skill of ['reading', 'listening']) for (const week of details[skill].weeks) {
    projectInputQuestions(week.questions).forEach((shown, index) => {
      assert.deepEqual(shown.options, week.questions[index].options);
      assert.deepEqual(Object.keys(shown).sort(), ['id', 'options', 'question']);
    });
  }
  for (const week of details.weeks) {
    const shown = JSON.stringify(projectLearnerGrammar(week.grammar.practice));
    assert.doesNotMatch(shown, /"(?:key|accepted|reason|whyNot)"/);
  }
  for (const week of content('vocabulary-exercises-weeks-01-04-v2').weeks) {
    assert.doesNotMatch(JSON.stringify(projectVocabularyExercises(week)), /answer_index|"key"/);
  }
  const component = readFileSync(new URL('../../components/b1b2/WeekInputTask.tsx', import.meta.url), 'utf8');
  assert.match(component, /options=\{question\.options\}/);
  assert.doesNotMatch(component, /shuffle/i);
});

test('marking follows the text of the option, wherever it stands, so saved answers still mark the same', () => {
  const turn = (item) => {
    const options = [...item.options].reverse();
    return { ...item, options, ...('answer_index' in item ? { answer_index: options.indexOf(rightOption(item)) } : {}) };
  };
  const check = (item, mark) => {
    for (const option of item.options) {
      assert.equal(mark(item, option), option === rightOption(item), `${item.id}: ${option}`);
      assert.equal(mark(turn(item), option), option === rightOption(item), `${item.id} turned round: ${option}`);
    }
  };
  for (const skill of ['reading', 'listening']) for (const week of details[skill].weeks) {
    for (const item of week.questions.filter((question) => question.options.length)) check(item, (entry, option) => markInputAnswer(entry, option).correct);
  }
  for (const week of details.weeks) for (const item of week.grammar.practice.items.filter((entry) => entry.options.length)) {
    check(item, (entry, option) => markFixedGrammarAnswer(entry, option));
  }
  for (const week of content('vocabulary-exercises-weeks-01-04-v2').weeks) for (const list of ['chooseVerb', 'wordForms']) {
    for (const item of week[list]) {
      check(item, (entry, option) => markVocabularyAnswer({ ...week, [list]: week[list].map((other) => (other.id === entry.id ? entry : other)) }, entry.id, option).correct);
    }
  }
});

test('verb forms: the right form moves on in every round, and a reload keeps the order', () => {
  const rounds = [
    ...details.weeks.map((week) => () => participleCheckItems(week.number, deriveWeekParticipleBases(week.grammar.practice.items))),
    ...Array.from({ length: 28 }, (_, index) => () => participleCheckItems(index + 5, [])),
    ...['ALL', 'ABB', 'ABC'].flatMap((group) => [0, 10, 20, 30].map((offset) => () => labsParticipleItems(group, offset))),
  ];
  const all = [];
  for (const round of rounds) {
    assert.deepEqual(round(), round());
    const places = round().filter((item) => item.type === 'choose').map((item) => ({
      size: item.options.length,
      position: item.options.findIndex((option) => acceptedParticipleForms(participleFor(item.base)).includes(option)),
    }));
    assert.ok(longestRun(places) <= MAX_RUN);
    all.push(...places);
  }
  for (const [size, counts] of Object.entries(positionCounts(all))) {
    const total = counts.reduce((sum, count) => sum + count, 0);
    if (total < 12) continue;
    assert.ok(Math.max(...counts) / total <= 1 / Number(size) + 0.15, `${size} forms: ${counts.join(' / ')}`);
  }
});

test('Week 3 listening follows the recording: the glass question comes straight after the bins', () => {
  const { questions, script } = details.listening.weeks.find((week) => week.week === 3);
  const ids = questions.map((question) => question.id);
  assert.deepEqual(ids.slice(ids.indexOf('L3-D1'), ids.indexOf('L3-D6') + 1), ['L3-D1', 'L3-D2', 'L3-D5', 'L3-D3', 'L3-D4', 'L3-D6']);
  assert.ok(script.indexOf('green bin') < script.indexOf('friends round'));
  const cleaning = questions.find((question) => question.id === 'L3-D1');
  assert.equal(cleaning.question, 'How often do they change who does the cleaning?');
  assert.equal(cleaning.key, 'every week');
  assert.equal(cleaning.answerKey, 'L3-D1.v2');
});

test('the placement questions, which are in the database, are balanced too', () => {
  const { questions } = JSON.parse(readFileSync(new URL('../fixtures/placement-questions-v2.json', import.meta.url), 'utf8'));
  const places = questions.map((question) => ({ size: question.options.length, position: question.answer_index }));
  assert.ok(spread(positionCounts(places)[4]) <= 2);
  assert.ok(longestRun(places) <= MAX_RUN);
});
