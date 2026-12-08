-- 0104 compatibility, both directions: the reads that signed-out pages make
-- with the anon key must succeed. CI runs this file twice: before 0104 (the new
-- app against the previous schema) and after 0104 (the previous app against the
-- new schema). The app code is unchanged by 0104, so the same reads are
-- required in both states. A failing read names the relation.
--
-- Reads and their callers (see tests/unit/anon-privilege-reduction-0104.test.mjs):
--   placement_questions_safe, placement_texts_safe  /onboarding/placement
--   syllabus_week_details_safe                      /week/[n] (learner-week.ts)
--   syllabus_checkpoints, syllabus_weeks            lib/curriculum/syllabus.ts
--   listening_audio_trials                          lib/curriculum/load-listening-audio.ts
--   courses, modules, badges, lessons, lesson_blocks, ... public content policies

create or replace function pg_temp.as_anon(stmt text) returns text
language plpgsql as $$
declare result text;
begin
  set local role anon;
  begin
    execute stmt;
    result := null;
  exception when others then
    result := sqlstate || ': ' || sqlerrm;
  end;
  reset role;
  return result;
end $$;

do $$
declare
  rel text;
  failures text := '';
  err text;
begin
  foreach rel in array array[
    'placement_questions_safe', 'placement_texts_safe', 'syllabus_week_details_safe',
    'syllabus_checkpoints', 'syllabus_weeks', 'listening_audio_trials',
    'courses', 'modules', 'badges', 'lessons', 'lesson_blocks', 'content_inputs',
    'speaking_tasks', 'vocab_decks', 'vocab_items', 'writing_tasks',
    'syllabus_course', 'syllabus_stages', 'syllabus_skill_ladders',
    'syllabus_vocab_items', 'syllabus_weekly_tasks'
  ] loop
    err := pg_temp.as_anon(format('select 1 from public.%I limit 1', rel));
    if err is not null then
      failures := failures || format(E'\n  %s: %s', rel, err);
    end if;
  end loop;
  if failures <> '' then
    raise exception 'signed-out anon reads failed:%', failures;
  end if;
  raise notice 'signed-out anon reads: all allowed relations readable';
end $$;
