// Week 5 around the checker: its own rules, the prompts, the level guard, the
// targets, the "Use it" checks and typed answers. Week 5 itself stays closed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildSpeakingSystemPrompt, buildWritingSystemPrompt } from '../../lib/b1b2/feedback-schema.ts';
import { buildGrammarUseItSystemPrompt } from '../../lib/b1b2/grammar-use-it-feedback.ts';
import { buildSentenceSystemPrompt } from '../../lib/b1b2/week-sentence-feedback.ts';
import { withTenseAfterSaidKept } from '../../lib/b1b2/correct-english-guard.mjs';
import { LEVEL_RULES_PROMPT_BLOCK, levelRulesPromptBlock } from '../../lib/b1b2/level-guard.mjs';
import { targetGrammarChecklist } from '../../lib/b1b2/speaking-quality.mjs';
import { findWeekGrammarCandidates } from '../../lib/b1b2/week-grammar-candidates.mjs';
import { checkGrammarUseItTarget } from '../../lib/curriculum/grammar-use-it-target-check.mjs';
import { prioritiseGrammarUseItFeedback } from '../../lib/curriculum/grammar-use-it-priority.mjs';
import { weekGrammarBrief, weekGrammarStructures } from '../../lib/curriculum/week-grammar.mjs';
import { STRUCTURE_PROFILES } from '../../lib/curriculum/week-grammar-profiles.mjs';
import { filterTaskMatchingGrammarIdeas, plainGrammarTargetsForWeek } from '../../lib/curriculum/week-writing-support.mjs';

test('Modals of deduction has its own rules, not the Week 3 rules', () => {
  assert.deepEqual(weekGrammarStructures(5), ['Modals of deduction', 'Reported statements']);
  const { text } = weekGrammarBrief(5);
  assert.doesNotMatch(text, /have to|should|obligation/i);
  assert.match(text, /might, may or could = it is possible/);
  assert.match(text, /never change: [^\n]*"You must log in\."[^\n]*"It will be the postman\."/);
  assert.ok(weekGrammarStructures(3).some((name) => name.startsWith('modal verbs (must, have to')));
});

test('no profile calls the present after said a mistake', () => {
  for (const [name, profile] of Object.entries(STRUCTURE_PROFILES)) for (const { error, correction } of profile.commonErrors) {
    assert.doesNotMatch(error, /\bsaid (?:that )?(?:he|she|it) is\b/i, `${name}: ${error} → ${correction}`);
  }
  const reported = STRUCTURE_PROFILES['Reported statements'];
  assert.ok(reported.correctExamples.includes('She said she is tired.') && reported.correctExamples.includes('She said that she was tired.'));
  assert.ok(reported.commonErrors.some((item) => item.error === 'She said me that she was tired.'));
});

test('Week 20 says that both tenses are correct when the fact is still true', () => {
  const name = weekGrammarStructures(20).find((item) => /reported speech/.test(item));
  const profile = STRUCTURE_PROFILES[name];
  assert.match(profile.description, /both tenses are correct when the fact is still true/);
  assert.doesNotMatch(`${name} ${profile.description}`, /^Backshift the tense|tense backshift/);
  // One clear mistake in each example: only one word is different.
  for (const { error, correction } of profile.commonErrors) {
    const [a, b] = [error.split(' '), correction.split(' ')];
    assert.equal(a.length, b.length);
    assert.equal(a.filter((word, i) => word !== b[i]).length, 1, error);
  }
});

test('the finders send Week 5 mistakes to the AI, and leave these sentences alone', () => {
  for (const text of ["It mustn't be true.", 'It can be the battery.', 'She said me that she was tired.', 'She told that it was fake.', 'It must to be a scam.']) assert.equal(findWeekGrammarCandidates(text, 5).length, 1, text);
  for (const text of ['It must be a scam.', 'You must log in.', "It mustn't be late.", "It mustn't be longer than 180 words.", 'It can be difficult to find the problem.', 'It will be the postman.',
    'She said she is tired.', 'She said she was tired.', 'I was told that it was fake.', 'She told that story well.', 'It must need a new battery.']) assert.deepEqual(findWeekGrammarCandidates(text, 5), [], text);
});

