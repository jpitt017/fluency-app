import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildPart3Feedback,
  isTemplateOpening,
  helpfulPart3Fallback,
} from '../../lib/b1b2/part3-feedback.mjs';
import {
  decisionChangeReply,
  regulatePartnerReply,
} from '../../lib/b1b2/part3-partner-guard.mjs';

/**
 * Task 34c · C2, C3 and D2/D3/D6.
 *
 * Every case below is taken from the 12 December live retest: the phrase
 * counter missed "So, shall we go with", the "Try next time" rewrite changed
 * only punctuation, the option counter missed word forms and suggested an
 * option the learner had already discussed, the partner proposed a decision on
 * its second turn, used "That's a good point, but" when it agreed, and asked
 * "Anything else?" after being asked to finish.
 */

const OPTIONS = ['street market', 'museum', 'coastal walk', 'beach', 'historic town'];
const conversation = (...turns) => turns.map((content, index) => ({
  role: index % 2 === 0 ? 'user' : 'assistant',
  content,
}));

/* ------------------------------------------------------------------ C2 --- */

test('C2: the phrase counter finds "So, shall we go with" in the learner’s own words', () => {
  const feedback = buildPart3Feedback({
    conversation: conversation(
      'I think the street market is fun. So, shall we go with the street market?',
      'I like the market too, because it is lively. What would you like to compare?',
      "I'd also like the museum.",
    ),
    options: OPTIONS,
  });
  const decision = feedback.keyPhrases.find((item) => /shall we go with/i.test(item.phrase));
  assert.ok(decision, 'the decision phrase is counted');
  assert.equal(decision.count, 1);
  assert.match(feedback.phraseLine, /So, shall we go with ×1/);
});

test('C2: a leading "So," and a missing comma still count the decision phrase', () => {
  for (const turn of [
    'Shall we go with the beach',
    "So shall we go with the museum?",
    'So, shall we go with the coastal walk?',
  ]) {
    const feedback = buildPart3Feedback({ conversation: [{ role: 'user', content: turn }], options: OPTIONS });
    const decision = feedback.keyPhrases.find((item) => /shall we go with/i.test(item.phrase));
    assert.equal(decision?.count, 1, turn);
  }
});

test('C2: "Try next time" actually uses the missing phrase instead of adding punctuation', () => {
  const feedback = buildPart3Feedback({
    conversation: conversation("I think we should choose the beach because it is near the sea."),
    options: OPTIONS,
  });
  const rewrite = feedback.phraseLine.split('Try next time:')[1].trim();
  assert.match(rewrite, /shall we go with/i, 'the missing phrase is used in the rewrite');
  assert.match(rewrite, /beach/i, 'the learner keeps their own object');
  // Punctuation-only changes are exactly what the retest rejected.
  assert.ok(rewrite.replace(/[^a-z ]/gi, '').trim().length > 10);
  assert.match(rewrite, /“I think we should choose the beach because it is near the sea” → “So, shall we go with the beach/);
});

/* ------------------------------------------------------------------ C3 --- */

test('C3: the option counter is tolerant of word forms, -ing, and gym≈club / café≈cafe', () => {
  const cases = [
    ['I like going to the gym after work.', ['fitness club', 'museum'], 1],
    ['We could go swimming, then have a coffee.', ['swimming pool', 'café'], 2],
    ['Visiting the market sounds good and so does hiking.', ['street market', 'coastal walk'], 2],
    ['I prefer the museum to the gallery.', ['museum', 'gallery'], 2],
    ['Talking with the neighbours is nice.', ['chat with neighbours', 'garden'], 1],
  ];
  for (const [turn, options, expected] of cases) {
    const feedback = buildPart3Feedback({ conversation: [{ role: 'user', content: turn }], options });
    assert.equal(feedback.optionsIntroduced, expected, turn);
  }
});

