-- DetectiveNights schema
-- Run this in the Supabase SQL editor for a new project.
--
-- This version requires Supabase Anonymous Auth (enabled by default on new
-- projects; if disabled, turn it on under Authentication > Providers >
-- Anonymous). Every write is authorized against auth.uid() — there is no
-- "trust the client" path left. Rooms/players created before this version
-- (no `players.user_id`) will no longer be usable; start a fresh room.

create extension if not exists "pgcrypto";

create table if not exists rooms (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  status text not null default 'lobby' check (status in ('lobby', 'playing', 'revealed', 'finished')),
  narrator_id uuid,
  current_puzzle_id uuid,
  round int not null default 0,
  round_started_at timestamptz,
  played_puzzle_ids uuid[] not null default '{}',
  round_duration_seconds int,
  max_rounds int not null default 5,
  pack_theme_filter uuid[],
  community_pack_ids uuid[],
  hardcore_mode boolean not null default false,
  team_lives_total int,
  team_lives_remaining int,
  saboteur_mode boolean not null default false,
  host_id uuid not null,
  created_at timestamptz not null default now(),
  revealed_at timestamptz
);

-- Same reasoning as the players.user_id migration below: needed when this
-- table already existed from before revealed_at was added.
alter table rooms add column if not exists revealed_at timestamptz;
alter table rooms add column if not exists community_pack_ids uuid[];
alter table rooms add column if not exists hardcore_mode boolean not null default false;
alter table rooms add column if not exists team_lives_total int;
alter table rooms add column if not exists team_lives_remaining int;
alter table rooms add column if not exists saboteur_mode boolean not null default false;
-- Rematch: when the host of a finished room starts a fresh room with the
-- same settings, the new room's code is written here so every other client
-- (already subscribed to this row's UPDATEs) can offer a one-click join.
-- Plain text, no FK: the new room may be cleaned up independently, and a
-- stale code simply makes the join fall back to "room not found".
alter table rooms add column if not exists rematch_code text;
-- Coins mode (see lib/game/coins.ts): asking a question costs a coin, a
-- "yes" gives it back, and coins trickle in over time. The balance itself
-- lives on players (coins/coins_refilled_at below); this flag only says
-- whether the rules apply in this room. Host-set in the lobby like the
-- other modes.
alter table rooms add column if not exists coins_mode boolean not null default false;
-- 'classic': one Verteller answers everyone. 'snippers': no Verteller —
-- every player holds part of the solution and answers questions about it
-- (see the Snippers section near the end of this file).
alter table rooms add column if not exists game_mode text not null default 'classic';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'rooms_game_mode_check') then
    alter table rooms add constraint rooms_game_mode_check check (game_mode in ('classic', 'snippers'));
  end if;
end;
$$;

-- Upgrade path: pack_theme_filter used to store theme *names* (free text);
-- themes are now curated ids (see themes/theme_translations below), so any
-- value already stored here can't mean anything under the new column type
-- and is simply cleared. Harmless in practice — rooms are deleted by
-- cleanup_stale_rooms within 24h anyway, and RoomSettingsForm re-fills this
-- with every official theme's id the next time a host opens it empty.
alter table rooms alter column pack_theme_filter type uuid[] using null::uuid[];

create table if not exists players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms (id) on delete cascade,
  user_id uuid references auth.users (id) on delete cascade,
  name text not null,
  is_narrator boolean not null default false,
  is_host boolean not null default false,
  is_spectator boolean not null default false,
  score int not null default 0,
  joined_at timestamptz not null default now()
);

alter table players add column if not exists is_spectator boolean not null default false;
-- Coins mode balance (see rooms.coins_mode). The refill is computed lazily —
-- settle_player_coins works out how many coins the elapsed time is worth the
-- moment a balance is read for a write — so no scheduled job touches every
-- player row. Defaults match COINS_START in lib/game/coins.ts.
alter table players add column if not exists coins int not null default 4;
alter table players add column if not exists coins_refilled_at timestamptz not null default now();

-- Covers both a fresh install (column already exists from the create table
-- above, this is a no-op) and migrating an existing database (adds the
-- column that create table skipped since the table already existed). Note
-- this alone doesn't make old rooms usable again (their players have no
-- user_id, so every RLS check below will reject them) — it just lets the
-- app boot; start a fresh room to actually play.
alter table players add column if not exists user_id uuid references auth.users (id) on delete cascade;

-- Every list-players query filters on room_id (getPlayersInRoom,
-- findReclaimablePlayer), and so does every is_room_member() call — the
-- RLS/RPC gate behind nearly every write in the app (join, claim_host,
-- claim_narrator, ...). Without this, both are a full table scan across
-- every player in every room that has ever existed, not just this one.
-- user_id as the second column covers is_room_member's exact (room_id,
-- user_id) lookup in one index instead of two.
create index if not exists players_room_id_user_id_idx on players (room_id, user_id);

-- Anyone joining while a round is already in progress starts as a
-- spectator (can watch, can't ask/guess) instead of a full player who
-- missed the round's earlier questions/answers — computed server-side from
-- the room's actual status rather than trusted from the client, same
-- reasoning as the moderation/rate-limit triggers further down.
create or replace function set_spectator_on_join()
returns trigger
language plpgsql
security definer
as $$
begin
  select (status <> 'lobby') into new.is_spectator
  from rooms where id = new.room_id;
  return new;
end;
$$;

drop trigger if exists set_spectator_on_join on players;
create trigger set_spectator_on_join
  before insert on players
  for each row execute function set_spectator_on_join();

-- Enforced server-side (not just client-side) — matches the "trust the
-- group, but never trust the client alone" philosophy already used for
-- rate limits and privileged-column guards below. Spectators never count
-- toward the cap and are never rejected: they can't ask questions or guess
-- (set_spectator_on_join already locks that out), so letting more of them
-- watch doesn't crowd active play, and rejecting a well-meaning latecomer
-- into an already-started "full" room would be a confusing dead end instead
-- of the spectator seat they'd otherwise get. Room status is re-derived
-- here rather than reading new.is_spectator, since BEFORE INSERT triggers
-- on the same table run in name order (alphabetically before
-- set_spectator_on_join), so that column isn't reliably set yet.
create or replace function enforce_room_capacity()
returns trigger
language plpgsql
security definer
as $$
declare
  room_status text;
  active_count int;
  cap constant int := 20;
begin
  select status into room_status from rooms where id = new.room_id;

  if room_status is distinct from 'lobby' then
    return new;
  end if;

  select count(*) into active_count
  from players
  where room_id = new.room_id and is_spectator = false;

  if active_count >= cap then
    raise exception 'Deze kamer zit vol (max % spelers).', cap
      using errcode = 'RM001';
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_room_capacity on players;
create trigger enforce_room_capacity
  before insert on players
  for each row execute function enforce_room_capacity();

-- The "update own player" RLS policy below only checks *who* owns the row,
-- not *which* columns they're changing — with the (public, by design) anon
-- key, that's enough for a direct REST call to set is_host/is_narrator on
-- your own row (then use "leave or be kicked" to remove everyone else), or
-- score directly (bypassing increment_player_score entirely), or even
-- room_id (jumping an already-inflated row into an unrelated room). The app
-- itself never issues a raw players.update() for these columns — every
-- privileged change already goes through the security-definer functions
-- below (increment_player_score, set_host, set_narrator, claim_host,
-- claim_narrator) and the promote_spectators_on_new_round trigger. This
-- trigger makes that the only path: it sets the
-- transaction-local flag right before its update, everyone else's changes
-- to these columns are silently reverted to the pre-update value. Ordinary
-- client updates (e.g. a future rename feature) keep working since `name`
-- is left untouched.
create or replace function guard_player_privileged_columns()
returns trigger
language plpgsql
security definer
as $$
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
  return new;
end;
$$;

drop trigger if exists guard_player_privileged_columns on players;
create trigger guard_player_privileged_columns
  before update on players
  for each row execute function guard_player_privileged_columns();

-- A curated, admin-managed pack theme (Crime, Sci-Fi, Absurd, ...) — same
-- shape as `categories` further down (bare id here, the actual name lives
-- in theme_translations, defined later once story_packs also exists — a
-- `language sql`/FK forward-reference issue, not this table). Created here,
-- ahead of story_packs, purely so story_packs.theme_id has something to
-- reference. Used to be free text any pack creator could type directly
-- into story_packs.theme; that let junk/typo themes accumulate with no
-- review and mixed languages with no translation, so it's curated the same
-- way categories already were.
create table if not exists themes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);

-- A story pack groups puzzles under one theme (Crime, Sci-Fi, Absurd, ...)
-- and can be released independently via is_published. `slug` is the
-- locale-agnostic identifier used for upserts — it deliberately never moves
-- to a translation table.
create table if not exists story_packs (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  theme_id uuid references themes (id),
  is_published boolean not null default false,
  created_at timestamptz not null default now()
);

-- Added here (not further down with the other community-authorship
-- columns) because the "public read story packs"/"public read puzzle
-- translations" policies below already reference created_by — on a
-- genuinely fresh database (not an existing one being migrated), defining
-- those policies before this column exists fails outright. Same reasoning
-- as puzzles.created_by/is_community above. theme_id is added the same
-- defensive way, for a database migrating from before this column existed.
alter table story_packs add column if not exists created_by uuid references auth.users (id) on delete cascade;
alter table story_packs add column if not exists is_community boolean not null default false;
alter table story_packs add column if not exists theme_id uuid references themes (id);

-- A published_puzzles view from a previous run of this script still selects
-- columns the migrations below remove (name on story_packs/categories,
-- title/scenario/... on puzzles), which blocks dropping them ("cannot drop
-- column ... because other objects depend on it"). Drop it before any of
-- that happens; get_published_puzzles further down replaces it with a
-- locale-aware function (a plain view can't take a locale parameter).
drop view if exists published_puzzles;

-- === i18n: story pack display names are locale-agnostic on story_packs
-- itself; the name lives in story_pack_translations (one row per language,
-- including Dutch — no language is special-cased as "the base"). Mirrors
-- the puzzles/categories split above.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_name = 'story_packs' and column_name = 'name'
  ) then
    create table if not exists story_pack_translations (
      pack_id uuid not null references story_packs (id) on delete cascade,
      locale text not null,
      name text not null,
      status text not null default 'reviewed' check (status in ('machine', 'reviewed')),
      created_at timestamptz not null default now(),
      primary key (pack_id, locale)
    );

    insert into story_pack_translations (pack_id, locale, name, status)
    select id, 'nl', name, 'reviewed' from story_packs
    on conflict (pack_id, locale) do nothing;

    alter table story_packs drop column name;
  end if;
end $$;

create table if not exists story_pack_translations (
  pack_id uuid not null references story_packs (id) on delete cascade,
  locale text not null,
  name text not null,
  -- 'machine': auto-translated, not yet vetted by a human. 'reviewed':
  -- confirmed correct (every hand-authored Dutch pack name is 'reviewed'
  -- from the start — see the seed data and createOwnPack/upsertPack).
  status text not null default 'machine' check (status in ('machine', 'reviewed')),
  created_at timestamptz not null default now(),
  primary key (pack_id, locale)
);

-- === i18n: categories are locale-agnostic; their display name lives in
-- category_translations (one row per language, including Dutch — no
-- language is special-cased as "the base"). Keeps community submissions
-- from drifting into near-duplicate labels ("Fraude" vs "fraude" vs
-- "Bedrog") per language. Only admins (service-role key or an /admin
-- account) may add new categories; everyone else picks from the existing
-- list via listCategories.
create table if not exists categories (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);

-- Upgrade path: a database that still has the old `categories.name` column
-- gets it backfilled into category_translations as the Dutch row, then the
-- column is dropped. Safe to re-run — once `name` is gone this is a no-op.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_name = 'categories' and column_name = 'name'
  ) then
    -- Table below doesn't exist yet on a pre-i18n database; create it first
    -- so the insert has somewhere to land. (The `create table if not
    -- exists category_translations` further down would otherwise run too
    -- late — this block executes before it.)
    create table if not exists category_translations (
      category_id uuid not null references categories (id) on delete cascade,
      locale text not null,
      name text not null,
      status text not null default 'reviewed' check (status in ('machine', 'reviewed')),
      created_at timestamptz not null default now(),
      primary key (category_id, locale)
    );

    insert into category_translations (category_id, locale, name, status)
    select id, 'nl', name, 'reviewed' from categories
    on conflict (category_id, locale) do nothing;

    alter table categories drop constraint if exists categories_name_key;
    alter table categories drop column name;
  end if;
end $$;

create table if not exists category_translations (
  category_id uuid not null references categories (id) on delete cascade,
  locale text not null,
  name text not null,
  -- 'machine': auto-translated, not yet vetted by a human. 'reviewed':
  -- confirmed correct (every hand-authored Dutch category is 'reviewed'
  -- from the start — see the seed loop below).
  status text not null default 'machine' check (status in ('machine', 'reviewed')),
  created_at timestamptz not null default now(),
  primary key (category_id, locale)
);

-- A given name can only exist once per language (the old global-unique
-- `categories.name` constraint, now scoped per locale instead).
create unique index if not exists category_translations_locale_name_unique
  on category_translations (locale, lower(name));

-- Seeds the curated Dutch category vocabulary. Loops instead of a single
-- multi-row insert because each category needs its own `categories` row
-- created first — idempotent via the "does this Dutch name already exist"
-- check, since there's no single-statement ON CONFLICT target spanning two
-- tables.
do $$
declare
  cat_name text;
  new_category_id uuid;
begin
  foreach cat_name in array array[
    'Werk', 'Hobby', 'Gewoonte', 'Familie', 'Horeca', 'School',
    'Techniek', 'Interne diefstal', 'Vervalsing', 'Vals spoor',
    'Fraude', 'Beveiligingsfraude', 'Smokkel', 'Post', 'Buren',
    'Openbaar vervoer', 'Nutsvoorzieningen', 'Verjaardag', 'Dieren',
    'Communicatie', 'Astronomie', 'Bemanning', 'Voorraad',
    'Klassiek raadsel', 'Verzekeringsfraude', 'Moordwapen'
  ]
  loop
    if not exists (
      select 1 from category_translations
      where locale = 'nl' and lower(name) = lower(cat_name)
    ) then
      insert into categories default values returning id into new_category_id;
      insert into category_translations (category_id, locale, name, status)
      values (new_category_id, 'nl', cat_name, 'reviewed');
    end if;
  end loop;
end $$;

-- English names for the same curated categories, matched to their existing
-- category_id via the Dutch name above (not a second seed loop — every one
-- of these categories already exists by now, this only adds its English row).
insert into category_translations (category_id, locale, name, status)
select ct_nl.category_id, 'en', v.name_en, 'machine'
from (values
  ('Werk', 'Work'), ('Hobby', 'Hobby'), ('Gewoonte', 'Habit'),
  ('Familie', 'Family'), ('Horeca', 'Hospitality'), ('School', 'School'),
  ('Techniek', 'Technology'), ('Interne diefstal', 'Internal Theft'),
  ('Vervalsing', 'Forgery'), ('Vals spoor', 'False Trail'),
  ('Fraude', 'Fraud'), ('Beveiligingsfraude', 'Security Fraud'),
  ('Smokkel', 'Smuggling'), ('Post', 'Mail'), ('Buren', 'Neighbors'),
  ('Openbaar vervoer', 'Public Transport'), ('Nutsvoorzieningen', 'Utilities'),
  ('Verjaardag', 'Birthday'), ('Dieren', 'Animals'),
  ('Communicatie', 'Communication'), ('Astronomie', 'Astronomy'),
  ('Bemanning', 'Crew'), ('Voorraad', 'Supplies'),
  ('Klassiek raadsel', 'Classic Riddle'), ('Verzekeringsfraude', 'Insurance Fraud'),
  ('Moordwapen', 'Murder Weapon')
) as v(name_nl, name_en)
join category_translations ct_nl on ct_nl.locale = 'nl' and lower(ct_nl.name) = lower(v.name_nl)
on conflict (category_id, locale) do nothing;

-- Upgrade path: a database that still has the old free-text themes.name
-- column (and story_packs.theme text) gets both migrated to the curated +
-- translated shape below, then the old columns/trigger/function are
-- dropped. Safe to re-run — once `themes.name` is gone this whole block is
-- a no-op.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_name = 'themes' and column_name = 'name'
  ) then
    create table if not exists theme_translations (
      theme_id uuid not null references themes (id) on delete cascade,
      locale text not null,
      name text not null,
      status text not null default 'reviewed' check (status in ('machine', 'reviewed')),
      created_at timestamptz not null default now(),
      primary key (theme_id, locale)
    );

    insert into theme_translations (theme_id, locale, name, status)
    select id, 'nl', name, 'reviewed' from themes
    on conflict (theme_id, locale) do nothing;

    -- story_packs.theme (old free text) -> theme_id, matched by Dutch name.
    -- theme_id already exists at this point (added via `alter table ...
    -- add column if not exists` above), nullable and unset on every
    -- pre-existing row until this backfill runs.
    update story_packs sp
    set theme_id = tt.theme_id
    from theme_translations tt
    where sp.theme_id is null and tt.locale = 'nl' and lower(tt.name) = lower(sp.theme);

    drop trigger if exists normalize_pack_theme_trigger on story_packs;
    drop function if exists normalize_pack_theme();
    drop trigger if exists moderate_story_pack_theme on story_packs;
    drop function if exists enforce_pack_theme_moderation();

    drop index if exists themes_name_unique;
    alter table themes drop column name;
    alter table story_packs drop column theme;
  end if;
