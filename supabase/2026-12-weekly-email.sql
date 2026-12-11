-- Weekly "your next Act" email, for people on the website (Dec 2026).
-- Run once in the Supabase SQL Editor. Safe to run again.
--
-- Opt-in only: switched on from Account or the offer on My Habits. The app
-- saves each person's next Act (worked out in the app from their survey), and
-- the weekly-next-act Edge Function emails it once a week through Resend,
-- capped per day so sign-up emails keep room in the free 100 a day.
-- Everything sits in its own table with no direct access: only the functions
-- below and the server touch it, so nobody can read anyone else's address,
-- choice or unsubscribe link.

create table if not exists public.weekly_emails (
  user_id uuid primary key references auth.users (id) on delete cascade,
  opted_in boolean not null default false,
  -- The secret in each email's unsubscribe link.
  token uuid not null default gen_random_uuid() unique,
  -- 1 to 7; 0 means everything left is waiting to be confirmed (skip this
  -- week); null means not known yet (the server works it out from acts_done).
  next_act smallint check (next_act between 0 and 7),
  next_act_kg integer check (next_act_kg >= 0),
  opted_at timestamptz,
  sent_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.weekly_emails enable row level security;

-- One row per day the weekly run happens, so a second call the same day sends nothing.
create table if not exists public.weekly_runs (
  day date primary key default ((now() at time zone 'Europe/London')::date),
  at timestamptz not null default now()
);
alter table public.weekly_runs enable row level security;

-- Switch it on or off for yourself. Returns whether it's now on.
create or replace function public.set_weekly_email(p_on boolean)
returns boolean
language sql
security definer
set search_path = public
as $$
  insert into public.weekly_emails (user_id, opted_in, opted_at)
  values (auth.uid(), p_on, case when p_on then now() end)
  on conflict (user_id) do update
    set opted_in = excluded.opted_in,
        opted_at = case when excluded.opted_in then now() else public.weekly_emails.opted_at end,
        updated_at = now()
  returning opted_in;
$$;
revoke all on function public.set_weekly_email(boolean) from public, anon;
grant execute on function public.set_weekly_email(boolean) to authenticated;

-- Is it on for you?
create or replace function public.my_weekly_email()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select opted_in from public.weekly_emails where user_id = auth.uid()), false);
$$;
revoke all on function public.my_weekly_email() from public, anon;
grant execute on function public.my_weekly_email() to authenticated;

-- The app saves your next Act and what it would save, so the email can name it.
create or replace function public.save_next_act(p_n smallint, p_kg integer)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.weekly_emails (user_id, next_act, next_act_kg)
  values (auth.uid(),
          case when p_n between 0 and 7 then p_n end,
          case when p_kg between 0 and 100000 then p_kg end)
  on conflict (user_id) do update
    set next_act = excluded.next_act,
        next_act_kg = excluded.next_act_kg,
        updated_at = now();
$$;
revoke all on function public.save_next_act(smallint, integer) from public, anon;
grant execute on function public.save_next_act(smallint, integer) to authenticated;

-- Unsubscribe with the token from an email: works signed out, from any device.
create or replace function public.weekly_unsubscribe(p_token uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  with u as (
    update public.weekly_emails set opted_in = false, updated_at = now()
     where token = p_token
    returning 1
  )
  select exists (select 1 from u);
$$;
revoke all on function public.weekly_unsubscribe(uuid) from public;
grant execute on function public.weekly_unsubscribe(uuid) to anon, authenticated, service_role;

-- Who's due: switched on, a confirmed email, nothing sent in the last week,
-- longest-waiting first. For the Edge Function only (service role).
drop function if exists public.weekly_email_due(integer, uuid);
create or replace function public.weekly_email_due(p_limit integer, p_user uuid default null)
returns table (user_id uuid, email text, name text, next_act smallint, next_act_kg integer, acts_done smallint[], token uuid)
language sql
stable
security definer
set search_path = public
as $$
  select w.user_id, u.email::text,
         coalesce(nullif(trim(p.display_name), ''), p.username, ''),
         w.next_act, w.next_act_kg, coalesce(p.acts_done, '{}'::smallint[]), w.token
    from public.weekly_emails w
    join auth.users u on u.id = w.user_id
    left join public.profiles p on p.id = w.user_id
   where w.opted_in
     and u.email is not null
     and u.email_confirmed_at is not null
     and (w.sent_at is null or w.sent_at < now() - interval '6 days 20 hours')
     and (p_user is null or w.user_id = p_user)
   order by w.sent_at nulls first, w.opted_at
   limit greatest(1, least(p_limit, 100));
$$;
revoke all on function public.weekly_email_due(integer, uuid) from public, anon, authenticated;
grant execute on function public.weekly_email_due(integer, uuid) to service_role;

-- Once a day at 9.17am UTC (9.17 in winter, 10.17 in summer in the UK), ask
-- the Edge Function to send whoever is due. pg_cron and pg_net are free on
-- every Supabase plan. Deploy the weekly-next-act function first.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
select cron.unschedule(jobid) from cron.job where jobname = 'weekly-next-act';
select cron.schedule(
  'weekly-next-act',
  '17 9 * * *',
  $cron$
  select net.http_post(
    url := 'https://fbgfylfnbtxzbwgilktt.supabase.co/functions/v1/weekly-next-act',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{"action": "run"}'::jsonb,
    timeout_milliseconds := 120000
  );
  $cron$
);
