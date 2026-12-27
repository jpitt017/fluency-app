import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { AI_OTHER, AI_RIGHT, fakeOpenAnswerCheck, fakeRewriteCheck } from '../helpers/fake-rewrite-check.mjs';
import { loadAppModule } from '../helpers/load-app-module.mjs';
import { RIGHT_ANSWERS, WRONG_ANSWERS } from '../fixtures/fair-review-answers.mjs';
import {
  bareFixMatches,
  fixAnswerEquivalent,
  participleErrorFeedback,
  provenMistakeFeedback,
} from '../../lib/curriculum/fix-feedback.mjs';
import { typedOnlyPart } from '../../lib/b1b2/review-card-format.mjs';
import { keepTimePosition, onlyTimePhraseMoved } from '../../lib/curriculum/word-proof.mjs';
import { createReviewEnricher } from '../../lib/curriculum/review-card-enrichment.mjs';
import { markLearnerGrammarAnswer } from '../../lib/curriculum/learner-grammar-marking.mjs';
import { practiceErrorCard } from '../../lib/curriculum/week-practice-review.mjs';

const read = (path) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));
const details = read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json');
const enricher = createReviewEnricher({
  details,
  vocabularyBank: read('supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json'),
  vocabularyMeanings: read('lib/curriculum/vocabulary-meanings.json'),
  inputReasons: read('lib/curriculum/input-reasons.json'),
  vocabPractice: read('supabase-b1-b2/content/curriculum/vocab-review-practice-weeks-01-04.json'),
  retiredGrammar: read('lib/curriculum/retired-grammar-items.json'),
});
const card = (prompt, corrected) => ({ prompt_sentence: prompt, corrected_sentence: corrected, explanation: '' });
const outcome = (result) => (!result.matched ? 'ai' : result.fixed ? 'accept' : 'refuse');
const item = (id) => details.weeks.flatMap((week) => week.grammar.practice.items).find((entry) => entry.id === id);

test('the answer set has at least 30 correct and 30 wrong answers with varied grammar', () => {
  for (const rows of [RIGHT_ANSWERS, WRONG_ANSWERS]) {
    assert.ok(rows.length >= 30);
    assert.ok(new Set(rows.map(([grammar]) => grammar)).size >= 15);
    assert.equal(new Set(rows.map((row) => row[3])).size, rows.length);
  }
});

for (const [grammar, prompt, corrected, answer, expected] of RIGHT_ANSWERS) {
  test(`right (${grammar}): "${answer}" is never refused → ${expected}`, () => {
    const result = enricher.checkReviewCardAnswer(card(prompt, corrected), answer);
    assert.equal(outcome(result), expected, result.reason);
  });
}

for (const [grammar, prompt, corrected, answer, expected] of WRONG_ANSWERS) {
  test(`wrong (${grammar}): "${answer}" is never accepted → ${expected}`, () => {
    const result = enricher.checkReviewCardAnswer(card(prompt, corrected), answer);
    assert.equal(outcome(result), expected, result.reason);
    if (expected === 'refuse') assert.ok(result.reason.trim());
  });
}

test('a correction keeps the learner’s time phrase where it was, only when that is certain', () => {
  const kept = [
    ['Yesterday I have seen Ana.', 'Yesterday I saw Ana.', 'I have seen Ana, yesterday.', 'I saw Ana yesterday.'],
    ['Last week, my brother has bought a car.', 'Last week, my brother bought a car.', 'My brother has bought a car last week.', 'My brother bought a car last week.'],
    ['I have seen Ana yesterday.', 'I saw Ana yesterday.', 'Yesterday I have seen Ana.', 'Yesterday I saw Ana.'],
    ['She has moved here in 2023.', 'She moved here in 2023.', 'In 2023, she has moved here.', 'In 2023, she moved here.'],
    ['My sister goed to Leeds on Monday.', 'My sister went to Leeds on Monday.', 'On Monday my sister goed to Leeds.', 'On Monday my sister went to Leeds.'],
  ];
  for (const [prompt, corrected, attempt, better] of kept) assert.equal(keepTimePosition(prompt, corrected, attempt), better);
  const left = [
    // A first word that may be a name; same place already; another time; the time belongs to what was said; a word-order card; a second clause.
    ['Yesterday I have seen Ana.', 'Yesterday I saw Ana.', 'Yesterday I have saw Ana.'],
    ['Fresh bread is selled here every morning.', 'Fresh bread is sold here every morning.', 'Every morning Fresh bread is selled here.'],
    ['Yesterday I have seen Ana.', 'Yesterday I saw Ana.', 'I have seen Ana last week.'],
    ['Yesterday he say he was ill.', 'Yesterday he said he was ill.', 'He say he was ill yesterday.'],
    ['Yesterday saw I Ana.', 'Yesterday I saw Ana.', 'Saw I Ana yesterday.'],
    ['Yesterday I have cooked because Ana came.', 'Yesterday I cooked because Ana came.', 'I have cooked because Ana came yesterday.'],
    ['He is more tall than me.', 'He is taller than me.', 'He is more tall than I am.'],
  ];
  for (const row of left) assert.equal(keepTimePosition(...row), null, row[2]);
});