end $$;

-- Every pack has had a theme_id backfilled by the block above (upgrade) or
-- never had any rows yet to violate this (fresh install, story_packs is
-- still empty at this point in the script) — safe to enforce unconditionally.
alter table story_packs alter column theme_id set not null;

create table if not exists theme_translations (
  theme_id uuid not null references themes (id) on delete cascade,
  locale text not null,
  name text not null,
  -- 'machine': auto-translated, not yet vetted by a human. 'reviewed':
  -- confirmed correct (every curated theme below is 'reviewed' from the
  -- start — see the seed loop below).
  status text not null default 'machine' check (status in ('machine', 'reviewed')),
  created_at timestamptz not null default now(),
  primary key (theme_id, locale)
);

create unique index if not exists theme_translations_locale_name_unique
  on theme_translations (locale, lower(name));

-- Seeds the curated theme catalog (Dutch + English) — same pattern as the
-- categories seed loop above. Community pack creators pick from this fixed
-- list (see lib/supabase/themes.ts's listThemes and PackForm.tsx); unlike
-- before, they can no longer type an arbitrary new one — only an admin
-- (service-role key, via resolveThemeId) can add one.
do $$
declare
  theme_name text;
  new_theme_id uuid;
begin
  foreach theme_name in array array[
    'Klassiek', 'Crime', 'Sci-Fi', 'Absurd', 'Mysterie',
    'Horror', 'Fantasy', 'Spionage', 'Piraten', 'Western', 'Sprookje'
  ]
  loop
    if not exists (
      select 1 from theme_translations where locale = 'nl' and lower(name) = lower(theme_name)
    ) then
      insert into themes default values returning id into new_theme_id;
      insert into theme_translations (theme_id, locale, name, status)
      values (new_theme_id, 'nl', theme_name, 'reviewed');
    end if;
  end loop;
end $$;

-- English names for the same curated themes, matched to their existing
-- theme_id via the Dutch name above — same pattern as the categories'
-- English-translation insert.
insert into theme_translations (theme_id, locale, name, status)
select tt_nl.theme_id, 'en', v.name_en, 'reviewed'
from (values
  ('Klassiek', 'Classic'), ('Crime', 'Crime'), ('Sci-Fi', 'Sci-Fi'),
  ('Absurd', 'Absurd'), ('Mysterie', 'Mystery'),
  ('Horror', 'Horror'), ('Fantasy', 'Fantasy'), ('Spionage', 'Espionage'),
  ('Piraten', 'Pirates'), ('Western', 'Western'), ('Sprookje', 'Fairy Tale')
) as v(name_nl, name_en)
join theme_translations tt_nl on tt_nl.locale = 'nl' and lower(tt_nl.name) = lower(v.name_nl)
on conflict (theme_id, locale) do nothing;

-- === i18n: puzzles are locale-agnostic; their text lives in
-- puzzle_translations (one row per language, including Dutch — no language
-- is special-cased as "the base"). This mirrors the categories split above.
create table if not exists puzzles (
  id uuid primary key default gen_random_uuid(),
  pack_id uuid not null references story_packs (id) on delete cascade,
  category_id uuid references categories (id) on delete set null,
  difficulty text not null default 'medium' check (difficulty in ('easy', 'medium', 'hard')),
  created_at timestamptz not null default now()
);

-- Upgrade path for a database that already has puzzles with the old
-- free-text `category` column: add category_id, backfill it by matching
-- the old text against the categories table (via its Dutch translation, now
-- that categories.name has moved), then drop the old column. Safe to
-- re-run — once `category` is gone this whole block is a no-op.
alter table puzzles add column if not exists category_id uuid references categories (id) on delete set null;

-- Added here (not further down with the other community-authorship
-- columns) because get_published_puzzles below already selects both —
-- on a genuinely fresh database (not an existing one being migrated),
-- defining that function before these columns exist fails outright.
alter table puzzles add column if not exists created_by uuid references auth.users (id) on delete cascade;
alter table puzzles add column if not exists is_community boolean not null default false;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_name = 'puzzles' and column_name = 'category'
  ) then
    update puzzles p
    set category_id = ct.category_id
    from category_translations ct
    where p.category_id is null and ct.locale = 'nl' and p.category = ct.name;

    alter table puzzles drop column category;
  end if;
end $$;

-- Upgrade path: a database that still has puzzles.title/scenario/solution/
-- hint gets them backfilled into puzzle_translations as the Dutch row
-- (status 'reviewed' — this is existing, human-written content, not a
-- machine draft), then the columns are dropped. Safe to re-run — once
-- `title` is gone this is a no-op.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_name = 'puzzles' and column_name = 'title'
  ) then
    -- Table below doesn't exist yet on a pre-i18n database; create it first
    -- so the insert has somewhere to land (the `create table if not exists
    -- puzzle_translations` further down runs too late for this block).
    create table if not exists puzzle_translations (
      puzzle_id uuid not null references puzzles (id) on delete cascade,
      locale text not null,
      title text not null,
      scenario text not null,
      solution text not null,
      hint text,
      status text not null default 'reviewed' check (status in ('machine', 'reviewed')),
      created_at timestamptz not null default now(),
      primary key (puzzle_id, locale)
    );

    insert into puzzle_translations (puzzle_id, locale, title, scenario, solution, hint, status)
    select id, 'nl', title, scenario, solution, hint, 'reviewed' from puzzles
    on conflict (puzzle_id, locale) do nothing;

    alter table puzzles drop constraint if exists puzzles_pack_id_title_key;
    alter table puzzles drop column title;
    alter table puzzles drop column scenario;
    alter table puzzles drop column solution;
    alter table puzzles drop column hint;
  end if;
end $$;

create table if not exists puzzle_translations (
  puzzle_id uuid not null references puzzles (id) on delete cascade,
  locale text not null,
  title text not null,
  scenario text not null,
  solution text not null,
  hint text,
  -- 'machine': auto-translated, not yet vetted by a human. 'reviewed':
  -- confirmed correct (every hand-authored Dutch puzzle is 'reviewed' from
  -- the start — see the seed data and insertPuzzles/createCommunityPuzzle).
  status text not null default 'machine' check (status in ('machine', 'reviewed')),
  created_at timestamptz not null default now(),
  primary key (puzzle_id, locale)
);

-- Note: there's deliberately no DB-level "unique title per pack per
-- locale" constraint here (unlike the old `puzzles.unique(pack_id, title)`)
-- — enforcing that would need pack_id duplicated onto this table just for
-- the constraint. insertPuzzles instead checks for an existing (pack,
-- locale, title) combination in application code before inserting, the
-- same pattern resolveCategoryId already uses for categories.

-- The public-read surface for puzzle text: every column except `solution`.
-- puzzle_translations itself has no public select policy (see the RLS
-- section below) — `solution` must never be reachable via a direct table
-- read, only through get_room_puzzle/get_published_puzzle, which gate it
-- server-side. security_invoker = false (the default, spelled out here on
-- purpose) means this runs as the view owner, bypassing the base table's
-- RLS entirely rather than being bound by it — that's the whole point.
-- Defined here (immediately after the table, ahead of
-- get_published_puzzle_candidates/get_published_puzzle further down, both
-- of which read from this view) because a `language sql` function body is
-- validated against its referenced relations at CREATE FUNCTION time, so
-- this can't be defined later and referenced earlier in the file. Own
-- creators/admins keep full access (including solution) via the base
-- table's "creators write own"/"admins write" policies (`for all`, so they
-- already cover select) — this view is only the public/no-solution path.
create or replace view puzzle_translations_public
  with (security_invoker = false) as
  select pt.puzzle_id, pt.locale, pt.title, pt.scenario, pt.hint, pt.status, pt.created_at
  from puzzle_translations pt
  join puzzles p on p.id = pt.puzzle_id
  join story_packs sp on sp.id = p.pack_id
  where sp.is_published or p.created_by = auth.uid();

grant select on puzzle_translations_public to anon, authenticated;

-- Who's allowed to write puzzle content from the /admin dashboard. A real
-- (non-anonymous) Supabase Auth account, not the player-facing anonymous
-- sessions — deliberately has no insert/update/delete policy of its own,
-- so nobody can self-promote via the app; rows here are only ever added by
-- hand in Supabase Studio.
create table if not exists admins (
  id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Only puzzles from a published pack are eligible for gameplay. A function
-- (not a view) so it can take a locale — falls back to Dutch wherever the
-- requested locale has no translation yet, at the SQL level, so an
-- untranslated puzzle never simply disappears from the pool. No explicit
-- SECURITY DEFINER, so it runs as SECURITY INVOKER (the default) — bound
-- by the calling role's own RLS, same reasoning the old view's
-- `security_invoker = true` had.
-- Feeds getRandomPuzzle's client-side filter cascade (theme -> difficulty
-- -> vote quality -> unplayed, each falling back to the wider pool if
-- empty) without paying for every published puzzle's full text on every
-- single round start — this used to be get_published_puzzles, returning
-- title/scenario/solution/hint for every row just so the caller could
-- throw all but one of them away. Only the columns that cascade actually
-- filters on remain; once it has picked a winning id, the caller fetches
-- that one puzzle's real text via get_published_puzzle below.
-- Explicit drop first: Postgres refuses `create or replace` when a
-- function's return row shape changes column types (here: theme text ->
-- theme_id uuid), only when column names/count change.
-- Snippers mode (see the "Snippers mode" section near the end of this
-- file): each puzzle's solution cut into 6 numbered fragments per locale,
-- each with 3 answer options of which one is right. Entirely secret — no
-- select policy at all, so the only way in is through the security-definer
-- RPCs that hand a player their own fragments, the options without the
-- right answer, and a server-side check of a solve attempt. Defined here,
-- ahead of get_published_puzzle_candidates, because that (language sql)
-- function's body is validated against puzzle_has_fragments at create time.
create table if not exists puzzle_fragments (
  puzzle_id uuid not null references puzzles (id) on delete cascade,
  locale text not null,
  position int not null check (position between 1 and 6),
  text text not null,
  options text[] not null check (array_length(options, 1) = 3),
  correct_option int not null check (correct_option between 0 and 2),
  primary key (puzzle_id, locale, position)
);

alter table puzzle_fragments enable row level security;

-- Whether a puzzle can be played in Snippers mode at all. Security definer
-- because callers (get_published_puzzle_candidates runs as the invoker)
-- can't see puzzle_fragments themselves.
create or replace function puzzle_has_fragments(puzzle_id_input uuid) returns boolean
language sql stable security definer as $$
  select count(distinct position) = 6 from puzzle_fragments where puzzle_id = puzzle_id_input;
$$;

drop function if exists get_published_puzzle_candidates();
create or replace function get_published_puzzle_candidates()
returns table (
  id uuid, pack_id uuid, theme_id uuid, difficulty text, is_community boolean,
  has_fragments boolean
)
language sql stable
as $$
  -- exists, not a join, on purpose: a puzzle can have more than one
  -- translation row (nl + en), and a plain join would return it once per
  -- translation — silently doubling its odds of being the one picked.
  -- puzzle_translations_public, not the base table: this function runs as
  -- SECURITY INVOKER (see comment above), and puzzle_translations itself
  -- has no select policy anymore (see the puzzle-solution-exposure fix) —
  -- reading the base table here would make every EXISTS check fail for
  -- anyone but a puzzle's own creator, returning zero candidates. The view
  -- bypasses that (owner-privileged) while still respecting the same
  -- is_published gate this query already applies. theme_id, not the
  -- translated name: getRandomPuzzle only ever compares this against a
  -- room's pack_theme_filter (also ids), never displays it.
  select p.id, p.pack_id, sp.theme_id, p.difficulty, p.is_community,
    puzzle_has_fragments(p.id)
  from puzzles p
  join story_packs sp on sp.id = p.pack_id
  where sp.is_published = true
    and exists (select 1 from puzzle_translations_public pt where pt.puzzle_id = p.id);
$$;

-- The other half of get_published_puzzle_candidates above — full
-- translated text for exactly one puzzle, same locale-fallback shape the
-- old get_published_puzzles had per-row. Re-checks is_published (rather
-- than trusting the caller already filtered on it) in case the pack was
-- unpublished in the moment between the candidates fetch and this call.
-- Deliberately does NOT return solution: this powers getRandomPuzzle's
-- "pick a puzzle to start the round" call, which never needs it (only
-- puzzle.id is used) — get_room_puzzle is the one and only path that's
-- allowed to reveal a solution, and only to the narrator/after reveal.
-- Same drop-first reasoning as get_published_puzzle_candidates above.
drop function if exists get_published_puzzle(uuid, text);
create or replace function get_published_puzzle(puzzle_id_input uuid, locale_input text)
returns table (
  id uuid, pack_id uuid, title text, scenario text,
  category_id uuid, category text, difficulty text, hint text,
  created_at timestamptz, theme_id uuid, created_by uuid, is_community boolean,
  locale text
)
language sql stable
as $$
  select
    p.id, p.pack_id,
    coalesce(pt.title, pt_fallback.title) as title,
    coalesce(pt.scenario, pt_fallback.scenario) as scenario,
    p.category_id,
    coalesce(ct.name, ct_fallback.name) as category,
    p.difficulty,
    coalesce(pt.hint, pt_fallback.hint) as hint,
    p.created_at, sp.theme_id, p.created_by, p.is_community,
    case when pt.puzzle_id is not null then locale_input else 'nl' end as locale
  from puzzles p
  join story_packs sp on sp.id = p.pack_id
  left join categories c on c.id = p.category_id
  left join puzzle_translations_public pt on pt.puzzle_id = p.id and pt.locale = locale_input
  left join puzzle_translations_public pt_fallback on pt_fallback.puzzle_id = p.id and pt_fallback.locale = 'nl'
  left join category_translations ct on ct.category_id = c.id and ct.locale = locale_input
  left join category_translations ct_fallback on ct_fallback.category_id = c.id and ct_fallback.locale = 'nl'
  where sp.is_published = true
    and p.id = puzzle_id_input
    and coalesce(pt.title, pt_fallback.title) is not null;
$$;

create table if not exists questions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms (id) on delete cascade,
  puzzle_id uuid not null references puzzles (id),
  player_id uuid not null references players (id) on delete cascade,
  player_name text not null,
  text text not null,
  answer text check (answer in ('yes', 'no', 'irrelevant', 'custom')),
  answered_at timestamptz,
  custom_response text,
  is_best_question boolean not null default false,
  round int not null default 0,
  created_at timestamptz not null default now()
);

-- getQuestionsInRoom/clearBestQuestion both filter on room_id, the former
-- also ordering by created_at — one index covers the filter and (for the
-- common no-extra-filter case) the sort too, same reasoning as
-- players_room_id_user_id_idx above. Same pattern repeats below for every
-- other room-scoped table a client fetches "everything in this room" from.
create index if not exists questions_room_id_created_at_idx on questions (room_id, created_at);

-- Coins mode: the narrator's "already known" — a "yes" that does NOT hand
-- the asker's coin back, so re-asking something the group already knows
-- can't be farmed for free questions. Only the narrator can update
-- questions (see "narrator answers questions"), so only they can set it.
alter table questions add column if not exists refund_blocked boolean not null default false;

-- Snippers mode: a question goes to one specific player (who answers it
-- from their own fragments), may be answered "not in my fragments", and
-- expires back to the asker if the target never answers. lie_confirmed is
-- set once a majority flagged the answer as a lie after the reveal.
alter table questions add column if not exists target_player_id uuid references players (id) on delete cascade;
alter table questions add column if not exists lie_confirmed boolean not null default false;
create index if not exists questions_target_player_id_idx on questions (target_player_id)
  where target_player_id is not null;

-- Snippers chaos card "Fluistervraag": a whispered question (and its
-- answer) is hidden from everyone but asker and target until the round is
-- revealed — the log shows just "Sanne → Daan: 🔒" (from
-- snipper_card_plays). Set on insert only; the guard below keeps it.
alter table questions add column if not exists is_whisper boolean not null default false;

-- Whether a whispered question of `round_input` may be read by everyone:
-- once that round is revealed, or once the room has moved past it.
-- Security definer so the questions policy doesn't depend on rooms' RLS.
create or replace function snippers_whisper_public(room_id_input uuid, round_input int)
returns boolean
language sql stable security definer as $$
  select exists (
    select 1 from rooms
    where id = room_id_input
      and (round > round_input or status in ('revealed', 'finished'))
  );
$$;
alter table questions drop constraint if exists questions_answer_check;
alter table questions add constraint questions_answer_check
  check (answer in ('yes', 'no', 'irrelevant', 'custom', 'not_mine', 'expired'));

-- "narrator answers questions" below has no `with check`, so it defaults
-- to reusing `using` — restricting *who* (the narrator) but not *which*
-- columns, letting a narrator rewrite text/player_id/player_name on
-- someone else's question via a raw update. Unconditional (no legitimate
-- flow ever changes these columns, see lib/supabase/questions.ts): unlike
-- the players/rooms guards, this needs no set_config bypass flag.
create or replace function guard_question_privileged_columns()
returns trigger
language plpgsql
security definer
as $$
begin
  new.room_id := old.room_id;
  new.puzzle_id := old.puzzle_id;
  new.player_id := old.player_id;
  new.player_name := old.player_name;
  new.text := old.text;
  new.round := old.round;
  new.created_at := old.created_at;
  new.target_player_id := old.target_player_id;
  new.is_whisper := old.is_whisper;
  -- Only flag_snippers_lie may confirm a lie (it sets this flag first).
  if current_setting('app.question_privileged_update', true) is distinct from 'on' then
    new.lie_confirmed := old.lie_confirmed;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_question_privileged_columns on questions;
