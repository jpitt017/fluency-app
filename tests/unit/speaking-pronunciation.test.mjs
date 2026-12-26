import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_HARD_WORDS,
  LOW_CONFIDENCE,
  flagHardWords,
} from '../../lib/b1b2/pronunciation-flags.mjs';
import {
  PRONUNCIATION_FOCUS_KEYS,
  ipaForWord,
  keyPhrasesForWeek,
  pronunciationWeek,
  resolveKeyPhraseNotes,
} from '../../lib/curriculum/pronunciation-support.mjs';

const IPA = (word) => ipaForWord(word);

function confidenceResult(entries) {
  return {
    text: entries.map((entry) => entry.word).join(' '),
    words: entries.map((entry) => ({ word: entry.word, probability: entry.probability, start: 0, end: 1 })),
    segments: [],
  };
}

test('low-confidence words are flagged, capped at three, each with British IPA and no score', () => {
  const result = confidenceResult([
    { word: 'vegetable', probability: 0.1 },
    { word: 'comfortable', probability: 0.2 },
    { word: 'station', probability: 0.3 },
    { word: 'airport', probability: 0.4 },
    { word: 'library', probability: 0.44 },
    { word: 'the', probability: 0.05 },
    { word: 'um', probability: 0.01 },
    { word: 'was', probability: 0.02 },
  ]);
  const flags = flagHardWords({
    result,
    transcript: 'The vegetable was comfortable near the station airport library um.',
    keyPhrases: [],
    ipaLookup: IPA,
    firstTryUnclear: ['vegetable', 'comfortable', 'station', 'airport', 'library', 'um'],
  });
  assert.ok(flags.length <= MAX_HARD_WORDS);
  assert.equal(flags.length, 3);
  // The lowest confidences first; glue words and fillers are never flagged.
  assert.deepEqual(flags.map((flag) => flag.word), ['vegetable', 'comfortable', 'station']);
  for (const flag of flags) {
    assert.equal(flag.reason, 'confidence');
    assert.equal(flag.audioUrl, null, 'flagged words show IPA only unless a recorded clip exists');
    assert.ok(flag.ipa && flag.ipa.includes('ˈ'), `${flag.word} needs stress-marked IPA, got ${flag.ipa}`);
    assert.ok(LOW_CONFIDENCE > 0 && LOW_CONFIDENCE < 1);
  }
  // Intelligibility only: the flag payload is words and IPA, never a score.
  const json = JSON.stringify(flags);
  assert.doesNotMatch(json, /%|score|percent|pronunciation_mark/i);
  assert.deepEqual(Object.keys(flags[0]).sort(), ['audioUrl', 'ipa', 'reason', 'sentence', 'word']);
});

test('confidently heard words are never flagged, and words without British IPA are skipped', () => {
  const confident = flagHardWords({
    result: confidenceResult([
      { word: 'vegetable', probability: 0.97 },
      { word: 'comfortable', probability: 0.99 },
    ]),
    transcript: 'The vegetable was comfortable.',
    keyPhrases: [],
    ipaLookup: IPA,
    firstTryUnclear: ['vegetable', 'comfortable'],
  });
  assert.deepEqual(confident, []);
  // A low-confidence word with no dictionary entry cannot be shown, so it is
  // skipped instead of guessing an IPA.
  const unknown = flagHardWords({
    result: confidenceResult([{ word: 'floccinaucinihilipilification', probability: 0.1 }]),
    transcript: 'floccinaucinihilipilification',
    keyPhrases: [],
    ipaLookup: IPA,
    firstTryUnclear: ['floccinaucinihilipilification'],
  });
  assert.deepEqual(unknown, []);
  // ASR-repaired words are not the learner's pronunciation either.
  const repaired = flagHardWords({
    result: confidenceResult([{ word: 'stroke', probability: 0.1 }]),
    transcript: 'TV stroke podcast',
    keyPhrases: [],
    excludeWords: ['stroke'],
    ipaLookup: IPA,
    firstTryUnclear: ['stroke'],
  });
  assert.deepEqual(repaired, []);
});

test('a missing key phrase is never flagged as a pronunciation problem', () => {
  const transcript = 'I would like to start a course.';
  const flags = flagHardWords({ transcript, keyPhrases: ['look forward to', 'think'],
    result: { words: [{ word: 'think', probability: 0.1 }] }, firstTryUnclear: ['think'], ipaLookup: ipaForWord });
  assert.deepEqual(flags, []);
});