test('"Full sentence:" is only for an answer that is a part of the sentence', () => {
  const saw = 'Yesterday I saw Ana.';
  for (const part of ['saw', 'I saw', 'saw Ana.']) assert.equal(typedOnlyPart(part, saw), true, part);
  for (const full of ['I saw Ana yesterday.', 'yesterday, i saw ana', 'Yesterday I saw Ana.', 'I met Ana yesterday.']) assert.equal(typedOnlyPart(full, saw), false, full);
  assert.equal(typedOnlyPart('He is taller than I am.', 'He is taller than me.'), false);
  const gap = ['I promise I won\'t tell anyone your secret.', 'I promise I ___ (not / tell) anyone your secret.'];
  for (const part of ["won't tell", 'will not tell', 'am not going to tell']) assert.equal(typedOnlyPart(part, ...gap), true, part);
  assert.equal(typedOnlyPart('I promise I will not tell anyone your secret.', ...gap), false);
});

test('"You fixed part of it" appears only when one mistake is fixed and another is still there', () => {
  const two = card('I must to finish my homeworks today.', 'I must finish my homework today.');
  const partly = enricher.checkReviewCardAnswer(two, 'I must to finish my homework today.');
  assert.equal(partly.nearly, true);
  assert.equal(partly.reason, "You fixed part of it, but 'must to finish' is still wrong here.");
  const none = enricher.checkReviewCardAnswer(card('I must to go now.', 'I must go now.'), 'I must to go home now.');
  assert.equal(none.nearly, false);
  assert.equal(none.reason, "Not yet. 'must to go' is still wrong here.");
  for (const [, prompt, corrected, answer] of RIGHT_ANSWERS) {
    assert.equal(provenMistakeFeedback(prompt, corrected, answer), null, answer);
  }
});

test('a time phrase may move only in one plain clause', () => {
  for (const [moved, model] of [
    ['In May 2001 she was born.', 'She was born in May 2001.'],
    ["Tomorrow morning, we're flying to Rome.", "We're flying to Rome tomorrow morning."],
    ["Last night I didn't sleep well.", "I didn't sleep well last night."],
    ['an hour ago the train left', 'The train left an hour ago.'],
  ]) {
    assert.equal(onlyTimePhraseMoved(moved, model), true, moved);
    assert.equal(onlyTimePhraseMoved(model, moved), true, model);
  }
  for (const [moved, model] of [
    ['Yesterday he said he left.', 'He said he left yesterday.'],
    ['Tomorrow he wants to go.', 'He wants to go tomorrow.'],
    ['Yesterday I met the man Ana saw.', 'I met the man Ana saw yesterday.'],
    ['Today my birthday is.', 'My birthday is today.'],
    ["Every day I don't work.", "I don't work every day."],
    ['Last summer I will never forget.', 'I will never forget last summer.'],
    ['On Monday I only work.', 'I only work on Monday.'],
    ['Last year I have lived here since.', 'I have lived here since last year.'],
    ['Yesterday did you see Ana?', 'Did you see Ana yesterday?'],
    ['Yesterday I remember seeing Ana.', 'I remember seeing Ana yesterday.'],
    ['Yesterday saw I Ana.', 'I saw Ana yesterday.'],
  ]) assert.equal(onlyTimePhraseMoved(moved, model), false, moved);
});

test('an answer that repeats the card sentence is not accepted as a moved time phrase', () => {
  assert.equal(fixAnswerEquivalent('Yesterday I saw Ana.', 'I saw Ana yesterday.', 'Yesterday I saw Ana.'), false);
});

