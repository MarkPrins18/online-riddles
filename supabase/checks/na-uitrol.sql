-- Alleen lezen. Plak dit in de SQL Editor NA de migraties en cases.sql.
-- Vergelijk 6 tot en met 9 met de uitkomst van voor-uitrol.sql: die getallen
-- mogen niet lager zijn.
select * from (
  select 1 as nr, 'Zaken live (verwacht: 104 klassiek, 6 Getuigen, 18 weekzaken)' as controle,
    (select string_agg(kind || ' ' || n, ', ' order by kind) from (select kind, count(*) as n from puzzles where slug is not null and retired_at is null and not is_community group by kind) k) as uitkomst
  union all
  select 2, 'Weekzaak van nu', coalesce((select slug from puzzles where kind = 'weekly' and publish_at <= now() and retired_at is null order by publish_at desc limit 1), 'STOP: geen')
  union all
  select 3, 'Alle tabellen zijn afgeschermd (RLS)',
    case when exists (select 1 from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity) then 'STOP' else 'goed' end
  union all
  select 4, 'Bezoekers kunnen geen oplossingen lezen',
    case when not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'puzzle_translations_public' and column_name = 'solution')
      and not exists (select 1 from puzzle_translations_public where hint is not null)
      and not exists (select 1 from pg_policies where schemaname = 'public' and tablename in ('puzzle_translations', 'case_facts', 'weekly_questions', 'theory_questions', 'witness_statements') and qual = 'true')
      then 'goed' else 'STOP' end
  union all
  select 5, 'Opruimtaken gepland',
    case when (select count(*) from cron.job where jobname in ('cleanup-stale-rooms', 'cleanup-old-traces', 'cleanup-deleted-accounts')) = 3 then 'goed' else 'STOP' end
  union all
  select 6, 'Accounts met e-mailadres', (select count(*)::text from auth.users where email is not null)
  union all
  select 7, 'Raadsels van spelers', (select count(*)::text from puzzles where is_community)
  union all
  select 8, 'Officiële raadsels (hoger dan eerst; oude staan offline, niet weg)', (select count(*)::text from puzzles where not is_community)
  union all
  select 9, 'Stemmen, favorieten, statistieken',
    (select count(*) from puzzle_votes)::text || ' / ' || (select count(*) from pack_favorites)::text || ' / ' || (select count(*) from player_stats)::text
  union all
  select 10, 'Beheerders', (select count(*)::text from admins)
) x order by nr;
