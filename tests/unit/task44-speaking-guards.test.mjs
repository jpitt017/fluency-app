// Task 44c: the 44b guards on past-frame and have-to-missing-to apply in
// speaking too, in every week, with or without the punctuation a transcript
// may lack. Real errors are still repaired.
import test from 'node:test';
import assert from 'node:assert/strict';
import { learnerErrorRepairs } from '../../lib/curriculum/learner-error-repairs.mjs';
import { checkedSpeakingCorrections } from '../../lib/b1b2/speaking-quality.mjs';
import { applyAllCorrections } from '../../lib/b1b2/speaking-corrections.mjs';
import { verifySelectedEdits } from '../../lib/b1b2/edit-verifier.mjs';
import { collectWritingEdits } from '../../lib/b1b2/writing-edits.mjs';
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

// ------------------------------------------------------------------------
// 44c · 5: a past already told does not hide an event verb after it.
// ------------------------------------------------------------------------

/** [learner sentence, original → corrected] for both channels. */
const MISSED_BY_THE_44B_GUARD = [
  ['Yesterday I woke up late and I miss the bus.', 'I miss', 'I missed'],
  ['Last summer we went to Italy and we visit Rome.', 'we visit', 'we visited'],
  ['When I was a child I lived in a small town and I go to school by bus.', 'I go', 'I went'],
  ['Last year I moved to Madrid and I am very lonely at first.', 'I am', 'I was'],
  ['At my old school we wore a uniform and we have to be quiet.', 'we have to be', 'we had to be'],
  ['In my last job I worked in a bank and I start at eight.', 'I start', 'I started'],
];

/** One real error and one similar correct sentence each. */
const PAIRS = [
  [['Yesterday I went to the gym and I meet my friend there.', 'I meet', 'I met'], 'Yesterday I went to the gym and now I am tired.'],
  [['Last weekend we visited my aunt and we eat paella.', 'we eat', 'we ate'], 'Last weekend we visited my aunt and she is a great cook.'],
  [['Two days ago I bought a bike and I ride it to the beach.', 'I ride', 'I rode'], 'Two days ago I bought a bike and I love it.'],
  [["Last month I started a new job and at first I don't know anyone.", "I don't know", "I didn't know"], 'Last month I started a new job and I feel happy about it.'],
  [['At my old school we had a big garden and we play football there.', 'we play', 'we played'], 'At my old school we had a big garden, but now I live in a flat.'],
  [['When I was a child we lived in Reus and we have to walk to school.', 'we have to walk', 'we had to walk'], 'When I was a child we lived in Reus and we still have a house there.'],
  [['Last night I cooked dinner and then I watch a film.', 'I watch', 'I watched'], 'Last night I cooked dinner and I usually watch a film after dinner.'],
  [['Last summer I went to London and I see the Tower of London.', 'I see', 'I saw'], 'Last summer I went to London and my brother lives there.'],
  [['Yesterday I met Marta and we have coffee together.', 'we have', 'we had'], 'Yesterday I met Marta and she has a flat in Camden.'],
  [["In my last job I worked in an office and I can't use my phone.", "I can't use", "I couldn't use"], 'In my last job I worked in an office, but I work from home these days.'],
  [['Last year I joined a choir and that day I sing in front of everyone.', 'I sing', 'I sang'], 'Last year I joined a choir and I know all the songs.'],
  [['Yesterday I lost my keys and I call my sister for help.', 'I call', 'I called'], 'Yesterday I lost my keys and I hope I find them soon.'],
  [['As a teenager I played the guitar and I practise in my bedroom.', 'I practise', 'I practised'], 'As a teenager I played the guitar and I still play it every week.'],
  [['Last week I visited Paris and I take lots of photos.', 'I take', 'I took'], 'Last week I visited Paris and it is a beautiful city.'],
  [['When I was young we moved to Lleida and I start a new school.', 'I start', 'I started'], 'When I was young we moved to Lleida, so I know the city very well.'],
];

const writingEdits = (text, week) => collectWritingEdits(text, [], { weekNumber: week }).accepted
  .map((edit) => `${edit.original} → ${edit.corrected_sentence}`);
