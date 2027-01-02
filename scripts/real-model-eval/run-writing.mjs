#!/usr/bin/env node
/**
 * Task 44: the writing evaluation. Synthetic fixtures only: no Supabase, no
 * cache, no learner text. It runs the learner route's own proposal and
 * verification code, so what it measures is what a learner gets.
 *
 * WRITING_RUNS (default 1) · WRITING_FIXTURES (comma list; empty = all)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import Groq from 'groq-sdk';
import { TASK44_FIXTURES } from '../../tests/fixtures/writing/task44.mjs';
import { LENGTH_CAP_FIXTURES } from '../../tests/fixtures/writing/length-cap.mjs';
import { proposeWritingFeedback } from '../../lib/b1b2/writing-evaluation.ts';
import { verifiedWritingFeedback } from '../../lib/b1b2/verify-writing-feedback.ts';
import { writingTargetLevelForWeek } from '../../lib/b1b2/feedback-schema.ts';
import { findWeekGrammarCandidates } from '../../lib/b1b2/week-grammar-candidates.mjs';
import { draftProgress } from '../../lib/b1b2/writing-edits.mjs';
import { weekGrammarBrief } from '../../lib/curriculum/week-grammar.mjs';
import { writingLabWordRange } from '../../lib/curriculum/writing-lab-tasks.mjs';
import details from '../../supabase-b1-b2/content/curriculum/weeks-01-04-details.json' with { type: 'json' };
import bank from '../../supabase-b1-b2/content/curriculum/writing-lab-bank-draft.json' with { type: 'json' };
import { pacedCompletion } from './rate-limit.mjs';
import { scoreWriting, writingTables } from './writing-score.mjs';

if (!process.env.GROQ_API_KEY) throw new Error('GROQ_API_KEY is required');
const sdk = new Groq({ apiKey: process.env.GROQ_API_KEY, maxRetries: 0 });
const pacing = pacedCompletion((params) => sdk.chat.completions.create(params));
const client = { chat: { completions: { create: pacing.call } } };
const runs = Math.min(5, Math.max(1, Number(process.env.WRITING_RUNS) || 1));
const wanted = String(process.env.WRITING_FIXTURES ?? '').split(',').map((id) => id.trim()).filter(Boolean);
const fixtures = [...TASK44_FIXTURES, ...LENGTH_CAP_FIXTURES].filter((fixture) => !wanted.length || wanted.includes(fixture.id));
const out = 'real-model-eval-results';
mkdirSync(out, { recursive: true });
const labTasks = bank.tasks ?? Object.values(bank).flat();

async function evaluate(fixture) {
  const lab = labTasks.find((task) => task.id === fixture.task);
  const weekly = fixture.task ? null : details.weeks.find((week) => week.number === fixture.week)?.writing;
  const wordRange = fixture.wordRange ?? writingLabWordRange(fixture.task);
  const targetLevel = writingTargetLevelForWeek(fixture.week);
  const grammarBrief = weekGrammarBrief(fixture.week);
  const grammarCandidates = findWeekGrammarCandidates(fixture.text, fixture.week, grammarBrief?.structures);
  const grammar = weekly?.grammar ?? (lab?.grammar ?? []).join('; ');
  const prompt = lab?.prompt ?? weekly.prompt;
  const options = {
    weekNumber: fixture.week, wordRange, minWords: weekly ? wordRange?.[0] : undefined, targetGrammar: grammar, targetLevel, prompt,
    weekGrammarCandidates: grammarCandidates.map((item) => item.span),
    targetLinkers: weekly?.linkers, targetWords: weekly?.featuredWords ?? fixture.keywords,
  };
  const proposed = await proposeWritingFeedback(client, {
    text: fixture.text, prompt, targetKeywords: fixture.keywords, targetLevel, wordRange, grammarBrief, grammarCandidates,
    weekGoals: weekly ? { weekNumber: fixture.week, readerAndPurpose: weekly.readerAndPurpose, requiredPoints: weekly.requiredPoints, linkers: weekly.linkers, grammar: weekly.grammar, featuredWords: weekly.featuredWords, paragraphPlan: weekly.paragraphPlan, usefulLanguage: weekly.usefulLanguage } : { weekNumber: fixture.week, grammar },
  });
  const { validated, verification, trace } = await verifiedWritingFeedback(client, proposed.raw, fixture.text, options, { proposalsComplete: !proposed.fallbackUsed && !proposed.incomplete });
  return { ...scoreWriting(fixture, validated), incomplete: proposed.incomplete, fallbackUsed: proposed.fallbackUsed,
    proposed: proposed.raw.corrections, decisions: verification.decisions ?? [], verifierFailed: Boolean(verification.failed), trace,
    selfProgress: draftProgress(fixture.text, validated.corrected, validated.allCorrections) };
}

const results = [];
for (let run = 1; run <= runs; run += 1) {
  for (const fixture of fixtures) {
    const started = performance.now();
    let result;
    // A network failure is repeated once and reported; a poor result never is.
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try { result = await evaluate(fixture); break; } catch (error) {
        result = { id: fixture.id, error: String(error?.status ?? error?.name ?? 'error') };
      }
    }
    results.push({ run, ms: Math.round(performance.now() - started), ...result });
    writeFileSync(`${out}/results.partial.json`, JSON.stringify(results));
    console.log(`run ${run} ${fixture.id}: ${result.error ?? `${result.found}/${result.total}`}`);
  }
}
const markdown = writingTables(results, runs);
writeFileSync(`${out}/writing.json`, JSON.stringify(results, null, 1));
writeFileSync(`${out}/writing.md`, markdown);
console.log(markdown);
// The whole report also goes to the log, so it can be read without a download.
console.log('WRITING_RESULTS_JSON');
for (const item of results) console.log(JSON.stringify(item));
if (results.some((item) => item.error)) process.exitCode = 1;
