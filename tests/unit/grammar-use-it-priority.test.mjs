import test from 'node:test';
import assert from 'node:assert/strict';
import { prioritiseGrammarUseItFeedback, summariseUseItRevision } from '../../lib/curriculum/grammar-use-it-priority.mjs';

const compare = 'A correct comparative and superlative';
const prompt = 'Compare your town with another place you know. Which do you like best?';

function check(answer, corrected, target = compare, otherPoints = [], lead = 'Check this sentence.') {
  return prioritiseGrammarUseItFeedback({ target, prompt, answer, feedback: { target: lead, otherPoints, corrected } });
}

test('v2 improvement prose is limited to real word changes, not since/capital praise', () => {
  const original = 'Since I started work, I have made good friends. I feel happier now.';
  assert.equal(summariseUseItRevision(original, original), 'No word changes yet.');
  assert.equal(summariseUseItRevision(original, original.toLowerCase()), 'No word changes yet.');
  assert.equal(
    summariseUseItRevision('I used play. Now I goes to school.', 'I used to play. Now I go to school.'),
    'You added “to” and changed “goes” to “go”.',
  );
});

test('meaning comes first: neighbour is a person, the area is a neighbourhood', () => {
  const answer = 'My neighbour is much quieter than other. I love live here.';
  const better = 'My neighbourhood is much quieter than the other. I love living here.';
  const result = check(answer, better, compare, ['Use a comparative.', 'Use an ing form.']);
  assert.equal(result.meaningError, true);
  assert.equal(result.feedback.corrected, better);
  assert.match(result.feedback.target, /neighbour is a person \(vecino\).*neighbourhood \(barrio\)/i);
  assert.match(result.feedback.otherPoints[0], /than the other/i);
  assert.match(result.feedback.otherPoints[1], /love.*living/i);
  assert.equal(result.feedback.also, undefined);
});

test('the known place, comparative and love errors are repaired even if the model misses them', () => {
  const answer = 'My neighbour is much quieter than other. I love live here.';
  const result = check(answer, answer, compare, [], 'Your comparison is clear.');
  assert.equal(result.feedback.corrected, 'My neighbourhood is much quieter than the other. I love living here.');
  assert.equal(result.meaningError, true);
  assert.match(result.feedback.otherPoints.join(' '), /than the other/i);
  assert.match(result.feedback.otherPoints.join(' '), /love.*living/i);
});

test('the comparative point covers a misspelt than plus the missing the', () => {
  const answer = 'My neighbour is much quieter that other. I love live here.';
  const better = 'My neighbourhood is much quieter than the other. I love living here.';
  const result = check(answer, better);
  assert.equal(result.feedback.corrected, better);
  assert.match(result.feedback.otherPoints.join(' '), /than the other/i);
  assert.match(result.feedback.otherPoints.join(' '), /love.*living/i);
});

test('unexplained additions are left out of Better, and extra explained fixes use one Also line', () => {
  const answer = 'My neighbour is quieter than other. I love live here. People used play in 1920.';
  const proposed = 'My neighbourhood is quieter than the other. I really love living here. People used to play in 1920.';
  const result = check(answer, proposed);
  assert.equal(result.feedback.corrected, 'My neighbourhood is quieter than the other. I love living here. People used to play in 1920.');
  assert.doesNotMatch(result.feedback.corrected, /really/);
  assert.equal(result.feedback.otherPoints.length, 2);
  assert.match(result.feedback.also, /^Also: .*love.*living/i);
});

test('a real neighbour need not be a neighbourhood', () => {
  const answer = 'My neighbour is quieter than the other neighbour. I love living here.';
  const proposed = 'My neighbourhood is quieter than the other neighbour. I love living here.';
  const result = check(answer, proposed);
  assert.equal(result.meaningError, false);
  assert.equal(result.feedback.corrected, answer);
});

