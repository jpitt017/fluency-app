import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { knownOptionPhrase } from '../../lib/b1b2/part3-option-phrase.mjs';
import { teacherDateTime } from '../../lib/b1b2/teacher-date.mjs';
import { buildPart3Feedback } from '../../lib/b1b2/part3-feedback.mjs';
import { part3PartnerLines, part3TurnFacts } from '../../lib/b1b2/speaking-plan.mjs';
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
  assert.equal(part3TurnFacts({ questionsAsked: 1, mentionedOptions: [], decisionChecked: true }), 'You asked 1 question. You checked the decision with your partner.');
  assert.equal(part3TurnFacts({ questionsAsked: 0, mentionedOptions: ['museum', 'beach'] }), 'You talked about the museum and the beach. Next time, check the decision with your partner.');
  assert.equal(part3TurnFacts({}), 'Next time, check the decision with your partner.');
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

test('"Talking with your partner" shows only the phrases the learner used', () => {
  const lines = (...turns) => part3PartnerLines(buildPart3Feedback({ conversation: say(...turns), options: ['a food market', 'museum'] }));
  const one = lines('I think the food market is best. The museum is expensive.');
  assert.equal(one.used, 'You used: “I think”.');
  assert.equal(one.tryNextTime, '“I think the food market is best” → “So, shall we go with the food market?”');
  assert.equal(one.facts, 'You talked about the food market and the museum. Next time, check the decision with your partner.');
  assert.equal(one.tip, 'Next time, say which option suits the goal best and give one short reason.');
  assert.equal(lines('I think it is good. So, shall we go with the museum?').used, 'You used: “I think” and “So, shall we go with”.');
  assert.equal(lines('The museum is nice.').used, '', 'no phrase used: no line');
  // An option nobody has talked about yet keeps "a".
  assert.equal(lines('Hello.').tryNextTime, '“So, shall we go with a food market?”');
});

test('no week shows a phrase count, a slash or a repeated "You talked about"', () => {
  for (const week of syllabus.weeks) {
    const { options } = discussAndDecideForWeek(week);
    for (const count of [0, 1, 2, 5]) {
      const lines = part3PartnerLines(buildPart3Feedback({ conversation: say('I like it.', ...options.slice(0, count).map((option) => `I think ${option} is good.`)), options }));
      assert.doesNotMatch(Object.values(lines).join(' '), /×| \/ |decision checked|Try next time|the (?:a|an|the)\b|the it\b/i, `week ${week.number}`);
      assert.doesNotMatch(lines.tip, /You talked about/);
    }
  }
});

test('"the" for a known option; plurals, activities and names stay correct', () => {
  for (const [option, expected] of [
    ['a food market', 'the food market'], ['an evening class', 'the evening class'], ['museum', 'the museum'],
    ['the cheapest phone that works well', 'the cheapest phone that works well'],
    ['quiet hours', 'the quiet hours'], ['solar panels on every roof', 'solar panels on every roof'], ['more parks and green spaces', 'more parks and green spaces'],
    ['chat to neighbours', 'chatting to neighbours'], ['volunteering', 'volunteering'], ['Hyde Park', 'Hyde Park'], ['Book a café for lunch', 'booking a café for lunch'],
  ]) assert.equal(knownOptionPhrase(option), expected);
  const suggestion = (turn) => part3PartnerLines(buildPart3Feedback({ conversation: say(turn), options: ['a food market'] })).tryNextTime;
  assert.match(suggestion("Let's go with London."), /shall we go with London\?”$/);
  assert.match(suggestion("Let's choose it."), /shall we go with it\?”$/);
  assert.match(suggestion("Let's go for a food market."), /shall we go with the food market\?”$/);
});

test('older saved Part 3 feedback is shown in the new way, and the saved row is not changed', () => {
  const saved = Object.freeze({
    phraseLine: "You used: I think ×2; That's a good point, but ×0; So, shall we go with ×1 / Try next time: “It is good” → “That's a good point, but it is good.”",
    discourseTip: 'You talked about the museum. Next time, compare it with another option and say which one is better.',
    questionsAsked: 0, mentionedOptions: ['museum'], decisionChecked: true,
  });
  const expected = {
    used: 'You used: “I think” and “So, shall we go with”.',
    tryNextTime: "“It is good” → “That's a good point, but it is good.”",
    facts: 'You talked about the museum. You checked the decision with your partner.',
    tip: 'Next time, compare your option with another one and say which one is better.',
  };
  assert.deepEqual(part3PartnerLines(saved), expected);
  assert.deepEqual(part3PartnerLines({ ...saved, keyPhrases: [{ phrase: 'I think', count: 2 }, { phrase: "That's a good point, but", count: 0 }, { phrase: 'So, shall we go with', count: 1 }] }), expected);
  assert.equal(part3PartnerLines({ phraseLine: 'You used: I think ×0; So, shall we go with ×0 / Try next time: Next time, try: “So, shall we go with the beach?”' }).used, '');
  assert.equal(part3PartnerLines({ discourseTip: 'You mentioned 0 options (none by name); bring in another option such as the beach.' }).tip, 'Next time, bring in another option such as the beach.');
  assert.deepEqual(part3PartnerLines(null).used, '');
});

test('the feedback card uses these lines, with "Try next time:" and "Tip:" on their own lines', () => {
  const card = readFileSync('components/b1b2/SpeakingFeedbackDetails.tsx', 'utf8');
  assert.match(card, /<p><strong>Try next time:<\/strong> \{partnerLines\.tryNextTime\}<\/p>/);
  assert.match(card, /<p><strong>Tip:<\/strong> \{partnerLines\.tip\}<\/p>/);
  assert.doesNotMatch(card, /Discourse tip|part3Feedback\.phraseLine/);
});

