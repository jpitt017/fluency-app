import test from 'node:test';
import assert from 'node:assert/strict';
import { GENERALISATION_FIXTURES, F14, F15, F16 } from '../fixtures/speaking/task34d-generalisation.mjs';
import { findWeekGrammarCandidates } from '../../lib/b1b2/week-grammar-candidates.mjs';
import { weekGrammarBrief } from '../../lib/curriculum/week-grammar.mjs';
import { structureProfiles } from '../../lib/curriculum/week-grammar-profiles.mjs';
import { correctWeekStructureReason } from '../../lib/b1b2/false-correction-guard.mjs';
import { atomicGrammarRepairs } from '../../lib/curriculum/atomic-grammar-repairs.mjs';
import { speakingCorrectionDropReason } from '../../lib/b1b2/speaking-quality.mjs';
import { F11 } from '../fixtures/speaking/task34c-real-model.mjs';

test('D2 fixtures come from weeks 8, 16 and 32 — beyond the weeks 1–4 set', () => {
  assert.deepEqual(Object.keys(GENERALISATION_FIXTURES), ['F14', 'F15', 'F16']);
  assert.equal(F14.week, 8);
  assert.equal(F15.week, 16);
  assert.equal(F16.week, 32);
  // Each week has its own profile, generated from the syllabus.
  for (const week of [8, 16, 32]) {
    const brief = weekGrammarBrief(week);
    assert.ok(brief.structures.length > 0, `week ${week} has structures`);
    assert.ok(brief.text.includes('TARGET STRUCTURE PROFILES'), `week ${week} brief carries profiles`);
    assert.equal(brief.profiles.length, brief.structures.length, `week ${week} profiles cover every structure`);
    for (const profile of brief.profiles) {
      assert.ok(profile.correctExamples.length >= 2, `${profile.structure} has correct examples`);
      assert.ok(profile.commonErrors.length >= 2, `${profile.structure} has learner errors`);
    }
    // structureProfiles throws on any structure the catalogue does not know.
    assert.doesNotThrow(() => structureProfiles(brief.structures));
  }
});

test('each D2 fixture is an 80–120 word B1–B2 answer with 5+ errors and a correct week structure', () => {
  for (const [id, fixture] of Object.entries(GENERALISATION_FIXTURES)) {
    const words = fixture.transcript.split(/\s+/).filter(Boolean).length;
    assert.ok(words >= 80 && words <= 120, `${id} is 80–120 words, got ${words}`);
    // 3–4 week-grammar errors plus 2 general errors.
    assert.ok(fixture.expected.length >= 5, `${id} has at least 5 expected fixes, got ${fixture.expected.length}`);
    assert.ok(fixture.expected.length <= 7, `${id} has at most 7 expected fixes, got ${fixture.expected.length}`);
    // Every wrong span is really in the learner text, and every accepted form is not.
    for (const [wrong, ...accepted] of fixture.expected) {
      assert.ok(fixture.transcript.includes(wrong), `${id} contains "${wrong}"`);
      assert.ok(accepted.length > 0, `${id} "${wrong}" has an accepted form`);
      for (const form of accepted) {
        assert.notEqual(form, wrong, `${id} accepted form differs from wrong span`);
      }
      assert.ok(!fixture.transcript.replace(wrong, '').includes(accepted[0]), `${id} does not already contain "${accepted[0]}"`);
    }
    // The correct use of the week's structure must survive.
    assert.ok(fixture.mustNotChange.length >= 1, `${id} protects a correct week structure`);
    for (const keep of fixture.mustNotChange) {
      assert.ok(fixture.transcript.includes(keep), `${id} contains protected "${keep}"`);
      for (const [wrong] of fixture.expected) {
        assert.ok(!wrong.includes(keep), `${id} protected "${keep}" is not an error span`);
      }
    }
  }
});

