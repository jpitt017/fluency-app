/**
 * Content gate for learner-facing grammar feedback, across ALL weeks.
 * Any weeks-*-details.json bundle present in the repository is audited, so
 * weeks 5–32 are held to the same rules the moment they are authored.
 *
 *   1. notes (reason, whyNot, acceptedWhy) are at most three sentences;
 *   2. a note never repeats the full sentence shown above it;
 *   3. no "you can also say …" aside unless the item accepts another answer;
 *   4. praise generation does not throw for any authored answer.
 *   5. "Correct + tip": an accepted alternative whose form family differs from
 *      the item's target form carries an acceptedWhy tip naming this week's
 *      form (the six pilot decision-3 items are exempt).
 * Synthetic items are fed through the same audit to prove the failure path.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  auditGrammarItem,
  auditGrammarItems,
  countSentences,
  grammarItemsOfBundle,
} from '../../lib/curriculum/learner-feedback-check.mjs';
import { learnerGrammarPraise, LEARNER_GRAMMAR_REASONS } from '../../lib/curriculum/learner-grammar-reasons.mjs';
import { LEARNER_GRAMMAR_ALTERNATIVES, markLearnerGrammarAnswer, nearlyRightGrammarFeedback } from '../../lib/curriculum/learner-grammar-marking.mjs';

const CURRICULUM = fileURLToPath(new URL('../../supabase-b1-b2/content/curriculum/', import.meta.url));
const bundleFiles = readdirSync(CURRICULUM).filter((name) => /^weeks-.*details\.json$/.test(name));
assert.ok(bundleFiles.length >= 1, 'expected at least one weeks-*-details.json bundle');

const bundles = bundleFiles.map((name) => JSON.parse(readFileSync(join(CURRICULUM, name), 'utf8')));
const byId = new Map();
for (const bundle of bundles) for (const item of grammarItemsOfBundle(bundle)) byId.set(item.id, item);

const extraAlternatives = new Map(Object.entries(LEARNER_GRAMMAR_ALTERNATIVES));

test('every discovered details bundle is audited (weeks 1–4+ present)', () => {
  assert.ok(bundleFiles.includes('weeks-01-04-details.json'), 'weeks 1–4 bundle must be present and audited');
  assert.ok(grammarItemsOfBundle(bundles[0]).length >= 90, 'weeks 1–4 bundle holds the full grammar item set');
});

test('AUTHORED CONTENT: every grammar note in every weeks bundle ≤ 3 sentences, repeats nothing, aside only with alternatives', () => {
  const issues = auditGrammarItems(bundles, { extraAlternatives });
  assert.deepEqual(issues, []);
});

test('AUTHORED CONTENT: learner reason overrides also ≤ 3 sentences and repeat no full sentence', () => {
  const norm = (value) => String(value ?? '').toLowerCase().replace(/[.,;:!?()'"“”‘’…\-–—]/g, '').replace(/\s+/g, ' ').trim();
  const issues = [];
  for (const [id, reason] of Object.entries(LEARNER_GRAMMAR_REASONS)) {
    const sentences = countSentences(reason);
    if (sentences > 3) issues.push(`${id}: override has ${sentences} sentences`);
    const item = byId.get(id);
    if (item) {
      const repeated = norm(learnerSentence(item));
      if (repeated && norm(reason).includes(repeated)) issues.push(`${id}: override repeats the full sentence`);
    }
  }
  assert.deepEqual(issues, []);
});

function learnerSentence(item) {
  if (!item?.prompt || item?.key === undefined) return '';
  let sentence = String(item.prompt);
  if (Array.isArray(item.key)) {
    let index = 0;
    sentence = sentence.replace(/___(?:\s*\([^)]*\))?/g, () => {
      const part = item.key[index];
      index += 1;
      return typeof part === 'string' ? part : '';
    });
  } else {
    sentence = sentence.replace(/___(?:\s*\([^)]*\))?/, String(item.key));
  }
  const normalized = sentence.replace(/\s+/g, ' ').trim();
  return normalized.split(' ').filter(Boolean).length >= 4 ? normalized : '';
}

test('the content check FAILS on a note longer than three sentences', () => {
  const item = { id: 'WX-T1', rule: 'past-simple-finished', prompt: 'I ___ to Leeds.', key: 'moved' };
  const issues = auditGrammarItem({ ...item, reason: 'First sentence here. Second sentence here. Third sentence here. Fourth sentence here.' });
  assert.equal(issues.length, 1);
  assert.match(issues[0], /4 sentences/);
  // and passes on three
  assert.deepEqual(auditGrammarItem({ ...item, reason: 'First sentence here. Second sentence here. Third sentence here.' }), []);
});

test('the content check FAILS on a note that repeats the full sentence shown above it', () => {
  const item = { id: 'WX-T2', rule: 'past-simple-finished', prompt: 'I ___ to Leeds in 2023.', key: 'moved' };
  const issues = auditGrammarItem({ ...item, reason: 'Use the past simple. I moved to Leeds in 2023.' });
  assert.equal(issues.length, 1);
  assert.match(issues[0], /repeats the full sentence/);
});

test('the content check FAILS on a "you can also say" aside without an accepted alternative', () => {
  const item = { id: 'WX-T3', rule: 'past-simple-finished', prompt: 'I ___ to Leeds in 2023.', key: 'moved', accepted: [] };
  const issues = auditGrammarItem({ ...item, reason: 'Use the past simple. You can also say I had moved to Leeds in 2023.' });
  assert.equal(issues.length, 1);
  assert.match(issues[0], /aside/);
  // accepted alternative (content or learner-side map) clears the aside
  assert.deepEqual(auditGrammarItem({ ...item, accepted: ['I moved house in 2023.'], reason: 'You can also say I moved house in 2023.' }), []);
  const viaMap = auditGrammarItem({ ...item, reason: 'You can also say I moved house in 2023.' }, { extraAlternatives: new Map([['WX-T3', ['I moved house in 2023.']]]) });
  assert.deepEqual(viaMap, []);
});

test('the content check FAILS a non-target accepted alternative with no tip naming this week’s form', () => {
  // used-to-would item whose alternative is the past simple — a second form to practise.
  const item = { id: 'WX-T10', rule: 'used-to-would', prompt: 'Every summer, my grandfather ___ us fishing.', key: 'would take', accepted: ['took'] };
  // A non-target alternative without a tip is flagged, naming the alternative.
  const missing = auditGrammarItem(item);
  assert.equal(missing.length, 1);
  assert.match(missing[0], /WX-T10/);
  assert.match(missing[0], /took/);
  assert.match(missing[0], /no tip naming this week's form/);
  // A tip naming this week's form clears the failure.
  assert.deepEqual(auditGrammarItem({ ...item, acceptedWhy: { took: 'Also practise: would take.' } }), []);
  // A tip that merely repeats the alternative is not a tip.
  const junk = auditGrammarItem({ ...item, acceptedWhy: { took: 'took' } });
  assert.equal(junk.length, 1);
  assert.match(junk[0], /no tip/);
  // A same-family alternative (contraction, reordering, synonym) never needs a tip.
  const contraction = { ...item, accepted: ['used to take'] };
  assert.deepEqual(auditGrammarItem(contraction), []);
  const shrunk = { id: 'WX-T11', rule: 'past-perfect', prompt: 'She ___ already ___.', key: "hadn't slept", accepted: ['had not slept'] };
  assert.deepEqual(auditGrammarItem(shrunk), []);
  // A new Weeks 1–4 item follows the rule even though the six pilot
  // decision-3 items are exempt from it.
  const newWeekOneItem = { ...item, id: 'W1-Z9' };
  assert.equal(auditGrammarItem(newWeekOneItem).length, 1);
});

test('the content check keeps the six pilot decision-3 exemptions, whatever their acceptedWhy', () => {
  const exempt = [
    { id: 'W1-E3', rule: 'present-perfect-experience', prompt: 'She ___ (work) here since 2019.', key: 'has worked', accepted: ['has been working'], acceptedWhy: { 'has been working': 'has been working' } },
    { id: 'W2-V1', rule: 'present-perfect-experience', prompt: 'I ___ in this city since 2021.', key: "'ve lived", accepted: ["'ve been living"] },
    { id: 'W2-E3', rule: 'time-clauses-present-simple', prompt: 'Call me after you ___ (land).', key: 'land', accepted: ["'ve landed"] },
    { id: 'W3-C6', rule: 'prohibition-mustnt', prompt: 'Passengers ___ use their phones during take-off.', key: "mustn't", accepted: ["can't"] },
    { id: 'W2-F2', rule: 'present-continuous-arrangement', prompt: "I can't come on Saturday. I will visit my parents. We arranged it last week.", key: "I'm visiting my parents.", accepted: ["I can't come on Saturday. I'm visiting my parents. We arranged it last week."] },
    { id: 'W2-R2', rule: 'time-clauses-present-simple', prompt: 'Finish work, then phone you. (as soon as)', key: "I'll phone you as soon as I finish work.", accepted: ["As soon as I finish work, I'll phone you."] },
  ];
  for (const item of exempt) {
    assert.deepEqual(auditGrammarItem(item), [], `${item.id} must stay exempt`);
  }
});

test('sentence counter handles abbreviations and decimals', () => {
  assert.equal(countSentences('The train leaves at 7 p.m. It is late.'), 2);
  assert.equal(countSentences('It costs 3.50 euros. Bring cash.'), 2);
  assert.equal(countSentences('The train leaves at 7 p.m. and arrives at 9.'), 1);
  assert.equal(countSentences('No punctuation at all just words'), 1);
  assert.equal(countSentences('One. Two. Three. Four.'), 4);
});

test('praise generation does not throw for any authored answer in any discovered bundle', () => {
  for (const item of byId.values()) {
    const answers = [item.key, ...(Array.isArray(item.accepted) ? item.accepted.flat(Infinity) : [])];
    for (const answer of answers) {
      if (answer === undefined || answer === null) continue;
      assert.doesNotThrow(() => learnerGrammarPraise(item, answer));
    }
  }
});

test('W2-E3 form box teaches the target (present simple after a time word) and notes the accepted alternative', () => {
  const item = byId.get('W2-E3');
  assert.ok(item, 'W2-E3 must exist');
  assert.equal(item.formBox?.pattern, 'present simple after a time word');
  assert.match(item.formBox?.example ?? '', /after you land/);
  assert.match(item.formBox?.line ?? '', /'ve landed is also accepted/);
  assert.doesNotMatch(item.formBox?.line ?? '', /past participle/);
  assert.doesNotMatch(item.formBox?.pattern ?? '', /past participle/);
  assert.doesNotMatch(item.formBox?.example ?? '', /have landed/);
  // Both the target and the accepted alternative still mark Correct.
  assert.equal(markLearnerGrammarAnswer(item, 'land'), true);
  assert.equal(markLearnerGrammarAnswer(item, "'ve landed"), true);
});

test('drove is Nearly with the label naming the past simple; were driving is Correct', () => {
  const item = byId.get('W1-G1');
  assert.ok(item, 'W1-G1 must exist');
  assert.equal(markLearnerGrammarAnswer(item, 'were driving'), true);
  assert.equal(markLearnerGrammarAnswer(item, 'drove'), false);
  const feedback = nearlyRightGrammarFeedback(item, 'drove');
  assert.match(feedback, /^drove is the past simple\./);
  assert.match(feedback, /were driving\.$/);
  assert.match(learnerGrammarPraise(item, 'were driving'), /^You used the past continuous: were driving — /);
});

test('were driving praise shows the whole verb form; had known praise shows "had known", not only the participle', () => {
  const gapItem = byId.get('W1-G1');
  assert.match(learnerGrammarPraise(gapItem, 'were driving'), /were driving/);
  const fixItem = byId.get('W1-F3');
  assert.match(learnerGrammarPraise(fixItem, 'I had known her for years before we worked together.'), /: had known — /);
  assert.doesNotMatch(learnerGrammarPraise(fixItem, 'I had known her for years before we worked together.'), /: known — /);
});

test('the past simple alternative of a past-perfect item is labelled past simple, never past perfect', () => {
  const item = byId.get('W1-F3');
  const feedback = learnerGrammarPraise(item, 'I knew her for years before we worked together.');
  assert.match(feedback, /^You used the past simple: knew — /);
  assert.doesNotMatch(feedback, /You used the past perfect/);
});
