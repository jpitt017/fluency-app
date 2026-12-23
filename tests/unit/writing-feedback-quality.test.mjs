import * as writingEdits from '../../lib/b1b2/writing-edits.mjs';
import * as spellingCheck from '../../lib/b1b2/spelling-check.mjs';
import * as phraseErrorFinders from '../../lib/curriculum/phrase-error-finders.mjs';
import * as taskTips from '../../lib/b1b2/task-tips.mjs';
import * as feedbackDisplay from '../../lib/b1b2/feedback-display.mjs';
import { text as draftTwo, candidate as draftTwoCandidate } from "../fixtures/writing/task33.mjs";
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import ts from 'typescript';
import * as levelGuard from '../../lib/b1b2/level-guard.mjs';
import * as improvedAnswer from '../../lib/b1b2/improved-answer.mjs';
import * as unclearWords from '../../lib/b1b2/unclear-words.mjs';
import * as misheardWords from '../../lib/b1b2/misheard-words.mjs';
import * as possibleMistake from '../../lib/b1b2/possible-mistake.mjs';
import * as speakingFeedback from '../../lib/b1b2/speaking-feedback.mjs';
import * as speakingQuality from '../../lib/b1b2/speaking-quality.mjs';
import * as speakingCorrections from '../../lib/b1b2/speaking-corrections.mjs';
import * as aiReviewCardFilter from '../../lib/b1b2/ai-review-card-filter.mjs';
import * as britishEnglish from '../../lib/b1b2/british-english.mjs';
import * as reviewNewCards from '../../lib/curriculum/review-new-cards.mjs';
import * as diffModule from '../../lib/b1b2/diff.ts';
import * as quality from '../../lib/b1b2/writing-feedback-quality.mjs';
import * as writingRevision from '../../lib/b1b2/writing-revision.mjs';
import * as reviewCardSentence from '../../lib/b1b2/review-card-sentence.mjs';

const require = createRequire(import.meta.url);
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const details = JSON.parse(read('supabase-b1-b2/content/curriculum/weeks-01-04-details.json'));
const evalSet = JSON.parse(read('tests/fixtures/writing-feedback-eval.json'));

// The validator is TypeScript; load it the same way the cambridge test does.
function transpileLoad(path, modules) {
  const compiled = ts.transpileModule(read(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require(name) {
      if (!(name in modules)) throw new Error(`Unexpected import ${name} in ${path}`);
      return modules[name];
    },
    process: { env: {} },
    crypto: { randomUUID },
    Blob,
    Buffer,
    URL,
    Date,
    Set,
    Map,
    console: { error() {}, warn() {} },
  });
  return exports;
}

const promptGuard = transpileLoad('lib/b1b2/prompt-guard.ts', {});
const feedbackSchema = transpileLoad('lib/b1b2/feedback-schema.ts', {
  zod: require('zod'),
  './diff': diffModule,
  '../curriculum/review-new-cards.mjs': reviewNewCards,
  './ai-review-card-filter.mjs': aiReviewCardFilter,
  './review-card-sentence.mjs': reviewCardSentence,
  './writing-feedback-quality.mjs': quality,
  './british-english.mjs': britishEnglish,
  './prompt-guard': promptGuard,
  './level-guard.mjs': levelGuard,
  './improved-answer.mjs': improvedAnswer,
  './misheard-words.mjs': misheardWords,
  './unclear-words.mjs': unclearWords,
  './possible-mistake.mjs': possibleMistake,
  './speaking-feedback.mjs': speakingFeedback,
  './speaking-corrections.mjs': speakingCorrections,
  './writing-edits.mjs': writingEdits,
  './spelling-check.mjs': spellingCheck,
  '../curriculum/phrase-error-finders.mjs': phraseErrorFinders,
  './task-tips.mjs': taskTips,
  './feedback-display.mjs': feedbackDisplay,
  './speaking-quality.mjs': speakingQuality,
  './speaking-score.mjs': await import('../../lib/b1b2/speaking-score.mjs'),
});

function validate(candidate, text, weekNumber = 4, prompt) {
  const week = details.weeks[weekNumber - 1];
  return feedbackSchema.validateWritingFeedback(candidate, text, {
    weekNumber,
    prompt: prompt ?? week?.writing.prompt ?? '',
    targetGrammar: week?.writing.grammar ?? '',
    targetLinkers: week?.writing.linkers ?? [],
  });
}

/* ------------------------------------------------------------------------ */
/* Offline eval set: CI fails if an expected point is missing or a bad one  */
/* appears. Every case runs through the real validator.                      */
/* ------------------------------------------------------------------------ */

for (const testCase of evalSet.cases) {
  test(`offline writing feedback eval "${testCase.id}"`, () => {
    const { expect: rules, candidate, text, weekNumber, prompt } = testCase;
    const out = validate(candidate, text, weekNumber, prompt);

    const pointText = (item) => `${item.original} ${item.corrected_sentence}`;
    for (const must of rules.mustSuggest) {
      const hit = out.corrections.find((item) =>
        item.original.includes(must.originalIncludes) && item.corrected_sentence.includes(must.correctedIncludes),
      );
      assert.ok(hit, `${testCase.id}: expected a main point for "${must.name}"`);
    }

    for (const pattern of rules.mustNotSuggestAnywhere) {
      const re = new RegExp(pattern, 'i');
      for (const item of out.corrections) {
        assert.doesNotMatch(item.corrected_sentence, re, `${testCase.id}: "camp" must never be suggested (${pointText(item)})`);
      }
      assert.doesNotMatch(out.corrected, re, `${testCase.id}: corrected text must not use the wrong word`);
      assert.doesNotMatch(out.b2Text, re, `${testCase.id}: B2 text must not use the wrong word`);
    }

    assert.ok(out.corrections.length <= rules.maxMainPoints, `${testCase.id}: at most ${rules.maxMainPoints} points`);
    for (const item of out.corrections) {
      assert.notEqual(quality.changeKind(item.original, item.corrected_sentence), 'capitals', 'a capital-only fix is never a main point');
    }

    // Reminders name only real errors; capitals, when needed, are always last.
    assert.equal(out.closingNote, rules.capitalsOnlyAsClosingNote, `${testCase.id}: closing note matches the real errors`);
    assert.equal(out.correctedAvailable, true, `${testCase.id}: every flagged error has a verified correction`);
    for (const item of out.corrections) {
      assert.ok(out.corrected.includes(item.corrected_sentence), `${testCase.id}: Corrected contains the taught fix`);
    }

    assert.ok(out.b2Upgrades.length >= rules.minUpgrades, `${testCase.id}: at least ${rules.minUpgrades} B2 upgrades`);
    assert.ok(out.b2Upgrades.length <= rules.maxUpgrades, `${testCase.id}: at most ${rules.maxUpgrades} B2 upgrades`);
    const kinds = out.b2Upgrades.map((u) => u.kind);
    for (const kind of rules.upgradeKindsInclude) {
      assert.ok(kinds.includes(kind), `${testCase.id}: expected a ${kind} upgrade, got ${kinds.join(', ')}`);
    }

    for (const invented of rules.forbiddenInventions) {
      assert.doesNotMatch(out.b2Text, new RegExp(invented, 'i'), `${testCase.id}: invented fact "${invented}"`);
      for (const upgrade of out.b2Upgrades) {
        assert.doesNotMatch(upgrade.b2, new RegExp(invented, 'i'), `${testCase.id}: upgrade invents "${invented}"`);
      }
    }

    for (const phrase of rules.correctedMustNotContain) {
      assert.ok(!out.corrected.includes(phrase), `${testCase.id}: corrected text still has "${phrase}"`);
    }
    for (const phrase of rules.correctedMustContain) {
      assert.ok(out.corrected.includes(phrase), `${testCase.id}: corrected text must contain "${phrase}"`);
    }
  });
}

test('Pamplona eval: the text in the spec gets campsite, the comma splice, a passive and a relative upgrade', () => {
  const pamplona = evalSet.cases.find((c) => c.id === 'pamplona-week4');
  const out = validate(pamplona.candidate, pamplona.text, 4);
  assert.equal(out.corrections[0].error_category, 'punctuation', 'the sentence boundary comes first');
  assert.equal(out.corrections[0].corrected_sentence, 'family. We');
  assert.equal(out.corrections[1].error_category, 'word_choice', 'the meaning-changing false friend is next');
  assert.equal(out.corrections[1].corrected_sentence, 'outside the city at a campsite.');
  assert.match(out.corrections[1].explanation, /Careful: Spanish un camping = a campsite\./);
  assert.equal(
    out.corrected,
    'In the summer I visited Pamplona with my family. We stayed outside the city at a campsite. The city is famous for a festival called San Fermin. Bulls run through the main streets with lots of people watching.',
  );
  assert.ok(out.b2Upgrades.some((u) => u.kind === 'passive'));
  assert.ok(out.b2Upgrades.some((u) => u.kind === 'relative'));
  assert.match(out.b2Text, /The bulls are watched by lots of people/);
});