test('the other shared variants are accepted only when they are certain', () => {
  assert.equal(fixAnswerEquivalent('He said he was ill.', 'He said that he was ill.'), true);
  assert.equal(fixAnswerEquivalent('I like car.', 'I like that car.'), false);
  assert.equal(fixAnswerEquivalent('We ate after finishing.', 'We ate after we finished.'), true);
  assert.equal(fixAnswerEquivalent('She left before arriving.', 'She left before I arrived.'), false);
  assert.equal(bareFixMatches('I have moved to York in 2019.', 'I moved to York in 2019.', 'moved'), true);
  assert.equal(bareFixMatches('I have lost my keys.', 'I had lost my keys.', 'lost'), false);
});

test('the participle rule leaves correct English alone and still catches wrong forms', () => {
  const check = (attempt) => participleErrorFeedback({ verb: 'know', attempt, corrected: 'I had known her.' });
  for (const answer of [
    "I'd go every day if I could.", 'The money I had went on rent.', 'The car that we had broke down.',
    'We had mean teachers.', 'I have leave in May.', 'My bike had been stolen.', 'I have showed him the flat.',
    'The answer was known.', 'We have come home.', 'I had him fix it.',
  ]) assert.equal(check(answer), null, answer);
  for (const answer of [
    'I had went home.', 'The bus has went.', "I've saw it.", 'When I arrived, he had went.', "I'd knew her.",
    'I have knowed him.', 'I was known by everyone.', 'was known',
  ]) assert.ok(check(answer), answer);
});

test('no correct model sentence in the course is called a mistake', () => {
  const sentences = [];
  for (const week of details.weeks) {
    for (const entry of week.grammar.practice.items) {
      if (!['Fix', 'Rewrite'].includes(entry.step)) continue;
      for (const answer of [entry.key, ...(entry.accepted ?? [])]) sentences.push([entry, answer]);
    }
    for (const group of ['core', 'collocations', 'optional']) {
      for (const word of week.vocabulary?.[group] ?? []) if (word.example) sentences.push([null, word.example]);
    }
  }
  assert.ok(sentences.length > 100);
  for (const [entry, sentence] of sentences) {
    assert.equal(provenMistakeFeedback(entry?.prompt ?? '', entry?.key ?? '', sentence), null, sentence);
    assert.equal(participleErrorFeedback({ verb: 'know', attempt: sentence, corrected: '' }), null, sentence);
  }
});

test('authored course cards follow the same rule', () => {
  const authored = (id) => practiceErrorCard({ userId: 'learner', item: item(id), answer: 'wrong', category: 'grammar' });
  for (const [id, answer, expected] of [
    ['W1-F1', 'In 2023 I moved to Leeds.', 'accept'],
    ['W1-F1', 'I moved from York to Leeds in 2023.', 'ai'],
    ['W1-F1', 'In 2023 I have moved to Leeds.', 'refuse'],
    ['W1-F3', 'I had known her before we worked together.', 'ai'],
    ['W2-F3', "Tonight we're going to the cinema.", 'accept'],
    ['W2-F3', "We're going to the cinema together tonight.", 'ai'],
    ['W3-F1', 'You must always show your ticket.', 'ai'],
    ['W3-F1', 'You must to show your ticket here.', 'refuse'],
    ['W4-F1', 'In 1920 the museum was built.', 'accept'],
    ['W4-F1', 'In 1920 the museum was build.', 'refuse'],
  ]) {
    assert.equal(outcome(enricher.checkReviewCardAnswer(authored(id), answer)), expected, `${id}: ${answer}`);
  }
});

test('extra practice in Review accepts what the weekly exercise accepts', () => {
  for (const [id, answer, expected] of [
    ['W1-F1', 'In 2023 I moved to Leeds.', true],
    ['W1-F1', 'moved', true],
    ['W1-F1', 'In 2023 I have moved to Leeds.', false],
    ['W4-F1', 'In 1920, the museum was built.', true],
    ['W4-F1', 'The museum was build in 1920.', false],
  ]) {
    assert.equal(enricher.checkReviewPracticeItem(id, answer).correct, expected, `${id}: ${answer}`);
    assert.equal(markLearnerGrammarAnswer(item(id), answer), expected, `${id}: ${answer}`);
  }
});

