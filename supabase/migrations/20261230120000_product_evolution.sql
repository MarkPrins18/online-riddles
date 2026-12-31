-- Detective Nights: product evolution (December 2026).
--
-- Run AFTER supabase/schema.sql, in the Supabase SQL editor. Then run
-- supabase/content/cases.sql to load the cases. Both are safe to re-run.
--
-- Additive on purpose: no table, column or row is dropped, so rooms that are
-- being played while this runs, and browsers that still have the previous
-- version open, keep working. Run this BEFORE deploying the new app version.
--
-- What it adds:
--   1. Case metadata, key facts, hints and an editorial review status
--   2. Group memory (which cases has anyone in this room already seen)
--   3. Server-side round transitions: begin_case / resolve_case / finish_game
--   4. Narrator support: key facts, corrections, co-narrators, handover
--   5. Case cards (public pages), private cases, reports
--   6. Witness mode ("Getuigen")
--   7. Case of the Week
--   8. Anonymous daily totals (no personal data)

-- One transaction: it's all there or nothing changed. If a busy table can't be
-- locked within ten seconds it stops, so a running game never hangs on it.
begin;
set local lock_timeout = '10s';

-- ===========================================================================
-- 1. Cases: metadata, facts, review status
-- ===========================================================================

alter table puzzles add column if not exists kind text not null default 'classic';
alter table puzzles add column if not exists slug text;
alter table puzzles add column if not exists mood text;
alter table puzzles add column if not exists minutes int;
alter table puzzles add column if not exists family_friendly boolean not null default false;
alter table puzzles add column if not exists content_tags text[] not null default '{}';
-- Has its own public page (/cases/<slug>). Rooms prefer cases that don't.
alter table puzzles add column if not exists is_open boolean not null default false;
alter table puzzles add column if not exists review_status text not null default 'draft';
-- Taken out of rotation without deleting it: active rooms may still point here.
alter table puzzles add column if not exists retired_at timestamptz;
-- Private cases: only reachable through this unguessable token.
alter table puzzles add column if not exists is_private boolean not null default false;
alter table puzzles add column if not exists share_token text;
-- Set automatically after repeated reports, or by an admin.
alter table puzzles add column if not exists suspended_at timestamptz;
-- Case of the Week.
alter table puzzles add column if not exists publish_at timestamptz;
alter table puzzles add column if not exists weekly_number int;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'puzzles_kind_check') then
    alter table puzzles add constraint puzzles_kind_check check (kind in ('classic', 'witness', 'weekly'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'puzzles_mood_check') then
    alter table puzzles add constraint puzzles_mood_check check (mood in ('mild', 'dark', 'intense'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'puzzles_review_status_check') then
    alter table puzzles add constraint puzzles_review_status_check
      check (review_status in ('draft', 'validated', 'edited', 'playtested'));
  end if;
end $$;

create unique index if not exists puzzles_slug_unique on puzzles (slug) where slug is not null;
create unique index if not exists puzzles_share_token_unique on puzzles (share_token) where share_token is not null;
create index if not exists puzzles_open_idx on puzzles (difficulty) where is_open and retired_at is null;
create index if not exists puzzles_weekly_idx on puzzles (publish_at desc) where kind = 'weekly';

-- Key facts ('core': needed to solve it, 'detail': nice to know) and written
-- hints. No select policy at all: they spoil the case, so the only way in is
-- through the functions below.
create table if not exists case_facts (
  puzzle_id uuid not null references puzzles (id) on delete cascade,
  locale text not null,
  position int not null check (position between 0 and 19),
  kind text not null check (kind in ('core', 'detail', 'hint')),
  text text not null check (char_length(text) between 1 and 400),
  primary key (puzzle_id, locale, position)
);
alter table case_facts enable row level security;

-- Evidence behind the 'playtested' label. Filled in by hand (admins only).
create table if not exists case_playtests (
  id uuid primary key default gen_random_uuid(),
  puzzle_id uuid not null references puzzles (id) on delete cascade,
  group_label text not null,
  players int not null check (players between 1 and 50),
  solved boolean not null,
  minutes int,
  felt_fair boolean,
  notes text,
  created_at timestamptz not null default now(),
  unique (puzzle_id, group_label)
);
alter table case_playtests enable row level security;
-- Being in the admins table isn't enough: an anonymous session is only a
-- cookie, so an admin has to be signed in with their email.
create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null
    and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
    and exists (select 1 from admins where id = auth.uid());
$$;

drop policy if exists "admins manage playtests" on case_playtests;
create policy "admins manage playtests" on case_playtests for all
  using ((select is_admin())) with check ((select is_admin()));

-- Two guards in one: 'playtested' needs three recorded groups, and someone
-- editing their own community puzzle through the API can't hand themselves a
-- public page, a review label or another kind.
create or replace function guard_puzzle_columns() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.review_status = 'playtested'
     and (tg_op = 'INSERT' or old.review_status is distinct from 'playtested')
     and (select count(*) from case_playtests where puzzle_id = new.id) < 3 then
    raise exception 'A case needs 3 recorded playtests (case_playtests) before it can be called playtested';
  end if;

  if auth.uid() is null
     or current_setting('app.puzzle_privileged_update', true) = 'on'
     or is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.kind := 'classic'; new.slug := null; new.is_open := false; new.review_status := 'draft';
    new.is_private := false; new.share_token := null; new.suspended_at := null;
    new.publish_at := null; new.weekly_number := null; new.cleared_at := null;
  else
    new.kind := old.kind; new.slug := old.slug; new.is_open := old.is_open;
    new.review_status := old.review_status; new.is_private := old.is_private;
    new.share_token := old.share_token; new.suspended_at := old.suspended_at;
    new.publish_at := old.publish_at; new.weekly_number := old.weekly_number; new.cleared_at := old.cleared_at;
    new.pack_id := case when old.is_private then old.pack_id else new.pack_id end;
  end if;
  return new;
end $$;
drop trigger if exists guard_puzzle_columns on puzzles;
create trigger guard_puzzle_columns before insert or update on puzzles
  for each row execute function guard_puzzle_columns();

-- The hint column used to be readable by everyone through this view (and
-- through get_room_puzzle), which gave the first hint away to anyone looking
-- at the network tab. The column stays, so older clients don't break.
create or replace view puzzle_translations_public
  with (security_invoker = false) as
  select pt.puzzle_id, pt.locale, pt.title, pt.scenario, null::text as hint, pt.status, pt.created_at
  from puzzle_translations pt
  join puzzles p on p.id = pt.puzzle_id
  join story_packs sp on sp.id = p.pack_id
  where p.created_by = auth.uid()
    or (sp.is_published and p.suspended_at is null and (p.publish_at is null or p.publish_at <= now()));

-- Next week's case shouldn't be readable this week.
drop policy if exists "public read puzzles" on puzzles;
create policy "public read puzzles" on puzzles for select
  using (
    created_by = auth.uid()
    or (
      suspended_at is null and (publish_at is null or publish_at <= now())
      and exists (select 1 from story_packs sp where sp.id = puzzles.pack_id and sp.is_published)
    )
  );

-- What people say to each other in a room was readable for anyone with the
-- site's public key. Only the room itself needs it.
drop policy if exists "public read questions" on questions;
create policy "public read questions" on questions for select using (
  is_room_member(room_id)
  and (
    not is_whisper
    or is_own_player(player_id)
    or is_own_player(target_player_id)
    or snippers_whisper_public(room_id, round)
  )
);
drop policy if exists "scoped read guesses" on guesses;
create policy "scoped read guesses" on guesses for select using (
  is_own_player(player_id)
  or is_room_narrator(room_id)
  or (is_room_member(room_id) and exists (select 1 from rooms where id = room_id and status <> 'playing'))
);
drop policy if exists "public read hints" on hints;
create policy "public read hints" on hints for select using (is_room_member(room_id));
drop policy if exists "public read chat messages" on chat_messages;
create policy "public read chat messages" on chat_messages for select using (is_room_member(room_id));
drop policy if exists "public read chat message reactions" on chat_message_reactions;
create policy "public read chat message reactions" on chat_message_reactions for select using (is_room_member(room_id));

-- Older clients still pick puzzles with this: never hand them another kind,
-- or a retired/suspended case.
create or replace function get_published_puzzle_candidates()
returns table (
  id uuid, pack_id uuid, theme_id uuid, difficulty text, is_community boolean,
  has_fragments boolean
)
language sql stable as $$
  select p.id, p.pack_id, sp.theme_id, p.difficulty, p.is_community, puzzle_has_fragments(p.id)
  from puzzles p
  join story_packs sp on sp.id = p.pack_id
  where sp.is_published and p.kind = 'classic' and p.suspended_at is null
    -- Snippers rooms that were already playing need the retired cases that
    -- have fragments to finish their evening; nothing else uses this anymore.
    and (p.retired_at is null or puzzle_has_fragments(p.id))
    and exists (select 1 from puzzle_translations_public pt where pt.puzzle_id = p.id);
$$;

-- Which translation to show: the asked language, else Dutch, else whatever
-- exists (a private case is written in one language only).
create or replace function case_locale(puzzle_id_input uuid, locale_input text) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select locale from puzzle_translations where puzzle_id = puzzle_id_input
  order by (locale = locale_input) desc, (locale = 'nl') desc, locale limit 1;
$$;

create or replace function case_notes(puzzle_id_input uuid, locale_input text, kind_input text) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('position', f.position, 'text', f.text) order by f.position), '[]')
  from case_facts f
  where f.puzzle_id = puzzle_id_input and f.kind = kind_input
    and f.locale = case_locale(puzzle_id_input, locale_input);
$$;

-- The spoiler-free label of a case, used by every public surface.
create or replace function case_public_json(puzzle_id_input uuid, locale_input text) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'slug', p.slug, 'title', pt.title, 'scenario', pt.scenario, 'locale', pt.locale,
    'difficulty', p.difficulty, 'mood', p.mood, 'minutes', p.minutes,
    'familyFriendly', p.family_friendly, 'tags', to_jsonb(p.content_tags),
    'theme', coalesce(
      (select name from theme_translations where theme_id = sp.theme_id and locale = locale_input),
      (select name from theme_translations where theme_id = sp.theme_id and locale = 'nl')),
    'coreFacts', (select count(*) from case_facts f where f.puzzle_id = p.id and f.locale = pt.locale and f.kind = 'core'),
    'number', p.weekly_number, 'publishedAt', p.publish_at
  )
  from puzzles p
  join story_packs sp on sp.id = p.pack_id
  join puzzle_translations pt on pt.puzzle_id = p.id and pt.locale = case_locale(p.id, locale_input)
  where p.id = puzzle_id_input;
