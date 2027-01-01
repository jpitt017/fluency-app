// When a 4 may become a 5, what clear paragraphs are worth, and when two drafts
// can be compared.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { validateWritingFeedback } from '../../lib/b1b2/feedback-schema.ts';
import { MARKS_VERSION } from '../../lib/b1b2/model-marks.mjs';
import { evaluateSpeakingTranscript } from '../../lib/b1b2/speaking-evaluation.ts';
import { consistentGrammarVocabularyScore, hasWideVocabulary, wideVocabularyWords } from '../../lib/b1b2/speaking-score.mjs';
import { bandChangeGroups, sameMarkingRules } from '../../lib/b1b2/writing-revision.mjs';
import { TASK42_FIXTURES } from '../fixtures/speaking/task42.mjs';

const WIDE = TASK42_FIXTURES.F31.transcript.replace('a half an hour', 'half an hour');
const clean = { transcript: WIDE, corrections: [], everyCheckFinished: true };

test('the jump to 5: only from 4, with every check finished and nothing found', () => {
  assert.equal(consistentGrammarVocabularyScore(4, clean), 5);
  for (const score of [null, 0, 1, 2, 3, 5]) assert.equal(consistentGrammarVocabularyScore(score, clean), score);
  assert.equal(consistentGrammarVocabularyScore(4, { ...clean, everyCheckFinished: false }), 4);
  assert.equal(consistentGrammarVocabularyScore(4, { transcript: WIDE, corrections: [] }), 4, 'without news of the checks, no jump');
  assert.equal(consistentGrammarVocabularyScore(4, { ...clean, corrections: [{ original: 'I go always', corrected_sentence: 'I always go' }] }), 4);
});

test('Spanish words, names and wrong spellings do not show a wide range of English', () => {
  const spanish = 'I went to the supermercado with my abuela and we bought chorizo, jamon and tortilla for the fiesta in the barrio. She is embarazada and very beautifull and exited about the establishement.';
  assert.deepEqual(wideVocabularyWords(spanish), []);
  assert.equal(hasWideVocabulary(`${spanish} ${'I like it a lot and we go there every week. '.repeat(6)}`), false);
  assert.deepEqual(wideVocabularyWords('A tranquil courtyard with a mañana feeling.').sort(), ['courtyard', 'tranquil']);
  assert.ok(hasWideVocabulary(WIDE));
});

const reply = (content) => ({ choices: [{ message: { content: JSON.stringify(content) } }], usage: {} });
/** One speaking answer, marked 4 or `score`. `extra` answers the checks after the marking. */
async function speak({ score = 4, corrections = [], extra = () => reply({ corrections: [] }), fallback = false } = {}) {
  const saved = [];
  let first = true;
  const groq = { chat: { completions: { create: async (params) => {
    if (params.messages[0].content.includes('independent English correction verifier')) {
      const { edits } = JSON.parse(params.messages[1].content.split('\n').slice(1).join('\n'));
      return reply({ edits: edits.map(({ id }) => ({ id, original_correct: 'yes', corrected_correct: 'yes', same_meaning: 'yes' })) });
    }
    if (params.messages[0].content.includes('"areas": {')) {
      if (fallback && first) { first = false; throw Object.assign(new Error('down'), { status: 503 }); }
      return reply({ areas: { grammar_and_vocabulary: { score }, discourse_management: { score: 4 } }, corrections, improvedResponse: WIDE });
    }
    return extra(params);
  } } } };
  const supabase = { rpc: async (name, args) => { if (name === 'set_owned_ai_eval_cache') saved.push(args.p_response); return { data: null }; } };
  const result = await evaluateSpeakingTranscript({ groq, supabase, transcript: WIDE, prompt: 'A place you like', targetPhrase: '', weekNumber: 4, cueLabels: [] });
  return { mark: result.validated.areas.grammar_and_vocabulary.score, saved, result };
}

test('speaking: a clean strong answer goes from 4 to 5, and the saved copy says the same', async () => {
  const { mark, saved } = await speak();
  assert.equal(mark, 5);
  assert.equal(saved[0].areas.grammar_and_vocabulary.score, 5);
  assert.equal((await speak({ score: 2 })).mark, 2, 'a 2 is never raised');
});

test('speaking: no jump when a check failed, another model marked it, or a suggestion was dropped', async () => {
  const failed = await speak({ extra: () => { throw Object.assign(new Error('busy'), { status: 429 }); } });
  assert.equal(failed.mark, 4);
  assert.equal(failed.saved.length, 0, 'an answer with fewer checks is not kept');
  assert.equal((await speak({ fallback: true })).mark, 4);
  const suggestion = { original: 'I go to almost every week', corrected_sentence: 'I visit almost every week', explanation: 'Use visit.', error_category: 'word_choice' };
  assert.equal((await speak({ corrections: [suggestion] })).mark, 4, 'dropped, but something was found');
  assert.equal((await speak({ extra: () => reply({ corrections: [suggestion] }) })).mark, 4, 'also when only the second check found it');
});

test('writing: clear paragraphs are worth a 3, never a 4', () => {
  const text = `Dear Sam,\n\n${['I moved to a new city last year and I like my small flat because it is near the park.', 'At first I felt lonely, but my neighbours invited me to dinner and we talked for hours.', 'Now I feel at home, and I would like to show you the old market when you visit.'].join('\n\n')}\n\nBest wishes,\nAlex`;
  const mark = (score) => validateWritingFeedback({ corrections: [], areas: Object.fromEntries(['content', 'communicative_achievement', 'organisation', 'language']
    .map((key) => [key, { score: key === 'organisation' ? score : 3, strength: '', improvement: '' }])) }, text, {}).areas.organisation.score;
  assert.deepEqual([1, 2, 3, 4, 5].map(mark), [3, 3, 3, 4, 5]);
});

test('two drafts are compared only when the same rules marked them', () => {
  const old = { areas: {} };
  const now = { areas: {}, marksVersion: MARKS_VERSION };
  assert.equal(sameMarkingRules(old, now), false);
  assert.equal(sameMarkingRules(now, old), false);
  assert.equal(sameMarkingRules(now, { ...now }), true);
  assert.equal(sameMarkingRules(old, { ...old, marksVersion: null }), true, 'two old drafts can still be compared');
  assert.deepEqual(bandChangeGroups({ language: { score: null } }, { language: { score: 3 } }), [], 'a missing mark is not a change');
  for (const page of ['components/labs/WritingLab.tsx', 'src/app/portfolio/page.tsx']) assert.match(readFileSync(page, 'utf8'), /sameMarkingRules\([^)]+\)\s*\?\s*bandChangeGroups\(/, page);
  for (const route of ['writing/correct', 'speaking/evaluate', 'week/speaking/check']) {
    assert.match(readFileSync(`src/app/api/${route}/route.ts`, 'utf8'), /areas[^\n]*,\n\s+marksVersion: MARKS_VERSION,/, route);
  }
});
