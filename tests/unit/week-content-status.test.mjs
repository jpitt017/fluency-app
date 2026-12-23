import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  auditWeekContent,
  formatWeekContentReport,
  hasReadyWeekFailures,
} from '../../scripts/check-week-content.mjs';
import {
  canViewWeek,
  clampToLearnerVisibleWeek,
  getWeekContentStatus,
  isLearnerVisibleWeek,
  isReadyWeek,
  lastLearnerVisibleWeek,
} from '../../lib/curriculum/week-content-status.mjs';

const curriculum = '../../supabase-b1-b2/content/curriculum/';
const read = (name) => JSON.parse(readFileSync(new URL(`${curriculum}${name}`, import.meta.url), 'utf8'));
const data = {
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
};

test('the content-status manifest classifies all 32 weeks and fails closed for unknown weeks', () => {
  assert.equal(data.statuses.weeks.length, 32);
  assert.ok(data.statuses.weeks.slice(0, 4).every(({ status }) => status === 'ready'));
  assert.ok(data.statuses.weeks.slice(4).every(({ status }) => status === 'draft'));
  assert.equal(getWeekContentStatus(1), 'ready');
  assert.equal(getWeekContentStatus(5), 'draft');
  assert.equal(getWeekContentStatus(33), 'draft');
  assert.equal(isReadyWeek(4), true);
  assert.equal(isLearnerVisibleWeek(4), true);
  assert.equal(isLearnerVisibleWeek(5), false);
  assert.equal(lastLearnerVisibleWeek(), 4);
  assert.equal(clampToLearnerVisibleWeek(5), 4);
  assert.equal(clampToLearnerVisibleWeek(2), 2);
});

test('pilot and ready weeks are visible to learners; draft weeks are staff-only', () => {
  assert.equal(canViewWeek('learner', 1), true);
  assert.equal(canViewWeek('learner', 4), true);
  assert.equal(canViewWeek('learner', 5), false);
  assert.equal(canViewWeek(null, 5), false);
  assert.equal(canViewWeek('teacher', 5), true);
  assert.equal(canViewWeek('admin', 32), true);
});

test('the readiness audit passes completed Weeks 1–4 and reports audio as pending', () => {
  const audit = auditWeekContent(data);
  assert.deepEqual(audit.errors, []);
  assert.equal(audit.missing.filter(({ week }) => week <= 4).length, 0);
  // Task 49 (7.45): every Say it line needs its clip. Recording waits for the owner's OK.
  assert.equal(audit.pending.filter(({ section }) => section === 'grammar sayIt audio').length, 24);
  assert.ok(audit.missing.some((entry) => entry.week === 5 && entry.section === 'grammar sayIt' && entry.itemId === 'W5-grammar-sayit'));
  assert.equal(audit.pending.filter(({ section }) => section === 'natural-speed audio').length, 4);
  assert.equal(audit.pending.filter(({ dependency }) => dependency === 'Task 22 owner question rewrites').length, 0);
  assert.ok(audit.pending.some((entry) => entry.week === 1 && entry.section === 'natural-speed audio' && entry.itemId === 'W1-natural-audio' && entry.dependency === 'B4'));
  assert.equal(hasReadyWeekFailures(audit), false);
  const report = formatWeekContentReport(audit, [{ label: 'existing-validator', ok: true }]);
  assert.match(report, /Ready weeks: 4; missing checklist items \(failures\): 0/);
  assert.match(report, /Week 5 — draft \(warning\)/);
  assert.match(report, /existing-validator/);
  assert.match(report, /pending: B4/);
  assert.match(report, /Draft weeks: 28; missing checklist items \(warnings\):/);
});

test('a ready week without a speaking route fails; draft weeks report it as a warning', () => {
  const fixture = structuredClone(data);
  fixture.speakingRoutes = { version: 1, weeks: fixture.speakingRoutes.weeks.filter((row) => row.week !== 1) };
  const audit = auditWeekContent(fixture);
  assert.ok(audit.missing.some(({ week, section, itemId }) =>
    week === 1 && section === 'speaking route (plan card)' && itemId === 'W1-speaking-route'));
  assert.equal(hasReadyWeekFailures(audit), true);
  // Draft weeks 5–32 have no route yet; the same section lists the gap as a
  // warning so later weeks cannot be marked ready without authoring one.
  const full = auditWeekContent(data);
  assert.ok(full.missing.some(({ week, section }) => week === 5 && section === 'speaking route (plan card)'));
  assert.equal(hasReadyWeekFailures(full), false);
});