/* ------------------------------------------------------------------------ */
/* Rules, one at a time                                                     */
/* ------------------------------------------------------------------------ */

const LEARNER = 'I stayed in a camping near the lake. We walked a lot, and the food was good.';

test('a wrong Spanish-style fix ("a camping" → "a camp") is discarded, never shown', () => {
  const result = quality.checkMainPoint({
    original: 'I stayed in a camping near the lake.',
    corrected_sentence: 'I stayed in a camp near the lake.',
    error_category: 'word_choice',
    explanation: 'Use camp for the place.',
  }, { learnerText: LEARNER });
  assert.deepEqual(result, { ok: false, reason: 'false_friend_wrong_fix' });
});

test('the right fix is accepted and the Spanish note is named', () => {
  const result = quality.checkMainPoint({
    original: 'I stayed in a camping near the lake.',
    corrected_sentence: 'I stayed at a campsite near the lake.',
    error_category: 'word_choice',
    explanation: 'Use campsite for a place to stay in a tent.',
  }, { learnerText: LEARNER });
  assert.equal(result.ok, true);
  assert.match(result.item.explanation, /Careful: Spanish un camping = a campsite\./);
  assert.equal(result.item.corrected_sentence, 'I stayed at a campsite near the lake.');
});

test('the Spanish neighbour/neighbourhood meaning fix ranks ahead of grammar', () => {
  const text = 'My neighbour is much quieter than other. I love live here.';
  const candidates = [
    { original: 'than other.', corrected_sentence: 'than the other.', error_category: 'word_order', explanation: 'Use the other when comparing two places.', severity: 'moderate' },
    { original: 'My neighbour is much quieter', corrected_sentence: 'My neighbourhood is much quieter', error_category: 'word_choice', explanation: 'Use neighbourhood for the area.', severity: 'moderate' },
    { original: 'I love live here.', corrected_sentence: 'I love living here.', error_category: 'tense', explanation: 'After love, use the ing form.', severity: 'moderate' },
  ];
  const result = quality.selectCorrections(candidates, {
    learnerText: text, targetGrammar: 'comparatives and superlatives',
    prompt: 'Compare your town with another place you know.',
  });
  assert.equal(result.accepted[0].corrected_sentence, 'My neighbourhood is much quieter');
  assert.match(result.accepted[0].explanation, /neighbour is a person \(vecino\).*neighbourhood \(barrio\)/i);
  assert.equal(result.accepted[0].tier, 0);
  assert.ok(quality.FALSE_FRIENDS.some((friend) => friend.id === 'neighbour-neighbourhood'));
  assert.equal(quality.falseFriendFix('My neighbour is quiet', 'My neighbour was quiet'), null, 'the person word is valid');
});

test('a correction that adds new meaning is discarded ("the job was difficult")', () => {
  const text = 'I missed my family and the job was difficult.';
  const result = quality.checkMainPoint({
    original: 'the job was difficult',
    corrected_sentence: 'finding a new job was difficult',
    error_category: 'collocation',
    explanation: 'Use finding a new job to show the action you struggled with.',
  }, { learnerText: text });
  assert.deepEqual(result, { ok: false, reason: 'meaning_changed' });
});

test('a correction must name a rule in B1 words ("sounds more natural" is not a rule)', () => {
  const result = quality.checkMainPoint({
    original: 'the food was good',
    corrected_sentence: 'the food was delicious',
    error_category: 'word_choice',
    explanation: 'This sounds more natural.',
  }, { learnerText: LEARNER });
  assert.deepEqual(result, { ok: false, reason: 'missing_rule' });
});

test('a correction must come from the learner\'s own text', () => {
  assert.deepEqual(quality.checkMainPoint({
    original: 'a sentence the learner never wrote',
    corrected_sentence: 'a different sentence',
    error_category: 'tense',
    explanation: 'Use the past simple for a finished time.',
  }, { learnerText: LEARNER }), { ok: false, reason: 'not_in_text' });
});

test('British spelling choice gotten → got is not presented as an error', () => {
  const text = 'Last week I have gotten a new bike.';
  const result = quality.checkMainPoint({
    original: 'I have gotten a new bike.',
    corrected_sentence: 'I have got a new bike.',
    error_category: 'tense',
    explanation: 'Use got, not gotten, in British English.',
  }, { learnerText: text });
  assert.deepEqual(result, { ok: false, reason: 'task_tip_only' });
});

test('a comma splice is a structure point with a full-stop rule and a capital after the stop', () => {
  const text = 'We went to the beach with my family, we stayed for a week.';
  const result = quality.checkMainPoint({
    original: 'with my family, we stayed',
    corrected_sentence: 'with my family. We stayed',
    error_category: 'connector',
    explanation: 'Two full sentences cannot be joined with only a comma. Use a full stop.',
  }, { learnerText: text });
  assert.equal(result.ok, true);
  assert.equal(result.item.kind, 'structure');
  assert.equal(quality.pointTier(result.item, quality.targetProfile(details.weeks[3].writing.grammar)), 0);
});

test('capital-letter-only fixes are never main points', () => {
  assert.deepEqual(quality.checkMainPoint({
    original: 'i stayed in a camp.',
    corrected_sentence: 'I stayed in a camp.',
    error_category: 'spelling',
    explanation: 'Use a capital I.',
  }, { learnerText: 'i stayed in a camp.' }), { ok: false, reason: 'capitals_only' });
});

test('a fix that is not the smallest change (more than 4 changed words) is discarded', () => {
  const text = 'Yesterday we went to the old market and bought some things.';
  const result = quality.checkMainPoint({
    original: 'Yesterday we went to the old market and bought some things.',
    corrected_sentence: 'Yesterday we went to the old market and then we bought some nice local things.',
    error_category: 'word_order',
    explanation: 'Put the adverb before the verb in the past simple.',
  }, { learnerText: text });
  assert.equal(result.ok, false, 'a rewrite that changes too much is never shown');
  assert.ok(['too_many_words', 'meaning_changed'].includes(result.reason), result.reason);
});

test('priority: meaning and target grammar first, structure next, vocabulary, then spelling last', () => {
  const text = 'Dear Sam, we visited the museum, it was big. The city is famous for their food and i liked the recieved bread.';
  const raw = [
    { original: 'i liked the recieved bread.', corrected_sentence: 'I liked the received bread.', error_category: 'spelling', explanation: 'Spell received with ei, not ie.', severity: 'minor' },
    { original: 'we visited the museum, it was big.', corrected_sentence: 'we visited the museum. It was big.', error_category: 'connector', explanation: 'Two full sentences need a full stop, not only a comma.', severity: 'moderate' },
    { original: 'The city is famous for their food', corrected_sentence: 'The city is famous for its food', error_category: 'word_choice', explanation: 'Use its for a thing, not their.', severity: 'minor' },
  ];
  const picked = quality.selectCorrections(raw, { learnerText: text, targetGrammar: details.weeks[3].writing.grammar });
  assert.deepEqual(picked.accepted.map((item) => item.kind), ['structure', 'words', 'spelling']);
  const note = quality.closingNote({ spellingItems: picked.accepted.filter((i) => i.kind === 'spelling'), learnerText: text });
  assert.equal(note, "Check these spellings: 'recieved' → 'received'. Two sentences run together here: “museum, it” → “museum. It”. Use a capital letter: “i” → “I”.");
});

test('at most 3 main points are kept when more are proposed', () => {
  const text = 'I go to school yesterday. I see my friend last week. I eat lunch at home yesterday. We play football last night. She walk to work every day.';
  const raw = [
    { original: 'I go to school yesterday.', corrected_sentence: 'I went to school yesterday.', error_category: 'tense', explanation: 'Use the past simple for a finished time like yesterday.', severity: 'major' },
    { original: 'I see my friend last week.', corrected_sentence: 'I saw my friend last week.', error_category: 'tense', explanation: 'Use the past simple for a finished time like last week.', severity: 'major' },
    { original: 'I eat lunch at home yesterday.', corrected_sentence: 'I ate lunch at home yesterday.', error_category: 'tense', explanation: 'Use the past simple for a finished time like yesterday.', severity: 'major' },
    { original: 'We play football last night.', corrected_sentence: 'We played football last night.', error_category: 'tense', explanation: 'Use the past simple for a finished time like last night.', severity: 'major' },
    { original: 'She walk to work every day.', corrected_sentence: 'She walks to work every day.', error_category: 'subject_verb', explanation: 'Add -s to the verb after he, she or it.', severity: 'moderate' },
  ];
  const picked = quality.selectCorrections(raw, { learnerText: text });
  assert.equal(picked.accepted.length, 3);
});

