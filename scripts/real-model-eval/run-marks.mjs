#!/usr/bin/env node
/** Started by hand from "Real-model fixture evaluation" with `marks` ticked. */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import Groq from 'groq-sdk';
import { STOP_MESSAGES } from './budget.mjs';
import { runMarks } from './marks.mjs';

if (process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch') throw new Error('This test runs only from the GitHub workflow.');
if (!process.env.GROQ_API_KEY) throw new Error('GROQ_API_KEY is required');
const sdk = new Groq({ apiKey: process.env.GROQ_API_KEY, maxRetries: 0 });
const out = 'real-model-eval-results';
mkdirSync(out, { recursive: true });

const save = (results) => writeFileSync(`${out}/marks.json`, JSON.stringify(results, null, 1));
const { report, passed, ...results } = await runMarks({ create: (params) => sdk.chat.completions.create(params), runs: process.env.MARKS_RUNS === '3' ? 3 : 1, log: console.log, save });
save({ passed, ...results });
writeFileSync(`${out}/marks.md`, report);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report, 'utf8');
console.log(report);
if (results.budget.stopped) console.log(`::error::${STOP_MESSAGES[results.budget.stopped]}`);
if (!passed) process.exitCode = 1;
