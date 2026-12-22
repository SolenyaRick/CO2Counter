-- Weekly CO2 Tracker: Supabase schema
-- Run this once in the Supabase SQL Editor (Project > SQL Editor > New query).
-- Safe to re-run: guards with "if not exists" / "or replace" where possible.
--
-- Structure: all tables are created first, then all row-level-security
-- policies. Policies can reference other tables (e.g. profiles' policy
-- checks friendships), so every table this file creates must already exist
-- before any policy is defined - on a fresh database, creating a policy
-- that references a not-yet-created table fails immediately.

-- ==================== tables ====================

-- ---------- profiles ----------
-- One row per user, mirrors auth.users. Row is created by the app right
-- after sign-up (see app.js), not by a trigger, to keep this file simple.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  commute_distance_km numeric not null default 8,
  weekly_goal_kg numeric not null default 20,
  created_at timestamptz not null default now()
);

-- Yearly-estimate inputs (Stats page) and the food-waste setting (Account
-- page). Added via ALTER so this is safe to re-run against a table that
-- already existed before these columns were introduced.
alter table public.profiles add column if not exists short_haul_flights_per_year numeric not null default 0;
alter table public.profiles add column if not exists long_haul_flights_per_year numeric not null default 0;
alter table public.profiles add column if not exists household_people numeric not null default 1;
alter table public.profiles add column if not exists household_kwh_per_month numeric not null default 0;
alter table public.profiles add column if not exists clothes_per_month numeric not null default 0;
alter table public.profiles add column if not exists food_waste_bracket text not null default 'low';
alter table public.profiles drop constraint if exists profiles_food_waste_bracket_check;
alter table public.profiles add constraint profiles_food_waste_bracket_check
  check (food_waste_bracket in ('low', 'some', 'high', 'severe'));

-- Optional Stats-page extras. Deliberately left nullable with NO default -
-- unlike the columns above, null here means "not answered" and the app
-- excludes it from every total rather than treating it as 0.
alter table public.profiles add column if not exists annual_gas_kwh numeric;
alter table public.profiles add column if not exists weekly_noncommute_car_km numeric;
alter table public.profiles add column if not exists owns_car boolean;
alter table public.profiles add column if not exists num_dogs numeric;
alter table public.profiles add column if not exists num_cats numeric;
alter table public.profiles add column if not exists annual_water_m3 numeric;
alter table public.profiles add column if not exists bank_name text;
alter table public.profiles add column if not exists bank_balance numeric;
-- Optional: null means "prefer not to say" (the select's "None" option,
-- normalized to null client-side before saving) - matches the same
-- nullable-optional pattern as car_fuel_type/food_waste_bracket above.
alter table public.profiles add column if not exists university text;
alter table public.profiles drop constraint if exists profiles_university_check;
alter table public.profiles add constraint profiles_university_check
  check (university is null or university in ('UCL', 'Imperial', 'KCL'));

-- Optional: which country you live in - null means "prefer not to say",
-- same nullable-optional pattern as university above. Used for the
-- Account > Settings country picker and, once answered, as one of the
-- public_leaderboard() filter options below (see COUNTRY_LIST in
-- app.js, which must be kept in sync with this check constraint's list -
-- same duplication-by-necessity as university's UCL/Imperial/KCL list
-- above, one enum spelled out on each side since a SQL CHECK constraint
-- and an HTML <select>'s <option> list can't share a single source of
-- truth across a project with no build step).
alter table public.profiles add column if not exists country text;
alter table public.profiles drop constraint if exists profiles_country_check;
alter table public.profiles add constraint profiles_country_check
  check (country is null or country in (
    'Afghanistan','Albania','Algeria','Andorra','Angola','Antigua and Barbuda','Argentina','Armenia','Australia','Austria',
    'Azerbaijan','Bahamas','Bahrain','Bangladesh','Barbados','Belarus','Belgium','Belize','Benin','Bhutan',
    'Bolivia','Bosnia and Herzegovina','Botswana','Brazil','Brunei','Bulgaria','Burkina Faso','Burundi','Cabo Verde','Cambodia',
    'Cameroon','Canada','Central African Republic','Chad','Chile','China','Colombia','Comoros','Congo (Brazzaville)','Congo (Kinshasa)',
    'Costa Rica','Croatia','Cuba','Cyprus','Czechia','Denmark','Djibouti','Dominica','Dominican Republic','Ecuador',
    'Egypt','El Salvador','Equatorial Guinea','Eritrea','Estonia','Eswatini','Ethiopia','Fiji','Finland','France',
    'Gabon','Gambia','Georgia','Germany','Ghana','Greece','Grenada','Guatemala','Guinea','Guinea-Bissau',
    'Guyana','Haiti','Honduras','Hungary','Iceland','India','Indonesia','Iran','Iraq','Ireland',
    'Israel','Italy','Jamaica','Japan','Jordan','Kazakhstan','Kenya','Kiribati','Kosovo','Kuwait',
    'Kyrgyzstan','Laos','Latvia','Lebanon','Lesotho','Liberia','Libya','Liechtenstein','Lithuania','Luxembourg',
    'Madagascar','Malawi','Malaysia','Maldives','Mali','Malta','Marshall Islands','Mauritania','Mauritius','Mexico',
    'Micronesia','Moldova','Monaco','Mongolia','Montenegro','Morocco','Mozambique','Myanmar','Namibia','Nauru',
    'Nepal','Netherlands','New Zealand','Nicaragua','Niger','Nigeria','North Korea','North Macedonia','Norway','Oman',
    'Pakistan','Palau','Palestine','Panama','Papua New Guinea','Paraguay','Peru','Philippines','Poland','Portugal',
    'Qatar','Romania','Russia','Rwanda','Saint Kitts and Nevis','Saint Lucia','Saint Vincent and the Grenadines','Samoa','San Marino','Sao Tome and Principe',
    'Saudi Arabia','Senegal','Serbia','Seychelles','Sierra Leone','Singapore','Slovakia','Slovenia','Solomon Islands','Somalia',
    'South Africa','South Korea','South Sudan','Spain','Sri Lanka','Sudan','Suriname','Sweden','Switzerland','Syria',
    'Taiwan','Tajikistan','Tanzania','Thailand','Timor-Leste','Togo','Tonga','Trinidad and Tobago','Tunisia','Turkey',
    'Turkmenistan','Tuvalu','Uganda','Ukraine','United Arab Emirates','United Kingdom','United States','Uruguay','Uzbekistan','Vanuatu',
    'Vatican City','Venezuela','Vietnam','Yemen','Zambia','Zimbabwe'
  ));

-- Research opt-in (Account page): off by default, unlike every other column
-- on this table - nothing is shared until the user actively turns it on.
-- See the research_profiles / research_weeks views below for what opting in
-- actually exposes, and to whom.
alter table public.profiles add column if not exists research_opt_in boolean not null default false;

-- Leaderboard opt-in (Account > Settings): off by default, same "nothing
-- shared until actively turned on" stance as research_opt_in above. Unlike
-- friend_leaderboard() (which only ever shows friends to each other),
-- turning this on makes display_name and this week's total_kg visible to
-- ANY signed-in user via public_leaderboard() below, filterable by
-- university/country - so it's opt-in, not opt-out, and off by default.
alter table public.profiles add column if not exists leaderboard_opt_in boolean not null default false;

-- Optional: a "typical week" from before the person started tracking, used
-- on the Account page's Baseline week screen to compare This Week's card
-- against that instead of the UK average - nullable with no default, same
-- "not answered" = "use the UK average" pattern as the optional Stats-page
-- extras above. Used to be a fully-confirmed week_key picked from the
-- person's own tracked history, but that meant "before I got the app" was
-- unrepresentable - if their habits were very different before they
-- started tracking, there was no real week to point at. Then briefly a
-- small self-described jsonb blob ({commuteMode, commuteDaysPerWeek,
-- dietType, ...}) the client expanded into a synthetic week - now it's the
-- exact same shape as a real tracked week ({commute, diet,
-- confirmedCommute, confirmedDiet, alcohol, extraJourneys}, see
-- blankWeek() in app.js), built either by hand-editing the real day-by-day
-- commute/diet tables directly (the Baseline week screen's "Custom week"
-- tab reuses buildCommuteTable()/buildDietTable() from This Week) or by
-- copying one of their own past tracked weeks as an editable starting
-- point ("Copy a week" tab, copyWeekToBaseline() in app.js - a one-time
-- snapshot, not a live reference, so editing that real week afterwards on
-- This Week never silently shifts an already-set baseline). No schema
-- change needed for that shape change: this has always been a
-- deliberately unstructured jsonb blob interpreted entirely client-side.
alter table public.profiles drop column if exists baseline_week_key;
alter table public.profiles add column if not exists baseline_week jsonb;

-- Optional: "diesel" | "hybrid" | "electric" - null means use the
-- blended-average car factor (0.171 kg CO2e/km) for both commute and
-- non-commute driving, same as before this column existed.
alter table public.profiles add column if not exists car_fuel_type text;
alter table public.profiles drop constraint if exists profiles_car_fuel_type_check;
alter table public.profiles add constraint profiles_car_fuel_type_check
  check (car_fuel_type is null or car_fuel_type in ('diesel', 'hybrid', 'electric'));

-- Itemized flight log, replacing the old short_haul_flights_per_year/
-- long_haul_flights_per_year flat counts (left in place above, unused
-- going forward - no destructive schema change). flights is the raw
-- per-trip array (date optional, continent, class) the app reads back to
-- render the list; flying_yearly_kg is the total this year's worth of
-- logged flights comes to, computed client-side (see
-- computeFlyingYearlyKg() in app.js, using the FLIGHT_CONTINENT_KG/
-- FLIGHT_CLASS_MULTIPLIER factors in emission-factors.js) and written
-- alongside it purely so app_wide_weekly_average()/
-- university_weekly_average() below can read a plain number instead of
-- re-implementing the continent/class lookup in SQL.
alter table public.profiles add column if not exists flights jsonb not null default '[]'::jsonb;
alter table public.profiles add column if not exists flying_yearly_kg numeric not null default 0;

-- Electricity bill (This Year page, "Household energy"), replacing manual
-- entry of a monthly kWh figure - household_kwh_per_month (added above)
-- is now DERIVED from these three columns (see
-- computeElectricityMonthlyKwh() in app.js) rather than typed in
-- directly, but keeps being written as before so nothing downstream needs
-- to change. Nullable with no default - null means no bill has been
-- submitted yet, same "not answered" pattern as the optional extras
-- above.
alter table public.profiles add column if not exists electricity_bill_from date;
alter table public.profiles add column if not exists electricity_bill_to date;
alter table public.profiles add column if not exists electricity_bill_kwh numeric;

-- Home page "Habits" card: an opt-in, time-boxed commitment to a specific
-- behavior change (currently "meatFree" or "noFlights"), distinct from the
-- passive diet/flights/commute tracking elsewhere in the app. Keyed by
-- habit id rather than a list, since only one challenge per habit can be
-- active at once - starting a new one overwrites whatever was there before
-- (same "starting fresh replaces the old value" pattern as
-- weekly_goal_kg's presets). Two shapes coexist: {"noFlights":
-- {"startDate": "2026-08-17", "targetDays": 30}} is a streak-length
-- challenge (flying only); {"meatFree": {"startDate": "2026-08-17",
-- "targetPerWeek": 3}, "carFree": {...}} is a weekly day-cap (Eating/
-- Commuting's tailored survey flow - see chooseWeeklyTarget()/
-- setWeeklyTarget() in app.js). A habit with no key means no active
-- challenge/target for it. Deliberately doesn't store the streak count or
-- this week's day count itself: those are always recomputed client-side
-- from the existing diet/flights/commute data (see flightFreeStreakDays()/
-- mealsThisWeekMeatCount()/carDaysThisWeekCount() in app.js), so this
-- column only remembers what was committed to, not ongoing progress, and
-- can't drift out of sync with the real data.
alter table public.profiles add column if not exists habit_challenges jsonb not null default '{}'::jsonb;

-- Which habit (if any) the person opted into via the Habits card's survey
-- on the Leaderboard page - null shows the "Would you like to change your
-- habits?" prompt instead of any tile, keeping the whole feature opt-in.
-- Banking has no habit_challenges entry (it's a one-off savings nudge, not
-- a streak/target), so it's included here even though it never appears as
-- a key in habit_challenges above.
alter table public.profiles add column if not exists chosen_habit text;
alter table public.profiles drop constraint if exists profiles_chosen_habit_check;
alter table public.profiles add constraint profiles_chosen_habit_check
  check (chosen_habit is null or chosen_habit in ('eating', 'commuting', 'flying', 'banking'));

-- Optional profile photo (Account page) - a small square JPEG data URL,
-- cropped/resized to 200x200 client-side on upload (see
-- cropAndResizeImage()/handleAvatarFileSelected() in app.js) rather than a
-- Supabase Storage object: this is the only image anywhere in the app, so
-- one more text column on a row already synced by persistProfile() is
-- simpler than standing up a storage bucket + its own policies for a
-- single use. The length cap is a defense-in-depth backstop matching the
-- client-side AVATAR_MAX_DATA_URL_LENGTH check (which rejects an oversized
-- result before it's ever sent) - comfortably above a typical ~15-40KB
-- compressed avatar, well below anything that could bloat the row.
alter table public.profiles add column if not exists avatar_data_url text;
alter table public.profiles drop constraint if exists profiles_avatar_data_url_check;
alter table public.profiles add constraint profiles_avatar_data_url_check
  check (avatar_data_url is null or char_length(avatar_data_url) <= 300000);

-- ---------- weeks ----------
-- One row per user per week (week_key = that week's Monday, "YYYY-MM-DD").
-- total_kg is computed client-side (same emission-factor logic as the rest
-- of the app) and stored alongside so friends' leaderboard totals don't
-- require duplicating that math in SQL.
create table if not exists public.weeks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  week_key text not null,
  commute jsonb not null default '{}'::jsonb,
  diet jsonb not null default '{}'::jsonb,
  total_kg numeric not null default 0,
  updated_at timestamptz not null default now(),
  unique (user_id, week_key)
);

-- Per-day confirmation: a day's commute/diet choice is saved as a draft as
-- soon as it's picked, but only counts toward total_kg (and therefore the
-- weekly figures, chart, and leaderboard) once its confirm button has been
-- pressed. Added via ALTER so this is safe to re-run against a table that
-- already existed before this column was introduced.
alter table public.weeks add column if not exists confirmed_commute jsonb not null default '{}'::jsonb;
alter table public.weeks add column if not exists confirmed_diet jsonb not null default '{}'::jsonb;