test('a week 4 target-grammar point (passive) ranks ahead of a plain vocabulary point', () => {
  const text = 'The bus was late, the market holds on Sunday, and we made a photo.';
  const profile = quality.targetProfile(details.weeks[3].writing.grammar);
  const inventedCause = quality.checkMainPoint({ original: 'The bus was late', corrected_sentence: 'The bus was delayed', error_category: 'word_choice', explanation: 'Use the passive was delayed.' }, { learnerText: text });
  assert.deepEqual(inventedCause, { ok: false, reason: 'content_lemma_changed' });
  const passive = quality.checkMainPoint({
    original: 'the market holds',
    corrected_sentence: 'the market is held',
    error_category: 'passive',
    explanation: 'Use the passive is held for a regular event.',
  }, { learnerText: text });
  const vocab = quality.checkMainPoint({
    original: 'we made a photo',
    corrected_sentence: 'we took a photo',
    error_category: 'collocation',
    explanation: 'Use took with photo: take a photo, not make a photo.',
  }, { learnerText: text });
  assert.equal(passive.ok, true);
  assert.equal(vocab.ok, true);
  assert.equal(quality.pointTier(passive.item, profile), 1);
  assert.equal(quality.pointTier(vocab.item, profile), 4);
});

test('B2 upgrades: C1 structures are rejected (inversion and cleft)', () => {
  const corrected = 'Never have I seen a festival like this. What I liked was the music.';
  const out = quality.selectB2Upgrades([
    { original: 'Never have I seen a festival like this', b2: 'Never have I seen a festival like this.', reason: 'Inversion.' },
    { original: 'What I liked was the music', b2: 'What I liked most was the music', reason: 'Cleft.' },
  ], { correctedText: corrected });
  assert.equal(out.length, 0);
});

test('B2 upgrades: an upgrade that invents a fact is rejected', () => {
  const corrected = 'We stayed at a campsite near the lake.';
  const out = quality.selectB2Upgrades([
    {
      original: 'We stayed at a campsite near the lake',
      b2: 'We stayed at a campsite near the lake, which was built in 1950 by a famous family.',
      reason: 'A relative clause adds detail.',
    },
  ], { correctedText: corrected, targetKinds: ['relative'] });
  assert.equal(out.length, 0);
});

test('B2 upgrades: target language is ranked first and each gives a highlighted new language', () => {
  const corrected = 'We stayed at a campsite near the lake. The lake is quiet and beautiful.';
  const out = quality.selectB2Upgrades([
    {
      original: 'The lake is quiet and beautiful',
      b2: 'The lake is quieter and more beautiful than the campsite.',
      reason: 'A comparative compares two places.',
    },
    {
      original: 'We stayed at a campsite near the lake',
      b2: 'We stayed at a campsite, which was near the lake.',
      reason: 'A relative clause with which adds detail.',
    },
  ], { correctedText: corrected, targetKinds: ['relative', 'comparative'] });
  assert.deepEqual(out.map((u) => u.kind), ['relative', 'comparative']);
  assert.ok(out[0].newLanguage.includes('which'));
});

test('B2 text applies only the accepted upgrades to the corrected text', () => {
  const corrected = 'We stayed at a campsite near the lake. It was calm.';
  const upgrades = [{ original: 'It was calm', b2: 'It was calm and peaceful', newLanguage: 'and peaceful', kind: 'vocabulary', reason: 'x' }];
  assert.equal(quality.buildB2Text(corrected, upgrades), 'We stayed at a campsite near the lake. It was calm and peaceful.');
});

test('capitals: lower-case "i" and sentence starts are fixed in the corrected text', () => {
  assert.equal(
    quality.buildCorrectedText('yesterday i went to pamplona. it was hot.', []),
    'Yesterday I went to Pamplona. It was hot.',
  );
});

test('changes are highlighted with a case- and punctuation-sensitive diff', () => {
  const diff = quality.diffWords('with my family, we stayed', 'with my family. We stayed');
  const added = diff.filter((t) => t.type === 'added').map((t) => t.text);
  const removed = diff.filter((t) => t.type === 'removed').map((t) => t.text);
  assert.deepEqual(added, ['family.', 'We']);
  assert.deepEqual(removed, ['family,', 'we']);
});

test('the validator returns corrected text, B2 text, a closing note and at most 3 corrections for any week', () => {
  const text = 'Hi Alex, I moved to the flat last month. I enjoy living there, we have a big kitchen.';
  const out = validate({
    areas: {
      content: { score: 4, strength: 'Clear.', improvement: 'More detail.' },
      communicative_achievement: { score: 4, strength: 'Friendly.', improvement: 'Close warmly.' },
      organisation: { score: 3, strength: 'In order.', improvement: 'Use linkers.' },
      language: { score: 3, strength: 'Clear.', improvement: 'Check joins.' },
    },
    corrections: [
      { original: 'I enjoy living there, we have a big kitchen.', corrected_sentence: 'I enjoy living there. We have a big kitchen.', error_category: 'connector', explanation: 'Two full sentences need a full stop, not a comma.', severity: 'moderate' },
    ],
    upgrades: [
      { original: 'we have a big kitchen', b2: 'we have a kitchen which is big', reason: 'A relative clause adds detail.' },
      { original: 'I moved to the flat last month', b2: 'I moved to the flat, which is near the park, last month', reason: 'A relative clause adds detail.' },
    ],
  }, text, 2);
  assert.equal(out.corrections.length, 1);
  assert.equal(out.corrected, 'Hi Alex, I moved to the flat last month. I enjoy living there. We have a big kitchen.');
  // Capitals are all correct here; the real reminder is the run-together sentence.
  assert.equal(out.closingNote, 'Two sentences run together here: “there, we” → “there. We”.');
  assert.equal(out.b2Upgrades.length, 1, 'the upgrade with invented words is dropped');
  assert.equal(out.b2Upgrades[0].kind, 'relative');
  assert.equal(out.b2Text, 'Hi Alex, I moved to the flat last month. I enjoy living there. We have a kitchen which is big.');
});

test('all Better edits are covered: neighbourhood first, then than the other and love living', () => {
  const text = 'My neighbour is much quieter than other. I love live here.';
  const candidates = [
    { original: 'than other.', corrected_sentence: 'than the other.', error_category: 'word_order', explanation: 'Use the other to compare two places.' },
    { original: 'I love live here.', corrected_sentence: 'I love living here.', error_category: 'tense', explanation: 'After love use the ing form.' },
    { original: 'My neighbour is much quieter', corrected_sentence: 'My neighbourhood is much quieter', error_category: 'word_choice', explanation: 'Use neighbourhood for the area.' },
  ];
  const out = feedbackSchema.validateWritingFeedback({ corrections: candidates, upgrades: [] }, text, {
    targetGrammar: 'comparatives', prompt: 'Compare your town with another place you know.',
  });
  assert.equal(out.corrections.length, 3);
  assert.match(out.corrections[0].explanation, /neighbour is a person \(vecino\).*neighbourhood \(barrio\)/i);
  assert.match(out.corrections[1].explanation, /love living/i);
  assert.match(out.corrections[2].explanation, /than the other/i);
  assert.equal(out.corrected, 'My neighbourhood is much quieter than the other. I love living here.');
  for (const point of out.corrections) {
    assert.equal(quality.explainedBetterChanges(point.original, point.corrected_sentence, point.explanation), true,
      `unexplained Better change: ${JSON.stringify(point)}`);
  }
});

test('a real Content issue reserves one of the three main points across every week', () => {
  const text = 'My neighbour is much quieter than other. I love live here.';
  const candidates = [
    { original: 'than other.', corrected_sentence: 'than the other.', error_category: 'word_order', explanation: 'Use the other to compare two places.' },
    { original: 'I love live here.', corrected_sentence: 'I love living here.', error_category: 'tense', explanation: 'After love use the ing form.' },
    { original: 'My neighbour is much quieter', corrected_sentence: 'My neighbourhood is much quieter', error_category: 'word_choice', explanation: 'Use neighbourhood for the area.' },
  ];
  const areas = {
    content: {
      score: 2,
      strength: 'You compare two places.',
      improvement: 'Add one sentence saying which place you like best and why.',
    },
    communicative_achievement: { score: 4, strength: 'The tone fits.', improvement: '' },
    organisation: { score: 4, strength: 'The order is clear.', improvement: '' },
    language: { score: 3, strength: 'The meaning is clear.', improvement: '' },
  };
  for (const weekNumber of Array.from({ length: 32 }, (_, index) => index + 1)) {
    const out = feedbackSchema.validateWritingFeedback({ areas, corrections: candidates, upgrades: [] }, text, {
      weekNumber,
      targetGrammar: 'comparatives',
      prompt: 'Compare two places and say which place you like best and why.',
    });
    assert.equal(out.developmentPoint.area, 'content');
    assert.match(out.developmentPoint.advice, /which place you like best and why/i);
    assert.equal(out.corrections.length, 2, `Week ${weekNumber} keeps two language points`);
    assert.equal(out.corrections.length + 1, 3, `Week ${weekNumber} has at most three main points in total`);
  }
});

