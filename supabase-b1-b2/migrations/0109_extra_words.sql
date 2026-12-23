-- 0109: extra words in Review, the extra listening and reading log, review time
-- per day, and storage for outside test results (task 49, session D).
--
-- Additive only. Five new tables, eight new learner/server functions, one
-- teacher summary function and two trigger functions. No existing table, policy,
-- grant or function signature changes. Two existing functions are patched in
-- place by exact anchor, as 0107 did: delete_my_learning_data() gains one marked
-- block, and verify_app_schema() learns the new names.
--
-- Old app + this schema: the old app never names these objects.
-- New app + old schema: every caller treats a missing table or function as "not
-- available yet" and hides the feature.
--
-- Not a live apply path: only the reviewed-migration workflow applies this file.

-- 0. Preconditions -----------------------------------------------------------
do $$
begin
  if to_regprocedure('public.guard_pending_data_deletion_row()') is null
     or to_regprocedure('public.is_teacher()') is null
     or to_regprocedure('public.award_xp(uuid, xp_source, int, text, uuid, text)') is null
     or to_regprocedure('public.record_activity(uuid, date)') is null then
    raise exception '0109 needs the functions from 0003, 0015 and 0081';
  end if;
end $$;

-- 1. Settings ----------------------------------------------------------------
-- The weekly limits as data, so lowering them needs no new code. The checks
-- keep them at or below 15 and 5 whatever is written here.
create table if not exists public.extra_word_settings (
  singleton boolean primary key default true check (singleton),
  weekly_limit smallint not null default 15,
  weekly_saved_limit smallint not null default 5,
  constraint extra_word_settings_weekly_check check (weekly_limit between 0 and 15),
  constraint extra_word_settings_saved_check check (weekly_saved_limit between 0 and 5)
);
insert into public.extra_word_settings (singleton) values (true) on conflict (singleton) do nothing;
alter table public.extra_word_settings enable row level security;
revoke all on table public.extra_word_settings from public, anon, authenticated, service_role;
grant select on table public.extra_word_settings to authenticated, service_role;
drop policy if exists "extra word settings read" on public.extra_word_settings;
create policy "extra word settings read" on public.extra_word_settings
  for select to authenticated using (true);

-- The week the limit counts: Monday to Sunday, Spanish time.
create or replace function public.extra_word_week(p_at timestamptz default now())
returns date language sql stable set search_path = pg_catalog, public, pg_temp
as $$ select date_trunc('week', p_at at time zone 'Europe/Madrid')::date $$;
revoke all on function public.extra_word_week(timestamptz) from public, anon;
grant execute on function public.extra_word_week(timestamptz) to authenticated, service_role;

-- 2. A learner's extra words -------------------------------------------------
-- Words to know and saved words together, one row per learner and word. The
-- unique key is what stops the same word making two cards.
--
--   status     active    in Review
--              waiting   the week's limit is used; it goes in next week
--              unticked  the learner said no (kept for the pilot report)
--              reported  hidden after "Report this card"
--              removed   a saved word the learner took out: its text is wiped
--   counted_week  the week this word used one of the places. It stays when a
--              word that has already been reviewed is unticked or removed, so
--              the places cannot be reused by swapping words.
--   text_start, text_end  where a saved word or phrase stands in its text, as
--              word numbers, so tapping it again opens the same card.
create table if not exists public.learner_extra_words (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  source text not null,
  week_number smallint not null,
  skill text not null,
  word_key text not null,
  term text not null,
  sentence text not null default '',
  text_start smallint,
  text_end smallint,
  meaning text,
  meaning_es text,
  meaning_source text,
  meaning_requested_at timestamptz,
  status text not null,
  counted_week date,
  due_at timestamptz not null default now(),
  interval_days int not null default 0,
  stability numeric not null default 0,
  difficulty numeric not null default 0,
  fsrs_state smallint not null default 0,
  learning_steps smallint not null default 0,
  reps int not null default 0,
  lapses int not null default 0,
  last_review_at timestamptz,
  last_reviewed_on date,
  first_reviewed_on date,
  check_due_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint learner_extra_words_source_check check (source in ('words_to_know', 'personal')),
  constraint learner_extra_words_week_check check (week_number between 1 and 32),
  constraint learner_extra_words_skill_check check (skill in ('reading', 'listening')),
  constraint learner_extra_words_key_check check (word_key = lower(btrim(word_key)) and length(word_key) between 1 and 80),
  constraint learner_extra_words_term_check check (length(term) <= 80 and (status = 'removed' or length(btrim(term)) > 0)),
  constraint learner_extra_words_sentence_check check (length(sentence) <= 600),
  constraint learner_extra_words_place_check check (
    (text_start is null) = (text_end is null) and (text_start is null or (text_start >= 0 and text_end >= text_start))),
  constraint learner_extra_words_meaning_check check (
    (meaning is null) = (meaning_source is null)
    and length(coalesce(meaning, '')) <= 300 and length(coalesce(meaning_es, '')) <= 200),
  constraint learner_extra_words_meaning_source_check check (meaning_source in ('course', 'ai')),
  constraint learner_extra_words_status_check check (status in ('active', 'waiting', 'unticked', 'reported', 'removed')),
  constraint learner_extra_words_counted_check check (
    (status <> 'active' or counted_week is not null) and (status <> 'waiting' or counted_week is null)),
  constraint learner_extra_words_owner_word_key unique (user_id, word_key)
);
create index if not exists learner_extra_words_due_idx on public.learner_extra_words (user_id, due_at) where status = 'active';
create index if not exists learner_extra_words_week_idx on public.learner_extra_words (user_id, counted_week);

