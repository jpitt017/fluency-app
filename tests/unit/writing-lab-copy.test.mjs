import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const lab = read('components/labs/WritingLab.tsx');
const view = read('components/labs/WritingFeedbackView.tsx');
const portfolio = read('src/app/portfolio/page.tsx');
const storage = read('lib/curriculum/work-storage.ts');

test('the old "A better way to say it" label is gone from the Lab and the portfolio', () => {
  assert.doesNotMatch(lab, /A better way to say it/);
  assert.doesNotMatch(portfolio, /A better way to say it/);
});

test('the feedback view shows Corrected, Make it B2 and Your text at B2', () => {
  assert.match(view, /aria-label="Corrected"/);
  assert.match(view, /aria-label="Make it B2"/);
  assert.match(view, /aria-label="Your text at B2"/);
  assert.match(view, /Cohesion/);
  assert.match(view, /Precise vocabulary/);
  assert.match(view, /Fix these first/);
  assert.match(view, /Your words:<\/strong> \{span\.before\}/);
  assert.match(view, /Better:<\/strong> \{span\.after\}/);
  assert.doesNotMatch(view, /Main points \(up to 3\)/);
});

test('the Lab keeps both drafts with Draft 1 / Draft 2 tabs and a skip control', () => {
  assert.match(lab, /role="tab"/);
  assert.match(lab, /\/api\/writing\/revision-skip/);
  assert.match(lab, /Skip the second draft/);
  assert.match(lab, /Counted as <strong>with help<\/strong>/);
  assert.match(lab, /How you did \(estimate\)/);
  assert.match(lab, /Done ✓ Both drafts are saved — see them in/);
  assert.match(lab, /href="\/portfolio"[^>]*>My work/);
  assert.match(lab, /Compare with the model: find 2 things it does that yours doesn&apos;t/);
  assert.match(lab, /NOTICING_OPTIONS/);
  assert.match(lab, /noticing\.length === 2/);
  assert.match(lab, /Self-check before Draft 2/);
  assert.match(lab, /writingSelfCheckCriteria/);
  assert.match(lab, /These reminders never block your submission/);
  assert.doesNotMatch(lab, /disabled=\{[^}]*selfChecked/);
});

test('the paragraph plan is shown once with frames and read-only grey examples', () => {
  assert.equal((lab.match(/aria-label="Plan your four paragraphs"/g) ?? []).length, 1);
  assert.match(lab, /data-testid="writing-frame-example"[^>]*text-stone-500/);
  assert.doesNotMatch(lab, /Paragraph prompts and starters/);
});

test('the Lab does not allow a second check of the same text', () => {
  assert.match(lab, /isRevisedText\(countedDrafts\[0\]\?\.text/);
});

test('a check that did not count can be retried: only counted checks close a step', () => {
  assert.match(lab, /function draftCounts\(result: WritingFeedbackResponse\): boolean \{\n  return result\.weekRecorded !== false && result\.saved !== false && !result\.savingFailed;/);
  assert.match(lab, /const countedDrafts = drafts\.filter\(\(draft\) => draftCounts\(draft\.result\)\);/);
  assert.match(lab, /const stage = revisionStage\(countedDrafts, Boolean\(skipped\)\);/);
});

test('the portfolio pairs Draft 1 with Draft 2 and labels the band as an estimate', () => {
  assert.match(portfolio, /groupWriting\(writing\)/);
  assert.match(portfolio, /data-testid="portfolio-writing-pair"/);
  // Task 37 · L4: the portfolio uses the same plain label as the lab.
  assert.match(portfolio, /How you did \(estimate\)/);
});

test('the saved writing carries revised_from so the pair can be shown', () => {
  assert.match(storage, /revised_from/);
  assert.match(storage, /revisedFrom/);
});