test('non-perfect-tense grammar items are not required to have a form box', () => {
  const fixture = structuredClone(data);
  const item = fixture.details.weeks.flatMap((week) => week.grammar.practice.items)
    .find((entry) => !/(?:present|past)-perfect/i.test(entry.rule ?? ''));
  assert.ok(item, 'fixture needs a non-perfect grammar item');
  delete item.formBox;
  const audit = auditWeekContent(fixture);
  assert.equal(audit.missing.some((entry) => entry.section === 'perfect-tense form boxes' && entry.itemId === item.id), false);
});

test('readiness requires the P1–P4 plan shape and a collocation for every featured writing word', () => {
  const legacyPlan = structuredClone(data);
  legacyPlan.details.weeks[0].writing.planFrame = ['Before', 'Change', 'Help', 'Now'];
  const planAudit = auditWeekContent(legacyPlan);
  assert.ok(planAudit.missing.some(({ week, section }) => week === 1 && section === 'P1–P4 writing paragraph plans'));
  assert.equal(hasReadyWeekFailures(planAudit), true);

  const missingExample = structuredClone(data);
  delete missingExample.details.weeks[1].writing.featuredExamples.goal;
  const exampleAudit = auditWeekContent(missingExample);
  assert.ok(exampleAudit.missing.some(({ week, section, itemId }) =>
    week === 2 && section === 'writing featured-word examples' && itemId.includes('goal')));
  assert.equal(hasReadyWeekFailures(exampleAudit), true);
});

test('pilot and draft gaps warn; ready gaps fail', () => {
  const fixture = structuredClone(data);
  const audit = auditWeekContent(fixture);
  assert.ok(audit.missing.some(({ week }) => week >= 5));
  assert.equal(hasReadyWeekFailures(audit), false);

  fixture.vocabReview.items.find((item) => item.id === 'VR-W1-lonely-1').reason = '';
  const readyAudit = auditWeekContent(fixture);
  assert.ok(readyAudit.missing.some(({ week, itemId }) => week === 1 && itemId === 'VR-W1-lonely-1'));
  assert.equal(hasReadyWeekFailures(readyAudit), true);
});

test('every week has a valid pronunciation focus, key phrases with British IPA and a stress-marked model', () => {
  const audit = auditWeekContent(data);
  assert.equal(audit.missing.some(({ section }) => section === 'pronunciation focus, key phrases and feedback rules'), false);
  assert.deepEqual(audit.errors, []);
  // A ready week without its pronunciation focus blocks readiness.
  const missingFocus = structuredClone(data);
  missingFocus.pronunciation.weeks = missingFocus.pronunciation.weeks.filter((row) => row.week !== 2);
  const focusAudit = auditWeekContent(missingFocus);
  assert.ok(focusAudit.missing.some(({ week, section, itemId }) =>
    week === 2 && section === 'pronunciation focus, key phrases and feedback rules' && itemId === 'W2-pronunciation'));
  assert.equal(hasReadyWeekFailures(focusAudit), true);
  // Non-British or unmarked IPA in a key phrase is caught by the real rules.
  const brokenIpa = structuredClone(data);
  brokenIpa.pronunciation.weeks.find((row) => row.week === 3).keyPhrases[0].ipa = '/hæv tə/';
  const ipaAudit = auditWeekContent(brokenIpa);
  assert.ok(ipaAudit.missing.some(({ week, section }) =>
    week === 3 && section === 'pronunciation focus, key phrases and feedback rules'));
  assert.equal(hasReadyWeekFailures(ipaAudit), true);
  // The shared word dictionary fails closed for the whole course.
  const rhotic = structuredClone(data);
  rhotic.ipaDictionary.words.teacher = 'ˈtiːtʃɚ';
  const dictAudit = auditWeekContent(rhotic);
  assert.ok(dictAudit.errors.some((error) => error.includes('IPA dictionary: "teacher"')));
  assert.equal(hasReadyWeekFailures(dictAudit), true);
});