create trigger guard_question_privileged_columns
  before update on questions
  for each row execute function guard_question_privileged_columns();

create table if not exists guesses (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms (id) on delete cascade,
  puzzle_id uuid not null references puzzles (id),
  player_id uuid not null references players (id) on delete cascade,
  player_name text not null,
  text text not null,
  status text not null default 'pending' check (status in ('pending', 'correct', 'incorrect')),
  created_at timestamptz not null default now()
);

create index if not exists guesses_room_id_created_at_idx on guesses (room_id, created_at);

-- Same reasoning/shape as guard_question_privileged_columns: "narrator
-- reviews guesses" checks role, not columns — lib/supabase/guesses.ts's
-- reviewGuess only ever changes `status`.
create or replace function guard_guess_privileged_columns()
returns trigger
language plpgsql
security definer
as $$
begin
  new.room_id := old.room_id;
  new.puzzle_id := old.puzzle_id;
  new.player_id := old.player_id;
  new.player_name := old.player_name;
  new.text := old.text;
  new.created_at := old.created_at;
  return new;
end;
$$;

drop trigger if exists guard_guess_privileged_columns on guesses;
create trigger guard_guess_privileged_columns
  before update on guesses
  for each row execute function guard_guess_privileged_columns();

-- Narrator-authored hints — purely at the Verteller's own initiative, no
-- automatic/timer-driven hint exists anymore. One row per hint given (a
-- narrator may send several over a round); scoped to the specific puzzle
-- like questions/guesses, so it naturally clears when the round changes.
create table if not exists hints (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms (id) on delete cascade,
  puzzle_id uuid not null references puzzles (id),
  player_id uuid not null references players (id) on delete cascade,
  player_name text not null,
  text text not null,
  round int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists hints_room_id_created_at_idx on hints (room_id, created_at);

-- Free-form discussion between players, separate from the structured
-- vragen-thread to the Verteller. Room-wide (not scoped per puzzle/round).
create table if not exists chat_messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms (id) on delete cascade,
  player_id uuid not null references players (id) on delete cascade,
  player_name text not null,
  text text not null,
  created_at timestamptz not null default now()
);

create index if not exists chat_messages_room_id_created_at_idx on chat_messages (room_id, created_at);

-- Fast reactions on a chat message — any emoji the sender's own
-- keyboard/picker gives them (like WhatsApp), not a fixed set. The app
-- layer (lib/game/emoji.ts) already rejects anything that isn't a single
-- emoji cluster before it gets here; this check is just a generous length
-- backstop against that being bypassed (e.g. a direct API call), long
-- enough for even multi-codepoint ZWJ sequences (family emoji etc.). One
-- row per player+message+emoji; toggling a reaction off is a delete, not a
-- status flip, so counts stay a simple `count(*)`.
create table if not exists chat_message_reactions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms (id) on delete cascade,
  message_id uuid not null references chat_messages (id) on delete cascade,
  player_id uuid not null references players (id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  unique (message_id, player_id, emoji)
);

-- getChatReactionsInRoom fetches all of a room's reactions unfiltered
-- (no ordering) to reconcile against locally-held messages — no existing
-- unique constraint here has room_id as its leading column.
create index if not exists chat_message_reactions_room_id_idx on chat_message_reactions (room_id);

-- One row per concluded round — the "zaken-archief" shown live in-game and
-- summarized in the end-of-session recap. Denormalized (puzzle_title,
-- solver_name, narrator_name as plain text) like questions/guesses already
-- are, so the log stays readable even if a puzzle or player is later gone.
-- puzzle_title is captured in whatever language the round was actually
-- played in — it deliberately does NOT follow later puzzle translations,
-- since this is a historical record of what happened, not a live view.
create table if not exists case_log (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms (id) on delete cascade,
  round int not null,
  puzzle_title text not null,
  difficulty text not null check (difficulty in ('easy', 'medium', 'hard')),
  outcome text not null check (outcome in ('solved', 'unsolved')),
  solver_name text,
  narrator_name text,
  questions_asked int not null default 0,
  created_at timestamptz not null default now(),
  unique (room_id, round)
);

-- Nullable, populated by the client alongside solver_name/narrator_name
-- (which stay purely for display) — lets the case_log_stats trigger below
-- attribute rounds_solved/rounds_narrated to a real account instead of a
-- free-text name that could collide or belong to nobody in particular.
-- Rows logged before this column existed simply stay null and are never
-- counted, same "stats start from now" precedent as the players.user_id
-- migration further up this file.
alter table case_log add column if not exists solver_user_id uuid references auth.users (id) on delete set null;
alter table case_log add column if not exists narrator_user_id uuid references auth.users (id) on delete set null;

-- Saboteur mode: one hidden rader per round secretly knows the solution and
-- tries to mislead the others while still looking like a normal player.
-- `saboteur_id` can NOT live on `rooms` or `players` — both of those tables
-- are publicly readable (see "public read rooms"/"public read players"
-- below), so any column added there would be visible to every player,
-- defeating the entire point. This table exists specifically so RLS can
-- restrict a single row (not a single column — Postgres RLS has no notion
-- of "hide this column") to only the saboteur themselves, until the round's
-- accusation vote closes and `revealed` flips to true.
create table if not exists round_secrets (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms (id) on delete cascade,
  round int not null,
  saboteur_id uuid not null references players (id) on delete cascade,
  revealed boolean not null default false,
  created_at timestamptz not null default now(),
  unique (room_id, round)
);

