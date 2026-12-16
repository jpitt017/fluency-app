import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SOUND_RULES, soundTips } from '../../lib/b1b2/speaking-feedback.mjs';
import { readableSound, splitIpaRuns, visibleSoundText } from '../../lib/b1b2/sound-symbol-text.mjs';

/** Words that each pattern rule fires on, for the rendered-text sweep. */
const PATTERN_SAMPLES = {
  's-cluster': ['small', 'speak', 'street', 'school', 'smile', 'snow', 'sleep', 'sweet', 'square', 'scared'],
  th: ['think', 'three', 'healthy', 'month', 'nothing', 'birthday', 'mouth'],
};

function tipFor(rule, word) {
  return rule.tips?.[word] ?? rule.tipFor?.(word) ?? rule.tip;
}

/** What the page shows before anything is tapped: "word · label" and the tip. */
function rendered(word, rule) {
  return { heading: `${word} · ${visibleSoundText(rule.label)}`, tip: visibleSoundText(tipFor(rule, word)) };
}

function assertReadable(text, word, context) {
  assert.doesNotMatch(text, /\bsound sound\b/i, `${context}: ${text}`);
  assert.doesNotMatch(text, /\blike sound\b/i, `${context}: ${text}`);
  assert.doesNotMatch(text, /\bsyllable sound\b/i, `${context}: ${text}`);
  assert.doesNotMatch(text, /(?:^|[\s:,])sound as in\b/i, `${context}: ${text}`);
  assert.doesNotMatch(text, /\/\s*\//, `${context}: empty slashes in ${text}`);
  assert.doesNotMatch(text, /''/, `${context}: empty quotes in ${text}`);
  if (word) assert.match(text.toLowerCase(), new RegExp(`\\b${word}\\b`), `${context}: the word is named in ${text}`);
}

test('every sound rule renders readable text that names the word', () => {
  for (const rule of SOUND_RULES) {
    const words = rule.words ?? PATTERN_SAMPLES[rule.id];
    assert.ok(words?.length, `rule ${rule.id} has words to check`);
    for (const word of words) {
      if (rule.pattern) assert.ok(rule.pattern.test(word), `${rule.id} fires on ${word}`);
      const { heading, tip } = rendered(word, rule);
      assertReadable(heading, '', `${rule.id}/${word} heading`);
      assertReadable(tip, word, `${rule.id}/${word} tip`);
    }
  }
});

test('the two live tips read as the owner asked', () => {
  const small = soundTips('Right now, I live in a small flat near the city centre.', { weekNumber: 1 }).find((tip) => tip.word === 'small');
  assert.ok(small, 'small gets the s-cluster tip');
  assert.equal(`${small.word} · ${visibleSoundText(small.label)} — ${visibleSoundText(small.tip)}`,
    "small · Starting with s — Begin with a short /s/ sound, then join the next letter straight away, as in 'small'. Don't add an 'e' before the s.");
  const lived = soundTips('I lived there for three years.', { weekNumber: 1 }).find((tip) => tip.word === 'lived');
  assert.ok(lived, 'lived gets the -ed tip');
  assert.equal(`${lived.word} · ${visibleSoundText(lived.label)} — ${visibleSoundText(lived.tip)}`,
    "lived · Past ending /d/ — After a v sound, -ed sounds like /d/: lived = 'livd'.");
});

test('plain-letter sounds stay in the sentence; symbols get a readable label', () => {
  assert.deepEqual(splitIpaRuns('-ed sounds like /d/: lived'), [{ text: '-ed sounds like /d/: lived' }]);
  assert.equal(visibleSoundText("After a t sound, -ed adds a syllable /ɪd/: wanted = 'WON-tid'."),
    "After a t sound, -ed adds a syllable 'id': wanted = 'WON-tid'.");
  assert.equal(readableSound('/ɪd/'), 'id');
  assert.equal(readableSound('/θ/'), 'th');
  assert.equal(readableSound('/ˈhæftə/'), 'HAftuh');
  // A run that is not a sound (a date, a fraction) is left as written.
  assert.equal(visibleSoundText('Open 9/5 to 10/5.'), 'Open 9/5 to 10/5.');
  const symbol = splitIpaRuns('It is /ˈhæftə/ in fast speech.').find((part) => part.ipa);
  assert.deepEqual(symbol, { ipa: '/ˈhæftə/', label: "'HAftuh'" });
});

test('the toggle never falls back to the placeholder word "sound"', () => {
  const view = readFileSync(new URL('../../components/b1b2/FeedbackBits.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(view, /:\s*'sound'\s*\}/, 'no literal "sound" as the collapsed label');
  assert.match(view, /part\.label/);
  assert.match(view, /from '@\/lib\/b1b2\/sound-symbol-text\.mjs'/);
});

test('real transcripts across weeks never render a placeholder', () => {
  const samples = [
    'Right now, I live in a small flat near the city centre. I lived there since three years.',
    'I think we should visit the museum because I wanted to learn about history.',
    'Last summer I walked to the station and I started a new job in a big school.',
    'We stayed in a quiet street and I enjoyed the weather every month.',
  ];
  for (const [index, transcript] of samples.entries()) {
    for (const week of [1, 8, 16, 32]) {
      for (const tip of soundTips(transcript, { weekNumber: week })) {
        assertReadable(visibleSoundText(tip.label), '', `sample ${index} week ${week} label`);
        assertReadable(visibleSoundText(tip.tip), tip.word.toLowerCase(), `sample ${index} week ${week} tip`);
      }
    }
  }
});
