\set ON_ERROR_STOP on
-- 0105 (live-drift reconciliation): the definitions, the grants and the behaviour
-- that the owner's five decisions depend on. Run after 0105 on a disposable replay.
-- Everything runs in one transaction and rolls back, so no rows are left behind.

begin;

-- 1. complete_checkpoint is gone, under any signature.
do $$
begin
  if exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'complete_checkpoint'
  ) then
    raise exception '0105: public.complete_checkpoint still exists';
  end if;
end $$;

-- 2. Definitions: SECURITY DEFINER, the pinned search_path, the live body md5s,
--    and no PUBLIC EXECUTE. The md5s are md5(prosrc) as Postgres stores it.
do $$
declare
  r record;
  v_expected jsonb := '{
    "evaluate_badges": "fc85ce5b98f95a1d03383cf75856ddb1",
    "review_vocab_card": "d7fd68fa93e6d996526b84b5f92e3564",
    "reward_lesson_completion": "58102e85d8c0be0bb384ee24c6da5d2b"
  }'::jsonb;
  v_seen int := 0;
begin
  for r in
    select p.proname, p.prosecdef, p.proconfig, p.proacl, p.oid, md5(p.prosrc) as body_md5
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('evaluate_badges', 'review_vocab_card', 'reward_lesson_completion')
  loop
    v_seen := v_seen + 1;
    if not r.prosecdef then
      raise exception '0105: % is not SECURITY DEFINER', r.proname;
    end if;
    if r.proconfig is distinct from array['search_path=pg_catalog, public, pg_temp'] then
      raise exception '0105: % search_path is %, expected the pinned value', r.proname, r.proconfig;
    end if;
    if r.body_md5 <> v_expected ->> r.proname then
      raise exception '0105: % body md5 is %, expected %', r.proname, r.body_md5, v_expected ->> r.proname;
    end if;
    if exists (
      select 1 from aclexplode(coalesce(r.proacl, acldefault('f', r.oid))) a
      where a.grantee = 0 and a.privilege_type = 'EXECUTE'
    ) then
      raise exception '0105: % grants EXECUTE to PUBLIC', r.proname;
    end if;
  end loop;
  if v_seen <> 3 then
    raise exception '0105: expected 3 reconciled functions, found %', v_seen;
  end if;
end $$;