$$;

-- ===========================================================================
-- 2. Group memory
-- ===========================================================================

-- One row per (browser session or account, case) whose solution was shown.
-- Nothing about when, where or with whom beyond a timestamp. Works without an
-- account because an anonymous session already has a stable user id.
create table if not exists seen_cases (
  user_id uuid not null references auth.users (id) on delete cascade,
  puzzle_id uuid not null references puzzles (id) on delete cascade,
  source text not null default 'room' check (source in ('room', 'card', 'known', 'weekly')),
  seen_at timestamptz not null default now(),
  primary key (user_id, puzzle_id)
);
create index if not exists seen_cases_puzzle_id_idx on seen_cases (puzzle_id);
create index if not exists seen_cases_seen_at_idx on seen_cases (seen_at);
alter table seen_cases enable row level security;
drop policy if exists "read own seen cases" on seen_cases;
create policy "read own seen cases" on seen_cases for select using (user_id = auth.uid());
drop policy if exists "forget own seen cases" on seen_cases;
create policy "forget own seen cases" on seen_cases for delete using (user_id = auth.uid());

create or replace function mark_seen(user_id_input uuid, puzzle_id_input uuid, source_input text) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into seen_cases (user_id, puzzle_id, source)
  select user_id_input, puzzle_id_input, source_input
  where user_id_input is not null and puzzle_id_input is not null
  on conflict (user_id, puzzle_id) do update set seen_at = now();
$$;

-- ===========================================================================
-- 3. Rooms and round transitions
-- ===========================================================================

alter table rooms drop constraint if exists rooms_game_mode_check;
alter table rooms add constraint rooms_game_mode_check check (game_mode in ('classic', 'snippers', 'witness'));

