#!/usr/bin/env node
// Task 45: decide which heavy CI jobs a run needs, from the files it changes.
//
// Used twice in ci.yml, with the same inputs:
//   - the `changes` job, whose outputs gate playwright-e2e and isolated-deletion;
//   - the required `rls-isolation` gate, which re-runs this when playwright-e2e
//     was skipped, so a skip only passes when the skip was legitimate. If the
//     `changes` job crashes, playwright-e2e is skipped, the re-check here says
//     E2E was needed, and the gate fails closed.
//
// Fail-safe rules: any doubt runs everything. Only pull_request events are
// ever filtered: push (main), schedule and workflow_dispatch always run every
// job. A PR whose diff cannot be computed, or is empty, runs everything. A
// file that matches none of the rules below runs everything.
//
// Outputs (GITHUB_OUTPUT and stdout):
//   e2e=true|false   playwright-e2e (browser suite + RLS/Storage fixtures)
//   db=true|false    isolated-deletion (migration replay + deletion proofs)
//   draft=true|false
//   reason=<one line>
//
// `node .github/scripts/ci-changes.mjs --self-test` checks the rules.

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Files that can change the migration replay, the deletion proofs or the
// RLS/Storage fixtures. Each of these runs BOTH heavy jobs (the RLS fixtures
// live in playwright-e2e).
const DB_PATTERNS = [
  /^supabase(?:-[^/]+)?\/migrations\//, // supabase-b1-b2/migrations/**, supabase/migrations/**
  /^supabase(?:-[^/]+)?\/scripts\//,
  /^supabase\//, // a future plain supabase/ folder (config.toml, seed.sql, ...)
  /\.sql$/i,
  /^tests\/database\//,
  /^tests\/deletion-contract\//,
  /^tests\/migration-compatibility\.json$/,
  /^scripts\/test-rls\.mjs$/,
  /^scripts\/prepare-[^/]*-rollout\.mjs$/,
  /^scripts\/check-migration-compatibility\.mjs$/,
  /^lib\/b1b2\/recording-key\.mjs$/,
  /(?:^|[/_.-])rls(?:[/_.-]|$)/i, // RLS helpers anywhere (whole word: not "controls")
  /(?:^|\/)[^/]*(?:deletion|delete|migration)[^/]*$/i, // deletion/migration helpers anywhere
  /^package(?:-lock)?\.json$/, // pg, typescript and the rest of the toolchain
  /^\.github\/workflows\/ci\.yml$/,
  /^\.github\/workflows\/apply-live-migration\.yml$/,
  /^\.github\/scripts\/(?:ci-changes|apply-live-migration)\.mjs$/,
];

// Files that cannot change what playwright-e2e or isolated-deletion test.
// build-and-offline-evals still runs on every PR and push, so docs (some unit
// tests read docs/rollouts), unit tests and eval fixtures are still checked.
// Curriculum content, item banks and prompts are deliberately NOT here: they
// are app input, so they run E2E.
const NEUTRAL_PATTERNS = [
  /\.md$/i,
  /^docs\//,
  /^tests\/unit\//,
  // Eval fixtures (offline evals and the label-only real-model eval). The E2E
  // fixtures (placement-questions-v2.json, audio/) are not in this list.
  /^tests\/fixtures\/(?:speaking|writing|transcription)\//,
  /^tests\/fixtures\/(?:writing-feedback-[^/]+|ai-review-card-eval)\.json$/,
  /^scripts\/real-model-eval\//,
  /^scripts\/transcription-eval\//,
  /^\.github\/workflows\/(?:real-model-eval|real-model-compare|course-audio|cleanup-review-cards|remove-approved-review-cards)\.yml$/,
  /^\.gitignore$/,
  /^LICENSE(?:\.[a-z]+)?$/i,
];

