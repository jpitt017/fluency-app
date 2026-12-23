// Task 48b: the app does not guess at unclear words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { KNOW_SENTENCES, SOUND_ALIKE_SENTENCES } from '../fixtures/unclear-words.mjs';
import { completesFragment, losesWentTo, soundsLike, withUnclearWordsKept } from '../../lib/b1b2/unclear-words.mjs';
import { guessedWords, transcriptionErrorWords } from '../../lib/b1b2/misheard-words.mjs';
import { checkedSpeakingCorrections, cleanSpokenVersion } from '../../lib/b1b2/speaking-quality.mjs';
import { cleanTranscriptionArtifacts } from '../../lib/b1b2/speaking-feedback.mjs';
import { applyAllCorrections } from '../../lib/b1b2/speaking-corrections.mjs';
import { falseCorrectionReason } from '../../lib/b1b2/false-correction-guard.mjs';
import { collectWritingEdits } from '../../lib/b1b2/writing-edits.mjs';
import { americanWords, CONFUSIONS, spellingFindings } from '../../lib/b1b2/spelling-check.mjs';
import { expected } from '../fixtures/speaking/task34b-expected.mjs';
import { expectedCorrections as f21Corrections, knownUnnecessaryChanges, text as f21Text } from '../fixtures/writing/f21-live-essay.mjs';
import { T_ESSAY } from '../fixtures/writing/task44.mjs';
import { containsPhrase, matchExpected } from '../../scripts/real-model-eval/matcher.mjs';
import { LEARNER_ERROR_RULES, learnerErrorRuleFor } from '../../lib/curriculum/learner-error-repairs.mjs';

console.info = () => {};
const WEEKS = Array.from({ length: 32 }, (_, index) => index + 1);
const fix = (original, corrected_sentence, explanation = 'Use the correct word here.', error_category = 'word_choice') => ({ original, corrected_sentence, explanation, error_category, severity: 'moderate' });
const spoken = (text, items, week = 1, misheardWords = []) => checkedSpeakingCorrections(text, items, { weekNumber: week, misheardWords });
const better = (text, items, week = 1, misheardWords = []) => applyAllCorrections(text, spoken(text, items, week, misheardWords)).text ?? text;
const written = (text, items = [], week = 1) => collectWritingEdits(text, items, { weekNumber: week }).accepted.map((edit) => `${edit.original} → ${edit.corrected_sentence}`);

test('correct sentences get 0 edits in speaking and in writing, in weeks 1–32', () => {
  assert.equal(KNOW_SENTENCES.length, 5);
  assert.ok(SOUND_ALIKE_SENTENCES.length >= 20);
  for (const sentence of [...KNOW_SENTENCES, ...SOUND_ALIKE_SENTENCES]) {
    for (const week of WEEKS) {
      assert.deepEqual(spoken(sentence, [], week).map((item) => item.corrected_sentence), [], `speaking, week ${week}: ${sentence}`);
      assert.deepEqual(written(sentence, [], week), [], `writing, week ${week}: ${sentence}`);
    }
    assert.equal(cleanTranscriptionArtifacts(sentence).cleanedTranscript, sentence);
    assert.equal(cleanSpokenVersion(sentence), sentence);
    assert.deepEqual(transcriptionErrorWords(sentence), [], sentence);
  }
  assert.deepEqual(americanWords('The parking meter was broken.'), []);
});

test('1: the know → now rule is gone, for both channels', () => {
  assert.ok(!LEARNER_ERROR_RULES.some((rule) => rule.id === 'now-not-know'));
  for (const channel of ['speaking', 'writing']) assert.equal(learnerErrorRuleFor('I know have', 'I now have', 'and I know have work.', { channel }), null);
});

test('2: in speaking a model may not turn "know" + verb into "now" or a negative; the rest of its fix stays', () => {
  const text = 'I like weekends because I can to relax and I know have work.';
  for (const week of WEEKS) {
    for (const [before, after] of [['I know have work', 'I now have work'], ['know have', 'now have'], ['know', 'now'], ['I know have work', "I don't have work"], ['I know have work', "I don't have to work"], ['I know have work', 'I have work']]) {
      const kept = spoken(text, [fix(before, after)], week);
      assert.ok(!kept.some((item) => /know/.test(item.original)), `week ${week}: ${before} → ${after}`);
    }
  }
  assert.match(better(text, [fix('I can to relax and I know have work', 'I can relax and I now have work', 'After can, use the base verb.', 'modal_verb')]), /I can relax and I know have work\./);
  // Eval 51335127259, F17 run 2: an added "I" chooses a meaning as well.
  for (const [before, after] of [['I know have work', 'I know I have work'], ['know have', 'know I have'], ['know', 'know I'], ['have work', 'I have work'], ['I know have work', "I know I don't have work"], ['I know have work', 'I know that I have work']]) {
    assert.ok(!spoken(text, [fix(before, after)]).some((item) => /know|^have/.test(item.original)), `${before} → ${after}`);
  }
  const sentence = 'I like weekends because I can to relax and I know have work.';
  assert.equal(better(text, [fix(sentence, 'I like weekends because I can relax and I know I have work.', 'After can, use the base verb.', 'modal_verb')]), sentence.replace('can to relax', 'can relax'));
  assert.equal(withUnclearWordsKept(sentence, 'I like weekends because I can relax and I know I have work.', [], { wholeAnswer: true }).text, sentence.replace('can to relax', 'can relax'));
  assert.equal(withUnclearWordsKept('I know is important', 'I know it is important').text, 'I know it is important');
  // "know" stays in this one, so it is an ordinary grammar fix.
  assert.equal(withUnclearWordsKept('I know speak English', 'I know how to speak English').text, 'I know how to speak English');
});