-- Points are an opt-in now; the default evening is played as one team.
alter table rooms add column if not exists competitive boolean not null default false;
alter table rooms add column if not exists corkboard_mode boolean not null default false;
alter table rooms add column if not exists mood_filter text not null default 'dark';
alter table rooms add column if not exists difficulty_pref text not null default 'mixed';
-- True when every suitable case was already seen by someone in the room.
alter table rooms add column if not exists case_is_repeat boolean not null default false;
-- Bumped whenever something changes that clients can only read through an RPC
-- (key facts, witness votes). They already listen to this row, so one counter
-- replaces extra realtime subscriptions per room.
alter table rooms add column if not exists live_rev int not null default 0;
-- A specific case to open with (from a case card or a private case).
alter table rooms add column if not exists queued_puzzle_id uuid references puzzles (id) on delete set null;
-- Whether this round has a saboteur is public; who it is stays in
-- round_secrets. Without this only the saboteur's own screen knew there was a
-- vote coming, so nobody else ever got to vote.
alter table rooms add column if not exists round_has_saboteur boolean not null default false;
alter table rooms add column if not exists witness_attempts int not null default 0;
alter table rooms add column if not exists witness_hints int not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'rooms_mood_filter_check') then
    alter table rooms add constraint rooms_mood_filter_check check (mood_filter in ('family', 'mild', 'dark', 'all'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'rooms_difficulty_pref_check') then
    alter table rooms add constraint rooms_difficulty_pref_check check (difficulty_pref in ('mixed', 'easy', 'medium', 'hard'));
  end if;
end $$;

-- "I know this one": helps narrate this case, or asks for another one. Keyed
-- on the case, not the round, so skipping to another case ends it by itself.
alter table players add column if not exists co_narrator_puzzle uuid;
alter table players add column if not exists wants_skip_puzzle uuid;

alter table case_log add column if not exists facts_found int;
alter table case_log add column if not exists facts_total int;
alter table case_log add column if not exists hints_used int;
alter table case_log add column if not exists puzzle_id uuid references puzzles (id) on delete set null;

alter table questions add column if not exists corrected_from text;
alter table questions add column if not exists corrected_at timestamptz;

create table if not exists room_facts (
  room_id uuid not null references rooms (id) on delete cascade,
  puzzle_id uuid not null references puzzles (id) on delete cascade,
  position int not null,
  found_at timestamptz not null default now(),
  primary key (room_id, puzzle_id, position)
);
alter table room_facts enable row level security;

create or replace function guard_player_privileged_columns() returns trigger
language plpgsql security definer as $$
begin
  if current_setting('app.player_privileged_update', true) = 'on' then
    return new;
  end if;
  new.room_id := old.room_id;
  new.user_id := old.user_id;
  new.is_host := old.is_host;
  new.is_narrator := old.is_narrator;
  new.is_spectator := old.is_spectator;
  new.score := old.score;
  new.joined_at := old.joined_at;
  new.coins := old.coins;
  new.coins_refilled_at := old.coins_refilled_at;
  new.co_narrator_puzzle := old.co_narrator_puzzle;
  new.wants_skip_puzzle := old.wants_skip_puzzle;
  return new;
end $$;

-- As before, plus: a direct API update may only point a room at a published
-- classic case. Otherwise a host could aim their room at a Case of the Week
-- or someone's private case, and read its solution as narrator.
create or replace function guard_room_privileged_columns() returns trigger
language plpgsql security definer as $$
begin
  if current_setting('app.room_role_update', true) = 'on' then
    return new;
  end if;
  new.host_id := old.host_id;
  new.narrator_id := old.narrator_id;
  new.queued_puzzle_id := old.queued_puzzle_id;
  new.case_is_repeat := old.case_is_repeat;
  new.witness_attempts := old.witness_attempts;
  new.witness_hints := old.witness_hints;
  new.live_rev := old.live_rev;
  new.round_has_saboteur := old.round_has_saboteur;
  if new.current_puzzle_id is distinct from old.current_puzzle_id and not exists (
    select 1 from puzzles p join story_packs sp on sp.id = p.pack_id
    where p.id = new.current_puzzle_id and p.kind = 'classic' and sp.is_published
  ) then
    new.current_puzzle_id := old.current_puzzle_id;
  end if;
  return new;
end $$;

-- A room row is inserted straight from the browser; don't let that insert
-- choose anything but a clean lobby.
create or replace function guard_room_insert() returns trigger
language plpgsql security definer as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  new.status := 'lobby';
  new.current_puzzle_id := null;
  new.queued_puzzle_id := null;
  new.narrator_id := null;
  return new;
end $$;
drop trigger if exists guard_room_insert on rooms;
create trigger guard_room_insert before insert on rooms
  for each row execute function guard_room_insert();

-- Co-narrators count as narrator for everything the current case is about:
-- reading the solution, answering, judging, hints. Every existing policy goes
-- through this one function.
create or replace function is_room_narrator(target_room_id uuid) returns boolean
language sql stable security definer as $$
  select exists (
    select 1 from rooms r join players p on p.room_id = r.id
    where r.id = target_room_id and p.user_id = auth.uid()
      and (p.id = r.narrator_id
           or (r.game_mode = 'classic' and p.co_narrator_puzzle = r.current_puzzle_id))
  );
$$;

-- Someone who drops in halfway a classic case can simply join: every question
-- so far is on the screen. Only modes that deal secret information at the
-- start of a round make a latecomer wait for the next one.
create or replace function set_spectator_on_join() returns trigger
language plpgsql security definer as $$
begin
  select status = 'playing' and game_mode <> 'classic' into new.is_spectator
  from rooms where id = new.room_id;
  return new;
end $$;

create or replace function enforce_room_capacity() returns trigger
language plpgsql security definer as $$
declare
  r rooms%rowtype;
  cap constant int := 20;
begin
  select * into r from rooms where id = new.room_id;
  if r.status = 'playing' and r.game_mode <> 'classic' then
    return new; -- joins as a spectator, who never counts toward the cap
  end if;
  if (select count(*) from players where room_id = new.room_id and not is_spectator) >= cap then
    raise exception 'Deze kamer zit vol (max % spelers).', cap using errcode = 'RM001';
  end if;
  return new;
end $$;

create or replace function get_room_puzzle(room_id_input uuid, locale_input text default 'nl')
returns table (
  id uuid, pack_id uuid, title text, scenario text, solution text,
  category text, difficulty text, hint text, created_at timestamptz,
  locale text
)
language plpgsql security definer as $$
declare
  can_see boolean;
begin
  select is_room_narrator(room_id_input) or exists (
    select 1 from rooms where rooms.id = room_id_input and status in ('revealed', 'finished')
  ) or exists (
    -- The saboteur has to know the truth to lead people away from it.
    select 1 from round_secrets s join rooms r on r.id = s.room_id and r.round = s.round
    where r.id = room_id_input and is_own_player(s.saboteur_id)
  ) into can_see;

  return query
  select p.id, p.pack_id, pt.title, pt.scenario,
    case when can_see then pt.solution end,
    coalesce(
      (select ct.name from category_translations ct where ct.category_id = p.category_id and ct.locale = locale_input),
      (select ct.name from category_translations ct where ct.category_id = p.category_id and ct.locale = 'nl')),
    p.difficulty,
    case when can_see then pt.hint end,
    p.created_at, pt.locale
  from rooms r
  join puzzles p on p.id = r.current_puzzle_id
  join puzzle_translations pt on pt.puzzle_id = p.id and pt.locale = case_locale(p.id, locale_input)
  where r.id = room_id_input;
end $$;

-- What makes a case fit this room, apart from who has seen it.
create or replace function case_fits_room(p puzzles, sp story_packs, r rooms) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select p.retired_at is null and p.suspended_at is null and not p.is_private
    and case r.mood_filter
          when 'family' then p.family_friendly
          when 'mild' then p.mood = 'mild'
          when 'dark' then p.mood is distinct from 'intense'
          else true
        end
    and case
          when r.game_mode = 'witness' then
            p.kind = 'witness' and p.review_status in ('edited', 'playtested')
          else p.kind = 'classic' and sp.is_published and (
            case when p.is_community
              then r.community_pack_ids is null or p.pack_id = any (r.community_pack_ids)
              else coalesce(cardinality(r.pack_theme_filter), 0) = 0 or sp.theme_id = any (r.pack_theme_filter)
            end)
        end;
$$;

-- Picks the next case for a room. Order of importance:
--   1. the room's own filters (mood, theme, community) are never relaxed
--   2. a case nobody in the room has seen
--   3. the target difficulty
--   4. a case without a public page before one with
-- Difficulty gives way before novelty does: an unseen medium case beats a
-- familiar easy one. Only when everything suitable has been seen does it hand
-- out the one that was seen longest ago, and says so (is_repeat).
create or replace function pick_case(r rooms, target_difficulty text)
returns table (puzzle_id uuid, is_repeat boolean)
language sql volatile security definer set search_path = public, pg_temp as $$
  with fitting as (
    select p.id, p.difficulty, p.is_open,
      (select max(s.seen_at) from seen_cases s join players pl on pl.user_id = s.user_id
       where pl.room_id = r.id and s.puzzle_id = p.id) as last_seen,
      p.id = any (r.played_puzzle_ids) as played_here
    from puzzles p join story_packs sp on sp.id = p.pack_id
    where case_fits_room(p, sp, r)
      and p.id is distinct from r.current_puzzle_id
      and not exists (
        select 1 from puzzle_votes v where v.puzzle_id = p.id
        group by v.puzzle_id having count(*) >= 5 and sum(v.value) <= -3
      )
  )
  select f.id, f.last_seen is not null or f.played_here
  from fitting f
  order by
    (f.last_seen is not null or f.played_here),
    case when f.last_seen is not null or f.played_here then coalesce(f.last_seen, now()) end asc nulls first,
    f.difficulty is distinct from target_difficulty,
    f.is_open,
    random()
  limit 1;
$$;

-- How many cases are left, so the lobby can be honest before you start.
create or replace function count_fresh_cases(
  room_id_input uuid, game_mode_input text, mood_filter_input text, theme_ids uuid[], community_ids uuid[]
)
returns table (total int, fresh int)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  r rooms%rowtype;
begin
  if not is_room_member(room_id_input) then
    raise exception 'Not a member of this room';
  end if;
  select * into r from rooms where id = room_id_input;
  r.game_mode := game_mode_input; r.mood_filter := mood_filter_input;
  r.pack_theme_filter := theme_ids; r.community_pack_ids := community_ids;
  return query
  select count(*)::int, (count(*) filter (where not exists (
    select 1 from seen_cases s join players pl on pl.user_id = s.user_id
    where pl.room_id = r.id and s.puzzle_id = p.id)))::int
  from puzzles p join story_packs sp on sp.id = p.pack_id
  where case_fits_room(p, sp, r);
end $$;

-- Same ramp as before (easy first, hard last), or the host's fixed choice.
create or replace function target_difficulty(r rooms, round_input int) returns text
language sql immutable as $$
  select case
    when r.difficulty_pref <> 'mixed' then r.difficulty_pref
    when r.max_rounds <= 1 then 'medium'
    when round_input::numeric / (r.max_rounds - 1) < 0.34 then 'easy'
    when round_input::numeric / (r.max_rounds - 1) < 0.75 then 'medium'
    else 'hard'
  end;
$$;

create or replace function case_snapshot(r rooms) returns jsonb
language sql immutable as $$
  select jsonb_build_object('status', r.status, 'round', r.round, 'puzzleId', r.current_puzzle_id,
    'isRepeat', r.case_is_repeat);
$$;

-- The one way a new case begins: 'start' (from the lobby), 'next' (after a
-- reveal) or 'skip' (another case, same round). Everything happens in one
-- transaction with the room row locked, so a double click, two host tabs or a
-- host and narrator acting at once can't start two cases. A call that comes
-- too late is not an error: it just returns where the room is now.
create or replace function begin_case(
  room_id_input uuid, action_input text, expected_puzzle uuid default null, narrator_input uuid default null
)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r rooms%rowtype;
  next_round int;
  next_puzzle uuid;
  repeat_case boolean := false;
  next_narrator uuid;
  current_narrator players%rowtype;
  active_count int;
begin
  select * into r from rooms where id = room_id_input for update;
  if not found then
    raise exception 'Room not found' using errcode = 'RM404';
  end if;
  if not (is_room_host(r.id) or (action_input = 'skip' and is_room_narrator(r.id))) then
    raise exception 'Not allowed to start a case in this room';
  end if;

  if (action_input = 'start' and r.status <> 'lobby')
     or (action_input = 'next' and r.status not in ('revealed', 'finished'))
     or (action_input = 'skip' and r.status <> 'playing')
     or (action_input in ('next', 'skip') and expected_puzzle is distinct from r.current_puzzle_id) then
    return case_snapshot(r);
  end if;
  if action_input not in ('start', 'next', 'skip') then
    raise exception 'Unknown action %', action_input;
  end if;

  select count(*) into active_count from players
  where room_id = r.id and (not is_spectator or action_input <> 'skip');
  if (active_count < (case when r.game_mode = 'witness' then 3 else 2 end)) then
    raise exception 'Not enough players' using errcode = 'RM002';
  end if;

  next_round := case action_input when 'start' then 0 when 'next' then r.round + 1 else r.round end;

  if r.queued_puzzle_id is not null and r.game_mode = 'classic' then
    next_puzzle := r.queued_puzzle_id;
  else
    select pc.puzzle_id, pc.is_repeat into next_puzzle, repeat_case
    from pick_case(r, target_difficulty(r, next_round)) pc;
  end if;
  if next_puzzle is null then
    raise exception 'No suitable cases' using errcode = 'RM003';
  end if;

  if r.game_mode = 'classic' then
    if r.queued_puzzle_id is not null then
      next_narrator := r.host_id; -- whoever brought the case tells it
    elsif action_input = 'skip' then
      next_narrator := r.narrator_id;
    else
      select id into next_narrator from players where id = narrator_input and room_id = r.id;
      if next_narrator is null then
        -- Rotate in join order: the first player after the current narrator.
        select * into current_narrator from players where id = r.narrator_id;
        select p.id into next_narrator from players p where p.room_id = r.id
        order by
          coalesce(p.joined_at > current_narrator.joined_at
            or (p.joined_at = current_narrator.joined_at and p.id > current_narrator.id), false) desc,
          p.joined_at, p.id
        limit 1;
      end if;
    end if;
  end if;

  -- Whoever knew the skipped case's solution has seen that case.
  if action_input = 'skip' then
    insert into seen_cases (user_id, puzzle_id, source)
    select p.user_id, r.current_puzzle_id, 'room' from players p
    where p.room_id = r.id and p.user_id is not null
      and (p.id = r.narrator_id or p.co_narrator_puzzle = r.current_puzzle_id)
    on conflict do nothing;
  end if;

  perform set_config('app.player_privileged_update', 'on', true);
  perform set_config('app.room_role_update', 'on', true);
  update players set is_narrator = (id is not distinct from next_narrator)
  where room_id = r.id and is_narrator is distinct from (id is not distinct from next_narrator);

  update rooms set
    status = 'playing', round = next_round, current_puzzle_id = next_puzzle,
    narrator_id = next_narrator, round_started_at = now(), case_is_repeat = coalesce(repeat_case, false),
    played_puzzle_ids = array_append(played_puzzle_ids, next_puzzle), queued_puzzle_id = null,
    witness_attempts = 0, witness_hints = 0, live_rev = live_rev + 1
  where id = r.id
  returning * into r;

  if r.game_mode = 'witness' then
    perform deal_witnesses(r);
  elsif r.saboteur_mode and action_input <> 'skip' then
    insert into round_secrets (room_id, round, saboteur_id)
    select r.id, r.round, p.id from players p
    where p.room_id = r.id and p.id <> next_narrator
      and (select count(*) from players where room_id = r.id) >= 4
    order by random() limit 1
    on conflict (room_id, round) do nothing;
  end if;
  update rooms set round_has_saboteur = exists (select 1 from round_secrets s where s.room_id = r.id and s.round = r.round)
  where id = r.id returning * into r;

  if action_input = 'start' then
    perform bump_metric(case when r.game_mode = 'witness' then 'game_started_witness' else 'game_started' end);
    if exists (
      select 1 from seen_cases s join players p on p.user_id = s.user_id
      where p.room_id = r.id and s.source = 'room' and s.seen_at < now() - interval '12 hours'
      group by s.puzzle_id having count(*) >= 2
    ) then
      perform bump_metric('returning_group');
    end if;
  elsif action_input = 'skip' then
    perform bump_metric('case_skipped');
  end if;
  return case_snapshot(r);
end $$;

-- Closes the current case. Internal: callers hold the room lock and have
-- checked who is asking.
create or replace function close_case(
  r rooms, solved_input boolean, solver uuid, locale_input text
)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  asked int;
  solver_row players%rowtype;
  narrator_row players%rowtype;
  loc text := case_locale(r.current_puzzle_id, locale_input);
  base int;
  level text;
begin
  select count(*) into asked from questions
  where room_id = r.id and puzzle_id = r.current_puzzle_id and answer is distinct from 'expired';
  select * into solver_row from players where id = solver;
  select * into narrator_row from players where id = r.narrator_id;
  select difficulty into level from puzzles where id = r.current_puzzle_id;

  insert into case_log (
    room_id, round, puzzle_id, puzzle_title, difficulty, outcome, solver_name, solver_user_id,
    narrator_name, narrator_user_id, questions_asked, facts_found, facts_total, hints_used
  )
  select r.id, r.round, r.current_puzzle_id, pt.title, level,
    case when solved_input then 'solved' else 'unsolved' end,
    solver_row.name, solver_row.user_id, narrator_row.name, narrator_row.user_id, asked,
    (select count(*) from room_facts rf join case_facts f
       on f.puzzle_id = rf.puzzle_id and f.position = rf.position and f.locale = loc and f.kind = 'core'
     where rf.room_id = r.id and rf.puzzle_id = r.current_puzzle_id),
    (select count(*) from case_facts f where f.puzzle_id = r.current_puzzle_id and f.locale = loc and f.kind = 'core'),
    case when r.game_mode = 'witness' then r.witness_hints
         else (select count(*) from hints h where h.room_id = r.id and h.puzzle_id = r.current_puzzle_id) end
  from puzzle_translations pt where pt.puzzle_id = r.current_puzzle_id and pt.locale = loc
  on conflict (room_id, round) do nothing;

  -- Points only where the group chose them. The narrator earns as much as
  -- everyone else now: they carried the round.
  if r.competitive and solved_input and r.game_mode = 'classic' then
    perform award_player_score(p.id, 100) from players p where p.room_id = r.id and not p.is_spectator;
    if solver_row.id is not null then
      base := case level when 'easy' then 100 when 'hard' then 200 else 150 end;
      perform award_player_score(solver_row.id, greatest(25, base - 5 * greatest(0, asked - 10)));
    end if;
    perform award_player_score(q.player_id, 15) from questions q
    where q.room_id = r.id and q.puzzle_id = r.current_puzzle_id and q.is_best_question limit 1;
  end if;

  insert into seen_cases (user_id, puzzle_id, source)
  select p.user_id, r.current_puzzle_id, 'room' from players p
  where p.room_id = r.id and p.user_id is not null
  on conflict (user_id, puzzle_id) do update set seen_at = now();

  perform set_config('app.room_role_update', 'on', true);
  update rooms set status = 'revealed', live_rev = live_rev + 1 where id = r.id;
  perform bump_metric(case when solved_input then 'case_solved' else 'case_unsolved' end);
end $$;

-- The narrator reveals the case: because a theory was right (guess_input),
-- because the group found the key facts out loud, or because it's time.
create or replace function resolve_case(
  room_id_input uuid, puzzle_id_input uuid, solved_input boolean,
  guess_input uuid default null, locale_input text default 'nl'
)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r rooms%rowtype;
  solver uuid;
begin
  select * into r from rooms where id = room_id_input for update;
  if not found or not (is_room_narrator(r.id) or is_room_host(r.id)) then
    raise exception 'Only the narrator or the host can reveal the case';
  end if;
  if r.status <> 'playing' or r.current_puzzle_id is distinct from puzzle_id_input then
    return; -- someone else was first
  end if;
  if r.game_mode = 'witness' and solved_input then
    raise exception 'A witness case is solved by its answer';
  end if;
  if guess_input is not null then
    update guesses set status = 'correct'
    where id = guess_input and room_id = r.id and puzzle_id = r.current_puzzle_id
    returning player_id into solver;
  end if;
  perform close_case(r, solved_input, solver, locale_input);
end $$;

create or replace function reject_guess(guess_id_input uuid, locale_input text default 'nl')
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  g guesses%rowtype;
  r rooms%rowtype;
begin
  select * into g from guesses where id = guess_id_input;
  select * into r from rooms where id = g.room_id for update;
  if r.id is null or not is_room_narrator(r.id) then
    raise exception 'Only the narrator can judge a theory';
  end if;
  update guesses set status = 'incorrect' where id = g.id and status = 'pending';
  if not found or r.status <> 'playing' or r.current_puzzle_id is distinct from g.puzzle_id then
    return;
  end if;
  if r.competitive then
    perform award_player_score(g.player_id, -20);
  end if;
  if r.hardcore_mode and coalesce(r.team_lives_remaining, 0) > 0 then
    update rooms set team_lives_remaining = team_lives_remaining - 1 where id = r.id returning * into r;
    if r.team_lives_remaining = 0 then
      perform close_case(r, false, null, locale_input);
    end if;
  end if;
end $$;

-- Same vote as before, but it only moves points when the group plays for
-- points, and it can't be closed before the case itself is.

-- Before this, only the saboteur could vote: the old insert policy looked up
-- round_secrets under the voter's own rights, and nobody else may read that
-- table before the vote closes. rooms.round_has_saboteur says the same thing
-- without giving anything away.
drop policy if exists "vote as self" on round_accusations;
create policy "vote as self" on round_accusations for insert with check (
  is_own_player(voter_id)
  and player_belongs_to_room(voter_id, room_id)
  and player_belongs_to_room(target_id, room_id)
  and exists (
    select 1 from rooms r
    where r.id = round_accusations.room_id and r.round = round_accusations.round and r.round_has_saboteur
      and r.status in ('revealed', 'finished') and r.narrator_id is distinct from voter_id
  )
);

create or replace function close_accusation_vote(room_id_input uuid, round_input int) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r rooms%rowtype;
  saboteur uuid;
  was_solved boolean;
  accused uuid;
begin
  select * into r from rooms where id = room_id_input for update;
  if not is_room_host(room_id_input) then
    raise exception 'Only the host can close the accusation vote';
  end if;
  if r.status not in ('revealed', 'finished') then
    return;
  end if;
  update round_secrets set revealed = true
  where room_id = room_id_input and round = round_input and not revealed
  returning saboteur_id into saboteur;
  if saboteur is null or not r.competitive then
    return;
  end if;
  select exists (select 1 from case_log where room_id = room_id_input and round = round_input and outcome = 'solved') into was_solved;
  -- Whoever has strictly the most votes; a tie means nobody was identified.
  select target_id into accused from (
    select target_id, count(*) as votes, count(*) over (partition by count(*)) as same
    from round_accusations where room_id = room_id_input and round = round_input
    group by target_id order by votes desc limit 1) top where same = 1;
  perform award_player_score(voter_id, case when target_id = saboteur then 30 else -20 end)
  from round_accusations where room_id = room_id_input and round = round_input;
  perform award_player_score(saboteur, case
    when accused = saboteur then case when was_solved then 0 else 75 end
    else case when was_solved then 40 else 150 end end);
end $$;

-- From the last reveal to the evening's results. A deliberate step by the
-- host, so nobody loses the solution to a screen that slides over it.
create or replace function finish_game(room_id_input uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not is_room_host(room_id_input) then
    raise exception 'Only the host can end the evening';
  end if;
  update rooms set status = 'finished' where id = room_id_input and status = 'revealed';
  if found then
    perform bump_metric('game_finished');
  end if;
end $$;

-- "Time's up" no longer reveals anything by itself: the narrator or host
-- decides between five more minutes and the reveal.
create or replace function extend_round(room_id_input uuid, minutes_input int default 5) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not (is_room_narrator(room_id_input) or is_room_host(room_id_input)) then
    raise exception 'Only the narrator or the host can add time';
  end if;
  update rooms set round_started_at =
    now() - make_interval(secs => round_duration_seconds) + make_interval(mins => least(greatest(minutes_input, 1), 15))
  where id = room_id_input and status = 'playing' and round_duration_seconds is not null
    and round_started_at + make_interval(secs => round_duration_seconds) <= now() + interval '5 seconds';
end $$;

-- ===========================================================================
-- 4. Narrator support
-- ===========================================================================

create or replace function set_fact_found(room_id_input uuid, position_input int, found_input boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r rooms%rowtype;
begin
  select * into r from rooms where id = room_id_input;
  if r.id is null or not is_room_narrator(r.id) then
    raise exception 'Only the narrator can tick off facts';
  end if;
  if r.status <> 'playing' then
    return;
  end if;
  if found_input then
    insert into room_facts (room_id, puzzle_id, position)
    select r.id, r.current_puzzle_id, position_input
    where exists (select 1 from case_facts f where f.puzzle_id = r.current_puzzle_id
                  and f.position = position_input and f.kind in ('core', 'detail'))
    on conflict do nothing;
  else
    delete from room_facts where room_id = r.id and puzzle_id = r.current_puzzle_id and position = position_input;
  end if;
  perform set_config('app.room_role_update', 'on', true);
  update rooms set live_rev = live_rev + 1 where id = r.id;
end $$;

-- Players get the number of key facts and the text of the ones found so far.
-- The narrator, and everyone after the reveal, gets all of them plus hints.
create or replace function get_case_progress(room_id_input uuid, locale_input text default 'nl') returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  r rooms%rowtype;
  loc text;
  sees_all boolean;
begin
  if not is_room_member(room_id_input) then
    raise exception 'Not a member of this room';
  end if;
  select * into r from rooms where id = room_id_input;
  if r.current_puzzle_id is null then
    return jsonb_build_object('total', 0, 'facts', '[]'::jsonb, 'hints', '[]'::jsonb);
  end if;
  loc := case_locale(r.current_puzzle_id, locale_input);
  sees_all := r.status in ('revealed', 'finished') or is_room_narrator(r.id);
  return jsonb_build_object(
    'puzzleId', r.current_puzzle_id,
    'total', (select count(*) from case_facts f where f.puzzle_id = r.current_puzzle_id and f.locale = loc and f.kind = 'core'),
    'facts', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'position', f.position, 'kind', f.kind, 'text', f.text, 'found', rf.position is not null) order by f.position), '[]')
      from case_facts f
      left join room_facts rf on rf.room_id = r.id and rf.puzzle_id = f.puzzle_id and rf.position = f.position
      where f.puzzle_id = r.current_puzzle_id and f.locale = loc and f.kind in ('core', 'detail')
        and (sees_all or rf.position is not null)),
    'hints', case when not sees_all then '[]'::jsonb
      when exists (select 1 from case_facts f where f.puzzle_id = r.current_puzzle_id and f.locale = loc and f.kind = 'hint')
        then case_notes(r.current_puzzle_id, loc, 'hint')
      else (select case when pt.hint is null then '[]'::jsonb
                   else jsonb_build_array(jsonb_build_object('position', 0, 'text', pt.hint)) end
            from puzzle_translations pt where pt.puzzle_id = r.current_puzzle_id and pt.locale = loc)
      end
  );
