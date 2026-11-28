-- ============================================================================
-- Migration 0070: Review scheduling and review time.
--
-- Two changes, both additive:
--
--   1. A card can now be *on its one-more check* and can be *finished*.
--      `check_due_at` is set when the next appearance is the check after a
--      Good ("about 7 days"); `finished_at` is set when the card is done (Easy,
--      or Good at the check) and it must not come back.
--   2. `review_seconds` records how long the learner took on the card, and
--      `first_reviewed_on` records the day the card first entered Review, which
--      is what the "10 new cards a day" limit counts.
--
-- No learner data is rewritten: existing rows get NULL, which reads as "on
-- normal spacing, not finished, never counted as new", so a card changes at its
-- next review only (requirement 1g).
-- ============================================================================

alter table public.error_review_cards
  add column if not exists check_due_at       timestamptz,
  add column if not exists finished_at        timestamptz,
  add column if not exists review_seconds     int,
  add column if not exists first_reviewed_on  date;

alter table public.vocab_cards
  add column if not exists check_due_at       timestamptz,
  add column if not exists finished_at        timestamptz,
  add column if not exists review_seconds     int,
  add column if not exists first_reviewed_on  date;

comment on column public.error_review_cards.check_due_at is
  'When the card''s next appearance is its one-more check after a Good. NULL means normal FSRS spacing.';
comment on column public.error_review_cards.finished_at is
  'When the card was finished (Easy, or Good at the check). A finished card never returns.';
comment on column public.error_review_cards.review_seconds is
  'Seconds the learner spent on this card at its most recent review. Removed by Delete my data with the card.';
comment on column public.error_review_cards.first_reviewed_on is
  'The day this card first entered Review, used to count the 10 new cards a day limit.';
comment on column public.vocab_cards.check_due_at is
  'When the card''s next appearance is its one-more check after a Good. NULL means normal FSRS spacing.';
comment on column public.vocab_cards.finished_at is
  'When the card was finished (Easy, or Good at the check). A finished card never returns.';
comment on column public.vocab_cards.review_seconds is
  'Seconds the learner spent on this card at its most recent review. Removed by Delete my data with the card.';
comment on column public.vocab_cards.first_reviewed_on is
  'The day this card first entered Review, used to count the 10 new cards a day limit.';

-- A duration is a small number of seconds. The constraint is what keeps a buggy
-- client from writing a deadline instead of a duration.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'error_review_cards_review_seconds_range'
      and conrelid = 'public.error_review_cards'::regclass
  ) then
    alter table public.error_review_cards
      add constraint error_review_cards_review_seconds_range
      check (review_seconds is null or (review_seconds >= 0 and review_seconds <= 3600));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'vocab_cards_review_seconds_range'
      and conrelid = 'public.vocab_cards'::regclass
  ) then
    alter table public.vocab_cards
      add constraint vocab_cards_review_seconds_range
      check (review_seconds is null or (review_seconds >= 0 and review_seconds <= 3600));
  end if;
end $$;

-- No new index is needed. A finished card is also mastered and suspended, and
-- the queue already filters on both, so 0047's partial index keeps serving the
-- "what is due?" query and a finished card can never appear in it.

