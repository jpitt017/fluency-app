# 0105 live capture (read-only, 2026-12-08)

Captured before 0105 was written, as the rules require for any migration that replaces a function.
Live project `ebzmkhrssgnzmixfsuso`. Read with `SELECT` on `pg_proc` (`prosrc`, `prosecdef`,
`proconfig`, `proacl`, `pg_get_function_result`, dependents from `pg_depend`) and `pg_get_functiondef`.
No write, no trial SQL.

Each block below is `pg_proc.prosrc` exactly: the text between `AS $function$` and `$function$`.
The `md5` is `md5(prosrc)`. The check in `tests/unit/live-drift-0105.test.mjs` recomputes these.

| function | security (live) | proconfig (live) | EXECUTE on live | dependents | prosrc length | md5 |
|---|---|---|---|---|---|---|
| `complete_checkpoint(text,jsonb,integer,integer,uuid,uuid)` | DEFINER | search_path pinned by 0103 | authenticated, service_role (no PUBLIC, no anon) | 0 | 1440 | `a466be7925cf35a45f1baa82d0bc21a5` |
| `evaluate_badges()` | DEFINER | search_path pinned by 0103 | authenticated, service_role | 0 | 1575 | `fc85ce5b98f95a1d03383cf75856ddb1` |
| `reward_lesson_completion()` (trigger) | DEFINER | search_path pinned by 0103 | authenticated, service_role | 1 (trigger `lesson_progress_reward`) | 746 | `ca095276b9b26c8e28fdbc8705c82f60` |
| `review_vocab_card(uuid,review_grade)` | DEFINER | search_path pinned by 0103 | authenticated, service_role | 0 | 1999 | `d7fd68fa93e6d996526b84b5f92e3564` |

`import_modules(jsonb)` is not captured here because 0105 does not change it.

## `complete_checkpoint(text,jsonb,integer,integer,uuid,uuid)`

- prosrc md5: `a466be7925cf35a45f1baa82d0bc21a5`
- prosrc length: 1440

```sql

declare
  v_uid uuid := auth.uid(); v_checkpoint uuid; v_total numeric; v_band text; v_attempt uuid; v_result jsonb;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode='28000'; end if;
  select id into v_checkpoint from public.checkpoints where code=p_code;
  if v_checkpoint is null then raise exception 'Unknown checkpoint: %', p_code using errcode='22023'; end if;
  select round(avg(value::numeric),1) into v_total from jsonb_each_text(coalesce(p_scores,'{}'::jsonb));
  v_band := case when v_total is null then 'ungraded' when v_total >= 80 then 'strong' when v_total >= 65 then 'on_track' else 'needs_work' end;
  v_result := jsonb_build_object('overall',v_total,'band',v_band,'quiz_correct',p_quiz_correct,'quiz_total',p_quiz_total,
    'quiz_percent', case when p_quiz_total>0 then round(100.0*p_quiz_correct/p_quiz_total) else null end);
  insert into public.checkpoint_attempts (user_id, checkpoint_id, status, speaking_attempt_id, writing_submission_id, scores, result, started_at, completed_at)
  values (v_uid, v_checkpoint, 'evaluated', p_speaking_attempt_id, p_writing_submission_id, coalesce(p_scores,'{}'::jsonb), v_result, now(), now())
  returning id into v_attempt;
  perform public.award_xp(v_uid, 'checkpoint', 150, 'checkpoint_attempt', v_attempt, (select title from public.checkpoints where id=v_checkpoint));
  return jsonb_build_object('attempt_id',v_attempt,'result',v_result);
end;
```

## `evaluate_badges()`

- prosrc md5: `fc85ce5b98f95a1d03383cf75856ddb1`
- prosrc length: 1575

```sql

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
end; ```

## `reward_lesson_completion()`

- prosrc md5: `ca095276b9b26c8e28fdbc8705c82f60`
- prosrc length: 746

```sql

declare v_lesson public.lessons;
begin
  if new.status <> 'completed' or coalesce(old.status, 'not_started'::progress_status) = 'completed' then
    return new;
  end if;
  select * into v_lesson from public.lessons where id = new.lesson_id;
  if not found then return new; end if;
  perform public.award_xp(new.user_id, 'lesson', v_lesson.xp_reward, 'lesson', v_lesson.id, v_lesson.title);
  perform public.touch_skill(new.user_id, v_lesson.primary_skill, 2.5, v_lesson.xp_reward);
  perform public.record_activity(new.user_id);
  update public.enrollments e
     set current_lesson_number = greatest(e.current_lesson_number, v_lesson.lesson_number + 1)
   where e.user_id = new.user_id and e.course_id = v_lesson.course_id;
  return new;
end; ```

## `review_vocab_card(uuid,review_grade)`

- prosrc md5: `d7fd68fa93e6d996526b84b5f92e3564`
- prosrc length: 1999

```sql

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
end; ```
