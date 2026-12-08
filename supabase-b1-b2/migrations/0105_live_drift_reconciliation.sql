-- ============================================================================
-- 0105: reconcile five live-drift functions with the repo (Session D, Task 23).
--
-- Owner decisions, 2026-12-08. The findings are in docs/rollouts/live-drift-report.md
-- and the live definitions this migration starts from are in
-- docs/rollouts/0105-live-capture.md (read-only pg_proc and pg_get_functiondef).
--
--   1. complete_checkpoint: DROPPED on live and in replay. No caller exists in any
--      app version (git history of src, lib, components, app and scripts, over
--      every fetched ref). Live is SECURITY DEFINER and awards 150 XP from caller-supplied
--      scores, with no ownership or once-per-checkpoint check. Dropping it removes
--      an RPC no deployed app calls.
--   2. evaluate_badges: the repo now matches live. SECURITY DEFINER, auth guard,
--      pinned search_path. Live behaviour does not change. Callers ignore the RPC
--      error; the repo's old INVOKER version would fail silently for any badge.
--   3. reward_lesson_completion: the output gate is restored on live. Streak credit
--      (record_activity) runs only when new.output_submitted is true, as in the
--      repo body from 0015. Owner decision: live changes, so a completion without
--      a speaking or writing attempt no longer advances the streak. The XP,
--      skill and enrollment updates are unchanged.
--   4. review_vocab_card: the live definition is written into the repo. Fixed
--      1/3/7/14/30/60-day ladder, SECURITY DEFINER, auth guard. No behaviour
--      change. No app caller reads it.
--   5. import_modules: NOT changed here. Live stays SECURITY INVOKER with no
--      anon or authenticated EXECUTE. The repo's 0018 definition stays as it is.
--      Recorded in the drift report only; do not change live.
--
-- Rules: every CREATE OR REPLACE below sets search_path = pg_catalog, public,
-- pg_temp. There are no GRANT or REVOKE statements. CREATE OR REPLACE keeps the
-- owner and the existing EXECUTE grants, so no privilege is added or removed,
-- and no rolling-deploy grant changes.
--
-- Replay safety: re-running this file is a no-op. The DROP uses IF EXISTS, and each
-- CREATE OR REPLACE body is identical to the one already in place. The post-check
-- at the end aborts the migration if the result is not the reconciled state.
-- ============================================================================

-- 1. complete_checkpoint: dropped. Signature as on live.
drop function if exists public.complete_checkpoint(text, jsonb, integer, integer, uuid, uuid);

-- 2. evaluate_badges: live definition (SECURITY DEFINER, auth guard).
create or replace function public.evaluate_badges()
returns setof text
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare b public.badges; earned boolean; v_score numeric;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = 'insufficient_privilege';
  end if;
  for b in select * from public.badges loop
    continue when exists (select 1 from public.user_badges ub where ub.user_id = auth.uid() and ub.badge_id = b.id);
    earned := false;
    case b.criteria ->> 'type'
      when 'speaking_seconds' then
        earned := exists (select 1 from public.speaking_attempts sa where sa.user_id = auth.uid() and sa.status = 'evaluated' and coalesce(sa.duration_seconds, 0) >= coalesce((b.criteria ->> 'seconds')::int, 120));
      when 'writing_tasks' then
        earned := (select count(*) from public.writing_submissions ws where ws.user_id = auth.uid() and ws.status = 'evaluated') >= coalesce((b.criteria ->> 'count')::int, 1);
      when 'streak_days' then
        select streak_days into v_score from public.profiles where id = auth.uid();
        earned := coalesce(v_score, 0) >= coalesce((b.criteria ->> 'days')::int, 7);
      when 'collocations' then
        earned := (select count(*) from public.vocab_reviews vr where vr.user_id = auth.uid() and vr.grade in ('good','easy')) >= coalesce((b.criteria ->> 'count')::int, 100);
      else earned := false;
    end case;
    if earned then
      insert into public.user_badges (user_id, badge_id) values (auth.uid(), b.id) on conflict do nothing;
      perform public.award_xp(auth.uid(), 'badge', b.xp_reward, 'badge', b.id, b.title);
      return next b.code;
    end if;
  end loop;
end; $$;