test('the level guard allows guesses and reported statements from Week 5 on', () => {
  for (const week of [null, undefined, 1, 2, 3, 4]) assert.equal(levelRulesPromptBlock(week), LEVEL_RULES_PROMPT_BLOCK);
  const prompts = (week) => [levelRulesPromptBlock(week), buildWritingSystemPrompt('British', { weekNumber: week }), buildSpeakingSystemPrompt('Talk.', 'British', { weekNumber: week }),
    buildSentenceSystemPrompt(week), buildGrammarUseItSystemPrompt(false, week), buildGrammarUseItSystemPrompt(true, week)];
  for (const week of [5, 6, 20, 32]) for (const prompt of prompts(week)) {
    assert.match(prompt, /modals of deduction/);
    assert.match(prompt, /reported statements with said \(that\) and told \+ person/);
  }
  for (const week of [1, 4]) for (const prompt of prompts(week)) assert.doesNotMatch(prompt, /deduction|reported statement/i);
});

test('the prompts for typed answers accept both tenses after said', () => {
  for (const prompt of [buildSentenceSystemPrompt(5), buildGrammarUseItSystemPrompt(false, 5)]) {
    assert.match(prompt, /both tenses are correct: "She said she is tired" and "She said she was tired"/);
    assert.match(prompt, /"You must log in" is a correct rule/);
  }
  assert.match(buildSpeakingSystemPrompt('Talk.', 'British', { weekNumber: 5 }), /must be when you are almost sure/);
});

test('writing targets and saved sentences for Week 5', () => {
  const lines = plainGrammarTargetsForWeek(5, 'Modals of deduction');
  assert.equal(lines.length, 3);
  assert.doesNotMatch(lines.join(' '), /have to|should|deduction/);
  assert.match(lines.join(' '), /It must be… because…/);
  assert.deepEqual(filterTaskMatchingGrammarIdeas(['It might be a scam.', 'She said that it was fake.', 'You must log in.', 'I like tea.'], 5), ['It might be a scam.', 'She said that it was fake.']);
});

test('the speaking list counts a guess, not a rule', () => {
  const used = (text) => targetGrammarChecklist(text, '', 5).filter((row) => row.used).map((row) => row.form);
  assert.deepEqual(used('You must log in. You must be careful. I could swim. You may go.'), []);
  assert.deepEqual(used("It must be a scam. It might be real. It may be my bank. It could be the battery. It can't be true."), ['must be', 'might be', 'may be', 'could be', "can't be"]);
  assert.deepEqual(used('You must be tired. It might need a new battery.'), ['must be', 'might be']);
});

test('Use it checks: a guess with a reason', () => {
  const met = (answer) => checkGrammarUseItTarget({ targetCheck: 'deduction-with-reason', answer }).met;
  for (const answer of ['It must be a scam because the link looks strange.', "It can't be my bank. They never ask for a password.", 'She might be driving, so she may not answer.', 'It could be the battery, as the phone is old.', 'It must need a new battery because it is old.']) assert.ok(met(answer), answer);
  for (const answer of ['It must be a scam.', 'You must log in because it is a rule.', 'It must to be a scam because it is strange.', 'It is a scam because the link looks strange.', 'Must be a scam because the link is strange.', 'I must be there because I work there.']) assert.equal(met(answer), false, answer);
});

test('Use it checks: a reported statement', () => {
  const met = (answer) => checkGrammarUseItTarget({ targetCheck: 'reported-statement', answer }).met;
  for (const answer of ['She said she is tired.', 'She said she was tired.', 'He said that the link was fake.', 'My brother told me that it was a scam.', "Ana told my mum she's ill.", 'I was told that it was fake. He said it was real.']) assert.ok(met(answer), answer);
  for (const answer of ['She said me that she was tired.', 'She told that it was fake.', 'She told a story.', 'She is tired.', 'She said hello.']) assert.equal(met(answer), false, answer);
});

