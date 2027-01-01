import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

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

test('the Before Weeks 5+ list names every week_number 1–4 constraint and RPC guard', () => {
  const doc = read('docs/BEFORE_WEEKS_5_PLUS.md');
  const migrationsDir = new URL('../../supabase-b1-b2/migrations/', import.meta.url);
  const files = readdirSync(migrationsDir).filter((name) => name.endsWith('.sql')).sort();
  const capped = [];
  for (const file of files) {
    const sql = readFileSync(new URL(file, migrationsDir), 'utf8');
    let table = null;
    for (const line of sql.split('\n')) {
      const created = /create table (?:if not exists )?public\.([a-z_]+)/i.exec(line);
      if (created) table = created[1];
      // The column definition only: the RPC guards say `p_week_number not
      // between 1 and 4` and are checked separately below.
      if (!/^\s*week_number\s+smallint\b[^\n]*check\s*\(\s*week_number between 1 and 4/i.test(line)) continue;
      // A new capped table must be added to the doc, not only to the migration.
      assert.ok(table, `${file}: a week_number cap with no create table in the file`);
      capped.push(table);
    }
  }
  // The nine tables the live database had on 2026-12-06; a tenth fails here
  // until the doc (and this list) is updated.
  assert.deepEqual([...new Set(capped)].sort(), [
    'week_grammar_attempts',
    'week_input_answers',
    'week_sentence_practice',
    'week_skill_completions',
    'week_speaking_attempts',
    'week_speaking_checks',
    'week_speaking_flows',
    'week_speaking_takes',
    'week_vocabulary_attempts',
  ]);
  for (const table of new Set(capped)) {
    assert.ok(doc.includes(`\`${table}\``), `${table} is missing from docs/BEFORE_WEEKS_5_PLUS.md`);
  }
  // 0112 widens every one of them, and the document says so.
  const widen = read('supabase-b1-b2/migrations/0112_week_limits_1_32.sql');
  for (const table of new Set(capped)) assert.ok(widen.includes(`'${table}'`), `0112 does not widen ${table}`);
  assert.match(doc, /Migration 0112 changes all twelve database sites/);
  // The two security-definer guards carry the same cap and must be named too.
  assert.ok(doc.includes('claim_week_sentence_check'));
  assert.ok(doc.includes('reserve_week_speaking_take'));
  // The third database site is a trigger on storage.objects, not an RPC: a
  // pg_proc-shaped audit misses it, and so did this file until 2026-12-07.
  assert.ok(doc.includes('guard_week_speaking_storage_object'));
  // Anything that hard-codes the pilot weeks into a speaking key pattern must
  // be listed, so a second such pattern cannot appear unmentioned.
  for (const file of files) {
    const sql = readFileSync(new URL(file, migrationsDir), 'utf8');
    // Name the function the pattern sits in, not the file's first function.
    let from = 0;
    for (let at = sql.indexOf('week-speaking/[1-4]'); at !== -1; at = sql.indexOf('week-speaking/[1-4]', from)) {
      const before = sql.slice(0, at);
      const names = [...before.matchAll(/create (?:or replace )?function public\.([a-z_]+)/g)];
      assert.ok(names.length, `${file}: a pilot-week storage pattern with no function around it`);
      const name = names.at(-1)[1];
      assert.ok(doc.includes(name), `${name} (${file}) is missing from docs/BEFORE_WEEKS_5_PLUS.md`);
      from = at + 1;
    }
  }
  // The target range matches syllabus_weeks and the 0090 learner-work tables.
  assert.match(doc, /between 1 and 32/);
  // Widening is an expand step: old app first stays valid, new app second.
  assert.match(doc, /expand/i);
});