// ---- The shared AI check (lib/b1b2/rewrite-ai-check.ts) ----

const REVIEW_INPUT = {
  original: 'She have two cats.', reference: 'She has two cats.', category: 'subject_verb', rewrite: 'She owns two cats.',
};
const EXERCISE_INPUT = { ...REVIEW_INPUT, exercise: { task: 'fix', practises: 'the present simple' } };

test('Review sends the same words to the AI as before the check was shared', async () => {
  const check = await fakeRewriteCheck(() => ({ fixed: true, reason: 'This is good English.' }));
  assert.equal((await check.checkRewriteWithAi(REVIEW_INPUT)).fixed, true);
  const [{ messages, model, temperature }] = check.asked;
  assert.deepEqual([model, temperature], ['openai/gpt-oss-20b', 0]);
  // Change this only with a new real-model test: it is the prompt that was tested.
  assert.equal(createHash('sha256').update(JSON.stringify(messages)).digest('hex'), 'cd1f1bb90be6760f3bfbee19b15705248712c171d74067b616892b71f7af4b8d');
});

test('an exercise tells the AI what it practises, and never accepts the target mistake', async () => {
  const check = await fakeRewriteCheck(() => ({ fixed: false, correctEnglish: true, reason: 'This changes the meaning.' }));
  const verdict = await check.checkRewriteWithAi(EXERCISE_INPUT);
  assert.deepEqual([verdict.fixed, verdict.correctEnglish], [false, true]);
  const [system, user] = check.asked[0].messages.map((message) => message.content);
  assert.match(user, /What the exercise practises: the present simple/);
  assert.match(system, /still has that mistake is never fixed/);
  assert.match(system, /Another correct structure with the same meaning is fixed/);
});

test('an unusable AI answer is no verdict, never "wrong"', async () => {
  const none = async (answer, input) => (await fakeRewriteCheck(() => answer)).checkRewriteWithAi(input);
  assert.equal(await none({ reason: 'No mark.' }, REVIEW_INPUT), null);
  assert.equal(await none({ fixed: 'no', reason: 'Text, not a mark.' }, REVIEW_INPUT), null);
  assert.equal(await none({ fixed: false, reason: 'No second mark.' }, EXERCISE_INPUT), null);
  assert.equal(await (await fakeRewriteCheck(() => ({}), { hasKey: false })).checkRewriteWithAi(REVIEW_INPUT), null);
});

test('capital letters and full stops alone never make an answer wrong', async () => {
  for (const input of [REVIEW_INPUT, EXERCISE_INPUT]) {
    const check = await fakeRewriteCheck(() => ({ fixed: false, correctEnglish: false, reason: 'Start with a capital letter.' }));
    assert.equal((await check.checkRewriteWithAi(input)).fixed, true);
  }
});

// ---- Extra practice inside a Review card ----

async function practiceRoute(ai = {}, { currentWeek = 4, userId = 'learner' } = {}) {
  const profile = { select: () => profile, eq: (column, value) => { assert.deepEqual([column, value], ['id', userId]); return profile; },
    maybeSingle: async () => (currentWeek === null ? { data: null, error: { message: 'offline' } } : { data: { current_week: currentWeek }, error: null }) };
  const check = fakeOpenAnswerCheck(ai);
  const { POST } = await loadAppModule('src/app/api/review/practice-check/route.ts', {
    'next/server': { NextResponse: { json: (body, init = {}) => ({ body, status: init.status ?? 200 }) } },
    '@/utils/supabase/server': { createServerSupabase: async () => ({
      auth: { getUser: async () => ({ data: { user: userId ? { id: userId } : null } }) },
      from: (table) => { assert.equal(table, 'profiles'); return profile; },
    }) },
    './open-answer-check': check.module,
  });
  return { ai: check.calls, post: async (itemId, answer, extra = {}) => POST({ json: async () => ({ itemId, answer, ...extra }) }) };
}

test('extra practice accepts a correct sentence that is not our model answer', async () => {
  const { post, ai } = await practiceRoute({ verdict: AI_RIGHT });
  const own = 'I went to live in Leeds in 2023.';
  const { body } = await post('W1-F1', own);
  assert.deepEqual([body.correct, body.correctSentence], [true, own]);
  assert.equal(ai.charged, 1);
  assert.equal((await post('W1-F1', 'I have moved to Leeds in 2023.')).body.correct, false);
  assert.equal(ai.charged, 1, 'a proven mistake needs no AI');
});

