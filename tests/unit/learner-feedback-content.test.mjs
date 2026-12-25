/**
 * Content gate for learner-facing grammar feedback, across ALL weeks.
 * Any weeks-*-details.json bundle present in the repository is audited, so
 * weeks 5–32 are held to the same rules the moment they are authored.
 *
 *   1. notes (reason, whyNot, acceptedWhy) are at most three sentences;
 *  2. a note never repeats the full sentence shown above it, except a short
 *      accepted-answer example after "Tip:";
 *   3. no "you can also say …" aside unless the item accepts another answer;
 *   4. praise generation does not throw for any authored answer.
 *  5. "Correct + tip": an accepted alternative in a different form family
 *      carries an acceptedWhy note explaining why it is right; no note sends
 *      the learner back to the key or tells them to practise another form.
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
import { learnerGrammarPraise, LEARNER_GRAMMAR_REASONS, practisedForm } from '../../lib/curriculum/learner-grammar-reasons.mjs';
import { LEARNER_GRAMMAR_ALTERNATIVES, markLearnerGrammarAnswer } from '../../lib/curriculum/learner-grammar-marking.mjs';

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

test('the content check requires an explanatory note for a different accepted form', () => {
  const item = { id: 'WX-T10', rule: 'used-to-would', prompt: 'Every summer, my grandfather ___ us fishing.', key: 'would take', accepted: ['took'] };
  const missing = auditGrammarItem(item);
  assert.equal(missing.length, 1);
  assert.match(missing[0], /WX-T10/);
  assert.match(missing[0], /took/);
  assert.match(missing[0], /explaining why it is right/);
  assert.deepEqual(auditGrammarItem({ ...item, acceptedWhy: { took: 'The past simple also describes a repeated action in the past.' } }), []);
  assert.equal(auditGrammarItem({ ...item, acceptedWhy: { took: 'took' } }).length, 1);
  // A same-family alternative (contraction, reordering, synonym) needs no note.
  assert.deepEqual(auditGrammarItem({ ...item, accepted: ['used to take'] }), []);
  const shrunk = { id: 'WX-T11', rule: 'past-perfect', prompt: 'She ___ already ___.', key: "hadn't slept", accepted: ['had not slept'] };
  assert.deepEqual(auditGrammarItem(shrunk), []);
  const newWeekOneItem = { ...item, id: 'W1-Z9' };
  assert.equal(auditGrammarItem(newWeekOneItem).length, 1);
});

test('the content check rejects accepted-answer notes that send the learner back to the key', () => {
  const item = { id: 'WX-T12', rule: 'used-to-would', prompt: 'Every summer, my grandfather ___ us fishing.', key: 'would take', accepted: ['took'] };
  for (const note of ['Also practise: would take.', 'Use would take instead.', 'You should use the other form.']) {
    const issues = auditGrammarItem({ ...item, acceptedWhy: { took: note } });
    assert.equal(issues.length, 1, note);
    assert.match(issues[0], /tells the learner to use another form/);
  }
});

test('every authored accepted-answer note explains the accepted answer and never names the other form to practise', () => {
  for (const item of byId.values()) {
    for (const [answer, note] of Object.entries(item.acceptedWhy ?? {})) {
      assert.doesNotMatch(note, /also practise|practise\s*:|use the (?:other|key|target)|instead|rather than|so we use|you should use/iu, `${item.id}: ${answer}`);
      assert.notEqual(note.trim().toLocaleLowerCase('en-GB'), String(answer).trim().toLocaleLowerCase('en-GB'), `${item.id}: ${answer}`);
    }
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

test('drove and were driving are both Correct', () => {
  const item = byId.get('W1-G1');
  assert.ok(item, 'W1-G1 must exist');
  assert.equal(markLearnerGrammarAnswer(item, 'were driving'), true);
  assert.equal(markLearnerGrammarAnswer(item, 'drove'), true);
  assert.match(learnerGrammarPraise(item, 'drove'), /^The past simple is also correct after while/);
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
  assert.match(feedback, /^You used the past simple: knew\. Tip: /);
  assert.doesNotMatch(feedback, /You used the past perfect/);
});

test('two-gap feedback shows the words between the gaps', () => {
  for (const [id, answer, phrase] of [
    ['W3-G5', ['Can', 'borrow'], 'can I borrow'],
    ['W3-E3', ['could', 'ask'], 'could I ask'],
    ['W4-G5', ['was', 'made'], 'was your car made'],
    ['W4-G5', ['is', 'made'], 'is your car made'],
  ]) {
    // The marking route passes the parts joined; a restored answer keeps them apart.
    for (const given of [answer, answer.join(' ... ')]) {
      assert.match(learnerGrammarPraise(byId.get(id), given), new RegExp(`^You used [^:]+: ${phrase}\\b`), `${id}: ${given}`);
    }
  }
});

// Pilot: W4-V2 praised "the past perfect" for "If I had more money", and W4-G4
// praised the present perfect for "Breakfast's not included".
const PRAISED_AS = [
  ['W4-V2', 'had', 'a conditional sentence: had'],
  ['W4-G4', "'s not included", "the present passive: 's not included"],
  ['W4-G4', "isn't included", "the present passive: isn't included"],
  ['W4-G1', "'s held", "the present passive: 's held"],
  ['W4-E1', "'s grown", "the present passive: 's grown"],
  ['W1-V4', "'s worked", "the present perfect: 's worked"],
  ['W2-V3', "didn't use to", "a form for past habits and states: didn't use to"],
  ['W2-F1', "I'll tell you when I know the results.", 'the present simple after a time word: when I know'],
  ['W2-R2', "I'll phone you as soon as I finish work.", 'the present simple after a time word: as soon as I finish'],
  ['W2-F3', "We're going to the cinema tonight.", "the present continuous: We're going"],
  ['W2-G4', "won't come", "will: won't come"],
  ['W3-L2', 'Who takes', 'the correct word order in a question: who takes'],
  ['W3-C2', "don't have to", "don’t have to when something is not necessary: don't have to"],
  ['W3-G2', "don't have to bring", "don’t have to when something is not necessary: don't have to bring"],
  ['W4-L6', 'the busiest', 'a superlative to compare one thing with all the others: the busiest'],
];
// Meaning questions, and answers whose own note already names the form.
const NOT_LABELLED = [['W3-M2', 'not allowed'], ['W4-M4', "No: who started it doesn't matter here"], ['W3-C6', "can't"], ['W3-C6', "aren't allowed to"], ['W3-VF3', "wasn't able to"]];

const grammarItemsOf = () => JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url), 'utf8'))
  .weeks.flatMap((week) => week.grammar.practice.items);

test('praise names the grammar the learner used', () => {
  for (const [id, answer, form] of PRAISED_AS) {
    assert.ok(learnerGrammarPraise(byId.get(id), answer).startsWith(`You used ${form}`), `${id}: ${learnerGrammarPraise(byId.get(id), answer)}`);
  }
  const all = grammarItemsOf(); // Meaning items have no rule, so byId leaves them out.
  for (const [id, answer] of NOT_LABELLED) assert.doesNotMatch(learnerGrammarPraise(all.find((item) => item.id === id), answer), /^You used/, id);
});

test('our own model answer is always praised with the rule of its item', () => {
  for (const item of grammarItemsOf()) {
    if (item.step === 'Use it') continue;
    const line = learnerGrammarPraise(item, item.key);
    const named = /^You used (.+?): /.exec(line ?? '')?.[1];
    if (!item.rule) { assert.equal(named, undefined, item.id); continue; }
    if (item.rule === 'comparatives') continue;
    // "going to" and "the present continuous" are the short names in praise.
    assert.ok(named && practisedForm(item.rule).startsWith(named), `${item.id}: ${line}`);
  }
});
