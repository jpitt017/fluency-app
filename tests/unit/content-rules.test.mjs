import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  cefrBalanceWarnings,
  glossOverlapIssues,
  lemmaKey,
  newCardIssues,
  stretchIssues,
  syllabusWritingRange,
  wordsToKnowCardIssues,
  writingRangeIssues,
} from '../../lib/curriculum/content-rules.mjs';
import { RELEASE_RULE_SECTIONS, auditWeekContent, formatWeekContentReport, hasReadyWeekFailures } from '../../scripts/check-week-content.mjs';

// Task 49 Phase 2: each rule has one passing and one failing fixture, and
// the real Weeks 1–4 content passes every blocking rule.

const detail = {
  number: 1,
  vocabulary: { core: [{ target: 'get used to', cefr: 'B1' }, { target: 'proud (of)', cefr: 'B1' }], collocations: [], optional: [] },
};
const reading = {
  wordsToKnow: [{ word: 'an accent', term: 'accent' }],
  cardWords: [{ text: 'Gradually', card: 'gradually' }],
  glossCheck: [
    { stem: '"Don\'t give up!" This means:', target: 'give up' },
    { stem: '"Gradually, I made friends." Gradually means:', target: 'Gradually', cardWord: true },
  ],
};
const listening = {
  wordsToKnow: [{ word: 'a podcast', term: 'podcast' }],
  cardWords: ['challenge'],
  glosses: [{ tap: 'realised' }, { tap: 'nearly' }],
  glossCheck: [
    { stem: '"I realised…" Realised means:', target: 'realised' },
    { stem: '"It took weeks to get used to it." …', target: 'getting used to', cardWord: true },
  ],
};
const clone = (value) => structuredClone(value);

test('lemma keys ignore case, articles, brackets and simple inflection', () => {
  assert.equal(lemmaKey('Looking forward to'), lemmaKey('look forward to'));
  assert.equal(lemmaKey('was delayed'), lemmaKey('be delayed'));
  assert.equal(lemmaKey('realised'), lemmaKey('realise'));
  assert.equal(lemmaKey('came over'), lemmaKey('come over'));
  assert.equal(lemmaKey('proud (of)'), lemmaKey('proud'));
  assert.equal(lemmaKey('the podcast'), lemmaKey('podcast'));
  assert.notEqual(lemmaKey('miss'), lemmaKey('miss a deadline'));
});

test('2.1 passes when glosses and gloss checks are new, with exactly one cardWord check per skill', () => {
  assert.deepEqual(glossOverlapIssues({ week: 1, detail, reading, listening }), []);
});

test('2.1 fails a listening gloss or gloss-check target that repeats a Word to know or a card word', () => {
  const badListening = clone(listening);
  badListening.glosses.push({ tap: 'Podcasts' }, { tap: 'challenges' });
  badListening.glossCheck[0].target = 'the accent';
  const issues = glossOverlapIssues({ week: 1, detail, reading, listening: badListening });
  assert.deepEqual(issues.map((issue) => issue.itemId), [
    'W1-listening-gloss-3', 'W1-listening-gloss-4', 'W1-listening-gloss-check-1',
  ]);
  assert.ok(issues.every((issue) => issue.rule === '2.1'));
  assert.match(issues[0].detail, /Word to know "podcast"/);
  assert.match(issues[1].detail, /card word "challenge"/);
});

test('2.1 fails without exactly one cardWord check, a cardWord check on a non-card word, or a missing target', () => {
  const none = clone(reading);
  delete none.glossCheck[1].cardWord;
  assert.match(glossOverlapIssues({ week: 1, detail, reading: none, listening })[0].detail, /exactly one cardWord question, found 0/);
  const two = clone(reading);
  two.glossCheck[0].cardWord = true;
  assert.ok(glossOverlapIssues({ week: 1, detail, reading: two, listening }).some((issue) => /found 2/.test(issue.detail)));
  const wrongCard = clone(reading);
  wrongCard.glossCheck[1].target = 'a fortnight';
  assert.match(glossOverlapIssues({ week: 1, detail, reading: wrongCard, listening })[0].detail, /not a card word/);
  const noTarget = clone(reading);
  delete noTarget.glossCheck[0].target;
  assert.match(glossOverlapIssues({ week: 1, detail, reading: noTarget, listening })[0].detail, /needs the word it tests/);
});

