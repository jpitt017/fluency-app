import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SOUND_KEY, sayItHasAudio, sayItNoteParts } from '../../lib/curriculum/say-it.ts';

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

test('weeks carry the Say it entries and Learn it shows them in its own optional panel (task 49 · 7.45)', () => {
  const practice = readFileSync(new URL('../../components/b1b2/GrammarPractice.tsx', import.meta.url), 'utf8');
  assert.match(practice, /current\.title === 'Learn it'/);
  assert.match(practice, /<SayItPanel entries=\{grammar\.sayIt\}/);
  for (const week of details.weeks) {
    assert.ok(week.grammar.sayIt.every((entry) => entry.written && entry.said && entry.tip));
  }
});

test('Say it uses one respelling system, with symbols only behind the toggle (task 49 · 7.42)', () => {
  const respelled = new Map();
  for (const week of details.weeks) {
    for (const { tip, written } of week.grammar.sayIt) {
      assert.doesNotMatch(tip, /\/[^/\s]+\/|[ˈəɪʊæʌɒɔɜθðʃʒŋː]/, `no IPA in the note: ${tip}`);
      assert.doesNotMatch(tip, /"(?:aim|aid|aiv|eyem|eyel|eyev|wuz|hafta|hasta|yoosta|workt)"/i, tip);
      for (const [, word, spelling] of tip.matchAll(/\b(was|than|can't|can|used to|I'd)\b[^"]*?"([^"]+)"/g)) {
        respelled.set(word, [...new Set([...(respelled.get(word) ?? []), spelling])]);
      }
      assert.ok(written);
    }
  }
  for (const [word, spellings] of respelled) assert.equal(spellings.length, 1, `${word}: ${spellings}`);
  assert.equal(new Set(SOUND_KEY.map((sound) => sound.ipa)).size, SOUND_KEY.length);
  const [ed] = details.weeks[0].grammar.sayIt.filter((entry) => /started/.test(entry.written));
  assert.equal(ed.tip, 'Say an extra "id" only after t or d: **started**, **needed**. Say **worked** as "wurkt".');
  const box = readFileSync(new URL('../../components/b1b2/SayItPanel.tsx', import.meta.url), 'utf8');
  assert.match(box, /SOUND_KEY\.map/);
  assert.match(box, /sayItNoteParts\(entry\.tip\)/);
});

test('the symbols cover the sounds the note compares', () => {
  const said = details.weeks.map((week) => week.grammar.sayIt.map((entry) => entry.said).join(' '));
  assert.match(said[1], /ˈɡənə/);
  assert.match(said[1], /\/wə\//);
  assert.match(said[2], /ˈtʃæt/);
  assert.match(said[3], /ˈðen/);
});

test('contractions in questions, options and cues are plain text (task 49 · 7.32, 7.39)', () => {
  for (const file of ['GrammarPractice', 'SentenceBox', 'FeedbackBits']) {
    const source = readFileSync(new URL(`../../components/b1b2/${file}.tsx`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /ContractionText|splitContractions/);
  }
});

test('Say it plays the recorded British clip only, never a device or live voice (task 49 · 7.41)', () => {
  const panel = readFileSync(new URL('../../components/b1b2/SayItPanel.tsx', import.meta.url), 'utf8');
  const speech = readFileSync(new URL('../../lib/b1b2/speech.ts', import.meta.url), 'utf8');
  const route = readFileSync(new URL('../../src/app/api/week/sentence/route.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(speech, /speechSynthesis|SpeechSynthesisUtterance/);
  assert.match(speech, /api\/speaking\/improved-tts/);
  assert.match(speech, /pickBritishVoice/);
  assert.match(panel, /resolveAudioUrl\(entry\.audioUrl\)/);
  assert.match(panel, /\{audio && <ListenButtons/);
  assert.doesNotMatch(panel, /speakPhrase|speechSynthesis/);
  assert.match(route, /withHelp/);
});

test('every note marks the word it explains, and none asks the learner to listen without audio', () => {
  assert.deepEqual(sayItNoteParts('**was** is weak: "wuhz".'), [{ text: 'was', bold: true }, { text: ' is weak: "wuhz".', bold: false }]);
  for (const week of details.weeks) for (const { tip } of week.grammar.sayIt) {
    assert.ok(sayItNoteParts(tip).some((part) => part.bold), tip);
    assert.equal(tip.split('**').length % 2, 1, `every ** is closed: ${tip}`);
    assert.doesNotMatch(tip, /\blisten\b/i);
  }
});

test('the panel is "Say it" until every line of the week has its recording', () => {
  assert.equal(sayItHasAudio([]), false);
  assert.equal(sayItHasAudio([{ audioUrl: '/a.mp3' }, {}]), false);
  assert.equal(sayItHasAudio([{ audioUrl: '/a.mp3' }, { audioUrl: '/b.mp3' }]), true);
  const panel = readFileSync(new URL('../../components/b1b2/SayItPanel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /sayItHasAudio\(entries\) \? 'Listen and say' : 'Say it'/);
  const grammar = readFileSync(new URL('../../lib/curriculum/learner-grammar.ts', import.meta.url), 'utf8');
  assert.match(grammar, /sayItHasAudio\(\(grammar\.sayIt \?\? \[\]\) as SayItEntry\[\]\) \? LEARN_IT_WITH_AUDIO_INSTRUCTION/);
});
