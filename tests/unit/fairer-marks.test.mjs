// Fairer marks: five bands, no example mark, and the corrections come first.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  SPEAKING_AREA_SPECS, WRITING_AREA_SPECS, buildSpeakingSystemPrompt, buildWritingSystemPrompt,
} from '../../lib/b1b2/feedback-schema.ts';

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

test('the rules: length, serious mistakes, clear meaning is at least 3, and harder grammar is never punished', () => {
  for (const [name, prompt] of Object.entries(prompts)) {
    for (const rule of [/for the length of the answer and how serious/, /Never use a fixed number of mistakes/, /meaning is clear all the way through, do not give .* less than 3/,
      /Do not choose 4 because you are not sure/, /Never give a lower mark because the learner tried something difficult/, /a strong answer without it can still get 5/]) {
      assert.match(prompt, rule, name);
    }
    assert.doesNotMatch(prompt, /Language can be 2\/5|use score 4–5/, name);
  }
});

test('an answer that was checked with the old rules is not reused for a new check', () => {
  assert.match(readFileSync('lib/b1b2/speaking-evaluation.ts', 'utf8'), /speaking-cambridge-v17\|/);
  assert.match(readFileSync('src/app/api/writing/correct/route.ts', 'utf8'), /writing-cambridge-v15\|/);
});