-- The one entry point for a graded card.
--
-- It calls apply_fsrs_review() — unchanged, same eleven arguments — so the FSRS
-- fields, the vocab_reviews history row, XP and the daily-cap stamp all keep
-- exactly one implementation. What this adds is the three things that function
-- does not own: the check date, "finished", and how long the card took.
--
-- apply_fsrs_review is deliberately *not* replaced: verify_app_schema() pins it
-- at eleven arguments, and a twelve-argument version with a default would make
-- an eleven-argument call ambiguous.
create or replace function public.apply_review_grade(
  p_card_type      text,
  p_card_id        uuid,
  p_grade          review_grade,
  p_due_at         timestamptz,
  p_interval_days  int,
  p_stability      numeric,
  p_difficulty     numeric,
  p_fsrs_state     smallint,
  p_learning_steps smallint,
  p_reps           int,
  p_lapses         int,
  p_check_due_at   timestamptz default null,
  p_finished       boolean     default false,
  p_seconds        int         default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid            uuid := auth.uid();
  v_result         jsonb;
  v_seconds        int;
  v_first          date;
  v_prev_finished  timestamptz;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if p_seconds is null then
    v_seconds := null;
  else
    v_seconds := greatest(0, least(3600, p_seconds));
  end if;

  -- FSRS counts from 0, so the first review takes reps to 1: that is the day
  -- this card entered Review.
  v_first := case when coalesce(p_reps, 0) = 1 then current_date else null end;

  -- Read before the update: a card is rewarded for being finished once, not
  -- for every later grade that arrives for it.
  select finished_at into v_prev_finished
    from public.error_review_cards
   where id = p_card_id and user_id = v_uid;

  v_result := public.apply_fsrs_review(
    p_card_type, p_card_id, p_grade, p_due_at, p_interval_days,
    p_stability, p_difficulty, p_fsrs_state, p_learning_steps, p_reps, p_lapses
  );

  -- The finished rule is enforced here as well as in the app: a card with a
  -- finished date is done, whatever a stale tab sends. Two clients racing on
  -- the same card therefore cannot resurrect it, because both updates see the
  -- committed finished_at before they decide.
  if p_card_type = 'vocab' then
    update public.vocab_cards
       set check_due_at      = case when finished_at is null then p_check_due_at else null end,
           finished_at       = case when finished_at is null and p_finished then now() else finished_at end,
           suspended         = suspended or p_finished or finished_at is not null,
           review_seconds    = coalesce(v_seconds, review_seconds),
           first_reviewed_on = coalesce(first_reviewed_on, v_first),
           updated_at        = now()
     where id = p_card_id and user_id = v_uid;
  elsif p_card_type = 'error' then
    -- mastered and suspended already mean "not in the queue"; a finished card
    -- is both, so every existing query keeps excluding it without change.
    update public.error_review_cards
       set check_due_at      = case when finished_at is null then p_check_due_at else null end,
           finished_at       = case when finished_at is null and p_finished then now() else finished_at end,
           mastered          = mastered or p_finished or finished_at is not null,
           suspended         = suspended or p_finished or finished_at is not null,
           review_seconds    = coalesce(v_seconds, review_seconds),
           first_reviewed_on = coalesce(first_reviewed_on, v_first),
           updated_at        = now()
     where id = p_card_id and user_id = v_uid;
  else
    raise exception 'Invalid card type' using errcode = '22023';
  end if;

  -- The mastery bonus that used to be awarded by mark_error_card_mastered()
  -- when a correct answer removed the card. Marking no longer decides that, so
  -- the bonus is paid here, the moment the card is actually finished.
  if p_card_type = 'error' and p_finished and v_prev_finished is null then
    perform public.award_xp(v_uid, 'practice', 5, 'error_review_mastered', p_card_id,
      'Finished a mistake card in Review');
  end if;

  return v_result || jsonb_build_object(
    'check_due_at', p_check_due_at,
    'finished', coalesce(p_finished, false),
    'review_seconds', v_seconds
  );
end;
$$;

revoke all on function public.apply_review_grade(text, uuid, review_grade, timestamptz, int, numeric, numeric, smallint, smallint, int, int, timestamptz, boolean, int) from public, anon;
grant execute on function public.apply_review_grade(text, uuid, review_grade, timestamptz, int, numeric, numeric, smallint, smallint, int, int, timestamptz, boolean, int) to authenticated;

-- The schema guard enumerates every column and function it expects, so it has
-- to learn about these. It is *patched*, not rewritten: verify_app_schema() is
-- ~17 KB of inventory that other branches also extend, and replacing it
-- wholesale is how a later migration silently drops an earlier branch's
-- additions. Read the live definition, add only what is missing, and leave the
-- rest byte for byte.
do $$
declare
  v_definition text;
  v_target     text;
  v_group      text;
  v_cols       text[];
  v_col        text;
  v_added      boolean;
  v_new_cols   text[] := array['check_due_at', 'finished_at', 'first_reviewed_on', 'review_seconds'];
begin
  select pg_get_functiondef('public.verify_app_schema()'::regprocedure) into v_definition;

  foreach v_target in array array['error_review_cards', 'vocab_cards'] loop
    v_group := substring(v_definition from v_target || '=([^;'']*)');
    if v_group is null then
      raise exception 'verify_app_schema() has no column list for %', v_target;
    end if;

    v_added  := false;
    v_cols   := string_to_array(v_group, ',');
    foreach v_col in array v_new_cols loop
      if not (v_col = any(v_cols)) then
        v_cols  := array_append(v_cols, v_col);
        v_added := true;
      end if;
    end loop;

    if v_added then
      -- Keep the list sorted, so the next diff is readable and the guard's own
      -- output stays stable for the schema check.
      select array_agg(c order by c) into v_cols from unnest(v_cols) as c;
      v_definition := replace(
        v_definition,
        v_target || '=' || v_group,
        v_target || '=' || array_to_string(v_cols, ',')
      );
    end if;
  end loop;

  if position('apply_review_grade|14,' in v_definition) = 0 then
    if position('apply_fsrs_review|11,' in v_definition) = 0 then
      raise exception 'verify_app_schema() function list anchor missing';
    end if;
    v_definition := replace(
      v_definition,
      'apply_fsrs_review|11,',
      'apply_fsrs_review|11,apply_review_grade|14,'
    );
  end if;

  execute v_definition;
end $$;

-- Guards the result: a later migration must not quietly drop a column, the
-- wrapper, or the fact that the wrapper is built on apply_fsrs_review(), or
-- Review would schedule every Good as a ten-minute return again without
-- anything failing.
do $$
declare
  v_missing text[] := '{}';
  v_tbl     text;
  v_col     text;
  v_guard   jsonb;
begin
  foreach v_tbl in array array['error_review_cards', 'vocab_cards'] loop
    foreach v_col in array array['check_due_at', 'finished_at', 'review_seconds', 'first_reviewed_on'] loop
      if not exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = v_tbl and column_name = v_col
      ) then
        v_missing := array_append(v_missing, v_tbl || '.' || v_col);
      end if;
    end loop;
  end loop;

  if cardinality(v_missing) > 0 then
    raise exception 'Review scheduling columns are missing: %', v_missing;
  end if;

  if position('apply_fsrs_review' in pg_get_functiondef('public.apply_review_grade(text, uuid, review_grade, timestamptz, int, numeric, numeric, smallint, smallint, int, int, timestamptz, boolean, int)'::regprocedure)) = 0 then
    raise exception 'apply_review_grade no longer reuses apply_fsrs_review';
  end if;

  -- Only the objects this migration owns: `covered` may be false for an
  -- unrelated reason (another branch's object not yet deployed), and failing
  -- this migration for that would block the work it is meant to do.
  v_guard := public.verify_app_schema();
  if (v_guard->'missing_functions') @> to_jsonb('apply_review_grade'::text) then
    raise exception 'verify_app_schema() does not cover apply_review_grade: %', v_guard->'missing_functions';
  end if;
  if (v_guard->'missing_columns') @> to_jsonb('error_review_cards|check_due_at'::text)
     or (v_guard->'missing_columns') @> to_jsonb('vocab_cards|finished_at'::text) then
    raise exception 'verify_app_schema() does not cover the Review scheduling columns: %', v_guard->'missing_columns';
  end if;
end $$;

notify pgrst, 'reload schema';
