import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  buildRouteTable,
  extractImportSpecifiers,
  extractRouteUrls,
  selectAffectedE2ESpecs,
} from '../../scripts/lib/affected-e2e-specs.mjs';

const walk = (dir) => readdirSync(dir).flatMap((entry) => {
  const full = path.join(dir, entry);
  return statSync(full).isDirectory() ? walk(full) : [full.split(path.sep).join('/')];
});

const specFiles = walk('tests/e2e').filter((file) => file.endsWith('.spec.mjs')).sort();
const appFiles = walk('src/app');
const options = {
  specFiles,
  appFiles,
  readFile: (file) => readFileSync(file, 'utf8'),
  fileExists: (file) => existsSync(file) && statSync(file).isFile(),
};

const select = (changedFiles) => selectAffectedE2ESpecs({ changedFiles, ...options });

test('extracts static and dynamic route URLs from specs and helpers', () => {
  const code = `
    await page.goto('/week/1#reading-practice');
    await page.goto(\`/week/\${week}?x=1\`);
    await request.post('/api/week/input');
    const external = 'https://example.test/not-a-route';
  `;
  assert.deepEqual(extractRouteUrls(code).sort(), ['/api/week/input', '/week/1', '/week/[^/]+'].sort());
  assert.deepEqual(extractImportSpecifiers(`import x from '@/lib/x.mjs'; import './y.css'; export { z } from '../z';`).sort(), ['../z', './y.css', '@/lib/x.mjs']);
});

test('the route table maps dynamic pages and their ancestor layouts', () => {
  const table = buildRouteTable(appFiles);
  const week = table.find((route) => route.routePath === '/week/[n]');
  assert.ok(week, 'week route exists');
  assert.ok(week.files.includes('src/app/week/[n]/page.tsx'));
  assert.ok(week.files.includes('src/app/layout.tsx'), 'root layout renders for every route');
  const api = table.find((route) => route.routePath === '/api/week/input');
  assert.ok(api?.files.includes('src/app/api/week/input/route.ts'));
  assert.ok(!api.files.includes('src/app/layout.tsx'), 'API routes do not render the root layout');
});

test('docs and unit-test-only changes run no browser specs', () => {
  const result = select(['docs/CI.md', 'README.md', 'tests/unit/example.test.mjs']);
  assert.equal(result.full, false);
  assert.deepEqual(result.specs, []);
});

test('a changed spec runs itself', () => {
  const result = select(['tests/e2e/review-daily-cap.spec.mjs']);
  assert.equal(result.full, false);
  assert.deepEqual(result.specs, ['tests/e2e/review-daily-cap.spec.mjs']);
});

test('shared migration, content and helper changes run the full suite', () => {
  for (const file of [
    'supabase-b1-b2/migrations/0082_example.sql',
    'supabase-b1-b2/content/curriculum/two-stage-syllabus.json',
    'tests/e2e/helpers/isolated-test.mjs',
    'package-lock.json',
    'public/sw.js',
  ]) {
    const result = select([file]);
    assert.equal(result.full, true, file);
    assert.equal(result.specs.length, specFiles.length, file);
  }
});

test('CI-only changes run no browser specs, but scripts imported by specs still select them', () => {
  for (const file of ['.github/workflows/ci.yml', 'scripts/ci-e2e-lock.mjs', 'scripts/cleanup-stale-e2e-users.mjs']) {
    const result = select([file]);
    assert.equal(result.full, false, file);
    assert.deepEqual(result.specs, [], file);
  }

  const helper = select(['scripts/lib/test-user.mjs']);
  assert.equal(helper.full, false);
  assert.ok(helper.specs.includes('tests/e2e/week-speaking-feedback.spec.mjs'));
  assert.ok(helper.specs.includes('tests/e2e/retryable-data-deletion.spec.mjs'));
});

test('a route change selects the specs that visit that route', () => {
  const result = select(['src/app/review/page.tsx']);
  assert.equal(result.full, false);
  assert.ok(result.specs.includes('tests/e2e/review-daily-cap.spec.mjs'));
  assert.ok(result.specs.includes('tests/e2e/week-practice-finish.spec.mjs'));
  assert.ok(!result.specs.includes('tests/e2e/placement.spec.mjs'));
});

test('home, Week 1 and the verifier audit helper select the schema-regression spec only', () => {
  for (const file of [
    'src/app/page.tsx',
    'src/app/week/[n]/page.tsx',
    'tests/e2e/verify-app-schema-rpc-audit.cjs',
  ]) {
    const result = select([file]);
    assert.equal(result.full, false, file);
    assert.ok(result.specs.includes('tests/e2e/verify-app-schema-pages.spec.mjs'), file);
  }
});

test('a component change selects only the specs whose routes render it', () => {
  const result = select(['components/b1b2/ErrorReviewStudio.tsx']);
  assert.equal(result.full, false);
  assert.ok(result.specs.includes('tests/e2e/review-daily-cap.spec.mjs'));
  assert.ok(!result.specs.includes('tests/e2e/placement.spec.mjs'));
});

