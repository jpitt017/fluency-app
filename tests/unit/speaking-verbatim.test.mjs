import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TRANSCRIPTION_SETTINGS,
  VERBATIM_PROMPT,
  NEVER_FLAG_WORDS,
  isPromptEchoTranscript,
  isUnusableTranscript,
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

test('the verbatim prompt is example-only (no instruction sentences that Whisper can echo)', () => {
  // Task 34 B3: instruction sentences like "Do not add commentary" were echoed
  // back as fake transcripts on silent/short audio. Keep only example-style text.
  assert.doesNotMatch(VERBATIM_PROMPT, /\bdo not\b/i);
  assert.doesNotMatch(VERBATIM_PROMPT, /\bnever\b/i);
  assert.doesNotMatch(VERBATIM_PROMPT, /\bwrite exactly\b/i);
  assert.doesNotMatch(VERBATIM_PROMPT, /\bsentence breaks only\b/i);
  // The examples that anchor verbatim grammar/filler preservation stay.
  assert.match(VERBATIM_PROMPT, /\bHe go\b/);
  assert.match(VERBATIM_PROMPT, /\bI have went\b/);
  assert.match(VERBATIM_PROMPT, /\bmore better\b/);
  assert.match(VERBATIM_PROMPT, /\bum\b/i);
  assert.match(VERBATIM_PROMPT, /\ber\b/i);
  assert.equal(TRANSCRIPTION_SETTINGS.prompt, VERBATIM_PROMPT);
});

test('task 42 · 1: the prompt is written with learner errors Whisper was seen fixing, under the token limit', () => {
  // Missing -s, dropped auxiliary, modal + to, wrong -ing, missing to,
  // doubled article, singular after a number, want that + clause.
  for (const shape of [/\bShe don't\b/, /\bWe going\b/, /\bcan to park\b/, /\bthree friend\b/, /\bthe the\b/, /\bwant that he help\b/, /\bshould taking\b/, /\bhave wash\b/]) {
    assert.match(VERBATIM_PROMPT, shape);
  }
  // Never the course scripts' exact phrases: the prompt must not put a
  // learner's own error into a transcript of audio that did not contain it.
  for (const scripted of ['every days', "mustn't to", 'should buying', 'have clean', 'until to', 'Everyone love', 'all the student', 'help she', 'put it in']) {
    assert.ok(!VERBATIM_PROMPT.toLowerCase().includes(scripted.toLowerCase()), scripted);
  }
  // Groq's Whisper prompt limit is 224 tokens; ~1.4 tokens per word is a
  // safe upper estimate for plain English.
  const words = VERBATIM_PROMPT.split(/\s+/).filter(Boolean).length;
  assert.ok(words * 1.4 < 224, `prompt too long: ${words} words`);
  assert.equal(TRANSCRIPTION_SETTINGS.language, 'en');
  assert.equal(TRANSCRIPTION_SETTINGS.temperature, 0);
});

test('task 42 · 1: a real learner sentence that shares a prompt shape is not treated as an echo', () => {
  assert.equal(isUnusableTranscript('At the weekend we going to the beach with my friends and we eat paella.'), false);
  assert.equal(isUnusableTranscript('She don\'t like it, but I think my brother likes the museum more than the beach.'), false);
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

test('B4: prompt-echo and silent transcripts are unusable (never become a turn)', () => {
  // The exact case reported: Whisper echoed the old prompt instruction.
  assert.equal(isUnusableTranscript('Do not add commentary.'), true);
  assert.equal(isUnusableTranscript('Do not add commentary'), true);
  assert.equal(isPromptEchoTranscript('Use sentence breaks only.').reason, 'prompt_echo');
  assert.equal(isUnusableTranscript(''), true);
  assert.equal(isUnusableTranscript('   '), true);
  assert.equal(isUnusableTranscript('um'), true);
  assert.equal(isUnusableTranscript('Er.'), true);

  // An overlap with the current prompt example is treated as no speech.
  assert.equal(isUnusableTranscript('Um, er, like, you know.'), true);
  // Task 42: the new prompt's own sentences are echoes too.
  assert.equal(isUnusableTranscript('Um, er, so I, I think.'), true);
  assert.equal(isUnusableTranscript('We have wash the car.'), true);

  // Real learner speech is NOT rejected.
  assert.equal(isUnusableTranscript('I went to the park yesterday.'), false);
  assert.equal(isUnusableTranscript('My goal is to run a half marathon.'), false);
  assert.equal(isUnusableTranscript('He go to school every day.'), false);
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
