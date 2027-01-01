// A Week 1 speaking answer got an incomplete correction. Each rule has wrong
// sentences and correct sentences that must not change, in weeks 1–32, in
// speaking and in writing. All sentences are invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { learnerErrorRepairs } from '../../lib/curriculum/learner-error-repairs.mjs';
import { checkedSpeakingCorrections } from '../../lib/b1b2/speaking-quality.mjs';
import { applyAllCorrections, rankTryTwoFixes } from '../../lib/b1b2/speaking-corrections.mjs';
import { collectWritingEdits } from '../../lib/b1b2/writing-edits.mjs';
import { dedupeFixes, finalFixExplanation } from '../../lib/b1b2/feedback-display.mjs';
import { weekGrammarStructures } from '../../lib/curriculum/week-grammar.mjs';
import { planLinesForWeek } from '../../lib/curriculum/phrase-error-finders.mjs';

const WEEKS = Array.from({ length: 32 }, (_, index) => index + 1);
const bare = (sentence) => sentence.replace(/[,.?!]/g, '').replace(/\s+/g, ' ').trim();
const proposals = (pairs) => pairs.map(([original, corrected_sentence]) => ({ original, corrected_sentence, explanation: 'Use the correct form here.', error_category: 'tense', severity: 'moderate' }));
const spoken = (text, week, model = []) => checkedSpeakingCorrections(text, proposals(model), { weekNumber: week });
const better = (text, week, model = []) => applyAllCorrections(text, spoken(text, week, model)).text;
const fixes = (text, model = [], week = 1) => dedupeFixes(rankTryTwoFixes(spoken(text, week, model), {})).map((fix) => `${fix.before} → ${fix.after}`);
const written = (text, week, model = []) => collectWritingEdits(text, proposals(model), { weekNumber: week }).accepted.filter((edit) => edit.kind !== 'capital');
const writtenBetter = (text, week, model = []) => [...written(text, week, model)].sort((a, b) => b.at - a.at)
  .reduce((value, edit) => value.slice(0, edit.at) + edit.corrected_sentence + value.slice(edit.end), text);
const ruleIds = (text, week, channel) => learnerErrorRepairs(text, { weekNumber: week, structures: weekGrammarStructures(week), planLines: planLinesForWeek(week), channel }).map((item) => item.rule_id);

/** `pairs` is [the learner's words, the better version]; `stay` must not change. */
function checkRule(id, { pairs, stay }) {
  test(`${id}: the errors are corrected in every week, in speaking and in writing`, () => {
    for (const [said, fixed] of pairs) {
      for (const week of WEEKS) {
        assert.equal(better(said, week), fixed, `week ${week}`);
        assert.equal(better(bare(said), week), bare(fixed), `week ${week}, no punctuation`);
        assert.equal(writtenBetter(said, week), fixed, `week ${week}, writing`);
        assert.ok(ruleIds(said, week, 'speaking').includes(id), said);
      }
    }
  });
  test(`${id}: correct English stays in every week, in speaking and in writing`, () => {
    for (const sentence of [...stay, ...pairs.map(([, fixed]) => fixed)]) {
      for (const text of new Set([sentence, bare(sentence)])) {
        for (const week of WEEKS) {
          for (const channel of ['speaking', 'writing']) assert.deepEqual(ruleIds(text, week, channel), [], `week ${week}, ${channel}: ${text}`);
          assert.deepEqual(spoken(text, week).map((item) => item.corrected_sentence), [], `week ${week}: ${text}`);
        }
      }
      for (const week of WEEKS) assert.deepEqual(written(sentence, week).map((item) => item.corrected_sentence), [], `week ${week}: ${sentence}`);
    }
  });
  test(`${id}: the explanation is a sentence learners can read`, () => {
    for (const [said] of pairs) {
      for (const item of learnerErrorRepairs(said, { weekNumber: 1 })) assert.equal(finalFixExplanation(item.explanation, item.original, item.corrected_sentence), item.explanation);
    }
  });
}

checkRule('habit-present-simple', {
  pairs: [
    ['I usually am reading in the garden and drinking tea.', 'I usually read in the garden and drink tea.'],
    ['We always are cooking together and watching a film.', 'We always cook together and watch a film.'],
    ['She usually is waking up early and making breakfast.', 'She usually wakes up early and makes breakfast.'],
    ['I often am resting and reading.', 'I often rest and read.'],
    ['I usually am staying at home and cleaning the kitchen and then calling my sister.', 'I usually stay at home and clean the kitchen and then call my sister.'],
    ['They never are eating meat or drinking coffee.', 'They never eat meat or drink coffee.'],
    ['I usually am playing chess.', 'I usually play chess.'],
    // The second -ing word is an activity or has its own verb: it is right.
    ['I usually am enjoying reading and cooking.', 'I usually enjoy reading and cooking.'],
    ['I usually am doing yoga and swimming.', 'I usually do yoga and swimming.'],
    ['I usually am reading about travel and cooking.', 'I usually read about travel and cooking.'],
    ['I usually am resting at home and cooking is my hobby.', 'I usually rest at home and cooking is my hobby.'],
    ['I usually am reading and my brother is cooking dinner.', 'I usually read and my brother is cooking dinner.'],
    ['I often am buying food and cooking books.', 'I often buy food and cooking books.'],
  ],
  stay: ['I am reading in the garden and drinking tea.', 'I usually enjoy reading and cooking.', 'I usually read at home, listening to music and drinking tea.',
    'I am usually at home in the evening, cooking and cleaning.', 'I usually spend the evening reading and cooking dinner.', 'I always like walking and swimming.'],
});

