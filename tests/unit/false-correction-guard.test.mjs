import test from 'node:test';
import assert from 'node:assert/strict';
import { correctWeekStructureReason, falseCorrectionReason, taskTipOnlyReason } from '../../lib/b1b2/false-correction-guard.mjs';
import { checkedSpeakingCorrections, speakingCorrectionDropReason } from '../../lib/b1b2/speaking-quality.mjs';
import { checkMainPoint, selectCorrections, applyCorrections } from '../../lib/b1b2/writing-feedback-quality.mjs';
import { applyAllCorrections } from '../../lib/b1b2/speaking-corrections.mjs';
import { taskTips } from '../../lib/b1b2/task-tips.mjs';
import { T1, T1_MUST_NOT_CHANGE } from '../fixtures/speaking/task32.mjs';
import { transcript as f22Transcript } from '../fixtures/speaking/task34e_f22_girona.mjs';
const proposal = (original, corrected_sentence) => ({ original, corrected_sentence, error_category: 'word_choice', explanation: 'Use the right word form here.', severity: 'moderate' });
for (const [name, text, from, to] of [
  ['job to house', 'I want to change my job.', 'job', 'house'],
  ['job to chore', 'A shared job is taking out the rubbish.', 'job', 'chore'],
  ['job to duty', 'A shared job is taking out the rubbish.', 'job', 'duty'],
  ['day to last minute', 'I decide on the day.', 'day', 'last minute'],
  ['partial purpose changed into time', 'I need to relax for tomorrow.', 'relax for', 'relax'],
  ['purpose changed into time', 'I need to relax for tomorrow.', 'relax for tomorrow', 'relax tomorrow'],
  ['has to may have', 'The job has a uniform.', 'has', 'may have'],
  ['plural to singular disagreement', 'It is one of the most nice areas for walking.', 'areas', 'area'],
  ['plural disagreement alongside a comparative', 'It is one of the most nice areas for walking.', 'most nice areas', 'nicest area'],
]) test(`both correction paths and Better reject ${name}`, () => {
  assert.ok(falseCorrectionReason(from, to, text));
  const candidate = proposal(from, to);
  const speaking = checkedSpeakingCorrections(text, [candidate]);
  assert.equal(speaking.some(c => c.original === from && c.corrected_sentence === to), false);
  const expectedBetter = name === 'plural disagreement alongside a comparative'
    ? 'It is one of the nicest areas for walking.' : text;
  assert.equal(applyAllCorrections(text, speaking).text, expectedBetter);
  assert.equal(checkMainPoint(candidate, { learnerText: text }).ok, false);
});

test('meaning guard does not guess that known grammatical repairs change content', () => {
  for (const [from, to] of [
    ['job', 'jobs'], ['buy', 'bought'], ['practice', 'practise'], ['nice', 'nicest'], ['finish', 'finishing'],
    ['can to book', 'can book'], ['do pasta', 'make pasta'], ['do cycling', 'go cycling'],
    ['do stamina', 'build stamina'], ['do lunch', 'have lunch'], ['do a photo', 'take a photo'],
    ['destiny', 'destination'], ['listen music', 'listen to music'], ['memories', 'souvenirs'],
    ['people who likes', 'people who like'], ['areas', 'area'], ['um um', 'um'],
  ]) assert.equal(falseCorrectionReason(from, to), null, `${from} → ${to}`);
  assert.equal(falseCorrectionReason('job', 'work', 'Yesterday I job.'), null, 'do not assume an ungrammatical use is a correct noun');
  assert.equal(taskTipOnlyReason('practice', 'practise'), 'task_tip_only');
  assert.equal(taskTipOnlyReason('habit', 'custom'), 'task_tip_only');
});

