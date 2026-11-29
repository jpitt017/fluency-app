import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import YAML from 'yaml';

const preload = resolve('tests/e2e/helpers/mock-ai-provider.cjs');
const reporter = resolve('.github/scripts/report-e2e-ai-audit.mjs');

function runNode(args, audit, overrides = {}) {
  return spawnSync(process.execPath, args, {
    env: {
      ...process.env,
      NODE_OPTIONS: '',
      GROQ_BASE_URL: 'http://127.0.0.1:1',
      GROQ_API_KEY: 'e2e-mock-only',
      E2E_AI_MOCK_AUDIT_FILE: audit,
      MOCK_PRELOAD: preload,
      ...overrides,
    },
    encoding: 'utf8',
    timeout: 15_000,
  });
}

test('bootstrap E2E CI preloads the offline AI guard, uses no real key and checks the audit', () => {
  const workflow = YAML.parse(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const steps = workflow.jobs['playwright-e2e'].steps;
  const browser = steps.find((step) => step.name === 'Run Playwright E2E tests');
  assert.ok(browser);
  assert.equal(browser.env.GROQ_API_KEY, '');
  assert.equal(browser.env.GROQ_BASE_URL, 'http://127.0.0.1:1');
  assert.match(browser.env.NODE_OPTIONS, /--require=.*mock-ai-provider\.cjs/);
  assert.ok(browser.env.E2E_AI_MOCK_AUDIT_FILE);
  const priorSteps = steps.slice(0, steps.indexOf(browser) + 1);
  assert.ok(priorSteps.some((step) => step.env?.E2E_AI_MOCK_AUDIT_FILE === browser.env.E2E_AI_MOCK_AUDIT_FILE
    && /: > "\$E2E_AI_MOCK_AUDIT_FILE"/.test(step.run ?? '')), 'initialize the AI audit before browser processes start');
  const audit = steps.find((step) => step.name === 'Verify no browser requests reached the live Supabase project');
  assert.match(audit.if, /always\(\)/);
  assert.equal(audit.env.E2E_AI_MOCK_AUDIT_FILE, browser.env.E2E_AI_MOCK_AUDIT_FILE);
  assert.match(audit.run, /report-e2e-ai-audit\.mjs/);
  const browserGuard = readFileSync('tests/e2e/helpers/isolated-test.mjs', 'utf8');
  for (const host of ['groq.com', 'openai.com', 'anthropic.com']) assert.ok(browserGuard.includes(host));
});

test('the Groq SDK gets a synthetic response and known live hosts are blocked without any real network', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bootstrap-e2e-ai-'));
  const audit = join(dir, 'audit.txt');
  try {
    const code = `
      import assert from 'node:assert/strict';
      import { createRequire } from 'node:module';
      globalThis.fetch = async () => { throw new Error('unexpected network'); };
      createRequire(import.meta.url)(process.env.MOCK_PRELOAD);
      const { default: Groq } = await import('groq-sdk');
      const client = new Groq({ apiKey: process.env.GROQ_API_KEY, maxRetries: 0 });
      await assert.rejects(client.chat.completions.create({ model: 'fake', messages: [] }),
        (error) => error.status === 401 && /Synthetic E2E provider failure/.test(error.message));
      for (const host of ['api.groq.com', 'api.openai.com', 'api.anthropic.com']) {
        await assert.rejects(fetch('https://' + host + '/synthetic'), /blocked during E2E/);
      }
      await assert.rejects(fetch('https://not-an-ai-host.invalid/'), /unexpected network/);
    `;
    const result = runNode(['--input-type=module', '--eval', code], audit);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.deepEqual(readFileSync(audit, 'utf8').trim().split('\n'), ['mock', 'blocked', 'blocked', 'blocked']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the preload rejects an unapproved key, non-loopback provider URL and a missing audit', () => {
  const audit = join(tmpdir(), 'unused-bootstrap-ai-audit');
  for (const [overrides, message] of [
    [{ GROQ_API_KEY: 'not-an-e2e-mock-key' }, /real AI provider key/],
    [{ GROQ_BASE_URL: 'https://api.groq.com' }, /loopback-only URL/],
    [{ E2E_AI_MOCK_AUDIT_FILE: '' }, /audit file/],
  ]) {
    const result = runNode(['--require', preload, '--eval', ''], audit, overrides);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, message);
  }
});

test('the audit reporter refuses blocked or unexpected provider events', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bootstrap-e2e-audit-'));
  const audit = join(dir, 'audit.txt');
  const report = (args = []) => runNode([reporter, ...args], audit);
  try {
    writeFileSync(audit, '');
    assert.equal(report().status, 0);
    assert.notEqual(report(['--require-mock']).status, 0);
    writeFileSync(audit, 'mock\n');
    assert.equal(report(['--require-mock']).status, 0);
    writeFileSync(audit, 'mock\nblocked\n');
    assert.notEqual(report().status, 0);
    writeFileSync(audit, 'unexpected\n');
    assert.notEqual(report().status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
