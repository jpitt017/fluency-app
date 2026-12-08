-- ============================================================================
-- 0104: reduce the anon role to what signed-out pages actually read.
--
-- Session D item 2. Live evidence (read-only, 2026-12-08):
--   * Every public table has RLS enabled, so anon table grants were defence in
--     depth for the learner tables: they had no anon policy and were denied.
--     The real exposure was the seven *_safe views. They are owned by postgres
--     without security_invoker, so they bypass base-table RLS, and anon held
--     SELECT, INSERT, UPDATE and DELETE on all seven. A trial on a disposable
--     copy showed an anon UPDATE and DELETE reaching base rows through them.
--   * anon held EXECUTE on 18 SECURITY DEFINER functions (plus non-definer
--     RPCs that are left alone here; see the list at the end of this header).
--
-- What this migration does, in order:
--   1. Revokes every table and view privilege from anon in schema public.
--   2. Restores SELECT only where a signed-out page reads the relation:
--        - the 18 tables that carry an anon SELECT policy (content and the
--          syllabus reads that are public by design);
--        - placement_questions_safe and placement_texts_safe (/onboarding/placement,
--          lib/b1b2/data.ts);
--        - syllabus_week_details_safe (/week/[n], lib/curriculum/learner-week.ts
--          line 120, which has no user guard).
--      Not restored: syllabus_input_items_safe (its only reader is
--      /api/week/reading/gloss, which returns 401 without a user), the three
--      syllabus views no code reads (assessments, grammar items, checkpoint
--      items), and every learner table (profiles, enrollments, attempts, ...).
--   3. Revokes EXECUTE from PUBLIC and anon on the 16 definer functions that
--      anon could call and that no signed-out path needs. The seven trigger
--      functions are included: a trigger is checked for EXECUTE only when it
--      is created, not when it fires, so the auth.users signup trigger keeps
--      working (tests/database/anon-grants-0104.sql proves it).
--   4. Keeps anon EXECUTE on is_staff(). It is referenced by the anon policy on
--      placement_questions and returns false for a null uid. is_teacher() is
--      revoked as well: 0015 revoked it from anon and 0024 granted it to
--      authenticated only, so an anon grant on live is drift from the repo. No
--      anon-role policy references is_teacher(), so revoking it changes no read.
--   5. Changes the postgres default ACL for tables in schema public so that
--      tables created later get no anon privileges.
--   6. Post-checks: aborts the migration if any definer function other than
--      is_staff is executable by anon, or if any public relation
--      other than the allowlist has any anon privilege, or if an allowlisted
--      relation has a write privilege for anon.
--
-- Not changed here (documented follow-ups, see docs/rollouts/0103-0104-security-hardening.md):
--   * Non-definer public functions that anon can execute: get_lesson,
--     get_curriculum_outline, get_checkpoint, get_due_cards, get_learner_dashboard,
--     build_weekly_report, get_ai_observability_summary, and others. They run
--     with anon's rights, so RLS applies, but several look like signed-out
--     content reads and need their own review before any grant changes.
--   * Sequence privileges for anon (a default of the Supabase platform).
--   * Objects created by supabase_admin, whose default ACL also grants anon.
--
-- Compatibility: additive reads are unchanged. Every write anon could make was
-- either denied by RLS already (no anon write policy exists) or came through the
-- views proven writable above. The old app and the new schema, and the new app
-- and the old schema, are both exercised by tests/database/anon-signed-out-reads.sql
-- (run before and after this file in CI) and tests/unit/anon-privilege-reduction-0104.test.mjs.
-- ============================================================================

-- 1. Start from zero for anon on every table and view in public.
revoke all on all tables in schema public from anon;

-- 2. Restore only the reads that signed-out pages make.
grant select on
  public.badges,
  public.content_inputs,
  public.courses,
  public.lesson_blocks,
  public.lessons,
  public.listening_audio_trials,
  public.modules,
  public.speaking_tasks,
  public.syllabus_checkpoints,
  public.syllabus_course,
  public.syllabus_skill_ladders,
  public.syllabus_stages,
  public.syllabus_vocab_items,
  public.syllabus_weekly_tasks,
  public.syllabus_weeks,
  public.vocab_decks,
  public.vocab_items,
  public.writing_tasks,
  public.placement_questions_safe,
  public.placement_texts_safe,
  public.syllabus_week_details_safe