alter table public.learner_extra_words enable row level security;
revoke all on table public.learner_extra_words from public, anon, authenticated;
-- Read only for the learner. Every write goes through a function below, so the
-- browser cannot send its own word, sentence or meaning.
grant select on table public.learner_extra_words to authenticated;
grant all on table public.learner_extra_words to service_role;
drop policy if exists "extra words own select" on public.learner_extra_words;
create policy "extra words own select" on public.learner_extra_words
  for select to authenticated using (auth.uid() = user_id);

-- The limit itself. It runs for every writer, the service role included. The
-- lock makes two tabs or two quick taps take turns: the second one counts after
-- the first has been saved.
create or replace function public.enforce_extra_word_limit()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_settings public.extra_word_settings;
  v_total int;
  v_saved int;
begin
  if new.counted_week is null then return new; end if;
  if tg_op = 'UPDATE' and new.user_id = old.user_id and new.source = old.source
     and new.counted_week is not distinct from old.counted_week then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('extra-words:' || new.user_id::text, 0));
  if new.counted_week <> public.extra_word_week() then
    raise exception 'An extra word can only use a place in this week' using errcode = '22023';
  end if;
  select * into v_settings from public.extra_word_settings where singleton;
  select count(*), count(*) filter (where w.source = 'personal') into v_total, v_saved
    from public.learner_extra_words w
   where w.user_id = new.user_id and w.counted_week = new.counted_week and w.id <> new.id;
  if v_total >= coalesce(v_settings.weekly_limit, 15) then
    raise exception 'Weekly extra word limit reached' using errcode = 'P0001';
  end if;
  if new.source = 'personal' and v_saved >= coalesce(v_settings.weekly_saved_limit, 5) then
    raise exception 'Weekly saved word limit reached' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.enforce_extra_word_limit() from public, anon, authenticated;

drop trigger if exists enforce_extra_word_limit on public.learner_extra_words;
create trigger enforce_extra_word_limit before insert or update on public.learner_extra_words
  for each row execute function public.enforce_extra_word_limit();
drop trigger if exists guard_pending_data_deletion on public.learner_extra_words;
create trigger guard_pending_data_deletion before insert or update or delete on public.learner_extra_words
  for each row execute function public.guard_pending_data_deletion_row('user_id');
drop trigger if exists learner_extra_words_touch on public.learner_extra_words;
create trigger learner_extra_words_touch before update on public.learner_extra_words
  for each row execute function public.touch_updated_at();