test('habit-present-simple: one fix, and another correction between the two verbs is not lost', () => {
  const said = 'I usually am reading a book in home and drinking tea.';
  const wanted = 'I usually read a book at home and drink tea.';
  assert.deepEqual(fixes(said), ['I usually am reading a book in home and drinking → I usually read a book in home and drink']);
  for (const model of [[['in home', 'at home']], [[said, wanted]]]) {
    for (const week of WEEKS) {
      assert.equal(better(said, week, model), wanted, `week ${week}`);
      assert.equal(writtenBetter(said, week, model), wanted, `week ${week}, writing`);
    }
  }
  const plain = 'I usually am resting at home and drinking tea.';
  assert.equal(fixes(plain, [['am resting', 'rest'], ['drinking', 'drink']]).length, 1);
  assert.equal(fixes(plain, [[plain, 'I usually rest at home and drink tea.']]).length, 1);
});

checkRule('help-to-base-verb', {
  pairs: [
    ['Yoga helps me to sleeping better.', 'Yoga helps me to sleep better.'],
    ['Music helps us to feeling happy.', 'Music helps us to feel happy.'],
    ['My teacher helped me to understanding the news.', 'My teacher helped me to understand the news.'],
    ['The app helps people to learning new words.', 'The app helps people to learn new words.'],
    ['She helps my brother to doing his homework.', 'She helps my brother to do his homework.'],
    ['It helps me to sleeping well and waking up early.', 'It helps me to sleep well and wake up early.'],
    ['A bath helps me to feeling relax.', 'A bath helps me to feel relaxed.'],
  ],
  stay: ['Yoga helps me to sleep better.', 'Yoga helps me sleep better.', 'My coach helped me with training.', 'She helped us to training sessions in the city.',
    'I am used to working at night.', 'I look forward to feeling better.', 'Reading helps me to enjoy travelling and cooking.', 'He helped them to win something.', 'They helped the family to housing near the centre.'],
});

checkRule('feel-relaxed', {
  pairs: [
    ['I feel relax after a swim.', 'I feel relaxed after a swim.'],
    ['I like feeling relax at the weekend.', 'I like feeling relaxed at the weekend.'],
    ['She feels very relax and happy.', 'She feels very relaxed and happy.'],
    ['We felt more relax on the beach.', 'We felt more relaxed on the beach.'],
    ['Tea makes me feel relax.', 'Tea makes me feel relaxed.'],
  ],
  stay: ['I feel relaxed after a swim.', 'I relax at the weekend.', 'When I feel stressed, I relax at home.', 'It is a relaxing place.',
    'I feel good when I relax.', 'You can sit down and relax.', 'I feel that relax is the wrong word.', 'The music feels relaxing.'],
});

checkRule('walk-in-the-park', {
  pairs: [
    ['We go for a walk in park every Sunday.', 'We go for a walk in the park every Sunday.'],
    ['I went for a long walk with my dog in park.', 'I went for a long walk with my dog in the park.'],
    ['She goes for a run in forest after work.', 'She goes for a run in the forest after work.'],
    ['They go for a walk in city centre.', 'They go for a walk in the city centre.'],
    ['I like walking in park with my sister.', 'I like walking in the park with my sister.'],
    ['We had a picnic in park.', 'We had a picnic in the park.'],
  ],
  stay: ['We go for a walk in Hyde Park.', 'We went for a run in Central Park every day.', 'I go for a walk in Park Street.', 'We go for a walk in the park.', 'I go for a walk in a park near my house.',
    'I like a walk in parks and gardens.', 'There are walks in park areas near here.', 'Leave the car in park.', 'We went for a walk and left the car in park.', 'I go for a walk in town.', 'We went for a walk in Forest Hill.', 'I love to walk in nature.'],
});

test('walk-in-the-park: a name stays, also when the transcript has small letters', () => {
  for (const text of ['we go for a walk in hyde park', 'we go for a walk in park güell', 'we go for a walk in park lane']) {
    for (const week of WEEKS) assert.equal(better(text, week), text);
  }
});
