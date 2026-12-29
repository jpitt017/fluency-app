// The Week 5 vocabulary: complete, marked fairly, still a draft, and never in
// the browser. Section 3 of docs/plans/week-5-plan.md is the agreed list.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BROWSER_CONTENT } from '../../scripts/build-browser-content.mjs';
import { auditWeekContent } from '../../scripts/check-week-content.mjs';
import { vocabularyExercises } from '../../lib/curriculum/content/vocabulary-exercises.mjs';
import { vocabularyReview } from '../../lib/curriculum/content/vocabulary-review.mjs';
import { vocabularySentences } from '../../lib/curriculum/content/vocabulary-sentences.mjs';
import { weekDetails } from '../../lib/curriculum/content/week-details.mjs';
import { createReviewEnricher, visibleReviewSources } from '../../lib/curriculum/review-card-enrichment.mjs';
import { projectVocabularyExercises } from '../../lib/curriculum/vocabulary-exercise-projection.mjs';
import { revealOneLetterHint } from '../../lib/curriculum/vocabulary-hint.mjs';
import { markVocabularyAnswer } from '../../lib/curriculum/vocabulary-marking.mjs';
import { practisedTerms, termForExercise } from '../../lib/curriculum/vocabulary-review-link.mjs';
import { VOCABULARY_STRESS } from '../../lib/curriculum/vocabulary-stress.mjs';
import { checkVocabularyTarget } from '../../lib/curriculum/vocabulary-target-check.mjs';
import { canViewWeek, getWeekContentStatus, isLearnerVisibleWeek } from '../../lib/curriculum/week-content-status.mjs';
import { browserComponents, imports } from '../helpers/browser-imports.mjs';
import { loadAppModule } from '../helpers/load-app-module.mjs';

const json = (file) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
const FOLDER = 'supabase-b1-b2/content/curriculum';
const meanings = json('lib/curriculum/vocabulary-meanings.json');
const week = weekDetails.weeks.find((entry) => entry.number === 5);
const bank = vocabularyExercises.weeks.find((entry) => entry.week === 5);
const review = vocabularyReview.items.filter((item) => item.week === 5);
const sentences = vocabularySentences.items.filter((item) => item.id.startsWith('V5-'));
const definitions = meanings.weeks.find((entry) => entry.week === 5).definitions;
const cards = [...week.vocabulary.core, ...week.vocabulary.collocations, ...week.vocabulary.optional];
const choices = [...bank.chooseVerb, ...bank.wordForms];
const count = (text) => text.split(/\s+/).filter((word) => /[a-z0-9]/i.test(word)).length;
const mark = (id, answer) => markVocabularyAnswer(bank, id, answer);

const LEVELS = {
  password: 'B1', delete: 'B1', install: 'B1', virus: 'B1', attach: 'B1', scam: 'B2*', trick: 'B1', warn: 'B1', convince: 'B1',
  'log in': 'B2', 'click on a link': 'B1', 'switch off': 'B1', 'run out of': 'B1', 'get rid of': 'B1', 'turn out': 'B2',
};
const enricherFor = (isVisible) => createReviewEnricher(visibleReviewSources({
  details: weekDetails,
  vocabularyBank: vocabularyExercises,
  vocabularyMeanings: meanings,
  inputReasons: json('lib/curriculum/input-reasons.json'),
  vocabPractice: vocabularyReview,
  retiredGrammar: json('lib/curriculum/retired-grammar-items.json'),
}, isVisible));
const open = enricherFor(() => true);

// ------------------------------------------------------------------- content