test('teacher pages show British dates in Madrid time', () => {
  assert.equal(teacherDateTime('2026-12-25T19:13:03Z'), '25 December 2026, 20:13');
  assert.equal(teacherDateTime('2026-07-01T22:05:00Z'), '2 July 2026, 00:05', 'summer time, and midnight is 00');
  assert.equal(teacherDateTime('not a date'), '');
  for (const file of ['TeacherConsoleClient', 'TeacherFeedbackComposer', 'IssueList']) {
    const source = readFileSync(`components/b1b2/${file}.tsx`, 'utf8');
    assert.match(source, /teacherDateTime\(/, file);
    assert.doesNotMatch(source, /toLocale(?:Date|Time)?String/, file);
  }
});

const CHECKS = [
  'Shall we go with the museum?', 'So shall we go with the museum because it is cheap', 'Do you agree?', 'Are you happy with that?', "Let's choose the museum.", 'Let’s choose the museum',
  'Should we choose the museum or the beach?', "I agree, let's go with the beach.", 'I think we should choose the museum.', 'Shall we visit the museum?',
  'We can choose the museum if you agree.', 'Do you agree that the museum is best?', 'Is that OK with you?', 'Does that sound good?', 'Is the museum our final choice?',
  'So we agree on the museum?', 'Agreed?', "Why don't we go for the museum?", 'No let\'s choose the beach', 'Shall we go with that one?',
  'Are you agree?', 'So are you agree with the museum', 'Are we agree?', 'Are we going with the museum?', 'Are we going to choose the museum?',
  'I suggest we go to the museum.', 'I suggest going to the museum.', 'What about choosing the museum?', 'What about going to the museum?', 'How about choosing the museum?',
];
const NOT_CHECKS = [
  'I agree.', 'Yes, I agree with you.', 'We agree.', 'We agree on the museum.', 'Agreed.', 'We agreed.', 'Our decision is the museum.', 'This is our final choice.', 'We need to decide together.',
  'I am happy with that.', 'What should we choose?', 'Which museum should we choose for the trip?', "Let's talk about the museum.", 'Shall we compare the museum with the beach?',
  "Let's go for the next option.", "Let's choose one.", "I don't think we should choose the museum.", 'Why do you agree?', 'Do you agree that museums are boring?', 'I think the museum is fun.',
  'I am agree.', "I'm agree with you.", 'We are agree with the museum.', 'Are we going to talk about the museum?', 'What about the museum?', 'How about the museum?',
  'Why are you agree?', 'Are you agree that museums are boring?', 'What are we going to choose?', 'I suggest we talk about the museum.', 'What about talking about the museum?', 'What about choosing one?',
];

test('the decision is checked only by a question or a suggestion to the partner', () => {
  const options = ['museum', 'beach', 'a food market'];
  const feedbackFor = (...turns) => buildPart3Feedback({ conversation: say('What do you think?', ...turns), options });
  for (const turn of CHECKS) {
    const feedback = feedbackFor(turn);
    assert.equal(feedback.decisionChecked, true, turn);
    assert.equal(feedback.strength, 'You asked your partner for opinions and checked the decision.', turn);
    assert.match(part3PartnerLines(feedback).facts, /You checked the decision with your partner\.$/, turn);
    assert.doesNotMatch(feedback.nextStep, /check that your partner agrees/, turn);
  }
  for (const turn of NOT_CHECKS) {
    const feedback = feedbackFor(turn);
    assert.equal(feedback.decisionChecked, false, turn);
    assert.doesNotMatch(feedback.strength, /checked the decision/, turn);
    assert.match(part3PartnerLines(feedback).facts, /Next time, check the decision with your partner\.$/, turn);
    assert.match(feedback.nextStep, /check that your partner agrees/, turn);
  }
  const partnerOnly = [...say('I agree.'), { role: 'assistant', content: 'Shall we go with the museum? Do you agree?' }];
  assert.equal(buildPart3Feedback({ conversation: partnerOnly, options }).decisionChecked, false, 'the partner\'s question is not the learner\'s');
});

test('the decision rule works with the options of every week', () => {
  for (const week of syllabus.weeks) {
    const { options } = discussAndDecideForWeek(week);
    for (const option of options) {
      const phrase = knownOptionPhrase(option);
      const checked = (turn) => buildPart3Feedback({ conversation: say(turn), options }).decisionChecked;
      for (const turn of [`Shall we go with ${phrase}?`, `Let's choose ${phrase}.`]) assert.equal(checked(turn), true, `week ${week.number}: ${turn}`);
      for (const turn of [`I agree, ${phrase} is good.`, `We agree on ${phrase}.`, `Our decision is ${phrase}.`]) assert.equal(checked(turn), false, `week ${week.number}: ${turn}`);
    }
  }
});

test('saved "checked the decision" is shown only when the saved turns did it', () => {
  const feedback = Object.freeze({ summary: 'You asked your partner for opinions and checked the decision.', part3Feedback: { mentionedOptions: ['museum'] } });
  const turns = (...said) => said.map((transcript) => ({ transcript }));
  assert.equal(savedSpeakingSummary(feedback, turns('What do you think?', 'I agree.')), 'You asked your partner for opinions.');
  assert.equal(oneLineSpeakingFeedback(feedback, turns('What do you think?', 'I agree.')), 'You asked your partner for opinions.');
  assert.equal(savedSpeakingSummary(feedback, turns('What do you think?', 'Shall we visit the museum?')), feedback.summary);
  assert.equal(savedSpeakingSummary(feedback), feedback.summary, 'no saved turns: nothing to judge it by');
});
