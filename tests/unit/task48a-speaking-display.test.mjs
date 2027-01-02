// Task 48a · B: Better, "One thing to try next time", the fix list and the
// sound tips. All sentences are invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_SPEAKING_TIP, displayBetter, isSpellingOnlyChange, repeatsASentence, speakingTip, spokenDisplayText, spokenFixesOnly, tidyTip } from '../../lib/b1b2/spoken-display.mjs';
import { cleanSpokenVersion, hasObviousLeftoverError } from '../../lib/b1b2/speaking-quality.mjs';
import { pickPracticeSentence, pickRerecordSentence, rankTryTwoFixes } from '../../lib/b1b2/speaking-corrections.mjs';
import { consistentGrammarVocabularyScore } from '../../lib/b1b2/speaking-score.mjs';
import { SOUND_RULES, soundTips, tipRepeatsWord, visibleSoundTips } from '../../lib/b1b2/speaking-feedback.mjs';

test('10: Better has no um, uh or er and has British spelling', () => {
  assert.equal(cleanSpokenVersion('Um, my neighbors are, uh, friendly. Umm. We erm organize a party in the center.'), 'My neighbours are, friendly. We organise a party in the centre.');
  assert.equal(spokenDisplayText('My favorite color is gray'), 'My favourite colour is grey');
  assert.equal(spokenDisplayText('I realized it, hmm, when I was traveling with my mom'), 'I realised it, when I was travelling with my mum');
  for (const text of ['The umbrella is under the herb shelf.', 'Her error was a big one.', 'The screw is 10 mm long.', 'We resized the photo and won a prize.', 'I use a computer program.', 'The parking meter is broken.', 'My job tires me.', 'We saw Rockefeller Center.', 'I learned it at university.']) {
    assert.equal(spokenDisplayText(text), text);
  }
});

test('10: a cleaned highlight can still be found in the cleaned Better text', () => {
  const better = displayBetter({ text: 'I like my neighbors, um, a lot.', changes: [{ before: 'my neighbor', after: 'my neighbors', reason: 'Use the plural.' }] });
  assert.equal(better.text, 'I like my neighbours, a lot.');
  assert.ok(better.text.includes(better.changes[0].after));
  assert.equal(better.changes[0].before, 'my neighbor');
  assert.equal(displayBetter(null), null);
  assert.deepEqual(displayBetter(better), better);
});

test('11: a difference that nobody can hear is a spelling-only change', () => {
  for (const [before, after] of [['everyday', 'every day'], ['I cook everyday.', 'I cook every day.'], ['any more', 'anymore'], ['well known', 'well-known'], ['its cold', "it's cold"], ['your right', "you're right"], ['my friends house', "my friend's house"], ['neighbors', 'neighbours'], ['too', 'to'], ['10:00', "ten o'clock"]]) {
    assert.equal(isSpellingOnlyChange(before, after), true, `${before} → ${after}`);
  }
  for (const [before, after] of [['two suitcase', 'two suitcases'], ['more easy', 'easier'], ['I go', 'I went'], ['we were', "we're"], ['it is', 'its'], ['before the Monday', 'before Monday'], ['for', 'to']]) {
    assert.equal(isSpellingOnlyChange(before, after), false, `${before} → ${after}`);
  }
});

const everyday = { original: 'everyday', corrected_sentence: 'every day', error_category: 'word_choice', explanation: 'Write it as two words.' };
const suitcase = { original: 'two suitcase', corrected_sentence: 'two suitcases', error_category: 'countable_uncountable', explanation: 'After two, use the plural suitcases.' };

test('11: "Fix these" skips a spelling-only difference', () => {
  assert.deepEqual(rankTryTwoFixes([everyday]), []);
  assert.deepEqual(rankTryTwoFixes([everyday, suitcase]).map((fix) => fix.after), ['two suitcases']);
  assert.deepEqual(spokenFixesOnly([{ before: 'everyday', after: 'every day' }, { before: 'more easy', after: 'easier' }]).map((fix) => fix.after), ['easier']);
});

test('11: "Record this sentence again" skips it, and still works next to a filler or a US spelling', () => {
  const transcript = 'I cook dinner everyday. I packed two suitcase for my, um, neighbors.';
  assert.equal(pickPracticeSentence(transcript, 'I cook dinner every day.', [{ before: 'everyday', after: 'every day' }]), null);
  const practice = pickPracticeSentence(transcript, 'I cook dinner every day. I packed two suitcases for my, neighbours.', [{ before: 'everyday', after: 'every day' }, { before: 'two suitcase', after: 'two suitcases' }], { isClean: (text) => !hasObviousLeftoverError(cleanSpokenVersion(text)) });
  assert.match(cleanSpokenVersion(practice.corrected), /two suitcases for my, neighbours/);
  assert.match(pickRerecordSentence(transcript, [{ before: 'everyday', after: 'every day' }, { before: 'two suitcase', after: 'two suitcases' }]), /two suitcase/);
});

