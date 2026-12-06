import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import ts from 'typescript';
import * as levelGuard from '../../lib/b1b2/level-guard.mjs';
import * as speakingFeedback from '../../lib/b1b2/speaking-feedback.mjs';
import * as aiReviewCardFilter from '../../lib/b1b2/ai-review-card-filter.mjs';
import * as britishEnglish from '../../lib/b1b2/british-english.mjs';
import * as reviewNewCards from '../../lib/curriculum/review-new-cards.mjs';
import * as diffModule from '../../lib/b1b2/diff.ts';
import * as quality from '../../lib/b1b2/writing-feedback-quality.mjs';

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
  './writing-feedback-quality.mjs': quality,
  './british-english.mjs': britishEnglish,
  './prompt-guard': promptGuard,
  './level-guard.mjs': levelGuard,
  './speaking-feedback.mjs': speakingFeedback,
});

const week4Grammar = details.weeks[3].writing.grammar;
const week4Linkers = details.weeks[3].writing.linkers ?? [];

function validate(candidate, text, weekNumber = 4) {
  return feedbackSchema.validateWritingFeedback(candidate, text, {
    weekNumber,
    targetGrammar: weekNumber === 4 ? week4Grammar : '',
    targetLinkers: weekNumber === 4 ? week4Linkers : [],
  });
}

/* ------------------------------------------------------------------------ */
/* Offline eval set: CI fails if an expected point is missing or a bad one  */
/* appears. Every case runs through the real validator.                      */
/* ------------------------------------------------------------------------ */

for (const testCase of evalSet.cases) {
  test(`offline writing feedback eval "${testCase.id}"`, () => {
    const { expect: rules, candidate, text, weekNumber } = testCase;
    const out = validate(candidate, text, weekNumber);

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

    // Capitals only ever appear as the last note.
    assert.equal(out.closingNote, rules.capitalsOnlyAsClosingNote, `${testCase.id}: closing note is the capitals note`);
    assert.ok(out.closingNote.endsWith('start of sentences.'), 'capitals note ends the feedback');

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
  assert.equal(out.corrections[0].error_category, 'connector', 'sentence structure (comma splice) comes before vocabulary');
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

test('British English is applied to the correction ("gotten" → "got")', () => {
  const text = 'Last week I have gotten a new bike.';
  const result = quality.checkMainPoint({
    original: 'I have gotten a new bike.',
    corrected_sentence: 'I have got a new bike.',
    error_category: 'tense',
    explanation: 'Use got, not gotten, in British English.',
  }, { learnerText: text });
  assert.equal(result.ok, true);
  assert.equal(result.item.corrected_sentence, 'I have got a new bike.');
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
  assert.equal(quality.pointTier(result.item, quality.targetProfile(week4Grammar)), 2);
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
  const picked = quality.selectCorrections(raw, { learnerText: text, targetGrammar: week4Grammar });
  assert.deepEqual(picked.accepted.map((item) => item.kind), ['structure', 'words', 'spelling']);
  const note = quality.closingNote({ spellingItems: picked.accepted.filter((i) => i.kind === 'spelling'), learnerText: text });
  assert.equal(note, "Check these spellings: 'recieved' → 'received'. Remember capital letters for I, names and the start of sentences.");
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
  const text = 'The bus was late, so we walked to the old station and we made a photo.';
  const profile = quality.targetProfile(week4Grammar);
  const passive = quality.checkMainPoint({
    original: 'The bus was late',
    corrected_sentence: 'The bus was delayed',
    error_category: 'word_choice',
    explanation: 'Use the passive was delayed for a bus that is late because of something else.',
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
  assert.equal(quality.pointTier(vocab.item, profile), 3);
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
  // Capitals are all correct here, so there is no capitals note.
  assert.equal(out.closingNote, null);
  assert.equal(out.b2Upgrades.length, 1, 'the upgrade with invented words is dropped');
  assert.equal(out.b2Upgrades[0].kind, 'relative');
  assert.equal(out.b2Text, 'Hi Alex, I moved to the flat last month. I enjoy living there. We have a kitchen which is big.');
});
