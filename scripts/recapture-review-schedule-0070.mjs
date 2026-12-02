#!/usr/bin/env node
/**
 * Re-capture the two live definitions 0070 is pinned to, and rewrite
 * `docs/rollouts/review-schedule-0070-live-before.json` from them.
 *
 * 0070 depends on live SQL in two places:
 *
 *   - it reuses `apply_fsrs_review()` unchanged, so that function must still be
 *     the one the wrapper was written against;
 *   - it patches `verify_app_schema()` by reading its own definition, so the
 *     text it matches (`error_review_cards=…`, `vocab_cards=…`,
 *     `apply_fsrs_review|11,`) must still be there, exactly once each.
 *
 * Anything that changes either one (0081 touches the guard, for instance)
 * invalidates the capture. Run this AFTER that lands, then re-run the tests:
 * they assert the new digests and fail loudly if the patch anchors moved.
 *
 * This script does not query the database itself — it takes the two
 * `pg_get_functiondef` results as input, so the read stays a reviewed,
 * read-only query rather than a helper holding credentials:
 *
 *   node scripts/recapture-review-schedule-0070.mjs --fsrs <file> --guard <file> [--write]
 *
 * Without `--write` it prints the new JSON and the checks, and touches nothing.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const CAPTURED_PATH = 'docs/rollouts/review-schedule-0070-live-before.json';

/** Anchors the migration's guard patch relies on. */
export const GUARD_ANCHORS = [
  'error_review_cards=',
  'vocab_cards=',
  'apply_fsrs_review|11,',
];

const md5 = (value) => createHash('md5').update(value).digest('hex');

/**
 * The captured text must be byte-identical to what `pg_get_functiondef`
 * returns, because the rollout statement compares MD5s against the live
 * function. So nothing is stripped: only CRLF is normalised. A capture file
 * that lost its trailing newline hashes differently and the apply aborts,
 * which is the safe direction.
 */
function normalise(text) {
  return String(text ?? '').replace(/\r\n/g, '\n');
}

/**
 * Check a definition against the things 0070 needs from it.
 * Returns a list of problems; empty means it is safe to pin.
 */
export function inspect(input) {
  // Accepts either the capture file's own keys or the camelCase the CLI builds,
  // so a capture can be checked without reshaping it.
  const { applyFsrsReview, verifyAppSchema, ...rest } = input ?? {};
  const { apply_fsrs_review: fsrsSnake, verify_app_schema: guardSnake } = rest;
  const problems = [];
  const fsrs = normalise(applyFsrsReview ?? fsrsSnake);
  const guard = normalise(verifyAppSchema ?? guardSnake);

  if (!/FUNCTION public\.apply_fsrs_review\(p_card_type text/.test(fsrs)) {
    problems.push('apply_fsrs_review: unexpected definition (is this the 11-argument function?)');
  }
  if (!/p_lapses integer\)/.test(fsrs)) {
    problems.push('apply_fsrs_review: the argument list no longer ends at p_lapses (arity changed?)');
  }
  if (!/last_reviewed_on = current_date/.test(fsrs)) {
    problems.push('apply_fsrs_review: no longer stamps last_reviewed_on, so the daily cap would drift');
  }
  if (!/FUNCTION public\.verify_app_schema\(\)/.test(guard)) {
    problems.push('verify_app_schema: unexpected definition');
  }
  for (const anchor of GUARD_ANCHORS) {
    const hits = guard.split(anchor).length - 1;
    if (hits !== 1) {
      problems.push(`verify_app_schema: anchor "${anchor}" appears ${hits} times, the patch needs exactly 1`);
    }
  }
  if (/check_due_at|finished_at|review_seconds|first_reviewed_on/.test(guard)) {
    problems.push('verify_app_schema: already names the 0070 columns — 0070 may already be applied');
  }
  if (/apply_review_grade/.test(guard)) {
    problems.push('verify_app_schema: already names apply_review_grade — 0070 may already be applied');
  }
  // The rollout statement embeds both definitions inside a $…$ block; a stray
  // delimiter would end it early.
  for (const [name, text] of [['apply_fsrs_review', fsrs], ['verify_app_schema', guard]]) {
    if (/\$fluency_migration_0070\$/.test(text)) {
      problems.push(`${name}: contains the rollout delimiter, which would break the statement`);
    }
  }
  return problems;
}

export function buildCapture(input) {
  const { applyFsrsReview, verifyAppSchema, capturedAt, projectRef, ...rest } = input ?? {};
  const fsrs = normalise(applyFsrsReview ?? rest.apply_fsrs_review);
  const guard = normalise(verifyAppSchema ?? rest.verify_app_schema);
  return {
    captured_at: capturedAt,
    project_ref: projectRef,
    note:
      'Read-only capture before 0070. Both definitions are md5-pinned inside the rollout '
      + 'statement, so an apply aborts if live has moved on.',
    apply_fsrs_review: fsrs,
    apply_fsrs_review_md5: md5(fsrs),
    // Byte-identical to the live definition, trailing newline included.
    verify_app_schema: guard,
    verify_app_schema_md5: md5(guard),
    verify_app_schema_length: guard.length,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const arg = (flag) => {
    const at = process.argv.indexOf(flag);
    return at === -1 ? null : process.argv[at + 1];
  };
  const fsrsPath = arg('--fsrs');
  const guardPath = arg('--guard');
  if (!fsrsPath || !guardPath) {
    process.stderr.write('Usage: --fsrs <pg_get_functiondef output> --guard <pg_get_functiondef output> [--write]\n');
    process.exit(2);
  }
  const input = {
    applyFsrsReview: readFileSync(fsrsPath, 'utf8'),
    verifyAppSchema: readFileSync(guardPath, 'utf8'),
  };
  const problems = inspect(input);
  if (problems.length) {
    process.stderr.write(`Re-capture refused:\n${problems.map((p) => `  - ${p}`).join('\n')}\n`);
    process.exit(1);
  }
  const capture = buildCapture({
    ...input,
    capturedAt: new Date().toISOString().slice(0, 10),
    projectRef: 'ebzmkhrssgnzmixfsuso',
  });
  const json = `${JSON.stringify(capture, null, 2)}\n`;
  if (process.argv.includes('--write')) {
    writeFileSync(CAPTURED_PATH, json);
    process.stdout.write(`wrote ${CAPTURED_PATH}\n${capture.apply_fsrs_review_md5}\n${capture.verify_app_schema_md5}\n`);
  } else {
    process.stdout.write(`${json}\n-- not written; pass --write to replace ${CAPTURED_PATH}\n`);
  }
}