const check = (answer, corrected, point, weekNumber = 5) => prioritiseGrammarUseItFeedback({ target: "must, might or can't for a guess", answer, weekNumber, feedback: { target: point, otherPoints: [], corrected } });

test('typed answers: Must be a scam becomes It must be a scam', () => {
  // Alone, it can be a note, so the AI must agree.
  assert.equal(check('Must be a scam.', 'Must be a scam.', '').feedback.corrected, 'Must be a scam.');
  for (const suggestion of ['It must be a scam.', 'It must be a scam!']) {
    const result = check('Must be a scam.', suggestion, 'Add it.');
    assert.equal(result.feedback.corrected, 'It must be a scam.');
    assert.equal(result.knownError, true);
    assert.match(result.feedback.target, /start with a subject/);
  }
  assert.equal(check('I got a strange message. Must be a scam.', 'I got a strange message. Must be a scam.', '').feedback.corrected, 'I got a strange message. It must be a scam.');
});

test('typed answers: the other clear mistakes, even when the model missed them', () => {
  for (const [answer, result] of [
    ['It must to be a scam.', 'It must be a scam.'], ["I don't believe it. It mustn't be true.", "I don't believe it. It can't be true."],
    ['She said me that she was tired.', 'She told me that she was tired.'], ['She told that it was fake.', 'She said that it was fake.'],
  ]) {
    assert.equal(check(answer, answer, '').feedback.corrected, result);
    assert.equal(check(answer, result, '').feedback.corrected, result);
  }
  for (const modal of ['might', 'may', 'could']) {
    assert.equal(check("My phone won't turn on. It can be the battery.", `My phone won't turn on. It ${modal} be the battery.`, '').feedback.corrected, `My phone won't turn on. It ${modal} be the battery.`);
  }
  assert.equal(check('She said me that she is tired.', 'She told me that she was tired.', 'Use the past after said: she was tired.').feedback.corrected, 'She told me that she is tired.');
});

test('typed answers: correct English is not wrong because the model changed it', () => {
  for (const [answer, suggestion, point] of [
    ['She said she is tired.', 'She said she was tired.', 'After said, use the past: she was tired.'],
    ['It can be the battery.', 'It might be the battery.', 'Use might be for a guess, not can be.'],
    ['It will be the postman.', 'It must be the postman.', 'Use must be for a guess, not will be.'],
    ["It can't be a scam.", "It mustn't be a scam.", "Use mustn't be, not can't be."],
    ["It mustn't be late.", "It can't be late.", "Use can't be, not mustn't be."],
  ]) {
    const result = check(answer, suggestion, point);
    assert.equal(result.feedback.corrected, answer);
    assert.equal(result.onlyCorrectEnglish, true);
    assert.equal(result.knownError, false);
  }
  assert.equal(check('She said she is tired.', 'She said she was tired.', 'After said, use the past: she was tired.', 2).onlyCorrectEnglish, true, 'also in Weeks 1–4 (A)');
  assert.equal(withTenseAfterSaidKept('She said she is tired.', 'She said she was tired.'), 'She said she is tired.');
  assert.equal(withTenseAfterSaidKept('She said she is hapy.', 'She said she was happy.'), 'She said she is happy.');
  assert.equal(withTenseAfterSaidKept('Yesterday I go home.', 'Yesterday I went home.'), 'Yesterday I went home.');
});

test('typed answers in Weeks 1–4 do not get the new corrections', () => {
  for (const answer of ['Must be a scam.', "It mustn't be true.", 'She said me that she was tired.', 'She told that it was fake.']) for (const week of [1, 2, 3, 4, null]) {
    assert.equal(check(answer, answer, '', week).feedback.corrected, answer);
  }
});

test('Week 5 is still a draft', () => {
  const { weeks } = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/week-content-status.json', 'utf8'));
  assert.equal(weeks.find((row) => row.week === 5).status, 'draft');
});
