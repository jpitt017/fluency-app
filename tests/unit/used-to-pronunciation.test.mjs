import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { flagHardWords } from '../../lib/b1b2/pronunciation-flags.mjs';
import { ipaForWord, pronunciationWeek } from '../../lib/curriculum/pronunciation-support.mjs';
import { usedIpa } from '../../lib/curriculum/used-to.mjs';

const check = (expected, sentences) => {
  for (const sentence of sentences) assert.equal(usedIpa(sentence), expected, sentence);
};

test('"used to" + verb after a subject has an s sound', () => check('ˈjuːst', [
  'I used to live in Madrid.',
  'In my old town, I used to see my friends every weekend.',
  'When I was a child I used to play outside.',
  'I never used to cook.',
  'I used to always walk to school.',
  'My parents used to take me to the beach.',
  'My friends and I used to sing together.',
  'There used to be a cinema here.',
  "It's bigger than it used to be.",
  'The house I used to live in was small.',
  'My sister, who used to work there, told me.',
]));

test('be or get + "used to" + noun, pronoun or -ing has an s sound', () => check('ˈjuːst', [
  'It took me a month to get used to living alone.',
  "I'm used to the noise now.",
  'I’m not used to it.',
  'She is used to working at night.',
  "We're used to our new house.",
  'They got used to him quickly.',
  "I'm slowly getting used to it.",
  'He has never been used to waiting.',
  'Are you used to living here?',
]));

test('is/are/was/were/been + "used to" + base verb has a z sound', () => check('ˈjuːzd', [
  'The hall is used to hold concerts.',
  'These rooms are used to store food.',
  'The old station was used to keep animals.',
  'They were used to make bread.',
  'It has been used to teach English.',
  "It's often used to bring people together.",
  'It can be used to make tea.',
]));

test('"used" without "to" is the normal verb', () => check('ˈjuːzd', [
  'I used a map.',
  'The car is used every day.',
  'We used our phones.',
]));

test('no tip when the text does not show which one it is', () => check(null, [
  'The tools I used to build it were old.',
  'It was a machine used to cut paper.',
  'This is the phone my mum used to call me.',
  "I'm used to work.",
  'I was used to wake up early.',
  'I got used to live alone.',
  "It wasn't used to its full potential.",
  'We have used to go.',
  'I used to',
  'I used to living here.',
  '',
  // One recording with both sounds: we cannot tell which word was unclear.
  'I used to live here. I used a map.',
]));

test('the speaking feedback uses the whole answer, and gives no tip when it is unclear', () => {
  const flags = (transcript) => flagHardWords({
    transcript,
    result: { words: [{ word: 'used', probability: 0.1 }] },
    firstTryUnclear: ['used'],
    ipaLookup: ipaForWord,
  });
  assert.equal(flags('I used to live in Leeds.')[0].ipa, 'ˈjuːst');
  assert.equal(flags('The hall is used to hold concerts.')[0].ipa, 'ˈjuːzd');
  assert.deepEqual(flags('The tools I used to build it were old.'), []);
  assert.deepEqual(flags('I used to live here. I used a map.'), []);
});

test('the dictionary keeps the normal verb, and "get used to" is corrected', () => {
  assert.equal(ipaForWord('used'), 'ˈjuːzd');
  assert.equal(pronunciationWeek(1).keyPhrases.find((item) => item.phrase === 'get used to').ipa, '/ˌɡet ˈjuːstə/');
  const content = readFileSync(new URL('../../supabase-b1-b2/content/curriculum/pronunciation-weeks-01-32.json', import.meta.url), 'utf8');
  assert.doesNotMatch(content, /juːzd tə/);
});
