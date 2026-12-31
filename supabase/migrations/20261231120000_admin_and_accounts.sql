-- Detective Nights: admin panel, official cases as data, accounts.
--
-- Run AFTER 20261230120000_product_evolution.sql. Additive and safe to re-run.
--
--   1. One way to write an official case, used by cases.sql and the panel
--   2. Admin panel: drafts, review, publishing, weekly planning, reports
--   3. Accounts: keep your things when you link an email, delete everything

begin;
set local lock_timeout = '10s';

-- ===========================================================================
-- 1. Writing an official case
-- ===========================================================================

-- Set by anything done in the panel. cases.sql then leaves the case alone, so
-- loading the files again never undoes someone's work.
alter table puzzles add column if not exists panel_edited_at timestamptz;
create unique index if not exists puzzles_weekly_monday on puzzles (publish_at)
  where kind = 'weekly' and retired_at is null and publish_at is not null;
create index if not exists puzzle_votes_user_id_idx on puzzle_votes (user_id);
create index if not exists players_user_id_idx on players (user_id);

-- The older rules only looked at the admins table; is_admin() (see the previous
-- migration) also wants a session with an email address behind it.
do $$
declare
  p record;
begin
  for p in select tablename, policyname from pg_policies where schemaname = 'public' and policyname like 'admins write %' loop
    execute format('alter policy %I on %I using ((select is_admin())) with check ((select is_admin()))', p.policyname, p.tablename);
  end loop;
end $$;

create or replace function texts_of(list jsonb) returns text[]
language sql immutable as $$
  select coalesce(array_agg(value order by ordinality), '{}') from jsonb_array_elements_text(coalesce(list, '[]')) with ordinality;
$$;
create or replace function ints_of(list jsonb) returns int[]
language sql immutable as $$
  select coalesce(array_agg(value::int order by ordinality), '{}') from jsonb_array_elements_text(coalesce(list, '[]')) with ordinality;
$$;

-- What has to be true before a case can be shown to players. The panel and
-- `npm run cases:check` look at much more; this is the part that would break
-- the game. Returns null when it's fine, or the first problem in Dutch.
create or replace function case_problem(data jsonb) returns text
language plpgsql immutable as $$
declare
  loc text;
  c jsonb;
  t jsonb;
  kind text := data ->> 'kind';
  theory text := case when data ->> 'kind' = 'weekly' then 'theory' else 'questions' end;
  n int;
begin
  if kind is null or kind not in ('classic', 'witness', 'weekly') then return 'Soort zaak ontbreekt'; end if;
  if coalesce(data ->> 'slug', '') !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(data ->> 'slug') > 60 then return 'Het adres (slug) klopt niet'; end if;
  if coalesce(data ->> 'difficulty', '') not in ('easy', 'medium', 'hard') then return 'Moeilijkheid ontbreekt'; end if;
  if coalesce(data ->> 'mood', '') not in ('mild', 'dark', 'intense') then return 'Sfeer ontbreekt'; end if;
  if coalesce((data ->> 'minutes')::int, 0) not between 3 and 60 then return 'Speelduur moet 3 tot 60 minuten zijn'; end if;
  if (data ->> 'familyFriendly')::boolean and data ->> 'mood' <> 'mild' then return 'Geschikt voor kinderen kan alleen bij een luchtige zaak'; end if;
  foreach loc in array array['nl', 'en'] loop
    c := data -> loc;
    if coalesce(trim(c ->> 'title'), '') = '' or coalesce(trim(c ->> 'scenario'), '') = '' or coalesce(trim(c ->> 'solution'), '') = '' then
      return format('Titel, verhaal of oplossing ontbreekt (%s)', loc);
    end if;
    if jsonb_array_length(coalesce(c -> 'hints', '[]')) not between 2 and 3 then return format('Er zijn 2 of 3 hints nodig (%s)', loc); end if;
    if kind = 'classic' then
      select count(*) into n from jsonb_array_elements(coalesce(c -> 'facts', '[]')) f where f ->> 'kind' = 'core';
      if n not between 2 and 4 then return format('Er zijn 2 tot 4 kernfeiten nodig (%s)', loc); end if;
    else
      if jsonb_array_length(coalesce(c -> theory, '[]')) <> 3 then return format('Er zijn precies 3 reconstructievragen nodig (%s)', loc); end if;
      for t in select value from jsonb_array_elements(c -> theory) loop
        if coalesce(trim(t ->> 'prompt'), '') = '' or jsonb_array_length(coalesce(t -> 'options', '[]')) <> 4
           or coalesce((t ->> 'correct')::int, -1) not between 0 and 3 then
          return format('Een reconstructievraag mist opties of het juiste antwoord (%s)', loc);
        end if;
        if kind = 'weekly' and jsonb_array_length(coalesce(t -> 'proof', '[]')) = 0 then return format('Een onderdeel heeft geen bewijs (%s)', loc); end if;
      end loop;
    end if;
    if kind = 'witness' and jsonb_array_length(coalesce(c -> 'statements', '[]')) <> 8 then return format('Er zijn precies 8 verklaringen nodig (%s)', loc); end if;
    if kind = 'weekly' and jsonb_array_length(coalesce(c -> 'questions', '[]')) < 12 then return format('Er zijn minstens 12 vragen nodig (%s)', loc); end if;
  end loop;
  if kind <> 'classic' and
     (select jsonb_agg(jsonb_build_array(v -> 'correct', v -> 'proof')) from jsonb_array_elements(data -> 'nl' -> theory) v)
     is distinct from (select jsonb_agg(jsonb_build_array(v -> 'correct', v -> 'proof')) from jsonb_array_elements(data -> 'en' -> theory) v) then
    return 'De juiste antwoorden zijn in het Nederlands en Engels niet gelijk';
  end if;
  if kind = 'weekly' then
    if (select jsonb_agg(v -> 'answer') from jsonb_array_elements(data -> 'nl' -> 'questions') v)
       is distinct from (select jsonb_agg(v -> 'answer') from jsonb_array_elements(data -> 'en' -> 'questions') v) then
      return 'De ja/nee-antwoorden zijn in het Nederlands en Engels niet gelijk';
    end if;
    n := jsonb_array_length(data -> 'nl' -> 'questions');
    if exists (select 1 from jsonb_array_elements(data -> 'nl' -> 'theory') v, unnest(ints_of(v -> 'proof')) x where x not between 0 and n - 1) then
      return 'Een bewijs verwijst naar een vraag die niet bestaat';
    end if;
  end if;
  return null;
