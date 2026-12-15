-- Switch cases for the AI connector (Dec 2026). Run once in the Supabase
-- SQL Editor, after 2026-12-ai-connector.sql. Safe to run again.
--
-- Each switch or request the person starts with their AI assistant is a
-- case: a new bank, a green tariff, a pension fund, an email to a landlord or
-- whoever pays the energy bills, or a letter to their MP. The mcp Edge
-- Function opens and updates cases (sending and chasing emails only once the
-- person approves them), and the website shows them on My Habits. People can
-- read their own cases and mark them done or close them; everything else
-- goes through the server.

create table if not exists public.switch_cases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('bank', 'energy_new', 'energy_tariff', 'pension', 'landlord', 'bill_payer', 'mp')),
  title text not null,
  -- The bank, supplier, scheme, landlord or MP, and where requests go.
  provider text,
  recipient_email text,
  -- open: being planned · waiting_on_you: the person has a step to do ·
  -- waiting_reply: a request has been sent · done · closed (dropped).
  status text not null default 'open' check (status in ('open', 'waiting_on_you', 'waiting_reply', 'done', 'closed')),
  next_step text,
  check_on date,
  last_subject text,
  last_sent_at timestamptz,
  chases smallint not null default 0,
  log jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists switch_cases_user_status on public.switch_cases (user_id, status, check_on);
alter table public.switch_cases enable row level security;
drop policy if exists "switch_cases: owner can select" on public.switch_cases;
create policy "switch_cases: owner can select" on public.switch_cases for select to authenticated using (user_id = auth.uid());
revoke all on public.switch_cases from anon, authenticated;
grant select on public.switch_cases to authenticated;

-- From the website: mark one of your cases done, close it, or reopen it.
create or replace function public.set_case_status(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_status not in ('open', 'done', 'closed') then raise exception 'Unknown status'; end if;
  update public.switch_cases
     set status = p_status,
         check_on = case when p_status = 'open' then check_on else null end,
         log = log || jsonb_build_array(jsonb_build_object('at', now(), 'what', 'Marked ' || p_status || ' on the website')),
         updated_at = now()
   where id = p_id and user_id = auth.uid();
end;
$$;
revoke all on function public.set_case_status(uuid, text) from public, anon;
grant execute on function public.set_case_status(uuid, text) to authenticated;

-- Emails the assistant sends for cases, counted for the daily limits:
-- a supplier's green tariff, a landlord, and polite chasers.
do $$
begin
  if to_regclass('public.letters_sent') is not null then
    alter table public.letters_sent drop constraint if exists letters_sent_kind_check;
    alter table public.letters_sent add constraint letters_sent_kind_check
      check (kind in ('mp', 'energy', 'pension', 'supplier', 'landlord', 'chase'));
  end if;
end $$;