test('2: in writing the model may still suggest now, and the verifier decides', () => {
  assert.deepEqual(written('I moved here in 2020 and I know have many friends.', [fix('I know have', 'I now have', 'Use now for the present time.', 'spelling')]).length, 1);
});

test('3: likely transcription errors are never corrected in speaking, and a real error beside them is', () => {
  const text = 'At first I live in a small flat with two estudents. The weather was berry cold, but I have many friends in my estreet.';
  assert.deepEqual(transcriptionErrorWords(text), ['berry', 'estudents', 'estreet']);
  const items = [fix('berry cold', 'very cold'), fix('in my estreet', 'in my street'), fix('two estudents', 'two students'),
    fix('At first I live in a small flat with two estudents', 'At first I lived in a small flat with two students', 'Use the past simple for a finished time.', 'tense')];
  for (const week of WEEKS) assert.equal(better(text, items, week), text.replace('I live', 'I lived'), `week ${week}`);
  assert.deepEqual(guessedWords([fix('I leave in Madrid', 'I live in Madrid'), fix('a confortable flat', 'a comfortable flat'), fix('I buyed it', 'I bought it')], 'I leave in Madrid in a confortable flat. I buyed it.'), ['leave', 'confortable']);
  for (const [a, b] of [['berry', 'very'], ['estreet', 'street'], ['leave', 'live'], ['want', "won't"], ['then', 'than'], ['walk', 'work'], ['thing', 'think'], ['there', 'their']]) assert.ok(soundsLike(a, b) && soundsLike(b, a), `${a} / ${b}`);
  for (const [a, b] of [['meet', 'met'], ['feed', 'fed'], ['know', 'knew'], ['this', 'these'], ['live', 'life'], ['make', 'take']]) assert.ok(!soundsLike(a, b), `${a} / ${b}`);
});

test('3: real wrong words and wrong forms are still corrected in speaking', () => {
  for (const [text, before, after, reason, category] of [
    ['I used a phone of my brother for make it.', 'for make it', 'to make it', 'Use to + verb to say why.', 'other'],
    ['I like this people very much.', 'this people', 'these people', 'Use these with a plural noun.', 'other'],
    ['It is more expensive that the picnic.', 'expensive that', 'expensive than', 'Use than after a comparative.', 'other'],
    ['I buyed a new phone.', 'I buyed', 'I bought', 'Buy is irregular: the past simple is bought.', 'tense'],
  ]) {
    assert.ok(!withUnclearWordsKept(before, after).words.length, before);
    assert.equal(better(text, [fix(before, after, reason, category)]), text.replace(before, after));
  }
});

test('3: "I made a photo" is corrected in every week, in speaking and in writing, with no model; "a photo album" is not', () => {
  for (const week of WEEKS) {
    for (const [said, right] of [['I made a photo of the sea.', 'I took a photo of the sea.'], ['We like making photos.', 'We like taking photos.'], ['I have made many photos in Rome.', 'I have taken many photos in Rome.']]) {
      assert.equal(better(said, [], week), right, `week ${week}`);
      assert.equal(written(said, [], week).length, 1, `week ${week}: ${said}`);
    }
    for (const right of ['We made a photo album for my mum.', 'She made the photos bigger.', 'I made a photo frame and took a photo.', 'The photos were made in 1920.']) {
      assert.deepEqual(spoken(right, [], week), [], right);
      assert.deepEqual(written(right, [], week), [], right);
    }
  }
});

test('3: a silent transcript clean-up may not swap words that sound alike', () => {
  for (const [heard, intended] of [['know have', 'now have'], ['berry', 'very'], ['want', "won't"]]) {
    const text = `I ${heard} many friends.`;
    assert.equal(cleanTranscriptionArtifacts(text, [{ heard, intended }]).cleanedTranscript, text);
  }
});

