import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { ipaNotationIssues, RHOTIC_OR_AME } from '../../lib/curriculum/ipa-notation.mjs';
import { wordClipUrl } from '../../lib/curriculum/word-clips.mjs';
import { createReviewEnricher } from '../../lib/curriculum/review-card-enrichment.mjs';

const file = (path) => new URL(`../../${path}`, import.meta.url);
const read = (path) => readFileSync(file(path), 'utf8');
const json = (path) => JSON.parse(read(path));
const details = json('supabase-b1-b2/content/curriculum/weeks-01-04-details.json');
const cards = details.weeks.flatMap(({ number, vocabulary }) => [...vocabulary.core, ...vocabulary.collocations, ...vocabulary.optional]
  .map((card) => ({ ...card, audioUrl: wordClipUrl(number, card) })));
const { enrichVocabReviewCard } = createReviewEnricher({
  details,
  vocabularyBank: json('supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json'),
  vocabularyMeanings: json('lib/curriculum/vocabulary-meanings.json'),
  inputReasons: json('lib/curriculum/input-reasons.json'),
  vocabPractice: json('supabase-b1-b2/content/curriculum/vocab-review-practice-weeks-01-04.json'),
  retiredGrammar: json('lib/curriculum/retired-grammar-items.json'),
});

test('all 58 word cards have British IPA in the course notation', () => {
  assert.equal(cards.length, 58);
  for (const card of cards) {
    assert.match(card.ipa ?? '', /^\/.+\/$/, card.target);
    assert.match(card.ipa, /ˈ/, `${card.target} needs its main stress`);
    // "on", "with" and "be" have no stress inside these phrases.
    assert.deepEqual(ipaNotationIssues(card.ipa.replace(/(?<=[\s/])(ɒn|wɪð|bi)(?=[\s/])/g, ''), card.target), []);
    assert.doesNotMatch(card.ipa, RHOTIC_OR_AME, card.target);
  }
  const ipa = (target) => cards.find((card) => card.target === target).ipa;
  assert.equal(ipa('get used to'), '/ˌɡet ˈjuːstə/');
  assert.equal(ipa('career'), '/kəˈrɪə/');
});

test('a clip address is a file in the app or a released word card clip', () => {
  for (const { target, audioUrl } of cards) {
    if (!audioUrl) continue;
    if (audioUrl.startsWith('/')) assert.ok(existsSync(file(`public${audioUrl}`)), `${target}: ${audioUrl}`);
    else assert.match(audioUrl, /^https:\/\/[^/]+\/storage\/v1\/object\/public\/course-audio\/.*vocab-w[1-4]-[a-z-]+\.mp3$/, target);
  }
});

test('Review gets the clip of the card, and null when there is none', () => {
  const recorded = cards.find((card) => card.target === 'get used to');
  assert.equal(enrichVocabReviewCard({ term: 'Get used to', example: recorded.example }).audioUrl, recorded.audioUrl);
  assert.ok(recorded.audioUrl);
  assert.equal(enrichVocabReviewCard({ term: 'get used to', example: 'Another sentence.' }).audioUrl, null, 'the clip would say another sentence');
  assert.equal(enrichVocabReviewCard({ term: 'get used to', example: `${recorded.example} A note.` }).audioUrl, recorded.audioUrl);
  assert.equal(enrichVocabReviewCard({ term: 'turning point', definition: 'a big change' }).audioUrl, null);
  for (const card of cards) assert.equal(enrichVocabReviewCard({ term: card.target, example: card.example }).audioUrl, card.audioUrl ?? null, card.target);
});

test('the button is hidden without a clip, big enough to tap, and never plays by itself', () => {
  assert.match(read('components/b1b2/ErrorReviewStudio.tsx'), /\{vocabMeta\?\.audioUrl && <RecordedClipButton /);
  const button = read('components/b1b2/RecordedClipButton.tsx');
  assert.match(button, /className=\{SECONDARY_ACTION_BUTTON_CLASS\}/);
  assert.match(read('lib/curriculum/week-tasks.mjs'), /SECONDARY_ACTION_BUTTON_CLASS = `[^`]*min-h-11 min-w-11/);
  assert.match(button, /onClick=\{\(\) => void playRecordedAudio\(audioUrl, 1\)/, 'play() starts inside the tap');
  assert.equal(button.match(/playRecordedAudio\(/g).length, 1);
  assert.doesNotMatch(button, /autoPlay|playAudioOrSpeak|speakPhrase/);
});
