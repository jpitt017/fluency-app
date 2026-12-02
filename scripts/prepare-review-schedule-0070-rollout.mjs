#!/usr/bin/env node
/**
 * Print only: prepare the reviewed 0070 SQL and its numeric history row as one
 * atomic statement. This never connects to Supabase and never executes
 * anything. The live apply needs the owner's explicit approval first.
 *
 * Shaped like `prepare-week-speaking-0080-rollout.mjs`, because 0070 replaces
 * and depends on the same kind of hand-written SQL:
 *
 *   - it reuses `apply_fsrs_review()` (which must be exactly the definition
 *     captured live before this work) and patches `verify_app_schema()`;
 *   - the captured definitions are pinned by MD5 inside the statement, so an
 *     apply against a live schema that has moved on aborts instead of guessing;
 *   - it refuses to run twice: an existing `0070` history row, an existing
 *     `apply_review_grade()`, or an already-present column all stop it.
 *
 * One DO block rather than `begin; ... commit;`: the connector does not
 * preserve an interactive transaction, and this must be all-or-nothing.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const MIGRATION_VERSION = '0070';
export const MIGRATION_NAME = 'review_schedule_and_time';
export const MIGRATION_PATH = 'supabase-b1-b2/migrations/0070_review_schedule_and_time.sql';
export const CAPTURED_PATH = 'docs/rollouts/review-schedule-0070-live-before.json';

/** Pinned so a statement built from a different capture cannot be printed. */
export const FSRS_SIGNATURE = 'public.apply_fsrs_review(text, uuid, review_grade, timestamptz, int, numeric, numeric, smallint, smallint, int, int)';
export const GUARD_SIGNATURE = 'public.verify_app_schema()';

const delimiter = '$fluency_migration_0070$';
// The body is a dollar-quoted literal *inside* the outer block, so it needs its
// own tag. Reusing the outer tag is a syntax error — `do $t$ … $t$ … $t$` ends
// the block at the second `$t$` and leaves raw SQL dangling after it — which is
// exactly how the first attempt at this apply was rejected by Postgres with
// 42601 at `alter table`. Nested different-tag quoting is valid.
const bodyDelimiter = '$fluency_migration_0070_body$';

export function prepareRollout(migration, captured) {
  for (const tag of [delimiter, bodyDelimiter]) {
    if (typeof migration !== 'string' || !migration.trim() || migration.includes(tag)) {
      throw new Error('Invalid migration body or SQL delimiter');
    }
  }

  const md5 = (value) => createHash('md5').update(value).digest('hex');
  const fsrsDigest = captured?.apply_fsrs_review_md5;
  const guardDigest = captured?.verify_app_schema_md5;

  // Self-consistent capture: the definitions it hands us must be the ones the
  // digests describe. A hand-edited or stale JSON cannot produce rollout SQL.
  if (typeof captured?.apply_fsrs_review !== 'string' || md5(captured.apply_fsrs_review) !== fsrsDigest) {
    throw new Error('The captured live apply_fsrs_review definition does not match its digest');
  }
  if (typeof captured?.verify_app_schema !== 'string' || md5(captured.verify_app_schema) !== guardDigest) {
    throw new Error('The captured live verify_app_schema definition does not match its digest');
  }
  for (const digest of [fsrsDigest, guardDigest]) {
    if (!/^[0-9a-f]{32}$/.test(digest ?? '')) throw new Error('A captured digest is not an MD5 hex string');
  }

  return `do ${delimiter}
declare
  migration_sql text := ${bodyDelimiter}${migration}${bodyDelimiter};
  existing_columns text;
begin
  perform pg_advisory_xact_lock(hashtext('fluency-migration-0070'));

  -- Refuse to run twice, and refuse to run on top of a half-applied attempt.
  if exists (select 1 from supabase_migrations.schema_migrations where version = '${MIGRATION_VERSION}') then
    raise exception 'Migration ${MIGRATION_VERSION} is already recorded; review live state first';
  end if;
  if exists (
    select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'apply_review_grade'
  ) then
    raise exception 'public.apply_review_grade already exists; review live state first';
  end if;
  select string_agg(table_name || '.' || column_name, ', ' order by table_name, column_name)
    into existing_columns
    from information_schema.columns
   where table_schema = 'public'
     and table_name in ('error_review_cards', 'vocab_cards')
     and column_name in ('check_due_at', 'finished_at', 'review_seconds', 'first_reviewed_on');
  if existing_columns is not null then
    raise exception 'Review scheduling columns already exist (%); review live state first', existing_columns;
  end if;

  -- The two definitions this migration builds on must still be exactly what was
  -- captured before the work started. apply_fsrs_review is reused unchanged;
  -- verify_app_schema() is patched by reading its own definition, so its text
  -- decides what the patch can match.
  if md5(pg_get_functiondef('${FSRS_SIGNATURE}'::regprocedure)) <> '${fsrsDigest}' then
    raise exception 'apply_fsrs_review() differs from the captured live definition';
  end if;
  if md5(pg_get_functiondef('${GUARD_SIGNATURE}'::regprocedure)) <> '${guardDigest}' then
    raise exception 'verify_app_schema() differs from the captured live definition';
  end if;

  execute migration_sql;

  insert into supabase_migrations.schema_migrations(version, name, statements)
    values ('${MIGRATION_VERSION}', '${MIGRATION_NAME}', array[migration_sql]);
end ${delimiter};
`;
}

/**
 * SHA-256 of the exact statement to send.
 *
 * The apply tool takes SQL as typed text, and a mis-paste is silent: the
 * connector would happily run a truncated statement. So the statement is hashed
 * here and can be compared with the hash of whatever was actually pasted
 * (`--verify <file>`), the same way the PR-117 cleanup helper does it.
 */
export function rolloutSha256(output) {
  return createHash('sha256').update(output).digest('hex');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const migration = readFileSync(MIGRATION_PATH, 'utf8');
  const captured = JSON.parse(readFileSync(CAPTURED_PATH, 'utf8'));
  const output = prepareRollout(migration, captured);
  const digest = rolloutSha256(output);

  const verifyAt = process.argv.indexOf('--verify');
  if (process.argv.includes('--digest')) {
    // Just the hash: paste-safe, one line, nothing to truncate.
    process.stdout.write(`${digest}\n`);
  } else if (verifyAt !== -1) {
    // Hash the text that is about to be pasted into the apply tool. A mismatch
    // means it was edited, truncated or taken from a stale capture: do not send.
    const pastedPath = process.argv[verifyAt + 1];
    if (!pastedPath) {
      process.stderr.write('Usage: --verify <file-with-the-sql-you-are-about-to-paste>\n');
      process.exit(2);
    }
    const pasted = readFileSync(pastedPath, 'utf8');
    const pastedDigest = rolloutSha256(pasted);
    if (pastedDigest !== digest) {
      process.stderr.write(
        `MISMATCH: pasted ${pastedDigest}\n`
        + `expected     ${digest}\n`
        + 'Do not apply this. Re-print the statement and copy it again.\n',
      );
      process.exit(1);
    }
    process.stdout.write(`OK ${digest}\n`);
  } else {
    process.stdout.write(output);
  }
}
