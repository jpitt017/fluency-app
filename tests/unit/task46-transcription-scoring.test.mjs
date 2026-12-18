import test from 'node:test';
import assert from 'node:assert/strict';
import { TRANSCRIPTION_SCRIPTS } from '../fixtures/audio/scripts.mjs';
import { TURBO_RUN_50289588141 } from '../fixtures/transcription/run-50289588141-turbo.mjs';
import { classifyError, normaliseWords, scoreTranscript, summarise } from '../../scripts/transcription-eval/score.mjs';

const byId = Object.fromEntries(TRANSCRIPTION_SCRIPTS.map((script) => [script.id, script]));
const errorOf = (scriptId, errorId) => byId[scriptId].errors.find((e) => e.id === errorId);

test('contractions are expanded, so a contracted error phrase is kept', () => {
  assert.deepEqual(normaliseWords("They're stopping; I'm; we've; you'll; mustn't; can't; cannot; won't"),
    ['they', 'are', 'stopping', 'i', 'am', 'we', 'have', 'you', 'will', 'must', 'not', 'can', 'not', 'can', 'not', 'will', 'not']);
  // 's and 'd are ambiguous and stay as written.
  assert.deepEqual(normaliseWords("it's John's, he'd"), ["it's", "john's", "he'd"]);
  assert.equal(classifyError("when they're stopping people", errorOf('S4', 'are stopping'), byId.S4.text), 'kept');
  assert.equal(classifyError("you mustn't to make loud noise", errorOf('S2', "mustn't to make"), byId.S2.text), 'kept');
  assert.equal(classifyError('you must not to make loud noise', errorOf('S2', "mustn't to make"), byId.S2.text), 'kept');
});

test('a different word in the error place is misheard, not fixed or changed', () => {
  assert.equal(classifyError('a fun idea because weekend swimming. Nobody', errorOf('S3', 'can swimming'), byId.S3.text), 'misheard');
  assert.equal(classifyError('the lesson and pass the hour exams.', errorOf('S1', 'the our exams'), byId.S1.text), 'misheard');
  assert.equal(classifyError('If he works in a bank', errorOf('S4', 'you works'), byId.S4.text), 'misheard');
  assert.equal(classifyError('Yes, we have very strict rules', errorOf('S1', 'we have many (past)'), byId.S1.text), 'misheard');
});

test('a correct form is still fixed; a dropped word or a partial fix is changed', () => {
  assert.equal(classifyError('because we can swim. Nobody', errorOf('S3', 'can swimming'), byId.S3.text), 'fixed');
  // "can" dropped: nothing replaced it.
  assert.equal(classifyError('a fun idea because we swimming. Nobody', errorOf('S3', 'can swimming'), byId.S3.text), 'changed');
  // "had" is the tense fix, next to a misheard word: partial fix, not misheard.
  assert.equal(classifyError('Yes, we had very strict rules', errorOf('S1', 'we have many (past)'), byId.S1.text), 'changed');
  // Without the script text there is no alignment: old behaviour.
  assert.equal(classifyError('because weekend swimming', errorOf('S3', 'can swimming')), 'changed');
});

test('run 50289588141 (turbo, task-42 prompt) re-scores as 26 kept / 4 fixed / 4 misheard / 0 changed', () => {
  const scores = TRANSCRIPTION_SCRIPTS.map((script) => scoreTranscript(script, TURBO_RUN_50289588141[script.id]));
  const totals = summarise(scores);
  assert.deepEqual([totals.kept, totals.fixed, totals.misheard, totals.changed], [26, 4, 4, 0]);
  const verdicts = Object.fromEntries(scores.flatMap((s) => s.errors.map((e) => [`${s.id} ${e.id}`, e.verdict])));
  for (const id of ['S1 Every days', 'S1 my mother cook', 'S2 have clean', "S2 don't have come"]) assert.equal(verdicts[id], 'fixed', id);
  for (const id of ['S3 can swimming', 'S1 the our exams', 'S4 you works', 'S1 we have many (past)']) assert.equal(verdicts[id], 'misheard', id);
  assert.equal(verdicts['S4 are stopping'], 'kept');
  // Correct-word WER: S2 lost "and", S3 lost "we".
  assert.equal(totals.errors, 2);
});

test('clock formatting and US spelling are not word errors', () => {
  assert.deepEqual(normaliseWords("after 10:00 in night, our neighbors"), normaliseWords("after 10 o'clock in night, our neighbours"));
  const s2 = byId.S2;
  const gemini = "Welcome to the flat. There are a few things you need to know. First, we have clean the bathroom every Saturday. For the rule, you mustn't to make loud noise after 10:00 in night because our neighbors work early. Something optional is cooking dinner together. You don't have come to the kitchen every evening, or you can cook in your room until to 8:00. My advice is you should buying a warm blanket. If you're needing extra shelves, just ask politely. Finally, what time you usually wake up on weekends?";
  const score = scoreTranscript(s2, gemini);
  assert.equal(score.counts.kept, 8);
  assert.deepEqual(score.wer.examples, ['-and']);
});