-- Alcohol: a single whole-week figure (not tied to a specific day, and not
-- gated by the per-day confirm flow above - every value here, including 0,
-- is already a real answer, so it counts toward total_kg immediately).
alter table public.weeks add column if not exists alcohol jsonb not null default '{"beer":0,"wine":0,"spiritsShots":0,"spiritsAbv":40}'::jsonb;

-- commute + food only (i.e. total_kg minus alcohol), computed and stored
-- client-side same as total_kg, so the "commute + food" figure on the
-- Leaderboard's "Everyone on the app" card doesn't need to duplicate the
-- alcohol emission-factor math in SQL either.
alter table public.weeks add column if not exists commute_food_kg numeric not null default 0;

-- Per-category kg breakdown (commute_food_kg/total_kg only give combined
-- figures) - computed and stored client-side the same way as those two,
-- so commute_kg + food_kg = commute_food_kg and + alcohol_kg = total_kg.
-- Mainly for the research export (research_weeks view below), which needs
-- an actual kg CO2e breakdown per category, not just the raw day-by-day
-- commute/diet choices.
alter table public.weeks add column if not exists commute_kg numeric not null default 0;
alter table public.weeks add column if not exists food_kg numeric not null default 0;
alter table public.weeks add column if not exists alcohol_kg numeric not null default 0;

-- One-off "additional journeys" (This Week page, under Alcohol) - trips
-- beyond the regular day-by-day commute above, e.g. a weekend trip or an
-- errand. Array of { day, mode, km } objects. Same as alcohol above: not
-- gated by the per-day confirm flow, counts toward commute_kg/total_kg
-- (computed client-side, see journeyFootprint() in app.js) as soon as one
-- is added.
alter table public.weeks add column if not exists extra_journeys jsonb not null default '[]'::jsonb;

-- ---------- friendships ----------
create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users(id) on delete cascade,
  addressee_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  unique (requester_id, addressee_id),
  check (requester_id <> addressee_id)
);

-- ==================== row-level security ====================

alter table public.profiles enable row level security;
alter table public.weeks enable row level security;
alter table public.friendships enable row level security;

-- ---------- profiles policies ----------

drop policy if exists "profiles: owner can select" on public.profiles;
create policy "profiles: owner can select" on public.profiles
  for select using (auth.uid() = id);

-- Visible once a friend request exists in either direction (pending or
-- accepted) so both sides can see who a request is from/to, not just
-- confirmed friends. The leaderboard itself (friend_leaderboard()) still
-- only ever includes accepted friendships.
drop policy if exists "profiles: friends can select" on public.profiles;
create policy "profiles: friends can select" on public.profiles
  for select using (
    exists (
      select 1 from public.friendships f
      where f.status in ('pending', 'accepted')
        and ((f.requester_id = auth.uid() and f.addressee_id = profiles.id)
          or (f.addressee_id = auth.uid() and f.requester_id = profiles.id))
    )
  );

drop policy if exists "profiles: owner can insert" on public.profiles;
create policy "profiles: owner can insert" on public.profiles
  for insert with check (auth.uid() = id);

drop policy if exists "profiles: owner can update" on public.profiles;
create policy "profiles: owner can update" on public.profiles
  for update using (auth.uid() = id);

-- ---------- weeks policies ----------

drop policy if exists "weeks: owner full access" on public.weeks;
create policy "weeks: owner full access" on public.weeks
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Friends do NOT get direct table access to weeks (that would expose full
-- day-by-day commute/diet detail) — they only see totals, via the
-- friend_leaderboard() function below.

-- ---------- friendships policies ----------

drop policy if exists "friendships: view own" on public.friendships;
create policy "friendships: view own" on public.friendships
  for select using (auth.uid() = requester_id or auth.uid() = addressee_id);

drop policy if exists "friendships: create as requester" on public.friendships;
create policy "friendships: create as requester" on public.friendships
  for insert with check (auth.uid() = requester_id);

drop policy if exists "friendships: addressee can respond" on public.friendships;
create policy "friendships: addressee can respond" on public.friendships
  for update using (auth.uid() = addressee_id) with check (auth.uid() = addressee_id);

drop policy if exists "friendships: either side can delete" on public.friendships;
create policy "friendships: either side can delete" on public.friendships
  for delete using (auth.uid() = requester_id or auth.uid() = addressee_id);

-- ==================== helper functions ====================

-- Look up a user id by email, for sending a friend request. Returns null if
-- no match. security definer so it can read auth.users without granting
-- broad access; only ever returns a bare id, never other account details.
--
-- Every function below is preceded by a DROP FUNCTION IF EXISTS: Postgres
-- rejects CREATE OR REPLACE FUNCTION when the return columns change
-- ("cannot change return type of existing function" / "Row type defined
-- by OUT parameters is different"), and several of these have gained
-- columns across earlier versions of this file. Dropping first makes
-- every function here safe to re-run regardless of which version you last
-- applied.
drop function if exists public.find_user_by_email(text);

create or replace function public.find_user_by_email(lookup_email text)
returns uuid
language sql
security definer
set search_path = public
as $$
  select id from auth.users where email = lower(lookup_email) limit 1;
$$;

revoke all on function public.find_user_by_email(text) from public;
grant execute on function public.find_user_by_email(text) to authenticated;

-- Count of days (0-7) where BOTH commute and diet are confirmed for a
-- week - the same per-day bar as a "✓ FULL" week just applied one day at
-- a time, used by friend_leaderboard() below to rank a live, still-in-
-- progress week fairly (by average daily kg) rather than by raw total,
-- which would otherwise reward simply not having logged yet.
drop function if exists public.week_days_confirmed(jsonb, jsonb);

create or replace function public.week_days_confirmed(confirmed_commute jsonb, confirmed_diet jsonb)
returns integer
language sql
immutable
as $$
  select
    (case when confirmed_commute @> '{"mon":true}'::jsonb and confirmed_diet @> '{"mon":true}'::jsonb then 1 else 0 end) +
    (case when confirmed_commute @> '{"tue":true}'::jsonb and confirmed_diet @> '{"tue":true}'::jsonb then 1 else 0 end) +
    (case when confirmed_commute @> '{"wed":true}'::jsonb and confirmed_diet @> '{"wed":true}'::jsonb then 1 else 0 end) +
    (case when confirmed_commute @> '{"thu":true}'::jsonb and confirmed_diet @> '{"thu":true}'::jsonb then 1 else 0 end) +
    (case when confirmed_commute @> '{"fri":true}'::jsonb and confirmed_diet @> '{"fri":true}'::jsonb then 1 else 0 end) +
    (case when confirmed_commute @> '{"sat":true}'::jsonb and confirmed_diet @> '{"sat":true}'::jsonb then 1 else 0 end) +
    (case when confirmed_commute @> '{"sun":true}'::jsonb and confirmed_diet @> '{"sun":true}'::jsonb then 1 else 0 end);
$$;

revoke all on function public.week_days_confirmed(jsonb, jsonb) from public;
grant execute on function public.week_days_confirmed(jsonb, jsonb) to authenticated;

-- Leaderboard: self + accepted friends' totals for one week, with display
-- names. Everything else about a friend's week stays private. Only weeks
-- with at least one confirmed day are included - otherwise a week with
-- nothing but unconfirmed drafts (total_kg = 0) would misleadingly rank as
-- a perfect zero-carbon week.
--
-- Ranked by average daily kg (total_kg / days_confirmed), not raw
-- total_kg - this is the one leaderboard that deliberately works on a
-- live, still-in-progress week (see week_is_fully_confirmed()'s comment
-- below), so ranking by total would let someone who's simply behind on
-- logging (say, only Monday confirmed by Friday) look artificially
-- "better" than someone who's confirmed every day so far - not because
-- they emit less, but because they've logged less. days_confirmed is
-- also returned so the client can show "X/Y days" alongside the total.
drop function if exists public.friend_leaderboard(text);

create or replace function public.friend_leaderboard(target_week_key text)
returns table (user_id uuid, display_name text, total_kg numeric, days_confirmed integer, is_self boolean)
language sql
security definer
set search_path = public
as $$
  select
    w.user_id, p.display_name, w.total_kg,
    public.week_days_confirmed(w.confirmed_commute, w.confirmed_diet) as days_confirmed,
    (w.user_id = auth.uid()) as is_self
  from public.weeks w
  join public.profiles p on p.id = w.user_id
  where w.week_key = target_week_key
    and (
      exists (select 1 from jsonb_each_text(w.confirmed_commute) kv where kv.value = 'true')
      or exists (select 1 from jsonb_each_text(w.confirmed_diet) kv where kv.value = 'true')
    )
    and (
      w.user_id = auth.uid()
      or exists (
        select 1 from public.friendships f
        where f.status = 'accepted'
          and ((f.requester_id = auth.uid() and f.addressee_id = w.user_id)
            or (f.addressee_id = auth.uid() and f.requester_id = w.user_id))
      )
    )
  order by (w.total_kg / greatest(1, public.week_days_confirmed(w.confirmed_commute, w.confirmed_diet))) asc;
$$;

revoke all on function public.friend_leaderboard(text) from public;
grant execute on function public.friend_leaderboard(text) to authenticated;

-- Same ranking logic as friend_leaderboard() above (average daily kg,
-- at-least-one-confirmed-day gate, live in-progress week), but scoped to
-- everyone with leaderboard_opt_in = true instead of accepted friends -
-- opting in makes your display_name and this week's total_kg visible to
-- any signed-in user calling this, filtered by university/country if
-- given (both optional; null means "everyone opted in, regardless").
-- is_self is still computed, and your own row is still included whenever
-- it matches the filters AND you've opted in - not opting in hides you
-- from this list entirely, including from your own view of it, since the
-- whole point of the toggle is controlling your own visibility.
drop function if exists public.public_leaderboard(text, text, text);

create or replace function public.public_leaderboard(target_week_key text, filter_university text default null, filter_country text default null)
returns table (user_id uuid, display_name text, total_kg numeric, days_confirmed integer, is_self boolean)
language sql
security definer
set search_path = public
as $$
  select
    w.user_id, p.display_name, w.total_kg,
    public.week_days_confirmed(w.confirmed_commute, w.confirmed_diet) as days_confirmed,
    (w.user_id = auth.uid()) as is_self
  from public.weeks w
  join public.profiles p on p.id = w.user_id
  where w.week_key = target_week_key
    and p.leaderboard_opt_in = true
    and (filter_university is null or p.university = filter_university)
    and (filter_country is null or p.country = filter_country)
    and (
      exists (select 1 from jsonb_each_text(w.confirmed_commute) kv where kv.value = 'true')
      or exists (select 1 from jsonb_each_text(w.confirmed_diet) kv where kv.value = 'true')
    )
  order by (w.total_kg / greatest(1, public.week_days_confirmed(w.confirmed_commute, w.confirmed_diet))) asc;
$$;

revoke all on function public.public_leaderboard(text, text, text) from public;
grant execute on function public.public_leaderboard(text, text, text) to authenticated;

-- Every day of the week (both commute and diet) confirmed - a stricter bar
-- than friend_leaderboard()'s "at least one confirmed day", used below for
-- averages so a week where only Monday got confirmed doesn't drag the
-- average down as if it were a real full week. NOT used for
-- friend_leaderboard() itself, which needs to keep working on a live,
-- still-in-progress "this week".
drop function if exists public.week_is_fully_confirmed(jsonb);

create or replace function public.week_is_fully_confirmed(confirmed jsonb)
returns boolean
language sql
immutable
as $$
  select confirmed @> '{"mon":true,"tue":true,"wed":true,"thu":true,"fri":true,"sat":true,"sun":true}'::jsonb;
$$;

revoke all on function public.week_is_fully_confirmed(jsonb) from public;
grant execute on function public.week_is_fully_confirmed(jsonb) to authenticated;

-- All-time weekly average: self + accepted friends' average confirmed-week
-- total_kg (commute + food only - weeks that aren't fully confirmed for
-- every day are excluded from the average, see week_is_fully_confirmed()
-- above). Flights and home electricity are yearly,
-- not weekly, figures, so the app amortizes each person's yearly totals
-- into a weekly-equivalent client-side (see averageConfirmedWeekly() /
-- SHORT_HAUL_FLIGHT_KG etc. in app.js) and adds it on top of the average
-- this function returns, using the flight/home-energy profiles columns
-- friends can already read via the "profiles: friends can select" policy.
drop function if exists public.friend_weekly_average();

create or replace function public.friend_weekly_average()
returns table (user_id uuid, display_name text, avg_weekly_kg numeric, weeks_confirmed integer, is_self boolean)
language sql
security definer
set search_path = public
as $$
  select
    p.id as user_id,
    p.display_name,
    coalesce(avg(w.total_kg), 0) as avg_weekly_kg,
    count(w.*)::int as weeks_confirmed,
    (p.id = auth.uid()) as is_self
  from public.profiles p
  left join public.weeks w on w.user_id = p.id
    and public.week_is_fully_confirmed(w.confirmed_commute)
    and public.week_is_fully_confirmed(w.confirmed_diet)
  where
    p.id = auth.uid()
    or exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and ((f.requester_id = auth.uid() and f.addressee_id = p.id)
          or (f.addressee_id = auth.uid() and f.requester_id = p.id))
    )
  group by p.id, p.display_name;
$$;

revoke all on function public.friend_weekly_average() from public;
grant execute on function public.friend_weekly_average() to authenticated;

-- ---------- Leaderboard leagues (Vegan / Veggie / Commute / Flight-free) ----------
-- Three helpers, each "every CONFIRMED day this week matched, and at
-- least one day was confirmed" (an unconfirmed day is unknown, not a
-- pass or a fail, and a week with nothing confirmed at all shouldn't
-- register as a perfect week by default) - same privacy shape as
-- week_days_confirmed() above: reads the raw diet/commute jsonb, but
-- only ever returns a single boolean, never the day-by-day detail
-- itself. week_is_veggie also passes for a fully vegan week (vegan is a
-- stricter subset of meat-free, not a separate condition), so someone in
-- the Vegan league is in the Veggie league too, same as real dietary
-- categories nest.
drop function if exists public.week_is_vegan(jsonb, jsonb);

create or replace function public.week_is_vegan(diet jsonb, confirmed_diet jsonb)
returns boolean
language sql
immutable
as $$
  select
    exists (select 1 from jsonb_each_text(confirmed_diet) kv where kv.value = 'true')
    and not exists (
      select 1 from jsonb_each_text(confirmed_diet) kv
      where kv.value = 'true' and coalesce(diet -> kv.key ->> 'type', '') <> 'vegan'
    );
