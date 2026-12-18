import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TRANSCRIPTION_SCRIPTS } from '../fixtures/audio/scripts.mjs';
import { classifyError, correctWordErrorRate, meetsTarget, normaliseWords, scoreTranscript, summarise } from '../../scripts/transcription-eval/score.mjs';

const byId = Object.fromEntries(TRANSCRIPTION_SCRIPTS.map((script) => [script.id, script]));

test('the four scripts are the exact owner texts with 9, 8, 6 and 11 scripted errors', () => {
  assert.deepEqual(TRANSCRIPTION_SCRIPTS.map((s) => [s.id, s.errors.length]), [['S1', 9], ['S2', 8], ['S3', 6], ['S4', 11]]);
  assert.match(byId.S1.text, /^At home, I always am doing the dishes/);
  assert.match(byId.S4.text, /smart casual is the more comfortable choice\.$/);
});

test('reading a script exactly keeps every scripted error and has no correct-word errors', () => {
  for (const script of TRANSCRIPTION_SCRIPTS) {
    const score = scoreTranscript(script, script.text);
    assert.equal(score.counts.kept, script.errors.length, script.id);
    assert.equal(score.wer.errors, 0, script.id);
  }
});

test('the live Week 3 Part 1 transcript scores 3 kept / 5 fixed / 1 changed (16 Dec retest)', () => {
  // The F27 transcript Whisper produced from the S1 reading.
  const live = "At home, I always am doing the dishes in the kitchen after dinner. Every day, I wash the plates and put it in the cupboard. I do this job because my mother cooked very good food for us, so I want to help she. Yes, we have many rules at my old school in my town. For example, we mustn't use our phones inside the classroom. The teachers made this rule because they wanted that we listen to the lesson and pass the exams.";
  const score = scoreTranscript(byId.S1, live);
  const verdict = Object.fromEntries(score.errors.map((e) => [e.id, e.verdict]));
  assert.equal(verdict['Every days'], 'fixed');
  assert.equal(verdict['my mother cook'], 'fixed');
  assert.equal(verdict["mustn't to use"], 'fixed');
  assert.equal(verdict['the our exams'], 'fixed');
  assert.equal(verdict['help she'], 'kept');
  assert.equal(verdict['we have many (past)'], 'kept');
  // "strict" was lost: one correct word missing.
  assert.equal(score.wer.errors, 1);
  assert.deepEqual(score.wer.examples, ['-strict']);
});

test('a changed error is neither kept nor fixed', () => {
  assert.equal(classifyError('we can swim at the beach', { kept: 'can swimming', fixed: ['can go swimming'] }), 'changed');
  assert.equal(classifyError('we can go swimming', { kept: 'can swimming', fixed: ['can go swimming'] }), 'fixed');
});

test('numbers and o\'clock are normalised so "until 8" matches "until eight"', () => {
  assert.deepEqual(normaliseWords("until 8, after 10 o'clock"), ['until', 'eight', 'after', 'ten', 'oclock']);
  assert.equal(classifyError('cook in your room until 8.', { kept: 'until to eight', fixed: ['until eight'] }), 'fixed');
});

test('an inserted or substituted correct word counts against the WER; insertions at an error do not', () => {
  const script = { text: 'we can swimming in the sea', errors: [{ id: 'x', kept: 'can swimming', fixed: ['can swim'] }] };
  assert.equal(correctWordErrorRate(script, 'we can go swimming in the sea').errors, 0);
  assert.equal(correctWordErrorRate(script, 'we can swimming in a sea').errors, 1);
});

test('target: double the kept errors and no worse correct-word WER', () => {
  const before = summarise([scoreTranscript(byId.S3, 'I think the beach is a fun idea because we can swim. Nobody wants to sit on the sand. We can learn much information about history. Everyone loves eating. It\'s the best option for everyone. It has something for all the students in our class.')]);
  const after = summarise([scoreTranscript(byId.S3, byId.S3.text)]);
  assert.equal(before.kept, 0);
  assert.equal(meetsTarget(before, after).pass, true);
  assert.equal(meetsTarget(after, before).pass, false);
});

test('audio never enters git: the fixture folder ignores everything but its text files', () => {
  const ignore = readFileSync(new URL('../fixtures/audio/.gitignore', import.meta.url), 'utf8');
  assert.match(ignore, /^\*$/m);
  assert.match(ignore, /^!scripts\.mjs$/m);
});

test('the workflow runs the transcription eval only from a manual dispatch, from a draft release or espeak', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/real-model-eval.yml', import.meta.url), 'utf8');
  assert.match(workflow, /transcription_eval:/);
  // Task 47 adds the end-to-end check to the same manual-dispatch-only job.
  assert.match(workflow, /if: github\.event_name == 'workflow_dispatch' && \(inputs\.transcription_eval \|\| inputs\.transcription_e2e \|\| inputs\.transcription_webm\)/);
  assert.match(workflow, /select\(\.draft and \.tag_name == "transcription-eval-audio"\)/);
  assert.match(workflow, /espeak-ng/);
  // The feedback eval does not also run on a transcription-only dispatch.
  assert.match(workflow, /github\.event_name == 'workflow_dispatch' && !inputs\.transcription_eval && !inputs\.transcription_e2e && !inputs\.transcription_webm/);
});
