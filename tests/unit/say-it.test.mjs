import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  expandContraction,
  sayItFor,
  splitContractions,
} from '../../lib/curriculum/say-it.ts';

const details = JSON.parse(readFileSync(new URL('../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json', import.meta.url), 'utf8'));

test('the attachment supplies Say it lines for every week', () => {
  for (const week of details.weeks) {
    const entries = week.grammar.sayIt;
    // Task 49 (7.42): Say it is cut to six lines a week.
    assert.ok(Array.isArray(entries) && entries.length === 6, `week ${week.number} needs six Say it lines`);
    for (const entry of entries) {
      assert.ok(entry.written.trim());
      assert.ok(entry.said.trim());
      assert.ok(entry.tip.trim());
    }
  }
});

test('weeks carry the Say it entries and the explanation renders them as a box', () => {
  const practice = readFileSync(new URL('../../components/b1b2/GrammarPractice.tsx', import.meta.url), 'utf8');
  assert.match(practice, /current\.title === 'See it'/);
  assert.match(practice, /<SayItBox entries=\{grammar\.sayIt\} \/>/);
  for (const week of details.weeks) {
    assert.ok(week.grammar.sayIt.every((entry) => entry.written && entry.said && entry.tip));
  }
});

test('contractions are split out and expanded to their full forms', () => {
  const parts = splitContractions("I've been learning English since 2020 and I'm meeting Ana.");
  assert.deepEqual(parts.filter((part) => part.contraction).map((part) => part.text), ["I've", "I'm"]);
  assert.equal(expandContraction("I've"), 'I have');
  assert.equal(expandContraction("I'm"), 'I am');
  assert.equal(expandContraction('Could'), 'Could');
});

test('negative and full contractions keep the meaning', () => {
  assert.equal(expandContraction("mustn't"), 'must not');
  assert.equal(expandContraction("don't"), 'do not');
  assert.equal(expandContraction("'ll"), "'ll");
  assert.equal(expandContraction("I'll"), 'I will');
  assert.equal(expandContraction("she's"), 'she is / she has');
});

test('a contraction finds the Say it line that contains it', () => {
  const entries = details.weeks[0].grammar.sayIt;
  const entry = sayItFor(entries, "I've");
  assert.equal(entry?.written, "I've lived here for three years.");
  assert.equal(sayItFor(entries, 'xyz'), null);
});

test('say-it components use British server audio only and show full forms', () => {
  const feedback = readFileSync(new URL('../../components/b1b2/FeedbackBits.tsx', import.meta.url), 'utf8');
  const speech = readFileSync(new URL('../../lib/b1b2/speech.ts', import.meta.url), 'utf8');
  const route = readFileSync(new URL('../../src/app/api/week/sentence/route.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(speech, /speechSynthesis|SpeechSynthesisUtterance/);
  assert.match(speech, /api\/speaking\/improved-tts/);
  assert.match(speech, /pickBritishVoice/);
  assert.match(feedback, /speakPhrase\(entry\.written\)/);
  assert.match(feedback, /useBritishVoice/);
  assert.match(feedback, /Say it/);
  assert.match(feedback, /expandContraction/);
  assert.match(route, /withHelp/);
});