$$;

revoke all on function public.week_is_vegan(jsonb, jsonb) from public;
grant execute on function public.week_is_vegan(jsonb, jsonb) to authenticated;

drop function if exists public.week_is_veggie(jsonb, jsonb);

create or replace function public.week_is_veggie(diet jsonb, confirmed_diet jsonb)
returns boolean
language sql
immutable
as $$
  select
    exists (select 1 from jsonb_each_text(confirmed_diet) kv where kv.value = 'true')
    and not exists (
      select 1 from jsonb_each_text(confirmed_diet) kv
      where kv.value = 'true' and coalesce(diet -> kv.key ->> 'type', '') = 'meat'
    );
$$;

revoke all on function public.week_is_veggie(jsonb, jsonb) from public;
grant execute on function public.week_is_veggie(jsonb, jsonb) to authenticated;

drop function if exists public.week_is_car_free(jsonb, jsonb);

create or replace function public.week_is_car_free(commute jsonb, confirmed_commute jsonb)
returns boolean
language sql
immutable
as $$
  select
    exists (select 1 from jsonb_each_text(confirmed_commute) kv where kv.value = 'true')
    and not exists (
      select 1 from jsonb_each_text(confirmed_commute) kv
      where kv.value = 'true' and coalesce(commute ->> kv.key, '') = 'car'
    );
$$;

revoke all on function public.week_is_car_free(jsonb, jsonb) from public;
grant execute on function public.week_is_car_free(jsonb, jsonb) to authenticated;

-- Self + accepted friends' league membership for one week - Vegan/Veggie/
-- Commute (car-free) from the three helpers above, plus flight_free_days
-- (days since the most recent DATED flight anywhere in profiles.flights,
-- null if none logged), plus is_on_track_for_goal. Deliberately doesn't
-- fall back to a "no history" streak the way the personal Habits card's
-- flightFreeStreakDays() does (that fallback exists so one person always
-- has a number to watch, but a group ranking should only compare people
-- against their actual logged history, not a self-declared "starting
-- now"). Same privacy shape as friend_leaderboard()/friend_weekly_average()
-- above: reads the raw diet/commute/flights jsonb server-side, returns
-- only the derived per-person flags a client can safely see.
--
-- is_on_track_for_goal mirrors the client's own goalForWeek()/statusClass()
-- definition: total_kg so far this week at or under weekly_goal_kg
-- prorated to how much of the week has elapsed (Monday = 1/7 ... Sunday =
-- 7/7) - trivially true for everyone before anyone's logged anything, so
-- it also requires at least one confirmed day this week, same gate
-- friend_leaderboard() uses. day_index is supplied by the client (which
-- day of the week it is where THEY are, 1=Monday..7=Sunday) rather than
-- computed from the server's current_date, since the server has no
-- reliable notion of the caller's local day - same reasoning
-- target_week_key is already client-supplied for. Defaults to 7 (a full
-- week, i.e. no proration) so an old client that doesn't pass it yet still
-- gets a sane, if less precise, answer instead of an error.
drop function if exists public.friend_leagues(text);
drop function if exists public.friend_leagues(text, integer);

create or replace function public.friend_leagues(target_week_key text, day_index integer default 7)
returns table (
  user_id uuid, display_name text, is_self boolean,
  is_vegan_week boolean, is_veggie_week boolean, is_car_free_week boolean,
  flight_free_days integer, is_on_track_for_goal boolean
)
language sql
security definer
set search_path = public
as $$
  select
    p.id as user_id,
    p.display_name,
    (p.id = auth.uid()) as is_self,
    coalesce(public.week_is_vegan(w.diet, w.confirmed_diet), false) as is_vegan_week,
    coalesce(public.week_is_veggie(w.diet, w.confirmed_diet), false) as is_veggie_week,
    coalesce(public.week_is_car_free(w.commute, w.confirmed_commute), false) as is_car_free_week,
    (
      select (current_date - max((f ->> 'date')::date))::int
      from jsonb_array_elements(coalesce(p.flights, '[]'::jsonb)) f
      where f ->> 'date' is not null
    ) as flight_free_days,
    (
      (
        exists (select 1 from jsonb_each_text(coalesce(w.confirmed_commute, '{}'::jsonb)) kv where kv.value = 'true')
        or exists (select 1 from jsonb_each_text(coalesce(w.confirmed_diet, '{}'::jsonb)) kv where kv.value = 'true')
      )
      and coalesce(w.total_kg, 0) <= p.weekly_goal_kg * (greatest(1, least(7, day_index))::numeric / 7)
    ) as is_on_track_for_goal
  from public.profiles p
  left join public.weeks w on w.user_id = p.id and w.week_key = target_week_key
  where
    p.id = auth.uid()
    or exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and ((f.requester_id = auth.uid() and f.addressee_id = p.id)
          or (f.addressee_id = auth.uid() and f.requester_id = p.id))
    );
$$;

revoke all on function public.friend_leagues(text, integer) from public;
grant execute on function public.friend_leagues(text, integer) to authenticated;

-- App-wide averages across every account, not just friends - for the
-- Leaderboard page's "Everyone on the app" card. Two figures:
--   avg_commute_food_alcohol_kg - commute + food + alcohol (total_kg), no
--     duplicated math needed since it's already stored per week. This
--     used to be commute + food only (commute_food_kg, excluding
--     alcohol) - widened to include alcohol too, since there's no longer
--     a good reason for this figure to leave it out when the fuller
--     avg_total_kg figure right next to it already includes it.
--   avg_total_kg - the fuller figure that matches "Stats page yearly
--     total / 52" for each user (commute + food + alcohol, plus a
--     weekly-equivalent share of flights, home energy, buying goods, and
--     any optional extras they've answered - mirrors weeklyExtrasFor() in
--     app.js). Computing this needs every eligible user's profile, which
--     this function can't expose row-by-row without breaking the
--     "aggregate only" privacy guarantee it exists for - so unlike the
--     client-side friends version, the emission-factor constants below are
--     duplicated into SQL. Flying is the one exception - it reads the
--     pre-computed flying_yearly_kg column instead of re-implementing the
--     continent/class lookup here (see computeFlyingYearlyKg() in app.js).
--     If any of GRID_ELECTRICITY_KG_PER_KWH, CLOTHING_ITEM_KG,
--     GAS_HEATING_KG_PER_KWH, TRANSPORT_FACTORS.car,
--     CAR_MANUFACTURING_AMORTIZED_KG_PER_YEAR, DOG_KG_PER_YEAR,
--     CAT_KG_PER_YEAR, WATER_KG_PER_M3, or BANK_KG_PER_POUND_PER_YEAR ever
--     change in app.js, update the matching literal here too.
-- Deliberately returns ONLY these two aggregates plus a headcount - never
-- any user_id, name, or per-person row - so it's safe to expose to any
-- signed-in user with no friendship relationship required.
--
-- This function's output columns have changed more than once (most
-- recently: avg_commute_food_kg -> avg_commute_food_alcohol_kg); Postgres
-- won't let CREATE OR REPLACE change a function's output columns, so the
-- old version has to be dropped first (safe: nothing else in this schema
-- depends on it).
drop function if exists public.app_wide_weekly_average();

create or replace function public.app_wide_weekly_average()
returns table (avg_commute_food_alcohol_kg numeric, avg_total_kg numeric, user_count integer)
language sql
security definer
set search_path = public
as $$
  with eligible_weeks as (
    select w.user_id, w.total_kg, w.commute_food_kg
    from public.weeks w
    where
      public.week_is_fully_confirmed(w.confirmed_commute)
      and public.week_is_fully_confirmed(w.confirmed_diet)
  ),
  per_user as (
    select
      user_id,
      avg(commute_food_kg) as avg_commute_food_kg,
      avg(total_kg) as avg_commute_food_alcohol_kg
    from eligible_weeks
    group by user_id
  ),
  per_user_extras as (
    select
      pu.avg_commute_food_alcohol_kg as avg_commute_food_alcohol_kg,
      pu.avg_commute_food_alcohol_kg
        + (
            coalesce(p.flying_yearly_kg, 0)
            + (coalesce(p.household_kwh_per_month, 0) * 12 * 0.2) / greatest(1, coalesce(p.household_people, 1))
            + (coalesce(p.clothes_per_month, 0) * 12 * 10)
            + case when p.annual_gas_kwh is not null then (p.annual_gas_kwh * 0.18) / greatest(1, coalesce(p.household_people, 1)) else 0 end
            + case when p.weekly_noncommute_car_km is not null then
                p.weekly_noncommute_car_km * 52 * (case p.car_fuel_type
                  when 'diesel' then 0.171
                  when 'hybrid' then 0.111
                  when 'electric' then 0.058
                  else 0.171
                end)
              else 0 end
            + case when p.owns_car then 700 else 0 end
            + case when p.num_dogs is not null or p.num_cats is not null then
                (coalesce(p.num_dogs, 0) * 770 + coalesce(p.num_cats, 0) * 310) / greatest(1, coalesce(p.household_people, 1))
              else 0 end
            + case when p.annual_water_m3 is not null then (p.annual_water_m3 * 0.32) / greatest(1, coalesce(p.household_people, 1)) else 0 end
            + case when p.bank_name is not null and p.bank_balance is not null then
                p.bank_balance * (case p.bank_name
                  when 'barclays' then 0.2376
                  when 'hsbc' then 0.2170
                  when 'firstDirect' then 0.2170
                  when 'chase' then 0.1897
                  when 'santander' then 0.1742
                  when 'natwest' then 0.1295
                  when 'rbs' then 0.1295
                  when 'monzo' then 0.1088
                  when 'lloyds' then 0.0704
                  when 'halifax' then 0.0704
                  when 'metroBank' then 0.0694
                  when 'starling' then 0.0610
                  when 'virginMoney' then 0.0517
                  when 'nationwide' then 0.0432
                  when 'cooperative' then 0.0328
                  when 'triodos' then 0.0317
                  else 0
                end)
              else 0 end
          ) / 52.0 as avg_total_kg
    from per_user pu
    join public.profiles p on p.id = pu.user_id
  )
  select
    coalesce(avg(avg_commute_food_alcohol_kg), 0) as avg_commute_food_alcohol_kg,
    coalesce(avg(avg_total_kg), 0) as avg_total_kg,
    count(*)::int as user_count
  from per_user_extras;
$$;

revoke all on function public.app_wide_weekly_average() from public;
grant execute on function public.app_wide_weekly_average() to authenticated;

-- Same duplicated-formula pattern as app_wide_weekly_average() above (see
-- its comment for why - can't read other users' profiles client-side, so
-- this has to recompute the yearly-extras formula in SQL too), scoped to
-- whichever university is passed in - backs the Home page's "Uni average"
-- comparison chip. Returns a weekly-equivalent figure (same convention as
-- app_wide_weekly_average()), which app.js multiplies by 52 for the yearly
-- comparison. If the formula above ever changes, this needs the same edit.
create or replace function public.university_weekly_average(target_university text)
returns table (avg_total_kg numeric, user_count integer)
language sql
security definer
set search_path = public
as $$
  with eligible_weeks as (
    select w.user_id, w.total_kg
    from public.weeks w
    where
      public.week_is_fully_confirmed(w.confirmed_commute)
      and public.week_is_fully_confirmed(w.confirmed_diet)
  ),
  per_user as (
    select user_id, avg(total_kg) as avg_commute_food_alcohol_kg
    from eligible_weeks
    group by user_id
  ),
  per_user_extras as (
    select
      pu.avg_commute_food_alcohol_kg
        + (
            coalesce(p.flying_yearly_kg, 0)
            + (coalesce(p.household_kwh_per_month, 0) * 12 * 0.2) / greatest(1, coalesce(p.household_people, 1))
            + (coalesce(p.clothes_per_month, 0) * 12 * 10)
            + case when p.annual_gas_kwh is not null then (p.annual_gas_kwh * 0.18) / greatest(1, coalesce(p.household_people, 1)) else 0 end
            + case when p.weekly_noncommute_car_km is not null then
                p.weekly_noncommute_car_km * 52 * (case p.car_fuel_type
                  when 'diesel' then 0.171
                  when 'hybrid' then 0.111
                  when 'electric' then 0.058
                  else 0.171
                end)
              else 0 end
            + case when p.owns_car then 700 else 0 end
            + case when p.num_dogs is not null or p.num_cats is not null then
                (coalesce(p.num_dogs, 0) * 770 + coalesce(p.num_cats, 0) * 310) / greatest(1, coalesce(p.household_people, 1))
              else 0 end
            + case when p.annual_water_m3 is not null then (p.annual_water_m3 * 0.32) / greatest(1, coalesce(p.household_people, 1)) else 0 end
            + case when p.bank_name is not null and p.bank_balance is not null then
                p.bank_balance * (case p.bank_name
                  when 'barclays' then 0.2376
                  when 'hsbc' then 0.2170
                  when 'firstDirect' then 0.2170
                  when 'chase' then 0.1897
                  when 'santander' then 0.1742
                  when 'natwest' then 0.1295
                  when 'rbs' then 0.1295
                  when 'monzo' then 0.1088
                  when 'lloyds' then 0.0704
                  when 'halifax' then 0.0704
                  when 'metroBank' then 0.0694
                  when 'starling' then 0.0610
                  when 'virginMoney' then 0.0517
                  when 'nationwide' then 0.0432
                  when 'cooperative' then 0.0328
                  when 'triodos' then 0.0317
                  else 0
                end)
              else 0 end
          ) / 52.0 as avg_total_kg
    from per_user pu
    join public.profiles p on p.id = pu.user_id
    where p.university = target_university
  )
  select
    coalesce(avg(avg_total_kg), 0) as avg_total_kg,
    count(*)::int as user_count
  from per_user_extras;
$$;

revoke all on function public.university_weekly_average(text) from public;
grant execute on function public.university_weekly_average(text) to authenticated;

-- Total accounts ever created (auth.users), not just people with a
-- confirmed week the way app_wide_weekly_average()'s user_count is scoped -
-- backs the Leaderboard's "Everyone on the app" card. Just a count, no
-- rows/emails/names returned, so unlike the research-export functions
-- below this is safe to expose to every signed-in user, not just the app
-- owner. security definer + explicit search_path so it can read auth.users
-- (not otherwise selectable by the authenticated role) without granting
-- broader access to it.
create or replace function public.total_signups()
returns integer
language sql
security definer
set search_path = public
as $$
  select count(*)::int from auth.users;
