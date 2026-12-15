import test from 'node:test';
import assert from 'node:assert/strict';
import { reportFromSaved } from '../../scripts/real-model-eval/report-from-results.mjs';

const saved = {
  runs: 3,
  providers: [{ id: 'groq', label: 'Groq gpt-oss-120b', model: 'openai/gpt-oss-120b' }, { id: 'gemini', label: 'Gemini', model: 'gemini-2.5-flash' }],
  skipped: [],
  results: [
    { id: 'F22', run: 1, provider: 'groq', complete: true, found: [{ wrong: 'is hold', found: true }, { wrong: 'was build', found: false }], weekFound: [], tipMatches: [], mustNotChangeChanges: [], protectedChanges: [], betterChanges: [{ before: 'is hold', after: 'is held' }], latencyMs: 12000, inputTokens: 4000, outputTokens: 500, estimatedUsd: 0.002 },
    { id: 'F22', run: 1, provider: 'gemini', complete: false, error: 'incomplete (status 429)' },
  ],
  ledgers: [],
};

test('an old results file rebuilds the report without inventing the new columns', () => {
  const { report, worksheet } = reportFromSaved(saved);
  assert.match(report.markdown, /cross-provider correction evaluation/);
  // Providers are listed from the saved file when it has no availability block.
  assert.match(report.markdown, /Groq gpt-oss-120b/);
  assert.match(report.markdown, /gemini-2\.5-flash/);
  // The incomplete gemini run is named, not averaged away or recommended.
  assert.match(report.markdown, /incomplete/);
  assert.match(report.markdown, /protection metadata missing in 1 run\(s\)/);
  assert.match(report.markdown, /protection metadata is missing on 1 complete run/);
  assert.doesNotMatch(report.markdown, /Recommendation:\*\* gemini/);
  assert.equal(worksheet.length, 1);
});

test('a newer results file keeps its availability and swap flag', () => {
  const { report } = reportFromSaved({ ...saved, availability: [{ id: 'groq', label: 'Groq', model: 'm1' }], verifierSwap: true });
  assert.match(report.markdown, /Groq/);
  assert.match(report.markdown, /verifier swap/i);
});

test('an empty file still produces a report instead of throwing', () => {
  const { report, worksheet } = reportFromSaved({});
  assert.match(report.markdown, /cross-provider correction evaluation/);
  assert.deepEqual(worksheet, []);
});