// Files that are app, UI, route, lib, curriculum, prompt or E2E inputs: they run
// playwright-e2e (and with it the RLS/Storage fixtures), but cannot change the
// migration replay. Curriculum JSON, item banks and prompts are here, not in
// NEUTRAL_PATTERNS.
const APP_PATTERNS = [
  /^src\//,
  /^components\//,
  /^lib\//,
  /^utils\//,
  /^public\//,
  /^supabase-b1-b2\/content\//,
  /^tests\/(?:e2e|fixtures|helpers|screens|rollout|production)\//,
  /^scripts\//,
  /^\.github\/scripts\/report-e2e-[^/]+\.mjs$/,
  /^(?:next\.config\.ts|next-env\.d\.ts|tsconfig\.json|eslint\.config\.mjs|postcss\.config\.mjs|vercel\.json)$/,
  /^playwright[^/]*\.config\.mjs$/,
];

// A change to CI itself is validated in full even on a draft PR: otherwise a
// broken heavy job would only show up after "Ready for review".
const CI_SELF_PATTERNS = [/^\.github\/workflows\/ci\.yml$/, /^\.github\/scripts\/ci-changes\.mjs$/];

export function classifyFiles(files) {
  let e2e = false;
  let db = false;
  let ciSelf = false;
  const reasons = { db: [], e2e: [] };
  for (const file of files) {
    if (CI_SELF_PATTERNS.some((re) => re.test(file))) ciSelf = true;
    if (DB_PATTERNS.some((re) => re.test(file))) {
      db = true;
      e2e = true;
      reasons.db.push(file);
      continue;
    }
    if (NEUTRAL_PATTERNS.some((re) => re.test(file))) continue;
    e2e = true;
    reasons.e2e.push(file);
    if (!APP_PATTERNS.some((re) => re.test(file))) {
      // Unknown path: not sure what it can affect, so run everything.
      db = true;
      reasons.db.push(`${file} (unrecognised path)`);
    }
  }
  return { e2e, db, ciSelf, reasons };
}

export function decide({ event, draft, files, diffError }) {
  if (event !== 'pull_request') {
    return { e2e: true, db: true, draft: false, reason: `${event || 'unknown event'} runs every job (only pull requests are filtered)` };
  }
  if (diffError) return { e2e: true, db: true, draft: Boolean(draft), reason: `diff unavailable (${diffError}); running every job` };
  if (!files || files.length === 0) return { e2e: true, db: true, draft: Boolean(draft), reason: 'empty diff; running every job' };

  const c = classifyFiles(files);
  const sample = (list) => list.slice(0, 3).join(', ') + (list.length > 3 ? ` (+${list.length - 3} more)` : '');
  if (draft && !c.ciSelf) {
    return { e2e: false, db: false, draft: true, reason: 'draft PR: E2E, RLS and migration/deletion run when it is marked ready for review' };
  }
  const why = [];
  if (c.db) why.push(`database/RLS files: ${sample(c.reasons.db)}`);
  if (c.e2e && c.reasons.e2e.length) why.push(`app/test files: ${sample(c.reasons.e2e)}`);
  if (!c.e2e && !c.db) why.push(`only docs, unit tests or eval fixtures changed (${files.length} file(s))`);
  if (draft && c.ciSelf) why.push('draft PR, but CI itself changed, so it is validated in full');
  return { e2e: c.e2e, db: c.db, draft: Boolean(draft), reason: why.join('; ') };
}

function changedFiles({ base, head }) {
  if (!base || /^0+$/.test(base) || !head) throw new Error('no base commit for this pull request');
  // The merge-base diff: only what the PR itself changes.
  const out = execFileSync('git', ['diff', '--name-only', '--no-renames', `${base}...${head}`], { encoding: 'utf8' });
  return out.split('\n').map((l) => l.trim()).filter(Boolean);
}

