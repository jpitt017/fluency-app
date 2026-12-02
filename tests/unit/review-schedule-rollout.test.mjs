import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import {
  CAPTURED_PATH,
  MIGRATION_PATH,
  prepareRollout,
} from '../../scripts/prepare-review-schedule-0070-rollout.mjs';

/**
 * The live apply for 0070 (requirement: apply it like 0062 — one reviewed
 * statement, numeric history row — and only after the owner says so).
 *
 * These tests pin the things that make that statement safe to send:
 *
 *   1. it is one atomic DO block carrying the reviewed file verbatim;
 *   2. it records the numeric history row in the same statement, keeping the
 *      applied SQL in `statements`;
 *   3. it aborts if live has moved on (a different apply_fsrs_review() or
 *      verify_app_schema(), an existing 0070 row, an existing wrapper or an
 *      existing column), because the migration reads and patches live SQL;
 *   4. it prints, it never executes.
 */
const migration = readFileSync(MIGRATION_PATH, 'utf8');
const captured = JSON.parse(readFileSync(CAPTURED_PATH, 'utf8'));
const md5 = (value) => createHash('md5').update(value).digest('hex');

test('the capture is self-consistent and pins the live definitions', () => {
  assert.equal(md5(captured.apply_fsrs_review), captured.apply_fsrs_review_md5);
  assert.equal(md5(captured.verify_app_schema), captured.verify_app_schema_md5);
  // Values read back from the live project (read-only) on 2026-11-28.
  assert.equal(captured.apply_fsrs_review_md5, '971318cb672b7ef01de8a407d12de849');
  assert.equal(captured.verify_app_schema_md5, 'b0582a06e0ff5692a0a504e179d528ef');
  assert.equal(captured.verify_app_schema.length, 16787);
  // What the wrapper depends on: the eleven-argument function, unchanged.
  assert.match(captured.apply_fsrs_review, /p_lapses integer\)/);
  assert.match(captured.apply_fsrs_review, /last_reviewed_on = current_date/);
  // The guard's inventory is what the migration patches, by reading it.
  assert.match(captured.verify_app_schema, /error_review_cards=card_format,category/);
  assert.match(captured.verify_app_schema, /apply_fsrs_review\|11,/);
  assert.doesNotMatch(captured.verify_app_schema, /check_due_at/);
});

/**
 * Postgres does not parse inside a dollar-quoted string: it ends at the first
 * occurrence of the *same* tag. So quoting the payload with the block's own tag
 * terminates the block early and leaves raw SQL dangling after it:
 *
 *   do $t$ ... body := $t$alter table ...$t$; ... end $t$;
 *
 * The block's body is everything up to the second `$t$` — the string
 * "...body := " — and `alter table ...` is then loose at top level: a syntax
 * error at `alter` (42601), which is exactly how the first apply of this
 * migration was rejected, before anything ran. Nesting only works with a
 * different tag, because the inner tag is not special to the outer string.
 *
 * So: the block tag must appear exactly twice (open, close), the payload tag
 * exactly twice (both inside), and the payload between its tags must be the
 * reviewed file byte for byte.
 */
function dollarQuoteTags(sql) {
  return [...sql.matchAll(/\$(\w*)\$/g)].map((match) => ({ tag: match[1], at: match.index, text: match[0] }));
}