-- Is there a place this week for one more word from this source? Call it only
-- while holding the learner's extra-words lock.
create or replace function public.extra_word_has_place(p_user_id uuid, p_source text)
returns boolean language sql volatile security definer set search_path = pg_catalog, public, pg_temp
as $$
  select count(w.id) < s.weekly_limit
     and (p_source <> 'personal' or count(w.id) filter (where w.source = 'personal') < s.weekly_saved_limit)
    from public.extra_word_settings s
    left join public.learner_extra_words w
      on w.user_id = p_user_id and w.counted_week = public.extra_word_week()
   where s.singleton
   group by s.weekly_limit, s.weekly_saved_limit
$$;
revoke all on function public.extra_word_has_place(uuid, text) from public, anon, authenticated, service_role;

-- Move waiting words into Review, oldest first, while there are places.
create or replace function public.release_waiting_extra_words_for(p_user_id uuid)
returns int language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_word record;
  v_released int := 0;
begin
  perform pg_advisory_xact_lock(hashtextextended('extra-words:' || p_user_id::text, 0));
  for v_word in
    select id, source from public.learner_extra_words
     where user_id = p_user_id and status = 'waiting'
     order by created_at, id
  loop
    if public.extra_word_has_place(p_user_id, v_word.source) then
      update public.learner_extra_words
         set status = 'active', counted_week = public.extra_word_week(), due_at = now()
       where id = v_word.id;
      v_released := v_released + 1;
    end if;
  end loop;
  return v_released;
end $$;
revoke all on function public.release_waiting_extra_words_for(uuid) from public, anon, authenticated, service_role;

create or replace function public.release_waiting_extra_words()
returns int language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  return public.release_waiting_extra_words_for(auth.uid());
end $$;
revoke all on function public.release_waiting_extra_words() from public, anon;
grant execute on function public.release_waiting_extra_words() to authenticated;

-- Add words the server took from the course text. Server only: the learner id
-- comes from the session, never from the browser. Waiting words go in first.
-- A word that already has a row keeps it, with the learner's earlier choice.
-- p_words: [{"word_key","term","sentence","meaning","meaning_es","text_start","text_end"}]
create or replace function public.add_extra_words(
  p_user_id uuid, p_source text, p_week smallint, p_skill text, p_words jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_word jsonb;
  v_key text;
  v_row public.learner_extra_words;
  v_place boolean;
  v_out jsonb := '[]'::jsonb;
  v_existed boolean;
  v_saved_this_week int;
  v_saved_limit int;
begin
  if p_user_id is null or p_source is null or p_source not in ('words_to_know', 'personal')
     or jsonb_typeof(p_words) is distinct from 'array' or jsonb_array_length(p_words) > 20 then
    raise exception 'Invalid extra words' using errcode = '22023';
  end if;
  perform public.release_waiting_extra_words_for(p_user_id);
  select weekly_saved_limit into v_saved_limit from public.extra_word_settings where singleton;

  for v_word in select value from jsonb_array_elements(p_words) loop
    v_key := lower(btrim(v_word->>'word_key'));
    select * into v_row from public.learner_extra_words where user_id = p_user_id and word_key = v_key;
    v_existed := found;
    if not v_existed then
      if p_source = 'personal' then
        -- At most five saved words a week, including ones that are waiting.
        select count(*) into v_saved_this_week from public.learner_extra_words
         where user_id = p_user_id and source = 'personal'
           and public.extra_word_week(created_at) = public.extra_word_week();
        if v_saved_this_week >= v_saved_limit then
          v_out := v_out || jsonb_build_object('word_key', v_key, 'status', 'saved_limit', 'existed', false);
          continue;
        end if;
      end if;
      v_place := public.extra_word_has_place(p_user_id, p_source);
      insert into public.learner_extra_words
        (user_id, source, week_number, skill, word_key, term, sentence, text_start, text_end, meaning, meaning_es, meaning_source, status, counted_week, created_at)
      values
        (p_user_id, p_source, p_week, p_skill, v_key, btrim(v_word->>'term'), coalesce(v_word->>'sentence', ''),
         (v_word->>'text_start')::smallint, (v_word->>'text_end')::smallint,
         nullif(v_word->>'meaning', ''), nullif(v_word->>'meaning_es', ''),
         case when nullif(v_word->>'meaning', '') is null then null else 'course' end,
         case when v_place then 'active' else 'waiting' end,
         case when v_place then public.extra_word_week() end,
         clock_timestamp())
      returning * into v_row;
    end if;
    v_out := v_out || jsonb_build_object('id', v_row.id, 'word_key', v_key, 'status', v_row.status, 'existed', v_existed);
  end loop;
  return v_out;
end $$;
revoke all on function public.add_extra_words(uuid, text, smallint, text, jsonb) from public, anon, authenticated;
grant execute on function public.add_extra_words(uuid, text, smallint, text, jsonb) to service_role;

-- Tick or untick one of the learner's own words. Unticking a word that was
-- never reviewed gives its place back, and the longest-waiting word takes it.
create or replace function public.set_extra_word_kept(p_word_id uuid, p_kept boolean)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.learner_extra_words;
  v_place boolean;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if p_kept is null then raise exception 'Invalid choice' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('extra-words:' || v_uid::text, 0));
  select * into v_row from public.learner_extra_words where id = p_word_id and user_id = v_uid;
  if not found or v_row.status in ('removed', 'reported') then
    raise exception 'Word not found' using errcode = 'no_data_found';
  end if;
  if p_kept and v_row.status = 'unticked' then
    v_place := v_row.counted_week is not null or public.extra_word_has_place(v_uid, v_row.source);
    update public.learner_extra_words
       set status = case when v_place then 'active' else 'waiting' end,
           counted_week = case when v_place then coalesce(counted_week, public.extra_word_week()) end
     where id = v_row.id returning * into v_row;
  elsif not p_kept and v_row.status in ('active', 'waiting') then
    update public.learner_extra_words
       set status = 'unticked',
           counted_week = case when first_reviewed_on is null then null else counted_week end
     where id = v_row.id returning * into v_row;
    perform public.release_waiting_extra_words_for(v_uid);
  end if;
  return jsonb_build_object('id', v_row.id, 'status', v_row.status);