$$;

revoke all on function public.total_signups() from public;
grant execute on function public.total_signups() to authenticated;

-- ==================== research opt-in views ====================

-- For calibrating the UK_AVERAGE_ASSUMPTIONS / UK-average methodology in
-- app.js against real usage data, once enough people have opted in (see
-- research_opt_in on profiles, off by default). Two views, each already
-- filtered to opted-in users only:
--   research_profiles - one row per opted-in user: the yearly-estimate
--     inputs from the Stats page (commute distance, household size, flights,
--     home energy, clothing, gas heating, non-commute driving, car
--     ownership, pets, water). Deliberately excludes id, display_name,
--     weekly_goal_kg, and both bank_name/bank_balance - banking is excluded
--     per the opt-in's own description ("all anonymous data bar banking"),
--     and id/display_name are excluded so a row can't be tied back to a
--     specific account from this view alone.
--   research_weeks - one row per opted-in user per week: the actual
--     day-by-day commute/diet choices and alcohol figures behind their
--     weekly totals, useful for checking the real distribution of commute
--     modes and meat/veggie/vegan choices against the assumptions in
--     UK_AVERAGE_ASSUMPTIONS, PLUS the actual computed kg CO2e breakdown
--     for that week (commute_kg, food_kg, alcohol_kg, and the pre-existing
--     commute_food_kg/total_kg combined figures) - so the exported data
--     covers both "what did they choose" and "what did it come to in
--     kg CO2e", not just one or the other. Also excludes user_id/display_name.
--     Also includes the user's one-way commute_distance_km (from profiles,
--     via the join already needed for the research_opt_in check) so the
--     Excel export's commute-mode breakdown can compute an actual kg CO2e
--     figure per mode, not just a count - a coarse km figure on its own
--     doesn't identify anyone, and this view still can't be joined back to
--     research_profiles (no shared key between them).
--
-- Neither view is granted to `authenticated` or `anon` - the app itself
-- never queries them, and a signed-in user has no way to read them through
-- the client. They're for the app owner only, via the Supabase SQL Editor
-- (which connects with full database access regardless of grants/RLS) -
-- e.g. `select * from public.research_profiles;`. This is "anonymous" in
-- the sense that nothing here is exposed to other users or to the client
-- app, and no name/email/id travels with the row - but since this is the
-- app owner's own database, cross-referencing auth.users directly would
-- still theoretically be possible; these views just don't do that
-- correlation themselves.
create or replace view public.research_profiles as
select
  commute_distance_km,
  food_waste_bracket,
  short_haul_flights_per_year,
  long_haul_flights_per_year,
  household_people,
  household_kwh_per_month,
  clothes_per_month,
  annual_gas_kwh,
  weekly_noncommute_car_km,
  owns_car,
  num_dogs,
  num_cats,
  annual_water_m3,
  car_fuel_type,
  flights,
  flying_yearly_kg,
  electricity_bill_from,
  electricity_bill_to,
  electricity_bill_kwh
from public.profiles
where research_opt_in = true;

-- New output columns must be appended at the end, never inserted before
-- existing ones - CREATE OR REPLACE VIEW treats columns positionally, so
-- inserting a column earlier in the list reads as "rename the existing
-- column at that position" and fails (verified: reproduced
-- "cannot change name of view column ... to ..." by upgrading a database
-- that already had the old column order, then fixed by moving the three
-- new columns after commute_food_kg/total_kg instead of before them).
create or replace view public.research_weeks as
select
  w.week_key,
  w.commute,
  w.diet,
  w.confirmed_commute,
  w.confirmed_diet,
  w.alcohol,
  w.commute_food_kg,
  w.total_kg,
  w.commute_kg,
  w.food_kg,
  w.alcohol_kg,
  p.commute_distance_km,
  w.extra_journeys
from public.weeks w
join public.profiles p on p.id = w.user_id
where p.research_opt_in = true;

revoke all on public.research_profiles from public, authenticated, anon;
revoke all on public.research_weeks from public, authenticated, anon;

-- In-app access to the two views above, for the Account page's "Download
-- opted-in research data" button (only shown there when signed in as the
-- app owner) - an alternative to querying the views directly in the SQL
-- Editor. Unlike the views, these ARE granted to `authenticated` so the
-- client can call them via RPC, but each one only ever returns rows when
-- the caller's own auth.users email matches the hardcoded owner email
-- below - anyone else gets an empty result, not an error, so the
-- function's existence doesn't itself reveal anything. If the app owner's
-- account email ever changes, update the literal in both functions.
drop function if exists public.research_export_profiles();

create or replace function public.research_export_profiles()
returns setof public.research_profiles
language sql
security definer
set search_path = public
as $$
  select rp.* from public.research_profiles rp
  where (select email from auth.users where id = auth.uid()) = 'jack.s.brown@outlook.com';
$$;

revoke all on function public.research_export_profiles() from public;
grant execute on function public.research_export_profiles() to authenticated;

drop function if exists public.research_export_weeks();

create or replace function public.research_export_weeks()
returns setof public.research_weeks
language sql
security definer
set search_path = public
as $$
  select rw.* from public.research_weeks rw
  where (select email from auth.users where id = auth.uid()) = 'jack.s.brown@outlook.com';
$$;

revoke all on function public.research_export_weeks() from public;
grant execute on function public.research_export_weeks() to authenticated;

-- ==================== account deletion ====================

