import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

test('AI logging timings report writes the job summary and notices', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'e2e-ai-timings-'));
  const file = path.join(dir, 'timings.jsonl');
  const summary = path.join(dir, 'summary.md');
  await writeFile(file, [
    JSON.stringify({ retry: 0, label: 'acquire isolated pooled test user', phase: 'start' }),
    JSON.stringify({ retry: 0, label: 'acquire isolated pooled test user', phase: 'finish', ms: 41 }),
    JSON.stringify({ retry: 0, label: 'writing route', phase: 'start' }),
    '',
  ].join('\n'));
  const result = spawnSync(process.execPath, ['scripts/report-e2e-ai-timings.mjs'], {
    env: { ...process.env, E2E_AI_LOG_TIMING_FILE: file, GITHUB_STEP_SUMMARY: summary },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  const markdown = await readFile(summary, 'utf8');
  assert.match(markdown, /## AI logging E2E stage timings/);
  assert.match(markdown, /Attempt 1: acquire isolated pooled test user: 41ms; writing route: interrupted/);
  assert.match(result.stdout, /::notice title=AI logging E2E timings::Attempt 1:/);
});

test('AI logging timings report records an empty run without failing', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'e2e-ai-timings-empty-'));
  const file = path.join(dir, 'timings.jsonl');
  const summary = path.join(dir, 'summary.md');
  await writeFile(file, '');
  const result = spawnSync(process.execPath, ['scripts/report-e2e-ai-timings.mjs'], {
    env: { ...process.env, E2E_AI_LOG_TIMING_FILE: file, GITHUB_STEP_SUMMARY: summary },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(await readFile(summary, 'utf8'), /No stages were recorded/);
});