test('the 15 agreed cards, with level, meaning, Spanish, British IPA, stress and two examples', () => {
  assert.deepEqual(Object.fromEntries(cards.map((card) => [card.target, card.cefr])), LEVELS);
  assert.deepEqual([week.vocabulary.core.length, week.vocabulary.collocations.length, week.vocabulary.newCards], [9, 6, 15]);
  for (const card of cards) {
    const { definition } = definitions.find((entry) => entry.target === card.target);
    assert.ok(count(definition) <= 12, `${card.target}: ${definition}`);
    assert.ok(card.es && card.example && card.extraExample && card.example !== card.extraExample, card.target);
    assert.match(card.ipa, /^\/[^/.]+\/$/, `${card.target}: no dots`);
    assert.doesNotMatch(card.ipa, /[ɚɝɹɾ]|oʊ|ɛ/, `${card.target}: British`);
    assert.equal(VOCABULARY_STRESS[card.target]?.toLowerCase(), card.target);
  }
  assert.deepEqual(week.vocabulary.families.map(({ base, forms }) => [base, ...forms]), [['warn', 'warning'], ['attach', 'attachment'], ['install', 'installation'], ['convince', 'convincing']]);
  for (const { forms } of week.vocabulary.families) assert.ok(definitions.some((entry) => entry.target === forms[0] && entry.kind === 'family'));
  // Both levels were checked in the English Vocabulary Profile on 27 December 2026, so there is no star.
  assert.deepEqual(week.linkers.map(({ target, cefr }) => [target, cefr]), [['apparently', 'B2'], ['at first', 'B1']]);
  for (const { target } of bank.careful) assert.ok(cards.some((card) => card.target === target), target);
});

test('all the exercises are there: 17 marked items, 2 sentences and 30 Review items', () => {
  assert.deepEqual(
    [bank.match.items, bank.text.items, bank.chooseVerb, bank.wordForms, bank.typeTheWord.items, bank.yourSentence, sentences].map((list) => list.length),
    [4, 5, 3, 2, 3, 2, 2],
  );
  assert.equal(bank.text.wordBox.length, 7);
  assert.deepEqual([...bank.text.items.map((item) => item.key), ...bank.text.notUsed].sort(), [...bank.text.wordBox].sort());
  assert.deepEqual(bank.text.items.map((item) => item.gap), [1, 2, 3, 4, 5]);
  for (const { gap } of bank.text.items) assert.equal(bank.text.body.split(`(${gap}) ___`).length, 2);
  assert.equal(review.length, 30);
  assert.equal(new Set(review.map((item) => item.id)).size, 30);
  for (const { target } of cards) {
    const own = review.filter((item) => item.term === target);
    assert.deepEqual(own.map((item) => item.options.length > 0), [true, false], `${target}: one choice, one typed`);
  }
  assert.deepEqual(sentences.map((item) => item.prompt), bank.yourSentence.map((item) => item.prompt));
});

test('every exercise word is a card, and its meaning is the meaning on the card', () => {
  for (const term of practisedTerms(bank)) assert.ok(term in LEVELS, term);
  assert.equal(termForExercise(bank, 'V5-R1'), 'warn');
  assert.equal(termForExercise(bank, 'V5-R2'), 'switch off');
  for (const item of bank.match.items) assert.equal(item.meaning, definitions.find((entry) => entry.target === item.word).definition);
  for (const [id, term] of [['V5-C1', 'click on a link'], ['V5-C2', 'run out of'], ['V5-C3', 'attach'], ['V5-F1', 'warn'], ['V5-F2', 'convince']]) {
    assert.equal(open.getRecordById(id).term, term);
    assert.ok(open.getRecordById(id).meaning, id);
  }
});