test('extra practice never calls an unchecked or good English answer wrong', async () => {
  for (const ai of [{ verdict: () => { throw new Error('down'); } }, { limit: 'day' }, { hasKey: false }]) {
    const { body } = await (await practiceRoute(ai)).post('W1-F1', 'I went to live in Leeds in 2023.');
    assert.deepEqual(Object.keys(body), ['notice']);
    assert.deepEqual([body.notice.message, body.notice.correctSentence], ["We couldn't check your answer.", 'I moved to Leeds in 2023.']);
  }
  const { post } = await practiceRoute({ verdict: AI_OTHER });
  const first = (await post('W3-R1', "You needn't book a table.")).body.notice;
  assert.deepEqual([first.message, first.correctSentence], ['This is correct English, but use the words in brackets.', null]);
  assert.equal((await post('W3-R1', "You needn't book a table.", { again: true })).body.notice.correctSentence, "You don't have to book a table.");
  const busy = await (await practiceRoute({ limit: 'minute' })).post('W1-F1', 'I went to live in Leeds in 2023.');
  assert.equal(busy.status, 429);
});

test('a "(1 word)" gap keeps its one answer, names the word and never says "Not quite"', async () => {
  const gaps = read('supabase-b1-b2/content/curriculum/vocab-review-practice-weeks-01-04.json').items.filter((entry) => entry.prompt.includes('(1 word)'));
  assert.equal(gaps.length, 14);
  const { post, ai } = await practiceRoute({ verdict: AI_RIGHT });
  for (const gap of gaps) {
    const { body } = await post(gap.id, 'plan');
    assert.deepEqual([body.fixedWord, body.feedback], [true, `The word we practise here is: ${gap.key}.`], gap.id);
    assert.equal((await post(gap.id, gap.key)).body.correct, true, gap.id);
  }
  assert.equal(ai.charged, 0);
  assert.match(readFileSync('components/b1b2/ReviewExtraPractice.tsx', 'utf8'), /result\.fixedWord \? '' : result\.correct/);
});

test('extra practice accepts the other gap answers the teacher chose, and no others', async () => {
  const { post, ai } = await practiceRoute({ verdict: AI_RIGHT });
  const chosen = {
    'VR-W1-regret-2': ['will regret', "'ll regret"],
    'VR-W1-settle-down-2': ['have settled', 'had settled', 'are settling', 'will settle', "'ll settle"],
    'VR-W1-keep-in-touch-2': ['been keeping'],
    'VR-W1-make-progress-2': ['is making', "'s making", 'had made', "'d made"],
    'VR-W2-intend-2': ['intended', "'m intending", 'am intending'],
    'VR-W2-plan-to-2': ['planned', 'have planned', "'ve planned", 'were planning'],
    'VR-W3-make-an-effort-2': ['have made', 'be making'],
    'VR-W3-get-in-touch-2': ['be getting'],
    'VR-W4-be-delayed-2': ['has been delayed', "'s been delayed", 'had been delayed', 'will be delayed', "'ll be delayed"],
    'VR-W4-stop-overnight-2': ['stop', 'have stopped', 'had stopped', 'are stopping', 'will stop', "'ll stop"],
    'VR-W4-break-your-journey-2': ['break', 'have broken', "'ve broken", 'had broken', 'are breaking', 'will break', "'ll break"],
    'W4-VF3': ['are still made'],
  };
  for (const [id, answers] of Object.entries(chosen)) for (const answer of answers) {
    const { body } = await post(id, answer);
    assert.equal(body.correct, true, `${id}: ${answer}`);
    // "Past simple of break is broke" would not explain "'ll break".
    if (id.startsWith('VR-')) assert.equal(body.feedback, 'That is right.', `${id}: ${answer}`);
  }
  assert.match((await post('VR-W4-break-your-journey-2', 'broke')).body.feedback, /broke/);
  for (const [id, answer] of [['VR-W3-fall-out-with-2', 'had fallen'], ['VR-W4-break-your-journey-2', 'have broke'], ['VR-W4-be-delayed-2', 'delayed']]) {
    assert.equal((await post(id, answer)).body.correct, false, `${id}: ${answer}`);
  }
  assert.equal(ai.charged, 0);
});