end $$;

create or replace function official_pack(theme_nl text, kind_input text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t uuid;
  p uuid;
  -- Witness and weekly cases live in unpublished packs: their texts are then
  -- only reachable through the functions that guard them.
  theme text := case when kind_input = 'classic' then theme_nl else 'Mysterie' end;
  names text[] := case kind_input when 'witness' then array['Getuigen', 'Witnesses'] when 'weekly' then array['Zaak van de Week', 'Case of the Week']
    else case theme_nl when 'Crime' then array['Misdaad', 'Crime'] when 'Sci-Fi' then array['Sciencefiction', 'Science fiction']
      when 'Mysterie' then array['Mysterie', 'Mystery'] when 'Spionage' then array['Spionage', 'Espionage'] else array[theme_nl, theme_nl] end end;
  theme_en text := case theme when 'Mysterie' then 'Mystery' when 'Spionage' then 'Espionage' else theme end;
  pack_slug text := 'official-' || case when kind_input = 'classic' then lower(theme_nl) else kind_input end;
begin
  select theme_id into t from theme_translations where locale = 'nl' and lower(name) = lower(theme);
  if t is null then
    insert into themes default values returning id into t;
    insert into theme_translations (theme_id, locale, name, status) values (t, 'nl', theme, 'reviewed'), (t, 'en', theme_en, 'reviewed');
  end if;
  -- Never into a player's pack, even if one got hold of this address.
  update story_packs set slug = 'pack-' || slug || '-' || left(id::text, 8) where slug = pack_slug and is_community;
  insert into story_packs (slug, theme_id, is_published) values (pack_slug, t, kind_input = 'classic')
  on conflict (slug) do update set theme_id = excluded.theme_id, is_published = excluded.is_published returning id into p;
  insert into story_pack_translations (pack_id, locale, name, status) values (p, 'nl', names[1], 'reviewed'), (p, 'en', names[2], 'reviewed')
  on conflict (pack_id, locale) do update set name = excluded.name;
  return p;
end $$;

-- `data` has the shape of a case in content/cases. Matched by id, then slug,
-- then (for a rewritten old case) its old Dutch title. Votes and "seen"
-- history stay. A playtested label earned in the database is kept.
create or replace function write_case(data jsonb, id_input uuid default null) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  problem text := case_problem(data);
  c uuid := id_input;
  k text := data ->> 'kind';
  loc text;
  pack uuid;
begin
  if problem is not null then
    raise exception '%', problem using errcode = 'PC002';
  end if;
  perform set_config('app.puzzle_privileged_update', 'on', true);
  if c is null then
    select id into c from puzzles where slug = data ->> 'slug';
  end if;
  if c is null and data ? 'legacyTitle' then
    select p.id into c from puzzles p join puzzle_translations pt on pt.puzzle_id = p.id and pt.locale = 'nl'
    where pt.title = data ->> 'legacyTitle' and not p.is_community and p.slug is null limit 1;
  end if;
  pack := official_pack(data ->> 'theme', k);
  if c is null then
    insert into puzzles (pack_id, difficulty) values (pack, data ->> 'difficulty') returning id into c;
  end if;
  update puzzles set slug = data ->> 'slug', kind = k, pack_id = pack, difficulty = data ->> 'difficulty', mood = data ->> 'mood',
    minutes = (data ->> 'minutes')::int, family_friendly = coalesce((data ->> 'familyFriendly')::boolean, false),
    content_tags = texts_of(data -> 'tags'), is_open = k = 'classic' and coalesce((data ->> 'open')::boolean, false),
    review_status = case when review_status = 'playtested' then review_status else 'edited' end
  where id = c;

  delete from case_facts where puzzle_id = c;
  delete from witness_statements where puzzle_id = c;
  delete from theory_questions where puzzle_id = c;
  delete from weekly_questions where puzzle_id = c;
  foreach loc in array array['nl', 'en'] loop
    insert into puzzle_translations (puzzle_id, locale, title, scenario, solution, hint, status)
    values (c, loc, data #>> array[loc, 'title'], data #>> array[loc, 'scenario'], data #>> array[loc, 'solution'], data #>> array[loc, 'hints', '0'], 'reviewed')
    on conflict (puzzle_id, locale) do update set title = excluded.title, scenario = excluded.scenario, solution = excluded.solution,
      hint = excluded.hint, status = excluded.status;
    insert into case_facts (puzzle_id, locale, position, kind, text)
    select c, loc, row_number() over (order by grp, n) - 1, kind, body from (
      select 0 as grp, ordinality as n, value ->> 'kind' as kind, value ->> 'text' as body
      from jsonb_array_elements(case when k = 'classic' then data -> loc -> 'facts' else '[]' end) with ordinality
      union all
      select 1, ordinality, 'hint', value from jsonb_array_elements_text(data -> loc -> 'hints') with ordinality) notes;
    if k = 'witness' then
      insert into witness_statements (puzzle_id, locale, position, role, text)
      select c, loc, ordinality - 1, value ->> 'role', value ->> 'text' from jsonb_array_elements(data -> loc -> 'statements') with ordinality;
    end if;
    if k <> 'classic' then
      insert into theory_questions (puzzle_id, locale, position, prompt, options, correct, proof)
      select c, loc, ordinality - 1, value ->> 'prompt', texts_of(value -> 'options'), (value ->> 'correct')::int, ints_of(value -> 'proof')
      from jsonb_array_elements(data -> loc -> case when k = 'weekly' then 'theory' else 'questions' end) with ordinality;
    end if;
    if k = 'weekly' then
      insert into weekly_questions (puzzle_id, locale, position, text, answer, reply, unlocked_by)
      select c, loc, ordinality - 1, value ->> 'text', value ->> 'answer', value ->> 'reply', ints_of(data -> 'unlocks' -> (ordinality - 1)::text)
      from jsonb_array_elements(data -> loc -> 'questions') with ordinality;
    end if;
  end loop;
  perform set_config('app.puzzle_privileged_update', 'off', true);
  return c;
end $$;

create or replace function monday_morning(day date) returns timestamptz
language sql stable as $$ select (day + time '06:00') at time zone 'Europe/Amsterdam'; $$;

-- Used by supabase/content/cases.sql.
create or replace function import_case(data jsonb) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c uuid;
  day timestamptz := monday_morning((data ->> 'publishOn')::date);
begin
  select id into c from puzzles where slug = data ->> 'slug';
  if exists (select 1 from puzzles where id = c and panel_edited_at is not null) then
    return 'overgeslagen (aangepast in het beheerpaneel)';
  end if;
  c := write_case(data, c);
  -- Someone may have planned another case on this Monday in the panel.
  if exists (select 1 from puzzles where kind = 'weekly' and publish_at = day and retired_at is null and id <> c) then
    day := null;
  end if;
  update puzzles set retired_at = null, publish_at = day, weekly_number = (data ->> 'number')::int where id = c;
  return 'geladen';
end $$;

-- Official cases that left the files leave the rotation too, unless they were
-- made or changed in the panel. Nothing is deleted: rooms may still be on it.
create or replace function retire_missing_cases(slugs text[]) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  update puzzles set retired_at = now(), is_open = false
  where not is_community and retired_at is null and panel_edited_at is null and (slug is null or not slug = any (slugs));
  get diagnostics n = row_count;
  return n;
end $$;

-- ===========================================================================
-- 2. Admin panel
-- ===========================================================================
-- Changes are written in a draft first. Players only see them after "publish",
-- which checks the case and keeps the previous version.

create table if not exists case_drafts (
  id uuid primary key default gen_random_uuid(),
  puzzle_id uuid unique references puzzles (id) on delete cascade,
  data jsonb not null,
  status text not null default 'writing' check (status in ('writing', 'review')),
  note text not null default '' check (char_length(note) <= 2000),
  version int not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  check (pg_column_size(data) < 200000)
);
create table if not exists case_versions (
  id uuid primary key default gen_random_uuid(),
  puzzle_id uuid not null references puzzles (id) on delete cascade,
  data jsonb not null,
  replaced_at timestamptz not null default now()
);
create index if not exists case_versions_puzzle_idx on case_versions (puzzle_id, replaced_at desc);
create table if not exists admin_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  admin_id uuid references auth.users (id) on delete set null,
  action text not null,
  target text not null default ''
);
alter table case_drafts enable row level security;
alter table case_versions enable row level security;
alter table admin_log enable row level security;

create or replace function require_admin() returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not is_admin() then
    raise exception 'Alleen voor beheerders' using errcode = 'AD403';
  end if;
end $$;
create or replace function log_admin(action_input text, target_input text) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into admin_log (admin_id, action, target) values (auth.uid(), action_input, coalesce(target_input, ''));
$$;

-- A case as the panel and the files know it.
create or replace function read_case(c uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object(
      'kind', p.kind, 'slug', p.slug, 'difficulty', p.difficulty, 'mood', p.mood, 'minutes', p.minutes,
      'theme', (select tt.name from theme_translations tt where tt.theme_id = sp.theme_id and tt.locale = 'nl'),
      'number', p.weekly_number, 'publishOn', to_char(p.publish_at at time zone 'Europe/Amsterdam', 'YYYY-MM-DD')))
    || jsonb_build_object('familyFriendly', p.family_friendly, 'tags', to_jsonb(p.content_tags), 'open', p.is_open)
    || (select coalesce(jsonb_object_agg(pt.locale, jsonb_build_object(
          'title', pt.title, 'scenario', pt.scenario, 'solution', pt.solution,
          'hints', (select coalesce(jsonb_agg(f.text order by f.position), '[]') from case_facts f where f.puzzle_id = c and f.locale = pt.locale and f.kind = 'hint'))
        || case p.kind
          when 'classic' then jsonb_build_object('facts', (select coalesce(jsonb_agg(jsonb_build_object('kind', f.kind, 'text', f.text) order by f.position), '[]')
              from case_facts f where f.puzzle_id = c and f.locale = pt.locale and f.kind <> 'hint'))
          when 'witness' then jsonb_build_object(
            'statements', (select coalesce(jsonb_agg(jsonb_build_object('role', w.role, 'text', w.text) order by w.position), '[]') from witness_statements w where w.puzzle_id = c and w.locale = pt.locale),
            'questions', (select coalesce(jsonb_agg(jsonb_build_object('prompt', t.prompt, 'options', to_jsonb(t.options), 'correct', t.correct) order by t.position), '[]') from theory_questions t where t.puzzle_id = c and t.locale = pt.locale))
          else jsonb_build_object(
            'questions', (select coalesce(jsonb_agg(jsonb_build_object('text', w.text, 'answer', w.answer, 'reply', w.reply) order by w.position), '[]') from weekly_questions w where w.puzzle_id = c and w.locale = pt.locale),
            'theory', (select coalesce(jsonb_agg(jsonb_build_object('prompt', t.prompt, 'options', to_jsonb(t.options), 'correct', t.correct, 'proof', to_jsonb(t.proof)) order by t.position), '[]') from theory_questions t where t.puzzle_id = c and t.locale = pt.locale))
          end), '{}')
        from puzzle_translations pt where pt.puzzle_id = c and pt.locale in ('nl', 'en'))
    || case when p.kind = 'weekly' then jsonb_build_object('unlocks', (
        select coalesce(jsonb_object_agg(w.position::text, to_jsonb(w.unlocked_by)), '{}') from weekly_questions w where w.puzzle_id = c and w.locale = 'nl' and w.unlocked_by <> '{}'))
      else '{}' end
  from puzzles p join story_packs sp on sp.id = p.pack_id where p.id = c;
$$;

create or replace function case_state(p puzzles) returns text
language sql stable as $$
  select case when p.suspended_at is not null then 'suspended' when p.retired_at is not null then 'offline'
    when p.review_status not in ('edited', 'playtested') then 'offline'
    when p.kind = 'weekly' and p.publish_at is null then 'unplanned'
    when p.kind = 'weekly' and p.publish_at > now() then 'planned' else 'live' end;
$$;

create or replace function admin_overview() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform require_admin();
  return jsonb_build_object(
    'openReports', (select count(*) from reports where resolved_at is null),
    'drafts', (select count(*) from case_drafts where status = 'writing'),
    'inReview', (select count(*) from case_drafts where status = 'review'),
    'live', (select count(*) from puzzles p where not is_community and case_state(p) = 'live'),
    'weeklyUntil', (select to_char(max(publish_at) at time zone 'Europe/Amsterdam', 'YYYY-MM-DD') from puzzles where kind = 'weekly' and retired_at is null and suspended_at is null),
    'weeklyAhead', (select count(*) from puzzles p where kind = 'weekly' and case_state(p) = 'planned'),
    'weeklyUnplanned', (select count(*) from puzzles p where kind = 'weekly' and case_state(p) = 'unplanned'),
    'totals', (select coalesce(jsonb_object_agg(metric, total), '{}') from (
        select metric, sum(count) as total from metrics_daily where day > current_date - 7 group by metric) m));
end $$;

create or replace function admin_list_cases(kind_input text default null, state_input text default null, search_input text default '', offset_input int default 0)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform require_admin();
  return (
    with rows as (
      select p.id as puzzle_id, d.id as draft_id, p.kind, p.slug, coalesce(d.data #>> '{nl,title}', pt.title) as title, case_state(p) as state,
        p.review_status, p.difficulty, p.is_open, p.publish_at, d.status as draft_status,
        (select count(*) from reports r where r.puzzle_id = p.id and r.resolved_at is null) as reports, p.created_at
      from puzzles p left join puzzle_translations pt on pt.puzzle_id = p.id and pt.locale = 'nl' left join case_drafts d on d.puzzle_id = p.id
      where not p.is_community
      union all
      select null, d.id, d.data ->> 'kind', d.data ->> 'slug', coalesce(nullif(d.data #>> '{nl,title}', ''), 'Zonder titel'), 'new',
        'draft', d.data ->> 'difficulty', false, null, d.status, 0, d.updated_at
      from case_drafts d where d.puzzle_id is null),
    hits as (
      select * from rows where (kind_input is null or kind = kind_input)
        and (state_input is null or state = state_input or (state_input = 'draft' and draft_id is not null) or (state_input = 'reported' and reports > 0))
        and (search_input = '' or title ilike '%' || search_input || '%' or slug ilike '%' || search_input || '%'))
    select jsonb_build_object('total', (select count(*) from hits), 'items', coalesce((
      select jsonb_agg(jsonb_build_object('puzzleId', puzzle_id, 'draftId', draft_id, 'kind', kind, 'slug', slug, 'title', title, 'state', state,
          'reviewStatus', review_status, 'difficulty', difficulty, 'open', is_open, 'publishAt', publish_at, 'draftStatus', draft_status, 'reports', reports))
      from (select * from hits order by (draft_id is null), (state = 'offline'), publish_at desc nulls last, title limit 50 offset greatest(offset_input, 0)) page), '[]')));
end $$;

create or replace function admin_get_case(puzzle_id_input uuid default null, draft_id_input uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  c uuid := puzzle_id_input;
  d case_drafts%rowtype;
  p puzzles%rowtype;
begin
  perform require_admin();
  if draft_id_input is not null then
    select * into d from case_drafts where id = draft_id_input;
    c := d.puzzle_id;
  else
    select * into d from case_drafts where puzzle_id = c;
  end if;
  select * into p from puzzles where id = c and not is_community;
  if d.id is null and p.id is null then
    return null;
  end if;
  return jsonb_build_object(
    'puzzleId', p.id, 'live', case when p.id is not null then read_case(p.id) end,
    'state', case when p.id is null then 'new' else case_state(p) end, 'reviewStatus', p.review_status, 'publishAt', p.publish_at,
    'draft', case when d.id is not null then jsonb_build_object('id', d.id, 'data', d.data, 'status', d.status, 'note', d.note, 'version', d.version, 'updatedAt', d.updated_at) end,
    'inUse', (select count(*) from rooms where current_puzzle_id = p.id and status <> 'finished') + (select count(*) from weekly_progress where puzzle_id = p.id),
    'versions', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'replacedAt', v.replaced_at, 'data', v.data)), '[]')
        from (select * from case_versions where puzzle_id = p.id order by replaced_at desc limit 10) v),
    'playtests', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'group', t.group_label, 'players', t.players, 'solved', t.solved, 'minutes', t.minutes, 'fair', t.felt_fair, 'notes', t.notes) order by t.created_at), '[]')
        from case_playtests t where t.puzzle_id = p.id));