test('a person, live music and other people are not changed by place heuristics', () => {
  for (const answer of [
    'My neighbour is quieter than I am. I love living here.',
    'My neighbour is quieter than me. I love living here.',
    'My neighbour is quieter than the other neighbour. I love living here.',
    'My neighbour is quieter than other. She is friendly.',
  ]) {
    const proposed = answer.replace('neighbour is', 'neighbourhood is');
    const result = check(answer, proposed, compare, ['Use neighbourhood for the quieter area.']);
    assert.equal(result.meaningError, false, answer);
    assert.match(result.feedback.corrected, /neighbour is/, answer);
    assert.doesNotMatch(result.feedback.corrected, /neighbourhood/, answer);
  }
  const live = 'I love live music. My town is quieter than other towns.';
  const result = check(live, live.replace('live music', 'living music').replace('than other towns', 'than the other towns'));
  assert.equal(result.knownError, false);
  assert.equal(result.feedback.corrected, live);
});

test('an explained wrong word is ranked ahead of target grammar', () => {
  const result = check(
    'I feel boring today. I used play tennis.',
    'I feel bored today. I used to play tennis.',
    'used to',
    ['Boring means other people are bored; use bored after feel.'],
    'After used, add to before the verb.',
  );
  assert.match(result.feedback.target, /boring means/i);
  assert.match(result.feedback.otherPoints[0], /after used/i);
  assert.equal(result.feedback.corrected, 'I feel bored today. I used to play tennis.');
});

test('a model point cannot add filler, invent a detail, or use unexplained advanced words', () => {
  for (const [answer, proposed, point] of [
    ['I love music.', 'I really love music.', 'Use really before love.'],
    ['I enjoy music.', 'I enjoy concerts.', 'Use concerts after enjoy.'],
    ['I used play music.', 'I used commence music.', 'Use commence after used.'],
  ]) {
    const result = check(answer, proposed, compare, [point]);
    assert.equal(result.feedback.corrected, answer);
  }
});

test('the passive comes before the smaller year fix and covers both clauses', () => {
  const answer = 'People built the statue 1920. They cook bread there.';
  const corrected = 'The statue was built in 1920. Bread is cooked there.';
  const result = check(answer, corrected, 'Correct present and past passive sentences', ['Use in 1920.']);
  assert.equal(result.targetError, true);
  assert.equal(result.feedback.corrected, corrected);
  assert.match(result.feedback.target, /^Use the passive: The statue was built; Bread is cooked\./);
  assert.deepEqual(result.feedback.otherPoints, ['Use in 1920.']);
});

test('a stylistic passive change and an unrelated subject do not manufacture an error', () => {
  for (const [answer, corrected] of [
    ['The statue was built in 1920. Bread is cooked there.', 'The statue was built in 1920. Bread is made there.'],
    ['The statue was built in 1920. Bread is sold there. People cook lunch there.', 'The statue was built in 1920. Bread is sold there. Lunch is cooked there.'],
    ['My father built boats. The statue is old.', 'The statue was built. The boats are old.'],
  ]) {
    const result = check(answer, corrected, 'Correct present and past passive sentences', [], 'Use the passive.');
    assert.equal(result.targetError, false);
    assert.equal(result.feedback.corrected, answer);
  }
});

test('a word explanation cannot smuggle punctuation or capitals into Better', () => {
  for (const [answer, proposed] of [
    ['I love live here.', 'I love living here!'],
    ['I love live here.', 'I love Living here.'],
  ]) {
    // The fixed rule proves living; the new "!" and capital have no reason.
    const result = check(answer, proposed);
    assert.ok([answer, 'I love living here.'].includes(result.feedback.corrected), result.feedback.corrected);
  }
});

test('approved edits keep original paragraph breaks and spacing', () => {
  const answer = 'My neighbour is much quieter than other.\n\nI love live here.';
  const result = check(answer, 'My neighbourhood is much quieter than the other. I love living here.');
  assert.equal(result.feedback.corrected, 'My neighbourhood is much quieter than the other.\n\nI love living here.');
});