test('modal-force and causal-to-conditional rewrites are blocked as meaning changes', async () => {
  const { speakingCorrectionDropReason } = await import('../../lib/b1b2/speaking-quality.mjs');
  const cases = [
    {
      text: 'Erm, a rule, you must not leave wet laundry sitting in the washing machine because This smells and people can use er, the washing machine.',
      before: 'This smells and people can use er, the washing machine',
      after: 'It smells and people need to use the washing machine.',
    },
    {
      text: 'Um, as maybe you do not meet clients face to face.',
      before: 'as maybe you do not meet clients face to face',
      after: 'if you do not meet clients face to face',
    },
    {
      text: "Um, as maybe you don't meet, see clients face to face.",
      before: 'as maybe',
      after: 'but maybe',
    },
    {
      text: "Um, as maybe you don't meet, see clients face to face.",
      before: "Um, as maybe you don't meet, see clients face to face.",
      after: "Um, but maybe you don't meet, see clients face to face.",
    },
  ];
  for (const { text, before, after } of cases) {
    assert.equal(falseCorrectionReason(before, after, text), 'meaning_changed');
    assert.equal(speakingCorrectionDropReason({ ...proposal(before, after), explanation: 'Improve the sentence.' }, text), 'meaning_changed');
    const checked = checkedSpeakingCorrections(text, [{ ...proposal(before, after), explanation: 'Improve the sentence.' }]);
    assert.equal(checked.some(item => item.original === before && item.corrected_sentence === after), false);
    const applied = applyAllCorrections(text, checked).text;
    if (before.includes('can use')) {
      assert.match(applied, /people can use/);
      assert.doesNotMatch(applied, /people need to use/);
    } else assert.equal(applied, text);
  }
  assert.equal(falseCorrectionReason('can to book', 'can book', 'I can to book cheap hotels.'), null, 'repairing the modal form keeps its meaning');
  assert.equal(falseCorrectionReason('can to use', 'need to use', 'People can to use the washing machine.'), 'meaning_changed', 'a malformed modal does not authorize changing ability into obligation');
  assert.equal(falseCorrectionReason('as maybe', 'because maybe', "Um, as maybe you don't meet clients face to face."), null, 'same-relation causal wording is not blocked');
  assert.equal(falseCorrectionReason('if it rains', 'unless it rains', 'If it rains, the picnic will move indoors.'), 'meaning_changed', 'if and unless have opposite conditions');
});

test('week-structure guard allows the malformed F5 passive and F22 double-superlative repairs', () => {
  const cases = [
    {
      text: 'Last month I spent three days in Seville. We visited the big cathedral, who was builded in the 15th century.',
      original: 'who was builded in the 15th century',
      corrected_sentence: 'which was built in the 15th century',
      explanation: 'Use which for things and the past passive was built.',
      error_category: 'passive',
    },
    {
      text: f22Transcript,
      original: 'one of the most nicest places in Spain',
      corrected_sentence: 'one of the nicest places in Spain',
      explanation: 'Do not combine most with the -est superlative.',
      error_category: 'superlative',
    },
  ];
  for (const candidate of cases) {
    assert.equal(correctWeekStructureReason(candidate.original, candidate.corrected_sentence, candidate.text), null);
    assert.equal(speakingCorrectionDropReason(candidate, candidate.text), null);
    assert.equal(checkMainPoint(candidate, {
      learnerText: candidate.text,
      targetGrammar: 'passive, comparatives and superlatives',
    }).ok, true);
  }
  assert.equal(correctWeekStructureReason('one of the nicest places', 'one of the most nice places'), 'week_structure_correct');
  assert.equal(correctWeekStructureReason('one of the widest Gothic spaces', 'one of the most wide Gothic spaces'), 'week_structure_correct');
});

test('F18 perfect-adverb movement passes the guard and authored speaking/writing checks', () => {
  const text = 'I never had lived alone before, so everything felt new and fast.';
  const explanation = "In the past perfect, the adverb 'never' comes between the auxiliary and the past participle.";
  const cases = [
    ['I never had lived alone before', 'I had never lived alone before'],
    ['never had lived', 'had never lived'],
    [text, 'I had never lived alone before, so everything felt new and fast.'],
  ];
  for (const [original, corrected_sentence] of cases) {
    const candidate = { original, corrected_sentence, error_category: 'tense', explanation, severity: 'moderate' };
    assert.equal(correctWeekStructureReason(original, corrected_sentence, text), null, original);
    assert.equal(speakingCorrectionDropReason(candidate, text), null, original);
    const writing = checkMainPoint(candidate, { learnerText: text });
    assert.equal(writing.ok, true, original);
    assert.equal(writing.item.ruleId, 'perfect-adverb-order', original);
    assert.match(writing.item.explanation, /put never after had/i, original);
  }
  const candidate = { original: cases[0][0], corrected_sentence: cases[0][1], error_category: 'tense', explanation, severity: 'moderate' };
  const checked = checkedSpeakingCorrections(text, [candidate]);
  assert.equal(checked.length, 1);
  assert.equal(applyAllCorrections(text, checked).text, cases[2][1]);

  // Moving never is licensed only when the source already contains it; this
  // exception must not permit the correction to add a meaning-changing negator.
  const unsupportedAddition = {
    original: 'I had lived alone before',
    corrected_sentence: 'I had never lived alone before',
    error_category: 'tense', explanation: 'In the past perfect, put never after had.', severity: 'moderate',
  };
  const noNever = 'I had lived alone before.';
  assert.equal(correctWeekStructureReason(unsupportedAddition.original, unsupportedAddition.corrected_sentence, noNever), 'week_structure_correct');
  assert.equal(speakingCorrectionDropReason(unsupportedAddition, noNever), 'week_structure_correct');
  assert.deepEqual(checkMainPoint(unsupportedAddition, { learnerText: noNever }), { ok: false, reason: 'week_structure_correct' });
});