-- 3. Grants: anon has no EXECUTE on any of them. The two the app calls are
--    executable by authenticated, as they are on live.
do $$
begin
  if has_function_privilege('anon', 'public.evaluate_badges()', 'EXECUTE')
     or has_function_privilege('anon', 'public.review_vocab_card(uuid,review_grade)', 'EXECUTE')
     or has_function_privilege('anon', 'public.reward_lesson_completion()', 'EXECUTE') then
    raise exception '0105: anon can execute a reconciled function';
  end if;
  if not has_function_privilege('authenticated', 'public.evaluate_badges()', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.review_vocab_card(uuid,review_grade)', 'EXECUTE') then
    raise exception '0105: authenticated lost EXECUTE on an app RPC';
  end if;
end $$;

-- 4. The reward trigger is still bound to the reconciled function.
do $$
begin
  if not exists (
    select 1
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_proc p on p.oid = t.tgfoid
    where c.relname = 'lesson_progress' and t.tgname = 'lesson_progress_reward'
      and p.proname = 'reward_lesson_completion' and not t.tgisinternal
  ) then
    raise exception '0105: lesson_progress_reward is not bound to reward_lesson_completion';
  end if;
end $$;

-- 5. Behaviour as a learner. Two users: one for the vocab ladder and badges,
--    one for each side of the streak gate.
do $$
declare
  u1 uuid := gen_random_uuid();
  u2 uuid := gen_random_uuid();
  u3 uuid := gen_random_uuid();
  v_item uuid;
  v_card uuid;
  v_other_card uuid;
  v_res jsonb;
  v_badge_codes text[];
  v_course uuid;
  v_module uuid;
  v_lesson_free uuid;
  v_lesson_gated uuid;
  v_streak int;
  v_user_badges int;
begin
  -- Seeded content this test depends on.
  select id into v_item from public.vocab_items order by id limit 1;
  if v_item is null then raise exception '0105 test: no vocab_items seeded'; end if;
  -- The replay has no course content (it is imported by the app), so create a
  -- minimal course, module and two lessons. They roll back with the transaction.
  insert into public.courses (slug, title, description, total_hours)
    values ('0105-test-course', '0105 test course', 'test only', 1)
    returning id into v_course;
  insert into public.modules (course_id, module_number, title, summary, lesson_start, lesson_end, vocabulary_topic)
    values (v_course, 901, '0105 test module', 'test only', 901, 902, 'test')
    returning id into v_module;
  insert into public.lessons (course_id, module_id, lesson_number, module_lesson_number, title, objective, can_do, primary_skill, output_required)
    values (v_course, v_module, 901, 1, '0105 lesson without output', 'test', 'test', 'grammar', false),
           (v_course, v_module, 902, 2, '0105 lesson with output', 'test', 'test', 'grammar', false);
  select id into v_lesson_free from public.lessons where course_id = v_course and lesson_number = 901;
  if v_lesson_free is null then raise exception '0105 test: test lesson was not created'; end if;

  insert into auth.users (id, aud, role, email) values
    (u1, 'authenticated', 'authenticated', '0105-u1@example.test'),
    (u2, 'authenticated', 'authenticated', '0105-u2@example.test'),
    (u3, 'authenticated', 'authenticated', '0105-u3@example.test');

  -- 5a. review_vocab_card: the live ladder 1, 3, 7, 14, 30, 60 (no behaviour change).
  insert into public.vocab_cards (user_id, vocab_item_id, card_kind) values (u1, v_item, 'definition')
    returning id into v_card;
  insert into public.vocab_cards (user_id, vocab_item_id, card_kind) values (u2, v_item, 'definition')
    returning id into v_other_card;

  perform set_config('request.jwt.claim.sub', u1::text, true);
  set local role authenticated;
  v_res := public.review_vocab_card(v_card, 'good');
  reset role;
  if (v_res ->> 'ladder_step')::int <> 1 or (v_res ->> 'interval_days')::int <> 3 or (v_res ->> 'xp')::int <> 2 then
    raise exception '0105: good from step 0 should be step 1, 3 days, 2 XP; got %', v_res;
  end if;

  perform set_config('request.jwt.claim.sub', u1::text, true);
  set local role authenticated;
  v_res := public.review_vocab_card(v_card, 'easy');
  reset role;
  if (v_res ->> 'ladder_step')::int <> 3 or (v_res ->> 'interval_days')::int <> 14 then
    raise exception '0105: easy from step 1 should be step 3, 14 days; got %', v_res;
  end if;

  perform set_config('request.jwt.claim.sub', u1::text, true);
  set local role authenticated;
  v_res := public.review_vocab_card(v_card, 'again');
  reset role;
  if (v_res ->> 'ladder_step')::int <> 0 or (v_res ->> 'interval_days')::int <> 1 or (v_res ->> 'xp')::int <> 0 then
    raise exception '0105: again should reset to step 0, 1 day, 0 XP; got %', v_res;
  end if;

  -- Another learner cannot grade u1's card.
  perform set_config('request.jwt.claim.sub', u2::text, true);
  set local role authenticated;
  begin
    perform public.review_vocab_card(v_card, 'good');
    raise exception '0105: a learner reviewed another learner''s card';
  exception when no_data_found then
    null;
  end;
  reset role;

  -- 5b. evaluate_badges runs as the learner and awards a badge. Under the old
  --     INVOKER body this insert into user_badges failed silently.
  insert into public.badges (code, title, description, icon, criteria, xp_reward)
    values ('0105-test-streak', 'Test streak', 'test only', 'x', '{"type":"streak_days","days":7}', 5);
  update public.profiles set streak_days = 7 where id = u1;

  perform set_config('request.jwt.claim.sub', u1::text, true);
  set local role authenticated;
  select coalesce(array_agg(code), '{}') into v_badge_codes from public.evaluate_badges() as code;
  reset role;
  if not ('0105-test-streak' = any (v_badge_codes)) then
    raise exception '0105: evaluate_badges did not award the streak badge; returned %', v_badge_codes;
  end if;
  select count(*) into v_user_badges from public.user_badges ub
    join public.badges b on b.id = ub.badge_id
   where ub.user_id = u1 and b.code = '0105-test-streak';
  if v_user_badges <> 1 then
    raise exception '0105: expected one user_badges row for the test badge, found %', v_user_badges;
  end if;

  -- 5c. complete_checkpoint is not callable at all.
  perform set_config('request.jwt.claim.sub', u1::text, true);
  set local role authenticated;
  begin
    perform public.complete_checkpoint('any-code', '{"speaking":90}'::jsonb, 0, 0, null, null);
    raise exception '0105: complete_checkpoint is still callable';
  exception when undefined_function then
    null;
  end;
  reset role;

  -- 5d. The output gate: a completion without output does not advance the streak;
  --     a completion with output_submitted does (the repo 0015 behaviour, now live).
  select streak_days into v_streak from public.profiles where id = u2;
  insert into public.lesson_progress (user_id, lesson_id, status, output_submitted, completed_at)
    values (u2, v_lesson_free, 'completed', false, now());
  select streak_days into v_streak from public.profiles where id = u2;
  if v_streak <> 0 then
    raise exception '0105: completion without output advanced the streak to %', v_streak;
  end if;

  select id into v_lesson_gated from public.lessons where course_id = v_course and lesson_number = 902;
  insert into public.lesson_progress (user_id, lesson_id, status, output_submitted, completed_at)
    values (u3, v_lesson_gated, 'completed', true, now());
  select streak_days into v_streak from public.profiles where id = u3;
  if v_streak < 1 then
    raise exception '0105: completion with output did not advance the streak (streak %)', v_streak;
  end if;
end $$;

do $$ begin
  raise notice '0105: complete_checkpoint dropped; definitions, pins and md5s as expected; grants as expected; ladder, badge award, streak gate and the no-call check behave as expected';
end $$;

rollback;