to anon;

-- 3. Definer functions that anon must not execute. Guarded by to_regprocedure:
--    complete_checkpoint exists on live only (see 0103's header), so a fresh
--    replay skips it. A revoke is idempotent, so re-running this is safe.
do $$
declare
  fn text;
  fns text[] := array[
    'complete_checkpoint(text,jsonb,integer,integer,uuid,uuid)',
    'enforce_output_before_progress()',
    'evaluate_badges()',
    'get_ai_eval_cache(text)',
    'handle_new_user()',
    'import_curriculum_preference()',
    'is_teacher()',
    'record_activity(uuid,date)',
    'reveal_error_card_hint(uuid)',
    'review_vocab_card(uuid,review_grade)',
    'reward_checkpoint()',
    'reward_lesson_completion()',
    'reward_speaking_attempt()',
    'reward_writing_submission()',
    'set_ai_eval_cache(text,text,text,jsonb)',
    'teacher_get_roster()',
    'teacher_submit_review(text,uuid,text,text,text,text)'
  ];
begin
  foreach fn in array fns loop
    if to_regprocedure('public.' || fn) is not null then
      execute format('revoke execute on function public.%s from public, anon', fn);
    end if;
  end loop;
end $$;

-- 5. Future tables created by postgres in schema public get no anon privileges.
alter default privileges for role postgres in schema public revoke all on tables from anon;

-- 6. Post-checks.
do $$
declare
  allowed text[] := array[
    'badges', 'content_inputs', 'courses', 'lesson_blocks', 'lessons',
    'listening_audio_trials', 'modules', 'speaking_tasks', 'syllabus_checkpoints',
    'syllabus_course', 'syllabus_skill_ladders', 'syllabus_stages',
    'syllabus_vocab_items', 'syllabus_weekly_tasks', 'syllabus_weeks',
    'vocab_decks', 'vocab_items', 'writing_tasks',
    'placement_questions_safe', 'placement_texts_safe', 'syllabus_week_details_safe'
  ];
  offending text;
begin
  -- 6a. Definer functions anon can still run (is_staff is the one kept exception).
  select string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text)
    into offending
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosecdef
     and p.proname <> 'is_staff'
     and has_function_privilege('anon', p.oid, 'EXECUTE');
  if offending is not null then
    raise exception '0104: anon can still execute SECURITY DEFINER functions: %', offending;
  end if;

  -- 6b. Relations anon can read or write that are not on the allowlist.
  select string_agg(c.relname, ', ' order by c.relname) into offending
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
     and not (c.relname = any (allowed))
     and (has_table_privilege('anon', c.oid, 'SELECT')
       or has_table_privilege('anon', c.oid, 'INSERT')
       or has_table_privilege('anon', c.oid, 'UPDATE')
       or has_table_privilege('anon', c.oid, 'DELETE')
       or has_table_privilege('anon', c.oid, 'TRUNCATE')
       or has_table_privilege('anon', c.oid, 'REFERENCES')
       or has_table_privilege('anon', c.oid, 'TRIGGER'));
  if offending is not null then
    raise exception '0104: anon still holds privileges on: %', offending;
  end if;

  -- 6c. Allowlisted relations are read-only for anon.
  select string_agg(c.relname, ', ' order by c.relname) into offending
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
     and c.relname = any (allowed)
     and (has_table_privilege('anon', c.oid, 'INSERT')
       or has_table_privilege('anon', c.oid, 'UPDATE')
       or has_table_privilege('anon', c.oid, 'DELETE')
       or has_table_privilege('anon', c.oid, 'TRUNCATE')
       or has_table_privilege('anon', c.oid, 'REFERENCES')
       or has_table_privilege('anon', c.oid, 'TRIGGER'));
  if offending is not null then
    raise exception '0104: anon can still write to: %', offending;
  end if;
end $$;
