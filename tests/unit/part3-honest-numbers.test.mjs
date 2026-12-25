import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPart3Feedback } from '../../lib/b1b2/part3-feedback.mjs';
import { part3TurnFacts } from '../../lib/b1b2/speaking-plan.mjs';
import { oneLineSpeakingFeedback, savedSpeakingSummary } from '../../lib/curriculum/portfolio-speaking.mjs';
import { discussAndDecideForWeek } from '../../lib/curriculum/discuss-decide.mjs';

/** Pilot check: "You asked 12 questions" (none asked) and "0 options" (two named). */
const syllabus = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/two-stage-syllabus.json', 'utf8'));
const say = (...turns) => turns.map((content) => ({ role: 'user', content }));
/** Every sentence of the feedback that is about what the learner did. */
const shown = (feedback) => [feedback.strength, feedback.nextStep, feedback.discourseTip, part3TurnFacts(feedback)].join(' ');

// No question here, but many sentences and clauses start like one.
const NO_QUESTIONS = say(
  'What I like is the first idea. When we have time, is the best moment to go.',
  'How I see it, will be fun. Which is why, can work for everybody. Do it together, is better.',
  'Where we live, are many people. Who wants to come, should come. Would be nice.',
);

test('a learner who asked nothing is never told a number of questions', () => {
  for (const week of syllabus.weeks) {
    const { options } = discussAndDecideForWeek(week);
    const feedback = buildPart3Feedback({ conversation: NO_QUESTIONS, options });
    assert.equal(feedback.questionsAsked, 0, `week ${week.number}`);
    assert.doesNotMatch(shown(feedback), /\d|You asked|no questions/i, `week ${week.number}`);
  }
});

test('only question marks count, and a doubled mark is one question', () => {
  const asked = (...turns) => buildPart3Feedback({ conversation: say(...turns) }).questionsAsked;
  assert.equal(asked('What do you think?', 'I like it. Do you agree? Why?'), 3);
  assert.equal(asked('Really??', 'You like it?!'), 2);
  assert.equal(asked('What do you think'), 0);
  assert.equal(part3TurnFacts({ questionsAsked: 1, mentionedOptions: [], decisionChecked: true }), 'You asked 1 question; decision checked: yes.');
  assert.equal(part3TurnFacts({ questionsAsked: 0, mentionedOptions: ['museum', 'beach'] }), 'You talked about: museum, beach; decision checked: not yet.');
  assert.equal(part3TurnFacts({}), 'Decision checked: not yet.');
});

test('the feedback never says how many options, in any week', () => {
  for (const week of syllabus.weeks) {
    const { options } = discussAndDecideForWeek(week);
    for (const count of [0, 1, 2, 5]) {
      const turns = options.slice(0, count).map((option) => `I think ${option} is good.`);
      const feedback = buildPart3Feedback({ conversation: say('I am not sure.', ...turns), options });
      const said = options.reduce((text, option) => text.replaceAll(option, ''), shown(feedback));
      assert.doesNotMatch(said, /\b\d+ (?:of the )?options?\b|none by name/i, `week ${week.number}, ${count} named`);
      assert.equal('optionsIntroduced' in feedback, false);
    }
  }
});

test('counts in older saved feedback are not shown again', () => {
  assert.equal(savedSpeakingSummary({ summary: 'You asked 12 questions to keep the discussion moving.' }), '');
  assert.equal(savedSpeakingSummary({ summary: 'You discussed 2 of the options: museum, beach.' }), 'You talked about museum, beach.');
  assert.equal(savedSpeakingSummary({ summary: 'You kept the discussion moving with 2 questions.' }), 'You kept the discussion moving with 2 questions.');
  assert.equal(oneLineSpeakingFeedback({ summary: 'You asked 1 question to keep the discussion moving.' }), '');
});
