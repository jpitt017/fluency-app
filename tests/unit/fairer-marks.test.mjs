// Fairer marks: five bands, no example mark, and the corrections come first.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  SPEAKING_AREA_SPECS, WRITING_AREA_SPECS, buildSpeakingSystemPrompt, buildWritingSystemPrompt,
} from '../../lib/b1b2/feedback-schema.ts';
import { MARKS_ANSWERS } from '../../scripts/real-model-eval/marks-answers.mjs';

const assessments = JSON.parse(readFileSync('supabase-b1-b2/content/curriculum/assessments.json', 'utf8'));
const BANDS = ['band5', 'band4', 'band3', 'band2', 'band1'];
const prompts = {
  writing: buildWritingSystemPrompt('British', { weekNumber: 1, grammar: 'past simple' }),
  speaking: buildSpeakingSystemPrompt('Talk about a change', 'British', { weekNumber: 1 }),
  part3: buildSpeakingSystemPrompt('Decide together', 'British', { weekNumber: 1, includeInteractive: true }),
};

test('every area has five bands, and teachers read the same words as the AI', () => {
  for (const [specs, { criteria }] of [[WRITING_AREA_SPECS, assessments.writingDescriptors], [SPEAKING_AREA_SPECS, assessments.speakingDescriptors]]) {
    for (const criterion of criteria) for (const band of BANDS) {
      assert.ok(criterion[band], `${criterion.key} ${band}`);
      assert.equal(criterion[band], specs[criterion.key][band], `${criterion.key} ${band}`);
    }
  }
  for (const page of ['src/app/assessments/page.tsx', 'components/curriculum/SpeakingSpec.tsx']) {
    const source = readFileSync(page, 'utf8');
    for (const band of BANDS) assert.ok(source.includes(`criterion.${band}`), `${page} ${band}`);
  }
});

test('the prompts describe all five bands of each area the AI marks', () => {
  for (const spec of Object.values(WRITING_AREA_SPECS)) for (const band of BANDS) assert.ok(prompts.writing.includes(`- ${band.at(-1)}: ${spec[band]}`));
  for (const key of ['grammar_and_vocabulary', 'discourse_management', 'interactive_communication']) {
    for (const band of BANDS) assert.ok(prompts.part3.includes(`- ${band.at(-1)}: ${SPEAKING_AREA_SPECS[key][band]}`), `${key} ${band}`);
  }
  assert.ok(!prompts.part3.includes(SPEAKING_AREA_SPECS.pronunciation.band4), 'pronunciation is for the teacher');
});

test('no example shows a mark, and the corrections come before the marks', () => {
  for (const [name, prompt] of Object.entries(prompts)) {
    assert.doesNotMatch(prompt, /"score":\s*\d/, name);
    const json = prompt.slice(prompt.indexOf('Return ONLY valid JSON'));
    assert.ok(json.indexOf('"corrections": [') > 0 && json.indexOf('"corrections": [') < json.indexOf('"areas": {'), name);
    assert.equal(json.split('"corrections": [').length, 2, name);
    assert.equal(json.split('"areas": {').length, 2, name);
  }
});

test('the rules: length, serious mistakes, complete sentences are at least 3, and harder grammar is never punished', () => {
  for (const [name, prompt] of Object.entries(prompts)) {
    for (const rule of [/for the length of the answer and how serious/, /Never use a fixed number of mistakes/, /Complete sentences with wrong forms are a 3/,
      /Do not choose 4 because you are not sure/, /Never give a lower mark because the learner tried something difficult/, /a strong answer without it can still get 5/]) {
      assert.match(prompt, rule, name);
    }
    assert.doesNotMatch(prompt, /Language can be 2\/5|use score 4–5/, name);
  }
});

test('complete sentences decide between 3 and 2, and many mistakes alone never give a 2', () => {
  const three = 'Most sentences are complete and the meaning is clear, but many have a mistake, also in basic grammar. Simple words.';
  const two = (person) => `Many sentences are not complete: the verb, the subject or other important words are missing. The ${person} has to fill in the gaps.`;
  assert.deepEqual([WRITING_AREA_SPECS.language.band3, WRITING_AREA_SPECS.language.band2], [three, two('reader')]);
  assert.deepEqual([SPEAKING_AREA_SPECS.grammar_and_vocabulary.band3, SPEAKING_AREA_SPECS.grammar_and_vocabulary.band2], [three, two('listener')]);
  for (const [name, prompt] of Object.entries(prompts)) {
    assert.match(prompt, /Many mistakes alone never give a 2\./, name);
    assert.match(prompt, /even when most of them have a mistake\. Give 2 when many sentences are not complete, even if you can guess what the person means\./, name);
    assert.doesNotMatch(prompt, /- 2: Most sentences have a mistake|The meaning decides|has to guess the meaning/, name);
  }
});

test('writing: a style choice is not a mistake and never lowers the mark, but real mistakes are still corrected', () => {
  for (const level of ['B1', 'B2']) {
    const prompt = buildWritingSystemPrompt('British', { weekNumber: 1, grammar: 'past simple' }, level);
    assert.match(prompt, /Only real mistakes go in "corrections"\. A style choice, .* is not a mistake: leave it out, and never lower "language" for it\./);
    assert.match(prompt, /Still correct every real mistake\./);
    assert.match(prompt, /Return EVERY real language error/);
  }
  // The speaking prompt already had its own rule.
  assert.match(prompts.speaking, /Only report real language errors; never rewrite an already-correct sentence or make style-only edits/);
  // The rule is for every text: no sentence of the test answers is in a prompt.
  for (const { id, text } of MARKS_ANSWERS) for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    for (const prompt of Object.values(prompts)) assert.ok(!prompt.includes(sentence), `${id}: ${sentence}`);
  }
});

test('an answer that was checked with the old rules is not reused for a new check', () => {
  assert.match(readFileSync('lib/b1b2/speaking-evaluation.ts', 'utf8'), /speaking-cambridge-v18\|/);
  assert.match(readFileSync('src/app/api/writing/correct/route.ts', 'utf8'), /writing-cambridge-v16\|/);
});