end $$;
revoke all on function public.set_extra_word_kept(uuid, boolean) from public, anon;
grant execute on function public.set_extra_word_kept(uuid, boolean) to authenticated;

-- Take a saved word out. An unreviewed word is deleted. A reviewed one keeps an
-- empty row, so its place this week stays used, but every word of text goes.
create or replace function public.remove_saved_word(p_word_id uuid)
returns boolean language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.learner_extra_words;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  perform pg_advisory_xact_lock(hashtextextended('extra-words:' || v_uid::text, 0));
  select * into v_row from public.learner_extra_words
   where id = p_word_id and user_id = v_uid and source = 'personal' and status <> 'removed';
  if not found then return false; end if;
  if v_row.first_reviewed_on is null then
    delete from public.learner_extra_words where id = v_row.id;
  else
    update public.learner_extra_words
       set status = 'removed', word_key = 'removed:' || id::text, term = '', sentence = '',
           text_start = null, text_end = null, meaning = null, meaning_es = null, meaning_source = null
     where id = v_row.id;
  end if;
  perform public.release_waiting_extra_words_for(v_uid);
  return true;
end $$;
revoke all on function public.remove_saved_word(uuid) from public, anon;
grant execute on function public.remove_saved_word(uuid) to authenticated;

-- One AI meaning per saved word. The first caller gets true and may ask the AI;
-- a second tap within two minutes, or any call once a meaning is saved, gets
-- false and must not spend a unit.
create or replace function public.claim_extra_word_meaning(p_user_id uuid, p_word_id uuid)
returns boolean language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
begin
  update public.learner_extra_words set meaning_requested_at = now()
   where id = p_word_id and user_id = p_user_id and source = 'personal' and meaning is null
     and status in ('active', 'waiting')
     and (meaning_requested_at is null or meaning_requested_at < now() - interval '2 minutes');
  return found;