test('C3: an option that was already discussed is never suggested again', () => {
  const feedback = buildPart3Feedback({
    conversation: conversation(
      'I think the museum is the best because we can learn a lot.',
      'What about the street market?',
      'The street market is fun and the beach is relaxing.',
    ),
    options: OPTIONS,
  });
  assert.deepEqual(feedback.mentionedOptions, ['street market', 'museum', 'beach'].filter((option) => feedback.mentionedOptions.includes(option)));
  for (const mentioned of feedback.mentionedOptions) {
    assert.doesNotMatch(feedback.nextStep, new RegExp(`such as ${mentioned}`, 'i'), `suggests ${mentioned} again`);
    assert.doesNotMatch(feedback.discourseTip, new RegExp(`bring in another option such as ${mentioned}`, 'i'));
  }
});

test('C3: the count text says "1 option" and "2 options", never "1 options"', () => {
  const one = buildPart3Feedback({ conversation: [{ role: 'user', content: 'I like the museum.' }], options: OPTIONS });
  assert.match(one.discourseTip, /You mentioned 1 option \(museum\)/);
  // With two options the tip compares them by name instead of counting, and no
  // sentence anywhere says "1 options".
  const two = buildPart3Feedback({ conversation: [{ role: 'user', content: 'I like the museum and the beach.' }], options: OPTIONS });
  assert.equal(two.optionsIntroduced, 2);
  assert.match(two.discourseTip, /museum/);
  assert.match(two.discourseTip, /beach/);
  assert.doesNotMatch(JSON.stringify(two), /1 options/);
});

/* --------------------------------------------------------------- D1/D3 --- */

test('D1: a stock opener is not an answer, so it is dropped', () => {
  for (const opener of [
    "That's an interesting question.",
    "That's a good question!",
    'Great question.',
    "I'm glad you asked.",
  ]) {
    assert.equal(isTemplateOpening(opener), true, opener);
  }
  const reply = regulatePartnerReply({
    reply: "That's an interesting question. I think the museum is good because it is cheap. What do you think?",
    messages: [{ role: 'assistant', content: 'Which option first?' }],
    learnerTurn: 'What do you think about the museum?',
    options: OPTIONS,
  });
  assert.doesNotMatch(reply, /interesting question/i);
  assert.match(reply, /I think the museum is good because it is cheap\./);
  assert.match(reply, /\?$/);
});

test('D3: "That’s a good point, but" is only used for a real disagreement', () => {
  const messages = [{ role: 'assistant', content: 'Which option first?' }];
  const agreement = regulatePartnerReply({
    reply: "That's a good point, but I like the museum too. Which do you prefer?",
    messages,
    learnerTurn: 'I like the museum.',
    options: OPTIONS,
  });
  assert.doesNotMatch(agreement, /good point, but/i);
  assert.match(agreement, /I like the museum too\./);

  const disagreement = regulatePartnerReply({
    reply: "That's a good point, but the park is better for a class because it is quieter. Which do you prefer?",
    messages,
    learnerTurn: 'I like the museum.',
    options: OPTIONS,
  });
  assert.match(disagreement, /good point, but the park is better/);
});

/* ------------------------------------------------------------------ D2 --- */

test('D2: no proposal before partner turn 5 unless the learner proposes first', () => {
  const early = { role: 'assistant', content: 'Which option first?' };
  const learner = { role: 'user', content: 'I think the museum is interesting. What do you think?' };
  const stripped = regulatePartnerReply({
    reply: 'So, shall we go with the museum? I think it is the best for us.',
    messages: [early, learner],
    learnerTurn: learner.content,
    options: OPTIONS,
  });
  assert.doesNotMatch(stripped, /shall we go with/i, 'the early proposal is removed');
  assert.match(stripped, /\?$/, 'the reply still ends with a question');

  const learnerProposed = regulatePartnerReply({
    reply: 'So, shall we go with the museum? I think it is the best for us.',
    messages: [early, learner],
    learnerTurn: 'Shall we go with the museum?',
    options: OPTIONS,
  });
  assert.match(learnerProposed, /shall we go with the museum/i, 'a proposal the learner made first is allowed');
});