test('task tips are optional, bounded, and separate from Better', () => {
  const text = 'I meet my running group on Saturday. I take a rest. I will practice every day.';
  const tips = taskTips(text, { weekNumber: 2 });
  assert.equal(tips.length, 2);
  assert.match(tips[0], /I'm meeting my running group/);
  for (const c of [proposal('I meet my running group', "I'm meeting my running group"), proposal('practice', 'practise')]) {
    assert.equal(checkedSpeakingCorrections(text, [c]).some(x => x.corrected_sentence === c.corrected_sentence), false);
  }
});

test('a comparative error beside a British spelling tip is salvaged in both paths', () => {
  const text = 'I want to practice more better.';
  const raw = { original: 'practice more better', corrected_sentence: 'practise better', error_category: 'comparative', explanation: 'Use better, not more better.', severity: 'moderate' };
  const speaking = checkedSpeakingCorrections(text, [raw]);
  assert.equal(applyAllCorrections(text, speaking).text, 'I want to practice better.');
  const writing = selectCorrections([raw], { learnerText: text, limit: 32 });
  assert.equal(applyCorrections(text, writing.accepted).text, 'I want to practice better.');
});

test('optional booking and rest rewrites cannot bypass the tip gate via short spans', () => {
  for (const [text, from, to] of [
    ['I always book a table before.', 'before', 'in advance'],
    ['I always book a table before.', 'before', 'beforehand'],
    ['When I finish, I take a rest.', 'take a rest', 'rest'],
  ]) {
    const candidate = proposal(from, to);
    assert.equal(taskTipOnlyReason(from, to, text), 'task_tip_only');
    const speaking = checkedSpeakingCorrections(text, [candidate]);
    assert.equal(applyAllCorrections(text, speaking).text, text);
    assert.equal(checkMainPoint(candidate, { learnerText: text }).ok, false);
  }
});

test('explained minimal article, gerund, and impossible future-plus-past repairs pass', async () => {
  const { speakingCorrectionDropReason } = await import('../../lib/b1b2/speaking-quality.mjs');
  for (const [text, from, to, reason] of [
    ['I go to restaurant.', 'go to restaurant', 'go to a restaurant', 'A singular countable noun needs an article.'],
    ['Areas for walk and drink coffee.', 'for walk and drink coffee', 'for walking and drinking coffee', 'Use gerunds after the preposition for.'],
    ['I will travelled to France last summer.', 'I will travelled to France last summer.', 'I travelled to France last summer.', 'Use past simple for a finished event.'],
  ]) assert.equal(speakingCorrectionDropReason({ ...proposal(from, to), explanation: reason }, text), null, from);
  const bad = { ...proposal('go to restaurant', 'go to a house'), explanation: 'A singular countable noun needs an article.' };
  assert.notEqual(speakingCorrectionDropReason(bad, 'I go to restaurant.'), null);
});

test('context blocks newly duplicated articles, partway rewrites and optional like swaps', async () => {
  const { speakingCorrectionDropReason } = await import('../../lib/b1b2/speaking-quality.mjs');
  assert.equal(speakingCorrectionDropReason(proposal('simple dinner', 'a simple dinner'), 'I cook a simple dinner.'), 'new_repetition');
  assert.equal(speakingCorrectionDropReason(proposal('to visit partway', 'to visit partly'), 'I recommend to visit partway.'), 'meaning_changed');
  assert.equal(speakingCorrectionDropReason(proposal('like pasta', 'such as pasta'), 'I eat food like pasta.'), 'task_tip_only');
});

test('context-dependent articles stay unchanged while clear article errors remain repairable', async () => {
  const { checkedSpeakingCorrections, obviousSpeakingCorrections, speakingCorrectionDropReason } = await import('../../lib/b1b2/speaking-quality.mjs');
  const from = "You don't have to come to the dinner.";
  const withoutDefiniteArticle = "You don't have to come to dinner.";
  const candidate = { ...proposal(from, withoutDefiniteArticle), explanation: 'Remove the before a meal noun.' };
  assert.ok(T1_MUST_NOT_CHANGE.includes("You don't have to come to the dinner"));
  assert.equal(falseCorrectionReason(from, withoutDefiniteArticle, T1), 'meaning_changed');
  assert.equal(speakingCorrectionDropReason(candidate, T1), 'meaning_changed');
  assert.equal(checkedSpeakingCorrections(T1, [candidate]).some((item) => item.corrected_sentence === withoutDefiniteArticle), false);
  assert.equal(checkMainPoint(candidate, { learnerText: T1 }).reason, 'meaning_changed');
  assert.equal(obviousSpeakingCorrections(T1).some((item) => item.original.toLowerCase().includes('come to the dinner')), false);
  assert.equal(falseCorrectionReason('dinner', 'the dinner', 'We will have dinner after the meeting.'), 'meaning_changed');
  assert.equal(falseCorrectionReason('the party', 'a party', 'You can come to the party tonight.'), 'meaning_changed');
  assert.equal(falseCorrectionReason('the bed', 'bed', 'I will go to the bed by the window.'), 'meaning_changed');

  assert.equal(falseCorrectionReason('a apartment', 'an apartment', 'I live in a apartment.'), null);
  assert.equal(falseCorrectionReason('The the cat sleeps.', 'The cat sleeps.', 'The the cat sleeps.'), null);
  assert.equal(falseCorrectionReason('a hour', 'an hour', 'It takes a hour to arrive.'), null);
  assert.equal(falseCorrectionReason('an university', 'a university', 'She studies at an university.'), null);
  assert.equal(falseCorrectionReason('go to the bed', 'go to bed', 'I go to the bed at ten every night.'), null);
  assert.equal(falseCorrectionReason('coffee morning', 'coffee in the morning', 'And do you want coffee morning?'), null);
  assert.equal(speakingCorrectionDropReason(
    { ...proposal('a apartment', 'an apartment'), explanation: 'Use an before a vowel sound.' },
    'I live in a apartment.',
  ), null);
});

test('preserves exact time, referents, dialect and already correct phrases', async () => {
  const { speakingCorrectionDropReason } = await import('../../lib/b1b2/speaking-quality.mjs');
  for (const [source, before, after, expected] of [
    ["finish at 11 o'clock", 'finish at', 'finish by', 'meaning_changed'],
    ['because it, er, Um, cause it does make sense.', 'cause it does make sense', 'because they do make sense', 'meaning_changed'],
    ['because it, er, Um, cause it does make sense.', 'cause it does', 'because they do', 'meaning_changed'],
    ['prevent anyone getting injured', 'prevent anyone getting injured', 'prevent anyone from getting injured', 'task_tip_only'],
    ['we take rubbish and the kitchen must stay clean', 'rubbish and', 'rubbish and keep', 'new_incomplete_clause'],
    ['go with my friends on the weekend', 'friends on', 'friends at', 'task_tip_only'],
    ["I don't like the stress.", "I don't like the stress", "I don't like stress", 'meaning_changed'],
    ['travel on a weekend', 'travel on a weekend', 'travel on weekends', 'task_tip_only'],
  ]) assert.equal(speakingCorrectionDropReason(proposal(before, after), source), expected, before);
});

test('aspectual verbs cannot be silently removed while fixing an adjacent error', async () => {
  const { speakingCorrectionDropReason } = await import('../../lib/b1b2/speaking-quality.mjs');
  assert.equal(speakingCorrectionDropReason(proposal('start training more hard', 'train harder'), 'I start training more hard.'), 'meaning_changed');
  assert.equal(speakingCorrectionDropReason(proposal('start training more hard', 'start to train harder'), 'I start training more hard.'), 'meaning_changed');
  assert.equal(speakingCorrectionDropReason(proposal('continue to practice', 'practice'), 'I continue to practice.'), 'meaning_changed');
  assert.equal(speakingCorrectionDropReason(proposal('start running', 'begin running'), 'I start running.'), 'unexplained_change');
});


test('preserves named places and avoids adding comparative intensity', () => {
  assert.equal(falseCorrectionReason('Graffier neighborhood', 'Graffiti neighborhood', 'You should see the Graffier neighborhood.'), 'meaning_changed');
  assert.equal(falseCorrectionReason('to practice more better', 'to practice much better', 'I want to practice more better.'), 'meaning_changed');
  assert.equal(falseCorrectionReason('more better', 'better', 'It is more better.'), null);
});


test('bare durations do not need optional for', async () => {
  const { taskTipOnlyReason } = await import('../../lib/b1b2/false-correction-guard.mjs');
  assert.equal(taskTipOnlyReason('practice five hours a day', 'practice for five hours a day'), 'task_tip_only');
});


test('season articles are optional rather than corrections', async () => {
  const { taskTipOnlyReason } = await import('../../lib/b1b2/false-correction-guard.mjs');
  assert.equal(taskTipOnlyReason('in spring', 'in the spring'), 'task_tip_only');
});
