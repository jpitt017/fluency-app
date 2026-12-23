// Task 43: general meaning guards (F8 present → future, F7 dropped object),
// the F28 prompt rule, the practice-answer audit fixes and the F33 fixture.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { dropsObjectPronoun, falseCorrectionReason, presentMovedToFuture, swapsPossessiveAndArticle, swapsWordInFormFrame } from '../../lib/b1b2/false-correction-guard.mjs';
import { protectedPlanChunks, rewordsPlanPhrase } from '../../lib/b1b2/plan-phrase-guard.mjs';
import { checkedSpeakingCorrections } from '../../lib/b1b2/speaking-quality.mjs';
import { checkMainPoint } from '../../lib/b1b2/writing-feedback-quality.mjs';
import { GRAMMAR_CORRECTION_PROMPT } from '../../lib/b1b2/grammar-correction-prompt.mjs';
import { learnerErrorRepairs } from '../../lib/curriculum/learner-error-repairs.mjs';
import { outsideExpectedEdits } from '../../scripts/real-model-eval/matcher.mjs';
import { expectedPairs } from '../fixtures/speaking/task34c-real-model.mjs';
import { F28, F33, TASK42_FIXTURES } from '../fixtures/speaking/task42.mjs';
import { f25Transcript } from '../fixtures/speaking/hotfix41c.mjs';
import { text as f21Text } from '../fixtures/writing/f21-live-essay.mjs';

const item = (original, corrected_sentence, explanation = 'Fix the grammar here.') => ({ original, corrected_sentence, explanation, error_category: 'grammar', severity: 'moderate' });

test('present → future is a meaning change unless the sentence is about the future (F8)', () => {
  const f8 = "If I decide on the day, sometimes the places are full and we don't have nowhere to go.";
  assert.equal(falseCorrectionReason(f8, f8.replace("don't have nowhere", "won't have anywhere")), 'meaning_changed');
  assert.equal(falseCorrectionReason(f8, f8.replace('are full', 'will be full').replace("don't have nowhere", "won't have anywhere")), 'meaning_changed');
  assert.equal(presentMovedToFuture('She does her homework after dinner.', 'She will do her homework after dinner.'), true);
  // Correct English and real fixes stay allowed.
  for (const [before, after] of [
    ["don't have nowhere", "don't have anywhere"],
    ["Tomorrow I don't go to work.", "Tomorrow I won't go to work."],
    ["I promise I don't tell anyone.", "I promise I won't tell anyone."],
    ['Next year I am study in London.', 'Next year I will study in London.'],
    ['In two years I am finish my degree.', 'In two years I will finish my degree.'],
    ['If it rain, I stay home.', 'If it rains, I stay home.'],
    ['If I will have time, I visit you.', 'If I have time, I will visit you.'],
  ]) assert.equal(presentMovedToFuture(before, after), false, `${before} → ${after}`);
});

test('removing an object pronoun is a meaning change; swaps, resumptive pronouns and fillers are not (F7)', () => {
  for (const [before, after] of [
    ['And they are still finish it today', 'And they are still being finished today'],
    ['I help them every day', 'I help every day'],
    ['I want to help her today', 'I want to help today'],
    ['I finished it, and I liked it.', 'I finished and I liked it.'],
  ]) assert.equal(dropsObjectPronoun(before, after), true, `${before} → ${after}`);
  for (const [before, after] of [
    ['And they are still finish it today', 'And it is still being finished today'],
    ['they are still finish it today', 'they are still finishing it today'],
    ['put it in the cupboard', 'put them in the cupboard'],
    ['the film that I watched it yesterday', 'the film that I watched yesterday'],
    ['I like it the film', 'I like the film'],
    ['I clean it it every day', 'I clean it every day'],
    ['because it, er, Um, cause it does make sense.', 'because it does make sense.'],
    ['They clean it every week.', 'It is cleaned every week.'],
    ['My sister she works in a bank', 'My sister works in a bank'],
    ['It has many shops', 'There are many shops'],
    ['her mother cook', 'her mother cooks'],
  ]) assert.equal(dropsObjectPronoun(before, after), false, `${before} → ${after}`);
});

