-- Alleen lezen. Plak dit in de SQL Editor VOOR de migraties en bewaar de uitkomst.
-- Elke regel moet "goed" zeggen; bij "STOP" eerst uitzoeken, niet doorgaan.
select * from (
  select 1 as nr, 'Dit is de database van Detective Nights' as controle,
    case when to_regclass('public.puzzles') is not null and to_regclass('public.rooms') is not null then 'goed' else 'STOP: verkeerd project' end as uitkomst
  union all
  select 2, 'Het laatste schema.sql staat erop (o.a. Snippers en munten)',
    case when to_regprocedure('public.get_snippers(uuid,text)') is not null or exists (select 1 from pg_proc where proname = 'get_snippers') then 'goed' else 'STOP: draai eerst supabase/schema.sql' end
  union all
  select 3, 'pg_cron staat aan',
    case when exists (select 1 from pg_extension where extname = 'pg_cron') then 'goed' else 'STOP: zet pg_cron aan bij Database > Extensions' end
  union all
  select 4, 'Aantal kamers van het laatste uur (kies een rustig moment)', (select count(*)::text from rooms where created_at > now() - interval '1 hour')
  union all
  select 5, 'Accounts met e-mailadres', (select count(*)::text from auth.users where email is not null)
  union all
  select 6, 'Raadsels van spelers', (select count(*)::text from puzzles where is_community)
  union all
  select 7, 'Officiële raadsels', (select count(*)::text from puzzles where not is_community)
  union all
  select 8, 'Stemmen, favorieten, statistieken',
    (select count(*) from puzzle_votes)::text || ' / ' || (select count(*) from pack_favorites)::text || ' / ' || (select count(*) from player_stats)::text
) x order by nr;