end $$;

create or replace function admin_save_draft(data_input jsonb, draft_id_input uuid default null, puzzle_id_input uuid default null, version_input int default null, note_input text default '')
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  d case_drafts%rowtype;
begin
  perform require_admin();
  if jsonb_typeof(data_input) <> 'object' or coalesce(data_input ->> 'kind', '') not in ('classic', 'witness', 'weekly') then
    raise exception 'Onbekende zaak' using errcode = 'PC002';
  end if;
  select * into d from case_drafts where id = draft_id_input or (draft_id_input is null and puzzle_id = puzzle_id_input) for update;
  if d.id is null and draft_id_input is not null then
    raise exception 'Dit concept is intussen gepubliceerd of weggegooid. Kopieer je tekst en laad de pagina opnieuw.' using errcode = 'AD409';
  end if;
  if d.id is null then
    if puzzle_id_input is not null and not exists (select 1 from puzzles where id = puzzle_id_input and not is_community) then
      raise exception 'Onbekende zaak' using errcode = 'PC002';
    end if;
    insert into case_drafts (puzzle_id, data, note, updated_by) values (puzzle_id_input, data_input, coalesce(note_input, ''), auth.uid()) returning * into d;
  else
    if d.version is distinct from version_input then
      raise exception 'Iemand anders heeft dit concept intussen aangepast. Laad de pagina opnieuw.' using errcode = 'AD409';
    end if;
    update case_drafts set data = data_input, note = coalesce(note_input, ''), version = version + 1, updated_at = now(), updated_by = auth.uid()
    where id = d.id returning * into d;
  end if;
  return jsonb_build_object('id', d.id, 'version', d.version);