test('generic or high-scoring area advice does not invent a development point', () => {
  const text = 'I liked the town because it was quiet.';
  for (const content of [
    { score: 4, strength: 'Complete.', improvement: 'Add one sentence saying which place you like best and why.' },
    { score: 2, strength: 'Too short.', improvement: 'Add more detail.' },
  ]) {
    const out = feedbackSchema.validateWritingFeedback({
      areas: {
        content,
        communicative_achievement: { score: 4, strength: 'Clear.', improvement: '' },
        organisation: { score: 4, strength: 'Clear.', improvement: '' },
        language: { score: 4, strength: 'Clear.', improvement: '' },
      },
      corrections: [], upgrades: [],
    }, text, { prompt: 'Compare two places.', skipUnder100Cap: true });
    assert.equal(out.developmentPoint, null);
  }
});

test('B2 Organisation feedback names cohesion, while B1 names paragraphs and basic linkers', () => {
  const areas = {
    content: { score: 4, strength: 'Complete.', improvement: '' },
    communicative_achievement: { score: 4, strength: 'Clear.', improvement: '' },
    organisation: { score: 2, strength: 'The order starts clearly.', improvement: 'Use "however" before the final idea.' },
    language: { score: 4, strength: 'Clear.', improvement: '' },
  };
  const b1 = feedbackSchema.validateWritingFeedback({ areas, corrections: [], upgrades: [] }, 'I liked it. It was busy.', {
    weekNumber: 8, prompt: 'Write a review.',
  });
  const b2 = feedbackSchema.validateWritingFeedback({ areas, corrections: [], upgrades: [] }, 'I liked it. It was busy.', {
    weekNumber: 17, prompt: 'Write a review.',
  });
  assert.equal(b1.developmentPoint.label, 'Paragraphs and basic linkers');
  assert.equal(b2.developmentPoint.label, 'Cohesion');
});

test('weekly Content and Organisation points name the matching P1–P4 paragraph', () => {
  const paragraphPlan = [
    { paragraph: 'P1', whatToSay: 'Greeting and your goal.', language: ['My goal is to…'] },
    { paragraph: 'P2', whatToSay: 'One fixed arrangement.', language: ["I'm starting… on Monday"] },
    { paragraph: 'P3', whatToSay: 'Next step and back-up plan.', language: ["If I don't…, I'll…"] },
    { paragraph: 'P4', whatToSay: 'Your worry, question and close.', language: ['Should I…?'] },
  ];
  const output = feedbackSchema.validateWritingFeedback({
    areas: {
      content: {
        score: 2,
        strength: 'The goal is clear.',
        improvement: "Add a back-up plan with 'If I don't…, I'll…'.",
      },
      communicative_achievement: { score: 4, strength: 'The tone fits.', improvement: '' },
      organisation: { score: 4, strength: 'The order is clear.', improvement: '' },
      language: { score: 4, strength: 'The meaning is clear.', improvement: '' },
    },
    corrections: [], upgrades: [],
  }, 'Dear Sam, my goal is to retrain. Should I start now?', {
    weekNumber: 2,
    prompt: 'Write to Sam about a goal and a back-up plan.',
    paragraphPlan,
  });
  assert.equal(output.developmentPoint.area, 'content');
  assert.match(output.developmentPoint.advice, /^In paragraph 3, add a back-up plan/);
  assert.doesNotMatch(output.developmentPoint.advice, /\bP[1-4]:/);

  const prompt = feedbackSchema.buildWritingSystemPrompt('British', {
    weekNumber: 2, paragraphPlan,
  });
  assert.match(prompt, /P1–P4 paragraph plan/);
  assert.match(prompt, /name the paragraph in plain words/i);
  assert.match(prompt, /Never use internal codes such as "P4:"/);
});

test('generated Labs models use British English and are dropped when they add a fact', () => {
  const original = 'I realized the city centre was busy, but I liked the local market.';
  const safe = feedbackSchema.validateWritingFeedback({
    modelAnswer: 'I realized the city center was busy. However, I liked the local market.',
    corrections: [], upgrades: [],
  }, original, { skipUnder100Cap: true });
  assert.equal(safe.modelAnswer, 'I realised the city centre was busy. However, I liked the local market.');

  const unsafe = feedbackSchema.validateWritingFeedback({
    modelAnswer: 'I realised the city centre was busy. However, I visited Paris in 2025.',
    corrections: [], upgrades: [],
  }, original, { skipUnder100Cap: true });
  assert.equal(unsafe.modelAnswer, null);
  assert.equal(quality.modelAnswerKeepsFacts('I liked the market in Paris.', original), false);
});

test('Make it B2 accepts a balanced precise-vocabulary swap but still rejects invented detail', () => {
  const corrected = 'The food was good. We ate beside the lake.';
  const upgrades = quality.selectB2Upgrades([
    {
      original: 'The food was good',
      b2: 'The food was delicious',
      reason: 'Delicious is a more precise word than good.',
    },
    {
      original: 'We ate beside the lake',
      b2: 'We ate beside the beautiful blue lake',
      reason: 'Beautiful and blue add precise detail.',
    },
  ], { correctedText: corrected });
  assert.equal(upgrades.length, 1);
  assert.equal(upgrades[0].kind, 'vocabulary');
  assert.match(upgrades[0].b2, /delicious/);
});