end $$;
revoke all on function public.claim_extra_word_meaning(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_extra_word_meaning(uuid, uuid) to service_role;

-- Save one review of an extra word: the same rules as apply_review_grade().
create or replace function public.apply_extra_word_review(
  p_card_id uuid, p_grade review_grade, p_due_at timestamptz, p_interval_days int,
  p_stability numeric, p_difficulty numeric, p_fsrs_state smallint, p_learning_steps smallint,
  p_reps int, p_lapses int, p_check_due_at timestamptz default null, p_finished boolean default false)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_points int := case p_grade when 'again' then 0 when 'hard' then 1 when 'good' then 2 when 'easy' then 3 end;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  update public.learner_extra_words
     set due_at = p_due_at,
         interval_days = greatest(0, p_interval_days),
         stability = greatest(0, p_stability),
         difficulty = greatest(1, least(10, p_difficulty)),
         fsrs_state = p_fsrs_state,
         learning_steps = greatest(0, p_learning_steps),
         reps = greatest(0, p_reps),
         lapses = greatest(0, p_lapses),
         last_review_at = now(),
         last_reviewed_on = current_date,
         first_reviewed_on = coalesce(first_reviewed_on, current_date),
         check_due_at = p_check_due_at,
         finished_at = case when coalesce(p_finished, false) then now() end
   where id = p_card_id and user_id = v_uid and status = 'active' and finished_at is null
  returning id into v_id;
  if v_id is null then raise exception 'Card not found' using errcode = 'no_data_found'; end if;
  if v_points > 0 then
    perform public.award_xp(v_uid, 'vocab_review', v_points, 'extra_word', v_id, format('FSRS review: %s', p_grade));
  end if;
  perform public.record_activity(v_uid);
  return jsonb_build_object('card_id', v_id, 'card_type', 'extra', 'grade', p_grade,
    'interval_days', greatest(0, p_interval_days), 'due_at', p_due_at, 'xp', v_points);
end $$;
revoke all on function public.apply_extra_word_review(uuid, review_grade, timestamptz, int, numeric, numeric, smallint, smallint, int, int, timestamptz, boolean) from public, anon;
grant execute on function public.apply_extra_word_review(uuid, review_grade, timestamptz, int, numeric, numeric, smallint, smallint, int, int, timestamptz, boolean) to authenticated;

-- 3. Extra listening and reading ----------------------------------------------
create table if not exists public.extra_input_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  skill text not null,
  minutes smallint not null,
  note text not null default '',
  logged_on date not null default (now() at time zone 'Europe/Madrid')::date,
  created_at timestamptz not null default now(),
  constraint extra_input_log_skill_check check (skill in ('reading', 'listening')),
  constraint extra_input_log_minutes_check check (minutes between 1 and 180),
  constraint extra_input_log_note_check check (char_length(note) <= 200)
);
create index if not exists extra_input_log_owner_day_idx on public.extra_input_log (user_id, logged_on);
alter table public.extra_input_log enable row level security;
revoke all on table public.extra_input_log from public, anon, authenticated, service_role;
-- The learner sends only the skill, the minutes and the note (and an id, so a
-- repeated tap cannot save twice). The owner and the date are set here.
grant select, delete on table public.extra_input_log to authenticated;
grant insert (id, skill, minutes, note) on table public.extra_input_log to authenticated;
-- The server role can count and delete, but it cannot read the note.
grant select (id, user_id, skill, minutes, logged_on, created_at), insert, delete on table public.extra_input_log to service_role;
drop policy if exists "extra input own select" on public.extra_input_log;
create policy "extra input own select" on public.extra_input_log
  for select to authenticated using (auth.uid() = user_id);
drop policy if exists "extra input own insert" on public.extra_input_log;
create policy "extra input own insert" on public.extra_input_log
  for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "extra input own delete" on public.extra_input_log;
create policy "extra input own delete" on public.extra_input_log
  for delete to authenticated using (auth.uid() = user_id);
-- At most ten entries a learner a day (logged_on is the day in Spain). The lock
-- makes two tabs take turns, so the second one counts after the first has been
-- saved. A repeat of a saved entry passes through to the primary key, which
-- refuses it, so a retry after a lost answer is not mistaken for an 11th entry.
create or replace function public.enforce_extra_input_limit()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('extra-input:' || new.user_id::text, 0));
  if tg_op = 'INSERT' and exists (select 1 from public.extra_input_log l where l.id = new.id and l.user_id = new.user_id) then
    return new;
  end if;
  if (select count(*) from public.extra_input_log l
       where l.user_id = new.user_id and l.logged_on = new.logged_on and l.id <> new.id) >= 10 then
    raise exception 'Daily extra practice limit reached' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.enforce_extra_input_limit() from public, anon, authenticated;
