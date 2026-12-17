// Task 42 · 5: "This week's grammar" ticks a structure only when the learner
// used it correctly. A failed attempt shows "You tried X here: <the fixed
// sentence>", and praise never quotes a structure that also needed a fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import { specificSpeakingComment, targetGrammarChecklist } from '../../lib/b1b2/speaking-quality.mjs';
import { learnerErrorRepairs } from '../../lib/curriculum/learner-error-repairs.mjs';
import { weekGrammarStructures } from '../../lib/curriculum/week-grammar.mjs';
import { planLinesForWeek } from '../../lib/curriculum/phrase-error-finders.mjs';

const fixesFor = (text, weekNumber) => learnerErrorRepairs(text, {
  weekNumber, structures: weekGrammarStructures(weekNumber), planLines: planLinesForWeek(weekNumber),
});
const row = (list, form) => list.find((item) => item.form === form);

test('Week 3: a failed have to is "You tried", never a tick', () => {
  const text = "Welcome to the flat. First, we have cleaned the bathroom every Saturday. You mustn't make noise. You don't have come to the kitchen every evening. My advice is you should buying a blanket.";
  const list = targetGrammarChecklist(text, '', 3, fixesFor(text, 3));
  assert.deepEqual(row(list, 'have to'), { form: 'have to', used: false, tried: 'First, we have to clean the bathroom every Saturday.' });
  assert.equal(row(list, "don't have to").tried, "You don't have to come to the kitchen every evening.");
  assert.equal(row(list, 'should').tried, 'My advice is you should buy a blanket.');
  assert.equal(row(list, "mustn't").used, true);
});

test('Week 3: a correct have to elsewhere is still not ticked when another have to was fixed', () => {
  const text = 'I have to cook on Mondays. We have cleaned the kitchen every Saturday.';
  const list = targetGrammarChecklist(text, '', 3, fixesFor(text, 3));
  assert.equal(row(list, 'have to').used, false);
  assert.match(row(list, 'have to').tried, /We have to clean the kitchen every Saturday\./);
});

test('Week 3: a correct answer ticks every form it uses and shows no "tried"', () => {
  const text = "You have to clean the bathroom on Saturdays. You mustn't smoke inside. You don't have to cook with us, but you can.";
  const list = targetGrammarChecklist(text, '', 3, fixesFor(text, 3));
  for (const form of ['have to', "mustn't", "don't have to", 'can']) {
    assert.equal(row(list, form).used, true, form);
    assert.equal(row(list, form).tried, undefined, form);
  }
});

test('Week 4 (F30 wording): must to follow is tried once, with the fixed sentence', () => {
  const text = 'In a hospital or on the road, people must to follow the rules.';
  const fixes = [{ original: 'must to follow', corrected_sentence: 'must follow' }];
  const list = targetGrammarChecklist(text, 'should, must, have to', 4, fixes);
  assert.deepEqual(row(list, 'must'), { form: 'must', used: false, tried: 'In a hospital or on the road, people must follow the rules.' });
  assert.equal(list.filter((item) => item.tried).length, 1);
});

test('Week 17: a broken past modal is tried, a correct one is ticked', () => {
  const text = 'I should have went to bed earlier. I could have called you.';
  const fixes = [{ original: 'should have went', corrected_sentence: 'should have gone' }];
  const list = targetGrammarChecklist(text, '', 17, fixes);
  assert.equal(row(list, 'should have').tried, 'I should have gone to bed earlier.');
  assert.equal(row(list, 'could have').used, true);
  assert.equal(row(list, 'might have').used, false);
});

test('Week 21 and Week 30: forms come from the week, and untouched fixes do not mark a form', () => {
  const text = 'Unless it rain, we will go. It is bound to be busy.';
  const fixes = [{ original: 'it rain', corrected_sentence: 'it rains' }];
  // The fix is to the verb after unless, not to unless itself.
  const w21 = targetGrammarChecklist(text, '', 21, fixes);
  assert.equal(row(w21, 'unless').used, true);
  const broken = targetGrammarChecklist('Unless rain, we go.', '', 21, [{ original: 'Unless rain', corrected_sentence: 'Unless it rains' }]);
  assert.equal(row(broken, 'unless').tried, 'Unless it rains, we go.');
  const w30 = targetGrammarChecklist(text, '', 30, fixes);
  assert.equal(row(w30, 'bound to').used, true);
  assert.equal(row(w30, 'bound to').tried, undefined);
});

test('Week 2: a fix away from the form leaves the form ticked', () => {
  const text = "I'm going to visit my aunt. My brother go to school.";
  const fixes = [{ original: 'My brother go', corrected_sentence: 'My brother goes' }];
  const list = targetGrammarChecklist(text, '', 2, fixes);
  assert.equal(row(list, 'going to').used, true);
});

test('praise never quotes a fixed span or names a tried structure', () => {
  const transcript = 'We have cleaned the bathroom every Saturday. I love the flat.';
  const corrections = [{ original: 'we have cleaned', corrected_sentence: 'we have to clean' }];
  assert.equal(specificSpeakingComment('You used "we have cleaned" well.', transcript, { corrections }), false);
  assert.equal(specificSpeakingComment('Good use of have to: "I love the flat".', transcript, { corrections, triedForms: ['have to'] }), false);
  assert.equal(specificSpeakingComment('You said "I love the flat" naturally.', transcript, { corrections, triedForms: ['have to'] }), true);
});