-- One vote per player per round for "who do you think the saboteur is?" —
-- cast during the post-reveal accusation window. Hidden the same way as
-- round_secrets (own vote only) until that round's secret is revealed, so
-- votes can't influence each other while the window is still open. A
-- player may change their mind before the window closes (upsert on the
-- unique constraint), so this is a currently-held vote, not a vote log.
create table if not exists round_accusations (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms (id) on delete cascade,
  round int not null,
  voter_id uuid not null references players (id) on delete cascade,
  target_id uuid not null references players (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (room_id, round, voter_id)
);

-- Prikbord (corkboard): one shared, drag-anywhere board per room. board_items
-- holds both free-text sticky notes and pinned questions (kind
-- discriminator); position is fractional (0..1) so the board looks the same
-- regardless of each viewer's screen size. board_connections draws
-- detective-wall threads between any two items.
create table if not exists board_items (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms (id) on delete cascade,
  kind text not null check (kind in ('note', 'question')),
  text text,
  color text not null default 'yellow' check (color in ('yellow', 'pink', 'blue', 'green')),
  question_id uuid references questions (id) on delete cascade,
  x double precision not null default 0.5 check (x >= 0 and x <= 1),
  y double precision not null default 0.5 check (y >= 0 and y <= 1),
  created_by uuid not null references players (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint board_items_kind_shape check (
    (kind = 'note' and text is not null and question_id is null)
    or (kind = 'question' and text is null and question_id is not null)
  )
);

-- A given question can only be pinned to the board once per room.
create unique index if not exists board_items_unique_question
  on board_items (room_id, question_id)
  where question_id is not null;

-- "members move board items" below deliberately lets any room member edit
-- any item's position/text/color (the board is fully collaborative by
-- design) — but that same breadth let a member reassign created_by to
-- themselves on someone else's note, which then blocks the true creator
-- from deleting it under "creator or host deletes board items". Guards
-- only the identity/shape columns; position/text/color stay freely
-- editable by any member.
create or replace function guard_board_item_privileged_columns()
returns trigger
language plpgsql
security definer
as $$
begin
  new.room_id := old.room_id;
  new.kind := old.kind;
  new.question_id := old.question_id;
  new.created_by := old.created_by;
  return new;
end;
$$;

drop trigger if exists guard_board_item_privileged_columns on board_items;
create trigger guard_board_item_privileged_columns
  before update on board_items
  for each row execute function guard_board_item_privileged_columns();

-- The unique index above is partial (question_id is not null only), so it
-- can't serve getBoardItems' "every item in this room" fetch (which
-- includes plain notes, question_id null) or clear_board_on_new_round's
-- delete — both need a full, unfiltered index on room_id.
create index if not exists board_items_room_id_created_at_idx on board_items (room_id, created_at);

create table if not exists board_connections (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms (id) on delete cascade,
  from_item_id uuid not null references board_items (id) on delete cascade,
  to_item_id uuid not null references board_items (id) on delete cascade,
  created_by uuid not null references players (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint board_connections_distinct_items check (from_item_id <> to_item_id),
  unique (room_id, from_item_id, to_item_id)
);

-- The corkboard is scoped to the current mystery, not the whole session —
-- wiping it whenever a new round starts (current_puzzle_id changes) means
-- pinned questions never go stale (they'd otherwise reference a previous
-- round's question, which lib/game/useGameState.ts's per-round reload no
-- longer keeps around) and players always start each case with a clean
-- board. security definer so this fires regardless of whether the host or
-- narrator is the one advancing the round; board_connections cascades away
-- automatically via its `on delete cascade` to board_items.
create or replace function clear_board_on_new_round()
returns trigger
language plpgsql
security definer
as $$
begin
  if new.current_puzzle_id is distinct from old.current_puzzle_id then
    delete from board_items where room_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists clear_board_on_new_round on rooms;
create trigger clear_board_on_new_round
  after update on rooms
  for each row execute function clear_board_on_new_round();

-- Same trigger condition as clear_board_on_new_round — a new puzzle is the
-- right moment to promote any mid-round joiners to full players, since
-- everyone starts that puzzle on equal footing. Covers both "Volgende
-- zaak" and "Sla deze zaak over" (both change current_puzzle_id) with no
-- special-casing needed at either call site.
create or replace function promote_spectators_on_new_round()
returns trigger
language plpgsql
security definer
as $$
begin
  if new.current_puzzle_id is distinct from old.current_puzzle_id then
    perform set_config('app.player_privileged_update', 'on', true);
    update players set is_spectator = false
    where room_id = new.id and is_spectator = true;
  end if;
  return new;
end;
$$;

drop trigger if exists promote_spectators_on_new_round on rooms;
create trigger promote_spectators_on_new_round
  after update on rooms
  for each row execute function promote_spectators_on_new_round();

-- Stamps the moment a round is revealed so every client can compute the
-- same "volgende ronde begint over..." countdown from one shared timestamp
-- instead of racing independent local timers. Cleared when a new round
-- starts so it never lingers into the next reveal. BEFORE UPDATE (not
-- AFTER) so it can rewrite NEW before the row is actually written.
create or replace function set_revealed_at()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'revealed' and old.status is distinct from 'revealed' then
    new.revealed_at = now();
  elsif new.status = 'playing' and old.status is distinct from 'playing' then
    new.revealed_at = null;
  end if;
  return new;
end;
$$;

drop trigger if exists set_revealed_at on rooms;
create trigger set_revealed_at
  before update on rooms
  for each row execute function set_revealed_at();

-- "host or narrator update rooms" below only checks *who* (host or
-- narrator), not *which columns* — without this, a narrator could PATCH
-- their own room's host_id directly, self-promoting to host and bypassing
-- set_host's "only the current host may transfer" check entirely. Same
-- guard-trigger shape as guard_player_privileged_columns: reverts
-- host_id/narrator_id to OLD unless the legitimate RPCs (set_host,
-- set_narrator, claim_host, claim_narrator) flagged this update themselves.
create or replace function guard_room_privileged_columns()
returns trigger
language plpgsql
security definer
as $$
begin
  if current_setting('app.room_role_update', true) = 'on' then
    return new;
  end if;

  new.host_id := old.host_id;
  new.narrator_id := old.narrator_id;
  return new;
end;
$$;

drop trigger if exists guard_room_privileged_columns on rooms;
create trigger guard_room_privileged_columns
  before update on rooms
  for each row execute function guard_room_privileged_columns();

-- === Authorization helpers ==================================================
-- security definer + stable: usable inside RLS policies without triggering
-- RLS recursion (a policy that queries its own table via a normal function
-- call would otherwise re-trigger RLS and potentially loop/deny itself).

-- p.room_id = target_room_id is load-bearing, not redundant with r.id =
-- target_room_id: without it, a player who holds the host/narrator seat in
-- some OTHER room (rooms.host_id/narrator_id has no FK to players, so
-- nothing stops it pointing at a foreign-room player row) would pass this
-- check for target_room_id too, since only p.user_id was ever verified.
create or replace function is_room_host(target_room_id uuid) returns boolean
language sql stable security definer as $$
  select exists (
    select 1 from rooms r join players p on p.id = r.host_id
    where r.id = target_room_id and p.room_id = target_room_id and p.user_id = auth.uid()
  );
$$;

create or replace function is_room_narrator(target_room_id uuid) returns boolean
language sql stable security definer as $$
  select exists (
    select 1 from rooms r join players p on p.id = r.narrator_id
    where r.id = target_room_id and p.room_id = target_room_id and p.user_id = auth.uid()
  );
$$;

-- Used by set_host/claim_host/set_narrator/claim_narrator to verify a
-- target player id actually belongs to the room being acted on, before
-- writing rooms.host_id/narrator_id (which has no FK to players).
create or replace function player_belongs_to_room(target_player_id uuid, target_room_id uuid) returns boolean
language sql stable security definer as $$
  select exists (
    select 1 from players where id = target_player_id and room_id = target_room_id
  );
$$;

-- Same idea as player_belongs_to_room, keyed on a user id instead of a
-- player id — used by case_log's insert check, since solver_user_id/
-- narrator_user_id there reference auth.users, not players.
create or replace function user_belongs_to_room(target_user_id uuid, target_room_id uuid) returns boolean
language sql stable security definer as $$
  select exists (
    select 1 from players where user_id = target_user_id and room_id = target_room_id
  );
$$;

create or replace function is_room_member(target_room_id uuid) returns boolean
language sql stable security definer as $$
  select exists (
    select 1 from players where room_id = target_room_id and user_id = auth.uid()
  );
$$;

create or replace function is_own_player(target_player_id uuid) returns boolean
language sql stable security definer as $$
  select exists (
    select 1 from players where id = target_player_id and user_id = auth.uid()
  );
$$;

-- Long-term stats (see player_stats below) only ever accrue for players who
-- upgraded their anonymous session to a real account (linked an email) —
-- an anonymous score is exactly as unverifiable/gameable as any other
-- outcome in this narrator-trusts-the-group game, so there's no honest way
-- to call it "long-term" without at least that minimal commitment.
-- Defaults to true (don't count) if the user can't be found at all.
create or replace function is_anonymous_user(target_user_id uuid) returns boolean
language sql stable security definer as $$
  select coalesce(
    (select is_anonymous from auth.users where id = target_user_id),
    true
  );
$$;

-- === RPCs for actions that touch someone else's row =========================
-- A "you can only update yourself" policy can't allow narrator/host
-- assignment or scoring (those inherently change another player's row), so
-- those go through security-definer functions that check authority
-- themselves instead — same pattern the score function already used.

create or replace function increment_player_score(
  player_id_input uuid, amount_input int, room_id_input uuid
)
returns void
language plpgsql
security definer
as $$
declare
  target_user_id uuid;
begin
  if not (is_room_narrator(room_id_input) or is_room_host(room_id_input)) then
    raise exception 'Not authorized to change scores in this room';
  end if;

  perform set_config('app.player_privileged_update', 'on', true);
  update players set score = greatest(0, score + amount_input)
  where id = player_id_input and room_id = room_id_input
  returning user_id into target_user_id;

  -- Every score change in the game already funnels through this one
  -- function, so it's the single cheapest place to also keep a lifetime
  -- total — no separate call site needed anywhere else. See player_stats
  -- below and is_anonymous_user above for why this only applies to
  -- upgraded accounts.
  if target_user_id is not null and not is_anonymous_user(target_user_id) then
    insert into player_stats (user_id, lifetime_score)
    values (target_user_id, amount_input)
    on conflict (user_id) do update
      set lifetime_score = player_stats.lifetime_score + excluded.lifetime_score,
          updated_at = now();
  end if;
end;
$$;

create or replace function set_narrator(room_id_input uuid, player_id_input uuid)
returns void
language plpgsql
security definer
as $$
begin
  if not is_room_host(room_id_input) then
    raise exception 'Only the host can assign the Verteller';
  end if;
  if not player_belongs_to_room(player_id_input, room_id_input) then
    raise exception 'Target player not in this room';
  end if;

  perform set_config('app.player_privileged_update', 'on', true);
  update players set is_narrator = false where room_id = room_id_input;
  update players set is_narrator = true where id = player_id_input and room_id = room_id_input;
  perform set_config('app.room_role_update', 'on', true);
  update rooms set narrator_id = player_id_input where id = room_id_input;
end;
$$;

create or replace function set_host(room_id_input uuid, player_id_input uuid)
returns void
language plpgsql
security definer
as $$
begin
  if not is_room_host(room_id_input) then
    raise exception 'Only the current host can transfer host';
  end if;
  if not player_belongs_to_room(player_id_input, room_id_input) then
    raise exception 'Target player not in this room';
  end if;

  perform set_config('app.player_privileged_update', 'on', true);
  update players set is_host = false where room_id = room_id_input;
  update players set is_host = true where id = player_id_input and room_id = room_id_input;
  perform set_config('app.room_role_update', 'on', true);
  update rooms set host_id = player_id_input where id = room_id_input;
end;
$$;

-- Unlike set_host, deliberately does NOT require the caller to already be
-- host — this exists specifically for when the current host has
-- disconnected, so by definition no client can authenticate as them
-- anymore. Presence (who's actually connected) only lives in the realtime
-- layer, not the database, so this can't verify server-side that the old
-- host is really gone — it trusts the caller the same way the rest of this
-- anonymous-session app already does. Self-claim only (not "assign anyone"),
-- and the client only ever surfaces this to the one deterministic successor
-- (see lib/game/membership.ts: pickNextHost) rather than every player.
create or replace function claim_host(room_id_input uuid, claiming_player_id uuid)
returns void
language plpgsql
security definer
as $$
begin
  if not is_room_member(room_id_input) then
    raise exception 'Not a member of this room';
  end if;
  if not is_own_player(claiming_player_id) then
    raise exception 'Can only claim host for yourself';
  end if;
  if not player_belongs_to_room(claiming_player_id, room_id_input) then
    raise exception 'Target player not in this room';
  end if;

  perform set_config('app.player_privileged_update', 'on', true);
  update players set is_host = false where room_id = room_id_input;
  update players set is_host = true where id = claiming_player_id and room_id = room_id_input;
  perform set_config('app.room_role_update', 'on', true);
  update rooms set host_id = claiming_player_id where id = room_id_input;
end;
$$;

-- For automatic offline-takeover only (see lib/game/membership.ts:
-- pickRandomOnlineCandidate, called from GamePlayClient after the Verteller
-- has been offline past a timeout, by the current host's own client). Host-
-- only, same trust model as set_narrator: since increment_player_score
-- authorizes on "is currently narrator or host", letting any member
-- reassign the role to anyone (including themselves) used to be a
-- score-manipulation path (claim narrator, award yourself points, hand it
-- back) — restricting the caller to the host closes that without needing
-- server-side presence tracking. If the host is also offline, claim_host
-- (unchanged, self-claim, no timeout) lets the deterministic successor
-- become host first; their client then completes the narrator takeover.
create or replace function claim_narrator(room_id_input uuid, new_narrator_id uuid)
returns void
language plpgsql
security definer
as $$
begin
  if not is_room_host(room_id_input) then
    raise exception 'Only the host can reassign the Verteller';
  end if;
  if not exists (
    select 1 from players
    where id = new_narrator_id and room_id = room_id_input and not is_spectator
  ) then
    raise exception 'Target player not in this room';
  end if;

  perform set_config('app.player_privileged_update', 'on', true);
  update players set is_narrator = false where room_id = room_id_input;
  update players set is_narrator = true where id = new_narrator_id and room_id = room_id_input;
  perform set_config('app.room_role_update', 'on', true);
  update rooms set narrator_id = new_narrator_id where id = room_id_input;
end;
$$;

-- No cross-device player-identity recovery on purpose: rooms/players are
-- both publicly readable (see "public read rooms"/"public read players"),
-- so a room_id + player name is never a real secret — anyone could look
-- both up without ever having joined and take over an active player's seat.
-- Same model most similar apps use (Kahoot, Jackbox Games, Skribbl.io):
-- lose your session, rejoin as a new player. Anyone who wants real
-- cross-device continuity already has it via the optional real account
-- (lib/supabase/accountAuth.ts) — same auth.uid(), no reclaim needed.
-- (Used to be a reclaim_player() RPC here; removed rather than patched.)

-- Closes a round's saboteur-mode accusation vote: tallies every cast vote,
-- awards each voter a small personal bonus/penalty for guessing right or
-- wrong, awards the saboteur their outcome-based bonus (bigger if the
-- puzzle went unsolved, wiped out if both solved and correctly accused),
-- and finally flips `revealed` so round_secrets/round_accusations become
-- readable to everyone. Runs as security definer specifically because it
-- needs to read round_secrets/round_accusations rows nobody but their own
-- owner could normally see — that's the whole point of doing this
-- server-side instead of the host client reading-then-writing in two steps.
-- Safe to call more than once, and safe to call concurrently (e.g. two
-- host tabs both crossing the vote deadline at once): the reveal flip
-- below happens in the same statement as the `not revealed` read via
-- `update ... returning`, so only one caller can ever see a non-null
-- saboteur — every other concurrent or later call is a no-op instead of
-- double-awarding every voter and the saboteur.
create or replace function close_accusation_vote(room_id_input uuid, round_input int)
returns void
language plpgsql
security definer
as $$
declare
  saboteur uuid;
  was_solved boolean;
  accused uuid;
  voter record;
begin
  if not is_room_host(room_id_input) then
    raise exception 'Only the host can close the accusation vote';
  end if;

  update round_secrets set revealed = true
  where room_id = room_id_input and round = round_input and not revealed
  returning saboteur_id into saboteur;

  if saboteur is null then
    return;
  end if;

  select exists (
    select 1 from case_log
    where room_id = room_id_input and round = round_input and outcome = 'solved'
  ) into was_solved;

  -- The accused player is whoever has strictly the most votes; a tie for
  -- first place (including "nobody voted") means nobody was identified.
  with tally as (
    select target_id, count(*) as votes
    from round_accusations
    where room_id = room_id_input and round = round_input
    group by target_id
  ),
  ranked as (
    select target_id, votes, rank() over (order by votes desc) as position
    from tally
  )
  select target_id into accused
  from ranked
  where position = 1 and (select count(*) from ranked where position = 1) = 1;

  for voter in
    select voter_id, target_id from round_accusations
    where room_id = room_id_input and round = round_input
  loop
    if voter.target_id = saboteur then
      perform increment_player_score(voter.voter_id, 30, room_id_input);
    else
      perform increment_player_score(voter.voter_id, -20, room_id_input);
    end if;
  end loop;

  if accused = saboteur then
    perform increment_player_score(saboteur, case when was_solved then 0 else 75 end, room_id_input);
  else
    perform increment_player_score(saboteur, case when was_solved then 40 else 150 end, room_id_input);
  end if;
end;
$$;

-- Returns the room's current puzzle with the solution nulled out unless the
-- caller is the Verteller or the round has already been revealed — the
-- first time "Verteller ziet de oplossing, anderen niet" is enforced by the
-- server instead of the client just choosing not to render it.
-- locale_input picks which translation to read; falls back to Dutch at the
-- SQL level wherever the requested locale has no row yet, same as
-- get_published_puzzles above.
create or replace function get_room_puzzle(room_id_input uuid, locale_input text default 'nl')
returns table (
  id uuid, pack_id uuid, title text, scenario text, solution text,
  category text, difficulty text, hint text, created_at timestamptz,
  locale text
)
language plpgsql
security definer
as $$
declare
  can_see_solution boolean;
begin
  -- 'finished' too: that's the last round's reveal (see GamePlayClient),
  -- and a page loaded after it would otherwise never get the solution.
  select is_room_narrator(room_id_input) or exists (
    select 1 from rooms where rooms.id = room_id_input and status in ('revealed', 'finished')
  ) into can_see_solution;

  return query
  select
    p.id, p.pack_id,
    coalesce(pt.title, pt_fallback.title),
    coalesce(pt.scenario, pt_fallback.scenario),
    case when can_see_solution then coalesce(pt.solution, pt_fallback.solution) else null end,
    coalesce(ct.name, ct_fallback.name),
    p.difficulty,
    coalesce(pt.hint, pt_fallback.hint),
    p.created_at,
    case when pt.puzzle_id is not null then locale_input else 'nl' end
  from puzzles p
  left join categories c on c.id = p.category_id
  left join puzzle_translations pt on pt.puzzle_id = p.id and pt.locale = locale_input
  left join puzzle_translations pt_fallback on pt_fallback.puzzle_id = p.id and pt_fallback.locale = 'nl'
  left join category_translations ct on ct.category_id = c.id and ct.locale = locale_input
  left join category_translations ct_fallback on ct_fallback.category_id = c.id and ct_fallback.locale = 'nl'
  join rooms r on r.current_puzzle_id = p.id
  where r.id = room_id_input;
end;
$$;

-- === Rate limiting ==========================================================
-- One generic BEFORE INSERT trigger function reused across every
-- spam-prone table: counts how many rows the same group_column value (a
-- player or user) has inserted within window_seconds, and rejects the
-- insert once max_count is hit. Runs with the caller's own RLS-scoped
-- view (no security definer needed) since every table involved already
-- lets a player see at least their own rows.
create or replace function enforce_rate_limit()
returns trigger
language plpgsql
as $$
declare
  max_count int := TG_ARGV[0]::int;
  window_seconds int := TG_ARGV[1]::int;
  group_column text := TG_ARGV[2];
  time_column text := TG_ARGV[3];
  err_message text := coalesce(nullif(TG_ARGV[4], ''), 'Rustig aan — probeer het over een paar tellen opnieuw.');
  current_count int;
begin
  execute format(
    'select count(*) from %I where %I::text = $1 and %I > now() - make_interval(secs => $2)',
    TG_TABLE_NAME, group_column, time_column
  )
  into current_count
  using (to_jsonb(NEW) ->> group_column), window_seconds;

  if current_count >= max_count then
    raise exception '%', err_message;
  end if;

  return NEW;
end;
$$;

drop trigger if exists rate_limit_hints on hints;
create trigger rate_limit_hints
  before insert on hints
  for each row execute function enforce_rate_limit(
    5, 60, 'player_id', 'created_at',
    'Rustig aan met hints geven — probeer over een minuutje opnieuw.'
  );

drop trigger if exists rate_limit_chat_messages on chat_messages;
create trigger rate_limit_chat_messages
  before insert on chat_messages
  for each row execute function enforce_rate_limit(
    8, 10, 'player_id', 'created_at',
    'Even rustig met chatten — probeer over een paar tellen opnieuw.'
  );

drop trigger if exists rate_limit_chat_message_reactions on chat_message_reactions;
create trigger rate_limit_chat_message_reactions
  before insert on chat_message_reactions
  for each row execute function enforce_rate_limit(
    30, 10, 'player_id', 'created_at',
    'Even rustig met reageren — probeer over een paar tellen opnieuw.'
  );

drop trigger if exists rate_limit_questions on questions;
create trigger rate_limit_questions
  before insert on questions
  for each row execute function enforce_rate_limit(
    5, 10, 'player_id', 'created_at',
    'Te veel vragen achter elkaar — wacht heel even.'
  );

drop trigger if exists rate_limit_guesses on guesses;
create trigger rate_limit_guesses
  before insert on guesses
  for each row execute function enforce_rate_limit(
    5, 30, 'player_id', 'created_at',
    'Te veel pogingen achter elkaar — wacht even voor je nog een keer gokt.'
  );

-- Covers both room creation (the host's own player row) and joining, since
-- there's no separate "create room" write to hang a limit on — a room row
-- with no host player can't exist for long anyway.
drop trigger if exists rate_limit_players on players;
create trigger rate_limit_players
  before insert on players
  for each row execute function enforce_rate_limit(
    10, 600, 'user_id', 'joined_at',
    'Te veel kamers/pogingen in korte tijd — probeer het over een paar minuten opnieuw.'
  );

drop trigger if exists rate_limit_board_items on board_items;
create trigger rate_limit_board_items
  before insert on board_items
  for each row execute function enforce_rate_limit(
    20, 30, 'created_by', 'created_at',
    'Even rustig met het prikbord — probeer over een paar tellen opnieuw.'
  );

drop trigger if exists rate_limit_board_connections on board_connections;
create trigger rate_limit_board_connections
  before insert on board_connections
  for each row execute function enforce_rate_limit(
    20, 30, 'created_by', 'created_at',
    'Even rustig met de draadjes — probeer over een paar tellen opnieuw.'
  );

-- === Chat moderation ========================================================
-- A blunt substring filter, not a smart one — catches the obvious stuff,
-- won't catch spaced-out or leetspeak variants. That's an acceptable first
-- line of defense given host-kick already exists as a backstop for anything
-- it misses. RLS-locked with no policies (nobody can read/write it directly
-- through the anon key); the trigger below is security definer so it can
-- still check against it. Extend the list any time via the SQL editor:
--   insert into banned_words (word) values ('woord');
create table if not exists banned_words (
  word text primary key
);
alter table banned_words enable row level security;

insert into banned_words (word) values
  ('kanker'), ('kut'), ('klote'), ('lul'), ('hoer'),
  ('fuck'), ('shit'), ('bitch'), ('asshole')
on conflict (word) do nothing;

create or replace function enforce_chat_moderation()
returns trigger
language plpgsql
security definer
as $$
declare
  hit text;
begin
  select word into hit
  from banned_words
  where NEW.text ilike '%' || word || '%'
  limit 1;

  if hit is not null then
    raise exception 'Dat bericht bevat taal die hier niet is toegestaan.';
  end if;

  return NEW;
end;
$$;

drop trigger if exists moderate_chat_messages on chat_messages;
create trigger moderate_chat_messages
  before insert on chat_messages
  for each row execute function enforce_chat_moderation();

drop trigger if exists moderate_hints on hints;
create trigger moderate_hints
  before insert on hints
  for each row execute function enforce_chat_moderation();

drop trigger if exists moderate_board_items on board_items;
create trigger moderate_board_items
  before insert on board_items
  for each row execute function enforce_chat_moderation();

-- questions.text/guesses.text were never wired to this filter — both are
-- broadcast to the whole room the same way chat is (guesses.text is also
-- shown on the board via board_items), so the same banned-words check
-- applies to them.
drop trigger if exists moderate_questions on questions;
create trigger moderate_questions
  before insert on questions
  for each row execute function enforce_chat_moderation();

drop trigger if exists moderate_guesses on guesses;
create trigger moderate_guesses
  before insert on guesses
  for each row execute function enforce_chat_moderation();

-- === Coins mode =============================================================
-- Every rule below mirrors lib/game/coins.ts (COINS_START 4, COINS_MAX 6, one
-- coin per 90 seconds below the cap). The client only *displays* balances;
-- these triggers are the only thing that changes them, so a raw REST call
-- can't skip paying (guard_player_privileged_columns reverts any direct
-- write to coins/coins_refilled_at).

-- Applies the refill a balance has earned since coins_refilled_at, writes it
-- back, and returns the settled balance — called right before every coin
-- write so each one starts from an up-to-date number. Locks the row so two
-- concurrent questions from the same player can't both spend the last coin.
-- Not meant to be called by clients (harmless if they do: it only ever
-- grants what the clock already owes).
create or replace function settle_player_coins(player_id_input uuid)
returns int
language plpgsql
security definer
as $$
declare
  current_coins int;
  refilled_at timestamptz;
  gained int;
  new_coins int;
  new_refilled_at timestamptz;
begin
  select coins, coins_refilled_at into current_coins, refilled_at
  from players where id = player_id_input
  for update;

  if not found then
    return null;
  end if;

  if current_coins >= 6 then
    new_coins := current_coins;
    new_refilled_at := now();
  else
    gained := floor(extract(epoch from (now() - refilled_at)) / 90)::int;
    if gained <= 0 then
      return current_coins;
    end if;
    new_coins := least(6, current_coins + gained);
    new_refilled_at := case
      when new_coins >= 6 then now()
      else refilled_at + make_interval(secs => gained * 90)
    end;
  end if;

  perform set_config('app.player_privileged_update', 'on', true);
  update players set coins = new_coins, coins_refilled_at = new_refilled_at
  where id = player_id_input;
  return new_coins;
end;
$$;

-- Takes one coin from a player. Leaving the cap starts the refill clock
-- now, so the first trickle coin comes a full interval after spending.
create or replace function take_player_coin(player_id_input uuid)
returns void
language plpgsql
security definer
as $$
begin
  perform set_config('app.player_privileged_update', 'on', true);
  update players
  set coins = greatest(0, coins - 1),
      coins_refilled_at = case when coins >= 6 then now() else coins_refilled_at end
  where id = player_id_input;
end;
$$;

-- Pay for a question. Runs after moderate_questions/rate_limit_questions
-- (triggers fire in name order), so a question those reject never costs
-- anything — and if this one raises, the whole insert is rolled back.
create or replace function spend_question_coin()
returns trigger
language plpgsql
security definer
as $$
declare
  coins_on boolean;
  balance int;
begin
  select coins_mode and game_mode = 'classic' into coins_on from rooms where id = new.room_id;
  if not coalesce(coins_on, false) then
    return new;
  end if;

  balance := settle_player_coins(new.player_id);
  if balance is null or balance < 1 then
    raise exception 'No coins left' using errcode = 'CN001';
  end if;

  perform take_player_coin(new.player_id);
  return new;
end;
$$;

drop trigger if exists spend_question_coin on questions;
create trigger spend_question_coin
  before insert on questions
  for each row execute function spend_question_coin();

-- A "yes" hands the coin back unless the narrator marked it "already known"
-- (refund_blocked). Compares the refund state before and after, so changing
-- an answer, or toggling refund_blocked afterwards, gives or takes back
-- exactly one coin instead of paying out twice.
create or replace function refund_question_coin()
returns trigger
language plpgsql
security definer
as $$
declare
  coins_on boolean;
  was_refunded boolean := coalesce(old.answer = 'yes' and not old.refund_blocked, false);
  is_refunded boolean := coalesce(new.answer = 'yes' and not new.refund_blocked, false);
begin
  if was_refunded = is_refunded then
    return new;
  end if;

  select coins_mode and game_mode = 'classic' into coins_on from rooms where id = new.room_id;
  if not coalesce(coins_on, false) then
    return new;
  end if;

  perform settle_player_coins(new.player_id);
  if is_refunded then
    perform set_config('app.player_privileged_update', 'on', true);
    update players set coins = least(6, coins + 1) where id = new.player_id;
  else
    perform take_player_coin(new.player_id);
  end if;
  return new;
end;
$$;

drop trigger if exists refund_question_coin on questions;
create trigger refund_question_coin
  after update of answer, refund_blocked on questions
  for each row execute function refund_question_coin();

-- Every new puzzle starts everyone on a fresh COINS_START balance — same
-- "new round" signal as promote_spectators_on_new_round.
create or replace function reset_coins_on_new_round()
returns trigger
language plpgsql
security definer
as $$
begin
  if (new.coins_mode or new.game_mode = 'snippers')
     and new.current_puzzle_id is distinct from old.current_puzzle_id then
    perform set_config('app.player_privileged_update', 'on', true);
    -- Snippers starts at 5 and never refills: coins only move between
    -- players there (see the Snippers section).
    update players
    set coins = case when new.game_mode = 'snippers' then 5 else 4 end,
        coins_refilled_at = now()
    where room_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists reset_coins_on_new_round on rooms;
create trigger reset_coins_on_new_round
  after update on rooms
  for each row execute function reset_coins_on_new_round();

-- Hand one of your own coins to a teammate ("I've got a good question, give
-- me one"). Not to the narrator (they never ask) and not past the cap.
-- Both rows are locked in id order so two players giving to each other at
-- the same moment can't deadlock.
create or replace function give_coin(from_player_id uuid, to_player_id uuid)
returns void
language plpgsql
security definer
as $$
declare
  from_room uuid;
  to_room uuid;
  from_balance int;
  to_balance int;
begin
  if not is_own_player(from_player_id) then
    raise exception 'Can only give your own coins';
  end if;
  if from_player_id = to_player_id then
    raise exception 'Cannot give a coin to yourself';
  end if;

  select room_id into from_room from players where id = from_player_id;
  select room_id into to_room from players where id = to_player_id;
  if to_room is null or to_room is distinct from from_room then
    raise exception 'Target player not in this room';
  end if;
  if not exists (
    select 1 from rooms
    where id = from_room and coins_mode and game_mode = 'classic' and narrator_id is distinct from to_player_id
  ) then
    raise exception 'Coins cannot be given here';
  end if;

  perform 1 from players
  where id in (from_player_id, to_player_id)
  order by id
  for update;

  from_balance := settle_player_coins(from_player_id);
  to_balance := settle_player_coins(to_player_id);
  if from_balance < 1 then
    raise exception 'No coins left' using errcode = 'CN001';
  end if;
  if to_balance >= 6 then
    raise exception 'Recipient already has the maximum' using errcode = 'CN002';
  end if;

  perform take_player_coin(from_player_id);
  perform set_config('app.player_privileged_update', 'on', true);
  update players set coins = coins + 1 where id = to_player_id;
end;
$$;

-- Internal helpers: only the triggers/give_coin above call them (as their
-- security-definer owner, which keeps execute regardless of these revokes).
revoke execute on function settle_player_coins(uuid) from public, anon, authenticated;
revoke execute on function take_player_coin(uuid) from public, anon, authenticated;

-- === Cleanup: stale rooms ===================================================
-- A room older than 24h is stale regardless of status — nobody leaves a
-- lobby open, or a game running, for a full day. Deleting the room cascades
-- to players/questions/guesses/hints/chat_messages/case_log automatically
-- (all declared `on delete cascade` above), so this one delete is the entire
-- cleanup. Runs hourly via pg_cron so abandoned rooms don't sit around for
-- close to a full day before being swept.
create extension if not exists pg_cron;

-- This delete's WHERE clause is the entire cleanup — without an index on
-- created_at, every hourly run is a full sequential scan of the whole
-- rooms table, not just the (bounded, ~24h worth of) stale ones.
create index if not exists rooms_created_at_idx on rooms (created_at);

create or replace function cleanup_stale_rooms()
returns void
language sql
security definer
as $$
  delete from rooms where created_at < now() - interval '24 hours';
$$;

-- Re-runnable: drops any previous schedule under this name before
-- re-creating it, instead of erroring or double-scheduling.
select cron.unschedule(jobid) from cron.job where jobname = 'cleanup-stale-rooms';
select cron.schedule('cleanup-stale-rooms', '0 * * * *', $$select cleanup_stale_rooms();$$);

-- Postgres's WAL only includes a deleted row's primary key by default
-- (REPLICA IDENTITY DEFAULT) — not its other columns. Every realtime
-- subscription below that filters DELETE events by room_id (a non-primary
-- key column) needs the full old row available to even evaluate that
-- filter, or Realtime silently drops the event instead of delivering it —
-- e.g. a player leaving a room was invisible to everyone else in real
-- time until they refreshed, even though the delete itself succeeded.
alter table players replica identity full;
alter table board_items replica identity full;
alter table board_connections replica identity full;
alter table chat_message_reactions replica identity full;

-- Realtime: broadcast changes on these tables to subscribed clients.
-- `alter publication add table` errors if the table is already a member, so
-- this is wrapped to make re-running the script safe.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rooms'
  ) then
    alter publication supabase_realtime add table rooms;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'players'
  ) then
    alter publication supabase_realtime add table players;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'questions'
  ) then
    alter publication supabase_realtime add table questions;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'guesses'
  ) then
    alter publication supabase_realtime add table guesses;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'hints'
  ) then
    alter publication supabase_realtime add table hints;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_messages'
  ) then
    alter publication supabase_realtime add table chat_messages;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'chat_message_reactions'
  ) then
    alter publication supabase_realtime add table chat_message_reactions;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'case_log'
  ) then
    alter publication supabase_realtime add table case_log;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'round_secrets'
  ) then
    alter publication supabase_realtime add table round_secrets;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'round_accusations'
  ) then
    alter publication supabase_realtime add table round_accusations;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'board_items'
  ) then
    alter publication supabase_realtime add table board_items;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'board_connections'
  ) then
    alter publication supabase_realtime add table board_connections;
  end if;
