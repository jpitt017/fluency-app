import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TRANSCRIPTION_SETTINGS,
  VERBATIM_PROMPT,
  NEVER_FLAG_WORDS,
  transcribeVerbatim,
  verbatimText,
  wordConfidences,
} from '../../lib/b1b2/verbatim-transcription.mjs';

test('the shared verbatim settings are frozen and ask for word and segment timing', () => {
  assert.ok(Object.isFrozen(TRANSCRIPTION_SETTINGS));
  assert.equal(TRANSCRIPTION_SETTINGS.model, 'whisper-large-v3-turbo');
  assert.equal(TRANSCRIPTION_SETTINGS.language, 'en');
  assert.equal(TRANSCRIPTION_SETTINGS.response_format, 'verbose_json');
  assert.deepEqual([...TRANSCRIPTION_SETTINGS.timestamp_granularities], ['word', 'segment']);
  assert.equal(TRANSCRIPTION_SETTINGS.temperature, 0);
  assert.equal(typeof TRANSCRIPTION_SETTINGS.prompt, 'string');
  for (const key of [
    'model',
    'language',
    'prompt',
    'response_format',
    'timestamp_granularities',
    'temperature',
  ]) {
    assert.ok(key in TRANSCRIPTION_SETTINGS, `settings must carry ${key}`);
  }
});

test('the verbatim prompt keeps the learner’s errors instead of correcting them', () => {
  assert.match(VERBATIM_PROMPT, /exactly what was said/i);
  assert.match(VERBATIM_PROMPT, /Never correct the grammar/i);
  assert.match(VERBATIM_PROMPT, /"he go"/);
  assert.match(VERBATIM_PROMPT, /"I have went"/);
  assert.match(VERBATIM_PROMPT, /"more better"/);
  assert.match(VERBATIM_PROMPT, /sentence breaks only/i);
  assert.match(VERBATIM_PROMPT, /Do not add commentary/i);
  assert.equal(TRANSCRIPTION_SETTINGS.prompt, VERBATIM_PROMPT);
});

test('transcribeVerbatim sends the shared settings with a mock clip and returns the result', async () => {
  const calls = [];
  const groq = {
    audio: {
      transcriptions: {
        create: async (body) => {
          calls.push(body);
          return {
            text: 'Next year I am go to Spain.',
            duration: 3.2,
            words: [{ word: 'Next', start: 0, end: 0.3, probability: 0.98 }],
            segments: [{ start: 0, end: 3.2, avg_logprob: -0.2 }],
          };
        },
      },
    },
  };
  // The mock clip stands in for the learner's recording; no network is used.
  const clip = new File(['not real audio'], 'clip.webm', { type: 'audio/webm' });
  const result = await transcribeVerbatim(groq, clip);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].model, TRANSCRIPTION_SETTINGS.model);
  assert.equal(calls[0].language, TRANSCRIPTION_SETTINGS.language);
  assert.equal(calls[0].prompt, TRANSCRIPTION_SETTINGS.prompt);
  assert.equal(calls[0].response_format, 'verbose_json');
  assert.deepEqual([...calls[0].timestamp_granularities], ['word', 'segment']);
  assert.equal(calls[0].temperature, 0);
  assert.equal(calls[0].file, clip);
  assert.equal(verbatimText(result), 'Next year I am go to Spain.');
});

test('word confidences come from word probability, then the segment midpoint, else null', () => {
  const confidences = wordConfidences({
    duration: 6,
    words: [
      { word: 'vegetable', probability: 0.2 },
      { word: 'the', probability: 0.99 },
      { word: 'comfortable', start: 4, end: 4.5 },
    ],
    segments: [{ start: 0, end: 3, avg_logprob: -0.7 }, { start: 3, end: 6, avg_logprob: -0.1 }],
  });
  assert.equal(confidences.length, 3);
  assert.equal(confidences[0].word, 'vegetable');
  assert.equal(confidences[0].confidence, 0.2);
  assert.equal(confidences[1].confidence, 0.99);
  // No probability: the word sits in the second segment, so exp(-0.1).
  assert.ok(Math.abs(confidences[2].confidence - Math.exp(-0.1)) < 1e-9);
  assert.deepEqual(wordConfidences({ text: 'only text' }), []);
  assert.deepEqual(wordConfidences(null), []);
});

test('fillers and glue words are never flagged as hard to understand', () => {
  for (const word of ['um', 'uh', 'erm', 'er', 'the', 'a', 'and', 'to', 'of', 'was', 'have']) {
    assert.ok(NEVER_FLAG_WORDS.has(word), `${word} must never be flagged`);
  }
  assert.equal(NEVER_FLAG_WORDS.has('vegetable'), false);
});