drop trigger if exists enforce_extra_input_limit on public.extra_input_log;
create trigger enforce_extra_input_limit before insert or update of user_id, logged_on on public.extra_input_log
  for each row execute function public.enforce_extra_input_limit();
drop trigger if exists guard_pending_data_deletion on public.extra_input_log;
create trigger guard_pending_data_deletion before insert or update or delete on public.extra_input_log
  for each row execute function public.guard_pending_data_deletion_row('user_id');

-- 4. Review time per day ------------------------------------------------------
create table if not exists public.review_time_daily (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  review_date date not null,
  seconds int not null default 0,
  cards int not null default 0,
  primary key (user_id, review_date),
  constraint review_time_daily_seconds_check check (seconds between 0 and 86400),
  constraint review_time_daily_cards_check check (cards >= 0)
);
alter table public.review_time_daily enable row level security;
revoke all on table public.review_time_daily from public, anon, authenticated;
grant select on table public.review_time_daily to authenticated;
grant all on table public.review_time_daily to service_role;
drop policy if exists "review time own select" on public.review_time_daily;
create policy "review time own select" on public.review_time_daily
  for select to authenticated using (auth.uid() = user_id);
drop trigger if exists guard_pending_data_deletion on public.review_time_daily;
create trigger guard_pending_data_deletion before insert or update or delete on public.review_time_daily
  for each row execute function public.guard_pending_data_deletion_row('user_id');

create or replace function public.record_review_time(p_seconds int)
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_seconds int := greatest(0, least(3600, coalesce(p_seconds, 0)));
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  insert into public.review_time_daily as d (user_id, review_date, seconds, cards)
  values (auth.uid(), (now() at time zone 'Europe/Madrid')::date, v_seconds, 1)
  on conflict (user_id, review_date) do update
    set seconds = least(86400, d.seconds + excluded.seconds), cards = d.cards + 1;
end $$;
revoke all on function public.record_review_time(int) from public, anon;
grant execute on function public.record_review_time(int) to authenticated;

-- 5. Outside test results (storage only) ---------------------------------------
-- Nobody signed in can read or write this yet, teachers included: RLS is on and
-- there is no policy or grant for them. Only the server role can use it.
create table if not exists public.external_test_results (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  test_kind text not null,
  test_point text not null,
  score numeric,
  cefr text,
  details jsonb not null default '{}'::jsonb,
  taken_on date not null,
  created_at timestamptz not null default now(),
  constraint external_test_results_kind_check check (test_kind in ('ef_set', 'vocabulary_size')),
  constraint external_test_results_point_check check (test_point in ('sign_up', 'stage_1_end', 'stage_2_end')),
  constraint external_test_results_cefr_check check (cefr in ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
  constraint external_test_results_details_check check (jsonb_typeof(details) = 'object'),
  constraint external_test_results_owner_test_key unique (user_id, test_kind, test_point)
);
alter table public.external_test_results enable row level security;
revoke all on table public.external_test_results from public, anon, authenticated;
grant all on table public.external_test_results to service_role;
drop trigger if exists guard_pending_data_deletion on public.external_test_results;
create trigger guard_pending_data_deletion before insert or update or delete on public.external_test_results
  for each row execute function public.guard_pending_data_deletion_row('user_id');

-- 6. Numbers for the Teacher Console -------------------------------------------
-- Counts and minutes only: no word, sentence, meaning or note leaves here. The
-- learners are the ones teacher_get_roster() already shows.
create or replace function public.teacher_get_extra_practice()
returns jsonb language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_today date := (now() at time zone 'Europe/Madrid')::date;
begin
  if auth.uid() is null or not public.is_teacher() then
    raise exception 'Teacher access required' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_object_agg(p.id::text, jsonb_build_object(
      'words_kept', coalesce(w.kept, 0),
      'words_unticked', coalesce(w.unticked, 0),
      'words_saved', coalesce(w.saved, 0),
      'words_waiting', coalesce(w.waiting, 0),
      'words_this_week', coalesce(w.this_week, 0),
      'review_minutes_a_week', case when t.first_day is null then null else
        round(t.seconds / 60.0 / greatest(1, ceil((v_today - t.first_day + 1) / 7.0)), 1) end,
      'extra_minutes_this_week', coalesce(x.minutes, 0)))
    from public.profiles p
    left join lateral (
      select count(*) filter (where e.source = 'words_to_know' and e.status in ('active', 'waiting')) as kept,
             count(*) filter (where e.source = 'words_to_know' and e.status = 'unticked') as unticked,
             count(*) filter (where e.source = 'personal' and e.status in ('active', 'waiting')) as saved,
             count(*) filter (where e.status = 'waiting') as waiting,
             count(*) filter (where e.counted_week = public.extra_word_week()) as this_week
        from public.learner_extra_words e where e.user_id = p.id) w on true
    left join lateral (
      select min(r.review_date) as first_day, sum(r.seconds) as seconds
        from public.review_time_daily r where r.user_id = p.id and r.review_date > v_today - 28) t on true
    left join lateral (
      select sum(l.minutes) as minutes from public.extra_input_log l
       where l.user_id = p.id and l.logged_on >= public.extra_word_week()) x on true
    where p.role = 'learner'), '{}'::jsonb);
