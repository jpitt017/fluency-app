/**
 * Every fixed-choice set in the course files, in the order a learner meets it
 * (task 49e). scripts/mix-answer-order.mjs orders the options of these sets, and
 * tests/unit/answer-order.test.mjs checks them and fails for a choice exercise
 * that is not listed here. Server and scripts only: it reads the answers.
 */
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

/** `content(name)` returns a parsed course file, without its .json ending. */
export function answerSets(content) {
  const details = content('weeks-01-04-details');
  const vocabulary = content('vocabulary-exercises-weeks-01-04-v2');
  return [
    { name: 'grammar', weeks: weekly(details.weeks, (week) => week.grammar.practice.items, (item) => item.step) },
    { name: 'say it', weeks: weekly(details.weeks, (week) => week.grammar.sayItChecks) },
    { name: 'reading', weeks: weekly(details.reading.weeks, (week) => week.questions) },
    { name: 'listening', weeks: weekly(details.listening.weeks, (week) => week.questions) },
    { name: 'reading words', weeks: weekly(content('reading-support-weeks-01-04').weeks, (week) => week.glossCheck) },
    { name: 'listening words', weeks: weekly(content('listening-support-weeks-01-04').weeks, (week) => week.glossCheck) },
    { name: 'speaking focus', weeks: weekly(content('speaking-support-weeks-01-04').weeks, (week) => (week.focusQuestion ? [week.focusQuestion] : [])) },
    { name: 'choose the verb', weeks: weekly(vocabulary.weeks, (week) => week.chooseVerb) },
    { name: 'word forms', weeks: weekly(vocabulary.weeks, (week) => week.wordForms) },
    { name: 'vocabulary review', weeks: weekly(byWeekId(content('vocab-review-practice-weeks-01-04').items), (week) => week.items) },
    { name: 'checkpoint 1', weeks: weekly([{ week: 4, items: content('assessments').checkpoint1.items }], (week) => week.items) },
  ];
}