end $$;

create or replace function admin_set_draft_status(draft_id_input uuid, status_input text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform require_admin();
  update case_drafts set status = status_input, updated_at = now() where id = draft_id_input;
end $$;

drop function if exists admin_discard_draft(uuid);
create or replace function admin_discard_draft(draft_id_input uuid, version_input int) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  d case_drafts%rowtype;
begin
  perform require_admin();
  select * into d from case_drafts where id = draft_id_input for update;
  if d.id is null then
    return;
  end if;
  if d.version is distinct from version_input then
    raise exception 'Iemand anders heeft dit concept intussen aangepast. Laad de pagina opnieuw.' using errcode = 'AD409';
  end if;
  delete from case_drafts where id = d.id;
  perform log_admin('concept weggegooid', d.data ->> 'slug');
end $$;

create or replace function admin_publish_draft(draft_id_input uuid, version_input int) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  d case_drafts%rowtype;
  c uuid;
begin
  perform require_admin();
  select * into d from case_drafts where id = draft_id_input for update;
  if d.id is null then
    raise exception 'Dit concept bestaat niet meer' using errcode = 'AD404';
  end if;
  if d.version <> version_input then
    raise exception 'Iemand anders heeft dit concept intussen aangepast. Laad de pagina opnieuw.' using errcode = 'AD409';
  end if;
  if exists (select 1 from puzzles where slug = d.data ->> 'slug' and id is distinct from d.puzzle_id) then
    raise exception 'Er bestaat al een zaak met dit adres' using errcode = 'PC002';
  end if;
  if d.puzzle_id is not null then
    if (select kind from puzzles where id = d.puzzle_id) <> d.data ->> 'kind' then
      raise exception 'Het soort zaak kan niet veranderen' using errcode = 'PC002';
    end if;
    insert into case_versions (puzzle_id, data) values (d.puzzle_id, read_case(d.puzzle_id));
  end if;
  c := write_case(d.data, d.puzzle_id);
  -- A new case goes live right away, except a weekly one: that needs a Monday.
  update puzzles set panel_edited_at = now(), retired_at = case when d.puzzle_id is null then null else retired_at end where id = c;
  delete from case_drafts where id = d.id;
  perform log_admin('gepubliceerd', d.data ->> 'slug');
  return c;
end $$;

create or replace function admin_set_case_state(puzzle_id_input uuid, action_input text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  p puzzles%rowtype;
begin
  perform require_admin();
  select * into p from puzzles where id = puzzle_id_input and not is_community for update;
  if p.id is null then
    raise exception 'Onbekende zaak' using errcode = 'AD404';
  end if;
  if action_input = 'online' then
    if case_problem(read_case(p.id)) is not null then
      raise exception '%', case_problem(read_case(p.id)) using errcode = 'PC002';
    end if;
    if p.kind = 'weekly' and exists (select 1 from puzzles where kind = 'weekly' and publish_at = p.publish_at and retired_at is null and id <> p.id) then
      p.publish_at := null;
    end if;
    update puzzles set retired_at = null, suspended_at = null, publish_at = p.publish_at, panel_edited_at = now(),
      review_status = case when review_status = 'playtested' then review_status else 'edited' end where id = p.id;
  elsif action_input = 'offline' then
    update puzzles set retired_at = now(), panel_edited_at = now() where id = p.id;
  elsif action_input in ('open', 'closed') then
    update puzzles set is_open = action_input = 'open' and kind = 'classic', panel_edited_at = now() where id = p.id;
  else
    raise exception 'Onbekende actie';
  end if;
  perform log_admin(action_input, p.slug);
end $$;

-- day_input null: take it off the calendar.
create or replace function admin_schedule(puzzle_id_input uuid, day_input date) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  p puzzles%rowtype;
begin
  perform require_admin();
  select * into p from puzzles where id = puzzle_id_input and kind = 'weekly' for update;
  if p.id is null then
    raise exception 'Onbekende weekzaak' using errcode = 'AD404';
  end if;
  if p.publish_at <= now() and p.retired_at is null and exists (select 1 from weekly_progress where puzzle_id = p.id) then
    raise exception 'Deze weekzaak is al gespeeld. Haal hem offline als hij weg moet.' using errcode = 'PC002';
  end if;
  if day_input is not null and extract(isodow from day_input) <> 1 then
    raise exception 'Een weekzaak begint op maandag' using errcode = 'PC002';
  end if;
  if exists (select 1 from puzzles where kind = 'weekly' and publish_at = monday_morning(day_input) and retired_at is null and id <> p.id) then
    raise exception 'Op die maandag staat al een zaak' using errcode = 'PC002';
  end if;
  update puzzles set publish_at = monday_morning(day_input), panel_edited_at = now(),
    weekly_number = case when day_input is null then weekly_number else coalesce(weekly_number, (select max(weekly_number) + 1 from puzzles where kind = 'weekly'), 1) end
  where id = p.id;
  perform log_admin('ingepland', p.slug || ' ' || coalesce(day_input::text, 'geen datum'));
end $$;

create or replace function admin_weekly_plan() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform require_admin();
  return (select coalesce(jsonb_agg(jsonb_build_object('puzzleId', p.id, 'title', pt.title, 'difficulty', p.difficulty, 'number', p.weekly_number, 'state', case_state(p),
      'day', to_char(p.publish_at at time zone 'Europe/Amsterdam', 'YYYY-MM-DD'),
      'started', (select count(*) from weekly_progress w where w.puzzle_id = p.id),
      'finished', (select count(*) from weekly_progress w where w.puzzle_id = p.id and w.finished_at is not null),
      'solved', (select count(*) from weekly_progress w where w.puzzle_id = p.id and w.solved)) order by p.publish_at nulls last), '[]')
    from puzzles p left join puzzle_translations pt on pt.puzzle_id = p.id and pt.locale = 'nl'
    where p.kind = 'weekly' and p.retired_at is null and (p.publish_at is null or p.publish_at > now() - interval '60 days'));
end $$;

create or replace function admin_add_playtest(puzzle_id_input uuid, group_input text, players_input int, solved_input boolean, minutes_input int default null, fair_input boolean default null, notes_input text default null)
returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform require_admin();
  insert into case_playtests (puzzle_id, group_label, players, solved, minutes, felt_fair, notes)
  values (puzzle_id_input, trim(group_input), players_input, solved_input, minutes_input, fair_input, nullif(trim(notes_input), ''));
  if (select count(*) from case_playtests where puzzle_id = puzzle_id_input) >= 3 then
    update puzzles set review_status = 'playtested' where id = puzzle_id_input and review_status = 'edited';
  end if;
end $$;
create or replace function admin_remove_playtest(id_input uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare c uuid;
begin
  perform require_admin();
  delete from case_playtests where id = id_input returning puzzle_id into c;
  if (select count(*) from case_playtests where puzzle_id = c) < 3 then
    update puzzles set review_status = 'edited' where id = c and review_status = 'playtested';
  end if;
end $$;

-- Reports about the same thing are one item: that's one decision.
create or replace function admin_list_reports(open_input boolean default true, offset_input int default 0) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform require_admin();
  return (
    with items as (
      select r.kind, r.target_id, min(r.created_at) as first_at, max(r.created_at) as last_at, count(*) as n, max(r.resolved_at) as resolved_at, max(r.resolution) as resolution,
        (array_agg(r.snapshot order by r.created_at desc))[1] as snapshot, (array_agg(r.puzzle_id))[1] as puzzle_id, (array_agg(r.pack_id))[1] as pack_id,
        jsonb_agg(jsonb_build_object('reason', r.reason, 'note', r.note, 'at', r.created_at) order by r.created_at desc) as details
      from reports r where (r.resolved_at is null) = open_input group by r.kind, r.target_id)
    select jsonb_build_object('total', (select count(*) from items), 'items', coalesce((select jsonb_agg(jsonb_build_object(
        'kind', i.kind, 'targetId', i.target_id, 'count', i.n, 'firstAt', i.first_at, 'lastAt', i.last_at, 'resolution', i.resolution, 'snapshot', i.snapshot, 'details', i.details,
        'puzzleId', i.puzzle_id, 'packId', coalesce(i.pack_id, p.pack_id), 'community', p.is_community, 'private', p.is_private,
        'offline', coalesce(p.suspended_at is not null or p.retired_at is not null, sp.suspended_at is not null, false),
        'content', (select jsonb_build_object('title', pt.title, 'scenario', pt.scenario, 'solution', pt.solution) from puzzle_translations pt where pt.puzzle_id = i.puzzle_id order by pt.locale desc limit 1)))
      from (select * from items order by (snapshot is null), first_at limit 30 offset greatest(offset_input, 0)) i
      left join puzzles p on p.id = i.puzzle_id left join story_packs sp on sp.id = i.pack_id), '[]')));
end $$;

-- action: dismiss (nothing wrong; put it back if it went offline), remove
-- (take it offline), fixed (it's been corrected).
create or replace function admin_resolve_report(kind_input text, target_id_input uuid, action_input text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform require_admin();
  if action_input not in ('dismiss', 'remove', 'fixed') then
    raise exception 'Onbekende actie';
  end if;
  perform set_config('app.puzzle_privileged_update', 'on', true);
  if kind_input = 'case' then
    update puzzles set
      suspended_at = case when action_input = 'remove' then coalesce(suspended_at, now()) end,
      cleared_at = case when action_input = 'remove' then cleared_at else now() end
    where id = target_id_input;
  elsif kind_input = 'pack' then
    update story_packs set
      suspended_at = case when action_input = 'remove' then coalesce(suspended_at, now()) end,
      cleared_at = case when action_input = 'remove' then cleared_at else now() end,
      is_published = case when action_input = 'remove' then false when suspended_at is not null then true else is_published end
    where id = target_id_input and is_community;
  end if;
  perform set_config('app.puzzle_privileged_update', 'off', true);
  update reports set resolved_at = now(), resolved_by = auth.uid(),
    resolution = case action_input when 'dismiss' then 'dismissed' when 'remove' then 'removed' else 'fixed' end
  where kind = kind_input and target_id = target_id_input and resolved_at is null;
  perform log_admin('melding: ' || action_input, kind_input || ' ' || target_id_input);
end $$;

-- ===========================================================================
-- 3. Accounts
-- ===========================================================================
-- Signing in with an email code starts a new user; Supabase doesn't move what
-- the anonymous session had. So the anonymous side leaves a one-time ticket,
-- and whoever shows it after signing in receives everything: a new account and
-- a second device that already played both keep it all.

create table if not exists account_handovers (
  from_user uuid primary key references auth.users (id) on delete cascade,
  secret_hash text not null,
  expires_at timestamptz not null default now() + interval '1 day'
);
alter table account_handovers enable row level security;

create or replace function start_handover() returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  secret text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if auth.uid() is null or not coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    return null;
  end if;
  insert into account_handovers (from_user, secret_hash) values (auth.uid(), encode(sha256(secret::bytea), 'hex'))
  on conflict (from_user) do update set secret_hash = excluded.secret_hash, expires_at = excluded.expires_at;
  return secret;
end $$;

create or replace function finish_handover(secret_input text) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := auth.uid();
  old uuid;
  my_pack uuid;
  old_pack uuid;
begin
  if me is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, true) then
    raise exception 'Session required';
  end if;
  delete from account_handovers where secret_hash = encode(sha256(secret_input::bytea), 'hex') and expires_at > now() returning from_user into old;
  if old is null or old = me then
    return false;
  end if;
  perform set_config('app.puzzle_privileged_update', 'on', true);
  perform set_config('app.player_privileged_update', 'on', true);

  update players set user_id = me where user_id = old;
  update case_log set solver_user_id = me where solver_user_id = old;
  update case_log set narrator_user_id = me where narrator_user_id = old;
  insert into seen_cases (user_id, puzzle_id, source, seen_at) select me, puzzle_id, source, seen_at from seen_cases where user_id = old
  on conflict (user_id, puzzle_id) do update set seen_at = greatest(seen_cases.seen_at, excluded.seen_at);
  -- Both started the same case: keep whichever got furthest.
  delete from weekly_progress a using weekly_progress b
  where a.user_id = me and b.user_id = old and a.puzzle_id = b.puzzle_id and a.finished_at is null
    and (b.finished_at is not null or (b.attempts, cardinality(b.asked)) > (a.attempts, cardinality(a.asked)));
  update weekly_progress a set user_id = me where a.user_id = old and not exists (select 1 from weekly_progress b where b.user_id = me and b.puzzle_id = a.puzzle_id);
  update puzzle_votes a set user_id = me where a.user_id = old and not exists (select 1 from puzzle_votes b where b.user_id = me and b.puzzle_id = a.puzzle_id);
  update pack_favorites a set user_id = me where a.user_id = old and not exists (select 1 from pack_favorites b where b.user_id = me and b.pack_id = a.pack_id);
  update reports a set reporter = me where a.reporter = old and not exists (select 1 from reports b where b.reporter = me and b.kind = a.kind and b.target_id = a.target_id);
  insert into profiles (id, display_name) select me, display_name from profiles where id = old on conflict (id) do nothing;

  select id into my_pack from story_packs where slug = 'private-' || me and created_by = me;
  select id into old_pack from story_packs where slug = 'private-' || old and created_by = old;
  if old_pack is not null and my_pack is null then
    update story_packs set slug = 'private-' || me where id = old_pack;
  elsif old_pack is not null then
    update puzzles set pack_id = my_pack where pack_id = old_pack;
  end if;
  update puzzles set created_by = me where created_by = old;
  update story_packs set created_by = me where created_by = old and id is distinct from (case when my_pack is not null then old_pack end);

  perform set_config('app.puzzle_privileged_update', 'off', true);
  perform set_config('app.player_privileged_update', 'off', true);
  delete from auth.users where id = old and is_anonymous;
  return true;
end $$;

-- Supabase's sign-in log also mentions the address. Searching that log can take
-- long, so it's not done while someone waits but in the nightly cleanup.
create table if not exists erased_accounts (
  user_id uuid primary key,
  erased_at timestamptz not null default now()
);
alter table erased_accounts enable row level security;

-- Deletes the caller and everything of theirs. For an account, the email has
-- to be typed: a stray click or a borrowed phone isn't enough.
create or replace function delete_my_account(email_input text default null) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := auth.uid();
  mail text;
begin
  select email into mail from auth.users where id = me for update;
  if not found then
    raise exception 'Session required';
  end if;
  if mail is not null and lower(trim(coalesce(email_input, ''))) <> lower(mail) then
    raise exception 'Dit is niet het e-mailadres van dit account' using errcode = 'AC001';
  end if;

  perform set_config('app.puzzle_privileged_update', 'on', true);
  -- A case someone else is playing right now can't disappear under them. It
  -- loses its maker and its links at once; the text follows within two days,
  -- when that room is long gone (cleanup_old_traces).
  update puzzles p set created_by = null, share_token = null, retired_at = now()
  where p.created_by = me and (
    exists (select 1 from rooms r where p.id in (r.current_puzzle_id, r.queued_puzzle_id))
    or exists (select 1 from questions q where q.puzzle_id = p.id)
    or exists (select 1 from guesses g where g.puzzle_id = p.id)
    or exists (select 1 from hints h where h.puzzle_id = p.id));
  update story_packs sp set created_by = null, is_published = false, suspended_at = now(), slug = 'verwijderd-' || sp.id
  where sp.created_by = me and exists (select 1 from puzzles p where p.pack_id = sp.id and p.created_by is null);
  perform set_config('app.puzzle_privileged_update', 'off', true);

  -- Everything else hangs off the user and goes along: seats (which hands over
  -- the host or Narrator role), names, statistics, memory, votes, favourites,
  -- own cases and packs, the email address and every session.
  delete from auth.users where id = me;
  if mail is not null then
    insert into erased_accounts (user_id) values (me) on conflict do nothing;
  end if;
  perform bump_metric(case when mail is null then 'anonymous_erased' else 'account_deleted' end);
end $$;

-- Empty packs of deleted accounts, and their traces in the sign-in log.
create or replace function cleanup_deleted_accounts() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from story_packs sp where sp.is_community and sp.created_by is null and sp.slug like 'verwijderd-%'
    and not exists (select 1 from puzzles p where p.pack_id = sp.id);
  delete from account_handovers where expires_at < now();
  delete from admin_log where at < now() - interval '1 year';
  begin
    delete from auth.audit_log_entries l using erased_accounts e where l.payload ->> 'actor_id' = e.user_id::text;
    delete from erased_accounts;
  exception when insufficient_privilege or undefined_table then
    raise warning 'The sign-in log could not be cleaned: %', sqlerrm;
  end;
end $$;
select cron.unschedule(jobid) from cron.job where jobname = 'cleanup-deleted-accounts';
select cron.schedule('cleanup-deleted-accounts', '41 4 * * *', $$select cleanup_deleted_accounts();$$);

-- ===========================================================================
-- Older functions and tables, brought up to the same standard
-- ===========================================================================
-- Deleting a room, a player or a case makes Postgres look for rows pointing
-- at it. Without an index every one of those looks is a scan of the whole
-- table, times every player in every room the hourly cleanup removes.
create index if not exists questions_player_id_idx on questions (player_id);
create index if not exists questions_puzzle_id_idx on questions (puzzle_id);
create index if not exists guesses_player_id_idx on guesses (player_id);
create index if not exists guesses_puzzle_id_idx on guesses (puzzle_id);
create index if not exists hints_player_id_idx on hints (player_id);
create index if not exists hints_puzzle_id_idx on hints (puzzle_id);
create index if not exists chat_messages_player_id_idx on chat_messages (player_id);
create index if not exists chat_message_reactions_player_id_idx on chat_message_reactions (player_id);
create index if not exists case_log_puzzle_id_idx on case_log (puzzle_id);
create index if not exists case_log_solver_user_id_idx on case_log (solver_user_id);
create index if not exists case_log_narrator_user_id_idx on case_log (narrator_user_id);
create index if not exists round_secrets_saboteur_id_idx on round_secrets (saboteur_id);
create index if not exists round_accusations_voter_id_idx on round_accusations (voter_id);
create index if not exists round_accusations_target_id_idx on round_accusations (target_id);
create index if not exists board_items_question_id_idx on board_items (question_id);
create index if not exists board_items_created_by_idx on board_items (created_by);
create index if not exists board_connections_from_item_id_idx on board_connections (from_item_id);
create index if not exists board_connections_to_item_id_idx on board_connections (to_item_id);
create index if not exists board_connections_created_by_idx on board_connections (created_by);
create index if not exists rooms_queued_puzzle_id_idx on rooms (queued_puzzle_id);
create index if not exists room_facts_puzzle_id_idx on room_facts (puzzle_id);
create index if not exists witness_hands_puzzle_id_idx on witness_hands (puzzle_id);
create index if not exists witness_votes_puzzle_id_idx on witness_votes (puzzle_id);
create index if not exists witness_tries_puzzle_id_idx on witness_tries (puzzle_id);

-- A function that runs with the owner's rights must not depend on the search
-- path of whoever calls it. The ones from schema.sql didn't set it.
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.proowner = current_user::regrole
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) setting where setting like 'search_path=%')
  loop
    execute format('alter function %s set search_path = public, pg_temp', f);
  end loop;
end $$;

-- Only the hourly job needs this one.
revoke execute on function cleanup_stale_rooms() from public, anon, authenticated;

-- ===========================================================================
-- Permissions
-- ===========================================================================
do $$
declare
  f text;
begin
  -- Internal: only from other functions or the SQL editor.
  foreach f in array array[
    'texts_of(jsonb)', 'ints_of(jsonb)', 'case_problem(jsonb)', 'official_pack(text, text)', 'write_case(jsonb, uuid)', 'import_case(jsonb)', 'retire_missing_cases(text[])',
    'monday_morning(date)', 'require_admin()', 'log_admin(text, text)', 'read_case(uuid)', 'case_state(puzzles)', 'cleanup_deleted_accounts()'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  -- Needs a session (and checks for itself who it is).
  foreach f in array array[
    'admin_overview()', 'admin_list_cases(text, text, text, int)', 'admin_get_case(uuid, uuid)', 'admin_save_draft(jsonb, uuid, uuid, int, text)',
    'admin_set_draft_status(uuid, text)', 'admin_discard_draft(uuid, int)', 'admin_publish_draft(uuid, int)', 'admin_set_case_state(uuid, text)',
    'admin_schedule(uuid, date)', 'admin_weekly_plan()', 'admin_add_playtest(uuid, text, int, boolean, int, boolean, text)', 'admin_remove_playtest(uuid)',
    'admin_list_reports(boolean, int)', 'admin_resolve_report(text, uuid, text)', 'start_handover()', 'finish_handover(text)', 'delete_my_account(text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

commit;