end $$;

-- Correcting an answer keeps the first one visible, so nobody wonders whether
-- they misread it. Set here rather than by the client so it can't be faked.
create or replace function note_answer_correction() returns trigger
language plpgsql as $$
begin
  if old.answer is not null and new.answer is not null
     and (new.answer is distinct from old.answer or new.custom_response is distinct from old.custom_response)
     and old.answer not in ('expired', 'not_mine') then
    new.corrected_from := coalesce(old.corrected_from, old.answer);
    new.corrected_at := now();
  else
    new.corrected_from := old.corrected_from;
    new.corrected_at := old.corrected_at;
  end if;
  return new;
end $$;
drop trigger if exists note_answer_correction on questions;
create trigger note_answer_correction before update on questions
  for each row execute function note_answer_correction();

-- "I already know this one."
create or replace function declare_known_case(room_id_input uuid, choice_input text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r rooms%rowtype;
  me players%rowtype;
begin
  select * into r from rooms where id = room_id_input for update;
  select * into me from players where room_id = room_id_input and user_id = auth.uid() order by joined_at limit 1;
  if me.id is null then
    raise exception 'Not a member of this room';
  end if;
  if r.status <> 'playing' or r.game_mode <> 'classic' or me.id = r.narrator_id then
    return;
  end if;
  if exists (select 1 from round_secrets where room_id = r.id and round = r.round and saboteur_id = me.id) then
    raise exception 'The saboteur already knows the case' using errcode = 'RM004';
  end if;
  perform mark_seen(me.user_id, r.current_puzzle_id, 'known');
  perform set_config('app.player_privileged_update', 'on', true);
  update players set
    co_narrator_puzzle = case when choice_input = 'co' then r.current_puzzle_id else co_narrator_puzzle end,
    wants_skip_puzzle = case when choice_input = 'skip' then r.current_puzzle_id else null end
  where id = me.id;
end $$;

-- The previous narrator knows the solution, so on their return they help tell
-- the case instead of guessing along.
create or replace function claim_narrator(room_id_input uuid, new_narrator_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r rooms%rowtype;
begin
  if not is_room_host(room_id_input) then
    raise exception 'Only the host can reassign the Verteller';
  end if;
  select * into r from rooms where id = room_id_input for update;
  if not exists (select 1 from players where id = new_narrator_id and room_id = r.id and not is_spectator) then
    raise exception 'Target player not in this room';
  end if;
  if r.narrator_id = new_narrator_id then
    return;
  end if;
  perform set_config('app.player_privileged_update', 'on', true);
  update players set co_narrator_puzzle = r.current_puzzle_id where id = r.narrator_id;
  update players set is_narrator = (id = new_narrator_id) where room_id = r.id;
  perform set_config('app.room_role_update', 'on', true);
  update rooms set narrator_id = new_narrator_id where id = r.id;
end $$;

-- When a narrator or host leaves on purpose, the room must not be left
-- waiting for them: hand the role over in the same transaction.
create or replace function hand_over_on_leave() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r rooms%rowtype;
  heir uuid;
begin
  select * into r from rooms where id = old.room_id;
  if r.id is null then
    return old; -- the whole room is being deleted
  end if;
  perform set_config('app.player_privileged_update', 'on', true);
  perform set_config('app.room_role_update', 'on', true);
  if r.host_id = old.id then
    select id into heir from players where room_id = r.id order by is_spectator, joined_at, id limit 1;
    if heir is not null then
      update players set is_host = true where id = heir;
      update rooms set host_id = heir where id = r.id;
    end if;
  end if;
  if r.narrator_id = old.id and r.status = 'playing' and r.game_mode = 'classic' then
    select id into heir from players where room_id = r.id and not is_spectator
      and not exists (select 1 from round_secrets s where s.room_id = r.id and s.round = r.round and s.saboteur_id = players.id)
    order by (co_narrator_puzzle is not distinct from r.current_puzzle_id) desc, joined_at, id limit 1;
    if heir is not null then
      update players set is_narrator = true where id = heir;
      update rooms set narrator_id = heir where id = r.id;
    end if;
  end if;
  return old;
end $$;
drop trigger if exists hand_over_on_leave on players;
create trigger hand_over_on_leave after delete on players
  for each row execute function hand_over_on_leave();

-- ===========================================================================
-- 5. Case cards, private cases, reports
-- ===========================================================================

create or replace function card_puzzle_id(slug_input text) returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select id from puzzles
  where slug = slug_input and kind = 'classic' and is_open and retired_at is null and suspended_at is null
    and review_status in ('edited', 'playtested');
$$;

create or replace function get_case_card(slug_input text, locale_input text default 'nl') returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select case_public_json(card_puzzle_id(slug_input), locale_input);
$$;

create or replace function list_case_cards(
  locale_input text default 'nl', mood_input text default null, difficulty_input text default null,
  limit_input int default 24, offset_input int default 0
)
returns setof jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select case_public_json(p.id, locale_input)
         || jsonb_build_object('seen', exists (select 1 from seen_cases s where s.puzzle_id = p.id and s.user_id = auth.uid()))
  from puzzles p
  where p.kind = 'classic' and p.is_open and p.retired_at is null and p.suspended_at is null
    and p.review_status in ('edited', 'playtested')
    and (mood_input is null or (mood_input = 'family' and p.family_friendly) or p.mood = mood_input)
    and (difficulty_input is null or p.difficulty = difficulty_input)
  order by p.created_at desc, p.slug
  limit least(limit_input, 60) offset offset_input;
$$;

-- Everything the storyteller needs. Never part of the page itself: only sent
-- after someone deliberately chooses to be the narrator.
create or replace function teller_json(puzzle_id_input uuid, locale_input text) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'solution', pt.solution,
    'core', case_notes(puzzle_id_input, locale_input, 'core'),
    'details', case_notes(puzzle_id_input, locale_input, 'detail'),
    'hints', case_notes(puzzle_id_input, locale_input, 'hint'))
  from puzzle_translations pt
  where pt.puzzle_id = puzzle_id_input and pt.locale = case_locale(puzzle_id_input, locale_input);
$$;

create or replace function open_case_card(slug_input text, locale_input text default 'nl') returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  pid uuid := card_puzzle_id(slug_input);
begin
  if auth.uid() is null then
    raise exception 'Session required';
  end if;
  if pid is null then
    return null;
  end if;
  -- Slows down scraping the whole catalogue; far above a real evening.
  if (select count(*) from seen_cases where user_id = auth.uid() and source = 'card'
      and seen_at > now() - interval '1 hour') >= 40 then
    raise exception 'Too many cases opened' using errcode = 'RL001';
  end if;
  perform mark_seen(auth.uid(), pid, 'card');
  perform bump_metric('card_told');
  return teller_json(pid, locale_input);
end $$;

-- A next case for the table: one this device hasn't opened yet.
create or replace function next_case_card(
  mood_input text default 'dark', difficulty_input text default null, exclude_slug text default null
)
returns jsonb
language sql volatile security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('slug', p.slug, 'isRepeat', s.seen_at is not null)
  from puzzles p
  left join seen_cases s on s.puzzle_id = p.id and s.user_id = auth.uid()
  where p.kind = 'classic' and p.is_open and p.retired_at is null and p.suspended_at is null
    and p.review_status in ('edited', 'playtested')
    and p.slug is distinct from exclude_slug
    and (difficulty_input is null or p.difficulty = difficulty_input)
    and case mood_input when 'family' then p.family_friendly when 'mild' then p.mood = 'mild'
          when 'dark' then p.mood is distinct from 'intense' else true end
  order by s.seen_at is not null, s.seen_at, random()
  limit 1;
$$;

-- Private cases live in a hidden, never-publishable pack of their maker, so
-- the existing ownership rules, word filter and rate limit all apply.
alter table story_packs add column if not exists suspended_at timestamptz;
alter table story_packs add column if not exists cleared_at timestamptz;

-- Some addresses mean something: 'private-<user id>' holds that person's own
-- cases, 'official-...' the site's. Anyone can make a pack and choose its
-- address, so without this a stranger could sit on one of those first and own
-- everything that is put in it later.
create or replace function guard_private_pack() returns trigger
language plpgsql as $$
declare
  private_address constant text := '^private-[0-9a-f-]{36}$';
begin
  if auth.uid() is not null and current_setting('app.puzzle_privileged_update', true) is distinct from 'on' then
    if tg_op = 'UPDATE' and old.slug ~ private_address then
      new.slug := old.slug;
    elsif (tg_op = 'INSERT' or new.slug is distinct from old.slug) and (new.slug ~ private_address or new.slug ~ '^(official|verwijderd)-') then
      new.slug := 'pack-' || new.slug;
    end if;
  end if;
  if new.slug ~ private_address then
    new.is_published := false;
  end if;
  -- Taken offline after reports: the maker can't lift that themselves.
  if auth.uid() is not null and current_setting('app.puzzle_privileged_update', true) is distinct from 'on' then
    new.suspended_at := case when tg_op = 'UPDATE' then old.suspended_at end;
    new.cleared_at := case when tg_op = 'UPDATE' then old.cleared_at end;
  end if;
  if new.suspended_at is not null then
    new.is_published := false;
  end if;
  return new;
end $$;
drop trigger if exists guard_private_pack on story_packs;
create trigger guard_private_pack before insert or update on story_packs
  for each row execute function guard_private_pack();
-- And move aside whoever is already sitting there.
update story_packs set slug = 'pack-' || slug || '-' || left(id::text, 8)
where is_community and (slug ~ '^official-' or (slug ~ '^private-[0-9a-f-]{36}$' and slug is distinct from 'private-' || created_by));

create or replace function save_private_case(
  id_input uuid, locale_input text, title_input text, scenario_input text, solution_input text,
  facts_input text[], hints_input text[]
)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := auth.uid();
  pack uuid;
  pid uuid := id_input;
  token text;
  item text;
  pos int := 0;
begin
  if uid is null then
    raise exception 'Session required';
  end if;
  if char_length(trim(title_input)) not between 1 and 80
     or char_length(trim(scenario_input)) not between 1 and 1500
     or char_length(trim(solution_input)) not between 1 and 1500
     or coalesce(cardinality(facts_input), 0) > 6 or coalesce(cardinality(hints_input), 0) > 3 then
    raise exception 'Invalid case' using errcode = 'PC001';
  end if;

  perform set_config('app.puzzle_privileged_update', 'on', true);
  if pid is null then
    select id into pack from story_packs where slug = 'private-' || uid and created_by = uid;
    if pack is null then
      insert into story_packs (slug, theme_id, is_published, created_by, is_community)
      select 'private-' || uid, tt.theme_id, false, uid, true
      from theme_translations tt where tt.locale = 'nl' order by (lower(tt.name) = 'klassiek') desc limit 1
      on conflict (slug) do update set slug = excluded.slug where story_packs.created_by = uid
      returning id into pack;
      if pack is null then
        raise exception 'No place to keep this case';
      end if;
    end if;
    token := replace(gen_random_uuid()::text, '-', '');
    insert into puzzles (pack_id, difficulty, created_by, is_community, is_private, share_token)
    values (pack, 'medium', uid, true, true, token) returning id into pid;
    perform bump_metric('private_case_made');
  else
    select share_token into token from puzzles where id = pid and created_by = uid and is_private;
    if not found then
      raise exception 'Not your case';
    end if;
    delete from puzzle_translations where puzzle_id = pid;
    delete from case_facts where puzzle_id = pid;
  end if;

  insert into puzzle_translations (puzzle_id, locale, title, scenario, solution, hint, status)
  values (pid, locale_input, trim(title_input), trim(scenario_input), trim(solution_input), nullif(trim(hints_input[1]), ''), 'reviewed');
  foreach item in array coalesce(facts_input, '{}') loop
    if trim(item) <> '' then
      insert into case_facts values (pid, locale_input, pos, 'core', left(trim(item), 400));
      pos := pos + 1;
    end if;
  end loop;
  foreach item in array coalesce(hints_input, '{}') loop
    if trim(item) <> '' then
      insert into case_facts values (pid, locale_input, pos, 'hint', left(trim(item), 400));
      pos := pos + 1;
    end if;
  end loop;
  perform set_config('app.puzzle_privileged_update', 'off', true);
  return jsonb_build_object('id', pid, 'token', token);
end $$;

-- Facts and hints go through the same word filter as the rest of a
-- player-made case.
create or replace function moderate_case_fact() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from puzzles where id = new.puzzle_id and is_community)
     and exists (select 1 from banned_words where new.text ilike '%' || word || '%') then
    raise exception 'Dit raadsel bevat taal die hier niet is toegestaan.';
  end if;
  return new;