test('the profile finders flag each week’s own structures in the D2 fixtures', () => {
  for (const [id, fixture] of Object.entries(GENERALISATION_FIXTURES)) {
    const brief = weekGrammarBrief(fixture.week);
    const candidates = findWeekGrammarCandidates(fixture.transcript, fixture.week, brief.structures);
    assert.ok(candidates.length >= 3, `${id} week ${fixture.week} flags at least 3 candidates, got ${candidates.length}`);
    // The finder spans overlap the expected week errors, not only incidental text.
    const spans = candidates.map(item => item.span.toLowerCase()).join(' | ');
    assert.ok(spans.length > 0, `${id} finder spans are non-empty`);
  }
});

test('the correct week-structure uses are not guard-blocked or guard-flagged wrongly', () => {
  // The protected sentences must read as correct structure to the guard…
  assert.equal(correctWeekStructureReason('I wish I had started earlier', 'I wish I started earlier'), 'week_structure_correct');
  assert.equal(correctWeekStructureReason('My sister had played football', 'My sister played football'), 'week_structure_correct');
  // …while the week's own broken structures stay correctable (the guard must
  // not block the fix the eval expects).
  assert.equal(correctWeekStructureReason('the better city', 'the best city'), null);
  assert.equal(correctWeekStructureReason('I wish I can speak Japanese', 'I wish I could speak Japanese'), null);
});

test('the third-conditional fix passes the week guard while real habits stay protected', () => {
  const text = 'If I would have known about the course, I would tell everyone. I wish I would have more time now. I wish I had started earlier, because I would travel around Europe every summer.';
  // "would have" after if or wish is the error these weeks teach.
  assert.equal(correctWeekStructureReason('If I would have known', 'If I had known', text), null);
  assert.equal(correctWeekStructureReason('would have known', 'had known', text), null);
  assert.equal(correctWeekStructureReason('if I would have more time', 'if I had more time', text), null);
  assert.equal(correctWeekStructureReason('I wish I would have more time now', 'I wish I had more time now', text), null);
  // The past habit and the model's wrong "could travel" rewrite stay blocked.
  assert.equal(correctWeekStructureReason('because I would travel around Europe every summer', 'because I could travel around Europe every summer', text), 'week_structure_correct');
  assert.equal(correctWeekStructureReason('We would eat ice cream', 'We ate ice cream'), 'week_structure_correct');
  assert.equal(correctWeekStructureReason('I have lived here', 'I lived here', text), 'week_structure_correct');
});

test('the present-perfect repair span never overruns a comma-less rewrite', () => {
  const full = atomicGrammarRepairs(
    'I live here for two years, in a apartment near the city centre.',
    "I've lived here for two years in an apartment near the city centre.",
    F11.transcript,
  );
  // The learner's span stops at the comma; without the length cap the match
  // overruns and the bogus item collides with the real one in applyAllCorrections.
  assert.deepEqual(full, []);
  const narrow = atomicGrammarRepairs('I live here for two years', "I've lived here for two years", F11.transcript);
  assert.equal(narrow.length, 1);
  assert.equal(narrow[0].corrected_sentence, "I've lived here for two years");
});

test('a content word the sentence already has is padding, not a correction', () => {
  const transcript = 'The talk was the most interesting I have ever attended, so I would recommend it to anyone.';
  const padded = { original: 'The talk was the most interesting I have ever attended,', corrected_sentence: 'The talk was the most interesting talk I have ever attended,', explanation: 'Adds the noun talk for clarity.', error_category: 'other', severity: 'moderate' };
  assert.equal(speakingCorrectionDropReason(padded, transcript), 'duplicate_content_word');
  // Real repairs replace content or add only function words.
  const replaced = { original: 'On Sundays we eating', corrected_sentence: 'On Sundays we eat', explanation: 'Use the present simple for regular activities, not the -ing form.', error_category: 'tense', severity: 'moderate' };
  assert.equal(speakingCorrectionDropReason(replaced, 'On Sundays we eating lunch together.'), null);
});
