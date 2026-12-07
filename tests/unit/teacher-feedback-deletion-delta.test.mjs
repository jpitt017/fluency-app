import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const MIGRATION_0100 = 'supabase-b1-b2/migrations/0100_speaking_part3_turns.sql';
const MIGRATION_0101 = 'supabase-b1-b2/migrations/0101_teacher_feedback.sql';
const FN = 'delete_my_learning_data';

/**
 * The body of one function, between its opening `as $$` and the closing `$$;`.
 *
 * The dollar quote is matched as `as $$` ending a line, because the two styles
 * in this tree put it in different places (`... set search_path = public as $$`
 * on one line, or `as $$` alone). Matching the literal `' as $$'` would skip a
 * line-anchored quote and quietly return the *next* function's body.
 */
function writtenBody(source, file, name) {
  const header = `create or replace function public.${name}()`;
  const start = source.indexOf(header);
  assert.notEqual(start, -1, `${file} does not define ${name}()`);
  const quote = /as \$\$[ \t]*\n/.exec(source.slice(start));
  assert.ok(quote, `${file}'s ${name}() has no opening $$`);
  const open = start + quote.index + quote[0].length;
  const close = source.indexOf('$$;', open);
  assert.notEqual(close, -1, `${file}'s ${name}() has no closing $$;`);
  return source.slice(open, close);
}

/** Drop the whole lines between one migration's `>>> NNNN ...` / `<<< NNNN ...` markers. */
function stripMarked(body, tag) {
  const begin = `-- >>> ${tag}`;
  const end = `-- <<< ${tag}`;
  const out = [];
  let depth = 0;
  for (const line of body.split('\n')) {
    if (line.trim() === begin) { depth += 1; continue; }
    if (line.trim() === end) {
      depth -= 1;
      assert.ok(depth >= 0, `unbalanced ${tag} markers`);
      continue;
    }
    if (depth === 0) out.push(line);
  }
  assert.equal(depth, 0, `unbalanced ${tag} markers`);
  assert.ok(!out.join('\n').includes(begin), `leftover ${tag} marker`);
  return out.join('\n');
}

/** Comments cannot change semantics; compare the SQL token stream. */
const tokens = (text) => text.replace(/--[^\n]*/g, '').split(/\s+/).filter(Boolean);

test('0101 leaves 0100\'s delete_my_learning_data byte-equivalent outside its own blocks', () => {
  const pre = readFileSync(MIGRATION_0100, 'utf8');
  const post = readFileSync(MIGRATION_0101, 'utf8');
  const before = writtenBody(pre, MIGRATION_0100, FN);
  const after = writtenBody(post, MIGRATION_0101, FN);

  // Remove each migration's own insertions: 0101 must still carry 0100's Part 3
  // blocks intact (stripping them from both sides is what makes them
  // comparable), and its own two blocks are the only difference.
  const preWithoutPart3 = stripMarked(before, '0100 part3');
  const postWithoutPart3 = stripMarked(after, '0100 part3');
  const postOnly0101 = stripMarked(postWithoutPart3, '0101 teacher feedback');

  assert.deepEqual(
    tokens(postOnly0101),
    tokens(preWithoutPart3),
    '0101\'s delete_my_learning_data differs from 0100\'s outside the ">>> 0101 teacher feedback" blocks',
  );
});

test('the 0101 deletion blocks are exactly the teacher_feedback deletes, one per path', () => {
  const post = readFileSync(MIGRATION_0101, 'utf8');
  const after = writtenBody(post, MIGRATION_0101, FN);
  const blocks = after.split('\n').filter((line) => line.trim().startsWith('-- >>> 0101'));
  assert.equal(blocks.length, 2, 'expected two 0101 blocks: the plain delete and the per-recording path');

  // Both must be guarded by to_regclass so an older live schema still deletes.
  const guarded = [...after.matchAll(/if to_regclass\('public\.teacher_feedback'\) is not null then/g)];
  assert.equal(guarded.length, 2);
  // One direct delete, one inside execute (the path that also clears audio).
  assert.match(after, /delete from public\.teacher_feedback where owner_id = v_uid;/);
  assert.match(after, /execute 'delete from public\.teacher_feedback where owner_id = \$1' using v_uid;/);
  // Deletion is scoped to the learner; a teacher's own account must not be
  // touched, so nothing here filters on teacher_id.
  assert.doesNotMatch(after, /teacher_feedback where teacher_id/);
});

test('0101 does not let a comment outlive the work it describes', () => {
  const post = readFileSync(MIGRATION_0101, 'utf8');
  for (const column of ['writing_id', 'take_id', 'attempt_id', 'part3_turn_id']) {
    assert.match(
      post,
      new RegExp(`${column} +uuid references public\\.[a-z3_]+\\('?id'?\\) on delete cascade`),
      `${column} must cascade from its work row`,
    );
  }
});

// The live definition of the coverage RPC as captured with pg_get_functiondef
// (read-only, 0100 state, 2026-12-07). Only the census predicate may differ.
const LIVE_COVERAGE_RPC = `declare
  v_fn_def text;
  v_missing text[] := '{}';
  v_tbl text;
begin
  select pg_get_functiondef('public.delete_my_learning_data()'::regprocedure) into v_fn_def;
  for v_tbl in
    select c.table_name from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
    where c.table_schema = 'public' and c.column_name = 'user_id' and t.table_type = 'BASE TABLE'
      and c.table_name not in ('subscriptions', 'pilot_learners')
    order by c.table_name
  loop
    if position('public.' || v_tbl in v_fn_def) = 0
       and not (v_tbl = any(array['vocabulary_review_items', 'cefr_checkpoint_attempts', 'cefr_objective_progress', 'progress_logs'])
                and position(quote_literal(v_tbl) in v_fn_def) > 0) then
      v_missing := array_append(v_missing, v_tbl);
    end if;
  end loop;
  return jsonb_build_object('covered', cardinality(v_missing) = 0, 'missing_tables', to_jsonb(v_missing));
end;`;

test('the coverage census differs from live by exactly the owner_id predicate', () => {
  const post = readFileSync(MIGRATION_0101, 'utf8');
  const written = writtenBody(post, MIGRATION_0101, 'verify_delete_my_learning_data_coverage');
  // Whitespace-insensitive tokens: `('user_id','owner_id')` is three tokens in
  // the written file and five in live's pretty-printed form, so compare the
  // parenthesis-separated shape rather than raw tokens.
  const shape = (text) => text
    .replace(/--[^\n]*/g, '')
    .replace(/'([^']*)'/g, "'$1'")
    .replace(/[()]/g, ' $& ')
    .replace(/,/g, ' , ')
    .split(/\s+/)
    .filter(Boolean);
  const live = shape(LIVE_COVERAGE_RPC);
  const ours = shape(written);

  const index = live.findIndex((token, i) => token !== ours[i]);
  assert.notEqual(index, -1, 'the census body is unchanged: teacher_feedback would never be counted');
  assert.equal(live[index], '=', 'the only change is inside the column_name predicate');
  assert.deepEqual(
    ours.slice(index, index + 6),
    ['in', '(', "'user_id'", ',', "'owner_id'", ')'],
    'the only census change must be counting owner_id alongside user_id',
  );
  // Everything before and after that one predicate is identical.
  assert.deepEqual(ours.slice(0, index), live.slice(0, index));
  // Live: `= 'user_id'` (two tokens) becomes ours: `in ('user_id','owner_id')`
  // (six); everything after that resumes identically.
  assert.deepEqual(ours.slice(index + 6), live.slice(index + 2));
});
