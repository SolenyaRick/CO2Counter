-- Run this in the Supabase SQL Editor (safe to run more than once).
-- The welcome page's "N people have joined · N surveys finished". Two
-- numbers, nothing about anyone. Also in schema.sql.
--
-- Surveys finished: by guests, plus by members after they joined. A guest's
-- survey is copied into their account when they sign up (dated before the
-- account), so it isn't counted twice; surveys from before guest surveys
-- were counted at all are kept.
create or replace function public.public_stats()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'people', (select count(*) from auth.users),
    'surveys', (select count(*) from public.guest_surveys)
      + (select count(*) from public.survey_history h join auth.users u on u.id = h.user_id
         where h.completed_at >= u.created_at - interval '1 minute'
            or h.completed_at < coalesce((select min(g.completed_at) from public.guest_surveys g), 'infinity'::timestamptz))
  );
$$;
revoke all on function public.public_stats() from public;
grant execute on function public.public_stats() to anon, authenticated;
