import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STRUCTURE_PROFILES,
  profilePromptLines,
  structureProfiles,
} from '../../lib/curriculum/week-grammar-profiles.mjs';
import { weekGrammarBrief, weekGrammarStructures } from '../../lib/curriculum/week-grammar.mjs';

/**
 * Task 34d part 2 · B1: the week-grammar profiles.
 *
 * A profile exists for every structure the syllabus names across weeks 1–32,
 * it carries a description, 2–3 correct examples and 2–3 typical
 * Spanish-speaker errors with their corrections, and its finder patterns are
 * valid regexes. The weeks the PR lists (1, 2, 4, 8, 16, 32) are pinned so a
 * content edit cannot quietly empty them.
 */

const WEEK_NUMBERS = Array.from({ length: 32 }, (_, index) => index + 1);

function allStructures() {
  const map = new Map();
  for (const week of WEEK_NUMBERS) {
    for (const structure of weekGrammarStructures(week)) {
      if (!map.has(structure)) map.set(structure, []);
      map.get(structure).push(week);
    }
  }
  return map;
}

test('B1: every structure of weeks 1–32 has a profile with examples and typical errors', () => {
  const structures = allStructures();
  assert.ok(structures.size >= 40, `syllabus exposes ${structures.size} structures`);
  for (const [structure, weeks] of structures) {
    const profile = STRUCTURE_PROFILES[structure];
    assert.ok(profile, `no profile for "${structure}" (weeks ${weeks.join(', ')})`);
    assert.ok(profile.description && profile.description.length > 30, `${structure}: description`);
    assert.ok(Array.isArray(profile.correctExamples) && profile.correctExamples.length >= 2
      && profile.correctExamples.length <= 3, `${structure}: 2–3 correct examples`);
    assert.ok(Array.isArray(profile.commonErrors) && profile.commonErrors.length >= 2
      && profile.commonErrors.length <= 3, `${structure}: 2–3 typical errors`);
    for (const item of profile.commonErrors) {
      assert.ok(item.error && item.correction, `${structure}: error/correction pair`);
      assert.notEqual(item.error, item.correction, `${structure}: correction differs from the error`);
    }
    for (const finder of profile.finderPatterns ?? []) {
      assert.ok(finder.kind, `${structure}: finder kind`);
      assert.doesNotThrow(() => new RegExp(finder.pattern, finder.flags ?? ''), `${structure}: /${finder.pattern}/`);
    }
  }
  // No extra keys: every stored profile is a real syllabus structure.
  for (const key of Object.keys(STRUCTURE_PROFILES)) {
    assert.ok(structures.has(key), `profile "${key}" is not a structure of any week`);
  }
});

test('B1: structureProfiles fails loudly rather than dropping an unknown structure', () => {
  const profiles = structureProfiles(['the passive (be + past participle: "It was built in 1500", "It is held in August")']);
  assert.equal(profiles.length, 1);
  assert.equal(profiles[0].structure.startsWith('the passive'), true);
  assert.throws(() => structureProfiles(['no such structure']), /no profile for structure/);
  assert.deepEqual(structureProfiles([]), []);
  assert.deepEqual(structureProfiles(null), []);
});

test('B1: the rendered prompt lines carry description, correct examples and error → correction pairs', () => {
  const lines = profilePromptLines(weekGrammarStructures(8));
  assert.equal(lines.length, weekGrammarStructures(8).length);
  const joined = lines.join('\n');
  assert.match(joined, /if only|wish/i);
  assert.match(joined, /I wish I could speak Japanese!|If only I could speak Japanese!/);
  assert.match(joined, /"I wish I can speak Japanese\." → "I wish I could speak Japanese\."/);
  assert.match(joined, /Correct: "/);
});

test('B1: the weeks listed in the PR have their own profiles wired into the brief', () => {
  const listed = {
    1: ['narrative tenses', 'present perfect', 'used to'],
    2: ['future forms', 'conditionals'],
    4: ['passive', 'relative clauses', 'comparatives', 'superlative'],
    8: ['third conditional', 'wish / if only'],
    16: ['Mixed review chosen from your own mistakes'],
    32: ['Mixed review chosen from your own mistakes'],
  };
  for (const [week, needles] of Object.entries(listed)) {
    const structures = weekGrammarStructures(Number(week));
    const profiles = structureProfiles(structures);
    assert.ok(profiles.length >= 1, `week ${week} has a profile`);
    const text = profiles.map((profile) => `${profile.structure} ${profile.description} ${profile.correctExamples.join(' ')} ${profile.commonErrors.map((item) => `${item.error} ${item.correction}`).join(' ')}`).join('\n');
    for (const needle of needles) {
      assert.ok(text.toLowerCase().includes(needle.toLowerCase()), `week ${week} profile mentions "${needle}"`);
    }
  }
});

test('B1: review weeks (16, 32) recycle the core structures with their own finder patterns', () => {
  for (const week of [16, 32]) {
    const [profile] = structureProfiles(weekGrammarStructures(week));
    assert.match(profile.description, /present perfect/);
    assert.match(profile.description, /passive/);
    const kinds = (profile.finderPatterns ?? []).map((finder) => finder.kind);
    for (const kind of ['present perfect', 'comparative', 'past perfect', 'conditional', 'passive participle']) {
      assert.ok(kinds.includes(kind), `week ${week} runs the ${kind} finder`);
    }
  }
});

test('B1: the brief exposes the week profile alongside its structures', () => {
  const brief = weekGrammarBrief(4);
  assert.ok(Array.isArray(brief.profiles), 'brief.profiles is a list');
  assert.equal(brief.profiles.length, brief.structures.length);
  assert.equal(brief.profiles[0].structure, brief.structures[0]);
  assert.ok(brief.profiles.every((profile) => profile.correctExamples.length >= 2));
  // The rendered text a correction pass reads includes the profile lines.
  assert.match(brief.text, /TARGET STRUCTURE PROFILES/);
  assert.match(brief.text, /Typical learner errors:/);
  assert.match(brief.text, /It was built in 1500\./);
  assert.match(brief.text, /It was build in 1500\./);
  // Every week gets profiles in its brief, so both correction passes see them.
  for (const week of Array.from({ length: 32 }, (_, index) => index + 1)) {
    const weekBrief = weekGrammarBrief(week);
    assert.ok(weekBrief.profiles.length >= 1, `week ${week} brief carries profiles`);
    assert.match(weekBrief.text, /TARGET STRUCTURE PROFILES/, `week ${week} brief text`);
  }
});
