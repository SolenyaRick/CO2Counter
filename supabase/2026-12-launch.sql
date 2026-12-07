-- Run this in the Supabase SQL Editor (safe to run more than once).
-- Ready for launch. Everything here is also in schema.sql.
--
-- 1. More answers to "What best describes your work?" (pharmacy, office,
--    tech, trades, retired and so on). Everyone's existing answer is kept.
-- 2. Faster with many people signed up. Tested with 20,000 made-up people:
--    the Acts page's invite totals went from about 6.5 seconds to under
--    0.1, and friends' footprints no longer read every survey.

-- 1. Work
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role is null or role in
  ('doctor', 'nurse_midwife', 'ahp', 'paramedic', 'pharmacy', 'dental', 'care_worker', 'health_admin', 'other_health',
   'education', 'research', 'student',
   'office', 'finance', 'tech', 'engineering', 'trades', 'retail_hospitality', 'transport', 'public_sector', 'legal',
   'creative', 'charity', 'land', 'self_employed',
   'retired', 'caring', 'between_jobs', 'other'));

-- 2. Indexes for lookups that grow with users: friend requests sent to you,
-- and the people you invited.
create index if not exists friendships_addressee on public.friendships (addressee_id);
create index if not exists referrals_referrer on public.referrals (referrer_id);

-- Invite savings in one pass over survey history (it was re-sorted per row).
create or replace function public.referral_cut(p_referrer uuid)
returns table (people bigint, cut numeric)
language sql
stable
security definer
set search_path = public
as $$
  select count(*), coalesce(sum(greatest(0, x.first_t - x.last_t)), 0)
  from (
    select (array_agg(h.total_yearly order by h.completed_at asc))[1] as first_t,
      (array_agg(h.total_yearly order by h.completed_at desc))[1] as last_t
    from public.survey_history h
    where h.total_yearly is not null
      and h.user_id in (select r.referred_id from public.referrals r where p_referrer is null or r.referrer_id = p_referrer)
    group by h.user_id
    having count(*) >= 2
  ) x;
$$;
revoke all on function public.referral_cut(uuid) from public, anon, authenticated;

-- The Acts page: each invite total worked out once, not twice.
create or replace function public.my_acts()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_mine record;
  v_all record;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;
  select code into v_code from public.referral_codes where user_id = auth.uid();
  while v_code is null loop
    v_code := '';
    for i in 1..6 loop
      v_code := v_code || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1);
    end loop;
    begin
      insert into public.referral_codes (user_id, code) values (auth.uid(), v_code);
    exception when unique_violation then
      select code into v_code from public.referral_codes where user_id = auth.uid();
    end;
  end loop;
  select c.people, c.cut into v_mine from public.referral_cut(auth.uid()) c;
  select c.people, c.cut into v_all from public.referral_cut(null) c;
  return jsonb_build_object(
    'code', v_code,
    'joined', (select count(*) from public.referrals r where r.referrer_id = auth.uid()),
    'finished', (select count(*) from public.referrals r where r.referrer_id = auth.uid()
      and (exists (select 1 from public.survey_history h where h.user_id = r.referred_id)
        or exists (select 1 from public.survey_responses s where s.user_id = r.referred_id and public.survey_finished(s.user_id, s.survey_data)))),
    'verified', coalesce((select jsonb_object_agg(v.act, v.verified_at) from public.act_verifications v where v.user_id = auth.uid()), '{}'::jsonb),
    -- Totals only, and only once enough people count that no one stands out.
    'cut', case when v_mine.people >= 2 then round(v_mine.cut) end,
    'cut_people', v_mine.people,
    'global_cut', case when v_all.people >= 3 then round(v_all.cut) end,
    'global_people', case when v_all.people >= 3 then v_all.people end
  );
end;
$$;
revoke all on function public.my_acts() from public;
grant execute on function public.my_acts() to authenticated;

-- Friends' footprints: you and your friends first, then their surveys.
drop function if exists public.friends_footprints();
-- You and your accepted friends first, then only those surveys (it used to
-- read every survey to find them).
create function public.friends_footprints()
returns table (user_id uuid, display_name text, total_yearly numeric, updated_at timestamptz, is_self boolean)
language sql
stable
security definer
set search_path = public
as $$
  with people as (
    select auth.uid() as id
    union
    select case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end
    from public.friendships f
    where f.status = 'accepted' and (f.requester_id = auth.uid() or f.addressee_id = auth.uid())
  )
  select
    s.user_id,
    coalesce(nullif(p.display_name, ''), 'Friend'),
    s.total_yearly,
    s.updated_at,
    s.user_id = auth.uid()
  from people pe
  join public.survey_responses s on s.user_id = pe.id
  left join public.profiles p on p.id = s.user_id
  where public.has_access()
    and s.total_yearly is not null
    and public.survey_finished(s.user_id, s.survey_data);
$$;
revoke all on function public.friends_footprints() from public;
grant execute on function public.friends_footprints() to authenticated;