test('the block and the payload it quotes use different dollar-quote tags', () => {
  const output = prepareRollout(migration, captured);
  const tags = dollarQuoteTags(output);

  // The statement opens with the block, and the payload is the first thing it
  // quotes inside.
  assert.match(output, /^do \$\w+\$/);
  const blockTag = tags[0].tag;
  assert.equal(blockTag, 'fluency_migration_0070');
  const payloadTag = tags[1].tag;
  assert.notEqual(payloadTag, blockTag, 'the payload reuses the block tag, which is a syntax error at the payload');

  // A dollar-quoted string ends at the first repeat of its own tag, so each tag
  // may appear exactly twice: the block, and the payload it assigns.
  for (const tag of [blockTag, payloadTag]) {
    const count = tags.filter((entry) => entry.tag === tag).length;
    assert.equal(count, 2, `tag ${tag} appears ${count} times; a re-used block tag ends the block early`);
  }

  // The block's own body runs to the second occurrence of its tag, and the
  // payload (and its closing tag) must be inside it.
  const blockClose = tags.filter((entry) => entry.tag === blockTag)[1];
  const payloadClose = tags.filter((entry) => entry.tag === payloadTag)[1];
  assert.ok(tags[1].at > tags[0].at && tags[1].at < blockClose.at, 'the payload must sit inside the block');
  assert.ok(payloadClose.at < blockClose.at, 'the payload must close before the block does');

  // Everything between the payload's tags is the reviewed file, unchanged.
  assert.equal(output.slice(tags[1].at + tags[1].text.length, payloadClose.at), migration);
  // And no SQL escapes the block: the only thing after the payload closes is the
  // rest of the DO body, then `end $block$;`.
  assert.match(output.slice(payloadClose.at + payloadClose.text.length), /^;\s*existing_columns text;[\s\S]*end \$\w+\$;\s*$/);
});

test('a payload that already contains either tag is refused', () => {
  assert.throws(() => prepareRollout(`${migration}\n-- $fluency_migration_0070$ injected`, captured), /delimiter/);
  assert.throws(() => prepareRollout(`${migration}\n-- $fluency_migration_0070_body$ injected`, captured), /delimiter/);
});

