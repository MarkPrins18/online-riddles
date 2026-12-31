This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## What's in here

| Page | What it is |
| --- | --- |
| `/` | Start a room, or tell a case at the table. Includes a small playable case. |
| `/room/[code]` | Lobby, game, reveal and results. Classic (one Narrator) and Witnesses (experimental). |
| `/cases`, `/cases/[slug]` | Public cases to tell with one phone. The solution is only fetched when you become the Narrator. |
| `/weekly` | Case of the Week: solo, fixed questions and answers, with an archive. |
| `/admin` | For whoever runs the site (Dutch only): cases, weekly planning, reports. |
| `/create`, `/private/[token]` | Your own cases, only reachable through a secret link. |

## Database

Run these in the Supabase SQL editor, in this order. All of them can be run
again safely.

1. `supabase/schema.sql`: tables, access rules and functions
2. `supabase/migrations/*.sql`: in order of their file name
3. `supabase/content/cases.sql`: the official cases (generated, see below)

Updating a live site, and going back: [`docs/UITROL.md`](docs/UITROL.md)
(Dutch). In short: database first, then the app.

## Official cases

The cases start as JSON in `content/cases/`, and the database is filled from
there. From then on there are two ways to change one:

- in `/admin`: draft, review, publish. A case that was ever published from the
  panel belongs to the panel: `cases.sql` skips it from then on.
- in the files, for a whole batch at once. Both ways go through the same check.

The quality bar, the file format and the review steps are in
[`content/README.md`](content/README.md).

```bash
npm run cases:check   # checks every case and prints an overview
npm run cases:build   # writes supabase/content/cases.sql
```

The Case of the Week publishes itself on its Monday; `/admin` shows how many are
left and warns below four. Players can report cases, packs, chat messages and
names. Three separate reports for something harmful take a player-made case
offline until an admin decides.

## Numbers

`select * from metrics_overview;` gives daily totals (rooms started, cases
solved, second evenings, shares, ...). Only counts: no players, rooms or devices.

## Tests

```bash
npm test              # unit and component tests
npm run db:local      # a complete throwaway database (needs Docker and psql)
npm run test:db       # rules, access and races, against that database
npm run test:load -- 50 5 8 8   # 50 rooms of 5 people at a human pace
```

`test:db` and `test:load` only run against localhost. They need
`TEST_SUPABASE_URL`, `TEST_SUPABASE_ANON_KEY` and `TEST_SUPABASE_SERVICE_KEY`;
`db:local` prints them and writes them to `tests/db/stack/.env`. `test:db`
takes the official cases offline as one of its tests, so load
`supabase/content/cases.sql` again if you want to play on that database.

## Older import tools (story packs)

Official cases no longer go through these tools (see above). They still work for
adding a separate themed pack, either via the CLI script or the admin API — both share the
same validation and upsert logic (`lib/admin/importPuzzlePack.ts`), so
re-running the same file is safe: pack metadata is updated in place and
duplicate `(pack, title)` pairs are skipped.

**Script** (needs `SUPABASE_SERVICE_ROLE_KEY` in `.env.local`):

```bash
npm run puzzles:import -- packs/example-pack.json
```

**Snippers fragments** (needed before a puzzle can be dealt in Snippers
mode; the pack must already be imported):

```bash
npm run fragments:import -- packs/fragments/*.json
```

Each file in `packs/fragments/` gives 6 fragments per puzzle (matched by
its Dutch title), per locale, each with 3 solve-screen options and the
index of the right one.

**API** (`POST /api/admin/puzzles`, needs `ADMIN_IMPORT_SECRET` in
`.env.local`):

```bash
curl -X POST http://localhost:3000/api/admin/puzzles \
  -H "x-admin-secret: $ADMIN_IMPORT_SECRET" \
  -H "Content-Type: application/json" \
  --data @packs/example-pack.json
```

See [`packs/example-pack.json`](packs/example-pack.json) for the JSON
shape. `GET /api/admin/puzzles` (same header) lists packs with their
puzzle counts and publish state.

## Abuse prevention: anonymous sign-in rate limiting

Every per-player/per-room rate limit in [`supabase/schema.sql`](supabase/schema.sql)
(`enforce_rate_limit`, covering chat messages, hints, questions, guesses,
board items, new player joins, community puzzle submissions, and votes) is
keyed to a Supabase Auth identity. Since anonymous sign-in (`signInAnonymously()`,
see `lib/supabase/authSession.ts`) is free and instant, a script can defeat
any of these limits by simply signing in again before each burst — and it
can do that with a direct call to Supabase's own Auth REST endpoint, so no
amount of code in this repo can close that gap on its own.

The fix has to live in the Supabase project itself: in the **Supabase
Dashboard → your project → Authentication → Rate Limits**, set a per-IP
limit on anonymous sign-ins. A starting value of **30 sign-ins per hour per
IP** comfortably covers a real burst (a group of friends joining a room
from the same wifi/NAT within a few minutes) while leaving a scripted
abuser with nowhere near enough sign-ins per hour to make identity-cycling
worthwhile. Treat this as a tunable knob — adjust it based on real usage
once the app has traffic.

This closes the most likely abuse pattern (a script hammering sign-ins
from one IP) but isn't a guarantee against an attacker spread across many
IPs. A CAPTCHA (e.g. Cloudflare Turnstile) in front of `signInAnonymously()`
would raise that bar further, at the cost of a new dependency and changes
to the several places that call `ensureAnonymousSession()` automatically
on page load — not done here, worth revisiting only if the simple rate
limit proves insufficient in practice.

## Monitoring & error tracking

Server and client errors are always logged as structured JSON (via Next's
`instrumentation.ts`/`instrumentation-client.ts` hooks), so any hosting
platform that captures stdout/stderr (Vercel, Fly, ...) already gives you
searchable error logs with no setup.

To also get alerting, stack traces, and a dashboard, add a
[Sentry](https://sentry.io) project and set:

```bash
SENTRY_DSN=...              # server-side
NEXT_PUBLIC_SENTRY_DSN=...  # client-side
```

Leave both empty and the app runs exactly as before — Sentry is a no-op
until a DSN is configured. See `.env.example` for the full list of env
vars, and `app/error.tsx`/`app/global-error.tsx` for the user-facing
fallback UI shown when a page crashes.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Optional Google Analytics 4

Set `NEXT_PUBLIC_GA4_MEASUREMENT_ID` to the GA4 Web stream's `G-…` ID at build
time. Leave it unset to keep analytics off. No GTM container or Measurement
Protocol API secret is used. **Before rollout, turn off Enhanced measurement
in GA4's Web stream**, and leave Google Signals and advertising off: this
integration sends its own page views and one aggregate `create_room` event
after a successful room creation. Visits with query parameters or fragments
are not tracked on initial load. Only the external referring site's origin
is sent, so URL-level campaign attribution is intentionally limited.

The tag isn't loaded until consent. Next's separate root layouts isolate the
tracked homepage/community index from the game, profile, and other routes:
switching roots loads a fresh document. GA events use only the allowlisted
page URL (no query or hash), static title and external referrer origin. Room
codes, player details, and chat are not included. Ensure the site’s privacy
notice and deployment settings match the GA4 stream before activation.

Test with a separate web stream: confirm no Google requests before consent,
after rejecting and after withdrawal; confirm one page view per measured
navigation after accepting; create a test room and verify one `create_room`
without any room data; verify the room loads as a distinct document without
Google requests, and verify an event in GA4 Realtime. Repeat for both languages.
