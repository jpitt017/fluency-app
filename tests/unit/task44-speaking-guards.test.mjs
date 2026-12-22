// Task 44c: the 44b guards on past-frame and have-to-missing-to apply in
// speaking too, in every week, with or without the punctuation a transcript
// may lack. Real errors are still repaired.
import test from 'node:test';
import assert from 'node:assert/strict';
import { learnerErrorRepairs } from '../../lib/curriculum/learner-error-repairs.mjs';
import { checkedSpeakingCorrections } from '../../lib/b1b2/speaking-quality.mjs';
import { applyAllCorrections } from '../../lib/b1b2/speaking-corrections.mjs';
import { verifySelectedEdits } from '../../lib/b1b2/edit-verifier.mjs';
import { weekGrammarStructures } from '../../lib/curriculum/week-grammar.mjs';
import { planLinesForWeek } from '../../lib/curriculum/phrase-error-finders.mjs';

const WEEKS = Array.from({ length: 32 }, (_, index) => index + 1);
const weekOptions = (week) => ({ weekNumber: week, structures: weekGrammarStructures(week), planLines: planLinesForWeek(week) });

/** The sentence as written, without commas, without full stops, and without either. */
const variants = (sentence) => [...new Set([
  sentence,
  sentence.replace(/,/g, ''),
  sentence.replace(/\.(\s|$)/g, '$1').trim(),
  sentence.replace(/[,.]/g, '').replace(/\s+/g, ' ').trim(),
])];

/** Every speaking rule edit and checked speaking correction, in one week. */
const speakingEdits = (text, week) => [
  ...learnerErrorRepairs(text, weekOptions(week)).map((item) => `${item.original} → ${item.corrected_sentence} (${item.rule_id})`),
  ...checkedSpeakingCorrections(text, [], { weekNumber: week }).map((item) => `${item.original} → ${item.corrected_sentence}`),
];

function staysInSpeaking(sentences) {
  for (const sentence of sentences) {
    for (const text of variants(sentence)) {
      for (const week of WEEKS) assert.deepEqual(speakingEdits(text, week), [], `week ${week}: ${text}`);
    }
  }
}

const better = (text, week) => applyAllCorrections(text, checkedSpeakingCorrections(text, [], { weekNumber: week })).text;

test('44c · 2: the four correct sentences get no speaking edit in any week, with or without punctuation', () => {
  staysInSpeaking([
    'Last year I visited Girona, and it is my favourite city.',
    'The rent is higher than last year and I am worried.',
    'We have book club on Mondays.',
    'We have cleaned the kitchen every day this week.',
  ]);
});

test('44c · 4: the correct-English sentences that speaking used to change now stay', () => {
  // Each of these got a past-frame or have-to edit in speaking before 44c
  // (some only once the full stops are gone).
  staysInSpeaking([
    'I met Jordi two years ago, and we are good friends.',
    'When I was young I learned to swim, so I am confident in the water.',
    'When I was at school, I didn\'t like maths, but I need it for my job.',
    'Last summer I went to Menorca. There are beautiful beaches there.',
    'I have a photo from last summer.',
    'She is taller than last year.',
    'I have the same teacher as last year.',
    'I have a meeting about last week\'s problem.',
    'We have book club every Monday.',
    'I don\'t have use for a car in the city.',
    'I tried coffee last year. Eventually, I get a headache.',
    'My sister moved to Leeds last year. She loves it.',
    'I tried yoga last winter. I go every Thursday.',
    'I visited the Sagrada Família last month, and it is amazing.',
    'Yesterday I met Oriol. He is a nurse.',
    'Two weeks ago I joined a gym. It is cheap and the staff are kind.',
  ]);
});