test('11: the score treats a spelling-only difference as no error', () => {
  const transcript = 'My neighbourhood is remarkably peaceful, although the surrounding boulevards become chaotic during rush hour. Residents frequently gather beneath the enormous chestnut trees, exchanging gossip and homemade pastries. I particularly appreciate the picturesque courtyard behind our building, where musicians occasionally perform melancholic ballads. Everyone contributes something, and newcomers immediately feel included. That atmosphere convinced me to stay here everyday of the week and invite my relatives to visit. They often bring two suitcase, and we laugh about that, because they only stay for one or two nights before they go home again.';
  assert.equal(consistentGrammarVocabularyScore(4, { transcript, shown: [everyday], everyCheckFinished: true }), 5);
  assert.equal(consistentGrammarVocabularyScore(4, { transcript, shown: [everyday, suitcase], everyCheckFinished: true }), 4);
});

test('12: a repeated sentence is never the tip', () => {
  const transcript = 'I live in a small town near the sea. I go always to the market.';
  const better = 'I live in a small town near the sea. I always go to the market.';
  for (const repeated of ['Try again: "I always go to the market.".', 'I always go to the market.', 'Next time, say “I live in a small town near the sea.”']) {
    assert.equal(repeatsASentence(repeated, [transcript, better]), true, repeated);
    assert.equal(speakingTip([repeated], { transcript, better }), DEFAULT_SPEAKING_TIP);
    assert.equal(speakingTip([repeated, 'Add one reason with because.'], { transcript, better }), 'Add one reason with because.');
  }
  assert.equal(speakingTip(['In British English, “neighbourhood” is the usual spelling.', '', null]), DEFAULT_SPEAKING_TIP);
});

test('12: a tip has one full stop, closed quotes, no filler and British spelling', () => {
  assert.equal(tidyTip('Try to say: "I have been there.".'), 'Try to say: "I have been there."');
  assert.equal(tidyTip('For an arrangement, try: “I\'m meeting my friend.”.'), 'For an arrangement, try: “I\'m meeting my friend.”');
  assert.equal(tidyTip('Add one more reason..'), 'Add one more reason.');
  assert.equal(tidyTip('Add one more reason .'), 'Add one more reason.');
  assert.equal(tidyTip('Use a linking word, for example “however'), 'Use a linking word, for example “however”');
  assert.equal(tidyTip('Say more about, um, your neighbors'), 'Say more about, your neighbours.');
  assert.equal(tidyTip('What did you do next?'), 'What did you do next?');
});

test('12: a sound tip is skipped when the respelling is the word itself', () => {
  assert.equal(tipRepeatsWord({ word: 'best', tip: "Close both lips for b: best = 'best'." }), true);
  assert.equal(tipRepeatsWord({ word: 'visit', tip: "Lower lip on your teeth for v: visit = 'VIZ-it', not 'BIZ-it'." }), false);
  const shown = (text) => soundTips(text).map((item) => item.word.toLowerCase());
  assert.deepEqual(shown('The best thing is big.'), []);
  // The next word of the same rule is used instead.
  assert.ok(shown('The best village.').includes('village'));
  for (const rule of SOUND_RULES) for (const word of rule.words ?? Object.keys(rule.tips ?? {})) {
    for (const tip of soundTips(`We say ${word} here.`)) assert.equal(tipRepeatsWord(tip), false, word);
  }
  // Saved feedback may still hold such a tip: no tip left means no heading.
  assert.deepEqual(visibleSoundTips([{ word: 'best', label: 'The v and b sounds', tip: "Close both lips for b: best = 'best'." }]), []);
});

test('12: the feedback page uses these rules and hides an empty sounds section', () => {
  const page = readFileSync(new URL('../../components/b1b2/SpeakingFeedbackDetails.tsx', import.meta.url), 'utf8');
  assert.match(page, /const wordsToBetter = displayBetter\(feedback\.wordsToBetter\)/);
  assert.match(page, /const tryTwoFixes = spokenFixesOnly\(feedback\.tryTwoFixes\)/);
  assert.match(page, /const oneThingToTry = speakingTip\(/);
  assert.match(page, /visibleSoundTips\(feedback\.soundTips, weekNumber\);\s*if \(!tips\.length\) return null;/);
});