end $$;
drop trigger if exists moderate_case_fact on case_facts;
create trigger moderate_case_fact before insert or update on case_facts
  for each row execute function moderate_case_fact();

create or replace function private_puzzle_id(token_input text) returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select id from puzzles where share_token = token_input and is_private and retired_at is null
    and (suspended_at is null or created_by = auth.uid());
$$;

create or replace function get_private_case(token_input text) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('title', pt.title, 'scenario', pt.scenario, 'locale', pt.locale,
    'isOwner', p.created_by = auth.uid(), 'suspended', p.suspended_at is not null,
    'coreFacts', (select count(*) from case_facts f where f.puzzle_id = p.id and f.kind = 'core'))
  from puzzles p join puzzle_translations pt on pt.puzzle_id = p.id
  where p.id = private_puzzle_id(token_input) and auth.uid() is not null
  limit 1;
$$;

create or replace function open_private_case(token_input text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  pid uuid := private_puzzle_id(token_input);
begin
  if auth.uid() is null or pid is null then
    return null;
  end if;
  perform mark_seen(auth.uid(), pid, 'card');
  return teller_json(pid, 'nl');
end $$;

create or replace function list_my_private_cases() returns setof jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('id', p.id, 'token', p.share_token, 'title', pt.title, 'scenario', pt.scenario,
      'locale', pt.locale, 'suspended', p.suspended_at is not null, 'createdAt', p.created_at)
    || teller_json(p.id, pt.locale)
  from puzzles p join puzzle_translations pt on pt.puzzle_id = p.id
  where p.created_by = auth.uid() and p.is_private and p.retired_at is null
  order by p.created_at desc limit 100;
$$;

-- Turning the link off makes every copy of it dead at once; turning it back
-- on creates a new one, so an old copy never comes back to life.
create or replace function set_private_link(id_input uuid, active_input boolean) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  token text := case when active_input then replace(gen_random_uuid()::text, '-', '') end;
begin
  perform set_config('app.puzzle_privileged_update', 'on', true);
  update puzzles set share_token = token where id = id_input and created_by = auth.uid() and is_private;
  if not found then
    raise exception 'Not your case';
  end if;
  return token;
end $$;

create or replace function delete_private_case(id_input uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from puzzles where id = id_input and created_by = auth.uid() and is_private) then
    raise exception 'Not your case';
  end if;
  begin
    delete from puzzles where id = id_input;
  exception when foreign_key_violation then
    -- Still on the table in a room (rooms live for 24 hours). Kill the link
    -- now; the nightly cleanup removes the text once that room is gone.
    perform set_config('app.puzzle_privileged_update', 'on', true);
    update puzzles set share_token = null, retired_at = now() where id = id_input;
  end;
end $$;

-- Start a room with one particular case, brought by the host.
create or replace function queue_case(room_id_input uuid, slug_input text default null, token_input text default null)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  pid uuid := case when token_input is not null then private_puzzle_id(token_input) else card_puzzle_id(slug_input) end;
begin
  if not is_room_host(room_id_input) then
    raise exception 'Only the host can choose the first case';
  end if;
  if pid is null then
    raise exception 'Case not found' using errcode = 'RM404';
  end if;
  perform set_config('app.room_role_update', 'on', true);
  update rooms set queued_puzzle_id = pid where id = room_id_input and status = 'lobby';
end $$;

-- Everything players can report, in one list for the admin panel. `target_id`
-- has no foreign key and `snapshot` keeps the reported words, because rooms
-- (and the chat in them) are gone within a day. Old, handled reports are
-- removed by cleanup_old_traces().
alter table puzzles add column if not exists cleared_at timestamptz;
create table if not exists reports (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('case', 'pack', 'chat', 'player')),
  target_id uuid not null,
  puzzle_id uuid references puzzles (id) on delete cascade,
  pack_id uuid references story_packs (id) on delete cascade,
  reporter uuid references auth.users (id) on delete set null,
  reason text not null check (reason in ('illogical', 'offensive', 'private_info', 'copyright', 'language', 'other')),
  note text check (char_length(note) <= 500),
  snapshot jsonb not null default '{}',
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id) on delete set null,
  resolution text check (resolution in ('dismissed', 'removed', 'fixed')),
  unique (kind, target_id, reporter)
);
create index if not exists reports_open_idx on reports (created_at) where resolved_at is null;
create index if not exists reports_target_idx on reports (kind, target_id);
create index if not exists reports_reporter_idx on reports (reporter, created_at);
create index if not exists reports_puzzle_id_idx on reports (puzzle_id);
create index if not exists reports_pack_id_idx on reports (pack_id);
alter table reports enable row level security; -- no policies: only the functions below