test('both guards apply to every week, in speaking and in writing', () => {
  const f8 = "If I decide on the day, sometimes the places are full and we don't have nowhere to go.";
  const f7 = 'It started in 1882. And they are still finish it today.';
  const wrong8 = item(f8, f8.replace("don't have nowhere", "won't have anywhere"), "Avoid a double negative: use won't have anywhere.");
  const right8 = item("don't have nowhere", "don't have anywhere", 'Avoid a double negative: use anywhere after a negative verb.');
  const wrong7 = item('And they are still finish it today', 'And they are still being finished today', 'Use the passive.');
  const right7 = item('they are still finish it today', 'they are still finishing it today', 'After are still, use the -ing form: finishing.');
  for (let week = 1; week <= 32; week += 1) {
    const s8 = checkedSpeakingCorrections(f8, [wrong8, right8], { weekNumber: week }).map((c) => c.corrected_sentence);
    const s7 = checkedSpeakingCorrections(f7, [wrong7, right7], { weekNumber: week }).map((c) => c.corrected_sentence);
    assert.ok(!s8.some((a) => /won't/.test(a)) && s8.some((a) => /don't have anywhere/.test(a)), `speaking F8, week ${week}`);
    assert.ok(!s7.some((a) => /being finished/.test(a)) && s7.some((a) => /finishing it/.test(a)), `speaking F7, week ${week}`);
  }
  // Writing takes no week: the guard is in checkMainPoint for every task.
  assert.deepEqual(checkMainPoint(wrong8, { learnerText: f8 }), { ok: false, reason: 'meaning_changed' });
  assert.deepEqual(checkMainPoint(wrong7, { learnerText: f7 }), { ok: false, reason: 'meaning_changed' });
  assert.equal(checkMainPoint(right8, { learnerText: f8 }).ok, true);
  assert.equal(checkMainPoint(right7, { learnerText: f7 }).ok, true);
});

