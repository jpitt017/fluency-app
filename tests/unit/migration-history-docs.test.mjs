import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

test('the 0061 timestamp correction is recorded as history, not as a change to make', () => {
  const history = read('docs/MIGRATION_HISTORY.md');
  assert.match(history, /## 0061 apply record \(2026-11-26\)/);
  assert.match(history, /timestamp version/);
  assert.match(history, /corrected by hand to `0061`/);
  assert.match(history, /0061_log_ai_request_hardening\.sql/);
  assert.match(history, /\| `0061` \| `log_ai_request_hardening` \| present \|/);
  assert.match(history, /No applied migration file was edited/);
  assert.match(history, /existing legacy timestamp rows.*left exactly as they were/);
  assert.match(history, /requires the owner's explicit approval/);
  // The prospective convention is not a licence to rewrite the old rows.
  assert.match(history, /do not edit, rename, replace, or normalize those rows/);
});

test('the pipeline documents the workflow that applies the file and its numeric version', () => {
  const pipeline = read('docs/CONTENT_PIPELINE.md');
  const section = pipeline.slice(
    pipeline.indexOf('### 3.1 Applying a migration to live with a numeric history row'),
    pipeline.indexOf('## 4. Author Weeks 1–4 detail and assessments'),
  );
  assert.ok(section.length > 500, 'the apply section exists');
  // Live migrations go through the workflow, never typed SQL.
  assert.match(section, /Live migrations go through the\s+manual `Apply reviewed migration` workflow, never typed SQL/);
  assert.match(section, /Do not use\s+`supabase db push`, the connector's `create_migration` or `execute_query`/);
  assert.match(section, /runs the \*\*reviewed migration file itself\*\* and inserts its numeric history row/);
  assert.match(section, /psql --single-transaction/);
  assert.match(section, /sslmode=verify-full/);
  assert.match(section, /Supabase root CA/);
  // Inputs, read-only precondition and the one-transaction apply.
  assert.match(section, /migration_path/);
  assert.match(section, /migration_sha256/);
  assert.match(section, /reviewed_commit/);
  assert.match(section, /APPLY REVIEWED MIGRATION/);
  assert.match(section, /read-only connection and precondition check/);
  assert.match(section, /Any mismatch stops the job before the apply step/);
  // Number/unique/frozen-file and rollout precautions stay.
  assert.match(section, /unique on `main`/);
  assert.match(section, /never edit an already-applied file/);
  assert.match(section, /pg_get_functiondef/);
  assert.match(section, /begin;` \/\s+`rollback;`/);
  assert.match(section, /needs the owner's explicit approval/);
});

test('the standing rules pin the approval requirement and the frozen-file rule', () => {
  const agents = read('AGENTS.md');
  assert.match(agents, /requires the owner's explicit approval first/);
  assert.match(agents, /Never edit an applied migration file/);
  assert.match(agents, /docs\/CONTENT_PIPELINE\.md.*§3\.1/);
  assert.match(agents, /docs\/MIGRATION_HISTORY\.md.*0061/);
  assert.match(agents, /leave existing history rows unchanged/);
});