test('one atomic statement: the reviewed file, the digests, and the numeric history row', () => {
  const output = prepareRollout(migration, captured);
  assert.match(output, /^do \$fluency_migration_0070\$/);
  assert.match(output, /\nend \$fluency_migration_0070\$;\n$/);
  // The reviewed SQL goes in verbatim, comments and guard blocks included.
  assert.ok(output.includes(migration.trimEnd()), 'the migration must be applied as reviewed');
  // No interactive transaction: the connector does not preserve one.
  assert.doesNotMatch(output, /^\s*(begin|commit|rollback);/m);
  assert.match(output, /md5\(pg_get_functiondef\('public\.apply_fsrs_review\(/);
  assert.match(output, new RegExp(`'${captured.apply_fsrs_review_md5}'`));
  assert.match(output, /md5\(pg_get_functiondef\('public\.verify_app_schema\(\)'::regprocedure\)\)/);
  assert.match(output, new RegExp(`'${captured.verify_app_schema_md5}'`));
  // The numeric row, with the applied SQL kept in `statements` (like 0080).
  assert.match(output, /insert into supabase_migrations\.schema_migrations\(version, name, statements\)/);
  assert.match(output, /values \('0070', 'review_schedule_and_time', array\[migration_sql\]\)/);
  // Advisory lock, so two operators cannot apply at once.
  assert.match(output, /pg_advisory_xact_lock\(hashtext\('fluency-migration-0070'\)\)/);
});

test('it refuses to run twice, or on top of a half-applied attempt', () => {
  const output = prepareRollout(migration, captured);
  assert.match(output, /where version = '0070'/);
  assert.match(output, /p\.proname = 'apply_review_grade'/);
  assert.match(output, /and column_name in \('check_due_at', 'finished_at', 'review_seconds', 'first_reviewed_on'\)/);
  assert.match(output, /Review scheduling columns already exist/);
});

test('a missing, altered or delimiter-containing input cannot produce rollout SQL', () => {
  assert.throws(() => prepareRollout('', captured));
  assert.throws(() => prepareRollout('$fluency_migration_0070$', captured));
  assert.throws(() => prepareRollout(migration, { ...captured, apply_fsrs_review: `${captured.apply_fsrs_review}-- changed` }));
  assert.throws(() => prepareRollout(migration, { ...captured, verify_app_schema: `${captured.verify_app_schema}-- changed` }));
  assert.throws(() => prepareRollout(migration, { ...captured, apply_fsrs_review_md5: "0' OR true --" }));
  assert.throws(() => prepareRollout(migration, {}));
});

test('the helper prints but never executes, and needs no secret', () => {
  const printed = execFileSync(process.execPath, ['scripts/prepare-review-schedule-0070-rollout.mjs'], { encoding: 'utf8' });
  assert.equal(printed, prepareRollout(migration, captured));
  const source = readFileSync(new URL('../../scripts/prepare-review-schedule-0070-rollout.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /execute_query\(|fetch\(|createClient\(|SERVICE_ROLE/);
});

test('the rollout notes say what to verify after the apply', () => {
  const notes = readFileSync('docs/rollouts/review-schedule-0070.md', 'utf8');
  assert.match(notes, /verify_app_schema\(\)/);
  assert.match(notes, /needs the owner's approval first/);
  assert.match(notes, /one\s+`execute_query`/);
});

// --- Re-capturing after another change lands (e.g. 0081) -------------------

import { buildCapture, inspect } from '../../scripts/recapture-review-schedule-0070.mjs';
import { rolloutSha256 } from '../../scripts/prepare-review-schedule-0070-rollout.mjs';

test('the capture round-trips, so a re-capture keeps the same digests', () => {
  const again = buildCapture({
    applyFsrsReview: captured.apply_fsrs_review,
    verifyAppSchema: captured.verify_app_schema,
    capturedAt: captured.captured_at,
    projectRef: captured.project_ref,
  });
  assert.equal(again.apply_fsrs_review_md5, captured.apply_fsrs_review_md5);
  assert.equal(again.verify_app_schema_md5, captured.verify_app_schema_md5);
  assert.equal(again.verify_app_schema_length, captured.verify_app_schema_length);
  assert.deepEqual(inspect(captured), []);
});

test('a re-capture refuses a definition the 0070 patch could not survive', () => {
  // 0081-style guard rewrite that drops a patch anchor.
  assert.match(
    inspect({ ...captured, verify_app_schema: captured.verify_app_schema.replace('vocab_cards=', 'vocab_cards_x=') }).join(),
    /anchor "vocab_cards=" appears 0 times/,
  );
  // An anchor that occurs twice would let the patch edit the wrong occurrence.
  assert.match(
    inspect({ ...captured, verify_app_schema: `${captured.verify_app_schema}\n-- vocab_cards= again` }).join(),
    /anchor "vocab_cards=" appears 2 times/,
  );
  // A twelve-argument apply_fsrs_review breaks the wrapper's call and the guard.
  assert.match(
    inspect({ ...captured, apply_fsrs_review: captured.apply_fsrs_review.replace('p_lapses integer', 'p_lapses integer, p_extra int') }).join(),
    /arity changed/,
  );
  // The guard already naming these means 0070 is applied and must not be re-run.
  const applied = captured.verify_app_schema.replace('verify_app_schema|0,', 'verify_app_schema|0,apply_review_grade|14,');
  assert.match(inspect({ ...captured, verify_app_schema: applied }).join(), /already names apply_review_grade/);
  assert.match(
    inspect({ ...captured, verify_app_schema: captured.verify_app_schema.replace('category,context_sentence', 'category,check_due_at,context_sentence') }).join(),
    /already names the 0070 columns/,
  );
  // A dropped daily-cap stamp would make the wrapper's reuse wrong.
  assert.match(
    inspect({ ...captured, apply_fsrs_review: captured.apply_fsrs_review.replace('last_reviewed_on = current_date', 'last_reviewed_on = now()') }).join(),
    /no longer stamps last_reviewed_on/,
  );
});

test('the statement can be identified before it is pasted into the apply tool', () => {
  // The apply tool takes SQL as typed text; a truncated paste would otherwise
  // run happily. Same convention as the PR-117 cleanup helper: `--digest`.
  const output = prepareRollout(migration, captured);
  const digest = rolloutSha256(output);
  assert.match(digest, /^[0-9a-f]{64}$/);
  assert.equal(digest, createHash('sha256').update(output).digest('hex'));
  assert.equal(execFileSync(process.execPath, ['scripts/prepare-review-schedule-0070-rollout.mjs', '--digest'], { encoding: 'utf8' }), `${digest}\n`);
  // A pasted copy can be checked against it, without touching live: the
  // helper's `--verify` hashes the file that is about to be sent.
  assert.notEqual(rolloutSha256(output.slice(0, -40)), digest, 'a truncated paste must not hash the same');
  assert.notEqual(rolloutSha256(output.replace("'0070'", "'0071'")), digest, 'an edited statement must not hash the same');
});