test('F28: both correction prompts tell the model to keep the meaning, never a set phrase with another meaning', () => {
  assert.match(GRAMMAR_CORRECTION_PROMPT, /Keep the learner's meaning/);
  assert.match(GRAMMAR_CORRECTION_PROMPT, /set phrase or idiom that means something different/);
  const schema = fs.readFileSync(new URL('../../lib/b1b2/feedback-schema.ts', import.meta.url), 'utf8');
  assert.match(schema, /never swap their words for a set phrase or idiom with a different meaning/);
  // The example is generic, not the F28 fixture's phrase.
  assert.doesNotMatch(GRAMMAR_CORRECTION_PROMPT, /as a rule|for the rule/i);
});

test('practice-answer audit: the rules leave every writing-lab model answer unchanged, in every week', () => {
  const bank = JSON.parse(fs.readFileSync(new URL('../../supabase-b1-b2/content/curriculum/writing-lab-bank-draft.json', import.meta.url), 'utf8'));
  const texts = bank.tasks.flatMap((task) => [task.model, ...(task.plan ?? []).flatMap((step) => (step.starters ?? []).map((s) => s.example))]).filter((t) => typeof t === 'string' && t.trim());
  assert.ok(texts.length > 100);
  const edits = [];
  for (const text of texts) for (let week = 1; week <= 32; week += 1) {
    for (const r of learnerErrorRepairs(text, { weekNumber: week })) edits.push(`week ${week}: ${r.original} → ${r.corrected_sentence} (${r.rule_id})`);
  }
  assert.deepEqual([...new Set(edits)], []);
});

test('practice-answer audit: the four false edits stay fixed, and the real errors are still caught', () => {
  const pairs = (s, week = 10) => learnerErrorRepairs(s, { weekNumber: week }).map((r) => [r.original, r.corrected_sentence]);
  assert.deepEqual(pairs('I have some experience of welcoming visitors because I helped at a school fair last year.'), []);
  assert.deepEqual(pairs('I am writing about the outdoor music event held in our town last weekend.'), []);
  assert.deepEqual(pairs('I am writing about the evening communication course I completed last month.'), []);
  assert.deepEqual(pairs('It opened last spring, and it has quickly become a place where neighbours can meet.'), []);
  assert.deepEqual(pairs('Nevertheless, building more roads does not always solve congestion.'), []);
  assert.deepEqual(pairs('Planning meals does not have to mean following a strict timetable.'), []);
  // Still repaired:
  assert.ok(pairs('At my old school, we have many strict rules.').some(([b, a]) => b === 'we have' && a === 'we had'));
  assert.ok(pairs('Yesterday, I go to a small cafe near my house.').some(([b, a]) => b === 'I go' && a === 'I went'));
  assert.ok(pairs('I go there last spring with my sister.').some(([b, a]) => b === 'I go' && a === 'I went'));
  assert.ok(pairs('Strict rules is helpful when we need to be safe.').some(([b, a]) => b === 'rules is' && a === 'rules are'));
  assert.ok(pairs('Comfortable clothes makes you feel happier.').some(([b, a]) => b === 'clothes makes' && a === 'clothes make'));
});

test('F33: owner-supplied Week 4 Part 2 fixture, with ignored phrases outside both counts', () => {
  assert.equal(TASK42_FIXTURES.F33, F33);
  assert.equal(F33.week, 4);
  assert.equal(F33.expected.length, 11);
  assert.equal(F33.mustNotChange.length, 6);
  for (const phrase of [...F33.mustNotChange, ...F33.ignore]) assert.ok(F33.transcript.includes(phrase), phrase);
  for (const [wrong] of F33.expected) assert.ok(F33.transcript.includes(wrong), wrong);
  // The deterministic rules never touch a must-not-change phrase.
  for (const r of learnerErrorRepairs(F33.transcript, { weekNumber: 4 })) {
    for (const phrase of F33.mustNotChange) assert.ok(!phrase.toLowerCase().includes(r.original.toLowerCase()) || phrase === r.original, `${r.original} in ${phrase}`);
  }
  // Without the model, the rules find 9 of the 11 ("for see" since Task 48a);
  // "a amazing" and "Barcelona have" are left to the model.
  const kept = checkedSpeakingCorrections(F33.transcript, [], { weekNumber: 4 }).map((c) => c.original.toLowerCase());
  const ruleFound = F33.expected.filter(([wrong]) => kept.some((before) => wrong.toLowerCase().includes(before) || before.includes(wrong.toLowerCase())));
  assert.equal(ruleFound.length, 9);
  const spans = [...expectedPairs(F33), ...F33.ignore.map((wrong) => ({ wrong, accepted: [], ignore: true }))];
  const edited = F33.transcript.replace('go to the streets', 'take to the streets').replace('my town', 'my city')
    .replace('Sagrada Familia started', 'Sagrada Família was started').replace('one local tradition', 'a local tradition');
  const outside = outsideExpectedEdits(F33.transcript, edited, spans).map((e) => e.after);
  assert.equal(outside.length, 1);
  assert.match(outside[0], /a local tradition/);
});

test('F33 run 2: "one" → "a" is refused even when salvage narrows the edit to "First, one"', () => {
  const text = 'First, one local tradition is La Mercè festival. It is a amazing custom to watch!';
  // Eval 50251384975 run 2: the full rewrite was dropped, then salvage kept
  // only "First, one" → "First, a", which no longer showed the noun.
  for (const [before, after] of [['First, one', 'First, a'], ['one', 'a'], ['one local tradition', 'a local tradition'],
    ['First, one local tradition is La Mercè festival.', 'First, a local tradition is the La Mercè festival.']]) {
    assert.equal(falseCorrectionReason(before, after, text), 'meaning_changed', `${before} → ${after}`);
  }
  // Correct English and real fixes nearby still pass.
  for (const [before, after] of [['a amazing', 'an amazing'], ['one of the most nicest', 'one of the nicest'], ['a one', 'a one']]) {
    assert.equal(falseCorrectionReason(before, after, text), null, `${before} → ${after}`);
  }
  const wide = item('First, one local tradition is La Mercè festival.', 'First, a local tradition is the La Mercè festival.', 'Add the indefinite article.');
  const narrow = item('First, one', 'First, a', 'Say "a" instead of "one" here.');
  const amazing = item('a amazing custom', 'an amazing custom', "Use 'an' before a vowel sound.");
  for (let week = 1; week <= 32; week += 1) {
    const kept = checkedSpeakingCorrections(text, [wide, narrow, amazing], { weekNumber: week }).map((c) => c.corrected_sentence);
    assert.ok(!kept.some((a) => /\ba local tradition\b|^First, a$/.test(a)), `speaking, week ${week}: ${JSON.stringify(kept)}`);
    assert.ok(kept.some((a) => /an amazing/.test(a)), `speaking keeps "an amazing", week ${week}`);
  }
  assert.deepEqual(checkMainPoint(narrow, { learnerText: text }), { ok: false, reason: 'meaning_changed' });
});

test('F25: a conflicting wide edit loses its parallel half when the rule repair wins, in every week', () => {
  // Eval 50251384975 runs 1–2: the rule's "like relax" → "like relaxing" beat
  // "like relax and preparing" → "like to relax and prepare", but reconcile
  // kept "preparing" → "prepare", giving "like relaxing and prepare".
  const narrow = item('I like relax and preparing my clothes', 'I like relaxing and preparing my clothes', "After 'like' use gerund forms.");
  const wide = item('On Sundays I like relax and preparing my clothes for the week.', 'On Sundays I like to relax and prepare my clothes for the week.',
    "After 'like' the infinitive 'to relax' is required, and the parallel verb should also be in the infinitive form 'prepare'.");
  const shop = item('At weekends I usually am waking up late and then I often go to shopping with my friends.',
    'At weekends I usually wake up late and then I often go shopping with my friends.', "Use the simple present for habits and 'go shopping' without 'to'.");
  for (let week = 1; week <= 32; week += 1) {
    const kept = checkedSpeakingCorrections(f25Transcript, [narrow, wide, shop], { weekNumber: week }).map((c) => `${c.original} → ${c.corrected_sentence}`);
    assert.ok(!kept.some((k) => /→ .*\bprepare\b/.test(k)), `week ${week}: ${JSON.stringify(kept)}`);
    assert.ok(kept.some((k) => /like relaxing/.test(k)), `week ${week} keeps "like relaxing"`);
    // A wide edit's other pieces that are not joined by a coordinator stay.
    assert.ok(kept.some((k) => /go shopping/.test(k)), `week ${week} keeps "go shopping"`);
  }
});

test('F28: a model edit must not reword a plan phrase or a step signpost the learner said', () => {
  const t = F28.transcript;
  // Eval 50251384975: every rewording the real model made of F28's correct phrases.
  for (const [before, after] of [
    ["For the rule, you mustn't make loud noise after 10 o'clock in night because our neighbours work early.",
      "As a rule, you mustn't make loud noise after 10 o'clock at night because our neighbours work early."],
    ["For the rule, you mustn't make loud noise after 10 o'clock in night because our neighbours work early.",
      "According to the rule, you mustn't make a loud noise after 10 o'clock at night because our neighbours work early."],
    ['Something optional is cooking dinner together.', 'An optional activity is cooking dinner together.'],
    ['Something optional is cooking dinner together', 'Optionally, you can cook dinner together'],
    ['Something', 'An'], ['optional', 'optional activity'],
  ]) assert.equal(falseCorrectionReason(before, after, t), 'meaning_changed', `${before} → ${after}`);
  // F28's real errors, next to those phrases, are still fixed.
  for (const [before, after] of [['in night', 'at night'], ['we have cleaned', 'we have to clean'], ["don't have come", "don't have to come"],
    ["if you're needing", 'if you need'], ['what time you usually wake up', 'what time do you usually wake up'], ['on weekends', 'at the weekend']]) {
    assert.equal(rewordsPlanPhrase(before, after, t), false, `${before} → ${after}`);
  }
});

test('plan phrases come from every week 1–32; frames with a slot, and real errors around phrases, stay fixable', () => {
  const chunks = new Set(protectedPlanChunks());
  // Step labels and fixed lines from Weeks 1–4 routes and Weeks 5–32 lab topics,
  // comma openers from writing-lab starters, and the discourse markers.
  for (const phrase of ['something optional', 'a comparison', "i'd set off early", 'all in all', 'since then', 'gradually',
    'my prediction', 'my advice', 'the rule', 'on the other hand', 'in my opinion']) assert.ok(chunks.has(phrase), phrase);
  // Slotted frames are where learners' errors sit: not protected.
  for (const frame of ["i'm going to", 'it started in', "it's one of the most", 'i went to', 'look forward to', 'i have']) assert.ok(!chunks.has(frame), frame);
  const ok = [
    ['The Sagrada Familia started in 1882 by Antoni Gaudí.', 'started', 'was started'],
    ['The Gràcia area is one of the most nicest places.', 'the most nicest', 'the nicest'],
    ['In the end of the film, he dies.', 'In the end of the film', 'At the end of the film'],
    ['On my opinion, it is a good idea.', 'On my opinion', 'In my opinion'],
    ['Since then, I am living here for one year.', 'Since then, I am living', "Since then, I've been living"],
    ['Gradually, I get used to the new routine.', 'Gradually, I get', 'Gradually, I got'],
    ['For a comparison, Barcelona have many neighbourhoods.', 'For a comparison, Barcelona have', 'For a comparison, Barcelona has'],
    ["All in all, I'd recommend to visit Park Güell.", 'recommend to visit', 'recommend visiting'],
    ["I'm really look forward to finish the race.", "I'm really look forward to finish", "I'm really looking forward to finishing"],
  ];
  for (const [text, before, after] of ok) assert.equal(falseCorrectionReason(before, after, text), null, `${before} → ${after}`);
  const blocked = [
    // Task 48b: the learner said that they went.
    ['I went to stay at home most evenings.', 'went to stay at home', 'stayed at home'],
    ["All in all, I'd recommend it.", 'All in all', 'In conclusion'],
    ['My prediction, prices will rise.', 'My prediction', 'I predict that'],
    ['Er, the second question, should workplaces have dress codes?', 'the second question, should workplaces', 'Should workplaces'],
    // Week 4's plan tip (Grammar Plan, 22 Dec): "I'd set off early, because…".
    ["I'd set off early, because it gets busy.", "I'd set off early", "I'd leave early"],
  ];
  for (const [text, before, after] of blocked) assert.equal(falseCorrectionReason(before, after, text), 'meaning_changed', `${before} → ${after}`);
});

test('the plan-phrase guard applies to every week, in speaking and in writing', () => {
  const t = F28.transcript;
  const wrongRule = item("For the rule, you mustn't make loud noise after 10 o'clock in night because our neighbours work early.",
    "As a rule, you mustn't make loud noise after 10 o'clock at night because our neighbours work early.", 'Use at night.');
  const wrongOptional = item('Something optional is cooking dinner together.', 'An optional activity is cooking dinner together.', 'Use an activity noun.');
  const night = item('in night', 'at night', 'We say at night, not in night.');
  for (let week = 1; week <= 32; week += 1) {
    const kept = checkedSpeakingCorrections(t, [wrongRule, wrongOptional, night], { weekNumber: week }).map((c) => c.corrected_sentence);
    assert.ok(!kept.some((a) => /As a rule|optional activity|\bAn\b/.test(a)), `week ${week}: ${JSON.stringify(kept)}`);
    assert.ok(kept.some((a) => /at night/.test(a)), `week ${week} keeps "at night"`);
  }
  assert.deepEqual(checkMainPoint(wrongRule, { learnerText: t }), { ok: false, reason: 'meaning_changed' });
  assert.deepEqual(checkMainPoint(wrongOptional, { learnerText: t }), { ok: false, reason: 'meaning_changed' });
  assert.equal(checkMainPoint(night, { learnerText: t }).ok, true);
});

test('F28 run 2: a possessive is never swapped for an article, or back, unless a rule needs it', () => {
  const t = F28.transcript;
  const wrong = "For the rule, you mustn't make loud noise after 10 o'clock in night because our neighbours work early.";
  const swapped = "For the rule, you mustn't make loud noise after 10 o'clock at night because the neighbours work early.";
  assert.equal(falseCorrectionReason(wrong, swapped, t), 'meaning_changed');
  for (const [before, after] of [['our neighbours', 'the neighbours'], ['the neighbours', 'our neighbours'], ['my friend', 'a friend'],
    ['a friend', 'my friend'], ['their house', 'the house'], ['her bag', 'a bag'], ['the car', 'his car']]) {
    assert.equal(swapsPossessiveAndArticle(before, after), true, `${before} → ${after}`);
  }
  // Rule-backed repairs: a doubled determiner, and the body-part article.
  for (const [before, after] of [['the our exams', 'our exams'], ['a my friend', 'my friend'], ['I broke the arm', 'I broke my arm'],
    ['I wash the hair every day', 'I wash my hair every day'], ['in night', 'at night'], ['our neighbour work', 'our neighbours work']]) {
    assert.equal(swapsPossessiveAndArticle(before, after), false, `${before} → ${after}`);
  }
  for (let week = 1; week <= 32; week += 1) {
    const kept = checkedSpeakingCorrections(t, [item(wrong, swapped, 'Use at night.'), item('in night', 'at night', 'We say at night, not in night.')], { weekNumber: week })
      .map((c) => c.corrected_sentence);
    assert.ok(!kept.some((a) => /the neighbours/.test(a)) && kept.some((a) => /at night/.test(a)), `week ${week}: ${JSON.stringify(kept)}`);
  }
  assert.deepEqual(checkMainPoint(item(wrong, swapped, 'Use at night.'), { learnerText: t }), { ok: false, reason: 'meaning_changed' });
});

test('F21: in a form-error frame the learner\'s word changes form, never into another word', () => {
  // Eval 50267147704 run 2: "more funny" → "more enjoyable" swapped the word;
  // "more fun" is the minimal fix ("funnier" is already refused: it means comical).
  const wrong = item('the exercise is more funny when we share it.', 'the exercise is more enjoyable when we share it.', 'Use a stronger adjective.');
  const right = item('more funny', 'more fun', 'Fun is the word for enjoyable: more fun, not more funny.');
  assert.deepEqual(checkMainPoint(wrong, { learnerText: f21Text }), { ok: false, reason: 'meaning_changed' });
  assert.equal(checkMainPoint(right, { learnerText: f21Text }).ok, true);
  for (const [before, after] of [['more funny', 'more enjoyable'], ['very nice', 'very kind'], ['most pretty', 'most beautiful'], ['so boring', 'so dull']]) {
    assert.equal(swapsWordInFormFrame(before, after), true, `${before} → ${after}`);
  }
  // Form fixes of the learner's own word, irregular forms, and collocation fixes outside the frame pass.
  for (const [before, after] of [['more funny', 'more fun'], ['more quiet', 'quieter'], ['more good', 'better'], ['more bad', 'worse'],
    ['very flexibility', 'very flexible'], ['more motivate', 'more motivation'], ['most pretty', 'prettiest'], ['more easy', 'easier'],
    ['the most nicest', 'the nicest'], ['make exercise', 'do exercise'], ['so boring', 'so bored']]) {
    assert.equal(swapsWordInFormFrame(before, after), false, `${before} → ${after}`);
  }
  for (let week = 1; week <= 32; week += 1) {
    const kept = checkedSpeakingCorrections('We train together, and the exercise is more funny when we share it.', [wrong, right], { weekNumber: week })
      .map((c) => c.corrected_sentence);
    assert.ok(!kept.some((a) => /enjoyable/.test(a)), `week ${week}: ${JSON.stringify(kept)}`);
  }
});
