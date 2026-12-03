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