-- Player-made cases and packs go offline by themselves after three separate
-- reports for something harmful. Once an admin has looked and put it back
-- (cleared_at), only newer reports count. Official cases, chat and names are
-- never changed automatically.
create or replace function report_content(
  kind_input text, reason_input text, note_input text default null, target_input text default null, room_id_input uuid default null
)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  target uuid;
  snap jsonb;
  pid uuid;
  pack uuid;
begin
  if auth.uid() is null then
    raise exception 'Session required';
  end if;
  if (select count(*) from reports where reporter = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Too many reports' using errcode = 'RL001';
  end if;

  if kind_input = 'case' then
    -- By address, secret link, id of a community case, or whatever is on the table.
    select id into pid from puzzles where slug = target_input;
    pid := coalesce(pid, private_puzzle_id(target_input));
    if pid is null and target_input ~ '^[0-9a-f-]{36}$' then
      select p.id into pid from puzzles p join story_packs sp on sp.id = p.pack_id
      where p.id = target_input::uuid and p.is_community and sp.is_published;
    end if;
    if pid is null and is_room_member(room_id_input) then
      select current_puzzle_id into pid from rooms where id = room_id_input;
    end if;
    target := pid;
    select jsonb_build_object('title', title) into snap from puzzle_translations where puzzle_id = pid order by locale desc limit 1;
  elsif kind_input = 'pack' then
    select sp.id, jsonb_build_object('title', spt.name) into pack, snap
    from story_packs sp join story_pack_translations spt on spt.pack_id = sp.id
    where sp.id = target_input::uuid and sp.is_community and sp.is_published limit 1;
    target := pack;
  elsif kind_input = 'chat' then
    select c.id, jsonb_build_object('name', c.player_name, 'text', c.text) into target, snap
    from chat_messages c where c.id = target_input::uuid and is_room_member(c.room_id);
  elsif kind_input = 'player' then
    select p.id, jsonb_build_object('name', p.name) into target, snap
    from players p where p.id = target_input::uuid and is_room_member(p.room_id);
  end if;
  if target is null then
    return;
  end if;

  insert into reports (kind, target_id, puzzle_id, pack_id, reporter, reason, note, snapshot)
  values (kind_input, target, pid, pack, auth.uid(), reason_input, nullif(trim(note_input), ''), coalesce(snap, '{}'))
  on conflict (kind, target_id, reporter) do update
    set reason = excluded.reason, note = excluded.note, snapshot = excluded.snapshot, resolved_at = null, resolved_by = null, resolution = null;

  -- Three people take something offline until an admin looks. Not three
  -- browser windows: an anonymous visitor counts from their second day. And
  -- once an admin has said it's fine, only an admin takes it down.
  if coalesce((select cleared_at from puzzles where id = pid), (select cleared_at from story_packs where id = pack)) is null
     and (select count(*) from reports r join auth.users u on u.id = r.reporter
          where r.kind = kind_input and r.target_id = target and r.reason in ('offensive', 'private_info', 'copyright')
            and (not u.is_anonymous or u.created_at < now() - interval '1 day')) >= 3 then
    perform set_config('app.puzzle_privileged_update', 'on', true);
    update puzzles set suspended_at = coalesce(suspended_at, now()) where id = pid and is_community;
    update story_packs set suspended_at = coalesce(suspended_at, now()), is_published = false where id = pack;
    perform set_config('app.puzzle_privileged_update', 'off', true);
  end if;
end $$;

-- ===========================================================================
-- 6. Witness mode ("Getuigen", experimental)
-- ===========================================================================
-- Everyone holds one or more secret statements and nobody holds the answer.
-- The group talks, then answers three questions together. Each player votes;
-- the majority is the group's answer, so quiet players count as much as loud
-- ones. Two attempts, and a wrong one only says "not everything is right":
-- with 64 combinations guessing is hopeless, which is what broke Snippers.

create table if not exists witness_statements (
  puzzle_id uuid not null references puzzles (id) on delete cascade,
  locale text not null,
  position int not null check (position between 0 and 11),
  role text not null,
  text text not null,
  primary key (puzzle_id, locale, position)
);
-- The reconstruction questions, shared by Witness and the Case of the Week.
create table if not exists theory_questions (
  puzzle_id uuid not null references puzzles (id) on delete cascade,
  locale text not null,
  position int not null check (position between 0 and 4),
  prompt text not null,
  options text[] not null check (cardinality(options) between 3 and 5),
  correct int not null,
  primary key (puzzle_id, locale, position),
  check (correct between 0 and cardinality(options) - 1)
);
create table if not exists witness_hands (
  room_id uuid not null references rooms (id) on delete cascade,
  puzzle_id uuid not null references puzzles (id) on delete cascade,
  position int not null,
  player_id uuid not null references players (id) on delete cascade,
  primary key (room_id, puzzle_id, position, player_id)
);
create index if not exists witness_hands_player_id_idx on witness_hands (player_id);
create table if not exists witness_votes (
  room_id uuid not null references rooms (id) on delete cascade,
  puzzle_id uuid not null references puzzles (id) on delete cascade,
  player_id uuid not null references players (id) on delete cascade,
  position int not null,
  choice int not null,
  primary key (room_id, puzzle_id, player_id, position)
);
create index if not exists witness_votes_player_id_idx on witness_votes (player_id);
create table if not exists witness_tries (
  room_id uuid not null references rooms (id) on delete cascade,
  puzzle_id uuid not null references puzzles (id) on delete cascade,
  choices int[] not null,
  created_at timestamptz not null default now(),
  primary key (room_id, puzzle_id, choices)
);
-- Case of the Week: which questions really settle this part. A player has to
-- point at one of them, so sensing the answer isn't enough to win.
alter table theory_questions add column if not exists proof int[] not null default '{}';
alter table witness_statements enable row level security;
alter table theory_questions enable row level security;
alter table witness_hands enable row level security;
alter table witness_votes enable row level security;
alter table witness_tries enable row level security;

-- Deals round the table: with fewer players everyone holds several, with more
-- players than statements some witnesses saw the same thing.
create or replace function deal_witnesses(r rooms) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  statement_count int;
  player_count int;
begin
  select count(distinct position) into statement_count from witness_statements where puzzle_id = r.current_puzzle_id;
  select count(*) into player_count from players where room_id = r.id and not is_spectator;
  delete from witness_hands where room_id = r.id;
  delete from witness_votes where room_id = r.id;
  delete from witness_tries where room_id = r.id;
  insert into witness_hands (room_id, puzzle_id, position, player_id)
  select r.id, r.current_puzzle_id, s.position, p.id
  from generate_series(0, greatest(statement_count, player_count) - 1) as slot
  join (select position, row_number() over (order by random()) - 1 as n
        from (select distinct position from witness_statements where puzzle_id = r.current_puzzle_id) d) s
    on s.n = slot % statement_count
  join (select id, row_number() over (order by random()) - 1 as n
        from players where room_id = r.id and not is_spectator) p
    on p.n = slot % player_count
  on conflict do nothing;
end $$;

-- Give a missing witness's statements to whoever holds the fewest.
create or replace function pass_on_statements(room_id_input uuid, player_id_input uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  h record;
  heir uuid;
begin
  for h in select * from witness_hands where room_id = room_id_input and player_id = player_id_input loop
    if not exists (select 1 from witness_hands where room_id = h.room_id and puzzle_id = h.puzzle_id
                   and position = h.position and player_id <> player_id_input) then
      select p.id into heir from players p
      left join witness_hands wh on wh.player_id = p.id and wh.puzzle_id = h.puzzle_id
      where p.room_id = room_id_input and p.id <> player_id_input and not p.is_spectator
      group by p.id order by count(wh.position), random() limit 1;
      if heir is not null then
        insert into witness_hands values (h.room_id, h.puzzle_id, h.position, heir) on conflict do nothing;
      end if;
    end if;
    delete from witness_hands where room_id = h.room_id and puzzle_id = h.puzzle_id
      and position = h.position and player_id = player_id_input;
  end loop;
  delete from witness_votes where room_id = room_id_input and player_id = player_id_input;
end $$;

create or replace function witness_leaves() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from rooms where id = old.room_id and game_mode = 'witness' and status = 'playing') then
    perform pass_on_statements(old.room_id, old.id);
    perform set_config('app.room_role_update', 'on', true);
    update rooms set live_rev = live_rev + 1 where id = old.room_id;
  end if;
  return old;
end $$;
drop trigger if exists witness_leaves on players;
create trigger witness_leaves before delete on players
  for each row execute function witness_leaves();

-- For a witness who dropped off without leaving. They become a spectator and
-- get a seat again at the next case.
create or replace function replace_witness(room_id_input uuid, player_id_input uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not is_room_host(room_id_input) then
    raise exception 'Only the host can pass on statements';
  end if;
  if not exists (select 1 from rooms where id = room_id_input and game_mode = 'witness' and status = 'playing')
     or not exists (select 1 from players where id = player_id_input and room_id = room_id_input and not is_spectator)
     or (select count(*) from players where room_id = room_id_input and not is_spectator) <= 2 then
    return;
  end if;
  perform pass_on_statements(room_id_input, player_id_input);
  perform set_config('app.player_privileged_update', 'on', true);
  update players set is_spectator = true where id = player_id_input;
  perform set_config('app.room_role_update', 'on', true);
  update rooms set live_rev = live_rev + 1 where id = room_id_input;
end $$;

create or replace function get_witness_state(room_id_input uuid, locale_input text default 'nl') returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  r rooms%rowtype;
  loc text;
  open_book boolean;
  me uuid;
begin
  if not is_room_member(room_id_input) then
    raise exception 'Not a member of this room';
  end if;
  select * into r from rooms where id = room_id_input;
  if r.game_mode <> 'witness' or r.current_puzzle_id is null then
    return null;
  end if;
  loc := case_locale(r.current_puzzle_id, locale_input);
  open_book := r.status in ('revealed', 'finished');
  select id into me from players where room_id = r.id and user_id = auth.uid() order by joined_at limit 1;
  return jsonb_build_object(
    'puzzleId', r.current_puzzle_id,
    'statements', (
      select coalesce(jsonb_agg(jsonb_build_object('position', s.position, 'role', s.role,
          'text', case when open_book or me = any (h.holders) then s.text end,
          'holders', to_jsonb(h.holders)) order by s.position), '[]')
      from witness_statements s
      join (select position, array_agg(player_id) as holders from witness_hands
            where room_id = r.id and puzzle_id = r.current_puzzle_id group by position) h on h.position = s.position
      where s.puzzle_id = r.current_puzzle_id and s.locale = loc),
    'questions', (
      select coalesce(jsonb_agg(jsonb_build_object('position', q.position, 'prompt', q.prompt, 'options', to_jsonb(q.options),
          'correct', case when open_book then q.correct end) order by q.position), '[]')
      from theory_questions q where q.puzzle_id = r.current_puzzle_id and q.locale = loc),
    -- Who has voted is public, what they chose is not until you have voted on
    -- that question yourself: think first, then compare.
    'votes', (
      select coalesce(jsonb_agg(jsonb_build_object('playerId', v.player_id, 'position', v.position,
          'choice', case when open_book or v.player_id = me or exists (
            select 1 from witness_votes mine where mine.room_id = r.id and mine.puzzle_id = v.puzzle_id
              and mine.player_id = me and mine.position = v.position) then v.choice end)), '[]')
      from witness_votes v where v.room_id = r.id and v.puzzle_id = r.current_puzzle_id),
    'tries', (select coalesce(jsonb_agg(to_jsonb(t.choices) order by t.created_at), '[]')
              from witness_tries t where t.room_id = r.id and t.puzzle_id = r.current_puzzle_id),
    'hints', (select coalesce(jsonb_agg(h.text order by h.position), '[]') from (
        select f.text, f.position from case_facts f
        where f.puzzle_id = r.current_puzzle_id and f.locale = loc and f.kind = 'hint'
        order by f.position limit case when open_book then 0 else r.witness_hints end) h),
    'hintsLeft', greatest(0, (select count(*) from case_facts f
        where f.puzzle_id = r.current_puzzle_id and f.locale = loc and f.kind = 'hint') - r.witness_hints)
  );
end $$;

create or replace function cast_witness_vote(room_id_input uuid, position_input int, choice_input int) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r rooms%rowtype;
  me players%rowtype;
begin
  select * into r from rooms where id = room_id_input for update;
  select * into me from players where room_id = room_id_input and user_id = auth.uid() order by joined_at limit 1;
  if me.id is null or me.is_spectator then
    raise exception 'Not playing in this room';
  end if;
  if r.status <> 'playing' or r.game_mode <> 'witness' then
    return;
  end if;
  if not exists (select 1 from theory_questions q where q.puzzle_id = r.current_puzzle_id
                 and q.position = position_input and choice_input between 0 and cardinality(q.options) - 1) then
    raise exception 'Unknown answer';
  end if;
  insert into witness_votes values (r.id, r.current_puzzle_id, me.id, position_input, choice_input)
  on conflict (room_id, puzzle_id, player_id, position) do update set choice = excluded.choice;
  perform set_config('app.room_role_update', 'on', true);
  update rooms set live_rev = live_rev + 1 where id = r.id;
end $$;

-- Hands in the group's answer. Returns what happened: 'solved', 'wrong' (one
-- attempt left), 'failed' (that was the last one), or why it can't be sent
-- yet: 'votes_missing', 'tied', 'same_answer', 'closed'.
create or replace function submit_witness_theory(room_id_input uuid, locale_input text default 'nl') returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r rooms%rowtype;
  active int;
  q record;
  top_choice int;
  top_votes int;
  second_votes int;
  voted int;
  answer int[] := '{}';
  all_right boolean := true;
begin
  select * into r from rooms where id = room_id_input for update;
  if not exists (select 1 from players where room_id = room_id_input and user_id = auth.uid() and not is_spectator) then
    raise exception 'Not playing in this room';
  end if;
  if r.status <> 'playing' or r.game_mode <> 'witness' then
    return 'closed';
  end if;
  select count(*) into active from players where room_id = r.id and not is_spectator;

  for q in select distinct position, correct from theory_questions where puzzle_id = r.current_puzzle_id order by position loop
    select coalesce(sum(n), 0), (array_agg(choice order by n desc))[1], (array_agg(n order by n desc))[1], (array_agg(n order by n desc))[2]
      into voted, top_choice, top_votes, second_votes
    from (select choice, count(*) as n from witness_votes
          where room_id = r.id and puzzle_id = r.current_puzzle_id and position = q.position group by choice) c;
    if voted * 2 <= active then
      return 'votes_missing';
    end if;
    if top_votes = second_votes then
      return 'tied';
    end if;
    answer := answer || top_choice;
    all_right := all_right and top_choice = q.correct;
  end loop;

  if exists (select 1 from witness_tries where room_id = r.id and puzzle_id = r.current_puzzle_id and choices = answer) then
    return 'same_answer';
  end if;
  insert into witness_tries (room_id, puzzle_id, choices) values (r.id, r.current_puzzle_id, answer);

  if all_right then
    perform close_case(r, true, null, locale_input);
    return 'solved';
  end if;
  perform set_config('app.room_role_update', 'on', true);
  update rooms set witness_attempts = witness_attempts + 1, live_rev = live_rev + 1 where id = r.id returning * into r;
  if r.witness_attempts >= 2 then
    perform close_case(r, false, null, locale_input);
    return 'failed';
  end if;
  return 'wrong';
end $$;

create or replace function take_witness_hint(room_id_input uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from players where room_id = room_id_input and user_id = auth.uid() and not is_spectator) then
    raise exception 'Not playing in this room';
  end if;
  perform set_config('app.room_role_update', 'on', true);
  update rooms set witness_hints = least(witness_hints + 1, 3), live_rev = live_rev + 1
  where id = room_id_input and status = 'playing' and game_mode = 'witness';
end $$;

-- ===========================================================================
-- 7. Case of the Week
-- ===========================================================================
-- Played alone. Questions have fixed, written answers, so the logic is always
-- right. Some questions only appear after a related one (unlocked_by) and there
-- are at most ten to spend. The explanation has three parts, and each needs
-- the right answer AND the question that proves it, from the ones you asked
-- yourself. The options stay hidden for the first four questions. So a lucky
-- hunch still has to be investigated, and clicking at random never works.

create table if not exists weekly_questions (
  puzzle_id uuid not null references puzzles (id) on delete cascade,
  locale text not null,
  position int not null check (position between 0 and 29),
  text text not null,
  answer text not null check (answer in ('yes', 'no', 'irrelevant')),
  reply text not null,
  unlocked_by int[] not null default '{}',
  primary key (puzzle_id, locale, position)
);
create table if not exists weekly_progress (
  user_id uuid not null references auth.users (id) on delete cascade,
  puzzle_id uuid not null references puzzles (id) on delete cascade,
  asked int[] not null default '{}',
  hints_used int not null default 0,
  attempts int not null default 0,
  solved boolean not null default false,
  finished_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, puzzle_id)
);
alter table weekly_progress add column if not exists last_try int[];
-- What the last try was missing: 'answers' (the explanation is off) or
-- 'proof' (the explanation is right, the evidence isn't). A wrong explanation
-- never says which part; weak evidence does, see weakProof below.
alter table weekly_progress add column if not exists feedback text check (feedback in ('answers', 'proof'));
create index if not exists weekly_progress_puzzle_id_idx on weekly_progress (puzzle_id);
alter table weekly_questions enable row level security;
alter table weekly_progress enable row level security;

create or replace function weekly_puzzle_id(slug_input text) returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select id from puzzles
  where kind = 'weekly' and publish_at <= now() and retired_at is null and suspended_at is null and review_status in ('edited', 'playtested')
    and (slug_input is null or slug = slug_input)
  order by publish_at desc limit 1;
$$;

create or replace function get_weekly_case(slug_input text default null, locale_input text default 'nl') returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  pid uuid := weekly_puzzle_id(slug_input);
  loc text;
  prog weekly_progress%rowtype;
  done boolean;
begin
  if pid is null then
    return null;
  end if;
  loc := case_locale(pid, locale_input);
  select * into prog from weekly_progress where user_id = auth.uid() and puzzle_id = pid;
  done := prog.finished_at is not null;
  return case_public_json(pid, loc) || jsonb_build_object(
    'maxQuestions', 10, 'minQuestions', 4, 'maxAttempts', 3,
    'questions', (
      select coalesce(jsonb_agg(jsonb_build_object('position', q.position, 'text', q.text,
          'answer', case when q.position = any (prog.asked) then q.answer end,
          'reply', case when q.position = any (prog.asked) then q.reply end) order by q.position), '[]')
      from weekly_questions q where q.puzzle_id = pid and q.locale = loc
        and (done or q.unlocked_by = '{}' or q.unlocked_by && coalesce(prog.asked, '{}') or q.position = any (prog.asked))),
    'theory', (
      select coalesce(jsonb_agg(jsonb_build_object('position', t.position, 'prompt', t.prompt, 'options', to_jsonb(t.options),
          'correct', case when done then t.correct end, 'proof', case when done then to_jsonb(t.proof) end) order by t.position), '[]')
      from theory_questions t where t.puzzle_id = pid and t.locale = loc and (done or cardinality(prog.asked) >= 4)),
    'progress', jsonb_build_object('asked', to_jsonb(coalesce(prog.asked, '{}')), 'hintsUsed', coalesce(prog.hints_used, 0),
      'attempts', coalesce(prog.attempts, 0), 'solved', coalesce(prog.solved, false), 'finished', done,
      'feedback', prog.feedback, 'lastTry', to_jsonb(prog.last_try),
      'weakProof', case when prog.feedback = 'proof' then (
        select coalesce(jsonb_agg(t.position order by t.position), '[]') from theory_questions t
        where t.puzzle_id = pid and t.locale = loc and not prog.last_try[t.position * 2 + 2] = any (t.proof)) else '[]' end),
    'hints', (select coalesce(jsonb_agg(h.text order by h.position), '[]') from (
        select f.text, f.position from case_facts f where f.puzzle_id = pid and f.locale = loc and f.kind = 'hint'
        order by f.position limit coalesce(prog.hints_used, 0)) h),
    'solution', case when done then (select solution from puzzle_translations where puzzle_id = pid and locale = loc) end,
    'nextAt', (select min(publish_at) from puzzles where kind = 'weekly' and publish_at > now() and retired_at is null and suspended_at is null
               and review_status in ('edited', 'playtested')));
end $$;

create or replace function play_weekly_case(
  slug_input text, action_input text, value_input int[] default '{}', locale_input text default 'nl'
)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  pid uuid := weekly_puzzle_id(slug_input);
  prog weekly_progress%rowtype;
  answers_right boolean;
  proof_right boolean;
  pos int := value_input[1];
begin
  if auth.uid() is null then
    raise exception 'Session required';
  end if;
  if pid is null then
    return null;
  end if;
  insert into weekly_progress (user_id, puzzle_id) values (auth.uid(), pid) on conflict do nothing;
  if found then
    perform bump_metric('weekly_started');
  end if;
  select * into prog from weekly_progress where user_id = auth.uid() and puzzle_id = pid for update;

  if prog.finished_at is null then
    if action_input = 'ask' then
      if cardinality(prog.asked) < 10 and not pos = any (prog.asked) and exists (
        select 1 from weekly_questions q where q.puzzle_id = pid and q.position = pos
          and (q.unlocked_by = '{}' or q.unlocked_by && prog.asked)) then
        update weekly_progress set asked = asked || pos, updated_at = now() where user_id = auth.uid() and puzzle_id = pid;
      end if;
    elsif action_input = 'hint' then
      update weekly_progress set hints_used = least(hints_used + 1, 3), updated_at = now()
      where user_id = auth.uid() and puzzle_id = pid;
    elsif action_input = 'solve' then
      -- value_input: answer and evidence for each of the three parts in turn.
      -- Sending the same try again (a retry on a bad connection) costs nothing.
      if cardinality(prog.asked) >= 4 and cardinality(value_input) = 6 and array_position(value_input, null) is null and value_input is distinct from prog.last_try then
        select bool_and(value_input[t.position * 2 + 1] = t.correct),
               bool_and(value_input[t.position * 2 + 2] = any (t.proof) and value_input[t.position * 2 + 2] = any (prog.asked))
        into answers_right, proof_right
        from theory_questions t where t.puzzle_id = pid and t.locale = case_locale(pid, locale_input);
        update weekly_progress set attempts = attempts + 1, last_try = value_input, solved = answers_right and proof_right,
          feedback = case when not answers_right then 'answers' when not proof_right then 'proof' end,
          finished_at = case when (answers_right and proof_right) or attempts + 1 >= 3 then now() end, updated_at = now()
        where user_id = auth.uid() and puzzle_id = pid returning * into prog;
      end if;
    elsif action_input = 'give_up' then
      update weekly_progress set finished_at = now(), updated_at = now()
      where user_id = auth.uid() and puzzle_id = pid returning * into prog;
    end if;
    if prog.finished_at is not null then
      perform mark_seen(auth.uid(), pid, 'weekly');
      perform bump_metric(case when prog.solved then 'weekly_solved' else 'weekly_unsolved' end);
    end if;
  end if;
  return get_weekly_case(slug_input, locale_input);
end $$;

create or replace function list_weekly_cases(locale_input text default 'nl') returns setof jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select case_public_json(p.id, locale_input) || jsonb_build_object(
    'finished', coalesce(w.finished_at is not null, false), 'solved', coalesce(w.solved, false))
  from puzzles p left join weekly_progress w on w.puzzle_id = p.id and w.user_id = auth.uid()
  where p.kind = 'weekly' and p.publish_at <= now() and p.retired_at is null and p.suspended_at is null and p.review_status in ('edited', 'playtested')
  order by p.publish_at desc limit 104;
$$;

-- ===========================================================================
-- 8. Daily totals
-- ===========================================================================
-- Only a day, a name and a number. No user, room, device or location, so there
-- is nothing here to trace back to anyone. Spread over 16 rows per metric so a
-- busy evening doesn't queue up behind one row lock.

create table if not exists metrics_daily (
  day date not null default current_date,
  metric text not null,
  shard smallint not null default 0,
  count bigint not null default 0,
  primary key (day, metric, shard)
);
alter table metrics_daily enable row level security;

create or replace function bump_metric(metric_input text) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into metrics_daily (day, metric, shard, count)
  values (current_date, metric_input, floor(random() * 16)::smallint, 1)
  on conflict (day, metric, shard) do update set count = metrics_daily.count + 1;
$$;

-- The few moments only the browser knows about. A fixed list: nothing else
-- can be written, and nothing can be attached to it.
create or replace function count_moment(moment_input text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is not null and moment_input in ('invite_shared', 'card_shared', 'evening_shared', 'weekly_shared', 'demo_finished') then
    perform bump_metric(moment_input);
  end if;
end $$;

create or replace function metric_room_created() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform bump_metric('room_created');
  return null;
end $$;
drop trigger if exists metric_room_created on rooms;
create trigger metric_room_created after insert on rooms
  for each row execute function metric_room_created();

-- Read this one in the SQL editor:  select * from metrics_overview;
create or replace view metrics_overview with (security_invoker = true) as
  select day, metric, sum(count)::bigint as total from metrics_daily group by day, metric order by day desc, metric;
revoke all on metrics_overview from anon, authenticated;

-- ===========================================================================
-- Housekeeping and permissions
-- ===========================================================================

create or replace function cleanup_old_traces() returns void
language sql security definer set search_path = public, pg_temp as $$
  -- Anonymous sessions that haven't seen a case for over a year.
  delete from seen_cases s using auth.users u
  where u.id = s.user_id and u.is_anonymous and s.seen_at < now() - interval '400 days';
  delete from weekly_progress w using auth.users u
  where u.id = w.user_id and u.is_anonymous and w.updated_at < now() - interval '400 days';
  -- Reports hold someone's words; three months after handling they're history.
  delete from reports where resolved_at < now() - interval '90 days';
  -- Player-made cases deleted while a room was still using them.
  delete from puzzles p where p.is_community and p.retired_at < now() - interval '2 days'
    and not exists (select 1 from rooms r where r.current_puzzle_id = p.id)
    and not exists (select 1 from questions q where q.puzzle_id = p.id)
    and not exists (select 1 from guesses g where g.puzzle_id = p.id)
    and not exists (select 1 from hints h where h.puzzle_id = p.id);
$$;
select cron.unschedule(jobid) from cron.job where jobname = 'cleanup-old-traces';
select cron.schedule('cleanup-old-traces', '17 4 * * *', $$select cleanup_old_traces();$$);

-- Internal helpers: only callable from the functions above.
do $$
declare
  f text;
begin
  foreach f in array array[
    'mark_seen(uuid, uuid, text)', 'pick_case(rooms, text)', 'close_case(rooms, boolean, uuid, text)',
    'deal_witnesses(rooms)', 'pass_on_statements(uuid, uuid)', 'teller_json(uuid, text)',
    'case_notes(uuid, text, text)', 'case_public_json(uuid, text)', 'bump_metric(text)', 'cleanup_old_traces()',
    'private_puzzle_id(text)', 'card_puzzle_id(text)', 'weekly_puzzle_id(text)', 'case_locale(uuid, text)',
    'case_fits_room(puzzles, story_packs, rooms)', 'award_player_score(uuid, int)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;

commit;