-- 3. reward_lesson_completion: repo 0015 body (output gate), pinned search_path.
create or replace function public.reward_lesson_completion()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_lesson public.lessons;
begin
  if new.status <> 'completed' or coalesce(old.status, 'not_started'::progress_status) = 'completed' then
    return new;
  end if;

  select * into v_lesson from public.lessons where id = new.lesson_id;
  if not found then
    return new;
  end if;

  perform public.award_xp(new.user_id, 'lesson', v_lesson.xp_reward, 'lesson', v_lesson.id, v_lesson.title);
  perform public.touch_skill(new.user_id, v_lesson.primary_skill, 2.5, v_lesson.xp_reward);

  -- Output before progress: streak advances only when output is submitted.
  if coalesce(new.output_submitted, false) then
    perform public.record_activity(new.user_id);
  end if;

  update public.enrollments e
     set current_lesson_number = greatest(e.current_lesson_number, v_lesson.lesson_number + 1)
   where e.user_id = new.user_id
     and e.course_id = v_lesson.course_id;

  return new;
end;
$$;

-- 4. review_vocab_card: live definition (fixed ladder, SECURITY DEFINER).
create or replace function public.review_vocab_card(
  p_card_id uuid,
  p_grade   review_grade
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_card public.vocab_cards;
  v_ladder int[] := array[1,3,7,14,30,60];
  v_step smallint; v_interval int; v_ease numeric(3,2); v_lapses int; v_due timestamptz; v_points int;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = 'insufficient_privilege';
  end if;

  select * into v_card from public.vocab_cards where id = p_card_id and user_id = auth.uid();
  if not found then raise exception 'Card not found' using errcode = 'no_data_found'; end if;

  v_step := v_card.ladder_step; v_ease := v_card.ease; v_lapses := v_card.lapses;
  case p_grade
    when 'again' then v_step := 0; v_interval := 1; v_ease := greatest(1.30, v_ease - 0.20); v_lapses := v_lapses + 1; v_points := 0;
    when 'hard' then v_step := greatest(0, v_step); v_interval := greatest(1, v_ladder[least(v_step + 1, 6)] / 2); v_ease := greatest(1.30, v_ease - 0.05); v_points := 1;
    when 'good' then v_step := least(v_step + 1, 5); v_interval := v_ladder[v_step + 1]; v_points := 2;
    when 'easy' then v_step := least(v_step + 2, 5); v_interval := v_ladder[v_step + 1]; v_ease := least(3.50, v_ease + 0.10); v_points := 3;
  end case;

  v_due := now() + make_interval(days => v_interval);
  update public.vocab_cards
     set ladder_step = v_step, interval_days = v_interval, ease = v_ease, lapses = v_lapses,
         reps = reps + 1, due_at = v_due, updated_at = now()
   where id = v_card.id;

  insert into public.vocab_reviews (user_id, card_id, vocab_item_id, grade, interval_days, due_at)
  values (v_card.user_id, v_card.id, v_card.vocab_item_id, p_grade, v_interval, v_due);

  if v_points > 0 then
    perform public.award_xp(v_card.user_id, 'vocab_review', v_points, 'vocab_item', v_card.vocab_item_id, format('Reviewed: %s', p_grade));
  end if;
  perform public.record_activity(v_card.user_id);

  return jsonb_build_object('card_id', v_card.id, 'grade', p_grade, 'ladder_step', v_step,
    'interval_days', v_interval, 'due_at', v_due, 'xp', v_points);
end; $$;

-- 5. import_modules: intentionally not touched (see decision 5 above).

-- Post-check: the reconciled state, or abort. Runs on a fresh replay and on a re-apply.
do $$
begin
  if to_regprocedure('public.complete_checkpoint(text,jsonb,integer,integer,uuid,uuid)') is not null then
    raise exception '0105: public.complete_checkpoint still exists';
  end if;
  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('evaluate_badges', 'review_vocab_card', 'reward_lesson_completion')
      and (
        not p.prosecdef
        or coalesce(p.proconfig, '{}'::text[]) is distinct from array['search_path=pg_catalog, public, pg_temp']
      )
  ) then
    raise exception '0105: a reconciled function is not SECURITY DEFINER with the pinned search_path';
  end if;
  if not exists (
    select 1
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_proc p on p.oid = t.tgfoid
    where c.relname = 'lesson_progress'
      and t.tgname = 'lesson_progress_reward'
      and p.proname = 'reward_lesson_completion'
      and not t.tgisinternal
  ) then
    raise exception '0105: lesson_progress_reward trigger is missing or not bound to reward_lesson_completion';
  end if;
end $$;