test('D2: at most two proposals in the whole conversation', () => {
  const messages = [
    { role: 'assistant', content: 'So, shall we go with the beach?' },
    { role: 'user', content: 'Maybe.' },
    { role: 'assistant', content: 'So, shall we go with the beach? It is close.' },
    { role: 'user', content: 'Hmm.' },
  ];
  const third = regulatePartnerReply({
    reply: 'So, shall we go with the museum? It is cheaper. What do you think?',
    messages,
    learnerTurn: 'Hmm.',
    options: OPTIONS,
  });
  assert.doesNotMatch(third, /shall we go with the museum/i);
});

/* ------------------------------------------------------------------ D6 --- */

test('D6: asking to finish sums up and points at the feedback button', () => {
  const messages = [
    { role: 'assistant', content: 'I think the museum is interesting.' },
    { role: 'user', content: 'I agree. The museum and the street market are good.' },
    { role: 'assistant', content: 'The street market is lively. Which do you prefer?' },
  ];
  const reply = regulatePartnerReply({
    reply: 'So we can do the market. Anything else?',
    messages,
    learnerTurn: "Let's finish here",
    options: OPTIONS,
  });
  assert.doesNotMatch(reply, /anything else/i);
  assert.match(reply, /street market/i, 'the summary names the option they discussed most');
  assert.match(reply, /Tap “Finish and get feedback”\./);
});

/* ------------------------------------------------------------------ D4 --- */

test('D4: a changed decision is noticed once and then confirmed', () => {
  const history = [
    { role: 'assistant', content: 'So, shall we go with the coastal walk?' },
    { role: 'user', content: 'Fine.' },
  ];
  const noticed = decisionChangeReply({ transcript: 'Actually, I prefer the beach now.', messages: history, options: OPTIONS });
  // Task 41 · item 1: option names keep their article ("the beach").
  assert.equal(noticed, 'Earlier we chose the coastal walk. Shall we change to the beach?');

  const confirmed = decisionChangeReply({
    transcript: 'Yes, change it please.',
    messages: [...history, { role: 'assistant', content: noticed }],
    options: OPTIONS,
  });
  assert.equal(confirmed, "So we'll change to the beach. Tap “Finish and get feedback”.");
});

test('D4: a stable decision is not re-opened', () => {
  const reply = decisionChangeReply({
    transcript: 'I think the museum is good.',
    messages: [{ role: 'assistant', content: 'So, shall we go with the museum?' }],
    options: OPTIONS,
  });
  assert.equal(reply, null);
});

/* ------------------------------------------------------------------ D5 --- */

test('D5: an invented real-world fact is dropped with its whole sentence, not half of it', () => {
  const reply = regulatePartnerReply({
    reply: 'The museum opens at 9 a.m. on Monday. What do you think?',
    messages: [{ role: 'assistant', content: 'Which option first?' }],
    learnerTurn: 'What about the museum?',
    options: OPTIONS,
  });
  assert.doesNotMatch(reply, /9 a\.m\./i);
  assert.doesNotMatch(reply, /^on Monday/i, 'no dangling fragment is left behind');
  assert.match(reply, /\?$/);
});

test('D5: when every sentence was invented, the partner steers back to the task', () => {
  const reply = regulatePartnerReply({
    reply: 'The museum costs €12 and it opens at 10 a.m.',
    messages: [{ role: 'assistant', content: 'Which option first?' }],
    learnerTurn: 'What about the museum?',
    options: OPTIONS,
  });
  assert.match(reply, /compare the options we have/i);
});

/* ------------------------------------------------------------------ D1 --- */

test('helpfulPart3Fallback answers the learner’s question instead of using a template', () => {
  const fallback = helpfulPart3Fallback({ learnerTurn: 'Which is cheaper, the museum or the beach?', options: OPTIONS });
  assert.doesNotMatch(fallback, /good question/i);
  assert.match(fallback, /\?$/);
  // The same rule is stated in the partner prompt the model receives.
  const prompt = readFileSync('lib/b1b2/partner-prompt.mjs', 'utf8');
  assert.match(prompt, /answer it first/i);
});