test('a changed file outside every E2E graph fails safe to the full suite', () => {
  const result = select(['src/app/api/stripe/webhook/route.ts']);
  assert.equal(result.full, true);
  assert.match(result.reason, /not in any E2E dependency graph/);  
});
test('non-PR events select the full suite and PRs with no diff select nothing', async () => {
  const { selectE2EScope } = await import('../../scripts/select-e2e-specs.mjs');
  const full = selectE2EScope({ env: { E2E_EVENT_NAME: 'push' }, cwd: process.cwd() });
  assert.equal(full.full, true);
  assert.equal(full.count, specFiles.length);
  assert.equal(full.runAiLogging, true);
  assert.equal(full.runDeletionFence, true);

  const empty = selectE2EScope({
    env: { E2E_EVENT_NAME: 'pull_request', E2E_BASE_SHA: 'HEAD', E2E_HEAD_SHA: 'HEAD' },
    cwd: process.cwd(),
  });
  assert.equal(empty.full, false);
  assert.deepEqual(empty.specs, []);
  assert.equal(empty.runAiLogging, false);
  assert.equal(empty.runDeletionFence, false);
});

test('the deletion fence is selected for deletion-related changes and omitted for unrelated ones', async () => {
  const { deletionFenceRelevant } = await import('../../scripts/lib/affected-e2e-specs.mjs');
  assert.equal(deletionFenceRelevant(['lib/b1b2/retryable-data-deletion.mjs']), true);
  assert.equal(deletionFenceRelevant(['lib/b1b2/delete-user-storage.mjs']), true);
  assert.equal(deletionFenceRelevant(['src/app/api/account/delete-data/route.ts']), true);
  assert.equal(deletionFenceRelevant(['components/b1b2/ListeningSupport.tsx']), false);
});

test('pilot-journey.spec.mjs runs on every PR touching any learner page or key learner component, and nightly on main', async () => {
  const pilotSpec = 'tests/e2e/pilot-journey.spec.mjs';
  assert.ok(specFiles.includes(pilotSpec), 'pilot-journey.spec.mjs exists');

  const fileCache = new Map();
  const existsCache = new Map();
  const selectPilotOnly = (changedFiles) => selectAffectedE2ESpecs({
    changedFiles,
    specFiles: [pilotSpec],
    appFiles,
    readFile: (file) => {
      if (!fileCache.has(file)) fileCache.set(file, readFileSync(file, 'utf8'));
      return fileCache.get(file);
    },
    fileExists: (file) => {
      if (!existsCache.has(file)) existsCache.set(file, existsSync(file) && statSync(file).isFile());
      return existsCache.get(file);
    },
  });

  const learnerPages = [
    'src/app/page.tsx',
    'src/app/login/page.tsx',
    'src/app/onboarding/placement/page.tsx',
    'src/app/dashboard/page.tsx',
    'src/app/week/[n]/page.tsx',
    'src/app/week/[n]/[task]/page.tsx',
    'src/app/review/page.tsx',
    'src/app/labs/page.tsx', 'src/app/labs/[tool]/page.tsx',
    'src/app/portfolio/page.tsx',
    'src/app/privacy/page.tsx',
    'src/app/terms/page.tsx',
    'src/app/offline/page.tsx',
    'src/app/pricing/page.tsx',
  ];
  for (const pageFile of learnerPages) {
    const result = selectPilotOnly([pageFile]);
    assert.equal(result.full, false, `${pageFile} should match ${pilotSpec} directly, not via full-suite fallback`);
    assert.deepEqual(result.specs, [pilotSpec], `${pageFile} must select ${pilotSpec}`);
  }

  const learnerComponents = [
    'components/b1b2/IssueReporter.tsx',
    'components/b1b2/GrammarPractice.tsx',
    'components/b1b2/VocabularyPractice.tsx',
    'components/b1b2/WeekInputTask.tsx',
    'components/b1b2/WeekSpeakingParts.tsx',
    'components/b1b2/ParticipleSession.tsx',
    'components/b1b2/FixMistakesPanel.tsx',
    'components/b1b2/ErrorReviewStudio.tsx',
    'components/b1b2/PlacementQuizClient.tsx',
    'components/labs/WritingLab.tsx',
    'components/labs/ConversationalSpeakingLab.tsx',
  ];
  for (const componentFile of learnerComponents) {
    const result = selectPilotOnly([componentFile]);
    assert.equal(result.full, false, `${componentFile} should match ${pilotSpec} directly, not via full-suite fallback`);
    assert.deepEqual(result.specs, [pilotSpec], `${componentFile} must select ${pilotSpec}`);
  }

  const { selectE2EScope } = await import('../../scripts/select-e2e-specs.mjs');
  const nightly = selectE2EScope({ env: { E2E_EVENT_NAME: 'schedule' }, cwd: process.cwd() });
  assert.equal(nightly.full, true);
  assert.ok(nightly.specs.includes(pilotSpec));

  const ciWorkflow = readFileSync('.github/workflows/ci.yml', 'utf8');
  assert.match(ciWorkflow, /^\s*schedule:\s*$/m, 'ci.yml keeps a nightly schedule trigger');
  assert.match(ciWorkflow, /cron:\s*['"]0 3 \* \* \*['"]/, 'ci.yml runs nightly cron on main');
});
