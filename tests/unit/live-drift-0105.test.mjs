import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

// 0105 reconciles five live-drift decisions (owner, 2026-12-08). This file is the
// executable compatibility evidence for both app/schema directions and the
// static proof of what the migration writes. The database behaviour (ladder,
// badge award, streak gate, grants, md5 of the stored bodies) is proved by
// tests/database/live-drift-0105.sql, which CI runs on the replay.

const MIGRATION = 'supabase-b1-b2/migrations/0105_live_drift_reconciliation.sql';
const CAPTURE = 'docs/rollouts/0105-live-capture.md';
const DRIFT_REPORT = 'docs/rollouts/live-drift-report.md';
const PINNED = 'set search_path = pg_catalog, public, pg_temp';

const sql = readFileSync(MIGRATION, 'utf8');
// Comments removed for the DDL checks; bodies are read from the raw text.
const code = sql.replace(/--[^\n]*/g, '');
const md5 = (text) => createHash('md5').update(text).digest('hex');

/** The text between "as $$" and the closing "$$;" of one function in the migration. */
function bodyOf(name) {
  const start = sql.indexOf(`create or replace function public.${name}(`);
  assert.notEqual(start, -1, `${name} is not written by 0105`);
  const open = sql.indexOf('as $$', start) + 'as $$'.length;
  const close = sql.indexOf('$$;', open);
  assert.notEqual(close, -1, `${name} has no closing $$;`);
  return sql.slice(open, close);
}