test('every reason has 8 words or more, and no sentence is used twice', () => {
  for (const item of [...bank.text.items, ...choices, ...bank.typeTheWord.items, ...review]) assert.ok(count(item.reason) >= 8, `${item.id}: ${item.reason}`);
  const fill = (item) => (item.prompt ?? item.question).replace(/___/, item.key ?? item.options[item.answer_index]).replace(/ \([^)]*\)/g, '');
  const all = [
    ...cards.flatMap((card) => [card.example, card.extraExample]), ...week.vocabulary.families.map((item) => item.example), ...week.linkers.map((item) => item.example),
    ...bank.match.items.map((item) => item.example), ...bank.text.body.split(/(?<=\.) /),
    ...[...bank.text.items, ...bank.typeTheWord.items].map((item) => item.example), ...bank.typeTheWord.items.map((item) => item.sentence),
    ...choices.map(fill), ...review.map(fill), ...sentences.flatMap((item) => item.examples), ...bank.yourSentence.map((item) => item.model),
  ].map((text) => text.toLowerCase().trim());
  assert.deepEqual(all.filter((text, index) => all.indexOf(text) !== index), []);
  const texts = [weekDetails.reading, weekDetails.listening].map(({ weeks }) => JSON.stringify(weeks.find((entry) => entry.week === 5)).toLowerCase()).join(' ');
  assert.deepEqual(all.filter((text) => texts.includes(text)), [], 'not a sentence of the reading or listening');
});

test('scam and trick, and delete and get rid of, are never options together', () => {
  const sets = [...choices, ...review.filter((item) => item.options.length)].map((item) => [item.id, item.options]);
  for (const [id, options] of [...sets, ['the word box', bank.text.wordBox]]) for (const pair of [[/scam/, /trick/], [/delet/, /rid/]]) {
    assert.ok(!pair.every((word) => options.some((option) => word.test(option))), `${id}: ${options}`);
  }
});

// ------------------------------------------------------------------- marking

test('match, word box and choices: the key is right, and every other option is wrong', () => {
  for (const item of bank.match.items) for (const { meaning } of bank.match.items) assert.equal(mark(item.id, meaning).correct, meaning === item.meaning, `${item.id}: ${meaning}`);
  for (const item of bank.text.items) for (const word of bank.text.wordBox) assert.equal(mark(item.id, word).correct, word === item.key, `${item.id}: ${word}`);
  for (const item of choices) item.options.forEach((option, index) => assert.equal(mark(item.id, option).correct, index === item.answer_index, `${item.id}: ${option}`));
});

test('type the word: every accepted answer is right without help, and usual mistakes are wrong', () => {
  for (const item of bank.typeTheWord.items) {
    assert.ok(item.accept.includes(item.key));
    for (const answer of item.accept) for (const written of [answer, answer.toUpperCase(), `  ${answer} `]) {
      const result = mark(item.id, written);
      assert.deepEqual([result.correct, result.spelling], [true, false], `${item.id}: ${written}`);
    }
    // "Show a letter" works, so the letters on the screen fit the answer.
    assert.ok(revealOneLetterHint(item), item.id);
  }
  for (const [id, answers] of Object.entries({
    'V5-R1': ['warn', 'warns', 'advised', 'warned to', 'convinced'],
    'V5-R2': ['switch off it', 'switch on it', 'switch it on', 'switch it of', 'switched it off', 'turn it off', 'delete it'],
    'V5-R3': ['get rid off', 'get out of', 'got rid of', 'get read of', 'delete'],
  })) for (const answer of answers) assert.equal(mark(id, answer).correct, false, `${id}: ${answer}`);
});

test('one missing word is still right with help, as in Weeks 1–4', () => {
  for (const [id, answer, word] of [['V5-R2', 'switch off', 'it'], ['V5-R3', 'get rid', 'of']]) {
    const result = mark(id, answer);
    assert.deepEqual([result.correct, result.spelling, result.feedback], [true, true, `Check the missing word: ${word}.`]);
  }
});

test('"turn it off" is correct English: no feedback line says that it is wrong English', () => {
  const { feedback } = mark('V5-R2', 'turn it off');
  assert.doesNotMatch(feedback, /english|incorrect|grammar|mistake/i);
  assert.doesNotMatch(bank.typeTheWord.items[1].reason, /turn/);
});