-- Lets a signed-in user permanently delete their own account (Account
-- page, "Delete account" - separate from "Reset all data", which only
-- clears profile/week data and keeps the login working). Apple's App
-- Store review guidelines require any app that supports account creation
-- to also offer account deletion that's easy to find, hence this.
--
-- SECURITY DEFINER because the authenticated/anon roles have no direct
-- access to auth.users - but scoped strictly to auth.uid(), so this can
-- only ever delete the CALLER's own account, never anyone else's, no
-- matter what id is passed in (nothing is passed in - there's no
-- parameter, it's always "whoever is calling this").
--
-- profiles, weeks, and friendships all have "on delete cascade" foreign
-- keys into auth.users(id) already, so deleting the auth.users row alone
-- cleans up every table this app owns - nothing else needs to run here.
drop function if exists public.delete_own_account();

create or replace function public.delete_own_account()
returns void
language sql
security definer
set search_path = public
as $$
  delete from auth.users where id = auth.uid();
$$;

revoke all on function public.delete_own_account() from public;
grant execute on function public.delete_own_account() to authenticated;

-- ==================== EcoImpact (Prototype 2) ====================
-- The current app keeps each signed-in user's survey answers as one JSON
-- document. Self-contained (only references auth.users), so it can be run
-- on its own against a database that already has everything above.
-- The tables above stay in place so no Prototype 1 data is lost.

create table if not exists public.survey_responses (
  user_id uuid primary key references auth.users(id) on delete cascade,
  survey_data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.survey_responses enable row level security;

drop policy if exists "survey_responses: owner full access" on public.survey_responses;
create policy "survey_responses: owner full access" on public.survey_responses
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------- EcoImpact memberships (£2/year via Stripe) ----------
-- One row per paying member, written only by the stripe-webhook Edge
-- Function (supabase/functions/stripe-webhook) using the service-role key.
-- Members can read their own row; there are deliberately no insert/update
-- policies, so nobody can mark themselves as paid from the app.

create table if not exists public.memberships (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stripe_customer_id text unique,
  stripe_subscription_id text,
  status text not null default 'inactive',
  current_period_end timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.memberships enable row level security;

drop policy if exists "memberships: owner can select" on public.memberships;
create policy "memberships: owner can select" on public.memberships
  for select using (auth.uid() = user_id);

-- True for the app owner, or for anyone whose Stripe subscription is active
-- and paid up. Used by the app (via membership_status) and by the
-- survey_responses policy below, so the paywall is enforced server-side.
create or replace function public.has_access()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(lower(auth.jwt() ->> 'email') = 'jack.s.brown@outlook.com', false)
    or exists (
      select 1 from public.memberships
      where user_id = auth.uid()
        and status in ('active', 'trialing', 'past_due')
        and current_period_end > now()
    );
$$;

drop function if exists public.membership_status();
create function public.membership_status()
returns table (has_access boolean, is_owner boolean, status text, current_period_end timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select
    public.has_access(),
    coalesce(lower(auth.jwt() ->> 'email') = 'jack.s.brown@outlook.com', false),
    m.status,
    m.current_period_end
  from (select 1) as one
  left join public.memberships m on m.user_id = auth.uid();
$$;

revoke all on function public.has_access() from public;
revoke all on function public.membership_status() from public;
grant execute on function public.has_access() to authenticated;
grant execute on function public.membership_status() to authenticated;

-- Survey answers can only be read or saved by members (and the owner).
drop policy if exists "survey_responses: owner full access" on public.survey_responses;
drop policy if exists "survey_responses: members full access" on public.survey_responses;
create policy "survey_responses: members full access" on public.survey_responses
  for all using (auth.uid() = user_id and public.has_access())
  with check (auth.uid() = user_id and public.has_access());

-- ---------- Free access list ----------
-- Email addresses listed here get full access without paying (friends,
-- testers, partners). Add or remove rows in the Supabase Table Editor.
-- expires_at is optional; leave it empty for no end date. Nobody can read
-- or change this table from the app (RLS on, no policies); only the
-- functions below, which run as the database owner, look at it.

create table if not exists public.free_access (
  email text primary key,
  note text,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.free_access enable row level security;

create or replace function public.has_free_access()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.free_access
    where lower(email) = lower(auth.jwt() ->> 'email')
      and (expires_at is null or expires_at > now())
  );
$$;

create or replace function public.has_access()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(lower(auth.jwt() ->> 'email') = 'jack.s.brown@outlook.com', false)
    or public.has_free_access()
    or exists (
      select 1 from public.memberships
      where user_id = auth.uid()
        and status in ('active', 'trialing', 'past_due')
        and current_period_end > now()
    );
$$;

-- Adds is_free (on the free access list); the return type changes, so the
-- old version is dropped first.
drop function if exists public.membership_status();
create function public.membership_status()
returns table (has_access boolean, is_owner boolean, is_free boolean, status text, current_period_end timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select
    public.has_access(),
    coalesce(lower(auth.jwt() ->> 'email') = 'jack.s.brown@outlook.com', false),
    public.has_free_access(),
    m.status,
    m.current_period_end
  from (select 1) as one
  left join public.memberships m on m.user_id = auth.uid();
$$;

revoke all on function public.has_free_access() from public;
revoke all on function public.membership_status() from public;
grant execute on function public.has_free_access() to authenticated;
grant execute on function public.membership_status() to authenticated;

-- ---------- Friends (Prototype 2) ----------
-- Reuses Prototype 1's friendships table, profiles.display_name and
-- find_user_by_email() above, so existing friendships carry over. The app
-- saves each member's yearly total alongside their answers, and
-- friends_footprints() returns only names and totals for you and your
-- accepted friends, never anyone's answers.

alter table public.survey_responses add column if not exists total_yearly numeric;

-- A survey counts as finished only with a real finish time, or the old
-- "earlier" marker (surveys saved before finish times were kept) backed by
-- a finished survey in the history. Half-done surveys never count, in the
-- analytics, leagues, friends' totals or groups.
create or replace function public.survey_finished(p_user uuid, p_data jsonb)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_data is null then return false; end if;
  if coalesce(nullif(p_data ->> 'completedAt', ''), 'earlier') <> 'earlier' then return true; end if;
  return p_data ->> 'completedAt' = 'earlier'
    and exists (select 1 from public.survey_history h where h.user_id = p_user);
end;
$$;
revoke all on function public.survey_finished(uuid, jsonb) from public, anon, authenticated;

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

-- ---------- Free mode (October 2026) ----------
-- Everything is free for signed-in users; the £2 a year is optional
-- support (memberships still records supporters). Matches FREE_MODE in
-- app.js. To bring the paywall back, re-run the has_access() definition in
-- the "Free access list" section above and set FREE_MODE to false.
create or replace function public.has_access()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null;
$$;

-- ---------- Usernames (October 2026) ----------
-- Every account has a unique username (3-20 letters, numbers or _), chosen
-- at sign-up and shown to friends. The app sends it as sign-up metadata;
-- the trigger below saves it to profiles as soon as the account is created,
-- so two people can't claim the same name while confirming their email.
-- Existing accounts are asked to choose one the next time they sign in.

alter table public.profiles add column if not exists username text;

do $$ begin
  alter table public.profiles add constraint profiles_username_format
    check (username is null or username ~ '^[A-Za-z0-9_]{3,20}$');
exception when duplicate_object then null; end $$;

create unique index if not exists profiles_username_unique on public.profiles (lower(username));

create or replace function public.username_available(name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select name ~ '^[A-Za-z0-9_]{3,20}$'
    and not exists (select 1 from public.profiles where lower(username) = lower(name));
$$;

revoke all on function public.username_available(text) from public;
grant execute on function public.username_available(text) to anon, authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  wanted text := nullif(trim(new.raw_user_meta_data ->> 'username'), '');
begin
  insert into public.profiles (id, display_name, username)
  values (new.id, coalesce(wanted, ''), wanted)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Add friends by username as well as by email.
create or replace function public.find_user_by_username(lookup_username text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.profiles where lower(username) = lower(lookup_username) limit 1;
$$;

revoke all on function public.find_user_by_username(text) from public;
grant execute on function public.find_user_by_username(text) to authenticated;

-- ---------- Survey history (October 2026) ----------
-- Every completed survey is kept, so people (and you) can see how their
-- footprint changes over time. survey_responses still holds the current
-- answers; this table holds a copy each time a survey is finished.
create table if not exists public.survey_history (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  survey_data jsonb not null,
  total_yearly numeric,
  completed_at timestamptz not null default now()
);

create index if not exists survey_history_user_time on public.survey_history (user_id, completed_at desc);

alter table public.survey_history enable row level security;

drop policy if exists "survey_history: owner can select" on public.survey_history;
create policy "survey_history: owner can select" on public.survey_history
  for select using (auth.uid() = user_id);

drop policy if exists "survey_history: owner can insert" on public.survey_history;
create policy "survey_history: owner can insert" on public.survey_history
  for insert with check (auth.uid() = user_id);

drop policy if exists "survey_history: owner can delete" on public.survey_history;
create policy "survey_history: owner can delete" on public.survey_history
  for delete using (auth.uid() = user_id);

grant select, insert, delete on public.survey_history to authenticated;

-- ---------- Friends: most improved (October 2026) ----------
-- For you and your accepted friends: first and latest yearly totals from
-- survey_history, and how many surveys each has finished. Totals only,
-- never anyone's answers. Powers the "Most improved" leaderboard.
drop function if exists public.friends_progress();
create function public.friends_progress()
returns table (user_id uuid, display_name text, first_total numeric, latest_total numeric, first_at timestamptz, latest_at timestamptz, surveys integer, is_self boolean)
language sql
stable
security definer
set search_path = public
as $$
  with people as (
    select auth.uid() as uid
    union
    select case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end
    from public.friendships f
    where f.status = 'accepted' and (f.requester_id = auth.uid() or f.addressee_id = auth.uid())
  ),
  h as (
    select sh.user_id, sh.total_yearly, sh.completed_at,
      row_number() over (partition by sh.user_id order by sh.completed_at asc) as first_n,
      row_number() over (partition by sh.user_id order by sh.completed_at desc) as last_n,
      count(*) over (partition by sh.user_id) as n
    from public.survey_history sh
    join people p on p.uid = sh.user_id
    where sh.total_yearly is not null
  )
  select
    f.user_id,
    coalesce(nullif(pr.display_name, ''), nullif(pr.username, ''), 'Friend'),
    f.total_yearly,
    l.total_yearly,
    f.completed_at,
    l.completed_at,
    f.n::integer,
    f.user_id = auth.uid()
  from h f
  join h l on l.user_id = f.user_id and l.last_n = 1
  left join public.profiles pr on pr.id = f.user_id
  where f.first_n = 1 and public.has_access();
$$;

revoke all on function public.friends_progress() from public;
grant execute on function public.friends_progress() to authenticated;

-- ============================================================
-- Link clicks: one row per person per link, so repeat clicks
-- (including your own testing) are only ever counted once.
-- ============================================================

create table if not exists public.link_clicks (
  user_id uuid not null references auth.users (id) on delete cascade,
  link_key text not null check (link_key ~ '^[a-z0-9_:-]{1,64}$'),
  place text check (place is null or place ~ '^[a-z0-9_-]{1,32}$'),
  first_clicked_at timestamptz not null default now(),
  primary key (user_id, link_key)
);

-- No policies: people can't read or write the table directly, only
-- through record_link_click below.
alter table public.link_clicks enable row level security;

create or replace function public.record_link_click(p_link text, p_place text default null)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.link_clicks (user_id, link_key, place)
  select auth.uid(), lower(p_link), nullif(lower(p_place), '')
  where auth.uid() is not null
    and lower(p_link) ~ '^[a-z0-9_:-]{1,64}$'
    and (p_place is null or p_place = '' or lower(p_place) ~ '^[a-z0-9_-]{1,32}$')
  on conflict (user_id, link_key) do nothing;
$$;

revoke all on function public.record_link_click(text, text) from public;
grant execute on function public.record_link_click(text, text) to authenticated;

-- People per link. Open it in the Supabase table editor or run
-- "select * from public.link_click_stats;". Not visible to app users.
-- Dropped first: a view can't lose columns, so re-running this file over a
-- newer version of the view would otherwise fail ("cannot drop columns").
drop view if exists public.link_click_stats;
create or replace view public.link_click_stats as
  select link_key,
    count(*)::integer as people,
    min(first_clicked_at) as first_click,
    max(first_clicked_at) as latest_click
  from public.link_clicks
  group by link_key
  order by people desc, link_key;

revoke all on public.link_click_stats from public, anon, authenticated;

-- ---------- Inputs: live emission factors, edited by admins ----------
-- The figures the app calculates with (built in to data.js) can be
-- overridden here from the admin Inputs page (#/inputs). Everyone can read
-- the current figures; only admins can change them, through save_input().
-- Every change is logged, and a public change log is shown on the
-- "How we calculate" page through input_changelog().

create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);
-- No policies: managed in the Supabase dashboard (SQL editor) only.
alter table public.admins enable row level security;

create table if not exists public.inputs (
  key text primary key check (key ~ '^[a-z0-9_]{1,64}$'),
  value double precision not null check (value >= 0 and value < 1e9),
  source text not null default '' check (char_length(source) <= 1000),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
alter table public.inputs enable row level security;
drop policy if exists "Anyone can read the inputs" on public.inputs;
create policy "Anyone can read the inputs" on public.inputs
  for select to anon, authenticated using (true);
-- No insert/update/delete policies: changes go through save_input().
-- Only the columns the app needs are readable (not who made the change).
revoke all on public.inputs from anon, authenticated;
grant select (key, value, source, updated_at) on public.inputs to anon, authenticated;

create table if not exists public.input_changes (
  id bigint generated always as identity primary key,
  key text not null,
  old_value double precision,
  new_value double precision not null,
  source text not null default '',
  changed_at timestamptz not null default now(),
  changed_by uuid references auth.users (id) on delete set null
);
-- No policies: read through input_changelog(), written by save_input().
alter table public.input_changes enable row level security;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  -- The app owner (same email as membership_status above), plus anyone in admins.
  select coalesce(lower(auth.jwt() ->> 'email') = 'jack.s.brown@outlook.com', false)
    or exists (select 1 from public.admins where user_id = auth.uid());
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- p_old_value is the figure the admin saw before changing it (the built-in
-- one if the input had never been edited), for the change log.
create or replace function public.save_input(p_key text, p_value double precision, p_source text, p_old_value double precision default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  prev double precision;
begin
  if not public.is_admin() then
    raise exception 'Only admins can change inputs';
  end if;
  if p_key !~ '^[a-z0-9_]{1,64}$' then
    raise exception 'Bad input key';
  end if;
  if p_value is null or p_value < 0 or p_value >= 1e9 or p_value = 'NaN'::double precision then
    raise exception 'The figure must be a number of 0 or more';
  end if;
  select value into prev from public.inputs where key = p_key;
  insert into public.input_changes (key, old_value, new_value, source, changed_by)
  values (p_key, coalesce(prev, p_old_value), p_value, left(coalesce(p_source, ''), 1000), auth.uid());
  insert into public.inputs (key, value, source, updated_at, updated_by)
  values (p_key, p_value, left(coalesce(p_source, ''), 1000), now(), auth.uid())
  on conflict (key) do update
    set value = excluded.value, source = excluded.source, updated_at = now(), updated_by = auth.uid();
end;
$$;
revoke all on function public.save_input(text, double precision, text, double precision) from public;
grant execute on function public.save_input(text, double precision, text, double precision) to authenticated;

-- The public change log: what changed and when, not who changed it.
create or replace function public.input_changelog(p_limit integer default 50)
returns table (key text, old_value double precision, new_value double precision, source text, changed_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select c.key, c.old_value, c.new_value, c.source, c.changed_at
  from public.input_changes c
  order by c.changed_at desc, c.id desc
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;
revoke all on function public.input_changelog(integer) from public;
grant execute on function public.input_changelog(integer) to anon, authenticated;

-- The app owner is always an admin. To add someone else:
--   insert into public.admins (user_id)
--   select id from auth.users where email = 'their@email.com'
--   on conflict do nothing;

-- ---------- Owner analytics ----------
-- Needs the "Link click tracking" and "Inputs" sections above.
-- Link clicks also record whether the affiliate version of the link was
-- used (once someone has used it, it stays counted).
alter table public.link_clicks add column if not exists via_affiliate boolean not null default false;

drop function if exists public.record_link_click(text, text);
create or replace function public.record_link_click(p_link text, p_place text default null, p_affiliate boolean default false)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.link_clicks (user_id, link_key, place, via_affiliate)
  select auth.uid(), lower(p_link), nullif(lower(p_place), ''), coalesce(p_affiliate, false)
  where auth.uid() is not null
    and lower(p_link) ~ '^[a-z0-9_:-]{1,64}$'
    and (p_place is null or p_place = '' or lower(p_place) ~ '^[a-z0-9_-]{1,32}$')
  on conflict (user_id, link_key) do update set via_affiliate = true
    where excluded.via_affiliate and not public.link_clicks.via_affiliate;
$$;
revoke all on function public.record_link_click(text, text, boolean) from public;
grant execute on function public.record_link_click(text, text, boolean) to authenticated;

-- Dropped first: a view can't lose columns, so re-running this file over a
-- newer version of the view would otherwise fail ("cannot drop columns").
drop view if exists public.link_click_stats;
create or replace view public.link_click_stats as
  select link_key,
    count(*)::integer as people,
    min(first_clicked_at) as first_click,
    max(first_clicked_at) as latest_click,
    count(*) filter (where via_affiliate)::integer as affiliate_people
  from public.link_clicks
  group by link_key
  order by people desc, link_key;
revoke all on public.link_click_stats from public, anon, authenticated;

-- Everything the owner's Analytics page (#/analytics) needs, in one call:
-- each person's latest survey, their survey history and their link clicks.
-- People appear only as a scrambled id (so clicks can be matched to later
-- survey changes), never by account, name or email. Admins only.
create or replace function public.owner_analytics()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admins only';
  end if;
  return jsonb_build_object(
    'latest', coalesce((select jsonb_agg(jsonb_build_object('u', left(md5('co2:' || r.user_id::text), 12), 'data', r.survey_data))
      from public.survey_responses r where public.survey_finished(r.user_id, r.survey_data)), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('u', left(md5('co2:' || h.user_id::text), 12), 'at', h.completed_at, 'data', h.survey_data) order by h.completed_at)
      from public.survey_history h), '[]'::jsonb),
    'clicks', coalesce((select jsonb_agg(jsonb_build_object('u', left(md5('co2:' || c.user_id::text), 12), 'link', c.link_key, 'place', c.place, 'aff', c.via_affiliate, 'at', c.first_clicked_at))
      from public.link_clicks c), '[]'::jsonb),
    'accounts', (select count(*) from auth.users)
  );
end;
$$;
revoke all on function public.owner_analytics() from public;
grant execute on function public.owner_analytics() to authenticated;

-- ---------- Groups, role and research consent ----------
-- Needs the "Inputs" and "Owner analytics" sections above.

-- Groups: anyone can create one and share its 6-character code; members
-- see each other's display names and yearly totals (never answers). The
-- tables are only reachable through the functions below.
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 60),
  code text not null unique check (code ~ '^[A-Z0-9]{6}$'),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index if not exists group_members_user on public.group_members (user_id);
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
revoke all on public.groups, public.group_members from anon, authenticated;

create or replace function public.create_group(p_name text)
returns table (id uuid, code text)
language plpgsql
security definer
set search_path = public
as $$
declare
  new_id uuid;
  new_code text;
  clean text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
begin
  if auth.uid() is null then raise exception 'Sign in to create a group'; end if;
  if char_length(clean) < 2 or char_length(clean) > 60 then raise exception 'Group names are 2 to 60 characters'; end if;
  if (select count(*) from public.groups g where g.created_by = auth.uid()) >= 10 then raise exception 'You can create up to 10 groups'; end if;
  loop
    -- No 0/O or 1/I, so codes are easy to read out.
    new_code := (select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '') from generate_series(1, 6));
    exit when not exists (select 1 from public.groups g where g.code = new_code);
  end loop;
  insert into public.groups (name, code, created_by) values (clean, new_code, auth.uid()) returning groups.id into new_id;
  insert into public.group_members (group_id, user_id) values (new_id, auth.uid());
  return query select new_id, new_code;
end;
$$;

create or replace function public.join_group(p_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  gid uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to join a group'; end if;
  select g.id into gid from public.groups g where g.code = upper(btrim(coalesce(p_code, '')));
  if gid is null then raise exception 'No group has that code'; end if;
  if not exists (select 1 from public.group_members m where m.group_id = gid and m.user_id = auth.uid())
     and (select count(*) from public.group_members m where m.user_id = auth.uid()) >= 20 then
    raise exception 'You can be in up to 20 groups';
  end if;
  insert into public.group_members (group_id, user_id) values (gid, auth.uid()) on conflict do nothing;
  return gid;
end;
$$;

-- Leaving the last member out deletes the group.
create or replace function public.leave_group(p_group uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.group_members where group_id = p_group and user_id = auth.uid();
  delete from public.groups g where g.id = p_group and not exists (select 1 from public.group_members m where m.group_id = p_group);
end;
$$;

-- The creator can delete a group for everyone.
create or replace function public.delete_group(p_group uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.groups where id = p_group and created_by = auth.uid();
$$;

create or replace function public.my_groups()
returns table (id uuid, name text, code text, members integer, is_owner boolean)
language sql
stable
security definer
set search_path = public
as $$
  select g.id, g.name, g.code,
    (select count(*)::integer from public.group_members x where x.group_id = g.id),
    g.created_by = auth.uid()
  from public.groups g
  join public.group_members m on m.group_id = g.id and m.user_id = auth.uid()
  order by g.created_at;
$$;

-- Members of one group (only for its members): name, latest total, and
-- first and latest totals from their survey history.
create or replace function public.group_board(p_group uuid)
returns table (display_name text, total_yearly numeric, first_total numeric, latest_total numeric, surveys integer, is_self boolean)
language sql
stable
security definer
set search_path = public
as $$
  with members as (
    select m.user_id from public.group_members m
    where m.group_id = p_group
      and exists (select 1 from public.group_members me where me.group_id = p_group and me.user_id = auth.uid())
  ),
  h as (
    select sh.user_id, sh.total_yearly,
      row_number() over (partition by sh.user_id order by sh.completed_at asc) as first_n,
      row_number() over (partition by sh.user_id order by sh.completed_at desc) as last_n,
      count(*) over (partition by sh.user_id) as n
    from public.survey_history sh join members mb on mb.user_id = sh.user_id
    where sh.total_yearly is not null
  )
  select
    coalesce(nullif(p.display_name, ''), nullif(p.username, ''), 'Member'),
    s.total_yearly,
    (select h1.total_yearly from h h1 where h1.user_id = mb.user_id and h1.first_n = 1),
    (select h2.total_yearly from h h2 where h2.user_id = mb.user_id and h2.last_n = 1),
    coalesce((select h3.n::integer from h h3 where h3.user_id = mb.user_id and h3.first_n = 1), 0),
    mb.user_id = auth.uid()
  from members mb
  left join public.survey_responses s on s.user_id = mb.user_id and public.survey_finished(s.user_id, s.survey_data)
  left join public.profiles p on p.id = mb.user_id;
$$;

revoke all on function public.create_group(text), public.join_group(text), public.leave_group(uuid), public.delete_group(uuid), public.my_groups(), public.group_board(uuid) from public;
grant execute on function public.create_group(text), public.join_group(text), public.leave_group(uuid), public.delete_group(uuid), public.my_groups(), public.group_board(uuid) to authenticated;

-- What people do (optional, set on the Account page), for anonymous
-- totals by role on the owner's Analytics page.
alter table public.profiles add column if not exists role text;
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role is null or role in
  ('doctor', 'nurse_midwife', 'ahp', 'paramedic', 'pharmacy', 'dental', 'care_worker', 'health_admin', 'other_health',
   'education', 'research', 'student',
   'office', 'finance', 'tech', 'engineering', 'trades', 'retail_hospitality', 'transport', 'public_sector', 'legal',
   'creative', 'charity', 'land', 'self_employed',
   'retired', 'caring', 'between_jobs', 'other'));
-- research_opt_in (added earlier, off by default) is the research consent
-- switch on the Account page.
alter table public.profiles add column if not exists research_opted_at timestamptz;

-- Owner analytics, now with each person's role and groups, and research
-- data for opted-in people only. Admins only; people are a scrambled id.
create or replace function public.owner_analytics()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admins only';
  end if;
  return jsonb_build_object(
    'latest', coalesce((select jsonb_agg(jsonb_build_object('u', left(md5('co2:' || r.user_id::text), 12), 'data', r.survey_data))
      from public.survey_responses r where public.survey_finished(r.user_id, r.survey_data)), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('u', left(md5('co2:' || h.user_id::text), 12), 'at', h.completed_at, 'data', h.survey_data) order by h.completed_at)
      from public.survey_history h), '[]'::jsonb),
    'clicks', coalesce((select jsonb_agg(jsonb_build_object('u', left(md5('co2:' || c.user_id::text), 12), 'link', c.link_key, 'place', c.place, 'aff', c.via_affiliate, 'at', c.first_clicked_at))
      from public.link_clicks c), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object('u', left(md5('co2:' || p.id::text), 12), 'role', p.role, 'research', p.research_opt_in))
      from public.profiles p), '[]'::jsonb),
    'groups', coalesce((select jsonb_agg(jsonb_build_object('name', g.name, 'members', (select jsonb_agg(left(md5('co2:' || m.user_id::text), 12)) from public.group_members m where m.group_id = g.id)))
      from public.groups g), '[]'::jsonb),
    'accounts', (select count(*) from auth.users)
  );
end;
$$;
revoke all on function public.owner_analytics() from public;
grant execute on function public.owner_analytics() to authenticated;

-- ---------- Habits: the 7 Acts someone has ticked by hand ----------
-- e.g. {"mobilise": true, "motivate": true}. Covered by the existing
-- "profiles: owner can select/update" policies.
alter table public.profiles add column if not exists acts jsonb not null default '{}'::jsonb;

-- ---------- Verified 7 Acts: referral codes and MP letters ----------
-- Everyone gets a short code. It's in their invite link (act 7: motivate
-- seven others, which ticks itself when seven people they invited finish
-- the survey) and in the reference on their letter to their MP (act 6,
-- verified by an admin when the BCC copy arrives). The tables can only be
-- changed through the functions below, so nobody can verify themselves.
create table if not exists public.referral_codes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code text not null unique,
  created_at timestamptz not null default now()
);
create table if not exists public.referrals (
  referred_id uuid primary key references auth.users(id) on delete cascade,
  referrer_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.act_verifications (
  user_id uuid not null references auth.users(id) on delete cascade,
  act text not null check (act in ('mobilise', 'motivate')),
  verified_at timestamptz not null default now(),
  primary key (user_id, act)
);
alter table public.referral_codes enable row level security;
alter table public.referrals enable row level security;
alter table public.act_verifications enable row level security;

-- How much people who joined by invite have cut: each person's first
-- measured footprint minus their latest (rises count as 0), over everyone a
-- referrer invited, or everyone who joined by any invite (p_referrer null).
-- Only people who have measured at least twice count. Internal only.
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

-- Your code (made the first time), how many people joined with it, how many
-- of them have finished the survey, which acts are verified, and how much
-- the people you invited (and everyone's invitees) have cut.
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

-- Joining with someone's link. Only counts for a new person (no finished
-- survey yet), once, and not with your own code. When the inviter reaches
-- seven who've finished, act 7 is verified for them.
create or replace function public.claim_referral(p_code text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_referrer uuid;
begin
  if auth.uid() is null then
    return false;
  end if;
  select user_id into v_referrer from public.referral_codes where code = upper(trim(p_code));
  if v_referrer is null or v_referrer = auth.uid() then
    return false;
  end if;
  if exists (select 1 from public.survey_history h where h.user_id = auth.uid()) then
    return false;
  end if;
  insert into public.referrals (referred_id, referrer_id) values (auth.uid(), v_referrer) on conflict (referred_id) do nothing;
  return found;
end;
$$;
revoke all on function public.claim_referral(text) from public;
grant execute on function public.claim_referral(text) to authenticated;

-- Called after someone finishes a survey: verifies act 7 for whoever
-- invited them, once seven of their invitees have finished.
create or replace function public.check_referrer()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_referrer uuid;
  v_finished int;
begin
  select referrer_id into v_referrer from public.referrals where referred_id = auth.uid();
  if v_referrer is null then
    return;
  end if;
  select count(*) into v_finished from public.referrals r where r.referrer_id = v_referrer
    and (exists (select 1 from public.survey_history h where h.user_id = r.referred_id)
      or exists (select 1 from public.survey_responses s where s.user_id = r.referred_id and public.survey_finished(s.user_id, s.survey_data)));
  if v_finished >= 7 then
    insert into public.act_verifications (user_id, act) values (v_referrer, 'motivate') on conflict do nothing;
  end if;
end;
$$;
revoke all on function public.check_referrer() from public;
grant execute on function public.check_referrer() to authenticated;

-- Admins: verify a letter to an MP from the reference code in the BCC copy.
-- Returns the person's username (or "someone") so you know it worked.
create or replace function public.verify_mp_letter(p_code text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
begin
  if not public.is_admin() then
    raise exception 'Admins only';
  end if;
  select user_id into v_user from public.referral_codes where code = replace(upper(trim(p_code)), 'CO2-', '');
  if v_user is null then
    raise exception 'No account has that reference';
  end if;
  insert into public.act_verifications (user_id, act) values (v_user, 'mobilise') on conflict (user_id, act) do update set verified_at = now();
  return coalesce((select nullif(username, '') from public.profiles where id = v_user), 'someone');
end;
$$;
revoke all on function public.verify_mp_letter(text) from public;
grant execute on function public.verify_mp_letter(text) to authenticated;

-- ---------- Act 2: the bill payer confirms the switch ----------
-- People who don't choose their supplier send the bill payer a message with
-- a private link. Tapping "Yes, we've switched" verifies the sender's act 2.
-- The bill payer needs no account; the link is the only key.
alter table public.act_verifications drop constraint if exists act_verifications_act_check;
alter table public.act_verifications add constraint act_verifications_act_check check (act in ('mobilise', 'motivate', 'energy'));
create table if not exists public.energy_asks (
  user_id uuid primary key references auth.users(id) on delete cascade,
  token text not null unique,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz
);
alter table public.energy_asks enable row level security;

-- Your private confirmation token (made the first time).
create or replace function public.my_energy_token()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_token text;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;
  select token into v_token from public.energy_asks where user_id = auth.uid();
  if v_token is null then
    v_token := replace(gen_random_uuid()::text, '-', '');
    insert into public.energy_asks (user_id, token) values (auth.uid(), v_token)
      on conflict (user_id) do nothing;
    select token into v_token from public.energy_asks where user_id = auth.uid();
  end if;
  return v_token;
end;
$$;
revoke all on function public.my_energy_token() from public, anon;
grant execute on function public.my_energy_token() to authenticated;

-- The bill payer's "Yes, we've switched". Works without signing in.
create or replace function public.confirm_energy_switch(p_token text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
begin
  update public.energy_asks set confirmed_at = coalesce(confirmed_at, now())
    where token = trim(p_token) and length(trim(p_token)) >= 24
    returning user_id into v_user;
  if v_user is null then
    return false;
  end if;
  insert into public.act_verifications (user_id, act) values (v_user, 'energy') on conflict do nothing;
  return true;
end;
$$;
revoke all on function public.confirm_energy_switch(text) from public;
grant execute on function public.confirm_energy_switch(text) to anon, authenticated;

-- ---------- Letters sent from the app (Edge Function: send-letter) ----------
-- One row per letter, for the sending limits. No content is stored.
create table if not exists public.letters_sent (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('mp', 'energy')),
  sent_at timestamptz not null default now()
);
create index if not exists letters_sent_user_kind on public.letters_sent (user_id, kind, sent_at);
alter table public.letters_sent enable row level security;

-- ---------- Owner analytics: the 7 Acts ----------
-- Admins only. Totals and scrambled ids, never names, emails or letters.
create or replace function public.owner_acts_analytics()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_people bigint;
  v_cut numeric;
begin
  if not public.is_admin() then
    raise exception 'Admins only';
  end if;
  select c.people, c.cut into v_people, v_cut from public.referral_cut(null) c;
  return jsonb_build_object(
    'referrals', jsonb_build_object(
      'joined', (select count(*) from public.referrals),
      'finished', (select count(*) from public.referrals r where exists (select 1 from public.survey_history h where h.user_id = r.referred_id)
        or exists (select 1 from public.survey_responses s where s.user_id = r.referred_id and public.survey_finished(s.user_id, s.survey_data))),
      'inviters', (select count(distinct referrer_id) from public.referrals),
      'codes', (select count(*) from public.referral_codes),
      'cut_people', v_people,
      'cut', round(v_cut),
      'top', coalesce((select jsonb_agg(t order by t.finished desc, t.joined desc) from (
        select left(md5('co2:' || r.referrer_id::text), 12) as u, count(*) as joined,
          count(*) filter (where exists (select 1 from public.survey_history h where h.user_id = r.referred_id)) as finished
        from public.referrals r group by r.referrer_id order by 3 desc, 2 desc limit 10) t), '[]'::jsonb)
    ),
    'letters', coalesce((select jsonb_object_agg(kind, jsonb_build_object('total', total, 'month', month)) from (
      select kind, count(*) as total, count(*) filter (where sent_at > now() - interval '30 days') as month
      from public.letters_sent group by kind) l), '{}'::jsonb),
    'verified', coalesce((select jsonb_object_agg(act, n) from (select act, count(*) as n from public.act_verifications group by act) v), '{}'::jsonb),
    'energy_asks', jsonb_build_object(
      'links', (select count(*) from public.energy_asks),
      'confirmed', (select count(*) from public.energy_asks where confirmed_at is not null)
    ),
    'hand_ticks', jsonb_build_object(
      'mobilise', (select count(*) from public.profiles where acts ->> 'mobilise' = 'true'),
      'mp_sent', (select count(*) from public.profiles where acts ->> 'mpSent' = 'true'),
      'energy_asked', (select count(*) from public.profiles where acts ->> 'energyAsked' = 'true')
    )
  );
end;
$$;
revoke all on function public.owner_acts_analytics() from public, anon;
grant execute on function public.owner_acts_analytics() to authenticated;

-- ---------- Friends feed and cheers (October 2026) ----------
-- friends_feed() lists recent news from you and your accepted friends:
-- survey retakes (old and new yearly totals), first surveys and new
-- friendships, with cheer counts. Only totals, never answers. Cheerer names
-- are only shown when the cheerer is in your own circle.

create table if not exists public.feed_cheers (
  post_key text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_key, user_id)
);
alter table public.feed_cheers enable row level security;
-- No policies: read and written only through the functions below.

drop function if exists public.friends_feed();
create function public.friends_feed()
returns table (post_key text, kind text, user_id uuid, display_name text, is_self boolean, at timestamptz, before_total numeric, after_total numeric, cheers integer, cheered boolean, cheerers text[])
language sql
stable
security definer
set search_path = public
as $$
  with people as (
    select auth.uid() as uid
    union
    select case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end
    from public.friendships f
    where f.status = 'accepted' and (f.requester_id = auth.uid() or f.addressee_id = auth.uid())
  ),
  h as (
    select sh.id, sh.user_id, sh.total_yearly, sh.completed_at,
      lag(sh.total_yearly) over (partition by sh.user_id order by sh.completed_at) as prev
    from public.survey_history sh
    join people p on p.uid = sh.user_id
    where sh.total_yearly is not null
  ),
  posts as (
    select 'h' || h.id::text as post_key, case when h.prev is null then 'first' else 'retake' end as kind,
      h.user_id, h.completed_at as at, h.prev as before_total, h.total_yearly as after_total
    from h
    where h.completed_at > now() - interval '120 days'
    union all
    select 'f' || f.id::text, 'friend', case when f.requester_id = auth.uid() then f.addressee_id else f.requester_id end,
      f.created_at, null::numeric, null::numeric
    from public.friendships f
    where f.status = 'accepted' and (f.requester_id = auth.uid() or f.addressee_id = auth.uid())
      and f.created_at > now() - interval '120 days'
  )
  select
    p.post_key, p.kind, p.user_id,
    coalesce(nullif(pr.display_name, ''), nullif(pr.username, ''), 'Friend'),
    p.user_id = auth.uid(), p.at, p.before_total, p.after_total,
    (select count(*)::integer from public.feed_cheers c where c.post_key = p.post_key),
    exists (select 1 from public.feed_cheers c where c.post_key = p.post_key and c.user_id = auth.uid()),
    array(
      select coalesce(nullif(cp.display_name, ''), nullif(cp.username, ''), 'Friend')
      from public.feed_cheers c
      join people pe on pe.uid = c.user_id
      join public.profiles cp on cp.id = c.user_id
      where c.post_key = p.post_key and c.user_id <> auth.uid()
      order by c.created_at
      limit 2
    )
  from posts p
  left join public.profiles pr on pr.id = p.user_id
  where public.has_access()
  order by p.at desc
  limit 60;
$$;
revoke all on function public.friends_feed() from public;
grant execute on function public.friends_feed() to authenticated;

-- Cheer a friend's post, or take the cheer back. Returns true when cheered.
drop function if exists public.toggle_cheer(text);
create function public.toggle_cheer(p_key text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from public.friends_feed() f where f.post_key = p_key and not f.is_self) then
    raise exception 'Post not found';
  end if;
  if exists (select 1 from public.feed_cheers where post_key = p_key and user_id = auth.uid()) then
    delete from public.feed_cheers where post_key = p_key and user_id = auth.uid();
    return false;
  end if;
  insert into public.feed_cheers (post_key, user_id) values (p_key, auth.uid());
  return true;
end;
$$;
revoke all on function public.toggle_cheer(text) from public;
grant execute on function public.toggle_cheer(text) to authenticated;

-- Cheers your own surveys have had from friends, all time.
drop function if exists public.my_cheers();
create function public.my_cheers()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
  from public.feed_cheers c
  join public.survey_history sh on c.post_key = 'h' || sh.id::text
  where sh.user_id = auth.uid() and c.user_id <> auth.uid();
$$;
revoke all on function public.my_cheers() from public;
grant execute on function public.my_cheers() to authenticated;

-- ---------- Privacy policy acceptance (October 2026) ----------
-- Sign-up asks people to agree to the Terms and Privacy policy (with a
-- separate, optional research box). The app sends both as sign-up metadata
-- and the trigger below saves them, with the time, to the profile.
-- Existing accounts record their acceptance from the one-time notice.

alter table public.profiles add column if not exists privacy_version text;
alter table public.profiles add column if not exists privacy_accepted_at timestamptz;
alter table public.profiles add column if not exists research_opt_in boolean not null default false;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  wanted text := nullif(trim(new.raw_user_meta_data ->> 'username'), '');
  agreed text := nullif(left(trim(new.raw_user_meta_data ->> 'privacy_version'), 20), '');
begin
  insert into public.profiles (id, display_name, username, privacy_version, privacy_accepted_at, research_opt_in)
  values (
    new.id, coalesce(wanted, ''), wanted, agreed,
    case when agreed is not null then now() end,
    coalesce(new.raw_user_meta_data ->> 'research_opt_in', '') = 'true'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Report and block (November 2026) ----------
-- People can block someone (removes the friendship, stops new requests,
-- hides them from group boards) and report a person or a group to the
-- app owner, who reviews reports on the Analytics page. Safe to run again.

create table if not exists public.blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table public.blocks enable row level security;
revoke all on public.blocks from anon, authenticated;

create table if not exists public.reports (
  id bigint generated always as identity primary key,
  reporter_id uuid references auth.users(id) on delete set null,
  target_user uuid references auth.users(id) on delete cascade,
  -- set null, so the report stays on record after the group is removed
  target_group uuid references public.groups(id) on delete set null,
  target_name text,
  reason text not null check (reason in ('offensive_name', 'harassment', 'spam', 'other')),
  details text,
  status text not null default 'open' check (status in ('open', 'dismissed', 'name_cleared', 'group_removed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
alter table public.reports enable row level security;
revoke all on public.reports from anon, authenticated;

-- True if the signed-in person and p_other have blocked each other either way.
create or replace function public.blocked_with(p_other uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.blocks b
    where (b.blocker_id = auth.uid() and b.blocked_id = p_other)
       or (b.blocker_id = p_other and b.blocked_id = auth.uid()));
$$;

-- No friend requests between people where either has blocked the other.
drop policy if exists "friendships: create as requester" on public.friendships;
create policy "friendships: create as requester" on public.friendships
  for insert with check (auth.uid() = requester_id and not public.blocked_with(addressee_id));

create or replace function public.block_user(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Please sign in'; end if;
  if p_user is null or p_user = auth.uid() then raise exception 'You can''t block yourself'; end if;
  insert into public.blocks (blocker_id, blocked_id) values (auth.uid(), p_user) on conflict do nothing;
  delete from public.friendships f
    where (f.requester_id = auth.uid() and f.addressee_id = p_user)
       or (f.requester_id = p_user and f.addressee_id = auth.uid());
end;
$$;

create or replace function public.unblock_user(p_user uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.blocks where blocker_id = auth.uid() and blocked_id = p_user;
$$;

create or replace function public.my_blocks()
returns table (user_id uuid, name text)
language sql
stable
security definer
set search_path = public
as $$
  select b.blocked_id, coalesce(nullif(p.display_name, ''), nullif(p.username, ''), 'Someone')
  from public.blocks b left join public.profiles p on p.id = b.blocked_id
  where b.blocker_id = auth.uid()
  order by b.created_at desc;
$$;

-- Report a person or a group. The name is saved as it was, so the owner
-- sees what was reported even if it changes. Up to 20 reports a day.
create or replace function public.report_content(p_user uuid default null, p_group uuid default null, p_reason text default 'other', p_details text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  nm text;
begin
  if auth.uid() is null then raise exception 'Please sign in'; end if;
  if p_user is null and p_group is null then raise exception 'Nothing to report'; end if;
  if p_reason not in ('offensive_name', 'harassment', 'spam', 'other') then raise exception 'Please pick a reason'; end if;
  if (select count(*) from public.reports r where r.reporter_id = auth.uid() and r.created_at > now() - interval '1 day') >= 20 then
    raise exception 'You''ve sent a lot of reports today. Please try again tomorrow.';
  end if;
  if p_user is not null then
    select coalesce(nullif(p.display_name, ''), '') || coalesce(' (@' || p.username || ')', '') into nm from public.profiles p where p.id = p_user;
  else
    select g.name into nm from public.groups g where g.id = p_group;
  end if;
  insert into public.reports (reporter_id, target_user, target_group, target_name, reason, details)
  values (auth.uid(), p_user, p_group, nm, p_reason, nullif(left(trim(coalesce(p_details, '')), 500), ''));
end;
$$;

-- For the owner: reports, newest open first.
create or replace function public.admin_reports()
returns table (id bigint, kind text, target_name text, current_name text, reason text, details text, status text, created_at timestamptz, reporter text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return query
    select r.id,
      case when r.target_user is not null then 'person' else 'group' end,
      r.target_name,
      case when r.target_user is not null
        then (select coalesce(nullif(p.display_name, ''), '') || coalesce(' (@' || p.username || ')', '') from public.profiles p where p.id = r.target_user)
        else (select g.name from public.groups g where g.id = r.target_group) end,
      r.reason, r.details, r.status, r.created_at,
      left(md5('co2:' || coalesce(r.reporter_id::text, '')), 12)
    from public.reports r
    order by (r.status = 'open') desc, r.created_at desc
    limit 200;
end;
$$;

-- For the owner: act on a report. 'clear_name' wipes the person's display
-- name and replaces their username; 'remove_group' deletes the group.
create or replace function public.admin_resolve_report(p_id bigint, p_action text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.reports;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  select * into r from public.reports where id = p_id;
  if r.id is null then raise exception 'No such report'; end if;
  if p_action = 'clear_name' and r.target_user is not null then
    update public.profiles set display_name = '', username = 'user_' || left(md5(id::text), 8) where id = r.target_user;
    update public.reports set status = 'name_cleared', resolved_at = now() where target_user = r.target_user and status = 'open';
  elsif p_action = 'remove_group' and r.target_group is not null then
    update public.reports set status = 'group_removed', resolved_at = now() where target_group = r.target_group and status = 'open';
    delete from public.groups where id = r.target_group;
  elsif p_action = 'dismiss' then
    update public.reports set status = 'dismissed', resolved_at = now() where id = p_id;
  else
    raise exception 'Unknown action';
  end if;
end;
$$;

-- Group boards now include each member's id (for report and block) and
-- leave out anyone the viewer has blocked.
drop function if exists public.group_board(uuid);
create function public.group_board(p_group uuid)
returns table (display_name text, total_yearly numeric, first_total numeric, latest_total numeric, surveys integer, is_self boolean, user_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  with members as (
    select m.user_id from public.group_members m
    where m.group_id = p_group
      and exists (select 1 from public.group_members me where me.group_id = p_group and me.user_id = auth.uid())
      and not exists (select 1 from public.blocks b where b.blocker_id = auth.uid() and b.blocked_id = m.user_id)
  ),
  h as (
    select sh.user_id, sh.total_yearly,
      row_number() over (partition by sh.user_id order by sh.completed_at asc) as first_n,
      row_number() over (partition by sh.user_id order by sh.completed_at desc) as last_n,
      count(*) over (partition by sh.user_id) as n
    from public.survey_history sh join members mb on mb.user_id = sh.user_id
    where sh.total_yearly is not null
  )
  select
    coalesce(nullif(p.display_name, ''), nullif(p.username, ''), 'Member'),
    s.total_yearly,
    (select h1.total_yearly from h h1 where h1.user_id = mb.user_id and h1.first_n = 1),
    (select h2.total_yearly from h h2 where h2.user_id = mb.user_id and h2.last_n = 1),
    coalesce((select h3.n::integer from h h3 where h3.user_id = mb.user_id and h3.first_n = 1), 0),
    mb.user_id = auth.uid(),
    mb.user_id
  from members mb
  left join public.survey_responses s on s.user_id = mb.user_id and public.survey_finished(s.user_id, s.survey_data)
  left join public.profiles p on p.id = mb.user_id;
$$;

revoke all on function public.blocked_with(uuid), public.block_user(uuid), public.unblock_user(uuid), public.my_blocks(),
  public.report_content(uuid, uuid, text, text), public.admin_reports(), public.admin_resolve_report(bigint, text), public.group_board(uuid) from public;
grant execute on function public.blocked_with(uuid), public.block_user(uuid), public.unblock_user(uuid), public.my_blocks(),
  public.report_content(uuid, uuid, text, text), public.admin_reports(), public.admin_resolve_report(bigint, text), public.group_board(uuid) to authenticated;

-- ---------- Push notifications for the feed (November 2026) ----------
-- Phones that turn on "Friends' activity" save their push token here. The
-- push-notify Edge Function reads them (with the service role) to tell
-- friends about retakes, cheers and accepted requests. Safe to run again.

create table if not exists public.push_tokens (
  token text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null default 'ios' check (platform in ('ios', 'android')),
  updated_at timestamptz not null default now()
);
create index if not exists push_tokens_user on public.push_tokens (user_id);
alter table public.push_tokens enable row level security;
revoke all on public.push_tokens from anon, authenticated;

-- One row per notification event, so each is only ever sent once.
create table if not exists public.push_sent (
  event_key text primary key,
  sent_at timestamptz not null default now()
);
alter table public.push_sent enable row level security;
revoke all on public.push_sent from anon, authenticated;

create or replace function public.save_push_token(p_token text, p_platform text default 'ios')
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Please sign in'; end if;
  if p_token is null or length(p_token) < 20 or length(p_token) > 300 then raise exception 'Bad token'; end if;
  insert into public.push_tokens (token, user_id, platform, updated_at)
  values (p_token, auth.uid(), case when p_platform = 'android' then 'android' else 'ios' end, now())
  on conflict (token) do update set user_id = auth.uid(), platform = excluded.platform, updated_at = now();
end;
$$;

create or replace function public.remove_push_token(p_token text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.push_tokens where token = p_token and user_id = auth.uid();
$$;

revoke all on function public.save_push_token(text, text), public.remove_push_token(text) from public;
grant execute on function public.save_push_token(text, text), public.remove_push_token(text) to authenticated;

-- ---------- Surveys finished without an account (November 2026) ----------
-- Only the time a survey was finished: no answers, no account, nothing
-- about the person. Shown as a count on the owner's Analytics page.
-- Safe to run again.

create table if not exists public.guest_surveys (
  id bigint generated always as identity primary key,
  completed_at timestamptz not null default now()
);
alter table public.guest_surveys enable row level security;
revoke all on public.guest_surveys from anon, authenticated;

-- Anyone can add one; capped at 500 an hour so it can't be flooded.
create or replace function public.count_guest_survey()
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.guest_surveys (completed_at)
  select now()
  where (select count(*) from public.guest_surveys where completed_at > now() - interval '1 hour') < 500;
$$;

create or replace function public.admin_guest_surveys()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return jsonb_build_object(
    'total', (select count(*) from public.guest_surveys),
    'last30', (select count(*) from public.guest_surveys where completed_at > now() - interval '30 days'));
end;
$$;

revoke all on function public.count_guest_survey(), public.admin_guest_surveys() from public;
grant execute on function public.count_guest_survey() to anon, authenticated;
grant execute on function public.admin_guest_surveys() to authenticated;

-- ---------- Friend search as you type (November 2026) ----------
-- Up to 6 people whose username starts with what you've typed (3 letters or
-- more), leaving out you and anyone either of you has blocked. Only the
-- username and display name come back, the same as the exact lookup shows.
create or replace function public.search_usernames(q text)
returns table (id uuid, username text, display_name text)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.username, p.display_name
  from public.profiles p
  where length(ltrim(coalesce(q, ''), '@')) >= 3
    and p.username is not null
    and starts_with(lower(p.username), lower(ltrim(q, '@')))
    and p.id <> auth.uid()
    and not exists (select 1 from public.blocks b where (b.blocker_id = auth.uid() and b.blocked_id = p.id) or (b.blocker_id = p.id and b.blocked_id = auth.uid()))
  order by length(p.username), lower(p.username)
  limit 6;
$$;

revoke all on function public.search_usernames(text) from public;
grant execute on function public.search_usernames(text) to authenticated;

-- ---------- Global ranking by the 7 Acts (November 2026) ----------

-- A survey counts as finished only with a real finish time, or the old
-- "earlier" marker (surveys saved before finish times were kept) backed by
-- a finished survey in the history. Half-done surveys never count, in the
-- analytics, leagues, friends' totals or groups.
create or replace function public.survey_finished(p_user uuid, p_data jsonb)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_data is null then return false; end if;
  if coalesce(nullif(p_data ->> 'completedAt', ''), 'earlier') <> 'earlier' then return true; end if;
  return p_data ->> 'completedAt' = 'earlier'
    and exists (select 1 from public.survey_history h where h.user_id = p_user);
end;
$$;
revoke all on function public.survey_finished(uuid, jsonb) from public, anon, authenticated;
-- Each person's app saves which of the 7 Acts they've done (worked out on
-- their phone from their survey and verified acts), via save_my_acts. The
-- ranking is anonymous: my_acts_rank() tells you your own place and how
-- everyone is spread across the tree levels (Seed 0, Sprout 1-2, Sapling
-- 3-4, Tree 5-6, Forest 7). Nobody else's name or acts are ever returned.
alter table public.profiles add column if not exists acts_done smallint[];
alter table public.profiles add column if not exists acts_at timestamptz;
-- The app writes these through save_my_acts. Like the rest of a profile,
-- the owner could also change them directly; acts are worked out on the
-- phone, so the ranking is for fun and motivation, not a verified score.

create or replace function public.save_my_acts(p_done smallint[])
returns void
language sql
security definer
set search_path = public
as $$
  update public.profiles
     set acts_done = (select coalesce(array_agg(distinct a order by a), '{}') from unnest(p_done) a where a between 1 and 7),
         acts_at = now()
   where id = auth.uid();
$$;
revoke all on function public.save_my_acts(smallint[]) from public, anon;
grant execute on function public.save_my_acts(smallint[]) to authenticated;

create or replace function public.acts_level(n integer)
returns text
language sql
immutable
as $$
  select case when n >= 7 then 'forest' when n >= 5 then 'tree' when n >= 3 then 'sapling' when n >= 1 then 'sprout' else 'seed' end;
$$;

create or replace function public.my_acts_rank()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with everyone as (
    select id, coalesce(cardinality(acts_done), 0) as n from public.profiles where acts_done is not null
  ), me as (
    select n from everyone where id = auth.uid()
  )
  select jsonb_build_object(
    'acts', (select n from me),
    'total', (select count(*) from everyone),
    'rank', case when exists (select 1 from me) then (select 1 + count(*) from everyone where n > (select n from me)) end,
    'tied', case when exists (select 1 from me) then (select count(*) from everyone where n = (select n from me)) end,
    'levels', coalesce((select jsonb_object_agg(l, c) from (select public.acts_level(n) as l, count(*) as c from everyone group by 1) x), '{}'::jsonb)
  );
$$;
revoke all on function public.my_acts_rank() from public, anon;
grant execute on function public.my_acts_rank() to authenticated;

-- Owner analytics: the same spread, plus how many people have done each Act.
alter table public.profiles add column if not exists leagues_hidden boolean not null default false;
create or replace function public.owner_level_analytics()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Admins only';
  end if;
  return (
    -- Only people with a finished survey: a half-done one counts nowhere.
    with everyone as (
      select coalesce(p.acts_done, '{}') as d, coalesce(cardinality(p.acts_done), 0) as n, p.acts_at
      from public.profiles p
      join public.survey_responses s on s.user_id = p.id and public.survey_finished(s.user_id, s.survey_data)
      where p.acts_done is not null
    )
    select jsonb_build_object(
      'people', (select count(*) from everyone),
      'average', (select round(avg(n)::numeric, 2) from everyone),
      'active_30', (select count(*) from everyone where acts_at > now() - interval '30 days'),
      'levels', coalesce((select jsonb_object_agg(l, c) from (select public.acts_level(n) as l, count(*) as c from everyone group by 1) x), '{}'::jsonb),
      'by_act', coalesce((select jsonb_object_agg(a::text, c) from (select a, count(*) as c from everyone, unnest(d) a group by a) y), '{}'::jsonb),
      -- Each tree league: who's in it and their yearly footprints (the same
      -- totals the league tables rank by). Counts and averages only.
      'leagues', coalesce((select jsonb_object_agg(lvl, x) from (
        select public.acts_level(coalesce(cardinality(p.acts_done), 0)) as lvl,
          jsonb_build_object(
            'people', count(*),
            'with_total', count(s.total_yearly),
            'median', round(percentile_cont(0.5) within group (order by s.total_yearly)),
            'average', round(avg(s.total_yearly)),
            'lowest', round(min(s.total_yearly)),
            'highest', round(max(s.total_yearly)),
            'under_2500', count(*) filter (where s.total_yearly < 2500),
            'hidden', count(*) filter (where p.leagues_hidden)
          ) as x
        from public.profiles p
        join public.survey_responses s on s.user_id = p.id and public.survey_finished(s.user_id, s.survey_data)
        where p.acts_done is not null
        group by 1) l), '{}'::jsonb)
    )
  );
end;
$$;
revoke all on function public.owner_level_analytics() from public, anon;
grant execute on function public.owner_level_analytics() to authenticated;

-- ---------- Leagues: your tree, ranked by footprint (November 2026) ----------
-- Your league is your tree level from the 7 Acts (Seed 0, Sprout 1-2,
-- Sapling 3-4, Tree 5-6, Forest 7). Inside your league, people are ranked
-- by yearly footprint (survey_responses.total_yearly, the total friends
-- see), lowest first; on a tie, whoever got there first. You see up to 11
-- people around you, by username and total. Anyone can hide from leagues on
-- their Account page (they still count in anonymous totals), and people
-- who've blocked each other never see each other.
alter table public.profiles add column if not exists leagues_hidden boolean not null default false;
drop function if exists public.my_acts_league();

create or replace function public.my_acts_league()
returns table (pos bigint, username text, kg integer, acts integer, is_me boolean, league_size bigint)
language sql
stable
security definer
set search_path = public
as $$
  with mine as (
    select public.acts_level(coalesce(cardinality(acts_done), 0)) as lvl from public.profiles where id = auth.uid() and acts_done is not null
  ), members as (
    select s.user_id as id, p.username, round(s.total_yearly)::integer as t, coalesce(cardinality(p.acts_done), 0)::integer as n, s.updated_at
    from public.survey_responses s
    join public.profiles p on p.id = s.user_id
    where p.acts_done is not null
      and public.acts_level(coalesce(cardinality(p.acts_done), 0)) = (select lvl from mine)
      and s.total_yearly is not null and s.total_yearly > 0 and public.survey_finished(s.user_id, s.survey_data)
      and (not p.leagues_hidden or s.user_id = auth.uid())
      and not exists (select 1 from public.blocks b where (b.blocker_id = auth.uid() and b.blocked_id = s.user_id) or (b.blocker_id = s.user_id and b.blocked_id = auth.uid()))
  ), ranked as (
    select m.*, row_number() over (order by m.t asc, m.updated_at asc nulls last, m.id) as pos, count(*) over () as size from members m
  ), me as (
    select pos from ranked where id = auth.uid()
  ), win as (
    select greatest(1, least((select pos from me) - 5, (select count(*) from ranked) - 10)) as lo
  )
  select r.pos, r.username, r.t, r.n, r.id = auth.uid(), r.size
  from ranked r, win
  where exists (select 1 from me) and r.pos >= win.lo and r.pos < win.lo + 11
  order by r.pos;
$$;
revoke all on function public.my_acts_league() from public, anon;
grant execute on function public.my_acts_league() to authenticated;

-- ---------- Daily habits and weekly seasons (November 2026) ----------
-- Small things ticked off each day on My Habits: one per Act (1 to 5),
-- picked from options that fit the person's survey. Each tick is 10 points. Points this week (Monday to
-- Sunday, UK time) rank you among friends and in your tree league, and
-- start again every Monday. Saved only through save_daily_habits(), which
-- takes today or yesterday, so nobody can fill in a whole week for points.
create table if not exists public.daily_habits (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  habits text[] not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.daily_habits enable row level security;
drop policy if exists "daily_habits: owner can select" on public.daily_habits;
create policy "daily_habits: owner can select" on public.daily_habits for select to authenticated using (user_id = auth.uid());
revoke all on public.daily_habits from anon, authenticated;
grant select on public.daily_habits to authenticated;

create or replace function public.uk_today() returns date language sql stable as $$ select (now() at time zone 'Europe/London')::date $$;
create or replace function public.season_start() returns date language sql stable as $$ select date_trunc('week', now() at time zone 'Europe/London')::date $$;

create or replace function public.save_daily_habits(p_day date, p_habits text[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v text[];
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  -- Today or yesterday (a day either side for people abroad).
  if p_day is null or p_day < public.uk_today() - 1 or p_day > public.uk_today() + 1 then raise exception 'Only today or yesterday'; end if;
  -- Your everyday habits ("a3:meatfree": a food habit, from the person's
  -- options; several in one area are fine), plus the first six names from
  -- before. Each counts once a day, and at most six a day.
  select coalesce(array_agg(x.h order by x.h), '{}') into v
  from (
    select distinct h
    from unnest(coalesce(p_habits, '{}')) h
    where h ~ '^a[1-5]:[a-z0-9]{2,20}$'
       or h in ('meatfree', 'carfree', 'shower', 'heating', 'nothingnew', 'nowaste')
  ) x;
  if cardinality(v) > 6 then v := v[1:6]; end if;
  if cardinality(v) = 0 then
    delete from public.daily_habits where user_id = auth.uid() and day = p_day;
  else
    insert into public.daily_habits (user_id, day, habits, updated_at) values (auth.uid(), p_day, v, now())
    on conflict (user_id, day) do update set habits = excluded.habits, updated_at = now();
  end if;
end;
$$;
revoke all on function public.save_daily_habits(date, text[]) from public, anon;
grant execute on function public.save_daily_habits(date, text[]) to authenticated;

-- This week's race in your tree league: the same people as my_acts_league
-- (finished survey, not hidden, not blocked), ranked by points this week;
-- on a tie, whoever got there first. last_pos is where you finished last
-- week (yours only). Up to 11 people around you.
drop function if exists public.my_week_league();
create or replace function public.my_week_league()
returns table (pos bigint, username text, points integer, is_me boolean, league_size bigint, last_pos bigint)
language sql
stable
security definer
set search_path = public
as $$
  with mine as (
    select public.acts_level(coalesce(cardinality(acts_done), 0)) as lvl from public.profiles where id = auth.uid() and acts_done is not null
  ), members as (
    select p.id, p.username
    from public.profiles p
    join public.survey_responses s on s.user_id = p.id and public.survey_finished(s.user_id, s.survey_data)
    where p.acts_done is not null
      and public.acts_level(coalesce(cardinality(p.acts_done), 0)) = (select lvl from mine)
      and (not p.leagues_hidden or p.id = auth.uid())
      and not exists (select 1 from public.blocks b where (b.blocker_id = auth.uid() and b.blocked_id = p.id) or (b.blocker_id = p.id and b.blocked_id = auth.uid()))
  ), pts as (
    select m.id, m.username,
      coalesce(sum(cardinality(d.habits)) filter (where d.day >= public.season_start()), 0)::integer * 10 as now_pts,
      coalesce(sum(cardinality(d.habits)) filter (where d.day >= public.season_start() - 7 and d.day < public.season_start()), 0)::integer * 10 as last_pts,
      max(d.updated_at) filter (where d.day >= public.season_start()) as at_now,
      max(d.updated_at) filter (where d.day >= public.season_start() - 7 and d.day < public.season_start()) as at_last
    from members m left join public.daily_habits d on d.user_id = m.id and d.day >= public.season_start() - 7
    group by m.id, m.username
  ), ranked as (
    select x.*,
      row_number() over (order by x.now_pts desc, x.at_now asc nulls last, x.username, x.id) as pos,
      row_number() over (order by x.last_pts desc, x.at_last asc nulls last, x.username, x.id) as lpos,
      count(*) over () as size
    from pts x
  ), me as (
    select pos from ranked where id = auth.uid()
  ), win as (
    select greatest(1, least((select pos from me) - 5, (select count(*) from ranked) - 10)) as lo
  )
  select r.pos, r.username, r.now_pts, r.id = auth.uid(), r.size,
    case when r.id = auth.uid() and r.last_pts > 0 then r.lpos end
  from ranked r, win
  where exists (select 1 from me) and r.pos >= win.lo and r.pos < win.lo + 11
  order by r.pos;
$$;
revoke all on function public.my_week_league() from public, anon;
grant execute on function public.my_week_league() to authenticated;

-- You and your friends this week: points, days ticked and current streak.
drop function if exists public.friends_week();
create or replace function public.friends_week()
returns table (user_id uuid, display_name text, points integer, days integer, streak integer, is_self boolean)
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
  ), ok as (
    select pe.id from people pe
    where pe.id is not null
      and not exists (select 1 from public.blocks b where (b.blocker_id = auth.uid() and b.blocked_id = pe.id) or (b.blocker_id = pe.id and b.blocked_id = auth.uid()))
  ), isl as (
    select d.user_id, d.day, d.day - (row_number() over (partition by d.user_id order by d.day))::integer as g
    from public.daily_habits d join ok on ok.id = d.user_id
    where d.day > public.uk_today() - 400 and d.day <= public.uk_today() + 1
  ), lastd as (
    select distinct on (i.user_id) i.user_id, i.day, i.g from isl i order by i.user_id, i.day desc
  )
  select ok.id,
    coalesce(nullif(p.display_name, ''), nullif(p.username, ''), 'Friend'),
    coalesce((select sum(cardinality(d.habits)) from public.daily_habits d where d.user_id = ok.id and d.day >= public.season_start()), 0)::integer * 10,
    coalesce((select count(*) from public.daily_habits d where d.user_id = ok.id and d.day >= public.season_start()), 0)::integer,
    coalesce((select case when l.day >= public.uk_today() - 1 then (select count(*) from isl i where i.user_id = l.user_id and i.g = l.g) else 0 end from lastd l where l.user_id = ok.id), 0)::integer,
    ok.id = auth.uid()
  from ok left join public.profiles p on p.id = ok.id
  where public.has_access();
$$;
revoke all on function public.friends_week() from public, anon;
grant execute on function public.friends_week() to authenticated;

-- ---------- Sign in with Apple: revoking Apple's token (November 2026) ----------
-- When someone signs in with Apple, the apple-token Edge Function keeps
-- Apple's refresh token so that, if they delete their account, it can
-- revoke it with Apple (App Store rule 5.1.1(v)). Only the service role
-- (the function) can read or write it; the row goes with the account.
create table if not exists public.apple_tokens (
  user_id uuid primary key references auth.users(id) on delete cascade,
  refresh_token text not null,
  client_id text not null,
  updated_at timestamptz not null default now()
);
alter table public.apple_tokens enable row level security;
revoke all on public.apple_tokens from anon, authenticated;
grant select, insert, update, delete on public.apple_tokens to service_role;

-- ---------- Ready for launch: indexes for lookups that grow with users ----------
-- Friend requests sent to you (the other column is already indexed), and the
-- people you invited.
create index if not exists friendships_addressee on public.friendships (addressee_id);
create index if not exists referrals_referrer on public.referrals (referrer_id);

-- ---------- The welcome page's counts (December 2026) ----------
-- "N people have joined · N surveys finished": two numbers, nothing about
-- anyone. A guest's survey is copied into their account when they sign up
-- (dated before the account), so it isn't counted twice.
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

-- ===== Weekly "next Act" email (also in 2026-12-weekly-email.sql) =====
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

-- ===== AI connector (MCP) (also in 2026-12-ai-connector.sql) =====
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

-- ===== Switch cases (also in 2026-12-switch-cases.sql) =====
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

-- ---------- Site health (December 2026) ----------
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
