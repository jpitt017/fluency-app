import test from 'node:test';
import assert from 'node:assert/strict';
import {
  phrasesForWeek,
  phraseFinderSpecsForWeek,
  isFlaggedByPhraseFinders,
  keyPhrasesForWeek,
  planLinesForWeek,
} from '../../lib/curriculum/phrase-error-finders.mjs';
import { findWeekGrammarCandidates } from '../../lib/b1b2/week-grammar-candidates.mjs';

/**
 * A2 (34e live retest): phrase-level finders for EVERY plan line and key
 * phrase in all 32 weeks. Each finder flags a common Spanish-speaker error
 * inside the phrase and only PROPOSES a span (the verifier/guards decide).
 */

for (let week = 1; week <= 32; week++) {
  test(`A2: week ${week} phrase-level finders flag a typical error in each plan line/key phrase`, () => {
    const phrases = phrasesForWeek(week);
    assert.ok(phrases.length > 0, `week ${week} has no phrases`);
    for (const phrase of phrases) {
      const specs = phraseFinderSpecsForWeek(week).filter((s) => s.phrase === phrase);
      assert.ok(specs.length > 0, `week ${week} phrase has no finder spec: ${phrase}`);
      const flagged = specs.some((spec) => isFlaggedByPhraseFinders(spec.typicalError, week));
      assert.equal(flagged, true, `week ${week} phrase "${phrase}" typical error not flagged: ${specs[0]?.typicalError}`);
    }
  });
}

test('A2: every week has at least the two pronunciation key phrases covered', () => {
  for (let week = 1; week <= 32; week++) {
    const keys = keyPhrasesForWeek(week);
    assert.ok(keys.length >= 2, `week ${week} key phrases`);
    for (const phrase of keys) {
      const specs = phraseFinderSpecsForWeek(week).filter((s) => s.phrase === phrase);
      assert.ok(specs.length > 0, `week ${week} key phrase missing: ${phrase}`);
    }
  }
});

test('A2: weeks 1-4 plan lines (route frames) are all covered', () => {
  for (let week = 1; week <= 4; week++) {
    const lines = planLinesForWeek(week);
    assert.ok(lines.length >= 4, `week ${week} plan lines`);
    for (const phrase of lines) {
      const specs = phraseFinderSpecsForWeek(week).filter((s) => s.phrase === phrase);
      assert.ok(specs.length > 0, `week ${week} plan line missing: ${phrase}`);
    }
  }
});

test('A2: phrase finders only propose candidate spans (they do not rewrite text)', () => {
  const text = "I live in Barcelona since two years. I'm looking forward to start the course.";
  const before = String(text);
  const candidates = findWeekGrammarCandidates(text, 1, []);
  assert.ok(Array.isArray(candidates));
  assert.equal(text, before);
  // It should propose at least the since+period / present-perfect mismatch.
  assert.ok(candidates.length > 0);
});

test('A2: the problem examples are flagged (used to + -ing, never had, take...getting used to, since period, I am agree, look forward to + base verb)', () => {
  const cases = [
    { week: 1, text: 'Before, I used to living in a small town.', phrase: 'used to' },
    { week: 1, text: 'I never had lived alone before.', phrase: 'never' },
    { week: 1, text: 'It take me a long time to getting used to the busy streets.', phrase: 'get used to' },
    { week: 1, text: 'I live in Barcelona since two years.', phrase: 'since' },
    { week: 2, text: "I'm really looking forward to start the course.", phrase: 'look forward' },
    { week: 1, text: 'I am agree with my friend.', phrase: 'agree' },
  ];
  for (const c of cases) {
    assert.equal(isFlaggedByPhraseFinders(c.text, c.week), true, `not flagged: ${c.text}`);
    const candidates = findWeekGrammarCandidates(c.text, c.week);
    assert.ok(candidates.length > 0, `no candidates: ${c.text}`);
  }
});

test('Task 49: the new Weeks 2-4 finders leave correct English alone', () => {
  const correct = [
    [2, "If I don't get a place this spring, I'll try again in autumn."],
    [2, "I won't go if it rains."],
    [3, 'What time do you finish work?'],
    [3, 'Tell me what time you finish. Do you know what time you start?'],
    [4, 'If you visit Bath, start at the Roman Baths. You will visit the Abbey too.'],
    [4, "There's a local custom: people argue over scones. There are many local customs."],
    [4, "I'd set off early, because it gets busy. I'd like to go to the market."],
  ];
  for (const [week, text] of correct) assert.equal(isFlaggedByPhraseFinders(text, week), false, text);
});

test('Week 5: the finders for the pronunciation and speaking phrases leave correct English alone', () => {
  for (const text of [
    'The email was strange because it came at night. It was strange because I had not ordered anything.',
    'My friend told me that it was a scam. She said that he was right. The story was told to me that night.',
    'I remember the story she told to me that night.',
    'It turned out to be a joke. As it turned out, being careful was a good idea.',
    "I've saved every video on my new device.",
    'Every video was deleted. All the videos were new.',
    'I read the news. Devices like this are cheap.',
  ]) assert.equal(isFlaggedByPhraseFinders(text, 5), false, text);
});