test('Review: every key and accepted answer is right, alone and in its sentence; every other option is wrong', () => {
  for (const item of review) {
    // Review skips an item whose hint is not right after its gap.
    assert.match(open.getRecordById(item.id)?.correctedSentence ?? '', /^[^(_]+[.!?]$/, `${item.id}: its hint is next to the gap`);
    for (const answer of [item.key, ...item.accepted]) {
      assert.equal(open.checkReviewPracticeItem(item.id, answer).correct, true, `${item.id}: ${answer}`);
      assert.equal(open.checkReviewPracticeItem(item.id, answer.toUpperCase()).correct, true, `${item.id}: ${answer}`);
    }
    assert.equal(open.checkReviewPracticeItem(item.id, open.getRecordById(item.id).correctedSentence).correct, true, `${item.id}: the whole sentence`);
    if (item.options.length) assert.equal(item.options.filter((option) => open.checkReviewPracticeItem(item.id, option).correct).length, 1, item.id);
  }
  for (const [id, answers] of Object.entries({
    'password-2': ['contraseña', 'pass word'], 'delete-2': ['delete', 'has deleted', 'delated'], 'install-2': ['install', 'instaled', 'have installed'],
    'virus-2': ['trick'], 'attach-2': ['attached', 'to attach', 'attaching'], 'scam-2': ['scam', 'scames'], 'trick-2': ['trick'],
    'warn-2': ['warn', 'warned to', 'was', 'had'], 'convince-2': ['convince', 'has convinced'], 'log-in-2': ['login', 'log', 'log in to'],
    'click-on-a-link-2': ['click', 'was', 'clicked in'], 'switch-off-2': ['switch off them', 'switch off', 'switch them'], 'run-out-of-2': ['out', 'of', 'out off'],
    'get-rid-of-2': ['get', 'getted', 'had'], 'turn-out-2': ['turn', 'has turned'],
  })) for (const answer of answers) assert.equal(open.checkReviewPracticeItem(`VR-W5-${id}`, answer).correct, false, `${id}: ${answer}`);
});

test('your own sentence: models, examples and other correct forms are on target; common mistakes are not', () => {
  const target = (id, answer) => checkVocabularyTarget({ id, onTargetWhen: bank.yourSentence.find((item) => item.id === id).onTargetWhen, answer });
  const good = {
    'V5-S1': ['I was warned about the dog.', 'They warned us not to swim there.', 'She warned me against buying it.', 'My mum always warns me that the road is dangerous.', 'My brother has warned me about his cat.'],
    'V5-S2': ["I'm getting rid of my car because it's old.", "The first thing I'd get rid of is my old bed because it's broken.", 'I got rid of my printer.'],
  };
  for (const item of bank.yourSentence) {
    for (const answer of [item.model, ...sentences.find((entry) => entry.id === item.id).examples, ...good[item.id]]) {
      const result = target(item.id, answer);
      assert.deepEqual([result.checked, result.met, result.missing], [true, true, []], answer);
    }
  }
  for (const [id, answer] of [
    ['V5-S1', 'My sister told me about the bad weather.'], ['V5-S1', 'My sister warned to me about the bad weather.'], ['V5-S1', 'My boss advised me about the meeting.'],
    ['V5-S2', 'I want to delete my old phone.'], ['V5-S2', 'I want to get rid my old phone because it is broken.'],
  ]) assert.equal(target(id, answer).met, false, answer);
});

// --------------------------------------------------- Weeks 1–4, draft, browser

test('Weeks 1–4 come from their own files, unchanged', () => {
  const file = (name) => json(`${FOLDER}/${name}.json`);
  assert.deepEqual(vocabularyExercises.weeks.filter((entry) => entry.week <= 4), file('vocabulary-exercises-weeks-01-04-v2').weeks);
  assert.deepEqual(vocabularyReview.items.filter((entry) => entry.week <= 4), file('vocab-review-practice-weeks-01-04').items);
  assert.deepEqual(vocabularySentences.items.filter((entry) => !entry.id.startsWith('V5-')), file('vocab-sentence-support-weeks-01-04').items);
});

test('the content check finds nothing missing in the vocabulary', () => {
  const audit = auditWeekContent({
    syllabus: { weeks: [{ number: 5 }] }, statuses: { weeks: [{ week: 5, status: 'draft' }] },
    details: weekDetails, vocabulary: vocabularyExercises, vocabReview: vocabularyReview, vocabSentences: vocabularySentences,
  });
  assert.deepEqual(audit.missing.filter(({ section }) => /vocab|word|Spanish coll|yourSentence|chooseVerb|new cards|5\.9/i.test(section) && !/reading|listening/i.test(section)), []);
  assert.deepEqual((audit.warnings ?? []).filter((entry) => entry.rule === '2.4'), []);
});

test('Week 5 is a draft: the check is closed, Review knows no Week 5 item, and the page gets no answers', async () => {
  assert.deepEqual([getWeekContentStatus(5), isLearnerVisibleWeek(5), canViewWeek(5, 'learner')], ['draft', false, false]);
  const learner = enricherFor(isLearnerVisibleWeek);
  for (const { id } of [...review, ...choices]) assert.equal(learner.getRecordById(id), null, id);
  assert.ok(learner.getRecordById('VR-W4-be-delayed-1'));

  const query = new Proxy({}, { get: (_, method) => (method === 'then' ? (resolve) => resolve({ data: { current_week: 5, placement_result: null, role: 'learner' }, error: null }) : () => query) });
  const client = { auth: { getUser: async () => ({ data: { user: { id: 'someone' } }, error: null }) }, from: () => query };
  const { POST } = await loadAppModule('src/app/api/week/vocabulary/mark/route.ts', {
    'next/server': { NextResponse: Response },
    '@/utils/supabase/server': { createServerSupabase: async () => client },
    '@/utils/supabase/admin': { createAdminSupabase: () => client },
  });
  const response = await POST(new Request('https://example.test', { method: 'POST', body: JSON.stringify({ week: 5, id: 'V5-R3', answer: 'get rid of' }) }));
  assert.deepEqual([response.status, await response.json()], [403, { error: 'This week is not open yet.' }]);

  const page = projectVocabularyExercises(bank);
  assert.doesNotMatch(JSON.stringify(page), /answer_index|"(?:key|accept|reason|model|onTargetWhen)"/);
});

test('no file that a browser component loads holds a Week 5 card, answer or text', () => {
  const collect = (value) => (typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(collect) : []);
  const texts = [...new Set(collect([week.vocabulary, week.linkers, bank, review, sentences, definitions]))].filter((text) => count(text) >= 4 && !/^Match each word|^Complete the (?:text|sentence)/.test(text));
  assert.ok(texts.length > 150, `${texts.length} texts`);
  // Short answers and item ids are too common to search for ("password" is on the
  // sign-in page), so the ids and the IPA stand for them.
  const marks = [...review, ...choices, ...bank.typeTheWord.items].map((item) => item.id)
    // "worn" sounds the same as "warn", and it is in the verb lists.
    .concat(cards.map((card) => card.ipa).filter((ipa) => ipa !== '/wɔːn/'));
  const files = new Set(browserComponents());
  for (const file of files) for (const next of imports(file)) files.add(next);
  assert.ok(files.size > 50, `${files.size} browser files`);
  const sources = [...files].map((file) => [String(file), readFileSync(file, 'utf8')]);
  for (const [file, build] of Object.entries(BROWSER_CONTENT)) sources.push([file, JSON.stringify(build())]);
  for (const [file, code] of sources) {
    assert.doesNotMatch(file, /weeks-05-08|vocabulary-(?:meanings|stress|review-link|target-check|marking)|review-card-enrichment/);
    const plain = code.replace(/\\(['"])/g, '$1');
    assert.deepEqual([...texts, ...marks].filter((text) => plain.includes(text)), [], file);
  }
  assert.deepEqual(Object.keys(json('lib/b1b2/week-vocabulary-words.json')).filter((key) => Number(key) > 4), []);
});