test('2.2 passes new Words to know and fails one that is a card word', () => {
  assert.deepEqual(wordsToKnowCardIssues({ week: 1, detail, reading, listening }), []);
  const bad = clone(reading);
  bad.wordsToKnow.push({ word: 'proud', term: 'proud' });
  assert.deepEqual(wordsToKnowCardIssues({ week: 1, detail, reading: bad, listening }), [
    { rule: '2.2', itemId: 'W1-reading-word-to-know-2', detail: 'reading Word to know "proud" is the card word "proud (of)"' },
  ]);
});

test('2.3 knows the syllabus range for every week', () => {
  assert.deepEqual([1, 4, 5, 8, 9, 12, 13, 16, 17, 24, 25, 32].map(syllabusWritingRange), [
    [120, 150], [120, 150], [150, 180], [150, 180], [180, 200], [180, 200],
    [200, 220], [200, 220], [220, 240], [220, 240], [240, 260], [240, 260],
  ]);
  assert.equal(syllabusWritingRange(33), null);
});

test('2.3 passes a matching field and prompt, and fails a different field or a range in the prompt text', () => {
  assert.deepEqual(writingRangeIssues({ week: 5, sources: [{ itemId: 'ok', range: [150, 180], text: 'Write 150–180 words.' }] }), []);
  const issues = writingRangeIssues({ week: 5, sources: [
    { itemId: 'field', range: [140, 190], text: 'Write 140-190 words.' },
    { itemId: 'text', range: [150, 180], text: 'Write 100 to 120 words.' },
  ] });
  assert.deepEqual(issues.map(({ itemId }) => itemId), ['field', 'text'], 'a prompt repeating the field range is one problem');
  assert.match(issues[1].detail, /text says 100–120 words; the syllabus says 150–180/);
});

test('2.4 only warns: A1–A2 cards and the B1/B2 balance for each block', () => {
  const card = (cefr, index) => ({ target: `w${index}`, cefr });
  const cards = (spec) => Object.entries(spec).flatMap(([level, count]) => Array.from({ length: count }, () => level)).map(card);
  assert.deepEqual(cefrBalanceWarnings({ week: 2, cards: cards({ B1: 8, 'B1*': 2, B2: 3 }) }), []);
  const early = cefrBalanceWarnings({ week: 2, cards: cards({ A2: 1, B1: 5, B2: 4 }) });
  assert.deepEqual(early.map(({ detail }) => detail), [
    'card "w0" is tagged A2',
    '50% of cards are B1; weeks 1–8 need at least 70%',
    '4 B2 cards; weeks 1–8 allow at most 3',
  ]);
  assert.deepEqual(cefrBalanceWarnings({ week: 12, cards: cards({ B1: 5, B2: 5 }) }), []);
  assert.equal(cefrBalanceWarnings({ week: 12, cards: cards({ B1: 9, B2: 1 }) }).length, 1);
  assert.deepEqual(cefrBalanceWarnings({ week: 20, cards: cards({ B1: 2, B2: 8 }) }), []);
  assert.equal(cefrBalanceWarnings({ week: 20, cards: cards({ B1: 6, B2: 4 }) }).length, 1);
});

test('2.5 passes B1–B2 content (B2 "stretchWords" included) and fails stretch, C1 or B2+ tags', () => {
  assert.deepEqual(stretchIssues({ week: 1, content: { cefr: { level: 'B1' }, writing: { stretchWords: ['gradually'] }, cards: [{ cefr: 'B2*' }] }, itemPrefix: '' }), []);
  const issues = stretchIssues({ week: 12, content: { grammar: { stretch: true }, cards: [{ cefr: 'C1' }, { cefr: 'B2+' }] }, itemPrefix: 'W12-' });
  assert.deepEqual(issues.map(({ itemId }) => itemId), ['W12-grammar.stretch', 'W12-cards[0].cefr', 'W12-cards[1].cefr']);
  assert.ok(issues.every(({ rule }) => rule === '2.5'));
});