function selfTest() {
  const pr = (files, draft = false) => decide({ event: 'pull_request', draft, files });
  const cases = [
    ['docs only', pr(['docs/CI.md', 'README.md']), { e2e: false, db: false }],
    ['eval fixture text only', pr(['tests/fixtures/writing/task44.mjs', 'tests/fixtures/writing-feedback-eval.json']), { e2e: false, db: false }],
    ['unit test only', pr(['tests/unit/task44-guards.test.mjs']), { e2e: false, db: false }],
    ['curriculum JSON is not docs', pr(['supabase-b1-b2/content/curriculum/weeks-01-04-details.json']), { e2e: true, db: false }],
    ['item bank is not docs', pr(['supabase-b1-b2/content/curriculum/vocabulary-exercises-weeks-01-04-v2.json']), { e2e: true, db: false }],
    ['curriculum lib', pr(['lib/curriculum/details.ts']), { e2e: true, db: false }],
    ['prompt code', pr(['lib/b1b2/prompts/writing.mjs']), { e2e: true, db: false }],
    ['UI', pr(['components/b1b2/WeekPage.tsx']), { e2e: true, db: false }],
    ['route', pr(['src/app/api/week/route.ts']), { e2e: true, db: false }],
    ['e2e spec', pr(['tests/e2e/placement.spec.mjs']), { e2e: true, db: false }],
    ['e2e fixture', pr(['tests/fixtures/placement-questions-v2.json']), { e2e: true, db: false }],
    ['migration', pr(['supabase-b1-b2/migrations/0108_x.sql']), { e2e: true, db: true }],
    ['database test', pr(['tests/database/delete-learning-data.sql']), { e2e: true, db: true }],
    ['rls script', pr(['scripts/test-rls.mjs']), { e2e: true, db: true }],
    ['deletion lib', pr(['lib/b1b2/retryable-data-deletion.mjs']), { e2e: true, db: true }],
    ['lockfile', pr(['package-lock.json']), { e2e: true, db: true }],
    ['unknown file runs everything', pr(['some/new/thing.xyz']), { e2e: true, db: true }],
    ['draft skips heavy jobs', pr(['src/app/page.tsx', 'supabase-b1-b2/migrations/0108_x.sql'], true), { e2e: false, db: false }],
    ['draft that changes CI runs in full', pr(['.github/workflows/ci.yml'], true), { e2e: true, db: true }],
    ['empty diff runs everything', pr([]), { e2e: true, db: true }],
    ['diff error runs everything', decide({ event: 'pull_request', diffError: 'x', files: [] }), { e2e: true, db: true }],
    ['schedule runs everything', decide({ event: 'schedule', files: [] }), { e2e: true, db: true }],
    ['dispatch runs everything', decide({ event: 'workflow_dispatch', files: [] }), { e2e: true, db: true }],
    ['main push docs only still runs everything', decide({ event: 'push', files: ['docs/x.md'] }), { e2e: true, db: true }],
    ['main push app runs everything', decide({ event: 'push', files: ['src/app/page.tsx'] }), { e2e: true, db: true }],
  ];
  let failed = 0;
  for (const [name, got, want] of cases) {
    const ok = got.e2e === want.e2e && got.db === want.db;
    if (!ok) failed += 1;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: e2e=${got.e2e} db=${got.db}${ok ? '' : ` (want e2e=${want.e2e} db=${want.db})`}`);
  }
  if (failed) {
    console.error(`::error title=ci-changes self-test::${failed} case(s) failed`);
    process.exit(1);
  }
}

function main() {
  if (process.argv.includes('--self-test')) return selfTest();
  const event = process.env.CI_EVENT_NAME;
  const draft = process.env.CI_PR_DRAFT === 'true';
  let files = [];
  let diffError = '';
  if (event === 'pull_request') {
    try {
      files = changedFiles({ base: process.env.CI_BASE_SHA, head: process.env.CI_HEAD_SHA });
    } catch (error) {
      diffError = (error instanceof Error ? error.message : String(error)).split('\n')[0].slice(0, 200);
    }
  }
  const result = decide({ event, draft, files, diffError });
  const lines = [`e2e=${result.e2e}`, `db=${result.db}`, `draft=${result.draft}`, `reason=${result.reason.replace(/[\r\n]/g, ' ')}`];
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### CI scope\n\n- Playwright E2E + RLS: **${result.e2e ? 'run' : 'skip'}**\n- Migration/deletion replay: **${result.db ? 'run' : 'skip'}**\n- Why: ${result.reason}\n- Changed files: ${files.length}\n`);
  }
  for (const line of lines) console.log(line);
  for (const file of files.slice(0, 200)) console.log(`  changed: ${file}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
