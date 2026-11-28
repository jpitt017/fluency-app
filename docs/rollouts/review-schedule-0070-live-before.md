# Review scheduling and time (0070): live state before the migration

Read-only capture, taken before `supabase-b1-b2/migrations/0070_review_schedule_and_time.sql`
is applied to the live project `ebzmkhrssgnzmixfsuso`. Nothing here was applied
by this capture; no history row was written and no learner data was touched.

## What the migration replaces

| Object | Live before 0070 | Repo 0070 |
|---|---|---|
| `public.apply_fsrs_review(text,uuid,review_grade,timestamptz,int,numeric,numeric,smallint,smallint,int,int)` | Present, 11 arguments, body from `0047_daily_review_cap.sql` (stamps `last_reviewed_on` for error cards) | **Not replaced.** Pinned by `verify_app_schema()` at arity 11. |
| `public.apply_review_grade(...)` | Does not exist | New 14-argument wrapper: calls `apply_fsrs_review(...)` unchanged, then stamps `check_due_at`, `finished_at`, `review_seconds`, `first_reviewed_on`, and the mastered/suspended flags. |
| `public.verify_app_schema()` | Present, 16 787 bytes; no `check_due_at`/`finished_at`/`review_seconds`/`first_reviewed_on`, no `apply_review_grade` in its inventory | **Patched, not rewritten**: the migration reads the live definition and appends only the missing column names (sorted) and the `apply_review_grade|14` entry, then re-asserts `covered = true`. |
| `public.mark_error_card_mastered(uuid,text)` | Present; still callable, no longer called by the rewrite check | Untouched. Kept so nothing that references it breaks; Review no longer removes cards through it. |

## Live `apply_fsrs_review` body (verbatim, before 0070)

Saved so the wrapper's call can be diffed against what production really has.
Key facts confirmed:

- 11 arguments, `security definer`, `set search_path to 'public'`.
- Vocab branch: updates `vocab_cards`, inserts a `vocab_reviews` row, awards XP.
- Error branch: updates `error_review_cards`, sets `last_review_at = now()` and
  `last_reviewed_on = current_date`, awards XP.
- Both branches end with `record_activity()` and return a JSON summary
  (`card_id`, `card_type`, `grade`, `interval_days`, `due_at`, `ladder_step`, `xp`).

```sql
CREATE OR REPLACE FUNCTION public.apply_fsrs_review(p_card_type text, p_card_id uuid, p_grade review_grade, p_due_at timestamp with time zone, p_interval_days integer, p_stability numeric, p_difficulty numeric, p_fsrs_state smallint, p_learning_steps smallint, p_reps integer, p_lapses integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid        uuid := auth.uid();
  v_points     int;
  v_step       smallint;
  v_vocab_item uuid;
  v_cat        error_category;
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  v_points := case p_grade
    when 'again' then 0
    when 'hard'  then 1
    when 'good'  then 2
    when 'easy'  then 3
  end;

  v_step := case
    when p_interval_days >= 60 then 5
    when p_interval_days >= 30 then 4
    when p_interval_days >= 14 then 3
    when p_interval_days >= 7  then 2
    when p_interval_days >= 3  then 1
    else 0
  end;

  if p_card_type = 'vocab' then
    update public.vocab_cards
       set due_at         = p_due_at,
           interval_days  = greatest(0, p_interval_days),
           stability      = greatest(0, p_stability),
           difficulty     = greatest(1, least(10, p_difficulty)),
           fsrs_state     = p_fsrs_state,
           learning_steps = greatest(0, p_learning_steps),
           reps           = greatest(0, p_reps),
           lapses         = greatest(0, p_lapses),
           ladder_step    = v_step,
           last_review_at = now(),
           updated_at     = now()
     where id = p_card_id and user_id = v_uid
    returning vocab_item_id into v_vocab_item;

    if v_vocab_item is null then
      raise exception 'Card not found' using errcode = 'no_data_found';
    end if;

    insert into public.vocab_reviews (user_id, card_id, vocab_item_id, grade, interval_days, due_at)
    values (v_uid, p_card_id, v_vocab_item, p_grade, greatest(0, p_interval_days), p_due_at);

    if v_points > 0 then
      perform public.award_xp(v_uid, 'vocab_review', v_points, 'vocab_item', v_vocab_item,
        format('FSRS review: %s', p_grade));
    end if;
  elsif p_card_type = 'error' then
    update public.error_review_cards
       set due_at         = p_due_at,
           interval_days  = greatest(0, p_interval_days),
           stability      = greatest(0, p_stability),
           difficulty     = greatest(1, least(10, p_difficulty)),
           fsrs_state     = p_fsrs_state,
           learning_steps = greatest(0, p_learning_steps),
           reps           = greatest(0, p_reps),
           lapses         = greatest(0, p_lapses),
           last_review_at = now(),
           last_reviewed_on = current_date,
           updated_at     = now()
     where id = p_card_id and user_id = v_uid
    returning category into v_cat;

    if v_cat is null then
      raise exception 'Error review card not found' using errcode = 'no_data_found';
    end if;

    if v_points > 0 then
      perform public.award_xp(v_uid, 'practice', v_points, 'error_review_card', p_card_id,
        format('Error FSRS (%s): %s', v_cat, p_grade));
    end if;
  else
    raise exception 'Invalid card type' using errcode = '22023';
  end if;

  perform public.record_activity(v_uid);

  return jsonb_build_object(
    'card_id', p_card_id,
    'card_type', p_card_type,
    'grade', p_grade,
    'interval_days', greatest(0, p_interval_days),
    'due_at', p_due_at,
    'ladder_step', v_step,
    'xp', v_points
  );
end;
$function$
```

## Apply procedure (when approved)

One `execute_query`, per `docs/CONTENT_PIPELINE.md` §3.1: the reviewed file's
SQL and the numeric history row (`0070`, name
`review_schedule_and_time`) in the same statement. No timestamp version, no
later hand correction.