test('extra practice: the other modal is correct English, not a mistake', async () => {
  const { post, ai } = await practiceRoute({ verdict: AI_RIGHT });
  for (const answer of ['Could ... borrow', 'could borrow', 'Could I borrow your charger?']) {
    const { body } = await post('W3-G5', answer);
    assert.equal(body.notice?.message, 'This is correct English, but use the words in brackets.', answer);
  }
  assert.equal((await post('W3-G5', 'Could borrow', { again: true })).body.notice.correctSentence, 'Can I borrow your charger?');
  assert.ok((await post('W3-E3', 'Can ask')).body.notice);
  assert.equal((await post('W3-G5', 'Must borrow')).body.correct, false);
  assert.equal(ai.charged, 0);
});

/** Every practice item in the course: grammar, words, and the typed reading and listening questions. */
function practiceItems() {
  const bank = read('supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json');
  const words = read('supabase-b1-b2/content/curriculum/vocab-review-practice-weeks-01-04.json').items;
  return [
    ...details.weeks.flatMap((week) => week.grammar.practice.items),
    ...read('lib/curriculum/retired-grammar-items.json').weeks.flatMap((week) => week.items),
    ...words,
    ...bank.weeks.flatMap((week) => [...week.chooseVerb, ...week.wordForms]),
    ...['reading', 'listening'].flatMap((mode) => details[mode].weeks.flatMap((week) => week.questions)),
  ].map((item) => enricher.getRecordById(item.id)).filter(Boolean);
}

test('extra practice refuses every item of a week that is not open, with no answer and no AI', async () => {
  const items = practiceItems();
  assert.deepEqual([...new Set(items.map((item) => item.source))].sort(), ['grammar', 'input', 'vocab-practice', 'vocabulary']);
  assert.ok(items.every((item) => Number.isInteger(item.week)));
  for (const currentWeek of [1, 2, 3]) {
    const { post, ai } = await practiceRoute({ verdict: AI_RIGHT }, { currentWeek });
    for (const item of items.filter((entry) => entry.week > currentWeek)) {
      // The browser cannot open the week: extra fields change nothing.
      for (const id of [item.id, ` ${item.id} `]) {
        const refused = await post(id, 'zzz', { week: 1, currentWeek: 32, again: true });
        assert.deepEqual([refused.status, refused.body], [403, { error: 'This week is not open yet.' }], item.id);
      }
    }
    assert.equal(ai.charged, 0);
  }
});

test('extra practice still checks every item of the open weeks', async () => {
  for (const currentWeek of [1, 2, 3, 4, 17]) {
    const { post } = await practiceRoute({ verdict: AI_RIGHT }, { currentWeek });
    for (const item of practiceItems().filter((entry) => entry.week <= currentWeek)) {
      const { status, body } = await post(item.id, item.correctedSentence);
      assert.deepEqual([status, body.correct], [200, true], item.id);
    }
  }
});

test('a card from an open week offers only practice that is open', () => {
  let offered = 0;
  for (const item of practiceItems().filter((entry) => entry.source !== 'vocab-practice')) {
    for (const practice of enricher.enrichErrorReviewCard({ prompt_sentence: item.prompt }).practiceItems) {
      offered += 1;
      assert.ok(enricher.getRecordById(practice.id).week <= item.week, `${item.id} offers ${practice.id}`);
    }
  }
  for (const { number, vocabulary } of details.weeks) {
    for (const { target } of ['core', 'collocations', 'optional'].flatMap((group) => vocabulary[group] ?? [])) {
      for (const practice of enricher.enrichVocabReviewCard({ term: target }).practiceItems) {
        offered += 1;
        assert.ok(enricher.getRecordById(practice.id).week <= number, `${target} offers ${practice.id}`);
      }
    }
  }
  assert.ok(offered > 200);
});

test('extra practice gives no answer when the week cannot be read, to a visitor, or for an unknown item', async () => {
  const offline = await (await practiceRoute({}, { currentWeek: null })).post('W1-F1', 'zzz');
  assert.deepEqual([offline.status, offline.body], [503, { error: 'Could not check your progress.' }]);
  assert.equal((await (await practiceRoute({}, { userId: null })).post('W1-F1', 'zzz')).status, 401);
  assert.equal((await (await practiceRoute()).post('W9-F1', 'zzz')).status, 404);
});