end $$;
revoke all on function public.teacher_get_extra_practice() from public, anon;
grant execute on function public.teacher_get_extra_practice() to authenticated;

-- 7. Delete my learning data ---------------------------------------------------
do $$
declare
  definition text;
  anchor constant text := '  if to_regclass(''public.week_input_answers'') is not null then execute ''delete from public.week_input_answers where user_id = $1'' using v_uid; end if;';
  branch constant text := '  -- >>> 0109 extra words and practice
  if to_regclass(''public.learner_extra_words'') is not null then execute ''delete from public.learner_extra_words where user_id = $1'' using v_uid; end if;
  if to_regclass(''public.extra_input_log'') is not null then execute ''delete from public.extra_input_log where user_id = $1'' using v_uid; end if;
  if to_regclass(''public.review_time_daily'') is not null then execute ''delete from public.review_time_daily where user_id = $1'' using v_uid; end if;
  if to_regclass(''public.external_test_results'') is not null then execute ''delete from public.external_test_results where user_id = $1'' using v_uid; end if;
  -- <<< 0109 extra words and practice';
begin
  select pg_get_functiondef('public.delete_my_learning_data()'::regprocedure) into definition;
  if position('public.learner_extra_words' in definition) = 0 then
    if position(anchor in definition) = 0 then
      raise exception '0109 deletion anchor missing in delete_my_learning_data(); review the current function before applying';
    end if;
    execute replace(definition, anchor, branch || chr(10) || anchor);
  end if;
end $$;
alter function public.delete_my_learning_data() set search_path = pg_catalog, public, pg_temp;

-- 8. Schema guard ---------------------------------------------------------------
do $$
declare
  definition text;
  pair text[];
  pairs text[][] := array[
    array['week_input_reflections,writing_drafts,',
          'week_input_reflections,extra_word_settings,learner_extra_words,extra_input_log,review_time_daily,external_test_results,writing_drafts,'],
    array['week_input_reflections=created_at,',
          'extra_word_settings=singleton,weekly_limit,weekly_saved_limit;learner_extra_words=check_due_at,counted_week,created_at,difficulty,due_at,finished_at,first_reviewed_on,fsrs_state,id,interval_days,lapses,last_review_at,last_reviewed_on,learning_steps,meaning,meaning_es,meaning_requested_at,meaning_source,reps,sentence,skill,source,stability,status,term,text_end,text_start,updated_at,user_id,week_number,word_key;extra_input_log=created_at,id,logged_on,minutes,note,skill,user_id;review_time_daily=cards,review_date,seconds,user_id;external_test_results=cefr,created_at,details,id,score,taken_on,test_kind,test_point,user_id;week_input_reflections=created_at,'],
    array['apply_fsrs_review|11,',
          'apply_fsrs_review|11,extra_word_week|1,enforce_extra_word_limit|0,enforce_extra_input_limit|0,extra_word_has_place|2,release_waiting_extra_words_for|1,release_waiting_extra_words|0,add_extra_words|5,set_extra_word_kept|2,remove_saved_word|1,claim_extra_word_meaning|2,apply_extra_word_review|12,record_review_time|1,teacher_get_extra_practice|0,'],
    array['public|week_input_reflections|week input reflections own delete,',
          'public|extra_word_settings|extra word settings read,public|learner_extra_words|extra words own select,public|extra_input_log|extra input own select,public|extra_input_log|extra input own insert,public|extra_input_log|extra input own delete,public|review_time_daily|review time own select,public|week_input_reflections|week input reflections own delete,'],
    array['public|week_input_reflections|guard_pending_data_deletion,',
          'public|learner_extra_words|enforce_extra_word_limit,public|learner_extra_words|guard_pending_data_deletion,public|learner_extra_words|learner_extra_words_touch,public|extra_input_log|enforce_extra_input_limit,public|extra_input_log|guard_pending_data_deletion,public|review_time_daily|guard_pending_data_deletion,public|external_test_results|guard_pending_data_deletion,public|week_input_reflections|guard_pending_data_deletion,']
  ];