test('the status manifest must explicitly classify each syllabus week exactly once', () => {
  const invalid = structuredClone(data);
  invalid.statuses.weeks.pop();
  assert.ok(auditWeekContent(invalid).errors.some((error) => error.includes('no ready/pilot/draft status')));
  assert.equal(hasReadyWeekFailures(auditWeekContent(invalid)), true);
});

test('Task 22 requires support, exact short quotes and current semantic detail review for every week', () => {
  const missingSupport = structuredClone(data);
  delete missingSupport.reading.weeks[0].before;
  assert.ok(auditWeekContent(missingSupport).missing.some((r) => r.week === 1 && r.section === 'reading and listening Before / Words to know / After'));
  const overlapping = structuredClone(data);
  overlapping.listening.weeks[3].wordsToKnow[0].term = 'narrow';
  assert.ok(auditWeekContent(overlapping).missing.some((r) => r.week === 4 && r.detail.includes('overlaps a gloss check')));
  const invalidQuote = structuredClone(data);
  invalidQuote.inputReasons.items[0].sourceLine = 'An invented line.';
  assert.ok(auditWeekContent(invalidQuote).missing.some((r) => r.itemId === 'R1-G1' && r.section === 'reading and listening short source quotes'));
  const stale = structuredClone(data);
  stale.details.listening.weeks[0].questions.find((q) => q.id === 'L1-D1').options[1] = 'an invented new option';
  assert.ok(auditWeekContent(stale).missing.some((r) => r.itemId === 'L1-D1' && r.detail.includes('current human review')));
  const changed = structuredClone(stale);
  changed.inputDetailReview.items.find((r) => r.id === 'L1-D1').options[1] = 'an invented new option';
  // The rewritten items now pass review, so simulate a failing review that was
  // refreshed to the changed snapshot: outside the immutable baseline it must
  // block ready rather than pass or stay pending.
  changed.inputDetailReview.items.find((r) => r.id === 'L1-D1').distractorsFromText = false;
  assert.ok(auditWeekContent(changed).missing.some((r) => r.itemId === 'L1-D1' && r.section === 'text-dependent detail questions with text-based distractors'));
  for (const week of [5, 17, 32]) {
    const future = structuredClone(data);
    // Reuse a complete bundle to ensure a future week's actual content, not
    // only its missing-bundle fallback, is held to the new rules.
    const bundle = structuredClone(future.details.weeks[0]);
    bundle.number = week;
    future.details.weeks.push(bundle);
    const vocab = structuredClone(future.vocabulary.weeks[0]);
    vocab.week = week;
    future.vocabulary.weeks.push(vocab);
    const audit = auditWeekContent(future);
    assert.ok(audit.missing.some((r) => r.week === week && r.section === 'reading and listening Before / Words to know / After'));
    assert.ok(audit.missing.some((r) => r.week === week && r.section === 'Gist questions with main-idea keys and plausible details'));
  }
});

test('Say it: one respelling for a word and no symbols in the note (task 49 · 7.42, 7.45)', () => {
  const two = structuredClone(data);
  const lines = two.details.weeks[0].grammar.sayIt;
  lines[0].tip = 'was is weak: say "wuhz".';
  lines[1].tip = 'was is weak: say "woz".';
  assert.equal(hasReadyWeekFailures(auditWeekContent(two)), true);
  const symbols = structuredClone(data);
  symbols.details.weeks[0].grammar.sayIt[0].tip = 'was is weak: /wəz/.';
  assert.equal(hasReadyWeekFailures(auditWeekContent(symbols)), true);
  const recorded = structuredClone(data);
  recorded.details.weeks[0].grammar.sayIt[0].audioUrl = '/audio/w1-1.mp3';
  assert.equal(auditWeekContent(recorded).pending.filter(({ section }) => section === 'grammar sayIt audio').length, 23);
});