end $$;

-- === Row level security =====================================================
-- Every write is now scoped to who the caller actually is (auth.uid()) and
-- what role they hold in that specific room — no more "anyone with the
-- anon key can touch any row". Puzzle *content* stays admin-managed: only
-- the service-role key (import script / admin API route, which bypasses
-- RLS) can write to story_packs/puzzles.
alter table rooms enable row level security;
alter table players enable row level security;
alter table story_packs enable row level security;
alter table story_pack_translations enable row level security;
alter table puzzles enable row level security;
alter table puzzle_translations enable row level security;
alter table categories enable row level security;
alter table category_translations enable row level security;
alter table themes enable row level security;
alter table theme_translations enable row level security;
alter table admins enable row level security;
alter table questions enable row level security;
alter table guesses enable row level security;
alter table hints enable row level security;
alter table chat_messages enable row level security;
alter table chat_message_reactions enable row level security;
alter table round_secrets enable row level security;
alter table round_accusations enable row level security;
alter table case_log enable row level security;
alter table board_items enable row level security;
alter table board_connections enable row level security;

-- Every policy is dropped first so this script can be re-run against a
-- database that already has these policies from a previous run.
drop policy if exists "public read rooms" on rooms;
create policy "public read rooms" on rooms for select using (true);
drop policy if exists "public insert rooms" on rooms;
create policy "public insert rooms" on rooms for insert with check (true);
drop policy if exists "host or narrator update rooms" on rooms;
create policy "host or narrator update rooms" on rooms for update
  using (is_room_host(id) or is_room_narrator(id));

drop policy if exists "public read players" on players;
create policy "public read players" on players for select using (true);
drop policy if exists "join as self" on players;
create policy "join as self" on players for insert with check (user_id = auth.uid());
-- Row ownership only — see guard_player_privileged_columns above for why
-- that's still safe: it silently reverts score/is_host/is_narrator/
-- is_spectator/room_id/user_id on any update that doesn't go through one of
-- the security-definer RPCs, so a direct update through this policy can
-- only ever change `name`.
drop policy if exists "update own player" on players;
create policy "update own player" on players for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "leave or be kicked" on players;
create policy "leave or be kicked" on players for delete
  using (user_id = auth.uid() or is_room_host(room_id));

-- Published packs stay public (the whole point of /community); an
-- unpublished/draft community pack is only visible to its own creator —
-- previously `using (true)` let anyone who obtained a draft pack's UUID
-- read it in full before the creator ever chose to publish. Admins/
-- creators keep their own access regardless via the `for all` policies
-- below (those apply to select too).
drop policy if exists "public read story packs" on story_packs;
create policy "public read story packs" on story_packs for select
  using (is_published or created_by = auth.uid());
drop policy if exists "public read story pack translations" on story_pack_translations;
create policy "public read story pack translations" on story_pack_translations for select
  using (
    exists (
      select 1 from story_packs sp
      where sp.id = story_pack_translations.pack_id
        and (sp.is_published or sp.created_by = auth.uid())
    )
  );
drop policy if exists "public read puzzles" on puzzles;
create policy "public read puzzles" on puzzles for select
  using (
    exists (select 1 from story_packs sp where sp.id = puzzles.pack_id and sp.is_published)
    or created_by = auth.uid()
  );
-- No public policy on puzzle_translations itself anymore — `solution` must
-- never be readable by a direct table query (see get_room_puzzle/
-- get_published_puzzle, which are the only intended paths for that column).
-- puzzle_translations_public below is the actual public-read surface,
-- explicitly excluding solution and reapplying the same
-- published-or-own-draft gate as the two policies above.
drop policy if exists "public read puzzle translations" on puzzle_translations;
-- puzzle_translations_public (the actual public-read surface, excluding
-- solution) is defined earlier in this file, right after the
-- puzzle_translations table — see there for why.

drop policy if exists "public read categories" on categories;
create policy "public read categories" on categories for select using (true);
drop policy if exists "public read category translations" on category_translations;
create policy "public read category translations" on category_translations for select using (true);
drop policy if exists "public read themes" on themes;
create policy "public read themes" on themes for select using (true);
drop policy if exists "public read theme translations" on theme_translations;
create policy "public read theme translations" on theme_translations for select using (true);
-- No "anyone inserts themes" policy anymore: themes are curated the same
-- way categories are (admin/service-role only) now that a creator can only
-- pick an existing one, never type a new one — see PackForm.tsx.

-- Content management: an authenticated admin (see the /admin dashboard)
-- may write story packs and puzzles directly, same as the service-role
-- key already could — this just extends that to a real logged-in user
-- instead of only server-only tooling.
drop policy if exists "admins write story packs" on story_packs;
create policy "admins write story packs" on story_packs for all
  using (exists (select 1 from admins where id = auth.uid()))
  with check (exists (select 1 from admins where id = auth.uid()));
drop policy if exists "admins write story pack translations" on story_pack_translations;
create policy "admins write story pack translations" on story_pack_translations for all
  using (exists (select 1 from admins where id = auth.uid()))
  with check (exists (select 1 from admins where id = auth.uid()));
drop policy if exists "admins write puzzles" on puzzles;
create policy "admins write puzzles" on puzzles for all
  using (exists (select 1 from admins where id = auth.uid()))
  with check (exists (select 1 from admins where id = auth.uid()));
drop policy if exists "admins write puzzle translations" on puzzle_translations;
create policy "admins write puzzle translations" on puzzle_translations for all
  using (exists (select 1 from admins where id = auth.uid()))
  with check (exists (select 1 from admins where id = auth.uid()));
drop policy if exists "admins write categories" on categories;
create policy "admins write categories" on categories for all
  using (exists (select 1 from admins where id = auth.uid()))
  with check (exists (select 1 from admins where id = auth.uid()));
drop policy if exists "admins write category translations" on category_translations;
create policy "admins write category translations" on category_translations for all
  using (exists (select 1 from admins where id = auth.uid()))
  with check (exists (select 1 from admins where id = auth.uid()));
drop policy if exists "admins write themes" on themes;
create policy "admins write themes" on themes for all
  using (exists (select 1 from admins where id = auth.uid()))
  with check (exists (select 1 from admins where id = auth.uid()));
drop policy if exists "admins write theme translations" on theme_translations;
create policy "admins write theme translations" on theme_translations for all
  using (exists (select 1 from admins where id = auth.uid()))
  with check (exists (select 1 from admins where id = auth.uid()));

-- You may only ever check your own admin status, never list who else is
-- one — and there is deliberately no insert/update/delete policy here at
-- all, so the admins table can't be written to from the app in any way.
drop policy if exists "read own admin row" on admins;
create policy "read own admin row" on admins for select using (id = auth.uid());

drop policy if exists "public read questions" on questions;
create policy "public read questions" on questions for select using (
  not is_whisper
  or is_own_player(player_id)
  or is_own_player(target_player_id)
  or snippers_whisper_public(room_id, round)
);
drop policy if exists "ask as self" on questions;
create policy "ask as self" on questions for insert with check (is_own_player(player_id));
drop policy if exists "narrator answers questions" on questions;
create policy "narrator answers questions" on questions for update
  using (is_room_narrator(room_id));

-- Guesses are the one genuinely private thing in the game: your own
-- theory, or everything once you're the Verteller, or everything once the
-- round is over (which is also what lets the end-of-session recap work).
drop policy if exists "scoped read guesses" on guesses;
create policy "scoped read guesses" on guesses for select
  using (
    is_own_player(player_id)
    or is_room_narrator(room_id)
    or exists (select 1 from rooms where id = room_id and status <> 'playing')
  );
drop policy if exists "guess as self" on guesses;
create policy "guess as self" on guesses for insert with check (is_own_player(player_id));
drop policy if exists "narrator reviews guesses" on guesses;
create policy "narrator reviews guesses" on guesses for update
  using (is_room_narrator(room_id));

drop policy if exists "public read hints" on hints;
create policy "public read hints" on hints for select using (true);
drop policy if exists "narrator gives hints" on hints;
create policy "narrator gives hints" on hints for insert
  with check (is_room_narrator(room_id) and is_own_player(player_id));

drop policy if exists "public read chat messages" on chat_messages;
create policy "public read chat messages" on chat_messages for select using (true);
drop policy if exists "chat as self" on chat_messages;
create policy "chat as self" on chat_messages for insert with check (is_own_player(player_id));

drop policy if exists "public read chat message reactions" on chat_message_reactions;
create policy "public read chat message reactions" on chat_message_reactions for select using (true);
drop policy if exists "react as self" on chat_message_reactions;
create policy "react as self" on chat_message_reactions for insert with check (is_own_player(player_id));
drop policy if exists "remove own reaction" on chat_message_reactions;
create policy "remove own reaction" on chat_message_reactions for delete using (is_own_player(player_id));

-- Only the saboteur can read their own secret; everyone can once the host
-- closes that round's accusation vote (see close_accusation_vote below,
-- which is the only thing that ever flips `revealed`).
drop policy if exists "saboteur reads own secret" on round_secrets;
create policy "saboteur reads own secret" on round_secrets for select
  using (is_own_player(saboteur_id) or revealed);
drop policy if exists "host assigns saboteur" on round_secrets;
create policy "host assigns saboteur" on round_secrets for insert with check (
  is_room_host(room_id) and player_belongs_to_room(saboteur_id, room_id)
);

-- Same "own row, or everyone once revealed" shape as round_secrets, so a
-- vote can't be seen (and can't sway anyone else) while the window is
-- still open. Voters may change their mind before the window closes
-- (upsert), and everyone in the room may vote, including the saboteur.
drop policy if exists "player reads own or revealed accusation" on round_accusations;
create policy "player reads own or revealed accusation" on round_accusations for select
  using (
    is_own_player(voter_id)
    or exists (
      select 1 from round_secrets rs
      where rs.room_id = round_accusations.room_id
        and rs.round = round_accusations.round
        and rs.revealed
    )
  );
-- is_own_player(voter_id) alone only proves the caller owns that player
-- row — it never checked room_id/round matched where that player actually
-- is, so a player in Room A could insert/update a vote row naming Room B,
-- forging a phantom vote into an unrelated room's accusation tally. The
-- round_secrets existence check doubles as a (room, round) validity check,
-- since a round_secrets row is always created for a saboteur round before
-- accusations can open.
drop policy if exists "vote as self" on round_accusations;
create policy "vote as self" on round_accusations for insert with check (
  is_own_player(voter_id)
  and player_belongs_to_room(voter_id, room_id)
  and player_belongs_to_room(target_id, room_id)
  and exists (
    select 1 from round_secrets rs
    where rs.room_id = round_accusations.room_id and rs.round = round_accusations.round
  )
);
drop policy if exists "change own vote" on round_accusations;
create policy "change own vote" on round_accusations for update
  using (is_own_player(voter_id))
  with check (
    is_own_player(voter_id)
    and player_belongs_to_room(voter_id, room_id)
    and player_belongs_to_room(target_id, room_id)
  );

