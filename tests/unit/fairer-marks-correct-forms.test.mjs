// Correct English that the AI sometimes changes: a shared verb, a place with no
// article, and a conditional with Had, Were or Should. In writing and speaking.
import assert from 'node:assert/strict';
import test from 'node:test';
import { INVERTED_CONDITIONAL, PLACE_WITHOUT_ARTICLE, correctFormReason } from '../../lib/b1b2/correct-form-guards.mjs';
import { isPossibleMistake, leavesDoubt } from '../../lib/b1b2/possible-mistake.mjs';
import { SHARED_ADJECTIVE } from '../../lib/b1b2/shared-adjective-guard.mjs';
import { checkedSpeakingCorrections, speakingCorrectionDropReason } from '../../lib/b1b2/speaking-quality.mjs';
import { verifiedWritingFeedback } from '../../lib/b1b2/verify-writing-feedback.ts';
import { sentenceBoundaryCorrections } from '../../lib/b1b2/writing-feedback-quality.mjs';
import { applyWritingEdits, collectWritingEdits } from '../../lib/b1b2/writing-edits.mjs';
import { MARKS_ANSWERS } from '../../scripts/real-model-eval/marks-answers.mjs';

const fix = (original, corrected_sentence, explanation = 'Add the verb be before an adjective: was very tired.') => ({ original, corrected_sentence, error_category: 'tense', severity: 'moderate', explanation });
const quiet = (run) => { const { info } = console; console.info = () => {}; try { return run(); } finally { console.info = info; } };
const written = (text, item) => collectWritingEdits(text, [item], { weekNumber: 1 });
const spoken = (text, item) => quiet(() => checkedSpeakingCorrections(text, [item], { weekNumber: 1 }));
const better = (text, item) => applyWritingEdits(text, written(text, item).accepted).text;

function keeps(reason, pairs) {
  for (const [text, corrected] of pairs) {
    const item = fix(text, corrected, 'This is wrong: use the correct form here.');
    assert.equal(correctFormReason(text, corrected, text), reason, corrected);
    const { accepted, rejected } = written(text, item);
    assert.deepEqual(accepted, [], corrected);
    assert.ok(rejected.length && rejected.every((refusal) => refusal.reason === reason && !leavesDoubt(refusal) && !isPossibleMistake(refusal)), `${corrected} ${JSON.stringify(rejected)}`);
    assert.equal(speakingCorrectionDropReason(item, text, 1), reason, corrected);
    assert.deepEqual(spoken(text, item), [], corrected);
  }
}
const silent = (pairs) => { for (const [text, corrected] of pairs) assert.equal(correctFormReason(text, corrected, text), null, corrected); };

test('A: a repeated verb without a subject is refused', () => {
  keeps(SHARED_ADJECTIVE, [
    ['I was tired but very happy.', 'I was tired but was very happy.'],
    ['She felt nervous at first, and proud at the end.', 'She felt nervous at first, and felt proud at the end.'],
    ['I feel sorry for that quiet man with his book, and very grateful to Rosa.', 'I feel sorry for that quiet man with his book, and feel very grateful to Rosa.'],
    ['The film was long but very good.', 'The film was long but was very good.'],
    ['He looks tired and sad.', 'He looks tired and looks sad.'],
  ]);
});

test('A: small edits are refused too', () => {
  const text = 'I was tired but very happy. She felt nervous at first, and proud at the end.';
  for (const [before, after] of [['tired but', 'tired but was'], ['but', 'but was'], ['but very happy', 'but was very happy'], ['very happy', 'was very happy'], ['and proud', 'and felt proud'], ['first, and', 'first, and felt'], ['proud', 'felt proud']]) {
    assert.equal(correctFormReason(before, after, text), SHARED_ADJECTIVE, after);
    assert.equal(correctFormReason(before, after, text, text.indexOf(before)), SHARED_ADJECTIVE, after);
  }
});

test('A: a missing verb is still corrected', () => {
  for (const [text, corrected] of [['I went home and very tired.', 'I went home and was very tired.'], ['My brother lives in Leeds and very happy there.', 'My brother lives in Leeds and is very happy there.']]) {
    assert.equal(better(text, fix(text, corrected)), corrected);
    assert.ok(spoken(text, fix(text, corrected)).length > 0, text);
  }
  silent([
    ['I was tired yesterday but very happy now.', 'I was tired yesterday but am very happy now.'],
    ['I was at home and very tired.', 'I was at home and was very tired.'],
    ['He was happy, went home and very tired.', 'He was happy, went home and was very tired.'],
  ]);
});

test('B: a place that needs no article keeps none', () => {
  keeps(PLACE_WITHOUT_ARTICLE, [
    ['My grandfather was in hospital for a week.', 'My grandfather was in the hospital for a week.'],
    ['He was in hospital in June.', 'He was in the hospital in June.'],
    ['My father was in hospital that year.', 'My father was in the hospital that year.'],
    ['They took her to hospital.', 'They took her to the hospital.'],
    ['She is at school every morning.', 'She is at the school every morning.'],
    ['I was at university.', 'I was at the university.'],
    ['They sent him to prison for two years.', 'They sent him to the prison for two years.'],
    ['I went to bed early.', 'I went to the bed early.'],
    ['I go to work at eight.', 'I go to the work at eight.'],
    ['I was at home on Monday.', 'I was at the home on Monday.'],
  ]);
});