const curriculum = '../../supabase-b1-b2/content/curriculum/';
const read = (name) => JSON.parse(readFileSync(new URL(`${curriculum}${name}`, import.meta.url), 'utf8'));
const data = () => ({
  syllabus: read('two-stage-syllabus.json'),
  statuses: read('week-content-status.json'),
  details: read('weeks-01-04-details.json'),
  vocabulary: read('vocabulary-exercises-weeks-01-04-v2.json'),
  reading: read('reading-support-weeks-01-04.json'),
  listening: read('listening-support-weeks-01-04.json'),
  writingSupport: read('assessments.json'),
  speakingSupport: read('speaking-support-weeks-01-04.json'),
  speakingRoutes: read('speaking-routes-weeks-01-04.json'),
  vocabReview: read('vocab-review-practice-weeks-01-04.json'),
  vocabSentences: read('vocab-sentence-support-weeks-01-04.json'),
  inputDetailReview: JSON.parse(readFileSync(new URL('../../lib/curriculum/input-detail-review.json', import.meta.url), 'utf8')),
  inputReasons: JSON.parse(readFileSync(new URL('../../lib/curriculum/input-reasons.json', import.meta.url), 'utf8')),
  pronunciation: read('pronunciation-weeks-01-32.json'),
  ipaDictionary: read('british-ipa-words.json'),
  writingBank: read('writing-lab-bank-draft.json'),
});
const ruleSections = new Set(Object.values(RELEASE_RULE_SECTIONS));

test('the real Weeks 1–4 pass every blocking rule; draft weeks are listed to fix before release, not failed', () => {
  const audit = auditWeekContent(data());
  const ruleItems = audit.missing.filter((item) => ruleSections.has(item.section));
  assert.deepEqual(ruleItems.filter((item) => item.week <= 4), []);
  assert.deepEqual(ruleItems.filter((item) => item.week >= 5 && item.week <= 8 && /writing range|the syllabus says/.test(item.detail)), [], 'the Weeks 5–8 writing bank is on the syllabus range');
  assert.ok(ruleItems.some((item) => item.week === 9 && /180–200/.test(item.detail)), 'the Weeks 9–12 writing bank is off the syllabus range');
  assert.equal(ruleItems.some((item) => item.section === RELEASE_RULE_SECTIONS['2.5']), false, 'no week has stretch grammar (Task 49 · 7.5)');
  assert.equal(hasReadyWeekFailures({ ...audit, missing: ruleItems }), false, 'draft-week rule items never fail CI');
  const report = formatWeekContentReport(audit);
  assert.match(report, /## To fix before release/);
  assert.match(report, /Week 9 · \*\*content rule/);
});

test('a ready week that breaks a rule fails the content check', () => {
  const fixture = data();
  fixture.listening.weeks[0].glosses.push({ tap: 'podcast', meaning: 'x', es: 'x', why: 'x' });
  fixture.details.weeks[0].writing.words = [100, 120];
  fixture.details.weeks[0].cefr.level = 'C1';
  const audit = auditWeekContent(fixture);
  const week1 = audit.missing.filter((item) => item.week === 1 && ruleSections.has(item.section));
  assert.deepEqual([...new Set(week1.map((item) => item.section))].sort(), [
    RELEASE_RULE_SECTIONS['2.1'], RELEASE_RULE_SECTIONS['2.3'], RELEASE_RULE_SECTIONS['2.5'],
  ].sort());
  assert.equal(hasReadyWeekFailures(audit), true);
  assert.doesNotMatch(formatWeekContentReport({ ...audit, missing: week1 }), /## To fix before release/, 'ready-week problems are failures, not the release list');
});

test('5.9: Weeks 17–32 may add 2 or 3 bank cards, up to 19 new cards; earlier weeks may not', () => {
  const week = (core, bank) => ({ vocabulary: {
    core: Array.from({ length: core }, (_, n) => ({ target: `word ${n}` })),
    collocations: [],
    optional: Array.from({ length: bank }, (_, n) => ({ target: `bank ${n}`, source: 'bank' })),
    newCards: core + bank,
  } });
  for (const [number, core, bank] of [[1, 17, 0], [16, 17, 0], [17, 17, 0], [17, 17, 2], [32, 16, 3]]) {
    assert.deepEqual(newCardIssues({ week: number, detail: week(core, bank) }), [], `Week ${number}: ${core} + ${bank}`);
  }
  for (const [number, core, bank, message] of [
    [16, 10, 2, /only Weeks 17–32/], [17, 10, 1, /none, 2 or 3/], [20, 10, 4, /none, 2 or 3/], [20, 17, 3, /20 new cards; the limit is 19/], [4, 18, 0, /18 new cards; the limit is 17/],
  ]) assert.match(newCardIssues({ week: number, detail: week(core, bank) })[0]?.detail ?? '', message);
  assert.match(newCardIssues({ week: 20, detail: { vocabulary: { core: [{ target: 'x', source: 'evp' }] } } })[0].detail, /unknown source/);
});