-- Was `using (true)` — let anyone with the anon key read solver_user_id/
-- narrator_user_id for every room ever played, correlating an account's
-- identity across rooms they were never a member of. The app itself
-- (getCaseLogForRoom) always scopes this per room_id already — it's a
-- per-room "zaken-archief"/recap feature, not a global archive — so
-- scoping the policy the same way is a pure tightening, not a UX change.
drop policy if exists "public read case log" on case_log;
create policy "public read case log" on case_log for select using (is_room_member(room_id));
-- Previously only checked the caller's own role in room_id, never that
-- solver_user_id/narrator_user_id on the row actually belong to that room —
-- a host/narrator could insert a case_log row naming an arbitrary
-- auth.users id, and apply_case_log_stats (a trigger on this table) would
-- silently credit that unrelated account's player_stats.
drop policy if exists "narrator or host logs case" on case_log;
create policy "narrator or host logs case" on case_log for insert
  with check (
    (is_room_narrator(room_id) or is_room_host(room_id))
    and (solver_user_id is null or user_belongs_to_room(solver_user_id, room_id))
    and (narrator_user_id is null or user_belongs_to_room(narrator_user_id, room_id))
  );

-- Prikbord: any room member can see and move/edit any item (fully
-- collaborative board), but only the item's creator or the room host can
-- delete it.
drop policy if exists "members read board items" on board_items;
create policy "members read board items" on board_items for select
  using (is_room_member(room_id));
drop policy if exists "members add board items" on board_items;
create policy "members add board items" on board_items for insert
  with check (is_room_member(room_id) and is_own_player(created_by));
drop policy if exists "members move board items" on board_items;
create policy "members move board items" on board_items for update
  using (is_room_member(room_id)) with check (is_room_member(room_id));
drop policy if exists "creator or host deletes board items" on board_items;
create policy "creator or host deletes board items" on board_items for delete
  using (is_own_player(created_by) or is_room_host(room_id));

drop policy if exists "members read board connections" on board_connections;
create policy "members read board connections" on board_connections for select
  using (is_room_member(room_id));
drop policy if exists "members add board connections" on board_connections;
create policy "members add board connections" on board_connections for insert
  with check (is_room_member(room_id) and is_own_player(created_by));
drop policy if exists "creator or host deletes board connections" on board_connections;
create policy "creator or host deletes board connections" on board_connections for delete
  using (is_own_player(created_by) or is_room_host(room_id));

-- Seed a starter pack so the game has something to play immediately.
-- Add more via `npm run puzzles:import -- packs/your-pack.json` or POST
-- /api/admin/puzzles (see packs/example-pack.json for the JSON shape).
insert into story_packs (slug, theme_id, is_published)
select 'classics-vol-1', tt.theme_id, true
from theme_translations tt
where tt.locale = 'nl' and lower(tt.name) = lower('Klassiek')
on conflict (slug) do nothing;

insert into story_pack_translations (pack_id, locale, name, status)
select sp.id, 'nl', 'Klassiekers Vol. 1', 'reviewed'
from story_packs sp
where sp.slug = 'classics-vol-1'
on conflict (pack_id, locale) do nothing;

insert into story_pack_translations (pack_id, locale, name, status)
select sp.id, 'en', 'Classics Vol. 1', 'machine'
from story_packs sp
where sp.slug = 'classics-vol-1'
on conflict (pack_id, locale) do nothing;

-- Idempotent via an explicit existence check (join puzzles -> its Dutch
-- translation by title) instead of ON CONFLICT — puzzle_translations has no
-- (pack, title) constraint to conflict on, see the note near its
-- definition above.
do $$
declare
  v_pack_id uuid;
  v_category_id uuid;
  v_puzzle_id uuid;
  v_row record;
begin
  select id into v_pack_id from story_packs where slug = 'classics-vol-1';
  select category_id into v_category_id
  from category_translations where locale = 'nl' and name = 'Klassiek raadsel' limit 1;

  for v_row in
    select * from (values
      (
        'De brief zonder postzegel',
        'Een postbode bezorgt een brief zonder postzegel, en toch krijgt niemand een boete of nabetaling — de brief wordt gewoon netjes afgeleverd.',
        'De brief zit in een dienstenvelop van de posterijen zelf, intern verstuurd tussen twee postkantoren. Interne post heeft nooit een postzegel nodig gehad.',
        'easy'::text,
        'Niet alle post komt van buiten het systeem.'
      ),
      (
        'De man die zijn eigen begrafenis miste',
        'Op een begrafenis wordt de overledene herdacht en de kist gedragen, terwijl de man zelf kilometers verderop nog leeft en van niets weet.',
        'Het is de begrafenis van zijn tweelingbroer, die dezelfde voornaam draagt. Een verwarde buurtkrant meldde het overlijden onder de verkeerde naam, en de man zelf hoort er pas later per toeval van.',
        'medium'::text,
        'Twee mensen kunnen dezelfde naam dragen — en soms ook hetzelfde gezicht.'
      )
    ) as v(title, scenario, solution, difficulty, hint)
  loop
    if not exists (
      select 1 from puzzle_translations pt
      join puzzles p on p.id = pt.puzzle_id
      where p.pack_id = v_pack_id and pt.locale = 'nl' and pt.title = v_row.title
    ) then
      insert into puzzles (pack_id, category_id, difficulty)
      values (v_pack_id, v_category_id, v_row.difficulty)
      returning id into v_puzzle_id;

      insert into puzzle_translations (puzzle_id, locale, title, scenario, solution, hint, status)
      values (v_puzzle_id, 'nl', v_row.title, v_row.scenario, v_row.solution, v_row.hint, 'reviewed');
    end if;
  end loop;
end $$;

-- English translations of the same two starter puzzles, matched to their
-- existing puzzle_id via the Dutch title above (not a second seed loop —
-- both puzzles already exist by now, this only adds their English row).
insert into puzzle_translations (puzzle_id, locale, title, scenario, solution, hint, status)
select pt_nl.puzzle_id, 'en', v.title, v.scenario, v.solution, v.hint, 'machine'
from (values
  (
    'De brief zonder postzegel',
    'The letter without a stamp',
    'A postal worker delivers a letter without a stamp, and yet nobody gets fined or has to pay extra — the letter is simply delivered as normal.',
    'The letter is in an internal service envelope from the postal service itself, sent between two post offices. Internal mail has never needed a stamp.',
    'Not all mail comes from outside the system.'
  ),
  (
    'De man die zijn eigen begrafenis miste',
    'The man who missed his own funeral',
    'At a funeral, the deceased is being mourned and the coffin carried, while the man himself is very much alive, miles away, and knows nothing about it.',
    'It''s the funeral of his identical twin brother, who shares the same first name. A confused local newspaper reported the death under the wrong name, and the man himself only finds out by chance much later.',
    'Two people can share the same name — and sometimes even the same face.'
  )
) as v(title_nl, title, scenario, solution, hint)
join puzzle_translations pt_nl on pt_nl.locale = 'nl' and pt_nl.title = v.title_nl
on conflict (puzzle_id, locale) do nothing;

-- === Community content: user-submitted puzzles, packs, and voting ==========
-- Anyone can already play via anonymous auth (see authSession.ts) — the same
-- session may create packs/puzzles and vote, no separate signup. profiles
-- stores an optional display name for attribution ("door <naam>"), set once
-- from the client before someone's first submission. The only anti-abuse
-- layers are the rate-limit triggers and the word filter below; an
-- anonymous session is trivial to reset (new tab), so treat vote counts and
-- authorship as a light social signal, not a hard guarantee.

create table if not exists profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  created_at timestamptz not null default now()
);

-- Long-term player stats — only ever written by the security-definer hooks
-- below (increment_player_score, apply_case_log_stats, apply_room_finished
-- _stats), never directly by a client, and only for accounts that passed
-- is_anonymous_user. Private to the owner: no leaderboard/global comparison
-- exists in this app on purpose (see the increment_player_score comment —
-- an unverifiable narrator-trust game gives cheating real payoff the moment
-- there's an audience to impress, so this stays a personal-only view).
create table if not exists player_stats (
  user_id uuid primary key references auth.users (id) on delete cascade,
  games_played int not null default 0,
  rounds_solved int not null default 0,
  rounds_narrated int not null default 0,
  lifetime_score int not null default 0,
  updated_at timestamptz not null default now()
);

-- After a round's outcome is logged, credit the solver/narrator (if they're
-- on an upgraded account) with a round played. Fires once per case_log row
-- — that table's own (room_id, round) unique constraint already prevents
-- duplicate inserts for the same round, so this can't double-count.
create or replace function apply_case_log_stats() returns trigger
language plpgsql
security definer
as $$
begin
  if new.narrator_user_id is not null and not is_anonymous_user(new.narrator_user_id) then
    insert into player_stats (user_id, rounds_narrated)
    values (new.narrator_user_id, 1)
    on conflict (user_id) do update
      set rounds_narrated = player_stats.rounds_narrated + 1,
          updated_at = now();
  end if;

  if new.outcome = 'solved' and new.solver_user_id is not null
     and not is_anonymous_user(new.solver_user_id) then
    insert into player_stats (user_id, rounds_solved)
    values (new.solver_user_id, 1)
    on conflict (user_id) do update
      set rounds_solved = player_stats.rounds_solved + 1,
          updated_at = now();
  end if;

  return new;
end;
$$;

drop trigger if exists case_log_stats on case_log;
create trigger case_log_stats
  after insert on case_log
  for each row execute function apply_case_log_stats();

-- Credits everyone who actually played (not spectators) with a game once
-- the room is marked finished — see GamePlayClient for the two points that
-- set this (out of rounds, or hardcore mode out of team lives). Guarded on
-- an actual old->new status change so a redundant client call (more than
-- one player's client can race to set this) can't double-count.
create or replace function apply_room_finished_stats() returns trigger
language plpgsql
security definer
as $$
declare
  member record;
begin
  if new.status = 'finished' and old.status is distinct from new.status then
    for member in
      select user_id from players
      where room_id = new.id and is_spectator = false and user_id is not null
    loop
      if not is_anonymous_user(member.user_id) then
        insert into player_stats (user_id, games_played)
        values (member.user_id, 1)
        on conflict (user_id) do update
          set games_played = player_stats.games_played + 1,
              updated_at = now();
      end if;
    end loop;
  end if;
  return new;
end;
$$;

drop trigger if exists room_finished_stats on rooms;
create trigger room_finished_stats
  after update on rooms
  for each row execute function apply_room_finished_stats();

-- story_packs.created_by/is_community and puzzles.created_by/is_community
-- both moved up next to their respective table definitions, well before
-- this point — see the comments there.

-- Neither pack_id nor created_by had an index before: pack_id backs
-- listPuzzlesForPack/deletePuzzlesForPack (every puzzle-management screen
-- filters a pack's puzzles this way), created_by backs "my puzzles"
-- (getMyCommunityPuzzles), ordered newest-first.
create index if not exists puzzles_pack_id_idx on puzzles (pack_id);
create index if not exists puzzles_created_by_created_at_idx on puzzles (created_by, created_at);

-- Same reasoning as puzzles_created_by_created_at_idx, for "my packs"
-- (getMyCommunityPacks).
create index if not exists story_packs_created_by_created_at_idx on story_packs (created_by, created_at);

-- Backs list_community_packs_newest's exact filter+sort (is_community,
-- is_published, then created_at) — without this, paginating "Newest" is
-- still a full scan of story_packs on every page.
create index if not exists story_packs_community_published_created_at_idx
  on story_packs (is_community, is_published, created_at)
  where is_community and is_published;

create table if not exists puzzle_votes (
  id uuid primary key default gen_random_uuid(),
  puzzle_id uuid not null references puzzles (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  value smallint not null check (value in (-1, 1)),
  created_at timestamptz not null default now(),
  unique (puzzle_id, user_id)
);

-- A player's personal shortlist of community packs, built while browsing
-- /community — purely private curation (unlike puzzle_votes) so the host can
-- later pull it into a room's community-pack selection via "Gebruik mijn
-- favorieten" without exposing who favorited what to anyone else.
create table if not exists pack_favorites (
  pack_id uuid not null references story_packs (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (pack_id, user_id)
);

-- The primary key above is (pack_id, user_id) — great for "who favorited
-- this pack", useless for listFavoritePackIds' "this user's favorites"
-- (user_id isn't the leading column, so it can't use that index).
create index if not exists pack_favorites_user_id_idx on pack_favorites (user_id);

-- Vote totals per puzzle, for sorting/display. security_invoker so it's
-- bound by the querying role's own RLS, same reasoning as get_published_puzzles.
create or replace view puzzle_vote_totals
  with (security_invoker = true) as
  select
    puzzle_id,
    count(*) filter (where value = 1) as upvotes,
    count(*) filter (where value = -1) as downvotes,
    coalesce(sum(value), 0) as score,
    count(*) as vote_count
  from puzzle_votes
  group by puzzle_id;

-- A pack's score is the sum of its puzzles' scores — aggregated here once
-- instead of every browse-page load fetching every published pack's
-- puzzles and every one of those puzzles' votes just to sum them in JS
-- (the old listCommunityPacks). Lets "Top" sort and paginate in SQL like
-- "Newest" already could. Packs with no votes (or no puzzles) simply don't
-- appear here — the two list functions below LEFT JOIN and coalesce to 0.
create or replace view pack_vote_totals
  with (security_invoker = true) as
  select
    p.pack_id,
    coalesce(sum(pvt.score), 0)::int as score,
    coalesce(sum(pvt.vote_count), 0)::int as vote_count
  from puzzles p
  join puzzle_vote_totals pvt on pvt.puzzle_id = p.id
  group by p.pack_id;

-- Both return just (id, score) for one page of results, sorted in SQL —
-- the caller fetches the actual pack rows (name, theme, ...) for only that
-- page's ids afterward, same "fetch the page, not the catalog" idea as
-- get_published_puzzle_candidates/get_published_puzzle above. Split into
-- two functions rather than one with a sort-mode parameter: the ORDER BY
-- target differs (created_at vs an aggregate), which doesn't reduce to a
-- single expression to swap cleanly.
create or replace function list_community_packs_newest(limit_input int, offset_input int)
returns table (id uuid, score int)
language sql stable
as $$
  select sp.id, coalesce(pvt.score, 0)
  from story_packs sp
  left join pack_vote_totals pvt on pvt.pack_id = sp.id
  where sp.is_community = true and sp.is_published = true
  order by sp.created_at desc, sp.id
  limit limit_input offset offset_input;
$$;

-- Below MIN_VOTES_TO_TRUST_SCORE (same threshold getRandomPuzzle's own
-- client-side rating filter uses, see lib/supabase/puzzles.ts), a pack's
-- score is treated as neutral (0) for ranking purposes rather than trusted
-- outright — a handful of votes from freshly-minted anonymous sessions
-- (free to create, no friction) would otherwise be enough to push a pack
-- to the top of "Top" before it's collected any real signal. Doesn't stop
-- vote-stuffing outright (that needs friction on session creation, a
-- product decision, not a ranking-formula fix) but damps its effect on
-- what every visitor sees first.
create or replace function list_community_packs_top(limit_input int, offset_input int)
returns table (id uuid, score int)
language sql stable
as $$
  select
    sp.id,
    case when coalesce(pvt.vote_count, 0) < 5 then 0 else coalesce(pvt.score, 0) end as score
  from story_packs sp
  left join pack_vote_totals pvt on pvt.pack_id = sp.id
  where sp.is_community = true and sp.is_published = true
  order by
    case when coalesce(pvt.vote_count, 0) < 5 then 0 else coalesce(pvt.score, 0) end desc,
    sp.id
  limit limit_input offset offset_input;
$$;

drop trigger if exists rate_limit_community_puzzles on puzzles;
create trigger rate_limit_community_puzzles
  before insert on puzzles
  for each row when (new.is_community)
  execute function enforce_rate_limit(
    10, 3600, 'created_by', 'created_at',
    'Te veel raadsels achter elkaar ingestuurd — probeer het over een uur opnieuw.'
  );

drop trigger if exists rate_limit_puzzle_votes on puzzle_votes;
create trigger rate_limit_puzzle_votes
  before insert on puzzle_votes
  for each row execute function enforce_rate_limit(
    60, 60, 'user_id', 'created_at',
    'Even rustig met stemmen — probeer over een paar tellen opnieuw.'
  );

-- Reuses the same banned_words list as chat moderation. Puzzle text now
-- lives on puzzle_translations, not puzzles, so this trigger moved there
-- too — it looks up whether the parent puzzle is community content (and
-- therefore untrusted) via puzzle_id, since is_community itself still lives
-- on puzzles. Curated/admin content (is_community = false) is trusted and
-- skips this check, same as before.
create or replace function enforce_puzzle_translation_moderation()
returns trigger
language plpgsql
security definer
as $$
declare
  hit text;
  puzzle_is_community boolean;
begin
  select is_community into puzzle_is_community from puzzles where id = new.puzzle_id;
  if not coalesce(puzzle_is_community, false) then
    return new;
  end if;

  select word into hit
  from banned_words
  where (new.title || ' ' || new.scenario || ' ' || new.solution || ' ' || coalesce(new.hint, ''))
    ilike '%' || word || '%'
  limit 1;

  if hit is not null then
    raise exception 'Dit raadsel bevat taal die hier niet is toegestaan.';
  end if;

  return new;
end;
$$;

drop trigger if exists moderate_puzzles on puzzles;
drop function if exists enforce_puzzle_moderation();

drop trigger if exists moderate_puzzle_translations on puzzle_translations;
create trigger moderate_puzzle_translations
  before insert or update on puzzle_translations
  for each row execute function enforce_puzzle_translation_moderation();

-- Puzzle bodies were moderated, but a community pack's own name/theme
-- weren't — the first thing anyone sees on the /community browse grid,
-- self-published with no review step. Same banned-words check, same
-- is_community gate, split across two triggers since name and theme live
-- on different tables.
create or replace function enforce_pack_translation_moderation()
returns trigger
language plpgsql
security definer
as $$
declare
  hit text;
  pack_is_community boolean;
begin
  select is_community into pack_is_community from story_packs where id = new.pack_id;
  if not coalesce(pack_is_community, false) then
    return new;
  end if;

  select word into hit
  from banned_words
  where new.name ilike '%' || word || '%'
  limit 1;

  if hit is not null then
    raise exception 'Deze naam bevat taal die hier niet is toegestaan.';
  end if;

  return new;
end;
$$;

drop trigger if exists moderate_story_pack_translations on story_pack_translations;
create trigger moderate_story_pack_translations
  before insert or update on story_pack_translations
  for each row execute function enforce_pack_translation_moderation();

-- enforce_pack_theme_moderation/moderate_story_pack_theme used to moderate
-- free-text story_packs.theme content — removed along with that column now
-- that themes are a curated, admin-managed catalog (see themes/
-- theme_translations near the top of this file): there's no free text left
-- on this column to moderate, a creator can only pick an existing theme_id.

-- Generous length backstops against direct API calls bypassing the forms'
-- client-side maxLength (PackForm.tsx: name 60, RiddleForm.tsx: title
-- 80/hint 120, scenario/solution had no limit at all) — same reasoning as
-- chat_message_reactions.emoji's length check above. Moderation still
-- applies regardless; this is purely a storage/rendering-abuse cap, so the
-- limits stay well above anything a real submission would need. No
-- theme-length constraint: themes are curated (admin/service-role only,
-- see themes/theme_translations near the top of this file), same trust
-- model as categories, which never had one either.
-- `add constraint` has no `if not exists` in Postgres, so each is wrapped
-- to stay safe to re-run.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'story_pack_translations_name_length') then
    alter table story_pack_translations add constraint story_pack_translations_name_length check (char_length(name) <= 200);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'puzzle_translations_title_length') then
    alter table puzzle_translations add constraint puzzle_translations_title_length check (char_length(title) <= 300);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'puzzle_translations_scenario_length') then
    alter table puzzle_translations add constraint puzzle_translations_scenario_length check (char_length(scenario) <= 5000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'puzzle_translations_solution_length') then
    alter table puzzle_translations add constraint puzzle_translations_solution_length check (char_length(solution) <= 5000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'puzzle_translations_hint_length') then
    alter table puzzle_translations add constraint puzzle_translations_hint_length check (char_length(hint) <= 500);
  end if;