test('B: not when the next words say which one, and not for another place or article', () => {
  silent([
    ['He was in hospital near my house.', 'He was in the hospital near my house.'],
    ['I was at school that my sister liked.', 'I was at the school that my sister liked.'],
    ['I was at school where I work.', 'I was at the school where I work.'],
    ['He was in hospital in Leeds.', 'He was in the hospital in Leeds.'],
    ['I went to school next to my house.', 'I went to the school next to my house.'],
    ['I work in hospital.', 'I work in the hospital.'],
    ['I went to bank.', 'I went to the bank.'],
    ['He was in hospital.', 'He was in a hospital.'],
    ['I am in school.', 'I am in the school.'],
  ]);
  const text = 'He went to hospital yesterday and she go to bed.';
  const item = fix(text, 'He went to the hospital yesterday and she goes to bed.', 'Use goes with she.');
  assert.equal(better(text, item), 'He went to hospital yesterday and she goes to bed.');
});

test('C: a correct conditional with Had, Were or Should stays', () => {
  keeps(INVERTED_CONDITIONAL, [
    ['Had I caught that first plane, I would have missed the party.', 'If I had caught that first plane, I would have missed the party.'],
    ['Had my brother asked me, I would have helped.', 'If my brother had asked me, I would have helped.'],
    ['Were I rich, I would travel more.', 'If I were rich, I would travel more.'],
    ['Should you need help, call me.', 'If you need help, call me.'],
    ['Should you have any questions, please write to me.', 'If you have any questions, please write to me.'],
    ['I would have called had I known.', 'I would have called if I had known.'],
  ]);
});

test('C: a wrong form, a question and a reported question are not protected', () => {
  silent([
    ['Had I know the answer, I would have told you.', 'If I had known the answer, I would have told you.'],
    ['Should you needs help, call me.', 'If you need help, call me.'],
    ['Were you tired yesterday?', 'Was you tired yesterday?'],
    ['Should you go to the doctor?', 'If you go to the doctor?'],
    ['He asked me what should I do.', 'He asked me what I should do.'],
    ['I would like to know what should I do.', 'I would like to know what I should do.'],
  ]);
  const text = 'Had I know the answer, I would have told you.';
  const item = fix('Had I know', 'Had I known', 'Use had + past participle: had known.');
  assert.equal(better(text, item), 'Had I known the answer, I would have told you.');
  assert.equal(spoken(text, item).length, 1);
});

test('C: another real mistake in the same sentence is still corrected', () => {
  const why = 'Use would have + past participle for an unreal past result: would have happened.';
  const text = 'Had I caught that first plane, none of this would happen.';
  const fixed = 'Had I caught that first plane, none of this would have happened.';
  for (const [before, after] of [[text, 'If I had caught that first plane, none of this would have happened.'], ['none of this would happen', 'none of this would have happened']]) {
    assert.equal(better(text, fix(before, after, why)), fixed);
    const heard = spoken(text, fix(before, after, why));
    assert.equal(heard.length, 1, before);
    assert.equal(text.replace(heard[0].original, heard[0].corrected_sentence), fixed);
  }
  // A past habit is still protected, and so is a result that is true now.
  for (const habit of ['We would eat at my grandmother\'s house every Sunday.', 'Had I studied more, I would be a doctor now.']) {
    const changed = habit.replace('would eat', 'would have eaten').replace('would be', 'would have been');
    assert.equal(speakingCorrectionDropReason(fix(habit, changed, why), habit, 1), 'week_structure_correct');
  }
});

test('C: no full stop between the two halves, but two real sentences are still split', () => {
  for (const text of ['Had he seen me, he would have laughed.', 'Should you need help, you can call me.', 'Had I known, I would have come.']) {
    assert.deepEqual(sentenceBoundaryCorrections(text), [], text);
    const comma = text.indexOf(',');
    const next = text[comma + 2].toUpperCase();
    const split = fix(text, `${text.slice(0, comma)}. ${next}${text.slice(comma + 3)}`, 'Use a full stop between two complete sentences.');
    assert.equal(correctFormReason(text, split.corrected_sentence, text), INVERTED_CONDITIONAL);
    assert.deepEqual(written(text, split).accepted, []);
    assert.deepEqual(spoken(text, split), []);
  }
  assert.ok(sentenceBoundaryCorrections('I saw him at the pool, he was very happy.').length > 0);
  assert.ok(sentenceBoundaryCorrections('Had he seen me, he would have laughed, he was a funny man.').length > 0);
});

test('a correct text goes from 4 to 5 when the AI made these changes', async () => {
  const text = `${MARKS_ANSWERS.find(({ id }) => id === 'writing-strong').text}\n\nMy father was in hospital that year. Had he seen me swim, he would have laughed.`;
  const approve = { chat: { completions: { create: async ({ messages }) => {
    const { edits } = JSON.parse(messages[1].content.slice(messages[1].content.indexOf('\n') + 1));
    return { choices: [{ message: { content: JSON.stringify({ edits: edits.map(({ id }) => ({ id, original_correct: 'no', corrected_correct: 'yes', same_meaning: 'yes' })) }) } }], usage: {} };
  } } } };
  const why = 'This is a mistake: use the correct form.';
  const areas = Object.fromEntries(['content', 'communicative_achievement', 'organisation', 'language'].map((key) => [key, { score: key === 'language' ? 4 : 5, strength: '', improvement: '' }]));
  const corrections = [fix('and very grateful to Rosa', 'and feel very grateful to Rosa', why), fix('was in hospital', 'was in the hospital', why), fix('Had he seen me swim', 'If he had seen me swim', why)];
  const { validated } = await quiet(() => verifiedWritingFeedback(approve, { corrections, areas }, text, { weekNumber: 1 }, { proposalsComplete: true }));
  assert.deepEqual(validated.allCorrections, []);
  assert.equal(validated.possibleMistake, false);
  assert.equal(validated.areas.language.score, 5);
});
