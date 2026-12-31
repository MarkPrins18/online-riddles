#!/usr/bin/env bash
# A complete local database: Supabase in Docker, then schema.sql, the
# migrations and the cases, in the same order as a real project gets them.
# Everything in it is thrown away and rebuilt. Needs Docker and psql.
set -euo pipefail
cd "$(dirname "$0")/.."
cli="npx --yes supabase@3.8.0 --workdir tests/db/stack"
$cli stop --no-backup >/dev/null 2>&1 || true
$cli start -x studio,imgproxy,edge-runtime,logflare,vector,storage-api,postgres-meta,supavisor
db="postgresql://postgres:postgres@127.0.0.1:54322/postgres"
for file in supabase/schema.sql supabase/migrations/*.sql supabase/content/cases.sql; do
  echo "$file"
  PGOPTIONS="-c client_min_messages=warning" psql "$db" -v ON_ERROR_STOP=1 -q -o /dev/null -f "$file"
done
echo
echo "Klaar. Zet dit in je omgeving voor npm run test:db en npm run test:load:"
$cli status -o env 2>/dev/null | sed -n \
  -e 's/^API_URL=/TEST_SUPABASE_URL=/p' \
  -e 's/^ANON_KEY=/TEST_SUPABASE_ANON_KEY=/p' \
  -e 's/^SERVICE_ROLE_KEY=/TEST_SUPABASE_SERVICE_KEY=/p' | tee tests/db/stack/.env