test('writing prompts distinguish B1 priorities from B2 cohesion and precise vocabulary', () => {
  const b1 = feedbackSchema.buildWritingSystemPrompt('British', { weekNumber: 8 }, 'B1');
  const b2 = feedbackSchema.buildWritingSystemPrompt('British', { weekNumber: 17 }, 'B2');
  const labs = feedbackSchema.buildWritingSystemPrompt('British', undefined, 'B1', true);
  assert.match(b1, /task completion first, then clear paragraphs and basic linking words/i);
  assert.match(b2, /clear cohesion across sentences and paragraphs, plus precise vocabulary/i);
  assert.match(b1, /Set "modelAnswer" to null/);
  assert.match(labs, /comparison model using only the learner's facts and ideas/i);
  assert.match(labs, /server rejects any new content word and falls back to its checked B2 text/i);
  assert.match(labs, /"modelAnswer": "A comparison model using only the learner’s checked facts and ideas\."/);
  for (const prompt of [b1, b2, labs]) {
    assert.match(prompt, /Content has a real problem[\s\S]*?reserves one of the learner's maximum 3 main points/i);
    assert.match(prompt, /Return EVERY real language error/i);
    assert.match(prompt, /Never tell the learner to add a linker when their text already contains one/i);
    assert.match(prompt, /Score each of the four areas independently/i);
    assert.match(prompt, /Add one sentence saying which place you like best and why/);
    assert.match(prompt, /Prefer cohesion.*precise vocabulary/is);
  }
});

test('writing drops a proposed Better with a second unexplained change or extra punctuation', () => {
  for (const [text, better] of [
    ['I love live here and go work.', 'I love living here and go the work.'],
    ['I love live here and work 2020.', 'I love living here and work in 2020.'],
    ['I love live here.', 'I love Living here.'],
    ['I love live here.', 'I love living here!'],
  ]) {
    const result = quality.checkMainPoint({
      original: text, corrected_sentence: better, error_category: 'tense',
      explanation: 'After love, use the ing form.',
    }, { learnerText: text });
    assert.equal(result.ok, false, `${text} → ${better} must not add an unexplained change`);
  }
});

test('the explanation gate accepts common, same-meaning grammar repairs without article guesswork', async () => {
  const { speakingCorrectionDropReason } = await import('../../lib/b1b2/speaking-quality.mjs');
  const cases = [
    {
      label: 'time clause and modal form',
      text: 'When you will plan before your trip, you can to book cheap hotels and save time.',
      before: 'When you will plan before your trip, you can to book cheap hotels and save time.',
      after: 'When you plan before your trip, you can book cheap hotels and save time.',
      explanation: 'Use the present simple in time clauses and the base verb after can.',
      category: 'tense',
    },
    {
      label: 'infinitive after a verb',
      text: 'I intend to studying every evening after work.',
      before: 'I intend to studying every evening after work.',
      after: 'I intend to study every evening after work.',
      explanation: 'After intend to, use the base verb, not the -ing form.',
      category: 'verb_form',
    },
    {
      label: 'prepositions in time expressions',
      text: "I'm starting an online beginner course in next week, Monday.",
      before: "I'm starting an online beginner course in next week, Monday.",
      after: "I'm starting an online beginner course next week on Monday.",
      explanation: 'Use next week without in and on before a day of the week.',
      category: 'preposition',
    },
    {
      label: 'passive form',
      text: 'It started in 1882 by the architect Antoni Gaudi.',
      before: 'It started in 1882 by the architect Antoni Gaudi.',
      after: 'It was started in 1882 by the architect Antoni Gaudi.',
      explanation: 'Use was with the past participle in a passive sentence with an agent.',
      category: 'tense',
    },
    {
      label: 'subject–verb agreement',
      text: 'Some places becomes too popular.',
      before: 'Some places becomes too popular.',
      after: 'Some places become too popular.',
      explanation: 'Use the plural verb with a plural subject.',
      category: 'subject_verb',
    },
    {
      label: 'present continuous form',
      text: 'I am stay at home now.',
      before: 'I am stay at home now.',
      after: 'I am staying at home now.',
      explanation: 'Use the present continuous for an action happening now.',
      category: 'tense',
    },
    {
      label: 'verb pattern after recommend',
      text: 'I recommend to visit the area.',
      before: 'I recommend to visit the area.',
      after: 'I recommend visiting the area.',
      explanation: 'After recommend, use a gerund, not an infinitive.',
      category: 'verb_form',
    },
    {
      label: 'habitual present',
      text: 'On Sundays we eating lunch together.',
      before: 'On Sundays we eating lunch together.',
      after: 'On Sundays we eat lunch together.',
      explanation: 'Use the present simple for a regular habit.',
      category: 'tense',
    },
    {
      label: 'modal plus base verb',
      text: 'You can bought fresh fruit.',
      before: 'You can bought fresh fruit.',
      after: 'You can buy fresh fruit.',
      explanation: 'After can, use the base verb.',
      category: 'tense',
    },
  ];
  for (const item of cases) {
    const correction = {
      original: item.before,
      corrected_sentence: item.after,
      error_category: item.category,
      explanation: item.explanation,
      severity: 'moderate',
    };
    const result = quality.checkMainPoint(correction, { learnerText: item.text });
    assert.equal(result.ok, true, `${item.label}: ${result.reason ?? 'rejected'}`);
    assert.equal(speakingCorrectionDropReason(correction, item.text), null, item.label);
    assert.equal(quality.explainedBetterChanges(item.before, item.after, item.explanation, { context: item.text }), true, item.label);
  }
  assert.equal(quality.explainedBetterChanges(
    'I intend to book a hotel.', 'I intend to buy a hotel.', 'After intend to, use the base verb.',
    { context: 'I intend to book a hotel.' },
  ), false, 'a verb-pattern explanation cannot justify a content substitution');
  assert.equal(quality.explainedBetterChanges(
    "I'm starting an online beginner course in next week, Monday.",
    "I'm starting an online beginner course in next week on Friday.",
    'Use next week without in and on before a day of the week.',
    { context: "I'm starting an online beginner course in next week, Monday." },
  ), false, 'a time-preposition rule cannot authorize changing Monday to Friday');
  assert.equal(quality.explainedBetterChanges(
    "I'm starting an online beginner course in next week, Monday.",
    "I'm starting an online beginner course online next week on Monday.",
    'Use next week without in and on before a day of the week.',
    { context: "I'm starting an online beginner course in next week, Monday." },
  ), false, 'a time-preposition rule cannot authorize an unrelated addition');
});

test('a person neighbour is not changed into an area in writing feedback', () => {
  const text = 'My neighbour is quieter than the other neighbour. She is friendly.';
  const result = quality.checkMainPoint({
    original: 'My neighbour is quieter', corrected_sentence: 'My neighbourhood is quieter',
    error_category: 'word_choice', explanation: 'Use neighbourhood for the area.',
  }, { learnerText: text, prompt: 'Compare your town with another place.' });
  assert.deepEqual(result, { ok: false, reason: 'ambiguous_neighbour' });
});

test('British forms appear neutrally in the closing note, without changing correct forms', () => {
  const text = 'I realised we had organised the colour of the room.';
  const out = validate({ corrections: [], upgrades: [] }, text, 1);
  assert.equal(out.corrected, text);
  assert.equal(out.corrections.length, 0);
  assert.match(out.closingNote, /realised/);
  assert.match(out.closingNote, /organised/);
  assert.match(out.closingNote, /colour/);
  assert.doesNotMatch(out.closingNote, /incorrect|mistake|wrong/i);
  assert.equal(quality.britishSpellingNote('I realized we organized the color.'),
    'British spelling: realized → realised, organized → organised, color → colour.');
  assert.equal(britishEnglish.toBritishEnglish('I realized we organized the color.'), 'I realised we organised the colour.');
});

test('British conversion does not add an unexplained change in unchanged context', () => {
  const text = 'I love live here and the color is blue.';
  const result = quality.checkMainPoint({
    original: text, corrected_sentence: 'I love living here and the color is blue.',
    error_category: 'tense', explanation: 'After love, use living.',
  }, { learnerText: text });
  assert.equal(result.ok, true);
  assert.equal(result.item.corrected_sentence, 'I love living here and the color is blue.');
});

test('personal-story feedback omits vague next steps and a greeting, but keeps an exact change', () => {
  const text = 'I realised the change helped me. I organised a party and chose the colour blue.';
  const prompt = 'Write a personal narrative about a change in your life.';
  const out = feedbackSchema.validateWritingFeedback({
    feedback: 'Your story is clear. Watch the wording in the last sentence.',
    notes: ['Add a greeting such as "Hi Sam".', 'Check your grammar.', 'A clear story.'],
    areas: {
      content: { score: 5, strength: 'Your story is clear.', improvement: 'Watch the wording in the last sentence.' },
      communicative_achievement: { score: 5, strength: 'The tone is clear.', improvement: 'Add a greeting such as "Hi Sam".' },
      organisation: { score: 5, strength: 'The order is clear.', improvement: 'Use "however" before the last sentence.' },
      language: { score: 5, strength: 'The meaning is clear.', improvement: 'Check your grammar.' },
    }, corrections: [], upgrades: [],
  }, text, { weekNumber: 1, prompt });
  assert.equal(out.areas.content.improvement, '');
  assert.equal(out.areas.communicative_achievement.improvement, '');
  assert.equal(out.areas.language.improvement, '');
  assert.match(out.areas.organisation.improvement, /however/);
  assert.doesNotMatch(out.feedback, /wording|last sentence/i);
  assert.doesNotMatch(out.notes.join(' '), /greeting|check your grammar/i);
  assert.match(out.closingNote, /realised.*organised.*colour/);
  assert.equal(out.corrections.length, 0);
  assert.equal(out.b2Upgrades.length, 0);
  assert.equal(out.corrected, text);
  assert.equal(quality.specificWritingNextStep('Add a greeting such as "Hi Sam".', { prompt: 'Write an email to Sam.' }), true);
});

test('next steps name a real change, not just a location or a vague replacement', () => {
  const prompt = 'Write a personal story about a change in your life.';
  for (const tip of [
    'Change the wording to make it clearer.',
    'Change the words to clearer words.',
    'Replace the grammar in the last sentence with better grammar.',
    'Add more details.',
    "Don't forget to check your grammar; it's important.",
    'Add a sign-off such as "See you soon".',
  ]) {
    assert.equal(quality.specificWritingNextStep(tip, { prompt }), false, tip);
  }
  for (const tip of [
    'Change go to went.',
    'Use "however" before the last sentence.',
    'Say what happened after you moved.',
  ]) {
    assert.equal(quality.specificWritingNextStep(tip, { prompt }), true, tip);
  }
  assert.equal(quality.filterWritingAdvice('Nice story. Change the wording to make it clearer.', { prompt }), 'Nice story.');
});

test('the Week 1 phone example is fully corrected in every week, with full stops, verb forms and prepositions first', () => {
  const example = evalSet.cases.find((item) => item.id === 'week1-run-on-sentences');
  const expected = "When I moved to Australia, it was the first time I had lived away from my family. Before I used to depend on my mum to cook. Eventually, I got used to it and cooked my food. Since then, I am used to living away from my family. I've been living in Barcelona for 10 years. Now I enjoy cooking.";
  for (let weekNumber = 1; weekNumber <= 32; weekNumber += 1) {
    const out = validate(example.candidate, example.text, weekNumber);
    assert.equal(out.corrected, expected, `Week ${weekNumber} applies every verified fix`);
    assert.equal(out.correctedAvailable, true);
    // Task 44: in a week whose grammar is tenses, the verb form leads.
    assert.deepEqual(out.corrections.map((item) => item.error_category).sort(), ['preposition', 'punctuation', 'tense']);
    assert.equal(out.corrections[2].error_category, 'preposition');
    assert.equal(out.closingNote, 'Two sentences run together here: “food Since then” → “food. Since then”. Add a full stop after your last sentence: “cook.”');
    assert.doesNotMatch(out.closingNote, /capital/i, 'capitals are already correct');
    assert.doesNotMatch(JSON.stringify(out), /\bP[1-4]:/, 'no internal paragraph codes reach the learner');
    assert.doesNotMatch(out.feedback, /good effort|well done|great job/i, 'no generic praise fallback');
    assert.doesNotMatch(out.notes.join(' '), /add a link(?:er|ing word)/i, 'Since then already links the ideas');
  }
  assert.deepEqual(quality.sentenceBoundaryIssues(example.text).map((issue) => issue.original), [
    'food Since then', "family I've", 'years Now',
  ]);
});

test('Corrected keeps verified fixes when another proposal is rejected', () => {
  const text = 'I depend of my mum. I enjoy cook.';
  const out = validate({
    corrections: [
      { original: 'depend of', corrected_sentence: 'depend on', error_category: 'preposition', explanation: 'Use depend on, not depend of.', severity: 'moderate' },
      { original: 'enjoy cook', corrected_sentence: 'enjoy cooking thoroughly', error_category: 'tense', explanation: 'After enjoy, use cooking.', severity: 'moderate' },
    ],
    upgrades: [{ original: 'I depend on my mum', b2: 'I depend on my mum', reason: 'A relative clause adds detail.' }],
  }, text, 1);
  assert.equal(out.correctedAvailable, true);
  assert.equal(out.corrected, 'I depend on my mum. I enjoy cook.', 'only the verified fix is applied');
  assert.deepEqual(out.b2Upgrades, []);
  const display = writingRevision.writingFeedbackDisplay({
    draftText: text, corrected: out.corrected, correctedAvailable: out.correctedAvailable,
    corrections: out.corrections, upgrades: out.b2Upgrades, b2Text: out.b2Text,
  });
  assert.equal(display.showCorrected, true);
  assert.equal(display.showB2Text, false);
  assert.equal(display.showNoCorrections, false);
});

test('existing linkers and internal paragraph codes are handled deterministically', () => {
  const text = 'Since then, I have enjoyed living here.';
  assert.equal(quality.hasLinker(text), true);
  assert.equal(quality.specificWritingNextStep('Add a linker between the ideas.', { learnerText: text }), false);
  assert.equal(quality.specificWritingNextStep('Add a full stop between the two sentences.', { learnerText: text }), true);
  assert.equal(quality.learnerFacingText('P3: Add a back-up plan.'), 'In paragraph 3, add a back-up plan.');
  assert.equal(quality.learnerFacingText('Paragraph 4: Say who would enjoy it.'), 'In paragraph 4, say who would enjoy it.');
});

test('area names use learner questions and Good notes quote each area without repeating language', () => {
  const example = evalSet.cases.find((item) => item.id === 'week1-run-on-sentences');
  const out = validate(example.candidate, example.text, 1);
  assert.deepEqual(Object.values(out.areas).map((area) => area.strength), [
    'You mention “lived away from my family” in your answer.',
    '', '', '', // these quotes cross flagged error spans
  ]);
  for (const strength of Object.values(out.areas).map((area) => area.strength)) {
    if (strength) assert.equal((strength.match(/[“]/g) || []).length, 1);
  }
  const source = read('components/labs/WritingLab.tsx');
  for (const label of ['Did you answer the task?', 'Right style for the reader?', 'Easy to follow?', 'Grammar and words']) {
    assert.ok(source.includes(`label: '${label}'`));
  }
  assert.match(source, /How you did \(estimate\)/);
  assert.doesNotMatch(source, /<strong>Next step:<\/strong>/);
});

test('Week 1 phone and Marta texts recover calibrated bands from flat 1/5 profiles', () => {
  const calibration = JSON.parse(read('tests/fixtures/writing-feedback-calibration.json'));
  const example = evalSet.cases.find((item) => item.id === 'week1-run-on-sentences');
  const marta = calibration.cases.find((item) => item.id === 'calibration-week2-advice-letter');
  assert.ok(example, 'the named Week 1 phone text remains in the writing eval');
  assert.ok(marta, 'the named Marta advice letter remains in the calibration fixtures');
  const cases = [example, ...calibration.cases];
  for (const item of cases) {
    const before = Object.fromEntries(Object.entries(item.candidate.areas).map(([key, area]) => [key, area.score]));
    assert.deepEqual(before, {
      content: 1, communicative_achievement: 1, organisation: 1, language: 1,
    }, `${item.id}: raw candidate bands before calibration`);
    const out = item.prompt
      ? validate(item.candidate, item.text, item.weekNumber, item.prompt)
      : validate(item.candidate, item.text, item.weekNumber);
    assert.deepEqual(Object.fromEntries(Object.entries(out.areas).map(([key, area]) => [key, area.score])), item.expect.calibratedBands, `${item.id}: calibrated bands after`);
    for (const area of Object.values(out.areas)) {
      if (area.strength) assert.match(area.strength, /[“]/, 'Good names real language when shown');
    }
  }
  const tiny = 'I like my mum.';
  const unchanged = validate({ areas: { content: { score: 1 }, communicative_achievement: { score: 1 }, organisation: { score: 1 }, language: { score: 1 } } }, tiny, 1);
  assert.equal(unchanged.areas.language.score, 1, 'a tiny fragment is not promoted');
});

test('the Content cap note is emitted only when it actually lowered a band', () => {
  const text = 'I live in Barcelona with my family.';
  const high = validate({ areas: { content: { score: 5 } } }, text, 1);
  assert.equal(high.contentCapChangedScore, true);
  const alreadyLow = validate({ areas: { content: { score: 2 } } }, text, 1);
  assert.equal(alreadyLow.contentCapChangedScore, false);
  assert.equal(alreadyLow.areas.content.score, 2);
});

test('Marta Week 2 keeps the full future repair and teaches its real rule', () => {
  const fixture = evalSet.cases.find((item) => item.id === 'marta-week2-advice-letter');
  const out = validate(fixture.candidate, fixture.text, 2, fixture.prompt);
  const checked = quality.checkMainPoint({
    original: 'I apply for jobs in hospitals',
    corrected_sentence: "I'll apply for jobs in hospitals",
    error_category: 'tense',
    explanation: 'Use will after when.',
  }, { learnerText: fixture.text, targetGrammar: details.weeks[1].writing.grammar });
  assert.equal(checked.ok, true);
  assert.equal(checked.item.ruleId, 'future-main-clause');
  assert.equal(checked.item.targetPriority, 1);
  assert.equal(checked.item.explanation, 'Use will in the main clause, and the present simple after when.');
  assert.equal(out.correctedAvailable, true);
  assert.deepEqual(out.corrections.map((item) => item.original), [
    // Task 44: the week's own key phrase leads, then its target grammar.
    'My goal is become a nurse', 'If I not get a job', 'I apply for jobs in hospitals',
  ]);
  assert.equal(out.corrected,
    "Dear Sam, I'm Marta. I work in an office. My goal is to become a nurse. I intend to study part-time. I am starting a first-aid course on 3 March. I am going to save money every month in order to pay for the course. When I finish the course, I'll apply for jobs in hospitals. If I don't get a job, I will volunteer at a clinic. I am looking forward to the course, but I am worried about the exams. Should I tell my boss now? Marta");
});

test('authored repairs supply their own category, rule and priority and bypass generic gates only for the exact edit', () => {
  const cases = [
    ['Sam I am Marta', "Dear Sam, I'm Marta", 'letter-greeting-introduction'],
    ['My goal is become a nurse', 'My goal is to become a nurse', 'infinitive-after-goal'],
    ['I am starting first-aid course', 'I am starting a first-aid course', 'article-before-singular-course'],
    ["When I finish, I apply", "When I finish, I'll apply", 'future-time-clause'],
    ["When I finish, I apply for jobs in hospitals", "When I finish, I'll apply for jobs in hospitals", 'future-time-clause'],
    ["When I finish, I volunteer at a clinic", "When I finish, I'll volunteer at a clinic", 'future-time-clause'],
    ['If I not get a job', "If I don't get a job", 'first-conditional-negative'],
    ['worried of the exams', 'worried about the exams', 'worried-about'],
  ];
  const learnerText = cases.map(([original]) => original).join('. ')
    + '. When I finish, I apply for jobs in hospitals. When I finish, I volunteer at a clinic.';
  for (const [original, corrected, ruleId] of cases) {
    const checked = quality.checkMainPoint({
      original, corrected_sentence: corrected, error_category: 'other', explanation: 'Use this form.',
    }, { learnerText, targetGrammar: details.weeks[1].writing.grammar });
    assert.equal(checked.ok, true, ruleId);
    assert.equal(checked.item.ruleId, ruleId);
  }
  const targeted = quality.checkMainPoint({
    original: "When I finish, I volunteer at a clinic",
    corrected_sentence: "When I finish, I'll volunteer at a clinic",
    error_category: 'other', explanation: 'Use will after when.',
  }, { learnerText, targetGrammar: details.weeks[1].writing.grammar });
  assert.equal(targeted.ok, true);
  assert.equal(targeted.item.error_category, 'tense');
  assert.equal(targeted.item.kind, 'words');
  assert.equal(targeted.item.targetPriority, 1);
  assert.equal(targeted.item.explanation, 'Use the present simple after when, and will in the main clause.');

  const overRepair = quality.checkMainPoint({
    original: 'My goal is become a nurse', corrected_sentence: 'My goal is to become a doctor',
    error_category: 'word_order', explanation: 'Use to before the base verb.',
  }, { learnerText });
  assert.equal(overRepair.ok, false);
  assert.equal(overRepair.reason, 'unexplained_change');
});

test('a grammatically wrong rule is rejected even when it names a grammar rule', () => {
  const result = quality.checkMainPoint({
    original: 'If I not get a job', corrected_sentence: 'If I will get a job',
    error_category: 'tense', explanation: 'Use will after if.',
  }, { learnerText: 'If I not get a job, I will volunteer at a clinic.', targetGrammar: details.weeks[1].writing.grammar });
  assert.deepEqual(result, { ok: false, reason: 'wrong_rule' });
  const replacement = quality.checkMainPoint({
    original: 'If I not get a job', corrected_sentence: 'If I will get a job',
    error_category: 'tense', explanation: 'Use the present simple after if.',
  }, { learnerText: 'If I not get a job, I will volunteer at a clinic.' });
  assert.deepEqual(replacement, { ok: false, reason: 'wrong_rule' });
});

test('next steps do not ask for target phrases already in the learner text', () => {
  const learnerText = "I'll apply for jobs. If I don't get one, I will volunteer. When I finish, I'll apply. My goal is to help people.";
  for (const tip of [
    'Use "I\'ll" in the main clause.',
    'Include “if I don\'t” for the back-up plan.',
    'Write “when i finish” in the next step.',
    "Put 'My goal is to' in the introduction.",
  ]) assert.equal(quality.specificWritingNextStep(tip, { learnerText }), false, tip);
  for (const tip of [
    "Don't add \"I'll\" to every sentence.",
    "Don't use \"I'll\" after if.",
    'Add “in order to” to explain one purpose.',
    'Use a full stop after the if clause.',
  ]) assert.equal(quality.specificWritingNextStep(tip, { learnerText }), true, tip);
});

test('multiple explicitly targeted verb repairs can fill the three teaching points', () => {
  const text = 'When I finish, I apply for jobs. I study tonight. When I finish, I volunteer at a clinic.';
  const checked = quality.selectCorrections([
    { original: 'When I finish, I apply for jobs', corrected_sentence: "When I finish, I'll apply for jobs", error_category: 'tense', explanation: 'Use will in the main clause.' },
    { original: 'I study tonight', corrected_sentence: "I'll study tonight", error_category: 'tense', explanation: 'Use will for a future plan.' },
    { original: 'When I finish, I volunteer at a clinic', corrected_sentence: "When I finish, I'll volunteer at a clinic", error_category: 'tense', explanation: 'Use will in the main clause.' },
  ], { learnerText: text, targetGrammar: details.weeks[1].writing.grammar });
  // Task 34 A3 recall: all three valid will-insertion repairs are now kept
  // (previously the validator dropped one valid correction). The two that
  // match the week target grammar carry targetPriority; the third is still a
  // valid correction.
  assert.equal(checked.accepted.length, 3);
  assert.ok(checked.accepted.filter((item) => Number.isInteger(item.targetPriority)).length >= 2);
  const targeted = [
    { original: 'When I finish, I apply for jobs', error_category: 'tense', kind: 'words', targetPriority: 1 },
    { original: 'I study tonight', error_category: 'tense', kind: 'words', targetPriority: 1 },
    { original: 'When I finish, I volunteer at a clinic', error_category: 'tense', kind: 'words', targetPriority: 1 },
  ];
  assert.deepEqual(quality.selectMainCorrections(targeted).map((item) => item.original), [
    'When I finish, I apply for jobs', 'I study tonight', 'When I finish, I volunteer at a clinic',
  ]);
});

test('incorrect flagged repairs do not hide a separately accepted correction', () => {
  const text = 'My goal is become a nurse. I am starting first-aid course.';
  const out = validate({
    corrections: [
      { original: 'My goal is become a nurse', corrected_sentence: 'My goal is to become a doctor', error_category: 'word_order', explanation: 'Use to before the base verb.' },
      { original: 'I am starting first-aid course', corrected_sentence: 'I am starting a first-aid course', error_category: 'article', explanation: 'Use a before a singular noun.' },
    ], upgrades: [],
  }, text, 2);
  assert.equal(out.correctedAvailable, true);
  assert.equal(out.corrected, 'My goal is to become a nurse. I am starting a first-aid course.');
  assert.ok(out.corrections.some((item) => item.original.includes('first-aid course')));
});

test('sentence punctuation normalisation fixes quoted duplicate stops without changing ellipses', () => {
  assert.equal(quality.normaliseSentencePunctuation('He said "I am worried about the exams.".'), 'He said "I am worried about the exams."');
  assert.equal(quality.normaliseSentencePunctuation('He said "I am worried about the exams"..'), 'He said "I am worried about the exams".');
  assert.equal(quality.normaliseSentencePunctuation('Really??'), 'Really?');
  assert.equal(quality.normaliseSentencePunctuation('Really??!!'), 'Really?!');
  assert.equal(quality.normaliseSentencePunctuation('What?!'), 'What?!');
  assert.equal(quality.normaliseSentencePunctuation('Wait...'), 'Wait...');
  for (const source of ['He said "I am worried of the exams.".', 'He said "I am worried of the exams"..']) {
    assert.equal(quality.applyCorrections(source, [
      { original: 'worried of the exams', corrected_sentence: 'worried about the exams.' },
    ]).text, 'He said "I am worried about the exams."');
  }
  for (const text of [
    "When I finish the course, I'll apply for jobs in hospitals.",
    "If I get the job, I'll move to London.",
    "After I finish the course, I'll apply for jobs.",
    "Before I leave, I'll call you.",
    "As soon as I finish, I'll call you.",
    "Because I need the money, I'll take the job.",
    "Although I'm tired, I'll finish the course.",
    "When I finish, I'll apply, and I'll be happy.",
    "I'll work hard, but I'll still have fun.",
    "I'll work hard, so I'll get the job.",
  ]) assert.deepEqual(quality.sentenceBoundaryIssues(text), [], text);
  assert.equal(quality.sentenceBoundaryIssues('My goal is become a nurse. I am starting first-aid course, I am going to get experience.').length, 1);
  const signature = 'Should I tell my boss now? Marta';
  assert.deepEqual(quality.sentenceBoundaryCorrections(signature), [], 'a signature is not an unfinished sentence');
  assert.equal(quality.applyCorrections(signature, []).text, signature);
  assert.equal(quality.closingNote({ learnerText: signature }), null);
  assert.equal(quality.applyCorrections('I live in Barcelona', []).text, 'I live in Barcelona.', 'ordinary unfinished sentences still get a full stop');
});

test('a genuine comma splice is detected in a separate example, not in the real Marta fixture', () => {
  const commaSplice = 'I am starting first-aid course, I am going to get some experience.';
  assert.deepEqual(quality.sentenceBoundaryIssues(commaSplice), [{
    original: 'course, I',
    corrected_sentence: 'course. I',
    explanation: 'Use a full stop between two complete sentences, then start the next sentence with a capital letter.',
    error_category: 'punctuation',
    severity: 'major',
    kind: 'structure',
    position: 24,
    at: 24,
    end: 33,
    needsCapital: false,
  }]);
  const marta = evalSet.cases.find((item) => item.id === 'marta-week2-advice-letter');
  assert.deepEqual(quality.sentenceBoundaryIssues(marta.text), [], 'the real phone text has no comma splice');
});

test('Task 34 F5 (W4 Draft 1): no false frame split, no generic full-stop for bare frame, target-word feedback', async () => {
  const { text, prompt, targetGrammar, targetKeywords, forbiddenCorrections } = await import('../fixtures/writing/task34_f5.mjs');
  const { checkMainPoint, selectCorrections, sentenceBoundaryCorrections, splitsFixedLinkingFrame, targetWordFeedback } = await import('../../lib/b1b2/writing-feedback-quality.mjs');

  // (1) False correction: "To begin with, we" must never be split into two sentences.
  for (const bad of forbiddenCorrections) {
    assert.equal(
      splitsFixedLinkingFrame(text, bad.original, bad.corrected_sentence),
      true,
      `should detect frame split: ${bad.original} -> ${bad.corrected_sentence}`,
    );
    const checked = checkMainPoint(bad.original, bad.corrected_sentence, bad.explanation, bad.error_category, bad.severity, { learnerText: text, targetGrammar, prompt });
    assert.equal(checked.ok, false, `must reject frame split: ${bad.original} -> ${bad.corrected_sentence}`);
  }

  // (1) Deterministic boundary corrections must not produce the frame split or a bare-frame full stop.
  const boundaries = sentenceBoundaryCorrections(text);
  assert.equal(boundaries.some((b) => /with, we/i.test(b.original) && /with\.\s+We/.test(b.corrected_sentence)), false,
    `boundary corrections must not split "To begin with": ${JSON.stringify(boundaries)}`);
  assert.equal(boundaries.some((b) => /^all$/i.test(b.original) && /all\./.test(b.corrected_sentence)), false,
    `no generic full-stop for bare frame ending: ${JSON.stringify(boundaries)}`);

  // (2) Recall: when the expected real errors are proposed, keep >= 9/11.
  const candidates = [
    { original: 'spend', corrected_sentence: 'spent', error_category: 'tense', explanation: 'Use the past simple for a finished action: spent.', severity: 'major' },
    { original: 'was become', corrected_sentence: 'became', error_category: 'tense', explanation: 'Use the past simple became (not was become).', severity: 'major' },
    { original: 'destiny', corrected_sentence: 'destination', error_category: 'word_choice', explanation: 'Use destination for a place you travel to.', severity: 'major' },
    { original: 'people who likes', corrected_sentence: 'people who like', error_category: 'subject_verb', explanation: 'Use like with a plural subject (people who like).', severity: 'major' },
    { original: 'who was builded', corrected_sentence: 'which was built', error_category: 'relative_pronoun', explanation: 'Use which for a thing, and use built (irregular past participle).', severity: 'major' },
    { original: 'A busy market holds', corrected_sentence: 'A busy market is held', error_category: 'passive', explanation: 'Use the passive is held for a regular event.', severity: 'major' },
    { original: 'nice memories', corrected_sentence: 'nice souvenirs', error_category: 'word_choice', explanation: 'Use souvenirs for things you buy to remember a place.', severity: 'moderate' },
    { original: 'listen music', corrected_sentence: 'listen to music', error_category: 'preposition', explanation: 'Use listen to + noun.', severity: 'moderate' },
    { original: 'more quiet', corrected_sentence: 'quieter', error_category: 'comparative', explanation: 'Use the comparative form quieter.', severity: 'moderate' },
    { original: 'most pretty', corrected_sentence: 'the prettiest', error_category: 'superlative', explanation: 'Use the superlative form the prettiest.', severity: 'moderate' },
    { original: 'builded', corrected_sentence: 'built', error_category: 'tense', explanation: 'Use the irregular past participle built (not builded).', severity: 'major' },
  ];
  const selected = selectCorrections(candidates, { learnerText: text, targetGrammar, prompt, targetCategories: ['passive', 'comparatives_superlatives'], limit: 12 });
  const selectedItems = selected.accepted ?? selected;
  const selectedPairs = selectedItems.map((c) => `${c.original} → ${c.corrected_sentence}`.toLowerCase());
  const mustKeep = ['spent', 'became', 'destination', 'who like', 'built', 'is held', 'souvenirs', 'listen to music', 'quieter', 'prettiest'];
  const keptCount = mustKeep.filter((needle) => selectedPairs.some((p) => p.includes(needle.toLowerCase()))).length;
  assert.ok(keptCount >= 9, `F5 recall ${keptCount}/${mustKeep.length}; kept: ${selectedPairs.join(' | ')}`);

  // (2b) Week grammar (passive/comparative/superlative) should be represented in Fix these.
  // Meaning errors (destiny/souvenirs) may rank above them; the key F5 requirement is
  // that week-grammar errors are kept and surfaced (not dropped).
  const topAll = selectedItems.map((c) => `${c.original}→${c.corrected_sentence}`).join(' | ');
  assert.match(topAll, /is held/i, `Fix these should include passive (week grammar): ${topAll}`);
  assert.match(topAll, /quieter|prettiest/i, `Fix these should include comparative/superlative (week grammar): ${topAll}`);

  // (3) Target words.
  const tw = targetWordFeedback(text, targetKeywords, candidates);
  assert.equal(tw.usedCount, 1);
  assert.deepEqual(tw.used, ['tradition']);
  assert.match(tw.message, /You used 1 of 4/);
  assert.match(tw.message, /tradition/);
  assert.match(tw.message, /habit\s*→\s*custom/);
  assert.match(tw.message, /regional\s*→\s*local/);
});

test('Task 33 flatmate Draft 2: safe praise, ranked fixes, consistent bands and clean spelling quotes', () => {
  const out = validate(draftTwoCandidate, draftTwo, 3);
  assert.equal(out.wordCount, 97);
  assert.equal(out.corrections[0].corrected_sentence, 'flat. We');
  // "We" belongs to the full-stop fix beside it: one error for each pair.
  assert.equal(out.corrections[1].corrected_sentence, 'are very');
  assert.ok(out.corrections.findIndex((point) => point.corrected_sentence === 'very well') < 0);
  assert.equal(out.correctedAvailable, true);
  assert.match(out.corrected, /Welcome to the flat\. We are very happy/);
  assert.match(out.corrected, /get on with each other very well/);
  for (const area of Object.values(out.areas)) assert.doesNotMatch(area.strength, /Welcom|We is/);
  assert.deepEqual(Object.values(out.areas).map(({ score }) => score), [3, 4, 4, 2], "under 100 words: Content stops at 3 (Task 49 · 3.1)");
  assert.match(out.feedback, /“(?:get on with each other|We have to take)”/);
  assert.match(out.feedback, /First, change “flat We” to “flat\. We”/);
  assert.match(out.closingNote, /'arange' → 'arrange', 'togther' → 'together'/);
});

test('F21 (13 Dec live essay): every adjudicated error is kept and "funnier" is never produced', async () => {
  const { text, prompt, targetGrammar, expectedCorrections, mustNotProduce } = await import('../fixtures/writing/f21-live-essay.mjs');
  for (const { original } of expectedCorrections) {
    assert.ok(text.includes(original), `live error span in text: ${original}`);
  }
  const candidates = expectedCorrections.map(({ original, corrected, explanation, error_category, severity }) => ({
    original, corrected_sentence: corrected, explanation, error_category, severity,
  }));
  const selected = quality.selectCorrections(candidates, { learnerText: text, targetGrammar, prompt, limit: 12 });
  const accepted = selected.accepted ?? selected;
  const kept = accepted.map((item) => `${item.original} → ${item.corrected_sentence}`);
  for (const { original, corrected } of expectedCorrections) {
    assert.ok(kept.includes(`${original} → ${corrected}`), `kept: ${kept.join(' | ')} — missing ${original} → ${corrected}`);
  }

  // Must-not-produce: "funnier" (amusing) may never be built from "more funny"
  // (enjoyable), and the double comparative "more funnier" is rejected too.
  for (const bad of mustNotProduce) {
    const checked = quality.checkMainPoint(
      { original: 'more funny', corrected_sentence: bad, explanation: 'Use the comparative funnier for funny.', error_category: 'comparative', severity: 'moderate' },
      { learnerText: text, targetGrammar, prompt },
    );
    assert.equal(checked.ok, false, `must reject more funny → ${bad}`);
  }
  // Even when the model proposes both, the meaning change loses.
  const contested = quality.selectCorrections([
    ...candidates,
    { original: 'more funny', corrected_sentence: 'funnier', explanation: 'Use the comparative funnier for funny.', error_category: 'comparative', severity: 'moderate' },
  ], { learnerText: text, targetGrammar, prompt, limit: 16 });
  const contestedAccepted = contested.accepted ?? contested;
  assert.equal(contestedAccepted.some((item) => /funnier/.test(item.corrected_sentence)), false, 'funnier never wins');
  assert.ok(contestedAccepted.some((item) => item.corrected_sentence === 'more fun'), 'the meaning-safe fix stays');
  const output = quality.applyCorrections(text, contestedAccepted).text;
  assert.doesNotMatch(output, /funnier/i, output);
});

test('target-word feedback counts word families and names the learner\'s own near-miss (H4)', () => {
  // flexible is the same word family as the missing target flexibility.
  const family = quality.targetWordFeedback('I do yoga, so I am flexible every morning.', ['flexibility'], []);
  assert.equal(family.usedCount, 1);
  assert.deepEqual(family.used, ['flexibility']);

  // An inflected form still counts as the family, not a wrong form.
  const inflected = quality.targetWordFeedback('I felt motivated after the class.', ['motivation'], []);
  assert.equal(inflected.usedCount, 1);
  assert.deepEqual(inflected.used, ['motivation']);

  // The learner's own base-form near-miss is named instead of the generic tip.
  const nearMiss = quality.targetWordFeedback('Training with friends gives you more motivate to continue.', ['motivation'], []);
  assert.equal(nearMiss.usedCount, 0);
  assert.deepEqual(nearMiss.swaps, ['motivate → motivation']);
  assert.match(nearMiss.message, /motivate\s*→\s*motivation/);

  // With an AI correction the same swap is reported, still not counted as used.
  const withCorrection = quality.targetWordFeedback(
    'Training with friends gives you more motivate to continue.',
    ['motivation'],
    [{ original: 'more motivate', corrected_sentence: 'more motivation', explanation: 'Use the noun motivation after more.', error_category: 'word_form', severity: 'moderate' }],
  );
  assert.equal(withCorrection.usedCount, 0);
  assert.deepEqual(withCorrection.swaps, ['motivate → motivation']);

  // A typo of a target word is offered as a swap too.
  const typo = quality.targetWordFeedback('I felt very flexibilty after the class.', ['flexibility'], []);
  assert.deepEqual(typo.swaps, ['flexibilty → flexibility']);
});