begin
  select pg_get_functiondef('public.verify_app_schema()'::regprocedure) into definition;
  if position('learner_extra_words' in definition) = 0 then
    foreach pair slice 1 in array pairs loop
      if (length(definition) - length(replace(definition, pair[1], ''))) <> length(pair[1]) then
        raise exception '0109 verify_app_schema() anchor missing or repeated: %', pair[1];
      end if;
      definition := replace(definition, pair[1], pair[2]);
    end loop;
    execute definition;
  end if;
end $$;
alter function public.verify_app_schema() set search_path = pg_catalog, public, pg_temp;

-- 9. Post-checks ------------------------------------------------------------------
do $$
declare
  t text;
  f record;
begin
  foreach t in array array['extra_word_settings', 'learner_extra_words', 'extra_input_log', 'review_time_daily', 'external_test_results'] loop
    if not (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass) then
      raise exception '0109: % must have RLS enabled', t;
    end if;
    if has_any_column_privilege('anon', 'public.' || t, 'select, insert, update') or has_table_privilege('anon', 'public.' || t, 'delete') then
      raise exception '0109: anon must have no access to %', t;
    end if;
    if exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and (roles && array['anon', 'public']::name[])) then
      raise exception '0109: % must have no signed-out policy', t;
    end if;
  end loop;
  if has_any_column_privilege('authenticated', 'public.learner_extra_words', 'insert, update')
     or has_any_column_privilege('authenticated', 'public.review_time_daily', 'insert, update')
     or has_any_column_privilege('authenticated', 'public.external_test_results', 'select, insert, update') then
    raise exception '0109: a learner must not write words, review time or test results directly';
  end if;
  if has_column_privilege('service_role', 'public.extra_input_log', 'note', 'select') then
    raise exception '0109: only the learner may read the note';
  end if;
  for f in select p.oid::regprocedure::text as name, p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('enforce_extra_word_limit', 'enforce_extra_input_limit', 'extra_word_has_place', 'release_waiting_extra_words_for',
              'release_waiting_extra_words', 'add_extra_words', 'set_extra_word_kept', 'remove_saved_word', 'claim_extra_word_meaning',
              'apply_extra_word_review', 'record_review_time', 'teacher_get_extra_practice', 'delete_my_learning_data', 'verify_app_schema') loop
    if f.proconfig is distinct from array['search_path=pg_catalog, public, pg_temp'] then
      raise exception '0109: % has the wrong search_path', f.name;
    end if;
    if has_function_privilege('anon', f.name, 'execute') then raise exception '0109: anon must not run %', f.name; end if;
  end loop;
  if not (public.verify_delete_my_learning_data_coverage()->>'covered')::boolean then
    raise exception '0109 deletion coverage failed: %', public.verify_delete_my_learning_data_coverage();
  end if;
  if not (public.verify_app_schema()->>'covered')::boolean then
    raise exception '0109 schema guard failed: %', public.verify_app_schema();
  end if;
end $$;

notify pgrst, 'reload schema';