test('the authored pronunciation support covers all 32 weeks with the seven focus keys', () => {
  assert.equal(PRONUNCIATION_FOCUS_KEYS.length, 7);
  const focusKeys = new Set(PRONUNCIATION_FOCUS_KEYS);
  for (let week = 1; week <= 32; week += 1) {
    const entry = pronunciationWeek(week);
    assert.ok(entry, `week ${week} has a pronunciation focus`);
    assert.ok(focusKeys.has(entry.focusKey), `week ${week} uses a known focus key`);
    assert.ok(entry.tip.split(/\s+/).length >= 12, `week ${week} tip is learner-facing`);
    assert.ok(/[A-Z]{2,}/.test(entry.modelStress), `week ${week} marks the stressed word`);
    assert.ok(entry.keyPhrases.length >= 2, `week ${week} has key phrases`);
    for (const phrase of entry.keyPhrases) {
      assert.ok(phrase.ipa.includes('ˈ') || phrase.ipa.includes('ˌ'), `${phrase.phrase} carries stress`);
      assert.ok(!/[ɝɚ]/.test(phrase.ipa), `${phrase.phrase} must not be rhotic`);
      assert.ok(phrase.tip.split(/\s+/).length >= 6);
    }
  }
  assert.equal(pronunciationWeek(33), null);
  assert.deepEqual(keyPhrasesForWeek(2).sort(), ["I'm going to", 'look forward to'].sort());
});

test('key-phrase notes prefer the week’s authored IPA and fall back to the Say it boxes', () => {
  const authored = resolveKeyPhraseNotes(2, ['look forward to']);
  assert.equal(authored.length, 1);
  assert.equal(authored[0].phrase, 'look forward to');
  assert.ok(authored[0].ipa.includes('/'));
  assert.ok(authored[0].stress && authored[0].weakForms && authored[0].tip);
  const fallback = resolveKeyPhraseNotes(
    2,
    ["I'm going to"],
    [{ written: "I'm going to", said: '/aɪm ˈɡəʊɪŋ tə/', tip: 'The going to stays unstressed.' }],
  );
  assert.equal(fallback.length, 1);
  assert.ok(fallback[0].ipa.includes('ˈɡəʊɪŋ'));
  assert.deepEqual(resolveKeyPhraseNotes(2, []), []);
  assert.deepEqual(resolveKeyPhraseNotes(99, ['unknown phrase']), []);
});

test('the word dictionary answers with stress-marked British IPA only', () => {
  assert.equal(ipaForWord('Vegetable'), ipaForWord('vegetable'));
  assert.equal(ipaForWord('vegetable')?.includes('ˈ'), true);
  assert.equal(ipaForWord('teacher')?.includes('ˈ'), true);
  assert.equal(ipaForWord('floccinaucinihilipilification'), null);
  assert.equal(ipaForWord(''), null);
  assert.equal(ipaForWord('!!!'), null);
  for (const word of ['get used to', 'look forward to', 'have to']) {
    assert.equal(ipaForWord(word), null, 'multi-word phrases are taught through key phrases, not the word dictionary');
  }
});

test('confirmed teaches /d/ after the final voiced consonant, not after the vowel', () => {
  const confirmed = pronunciationWeek(32).keyPhrases.find((phrase) => phrase.phrase === 'confirmed');
  assert.match(confirmed.tip, /after the voiced \/m\//);
  assert.match(confirmed.tip, /adds no syllable/);
});

test('Week 5 practises the v sound with its own sentence and three key phrases', () => {
  const week = pronunciationWeek(5);
  assert.equal(week.focusKey, 'v-sound');
  assert.equal(week.model, "I've saved every video on my new device.");
  assert.equal(week.modelStress.toLowerCase(), week.model.toLowerCase());
  assert.equal(week.linking, 'saved_every');
  assert.deepEqual(week.keyPhrases.map(({ phrase, ipa }) => [phrase, ipa]), [
    ["I've saved", '/aɪv ˈseɪvd/'],
    ['every video', '/ˈevri ˈvɪdiəʊ/'],
    ['new device', '/ˈnjuː dɪˈvaɪs/'],
  ]);
  for (const { phrase, stress } of week.keyPhrases) {
    assert.ok(week.model.includes(phrase), phrase);
    assert.match(phrase, /v/, `${phrase} has a v sound`);
    assert.equal(stress.toLowerCase(), phrase.toLowerCase());
  }
});