/** The edit's own words, as either channel may widen the span. */
const hasFix = (edits, original, corrected) => edits.some((edit) => {
  const [from, to] = edit.split(' → ');
  return from.startsWith(original) && to.startsWith(corrected) && from.slice(original.length) === to.slice(corrected.length);
});

function fixedInBothChannels([sentence, original, corrected]) {
  for (const text of variants(sentence)) {
    for (const week of WEEKS) {
      const spoken = learnerErrorRepairs(text, weekOptions(week)).map((item) => `${item.original} → ${item.corrected_sentence}`);
      assert.ok(hasFix(spoken, original, corrected), `speaking, week ${week}: ${text} → ${JSON.stringify(spoken)}`);
    }
  }
  for (const week of [1, 8, 16, 24, 32]) {
    const written = writingEdits(sentence, week);
    assert.ok(hasFix(written, original, corrected), `writing, week ${week}: ${sentence} → ${JSON.stringify(written)}`);
  }
}

function staysInBothChannels(sentence) {
  staysInSpeaking([sentence]);
  for (const week of [1, 8, 16, 24, 32]) assert.deepEqual(writingEdits(sentence, week), [], `writing, week ${week}: ${sentence}`);
}

test('44c · 5: the six errors the 44b guard hid are fixed in speaking and writing', () => {
  for (const item of MISSED_BY_THE_44B_GUARD) fixedInBothChannels(item);
});

test('44c · 5: fifteen error / correct pairs: only the error changes, in both channels', () => {
  assert.equal(PAIRS.length, 15);
  for (const [error, correct] of PAIRS) {
    fixedInBothChannels(error);
    staysInBothChannels(correct);
  }
});

test('44c · 5: the 44b and 44c correct sentences still get no edit in writing either', () => {
  for (const sentence of [
    'Last year I visited Girona, and it is my favourite city.',
    'The rent is higher than last year and I am worried.',
    'We have book club on Mondays.',
    'We have cleaned the kitchen every day this week.',
    'I met Jordi two years ago, and we are good friends.',
    'When I was at school, I didn\'t like maths, but I need it for my job.',
    'I tried coffee last year. Eventually, I get a headache.',
  ]) staysInBothChannels(sentence);
});

test('44c · 5: an event the text cannot prove is contextual; a cue or frame proves it', async () => {
  const flag = (text, original) => learnerErrorRepairs(text, weekOptions(3)).find((item) => item.original.startsWith(original))?.contextual === true;
  assert.equal(flag('Yesterday I woke up late and I miss the bus.', 'I miss'), true);
  assert.equal(flag('Last summer we went to Italy and we visit Rome.', 'we visit'), true);
  assert.equal(flag('When I was a child I lived in a small town and I go to school by bus.', 'I go'), false);
  assert.equal(flag('Last year I moved to Madrid and I am very lonely at first.', 'I am'), false);
  assert.equal(flag('Last night I cooked dinner and then I watch a film.', 'I watch'), false);
  // Speaking: "original correct" stops the contextual one; the proven one keeps its override.
  assert.equal(await kept('Last summer we went to Italy and we visit Rome.', 3, says('yes')), 0);
  assert.equal(await kept('Last summer we went to Italy and we visit Rome.', 3, says('no')), 1);
  assert.equal(await kept('When I was a child I lived in a small town and I go to school by bus.', 3, says('yes')), 1);
  // Writing: the same.
  const written = async (text, create) => {
    const edits = collectWritingEdits(text, [], { weekNumber: 3 }).accepted.map((edit) => ({ ...edit, channel: 'writing' }));
    assert.equal(edits.length, 1, text);
    return (await verifySelectedEdits(create, text, edits)).accepted.length;
  };
  assert.equal(await written('Last summer we went to Italy and we visit Rome.', says('yes')), 0);
  assert.equal(await written('Last summer we went to Italy and we visit Rome.', says('no')), 1);
  assert.equal(await written('When I was a child I lived in a small town and I go to school by bus.', says('yes')), 1);
});