end $$;

-- Same reasoning as the block above, applied to the gameplay tables: only
-- client-side maxLength today (JoinRoomForm.tsx/SetNameForm.tsx name 24,
-- ChatForm.tsx text 300, QuestionForm.tsx text 140, QuestionCard.tsx
-- customResponse 200, GuessForm.tsx text 280, NarratorHintForm.tsx text
-- 300) — a direct API call bypasses all of those. player_name is
-- denormalized onto questions/guesses/hints/chat_messages from players.name
-- at write time, so it gets the same cap as players.name itself.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'players_name_length') then
    alter table players add constraint players_name_length check (char_length(name) <= 100);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chat_messages_text_length') then
    alter table chat_messages add constraint chat_messages_text_length check (char_length(text) <= 1000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chat_messages_player_name_length') then
    alter table chat_messages add constraint chat_messages_player_name_length check (char_length(player_name) <= 100);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'questions_text_length') then
    alter table questions add constraint questions_text_length check (char_length(text) <= 500);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'questions_player_name_length') then
    alter table questions add constraint questions_player_name_length check (char_length(player_name) <= 100);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'questions_custom_response_length') then
    alter table questions add constraint questions_custom_response_length check (char_length(custom_response) <= 500);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'guesses_text_length') then
    alter table guesses add constraint guesses_text_length check (char_length(text) <= 1000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'guesses_player_name_length') then
    alter table guesses add constraint guesses_player_name_length check (char_length(player_name) <= 100);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'hints_text_length') then
    alter table hints add constraint hints_text_length check (char_length(text) <= 1000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'hints_player_name_length') then
    alter table hints add constraint hints_player_name_length check (char_length(player_name) <= 100);
  end if;
end $$;

alter table profiles enable row level security;
alter table puzzle_votes enable row level security;
alter table pack_favorites enable row level security;
alter table player_stats enable row level security;

drop policy if exists "public read profiles" on profiles;
create policy "public read profiles" on profiles for select using (true);
drop policy if exists "write own profile" on profiles;
create policy "write own profile" on profiles for all
  using (id = auth.uid()) with check (id = auth.uid());

-- Private to the owner (no leaderboard) — no insert/update/delete policy at
-- all, since every write goes through the security-definer hooks in this
-- file, never directly from a client.
drop policy if exists "read own player_stats" on player_stats;
create policy "read own player_stats" on player_stats for select using (user_id = auth.uid());

drop policy if exists "public read puzzle votes" on puzzle_votes;
create policy "public read puzzle votes" on puzzle_votes for select using (true);
drop policy if exists "vote as self" on puzzle_votes;
create policy "vote as self" on puzzle_votes for insert
  with check (user_id = auth.uid());
drop policy if exists "change own vote" on puzzle_votes;
create policy "change own vote" on puzzle_votes for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "remove own vote" on puzzle_votes;
create policy "remove own vote" on puzzle_votes for delete using (user_id = auth.uid());

-- Private: only the favoriting player can see or change their own shortlist.
drop policy if exists "read own pack favorites" on pack_favorites;
create policy "read own pack favorites" on pack_favorites for select using (user_id = auth.uid());
drop policy if exists "add own pack favorite" on pack_favorites;
create policy "add own pack favorite" on pack_favorites for insert with check (user_id = auth.uid());
drop policy if exists "remove own pack favorite" on pack_favorites;
create policy "remove own pack favorite" on pack_favorites for delete using (user_id = auth.uid());

-- Extends story_packs/puzzles write access: alongside the existing
-- admins-only policy, the pack/puzzle's own creator may manage it.
-- Multiple permissive policies OR together, so this adds insert/update/
-- delete on top of the "public read" select policy that already exists on
-- both tables.
drop policy if exists "creators write own community packs" on story_packs;
create policy "creators write own community packs" on story_packs for all
  using (created_by = auth.uid() and is_community)
  with check (created_by = auth.uid() and is_community);

-- Mirrors "creators write own community packs" for the translation rows.
drop policy if exists "creators write own community pack translations" on story_pack_translations;
create policy "creators write own community pack translations" on story_pack_translations for all
  using (
    exists (
      select 1 from story_packs sp
      where sp.id = pack_id and sp.created_by = auth.uid() and sp.is_community
    )
  )
  with check (
    exists (
      select 1 from story_packs sp
      where sp.id = pack_id and sp.created_by = auth.uid() and sp.is_community
    )
  );

drop policy if exists "creators write own community puzzles" on puzzles;
create policy "creators write own community puzzles" on puzzles for all
  using (created_by = auth.uid() and is_community)
  with check (
    created_by = auth.uid() and is_community
    and exists (
      select 1 from story_packs sp
      where sp.id = pack_id and sp.created_by = auth.uid() and sp.is_community
    )
  );

-- Mirrors "creators write own community puzzles" for the translation rows:
-- a creator may write translations for their own community puzzle. Admins
-- still cover official/curated content via "admins write puzzle
-- translations" above.
drop policy if exists "creators write own community puzzle translations" on puzzle_translations;
create policy "creators write own community puzzle translations" on puzzle_translations for all
  using (
    exists (
      select 1 from puzzles p
      where p.id = puzzle_id and p.created_by = auth.uid() and p.is_community
    )
  )
  with check (
    exists (
      select 1 from puzzles p
      where p.id = puzzle_id and p.created_by = auth.uid() and p.is_community
    )
  );

-- === Snippers mode ==========================================================
-- No Verteller. Each round the puzzle's solution is cut into 6 fragments
-- (puzzle_fragments, near the puzzles table) and dealt out over the players.
-- A player asks one specific player a question, paying a coin that goes to
-- whoever answers; the answer is yes / no / "not in my fragments". The
-- first to pick the right option for all 6 fragments wins the round. After
-- the reveal everyone sees every fragment next to every answer, and a
-- majority can flag an answer as a lie (penalty for the liar).
--
-- Trust model: same "the group trusts the group" stance as the rest of the
-- app for *answers* (nothing can check a free-text question against a
-- fragment), but everything that can be checked is checked here: who may
-- ask whom, the coin flow, the deal, and the solve attempt, which is graded
-- server-side so the right options never reach a client.

-- Who holds which fragment this round. No select policy: a player reads
-- their own fragments through get_snippers, which only widens to everyone's
-- once the round is revealed.
create table if not exists snipper_assignments (
  room_id uuid not null references rooms (id) on delete cascade,
  round int not null,
  position int not null check (position between 1 and 6),
  player_id uuid not null references players (id) on delete cascade,
  primary key (room_id, round, position)
);

create index if not exists snipper_assignments_player_id_idx on snipper_assignments (player_id);
alter table snipper_assignments enable row level security;

-- Every solve attempt, right or wrong — public within the room on purpose:
-- "Daan tried: 4 of 6" is information the others can use.
create table if not exists snipper_attempts (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms (id) on delete cascade,
  round int not null,
  player_id uuid not null references players (id) on delete cascade,
  correct_count int not null check (correct_count between 0 and 6),
  created_at timestamptz not null default now()
);

create index if not exists snipper_attempts_room_id_round_idx on snipper_attempts (room_id, round);
create index if not exists snipper_attempts_player_id_idx on snipper_attempts (player_id);
alter table snipper_attempts enable row level security;
drop policy if exists "members read snipper attempts" on snipper_attempts;
create policy "members read snipper attempts" on snipper_attempts for select
  using (is_room_member(room_id));

-- "Gelogen!" flags, one per voter per answer.
create table if not exists snipper_lie_flags (
  question_id uuid not null references questions (id) on delete cascade,
  voter_id uuid not null references players (id) on delete cascade,
  room_id uuid not null references rooms (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (question_id, voter_id)
);

create index if not exists snipper_lie_flags_room_id_idx on snipper_lie_flags (room_id);
create index if not exists snipper_lie_flags_voter_id_idx on snipper_lie_flags (voter_id);
alter table snipper_lie_flags enable row level security;
drop policy if exists "members read snipper lie flags" on snipper_lie_flags;
create policy "members read snipper lie flags" on snipper_lie_flags for select
  using (is_room_member(room_id));

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'snipper_attempts'
  ) then
    alter publication supabase_realtime add table snipper_attempts;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'snipper_lie_flags'
  ) then
    alter publication supabase_realtime add table snipper_lie_flags;
  end if;
end;
$$;

-- Snippers chaos cards. Four cards, each playable once per player per
-- round, paid with coins (burned, not paid to anyone — every coin is worth
-- 5 points at the end, so a card is a real trade-off), unless it's the free
-- card everyone is dealt at the start of the round:
--   whisper  (1)  ask a question only asker and target can read until the reveal
--   burglary (3)  see one random fragment of another player, no question asked
--   freeze   (2)  another player can't ask anything for 30 seconds
--   cheat    (2)  one wrong option struck out on your solve screen
create or replace function snippers_card_price(card_input text)
returns int
language sql immutable as $$
  select case card_input
    when 'whisper' then 1
    when 'burglary' then 3
    when 'freeze' then 2
    when 'cheat' then 2
  end;
$$;

-- My free card this round. Private: nobody else knows what you're holding.
create table if not exists snipper_card_hands (
  room_id uuid not null references rooms (id) on delete cascade,
  round int not null,
  player_id uuid not null references players (id) on delete cascade,
  card text not null check (card in ('whisper', 'burglary', 'freeze', 'cheat')),
  used boolean not null default false,
  primary key (room_id, round, player_id)
);

create index if not exists snipper_card_hands_player_id_idx on snipper_card_hands (player_id);
alter table snipper_card_hands enable row level security;
drop policy if exists "own snipper card hand" on snipper_card_hands;
create policy "own snipper card hand" on snipper_card_hands for select
  using (is_own_player(player_id));

-- Every card played — public within the room on purpose: the big "SANNE
-- FREEZES DAAN!" moment is the fun. What a card *revealed* (which fragment
-- a burglary found, which option a cheat struck) lives in the private
-- tables below, never here.
create table if not exists snipper_card_plays (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms (id) on delete cascade,
  round int not null,
  player_id uuid not null references players (id) on delete cascade,
  card text not null check (card in ('whisper', 'burglary', 'freeze', 'cheat')),
  target_player_id uuid references players (id) on delete cascade,
  -- The whispered question. No foreign key: the play is written by the
  -- question's own before-insert trigger, before the question row exists.
  question_id uuid,
  was_free boolean not null default false,
  created_at timestamptz not null default now(),
  unique (room_id, round, player_id, card)
);

create index if not exists snipper_card_plays_player_id_idx on snipper_card_plays (player_id);
create index if not exists snipper_card_plays_target_player_id_idx on snipper_card_plays (target_player_id)
  where target_player_id is not null;
alter table snipper_card_plays enable row level security;
drop policy if exists "members read snipper card plays" on snipper_card_plays;
create policy "members read snipper card plays" on snipper_card_plays for select
  using (is_room_member(room_id));

-- Fragments a player got by burglary (read through get_snippers). No
-- policies: clients never read this directly.
create table if not exists snipper_peeks (
  room_id uuid not null references rooms (id) on delete cascade,
  round int not null,
  player_id uuid not null references players (id) on delete cascade,
  position int not null check (position between 1 and 6),
  primary key (room_id, round, player_id, position)
);

create index if not exists snipper_peeks_player_id_idx on snipper_peeks (player_id);
alter table snipper_peeks enable row level security;

-- The fragment a cheat card struck an option on (read through
-- get_snippers_options). `seed` picks which of the two wrong options, so
-- the struck one is wrong in every locale even if the right answer sits in
-- a different slot there. No policies: clients never read this directly.
create table if not exists snipper_cheats (
  room_id uuid not null references rooms (id) on delete cascade,
  round int not null,
  player_id uuid not null references players (id) on delete cascade,
  position int not null check (position between 1 and 6),
  seed int not null check (seed in (0, 1)),
  primary key (room_id, round, player_id)
);

create index if not exists snipper_cheats_player_id_idx on snipper_cheats (player_id);
alter table snipper_cheats enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'snipper_card_plays'
  ) then
    alter publication supabase_realtime add table snipper_card_plays;
  end if;
end;
$$;

-- Pays for a card: uses the free card if it's this one and still unused,
-- otherwise takes the price in coins (CN001 when short). `reserve` coins
-- must stay in the purse on top (a whisper still needs its question's
-- escrow coin). The caller has locked the player row. Returns whether it
-- was free. Internal: revoked from clients below.
create or replace function pay_for_snippers_card(
  room_id_input uuid, round_input int, player_id_input uuid, card_input text, reserve int default 0
)
returns boolean
language plpgsql
security definer
as $$
declare
  balance int;
begin
  update snipper_card_hands set used = true
  where room_id = room_id_input and round = round_input and player_id = player_id_input
    and card = card_input and not used;
  if found then
    return true;
  end if;

  select coins into balance from players where id = player_id_input;
  if coalesce(balance, 0) < snippers_card_price(card_input) + reserve then
    raise exception 'Not enough coins for this card' using errcode = 'CN001';
  end if;
  perform set_config('app.player_privileged_update', 'on', true);
  update players set coins = coins - snippers_card_price(card_input) where id = player_id_input;
  return false;
end;
$$;

-- Score change from inside the database (no narrator/host to call
-- increment_player_score in this mode). Same lifetime-stats bookkeeping as
-- increment_player_score. Internal: revoked from clients below.
create or replace function award_player_score(player_id_input uuid, amount_input int)
returns void
language plpgsql
security definer
as $$
declare
  target_user_id uuid;
begin
  perform set_config('app.player_privileged_update', 'on', true);
  update players set score = greatest(0, score + amount_input)
  where id = player_id_input
  returning user_id into target_user_id;

  if target_user_id is not null and not is_anonymous_user(target_user_id) then
    insert into player_stats (user_id, lifetime_score)
    values (target_user_id, amount_input)
    on conflict (user_id) do update
      set lifetime_score = player_stats.lifetime_score + excluded.lifetime_score,
          updated_at = now();
  end if;
end;
$$;

-- The locale a room's fragments are read in: the asked one when the puzzle
-- has all 6 fragments in it, Dutch otherwise (same fallback as the puzzle
-- text itself).
create or replace function snippers_locale(puzzle_id_input uuid, locale_input text)
returns text
language sql stable security definer as $$
  select case
    when (select count(*) from puzzle_fragments where puzzle_id = puzzle_id_input and locale = locale_input) = 6
      then locale_input
    else 'nl'
  end;
$$;

-- Deals the current round's fragments: positions shuffled, then handed out
-- round-robin over the shuffled non-spectator players, so with 4 players
-- two get 2 and two get 1. Idempotent per round (re-dealing replaces).
-- Internal — called by start_snippers_round, revoked from clients below.
create or replace function deal_snippers(room_id_input uuid)
returns void
language plpgsql
security definer
as $$
declare
  r rooms%rowtype;
  player_ids uuid[];
  positions int[];
  i int;