test('a passive rewrite cannot silently change capitalisation inside a sentence', () => {
  const answer = 'People built the statue 1920. They cook bread there.';
  const result = check(answer, 'The Statue was built in 1920. Bread is cooked there.',
    'Correct present and past passive sentences', ['Use in 1920.']);
  assert.equal(result.targetError, false);
  assert.doesNotMatch(result.feedback.corrected, /Statue/);
});

test('passive correction keeps original paragraph breaks and punctuation spacing', () => {
  const input = 'People built the tower in 1882.\n\nPeople visit it today.';
  const result = check(input, 'The tower was built in 1882. It is visited today.',
    'Correct present and past passive sentences');
  assert.equal(result.feedback.corrected, 'The tower was built in 1882.\n\nIt is visited today.');
  assert.match(result.feedback.target, /passive/i);
});

test('a passive explanation cannot move objects or details between clauses or change tense', () => {
  for (const [answer, proposed] of [
    ['People built the tower near the park. They show the art there.',
      'The tower was built near the art. The park is shown there.'],
    ['People build the tower. They show the art there.',
      'The tower was built. The art is shown there.'],
    ['People built the tower. They show the art there.',
      'The art was built. The tower is shown there.'],
  ]) {
    const result = check(answer, proposed, 'Correct present and past passive sentences', [], 'Use the passive.');
    assert.equal(result.targetError, false, proposed);
    assert.notEqual(result.feedback.corrected, proposed, 'do not teach an unexplained change in meaning');
  }
});

test('an edit that proves itself is shown with our own explanation', () => {
  for (const [answer, corrected, reason] of [
    ['My sister is a nurse. She work at night.', 'My sister is a nurse. She works at night.', /After she, the verb ends in -s: she works/],
    ['I goes to the gym. I like it.', 'I go to the gym. I like it.', /Use go with I/],
    ["We didn't went out. It was cold.", "We didn't go out. It was cold.", /didn't go/],
    ['I see my aunt in Sunday. We cook.', 'I see my aunt on Sunday. We cook.', /on Sunday/],
    ['My birthday is on June. I love it.', 'My birthday is in June. I love it.', /in June/],
    ['I bought a umbrella. It is red.', 'I bought an umbrella. It is red.', /an umbrella/],
    ['Since I start my course, I have made friends. I am happy.', 'Since I started my course, I have made friends. I am happy.', /since I started/i],
  ]) {
    const result = check(answer, corrected, 'Any correct sentence', [], 'Look at this.');
    assert.equal(result.feedback.corrected, corrected);
    assert.match([result.feedback.target, ...result.feedback.otherPoints].join(' '), reason);
    assert.equal(result.hasChanges, true);
  }
});

test('an edit that could be a choice is not shown', () => {
  for (const [answer, corrected] of [
    ['They suggest that she work less. She agrees.', 'They suggest that she works less. She agrees.'],
    ['Does she work at night? I think so.', 'Does she works at night? I think so.'],
    ['Since I start early, I have lunch at noon. I like it.', 'Since I started early, I have lunch at noon. I like it.'],
    ['The party is on June 5. I am happy.', 'The party is in June 5. I am happy.'],
    ['He wears a uniform. It is blue.', 'He wears an uniform. It is blue.'],
    ['I walk to work. I like it.', 'I walked to work. I like it.'],
    ['I love live music. It is fun.', 'I love living music. It is fun.'],
  ]) {
    const result = check(answer, corrected, 'Any correct sentence', [], 'Look at this.');
    assert.equal(result.feedback.corrected, answer);
    assert.equal(result.knownError, false);
  }
});

test('the joined verbs change too, also when the AI changes only the first one', () => {
  const answer = 'Before I start my new job, I always wake up late and watch TV. Now I am used to get up, eat and run.';
  const result = check(answer, answer.replace('always wake', 'always woke'), 'Any correct sentence', [], 'Look at this.');
  assert.equal(result.feedback.corrected, 'Before I started my new job, I always woke up late and watched TV. Now I am used to getting up, eating and running.');
});
