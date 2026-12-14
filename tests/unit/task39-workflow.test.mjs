import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import YAML from 'yaml';

const workflow = YAML.parse(readFileSync(new URL('../../.github/workflows/real-model-eval.yml', import.meta.url), 'utf8'));
const job = workflow.jobs['fixture-eval'];
const step = (name) => job.steps.find((item) => item.name === name);

test('task 39 keys come from repository secrets only, and a missing key is named, not fatal', () => {
  const cross = step('Run cross-provider correction evaluation (task 39)');
  assert.ok(cross, 'cross-provider step exists');
  const env = cross.env;
  assert.match(env.GROQ_API_KEY, /secrets\.GROQ_API_KEY/);
  assert.match(env.GEMINI_API_KEY, /secrets\.GEMINI_API_KEY/);
  assert.match(env.ANTHROPIC_API_KEY, /secrets\.ANTHROPIC_API_KEY/);
  assert.match(env.OPENAI_API_KEY, /secrets\.OPENAI_API_KEY/);
  assert.equal(env.VERCEL_TOKEN, undefined, 'no deployment credential is used');
  // The workflow source itself never carries a key value.
  const source = readFileSync(new URL('../../.github/workflows/real-model-eval.yml', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /AIza[0-9A-Za-z_-]{20,}/);
  assert.doesNotMatch(source, /sk-[A-Za-z0-9]{20,}/);
  assert.match(cross.run, /missing/);
});

test('the providers input and label select the cross-provider run; empty input keeps the old eval', () => {
  assert.equal(workflow.on.workflow_dispatch.inputs.providers.type, 'string');
  assert.equal(workflow.on.workflow_dispatch.inputs.verifier_swap.type, 'boolean');
  const condition = job.if;
  assert.match(condition, /cross-provider-eval/);
  const groqOnly = job.steps.find((item) => item.name === 'Run fixture-only Groq evaluation');
  assert.match(groqOnly.if, /!inputs\.providers/);
  const cross = step('Run cross-provider correction evaluation (task 39)');
  assert.match(cross.if, /inputs\.providers/);
  assert.match(cross.env.PROVIDERS, /groq,gemini,anthropic,openai/);
});

test('the cross-provider run is fixture-only and has time for its sequential calls', () => {
  const cross = step('Run cross-provider correction evaluation (task 39)');
  assert.match(cross.run, /run-providers\.mjs/);
  assert.equal(job['timeout-minutes'], 300);
  assert.equal(job.steps.some((item) => item.uses?.startsWith('supabase/')), false);
});

test('the task-39 doc states the method, the F22 count and what is not verified', () => {
  const doc = readFileSync(new URL('../../docs/TASK39_PROVIDER_EVAL.md', import.meta.url), 'utf8');
  assert.match(doc, /same\*\* pipeline/);
  assert.match(doc, /twelve pairs, not thirteen/);
  // The doc must say where numbers can come from; a claim of "no run yet"
  // stopped being true once the repository secrets existed.
  assert.match(doc, /Numbers come only from Actions/);
  assert.match(doc, /review-worksheet\.md/);
  for (const key of ['GROQ_API_KEY', 'GEMINI_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY']) {
    assert.ok(doc.includes(key), key);
  }
  assert.match(doc, /fixture/i);
  assert.doesNotMatch(doc, /sk-[A-Za-z0-9]{20,}/);
});

test('a dispatched cross-provider run publishes its report on the named PR', () => {
  assert.equal(workflow.on.workflow_dispatch.inputs.pr_number.type, 'string');
  const post = workflow.jobs['fixture-eval'].steps.find((step) => step.name === 'Post fixture table to the PR');
  // Dispatch runs used to skip this entirely, which left the report only inside
  // an artifact the reviewer had to download by hand.
  assert.match(post.if, /inputs\.pr_number != ''/);
  assert.match(post.env.PR_NUMBER, /inputs\.pr_number \|\|/);
  const diagnostics = workflow.jobs['fixture-eval'].steps.find((step) => step.name === 'Post compressed fixture diagnostics for manual review');
  assert.match(diagnostics.if, /inputs\.pr_number != ''/);
});