begin
  select * into r from rooms where id = room_id_input;
  if r.game_mode <> 'snippers' or r.current_puzzle_id is null then
    raise exception 'Not a Snippers round';
  end if;
  if not puzzle_has_fragments(r.current_puzzle_id) then
    raise exception 'This puzzle has no fragments';
  end if;

  select array_agg(id order by random()) into player_ids
  from players where room_id = room_id_input and not is_spectator;
  if coalesce(array_length(player_ids, 1), 0) < 2 then
    raise exception 'Not enough players';
  end if;

  select array_agg(n order by random()) into positions from generate_series(1, 6) n;

  delete from snipper_assignments where room_id = room_id_input and round = r.round;
  for i in 1..6 loop
    insert into snipper_assignments (room_id, round, position, player_id)
    values (room_id_input, r.round, positions[i], player_ids[1 + (i - 1) % array_length(player_ids, 1)]);
  end loop;

  -- Chaos cards: a fresh random free card for everyone playing.
  delete from snipper_card_hands where room_id = room_id_input and round = r.round;
  delete from snipper_card_plays where room_id = room_id_input and round = r.round;
  delete from snipper_peeks where room_id = room_id_input and round = r.round;
  delete from snipper_cheats where room_id = room_id_input and round = r.round;
  insert into snipper_card_hands (room_id, round, player_id, card)
  select room_id_input, r.round, p.id,
    (array['whisper', 'burglary', 'freeze', 'cheat'])[1 + floor(random() * 4)::int]
  from players p
  where p.room_id = room_id_input and not p.is_spectator;
end;
$$;

-- Host starts a Snippers round: the same room fields setRoomPuzzle and
-- advanceRoomRound write for a classic round, plus the deal — in one
-- transaction, so by the time any client sees the new round in realtime,
-- its fragments already exist.
create or replace function start_snippers_round(room_id_input uuid, puzzle_id_input uuid, round_input int)
returns void
language plpgsql
security definer
as $$
begin
  if not is_room_host(room_id_input) then
    raise exception 'Only the host can start a round';
  end if;
  if not exists (select 1 from rooms where id = room_id_input and game_mode = 'snippers') then
    raise exception 'Not a Snippers room';
  end if;

  update rooms
  set current_puzzle_id = puzzle_id_input,
      status = 'playing',
      round = round_input,
      round_started_at = now(),
      played_puzzle_ids = array_append(played_puzzle_ids, puzzle_id_input)
  where id = room_id_input;

  perform deal_snippers(room_id_input);
end;
$$;

-- My fragments this round — or, once the round is revealed, everyone's
-- (with who held them), for the lie check.
create or replace function get_snippers(room_id_input uuid, locale_input text default 'nl')
returns table (pos int, fragment_text text, holder_id uuid)
language plpgsql
security definer
as $$
declare
  r rooms%rowtype;
  fragment_locale text;
begin
  if not is_room_member(room_id_input) then
    raise exception 'Not a member of this room';
  end if;

  select * into r from rooms where id = room_id_input;
  fragment_locale := snippers_locale(r.current_puzzle_id, locale_input);

  return query
  select a.position, f.text, a.player_id
  from snipper_assignments a
  join puzzle_fragments f
    on f.puzzle_id = r.current_puzzle_id and f.locale = fragment_locale and f.position = a.position
  where a.room_id = room_id_input
    and a.round = r.round
    and (
      r.status in ('revealed', 'finished')
      or is_own_player(a.player_id)
      or exists (
        select 1 from snipper_peeks pk
        where pk.room_id = room_id_input and pk.round = r.round
          and pk.position = a.position and is_own_player(pk.player_id)
      )
    )
  order by a.position;
end;
$$;

-- The 3 options per fragment for the solve screen — never which one is right.
-- (Return type grew a column for the cheat card: create or replace can't
-- change that, so drop first.)
drop function if exists get_snippers_options(uuid, text);
create or replace function get_snippers_options(room_id_input uuid, locale_input text default 'nl')
returns table (pos int, choices text[], struck int)
language plpgsql
security definer
as $$
declare
  puzzle uuid;
  current_round int;
begin
  if not is_room_member(room_id_input) then
    raise exception 'Not a member of this room';
  end if;

  select current_puzzle_id, round into puzzle, current_round from rooms where id = room_id_input;

  -- struck: the wrong option my cheat card crossed out, if it's on this fragment.
  return query
  select f.position, f.options,
    (select (f.correct_option + 1 + c.seed) % 3
     from snipper_cheats c
     where c.room_id = room_id_input and c.round = current_round
       and c.position = f.position and is_own_player(c.player_id)
     limit 1)
  from puzzle_fragments f
  where f.puzzle_id = puzzle and f.locale = snippers_locale(puzzle, locale_input)
  order by f.position;
end;
$$;

-- Asking: who may ask whom, one open question at a time, and the coin goes
-- into escrow (taken now, paid to the target on answer, refunded on
-- expiry). Classic rooms: a target is meaningless, so it's cleared.
create or replace function snippers_question_rules()
returns trigger
language plpgsql
security definer
as $$
declare
  mode text;
  target_room uuid;
  target_spectator boolean;
  balance int;
begin
  select game_mode into mode from rooms where id = new.room_id;
  if mode is distinct from 'snippers' then
    new.target_player_id := null;
    new.is_whisper := false;
    return new;
  end if;

  if new.target_player_id is null or new.target_player_id = new.player_id then
    raise exception 'Choose another player to ask';
  end if;
  select room_id, is_spectator into target_room, target_spectator
  from players where id = new.target_player_id;
  if target_room is distinct from new.room_id or target_spectator then
    raise exception 'That player is not playing this round';
  end if;
  if (select is_spectator from players where id = new.player_id) then
    raise exception 'Spectators cannot ask';
  end if;

  if exists (
    select 1 from questions
    where room_id = new.room_id and round = new.round
      and player_id = new.player_id and answer is null
  ) then
    raise exception 'Wait for your open question first' using errcode = 'SN001';
  end if;

  -- Chaos card "freeze": no asking for 30 seconds.
  if exists (
    select 1 from snipper_card_plays
    where room_id = new.room_id and round = new.round and card = 'freeze'
      and target_player_id = new.player_id and created_at > now() - interval '30 seconds'
  ) then
    raise exception 'You are frozen' using errcode = 'SN003';
  end if;

  select coins into balance from players where id = new.player_id for update;
  if coalesce(balance, 0) < 1 then
    raise exception 'No coins left' using errcode = 'CN001';
  end if;

  -- Chaos card "whisper": paid on top of the question's own escrow coin.
  if new.is_whisper then
    if exists (
      select 1 from snipper_card_plays
      where room_id = new.room_id and round = new.round and player_id = new.player_id and card = 'whisper'
    ) then
      raise exception 'Card already played this round' using errcode = 'SN004';
    end if;
    insert into snipper_card_plays (room_id, round, player_id, card, target_player_id, question_id, was_free)
    values (
      new.room_id, new.round, new.player_id, 'whisper', new.target_player_id, new.id,
      pay_for_snippers_card(new.room_id, new.round, new.player_id, 'whisper', 1)
    );
  end if;

  perform set_config('app.player_privileged_update', 'on', true);
  update players set coins = coins - 1 where id = new.player_id;
  return new;
end;
$$;

drop trigger if exists snippers_question_rules on questions;
create trigger snippers_question_rules
  before insert on questions
  for each row execute function snippers_question_rules();

-- Answers are final in Snippers (the lie check after the reveal compares
-- them to the fragments, so they can't be quietly corrected afterwards).
create or replace function snippers_freeze_answer()
returns trigger
language plpgsql
security definer
as $$
begin
  if old.target_player_id is not null and old.answer is not null then
    new.answer := old.answer;
  end if;
  return new;
end;
$$;

drop trigger if exists snippers_freeze_answer on questions;
create trigger snippers_freeze_answer
  before update on questions
  for each row execute function snippers_freeze_answer();

-- Releases the escrowed coin: to the target once they answer, back to the
-- asker if the question expired.
create or replace function snippers_settle_question_coin()
returns trigger
language plpgsql
security definer
as $$
begin
  if new.target_player_id is null or old.answer is not null or new.answer is null then
    return new;
  end if;

  perform set_config('app.player_privileged_update', 'on', true);
  if new.answer = 'expired' then
    update players set coins = coins + 1 where id = new.player_id;
  else
    update players set coins = coins + 1 where id = new.target_player_id;
  end if;
  return new;
end;
$$;

drop trigger if exists snippers_settle_question_coin on questions;
create trigger snippers_settle_question_coin
  after update of answer on questions
  for each row execute function snippers_settle_question_coin();

-- The target answers from their own fragments. 'irrelevant'/'custom' are
-- classic-mode answers and not offered here.
drop policy if exists "target answers snippers question" on questions;
create policy "target answers snippers question" on questions for update
  using (target_player_id is not null and is_own_player(target_player_id))
  with check (answer is null or answer in ('yes', 'no', 'not_mine'));

-- An unanswered question older than 30 seconds can be taken back by its
-- asker, refunding the coin (see snippers_settle_question_coin).
create or replace function expire_snippers_question(question_id_input uuid)
returns void
language plpgsql
security definer
as $$
declare
  q questions%rowtype;
begin
  select * into q from questions where id = question_id_input for update;
  if not found or q.target_player_id is null or not is_own_player(q.player_id) then
    raise exception 'Not your question';
  end if;
  if q.answer is not null then
    return;
  end if;
  if q.created_at > now() - interval '30 seconds' then
    raise exception 'Give them a moment to answer' using errcode = 'SN002';
  end if;

  update questions set answer = 'expired', answered_at = now() where id = question_id_input;
end;
$$;

-- A solve attempt: one option index (0-2) per fragment, graded here. All 6
-- right wins the round on the spot (+100, logged, revealed); anything less
-- costs the attempt a coin. Locks the room row so two simultaneous winning
-- attempts can't both win.
create or replace function submit_snippers_solution(
  player_id_input uuid, locale_input text, choices_input int[]
)
returns int
language plpgsql
security definer
as $$
declare
  r rooms%rowtype;
  me players%rowtype;
  fragment_locale text;
  correct int;
  puzzle_title text;
  puzzle_difficulty text;
begin
  if not is_own_player(player_id_input) then
    raise exception 'Can only solve as yourself';
  end if;
  if coalesce(array_length(choices_input, 1), 0) <> 6 then
    raise exception 'Pick an option for every fragment';
  end if;

  select * into me from players where id = player_id_input for update;
  select * into r from rooms where id = me.room_id for update;
  if r.game_mode <> 'snippers' or r.status <> 'playing' then
    raise exception 'This round is not open';
  end if;
  if me.is_spectator then
    raise exception 'Spectators cannot solve';
  end if;
  if me.coins < 1 then
    raise exception 'No coins left' using errcode = 'CN001';
  end if;

  fragment_locale := snippers_locale(r.current_puzzle_id, locale_input);
  select count(*) into correct
  from puzzle_fragments f
  where f.puzzle_id = r.current_puzzle_id and f.locale = fragment_locale
    and f.correct_option = choices_input[f.position];

  insert into snipper_attempts (room_id, round, player_id, correct_count)
  values (r.id, r.round, player_id_input, correct);

  if correct < 6 then
    perform set_config('app.player_privileged_update', 'on', true);
    update players set coins = coins - 1 where id = player_id_input;
    return correct;
  end if;

  perform award_player_score(player_id_input, 100);

  select coalesce(pt.title, pt_nl.title), p.difficulty into puzzle_title, puzzle_difficulty
  from puzzles p
  left join puzzle_translations pt on pt.puzzle_id = p.id and pt.locale = locale_input
  left join puzzle_translations pt_nl on pt_nl.puzzle_id = p.id and pt_nl.locale = 'nl'
  where p.id = r.current_puzzle_id;

  insert into case_log (
    room_id, round, puzzle_title, difficulty, outcome, solver_name, solver_user_id, questions_asked
  )
  values (
    r.id, r.round, coalesce(puzzle_title, ''), puzzle_difficulty, 'solved', me.name, me.user_id,
    (select count(*) from questions where room_id = r.id and round = r.round and answer is distinct from 'expired')
  )
  on conflict (room_id, round) do nothing;

  update rooms set status = 'revealed' where id = r.id;
  return correct;
end;
$$;

-- When a Snippers round closes (solved or out of time), every coin still
-- in a purse is worth 5 points — being asked a lot pays off even if
-- someone else solved it.
create or replace function snippers_coin_bonus()
returns trigger
language plpgsql
security definer
as $$
declare
  p record;
begin
  if new.game_mode = 'snippers' and old.status = 'playing' and new.status = 'revealed' then
    for p in select id, coins from players where room_id = new.id and not is_spectator and coins > 0 loop
      perform award_player_score(p.id, p.coins * 5);
    end loop;
  end if;
  return new;
end;
$$;

drop trigger if exists snippers_coin_bonus on rooms;
create trigger snippers_coin_bonus
  after update on rooms
  for each row execute function snippers_coin_bonus();

-- "Gelogen!": after the reveal, flag an answer that contradicts the
-- answerer's fragment. Once more than half of the other (non-spectator)
-- players flagged it, the lie is confirmed and the answerer loses 50.
create or replace function flag_snippers_lie(question_id_input uuid, voter_id_input uuid)
returns void
language plpgsql
security definer
as $$
declare
  q questions%rowtype;
  r rooms%rowtype;
  flags int;
  voters int;
begin
  if not is_own_player(voter_id_input) then
    raise exception 'Can only flag as yourself';
  end if;

  select * into q from questions where id = question_id_input for update;
  if not found or q.target_player_id is null then
    raise exception 'Not a Snippers answer';
  end if;
  select * into r from rooms where id = q.room_id;
  if r.status not in ('revealed', 'finished') or q.round <> r.round then
    raise exception 'Lies can only be flagged right after the reveal';
  end if;
  if q.answer not in ('yes', 'no', 'not_mine') or q.target_player_id = voter_id_input then
    raise exception 'This answer cannot be flagged';
  end if;
  if not player_belongs_to_room(voter_id_input, q.room_id) then
    raise exception 'Not a member of this room';
  end if;

  insert into snipper_lie_flags (question_id, voter_id, room_id)
  values (question_id_input, voter_id_input, q.room_id)
  on conflict do nothing;

  if q.lie_confirmed then
    return;
  end if;

  select count(*) into flags from snipper_lie_flags where question_id = question_id_input;
  select count(*) into voters from players
  where room_id = q.room_id and not is_spectator and id <> q.target_player_id;

  if flags * 2 > voters then
    perform set_config('app.question_privileged_update', 'on', true);
    update questions set lie_confirmed = true where id = question_id_input;
    perform award_player_score(q.target_player_id, -50);
  end if;
end;
$$;

revoke execute on function award_player_score(uuid, int) from public, anon, authenticated;
revoke execute on function deal_snippers(uuid) from public, anon, authenticated;

-- Plays a chaos card that isn't tied to a question (whisper is played by
-- asking with is_whisper, see snippers_question_rules).
create or replace function play_snippers_card(
  player_id_input uuid, card_input text, target_player_id_input uuid default null
)
returns void
language plpgsql
security definer
as $$
declare
  me players%rowtype;
  r rooms%rowtype;
  target players%rowtype;
  stolen int;
  free boolean;
begin
  if not is_own_player(player_id_input) then
    raise exception 'Can only play cards as yourself';
  end if;
  if card_input not in ('burglary', 'freeze', 'cheat') then
    raise exception 'Unknown card';
  end if;

  select * into me from players where id = player_id_input for update;
  select * into r from rooms where id = me.room_id;
  if r.game_mode <> 'snippers' or r.status <> 'playing' then
    raise exception 'This round is not open';
  end if;
  if me.is_spectator then
    raise exception 'Spectators cannot play cards';
  end if;
  if exists (
    select 1 from snipper_card_plays
    where room_id = r.id and round = r.round and player_id = me.id and card = card_input
  ) then
    raise exception 'Card already played this round' using errcode = 'SN004';
  end if;

  if card_input in ('burglary', 'freeze') then
    select * into target from players where id = target_player_id_input;
    if not found or target.room_id <> r.id or target.is_spectator or target.id = me.id then
      raise exception 'Choose another player';
    end if;
  end if;

  if card_input = 'burglary' then
    select a.position into stolen
    from snipper_assignments a
    where a.room_id = r.id and a.round = r.round and a.player_id = target.id
      and not exists (
        select 1 from snipper_peeks pk
        where pk.room_id = r.id and pk.round = r.round and pk.player_id = me.id and pk.position = a.position
      )
    order by random()
    limit 1;
    if stolen is null then
      raise exception 'Nothing left to steal from this player' using errcode = 'SN005';
    end if;
  end if;

  free := pay_for_snippers_card(r.id, r.round, me.id, card_input);

  insert into snipper_card_plays (room_id, round, player_id, card, target_player_id, was_free)
  values (r.id, r.round, me.id, card_input, case when card_input = 'cheat' then null else target.id end, free);

  if card_input = 'burglary' then
    insert into snipper_peeks (room_id, round, player_id, position) values (r.id, r.round, me.id, stolen);
  elsif card_input = 'cheat' then
    insert into snipper_cheats (room_id, round, player_id, position, seed)
    values (r.id, r.round, me.id, 1 + floor(random() * 6)::int, floor(random() * 2)::int);
  end if;
end;
$$;

revoke execute on function pay_for_snippers_card(uuid, int, uuid, text, int) from public, anon, authenticated;