/** The captured live prosrc blocks, keyed by function name. */
function capturedLive() {
  const text = readFileSync(CAPTURE, 'utf8');
  const out = {};
  for (const [, name, recordedMd5, body] of text.matchAll(/## `([a-z_]+)\([^`]*\)`\n\n- prosrc md5: `([a-f0-9]{32})`\n- prosrc length: \d+\n\n```sql\n([\s\S]*?)```/g)) {
    out[name] = { md5: recordedMd5, body };
  }
  return out;
}

test('0105 is a numbered migration with a single, reviewed purpose', () => {
  assert.ok(existsSync(MIGRATION));
  assert.match(MIGRATION.split('/').pop(), /^\d{4}_[a-z0-9_]+\.sql$/);
  assert.ok(!readdirSync('supabase-b1-b2/migrations').some((f) => /^0105_/.test(f) && f !== MIGRATION.split('/').pop()),
    'only one 0105 file may exist');
});

test('0105 drops complete_checkpoint and nothing else', () => {
  assert.match(code, /drop function if exists public\.complete_checkpoint\(text, jsonb, integer, integer, uuid, uuid\);/);
  const drops = [...code.matchAll(/\bdrop\s+(function|table|view|trigger|policy|index|schema|type)\b/gi)];
  assert.equal(drops.length, 1, 'the only DROP is complete_checkpoint');
});

test('0105 writes exactly three functions, each SECURITY DEFINER with the pinned search_path', () => {
  const writes = [...code.matchAll(/create or replace function public\.([a-z0-9_]+)\(/gi)].map((m) => m[1]).sort();
  assert.deepEqual(writes, ['evaluate_badges', 'review_vocab_card', 'reward_lesson_completion']);
  for (const block of code.split(/(?=create or replace function public\.)/i).slice(1)) {
    assert.match(block, /\nsecurity definer\n/i, `${block.slice(0, 60)} must be SECURITY DEFINER`);
    assert.ok(block.includes(`\n${PINNED}\n`), `${block.slice(0, 60)} must set ${PINNED}`);
  }
});

test('0105 changes no privileges: no GRANT, REVOKE, ALTER or new relation', () => {
  assert.doesNotMatch(code, /\bgrant\b/i, 'no GRANT: CREATE OR REPLACE keeps the existing EXECUTE grants');
  assert.doesNotMatch(code, /\brevoke\b/i, 'no REVOKE');
  assert.doesNotMatch(code, /\balter\s+(function|table|default|role|schema)\b/i, 'no ALTER of a function, table, role or default ACL');
  assert.doesNotMatch(code, /\bcreate\s+(table|view|index|trigger|policy|schema|type)\b/i, 'no new relation');
});

test('0105 leaves import_modules alone (owner decision 5)', () => {
  assert.doesNotMatch(code, /import_modules/, 'import_modules must not be written or altered by 0105');
});

test('the reconciled bodies are the live bodies, byte for byte (captured md5 of prosrc)', () => {
  const live = capturedLive();
  for (const name of ['evaluate_badges', 'review_vocab_card']) {
    assert.ok(live[name], `${name} is in the live capture`);
    assert.equal(md5(bodyOf(name)), live[name].md5, `${name} body must equal the live prosrc`);
    assert.equal(md5(live[name].body), live[name].md5, `${name} capture block must hash to its recorded md5`);
  }
});

test('the reward body is the repo 0015 body, with the output gate, and it is the stored text', () => {
  const src015 = readFileSync('supabase-b1-b2/migrations/0015_sixteen_week_syllabus.sql', 'utf8');
  const start = src015.indexOf('create or replace function public.reward_lesson_completion()');
  const open = src015.indexOf('as $$', start) + 'as $$'.length;
  const close = src015.indexOf('\n$$;', open);
  const repo = src015.slice(open, close);
  const written = bodyOf('reward_lesson_completion');
  assert.equal(written.replace(/\n$/, ''), repo, '0105 reward body must equal 0015 byte for byte, apart from the final newline Postgres stores');
  assert.match(written, /if coalesce\(new\.output_submitted, false\) then\n\s+perform public\.record_activity\(new\.user_id\);/,
    'record_activity runs only when output was submitted');
});

test('the reward gate is the one change of behaviour, and it is recorded as owner decision 3', () => {
  const live = capturedLive();
  assert.ok(live.reward_lesson_completion.body.includes('perform public.record_activity(new.user_id);'));
  assert.ok(!live.reward_lesson_completion.body.includes('output_submitted'), 'live has no output gate: that is the drift being restored');
  const written = bodyOf('reward_lesson_completion');
  assert.ok(written.includes('output_submitted'));
});

test('0105 post-checks abort on a missing or unpinned function and on a missing trigger', () => {
  assert.match(sql, /raise exception '0105: public\.complete_checkpoint still exists'/);
  assert.match(sql, /raise exception '0105: a reconciled function is not SECURITY DEFINER with the pinned search_path'/);
  assert.match(sql, /raise exception '0105: lesson_progress_reward trigger is missing/);
});

test('the capture file records the live privileges and dependents it was read for', () => {
  const text = readFileSync(CAPTURE, 'utf8');
  assert.match(text, /read-only/i);
  assert.match(text, /complete_checkpoint\(text,jsonb,integer,integer,uuid,uuid\)/);
  assert.match(text, /reward_lesson_completion\(\)` \(trigger\)|reward_lesson_completion\(\)\s*\|/);
});

test('owner decision 1 holds in the app: no caller of complete_checkpoint in any app code', () => {
  for (const dir of ['src', 'lib', 'components', 'app', 'scripts']) {
    if (!existsSync(dir)) continue;
    const { hits } = grepForDroppedRpc(dir);
    assert.equal(hits, "", `no app code in ${dir} calls complete_checkpoint`);
  }
});

// Old app on new schema: the RPC names and signatures the app calls are unchanged.
test('old app on new schema: evaluate_badges and review_vocab_card keep the signatures the app calls', () => {
  const evalCallers = readFileSync('src/app/api/speaking/evaluate/route.ts', 'utf8');
  assert.match(evalCallers, /supabase\.rpc\('evaluate_badges'\)/, 'the speaking route calls evaluate_badges with no arguments');
  assert.match(readFileSync('src/app/api/writing/correct/route.ts', 'utf8'), /supabase\.rpc\('evaluate_badges'\)/);
  assert.match(code, /create or replace function public\.evaluate_badges\(\)\s*\n\s*returns setof text/i,
    'evaluate_badges keeps its no-argument signature and SETOF text return');
  assert.match(code, /create or replace function public\.review_vocab_card\(\s*p_card_id uuid,\s*p_grade\s+review_grade\s*\)\s*\n\s*returns jsonb/i,
    'review_vocab_card keeps its (p_card_id uuid, p_grade review_grade) signature and jsonb return');
});

// New app on old schema: the new app code needs nothing from 0105. It must still run
// on the old schema, where complete_checkpoint exists and evaluate_badges is INVOKER.
test('new app on old schema: no app code depends on the 0105 changes', () => {
  const routes = ['src/app/api/speaking/evaluate/route.ts', 'src/app/api/writing/correct/route.ts'];
  for (const file of routes) {
    const text = readFileSync(file, 'utf8');
    assert.match(text, /const \{ data: badgeCodes \} = await supabase\.rpc\('evaluate_badges'\)/,
      `${file} keeps the existing evaluate_badges call; it does not rely on the error being raised`);
  }
});

test('0105 is in the compatibility manifest with runnable evidence for both directions', () => {
  const manifest = JSON.parse(readFileSync('tests/migration-compatibility.json', 'utf8'));
  const entry = manifest['0105_live_drift_reconciliation.sql'];
  assert.ok(entry, '0105 has a manifest entry');
  assert.deepEqual(entry.old_app_new_schema, ['tests/unit/live-drift-0105.test.mjs']);
  assert.deepEqual(entry.new_app_old_schema, ['tests/unit/live-drift-0105.test.mjs']);
  assert.match(entry.overlap_notes, /complete_checkpoint/);
  assert.match(entry.overlap_notes, /streak/);
});

test('CI runs this file, the 0105 database proof, and the 0105 re-apply', () => {
  const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
  assert.match(ci, /node --test [^\n]*tests\/unit\/live-drift-0105\.test\.mjs/);
  assert.match(ci, /psql "\$db" -v ON_ERROR_STOP=1 -f tests\/database\/live-drift-0105\.sql/);
  assert.match(ci, /psql "\$db" -v ON_ERROR_STOP=1 -q -f supabase-b1-b2\/migrations\/0105_live_drift_reconciliation\.sql/);
});

test('the drift report marks each 0105 item resolved and records the import_modules decision', () => {
  const report = readFileSync(DRIFT_REPORT, 'utf8');
  assert.match(report, /complete_checkpoint[\s\S]*Resolved in 0105/);
  assert.match(report, /evaluate_badges[\s\S]*Resolved in 0105/);
  assert.match(report, /reward_lesson_completion[\s\S]*Resolved in 0105/);
  assert.match(report, /review_vocab_card[\s\S]*Resolved in 0105/);
  assert.match(report, /import_modules[\s\S]*Owner decision 5[\s\S]*not changed/i);
});

/** Greps app code for the dropped function, returning the matches as a string. */
function grepForDroppedRpc(dir) {
  const hits = [];
  const walk = (path) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const full = `${path}/${entry.name}`;
      if (entry.isDirectory()) { if (entry.name !== 'node_modules') walk(full); continue; }
      if (!/\.(ts|tsx|mjs|js)$/.test(entry.name)) continue;
      if (readFileSync(full, 'utf8').includes('complete_checkpoint')) hits.push(full);
    }
  };
  walk(dir);
  return { hits: hits.join('\n') };
}
