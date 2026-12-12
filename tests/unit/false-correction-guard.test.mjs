import test from 'node:test';
import assert from 'node:assert/strict';
import { falseCorrectionReason, taskTipOnlyReason } from '../../lib/b1b2/false-correction-guard.mjs';
import { checkedSpeakingCorrections } from '../../lib/b1b2/speaking-quality.mjs';
import { checkMainPoint, selectCorrections, applyCorrections } from '../../lib/b1b2/writing-feedback-quality.mjs';
import { applyAllCorrections } from '../../lib/b1b2/speaking-corrections.mjs';
import { taskTips } from '../../lib/b1b2/task-tips.mjs';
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

test('preserves exact time, referents, dialect and already correct phrases', async () => {
  const { speakingCorrectionDropReason } = await import('../../lib/b1b2/speaking-quality.mjs');
  for (const [source, before, after, expected] of [
    ["finish at 11 o'clock", 'finish at', 'finish by', 'meaning_changed'],
    ['because it, er, Um, cause it does make sense.', 'cause it does make sense', 'because they do make sense', 'meaning_changed'],
    ['because it, er, Um, cause it does make sense.', 'cause it does', 'because they do', 'meaning_changed'],
    ['prevent anyone getting injured', 'prevent anyone getting injured', 'prevent anyone from getting injured', 'task_tip_only'],
    ['we take rubbish and the kitchen must stay clean', 'rubbish and', 'rubbish and keep', 'new_incomplete_clause'],
    ['go with my friends on the weekend', 'friends on', 'friends at', 'task_tip_only'],
    ["I don't like the stress.", "I don't like the stress", "I don't like stress", 'task_tip_only'],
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
