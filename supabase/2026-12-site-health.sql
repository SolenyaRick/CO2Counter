-- Run this in the Supabase SQL Editor (safe to run more than once).
-- Site health for the owner's Analytics page: how far people get in their
-- first survey, and errors the website hits. Also in schema.sql.
--
-- Survey progress is one number per step per day. Error reports are grouped,
-- with no account, IP address or answers. Neither can be traced to a person.

-- ---------- Survey progress ----------

create table if not exists public.survey_funnel (
  day date not null default (now() at time zone 'Europe/London')::date,
  stage text not null,
  n integer not null default 0,
  primary key (day, stage)
);
alter table public.survey_funnel enable row level security;
revoke all on public.survey_funnel from anon, authenticated;

-- Anyone can add one, to a known step only; capped so it can't run away.
create or replace function public.count_survey_step(p_stage text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_stage is null or p_stage not in ('welcome', 'meals', 'commute', 'flights', 'energy', 'pets', 'banking', 'finished') then
    return;
  end if;
  insert into public.survey_funnel as f (stage, n) values (p_stage, 1)
  on conflict (day, stage) do update set n = f.n + 1 where f.n < 50000;
end;
$$;

-- ---------- Website errors ----------

create table if not exists public.site_errors (
  id bigint generated always as identity primary key,
  fingerprint text not null unique,
  message text not null,
  place text not null default '',
  page text not null default '',
  browser text not null default '',
  version text not null default '',
  n integer not null default 1,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
alter table public.site_errors enable row level security;
revoke all on public.site_errors from anon, authenticated;

-- The same error in the same place is one row with a count; page, browser
-- and version are from the latest time. At most 100 new errors a day, and
-- anything not seen for 90 days is deleted.
create or replace function public.log_site_error(p_message text, p_place text, p_page text, p_browser text, p_version text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_message text := left(btrim(coalesce(p_message, '')), 200);
  v_place text := left(coalesce(p_place, ''), 120);
  v_print text;
begin
  if v_message = '' then return; end if;
  -- The website removes these too; this is the backstop.
  v_message := regexp_replace(v_message, '[^[:space:]@]+@[^[:space:]@]+', '[email]', 'g');
  v_message := regexp_replace(v_message, '[A-Za-z]{1,2}[0-9][A-Za-z0-9]?[[:space:]]*[0-9][A-Za-z]{2}', '[postcode]', 'g');
  v_print := md5(v_message || '|' || v_place);
  delete from public.site_errors where last_seen < now() - interval '90 days';
  if not exists (select 1 from public.site_errors where fingerprint = v_print)
    and (select count(*) from public.site_errors where first_seen > now() - interval '1 day') >= 100 then
    return;
  end if;
  insert into public.site_errors as e (fingerprint, message, place, page, browser, version)
  values (v_print, v_message, v_place, left(coalesce(p_page, ''), 40), left(coalesce(p_browser, ''), 40), left(coalesce(p_version, ''), 12))
  on conflict (fingerprint) do update set
    n = least(e.n + 1, 1000000), last_seen = now(),
    page = excluded.page, browser = excluded.browser, version = excluded.version;
end;
$$;

-- ---------- Owner's view ----------

create or replace function public.owner_site_health()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return jsonb_build_object(
    'since', (select min(day) from public.survey_funnel),
    'last30', coalesce((select jsonb_object_agg(stage, total) from (
      select stage, sum(n) as total from public.survey_funnel
      where day > (now() at time zone 'Europe/London')::date - 30 group by stage) s), '{}'::jsonb),
    'errors', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select id, message, place, page, browser, version, n, first_seen, last_seen
      from public.site_errors order by last_seen desc limit 30) x), '[]'::jsonb)
  );
end;
$$;

-- Fixed: remove it. If it happens again it comes back as new.
create or replace function public.admin_clear_site_error(p_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  delete from public.site_errors where id = p_id;
end;
$$;

revoke all on function public.count_survey_step(text), public.log_site_error(text, text, text, text, text),
  public.owner_site_health(), public.admin_clear_site_error(bigint) from public, anon, authenticated;
grant execute on function public.count_survey_step(text), public.log_site_error(text, text, text, text, text) to anon, authenticated;
grant execute on function public.owner_site_health(), public.admin_clear_site_error(bigint) to authenticated;
