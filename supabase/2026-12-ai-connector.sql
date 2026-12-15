-- The AI connector (MCP), a paid extra on the website (Dec 2026).
-- Run once in the Supabase SQL Editor. Safe to run again.
--
-- People who pay (their own Stripe subscription, kept apart from the £2
-- supporter one) get a private link to add CO2 Counter to Claude, ChatGPT,
-- Cursor and other AI assistants. The assistant can read their footprint,
-- Acts, history and daily habits, tick a habit, record a switch, write to
-- their MP (once they approve) and compare ways to work. It goes through
-- the mcp Edge Function, which looks the link up here.
--
-- The figures are worked out in the app, so the app saves a small summary
-- (ai_snapshots) for people with the connector. Nothing here is readable
-- directly: only these functions and the server touch it, and links are
-- stored hashed, so a stolen database copy can't be used to connect.

-- Who has paid, from Stripe (written by the stripe-webhook function).
create table if not exists public.connector_access (
  user_id uuid primary key references auth.users (id) on delete cascade,
  stripe_customer_id text,
  stripe_subscription_id text unique,
  status text not null default 'inactive',
  current_period_end timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.connector_access enable row level security;
drop policy if exists "connector_access: owner can select" on public.connector_access;
create policy "connector_access: owner can select" on public.connector_access for select to authenticated using (user_id = auth.uid());

-- Each person's link, as a SHA-256 hash of its secret part.
create table if not exists public.connector_links (
  user_id uuid primary key references auth.users (id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
alter table public.connector_links enable row level security;

-- The summary the app saves for the assistant to read.
create table if not exists public.ai_snapshots (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.ai_snapshots enable row level security;

-- Paid up (or the app's owner and admins, for testing).
create or replace function public.connector_allowed(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user is not null and (
    exists (select 1 from public.connector_access c
             where c.user_id = p_user and c.status in ('active', 'trialing')
               and (c.current_period_end is null or c.current_period_end > now()))
    or exists (select 1 from public.admins a where a.user_id = p_user)
    or exists (select 1 from auth.users u where u.id = p_user and lower(u.email) = 'jack.s.brown@outlook.com')
  );
$$;
revoke all on function public.connector_allowed(uuid) from public, anon, authenticated;

-- For the Account page: can you use it, and do you have a link?
create or replace function public.my_connector()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'allowed', public.connector_allowed(auth.uid()),
    'paid_until', (select current_period_end from public.connector_access where user_id = auth.uid() and status in ('active', 'trialing')),
    'link_at', l.created_at,
    'used_at', l.last_used_at)
  from (select 1) one
  left join public.connector_links l on l.user_id = auth.uid();
$$;
revoke all on function public.my_connector() from public, anon;
grant execute on function public.my_connector() to authenticated;

-- A new link (replacing any old one, which stops working at once). The
-- secret is returned once, to show on screen; only its hash is kept.
create or replace function public.connector_new_link()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not public.connector_allowed(auth.uid()) then raise exception 'The AI connector needs a subscription'; end if;
  insert into public.connector_links (user_id, token_hash, created_at, last_used_at)
  values (auth.uid(), encode(sha256(convert_to(v, 'UTF8')), 'hex'), now(), null)
  on conflict (user_id) do update set token_hash = excluded.token_hash, created_at = now(), last_used_at = null;
  return v;
end;
$$;
revoke all on function public.connector_new_link() from public, anon;
grant execute on function public.connector_new_link() to authenticated;

-- Remove your link (any assistant using it stops working), and the summary.
create or replace function public.connector_remove_link()
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.connector_links where user_id = auth.uid();
  delete from public.ai_snapshots where user_id = auth.uid();
$$;
revoke all on function public.connector_remove_link() from public, anon;
grant execute on function public.connector_remove_link() to authenticated;

-- The app saves your summary, but only for people with a link (everyone
-- else gets false back, and the app stops asking for a day).
create or replace function public.save_ai_snapshot(p jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or p is null or jsonb_typeof(p) <> 'object' or pg_column_size(p) > 32768 then return false; end if;
  if not exists (select 1 from public.connector_links where user_id = auth.uid()) or not public.connector_allowed(auth.uid()) then return false; end if;
  insert into public.ai_snapshots (user_id, data, updated_at) values (auth.uid(), p, now())
  on conflict (user_id) do update set data = excluded.data, updated_at = now();
  return true;
end;
$$;
revoke all on function public.save_ai_snapshot(jsonb) from public, anon;
grant execute on function public.save_ai_snapshot(jsonb) to authenticated;

-- For the mcp function only (service role): whose link is this, are they
-- still paid up, and their summary. Notes the use at most once an hour.
-- (The email is for letters sent on the person's behalf: replies and their copy.)
drop function if exists public.connector_lookup(text);
create or replace function public.connector_lookup(p_hash text)
returns table (user_id uuid, allowed boolean, name text, email text, snapshot jsonb, snapshot_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v uuid;
begin
  select l.user_id into v from public.connector_links l where l.token_hash = p_hash;
  if v is null then return; end if;
  update public.connector_links set last_used_at = now()
   where connector_links.user_id = v and (last_used_at is null or last_used_at < now() - interval '1 hour');
  return query
    select v, public.connector_allowed(v),
           coalesce(nullif(trim(p.display_name), ''), p.username, '')::text,
           (select u.email::text from auth.users u where u.id = v),
           s.data, s.updated_at
      from (select 1) one
      left join public.profiles p on p.id = v
      left join public.ai_snapshots s on s.user_id = v;
end;
$$;
revoke all on function public.connector_lookup(text) from public, anon, authenticated;
grant execute on function public.connector_lookup(text) to service_role;

-- Tick a daily habit for today (UK time), for the mcp function only. Same
-- rules as save_daily_habits: a habit key like "a3:meatfree", once a day,
-- at most six a day. Returns today's habits.
create or replace function public.connector_log_habit(p_user uuid, p_key text)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v text[];
begin
  if p_user is null or p_key is null or p_key !~ '^a[1-5]:[a-z0-9]{2,20}$' then raise exception 'Unknown habit'; end if;
  select coalesce(array_agg(distinct h order by h), '{}') into v
    from unnest(coalesce((select habits from public.daily_habits where user_id = p_user and day = public.uk_today()), '{}') || array[p_key]) h;
  if cardinality(v) > 6 then raise exception 'Six habits a day at most'; end if;
  insert into public.daily_habits (user_id, day, habits, updated_at) values (p_user, public.uk_today(), v, now())
  on conflict (user_id, day) do update set habits = excluded.habits, updated_at = now();
  return v;
end;
$$;
revoke all on function public.connector_log_habit(uuid, text) from public, anon, authenticated;
grant execute on function public.connector_log_habit(uuid, text) to service_role;

-- Emails the assistant sends to a pension scheme or HR (shown in full first,
-- a few a day), counted alongside MP letters and energy asks.
do $$
begin
  if to_regclass('public.letters_sent') is not null then
    alter table public.letters_sent drop constraint if exists letters_sent_kind_check;
    alter table public.letters_sent add constraint letters_sent_kind_check check (kind in ('mp', 'energy', 'pension', 'supplier', 'landlord', 'chase'));
  end if;
end $$;
