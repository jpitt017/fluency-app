-- 0102: Privacy-minimal, teacher-visible operational error monitoring.
-- The table is an aggregate ledger only: no user IDs, request bodies, error
-- strings, query strings, recordings, IP addresses or secrets are stored.

create table if not exists public.app_error_daily (
  day_utc date not null,
  page text not null check (page in ('/', '/dashboard', '/labs', '/review', '/teacher', '/week/[n]', '/other')),
  action text not null check (action in ('page-error', 'unhandled-rejection', 'api-response', 'api-save', 'ai-route', 'server-request')),
  event_kind text not null check (event_kind in ('client_error', 'server_error', 'save_failure', 'ai_failure')),
  event_count integer not null default 1 check (event_count between 1 and 500),
  last_seen_at timestamptz not null default clock_timestamp(),
  primary key (day_utc, page, action, event_kind)
);

alter table public.app_error_daily enable row level security;
alter table public.app_error_daily force row level security;
revoke all on table public.app_error_daily from public, anon, authenticated, service_role;

-- A single authenticated server endpoint calls this bounded RPC. One group is
-- accepted at most once per second and 500 times per UTC day, so a broken page
-- cannot turn a loop into an unbounded write stream. The upsert itself is the
-- rate limiter; no client address or persistent identifier is needed.
create or replace function public.record_app_error(
  p_page text,
  p_action text,
  p_event_kind text
) returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_day date := timezone('utc', clock_timestamp())::date;
  v_accepted boolean := false;
begin
  if p_page is null or p_page not in ('/', '/dashboard', '/labs', '/review', '/teacher', '/week/[n]', '/other')
     or p_action is null or p_action not in ('page-error', 'unhandled-rejection', 'api-response', 'api-save', 'ai-route', 'server-request')
     or p_event_kind is null or p_event_kind not in ('client_error', 'server_error', 'save_failure', 'ai_failure') then
    raise exception 'Invalid error-monitoring label' using errcode = '22023';
  end if;

  insert into public.app_error_daily (day_utc, page, action, event_kind, event_count, last_seen_at)
  values (v_day, p_page, p_action, p_event_kind, 1, clock_timestamp())
  on conflict (day_utc, page, action, event_kind) do update
    set event_count = public.app_error_daily.event_count + 1,
        last_seen_at = clock_timestamp()
    where public.app_error_daily.event_count < 500
      and public.app_error_daily.last_seen_at <= clock_timestamp() - interval '1 second'
  returning true into v_accepted;

  return coalesce(v_accepted, false);
end;
$$;
revoke all on function public.record_app_error(text, text, text) from public, anon, authenticated;
grant execute on function public.record_app_error(text, text, text) to service_role;

create or replace function public.get_app_error_daily(p_days integer default 90)
returns table (
  day_utc date,
  page text,
  action text,
  event_kind text,
  event_count integer,
  last_seen_at timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select e.day_utc, e.page, e.action, e.event_kind, e.event_count, e.last_seen_at
  from public.app_error_daily e
  where p_days between 1 and 90
    and e.day_utc >= timezone('utc', current_timestamp)::date - (p_days - 1)
  order by e.day_utc desc, e.event_kind, e.page, e.action
$$;
revoke all on function public.get_app_error_daily(integer) from public, anon, authenticated;
grant execute on function public.get_app_error_daily(integer) to service_role;

create or replace function public.cleanup_app_error_daily()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_deleted integer;
begin
  delete from public.app_error_daily
  where day_utc < timezone('utc', clock_timestamp())::date - 89;
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;
revoke all on function public.cleanup_app_error_daily() from public, anon, authenticated;
grant execute on function public.cleanup_app_error_daily() to service_role;

comment on table public.app_error_daily is
  'Daily aggregate operational errors only; deliberately contains no learner identity or content. Retained for 90 UTC calendar days.';
comment on function public.record_app_error(text, text, text) is
  'Server-only bounded insert with per-label rate limiting. Never accepts learner content.';
