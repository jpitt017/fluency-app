#!/usr/bin/env node
/** Task 50: started by hand from "Real-model fixture evaluation" with `task50` ticked. */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import Groq from 'groq-sdk';
import { STOP_MESSAGES } from './budget.mjs';
import { runTask50 } from './task50.mjs';

if (process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch') throw new Error('This test runs only from the GitHub workflow.');
if (!process.env.GROQ_API_KEY) throw new Error('GROQ_API_KEY is required');
const sdk = new Groq({ apiKey: process.env.GROQ_API_KEY, maxRetries: 0 });
const out = 'real-model-eval-results';
mkdirSync(out, { recursive: true });

const { report, complete, ...results } = await runTask50({
  create: (params) => sdk.chat.completions.create(params), log: console.log,
  // Written after every answer, so a stopped or timed-out run keeps its results.
  save: (partial) => writeFileSync(`${out}/task50.json`, JSON.stringify(partial, null, 1)),
});
writeFileSync(`${out}/task50.json`, JSON.stringify(results, null, 1));
writeFileSync(`${out}/task50.md`, report);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report, 'utf8');
console.log(report);
if (results.budget.stopped) console.log(`::error::${STOP_MESSAGES[results.budget.stopped]}`);
if (!complete) process.exitCode = 1;