test('44c · 3: real speaking errors are still repaired, with or without punctuation', () => {
  const cases = [
    [3, 'At my old school, we have strict rules, and we wear a uniform.', 'At my old school, we had strict rules, and we wore a uniform.'],
    [3, 'At my old school we have strict rules and we wear a uniform', 'At my old school we had strict rules and we wore a uniform'],
    [3, 'Last year I move to Madrid.', 'Last year I moved to Madrid.'],
    [3, 'Last year I move to Madrid', 'Last year I moved to Madrid'],
    [3, 'You don\'t have come on Friday.', 'You don\'t have to come on Friday.'],
    [3, 'You don\'t have come on Friday', 'You don\'t have to come on Friday'],
    [3, 'First, we have clean the bathroom every Saturday.', 'First, we have to clean the bathroom every Saturday.'],
    [3, 'First we have clean the bathroom every Saturday', 'First we have to clean the bathroom every Saturday'],
    [3, 'First, we have cleaned the bathroom every Saturday.', 'First, we have to clean the bathroom every Saturday.'],
    [3, 'First we have cleaned the bathroom every Saturday', 'First we have to clean the bathroom every Saturday'],
  ];
  for (const [week, text, expected] of cases) assert.equal(better(text, week), expected, text);
  // A particle makes it the verb: "pay for", "sign up". "use for" stays a noun.
  for (const week of [6, 14, 29]) {
    assert.equal(better("I don't have pay for it, but I have to bring a coat.", week), "I don't have to pay for it, but I have to bring a coat.");
    assert.equal(better("I don't have pay for it but I have to bring a coat", week), "I don't have to pay for it but I have to bring a coat");
  }
});

/** A verifier that answers the same for every edit. */
const says = (original_correct, same_meaning = 'yes') => async (params) => {
  const { edits } = JSON.parse(params.messages[1].content.split('\n').slice(1).join('\n'));
  return { choices: [{ message: { content: JSON.stringify({ edits: edits.map(({ id }) => ({ id, original_correct, corrected_correct: 'yes', same_meaning })) }) } }] };
};
const speakingRuleEdits = (text, week) => learnerErrorRepairs(text, weekOptions(week))
  .map((item) => ({ original: item.original, corrected_sentence: item.corrected_sentence, explanation: item.explanation, ...(item.contextual ? { contextual: true } : {}) }));
const kept = async (text, week, create) => {
  const edits = speakingRuleEdits(text, week);
  assert.equal(edits.length, 1, text);
  return (await verifySelectedEdits(create, text, edits)).accepted.length;
};

test('44c · 1: in speaking, "original correct" stops the contextual have-to pattern only', async () => {
  const contextual = 'First, we have cleaned the bathroom every Saturday.';
  assert.equal(speakingRuleEdits(contextual, 3)[0].contextual, true);
  assert.equal(await kept(contextual, 3, says('yes')), 0);
  assert.equal(await kept(contextual, 3, says('no')), 1);
  // Without its contextual flag the edit is looked up by its rule, which still marks it.
  const bare = speakingRuleEdits(contextual, 3).map((edit) => { const copy = { ...edit }; delete copy.contextual; return copy; });
  assert.equal((await verifySelectedEdits(says('yes'), contextual, bare)).accepted.length, 0);
  // A proven failed "have to" keeps its intent-repair override.
  for (const text of ["You don't have come on Friday.", 'First, we have clean the bathroom every Saturday.', 'Last year I move to Madrid.']) {
    assert.equal(await kept(text, 3, says('yes')), 1, text);
    assert.equal(await kept(text, 3, says('no', 'no')), 1, text);
  }
});

test('44c · 1: a speaking model proposal cannot borrow a rule that the guards block', async () => {
  for (const text of ['Last year I visited Girona, and it is my favourite city.', 'Last year I visited Girona and it is my favourite city']) {
    const edit = { original: 'it is', corrected_sentence: 'it was' };
    assert.equal((await verifySelectedEdits(says('yes'), text, [edit])).accepted.length, 0, text);
  }
  const rent = 'The rent is higher than last year and I am worried';
  assert.equal((await verifySelectedEdits(says('yes'), rent, [{ original: 'I am', corrected_sentence: 'I was' }])).accepted.length, 0);
});