test('4: no fix completes a fragment with a verb or an "if" that the learner did not say', () => {
  const text = 'And for instance, safety and hygiene. If you wear protective clothing.';
  for (const [before, after] of [[text, 'For instance, safety and hygiene matter if you wear protective clothing.'], ['safety and hygiene', 'safety and hygiene matter'], ['safety and hygiene', 'safety and hygiene are important']]) {
    assert.equal(falseCorrectionReason(before, after, text), 'meaning_changed', after);
    for (const week of WEEKS) assert.deepEqual(spoken(text, [fix(before, after, 'Complete the fragment.', 'other')], week), []);
    assert.ok(!written(text, [fix(before, after, 'Complete the fragment.', 'other')]).some((edit) => /matter|important|hygiene/.test(edit)));
  }
  assert.ok(completesFragment('Rules are good', 'Rules are good if people follow them'));
  for (const [before, after] of [['My job very interesting', 'My job is very interesting'], ['I very tired', 'I am very tired'], ['When I would have money', 'If I had money'], ['I like it. Because is cheap', 'I like it because it is cheap']]) {
    assert.equal(completesFragment(before, after), false, `${before} → ${after}`);
  }
});

test('5: "I went to stay" never becomes "I stayed"; "I used to stay" needs a proven habit', () => {
  const habit = 'Before, I used to live in a small town. I went to stay at home most evenings.';
  const once = 'I went to stay at home with my aunt.';
  for (const text of [habit, once]) {
    for (const [before, after] of [['went to stay', 'stayed'], ['I went to stay at home', 'I stayed at home'], ['went to stay', 'was staying']]) assert.ok(losesWentTo(before, after, text), after);
    assert.ok(!spoken(text, [fix('I went to stay at home', 'I stayed at home', 'Use the past simple: stayed.', 'tense')]).length);
  }
  assert.equal(losesWentTo('went to stay', 'used to stay', habit), false);
  assert.equal(losesWentTo('went to stay', 'used to stay', once), true);
  assert.equal(losesWentTo('went to swim', 'went swimming', 'I went to swim.'), false);
});

test('6: every sound-alike swap in writing keeps its own correct sentence, and still finds the error', () => {
  const errors = ['I will go strait away.', 'We met after diner.', 'Thank you for your advise.', 'My flat is bigger then my old one.', 'I do not want to loose my job.', "It's to expensive.", 'There are to many cars.',
    'I like there house.', 'I like it because its cheap.', 'I live in a quite area.', 'I am in the city were I live.', 'We had bad whether.', 'I had chocolate desert.'];
  assert.equal(CONFUSIONS.length, errors.length);
  CONFUSIONS.forEach(({ keeps, pattern }, index) => {
    assert.ok(keeps, String(pattern));
    assert.deepEqual(spellingFindings(keeps), [], keeps);
    assert.equal(spellingFindings(errors[index]).length, 1, errors[index]);
  });
  const oneFix = (text) => spellingFindings(text).map((item) => item.replacement);
  assert.deepEqual(oneFix('My shirt was cheep.'), ['cheap']);
  assert.deepEqual(oneFix('I live whit my family.'), ['with']);
  assert.deepEqual(oneFix('She followed my advise and stayed.'), ['advice']);
});

test('6: can → can\'t needs the reason in the same sentence', () => {
  const item = fix('people can use the washing machine', "people can't use the washing machine", "Use can't.");
  const proven = 'You must not leave wet laundry in it because it smells and people can use the washing machine.';
  const correct = 'Take out the wet laundry because it smells, and then people can use the washing machine.';
  assert.equal(spoken(proven, [item], 3).length, 1);
  assert.deepEqual(spoken(correct, [item], 3), []);
});

test('eval: F4 accepts "before I relax", and F21 names its known unnecessary change', () => {
  for (const right of ['before relaxing', 'before I relax']) {
    const row = matchExpected(`I cook simple food ${right}.`, expected.F4).find((item) => item.wrong === 'before relax');
    assert.equal(row.found, true, right);
  }
  for (const { original, corrected } of knownUnnecessaryChanges) {
    assert.ok(containsPhrase(f21Text, original), original);
    assert.ok(!containsPhrase(f21Text, corrected), corrected);
  }
});

test('eval: "I wait for nobody" is not an F21 error; "don\'t have to wait for nobody" still is one', () => {
  assert.equal(expected.F21.length, 10);
  assert.equal(f21Corrections.length, 10);
  assert.ok(![...expected.F21.map((item) => item.wrong), ...f21Corrections.map((item) => item.original)].some((wrong) => /nobody/.test(wrong)));
  assert.deepEqual(knownUnnecessaryChanges, [{ original: 'I wait for nobody', corrected: "I don't wait for anyone" }]);
  assert.match(T_ESSAY.text, /you don't have to wait for nobody/);
  assert.ok(T_ESSAY.expected.some((item) => item.wrong === 'wait for nobody'));
});
