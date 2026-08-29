# lantern

First-party analytics SDK for Next.js: pageviews, custom events, session replay, and click heatmaps. You bring your own Supabase — the browser never talks to it. Each app posts to its own `/api/analytics` route, which writes with the service-role key and tags every row with a `project` name (`core`, `sedona`, …).

```
Browser → your /api/analytics (POST) → your Supabase (service role)
lantern dashboard (localhost) reads the same tables (read-only)
```

You own the data. Setup is one command (`lantern init`) and the data has a place to live (`lantern dashboard`).

## Features

- Pageviews + durations with `sendBeacon` (fallback to `fetch`)
- Custom events (`tracker.trackEvent`) with dot.case names
- Attribution (UTM params + landing page) and optional `userId`
- Session rollups (`analytics_sessions`) with device / browser / OS / screen
- Geo + IP from hosting / proxy headers
- Optional session replay (rrweb chunks)
- Optional click + scroll-depth heatmaps
- Honors Do Not Track; optional IP anonymization; EU/EEA/UK IPs never stored
- `lantern` CLI: `init`, `migrate`, `doctor`, `dashboard`
- Local read-only dashboard (overview, sessions, events, heatmap overlay, replay player)

## Quick start

From your Next.js (App Router) project:

```bash
npx lantern            # guided setup wizard (recommended)
```

Running `npx lantern` with no command on a real terminal lights an animated
`lantern` wordmark, then walks the whole setup for you: it scaffolds the route,
provider, `next.config`, and `.env.example`; prompts for your Supabase URL and
service-role key and writes them to `.env.local` (never `NEXT_PUBLIC_`); applies
the schema (or waits while you paste it into the Supabase SQL editor); runs the
same checks as `doctor`; and offers to open the dashboard. It skips the scaffold
and migrate steps if lantern is already wired in. A failed schema apply stops
the wizard instead of continuing to doctor.

Prefer to drive it yourself? Every step is still its own command:

```bash
npx lantern init       # scaffold route + provider + next.config + .env.example
# paste ANALYTICS_SUPABASE_URL and ANALYTICS_SUPABASE_SERVICE_ROLE_KEY into .env.local
npx lantern migrate    # create the tables in your Supabase project
npx lantern doctor     # verify every piece is wired up
npx lantern dashboard  # explore your data at http://127.0.0.1:4321
npx lantern menu       # arrow-key launcher for the commands above
```

Non-TTY / CI falls back to `--help` so scripts never hang. Pass `--yes` to run the
wizard non-interactively (it then requires credentials to already be set, and
skips the closing dashboard prompt). `--help` prints the reference; `--no-banner`
skips the splash.

`init` asks for a `project` slug and whether to enable replay / heatmaps (arrow-key
Yes/No, or pass `--project`, `--replay`, `--heatmaps`, `--yes`). It installs `lantern` (and `rrweb`
if you enable replay), writes `app/api/analytics/route.ts`, adds a
`components/lantern-analytics.tsx` provider, wraps your root layout, sets
`transpilePackages: ['lantern']`, and drops a `.env.example`.

### CLI reference

| Command | What it does |
|---|---|
| `lantern` | Guided setup wizard (TTY): animated splash, then scaffold → credentials → migrate → doctor → dashboard |
| `lantern menu` | Arrow-key launcher for the individual commands |
| `lantern init` | Scaffold the route, provider, `next.config`, and `.env.example` |
| `lantern migrate` | Apply [`sql/schema.sql`](sql/schema.sql) via `psql`/`DATABASE_URL` (then verifies every table is reachable), or guide you to the Supabase SQL editor (`--print`, `--dry-run`, `--db-url`) |
| `lantern doctor` | Check env vars, route, provider mount, `transpilePackages`, that `replay`/`heatmaps` flags match on both sides, and that every required table is actually reachable via Supabase |
| `lantern dashboard` | Start a localhost read-only dashboard (`--port`, `--no-open`) |

## Manual install

If you prefer to wire it up by hand instead of `lantern init`:

```bash
npm install lantern
# if you enable replay:
npm install rrweb
```

### Next.js 16+ / Turbopack

```ts
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['lantern'],
};

export default nextConfig;
```

`lantern init` adds `transpilePackages` for you. If you are installing from a local
`file:` path during development and Turbopack cannot resolve it, alias the package
**source** to your checkout:

```ts
turbopack: {
  resolveAlias: {
    'lantern/server': '/absolute/path/to/lantern/src/server.ts',
    'lantern': '/absolute/path/to/lantern/src/index.ts',
  },
}
```

## Database

`npx lantern migrate` creates the tables from [`sql/schema.sql`](sql/schema.sql). If a
`DATABASE_URL` / `ANALYTICS_SUPABASE_DB_URL` is set and `psql` is installed it applies
them directly, then confirms every table is actually reachable before reporting success;
otherwise it links you to the Supabase SQL editor (or `--print` the SQL). Skip this if the
target project already has these tables **and** was migrated with a schema version that
includes the `GRANT` statements below.

The schema also `GRANT`s each table to `service_role` explicitly. Supabase now requires
this for every role — including `service_role` — before a table is reachable through the
Data API at all, regardless of RLS. A table can exist, have correct data, and still be
invisible to `createAnalyticsHandler` if this grant is missing; `lantern doctor` checks
for exactly that.

Env vars in the consuming app:

```
ANALYTICS_SUPABASE_URL=https://<project>.supabase.co
ANALYTICS_SUPABASE_SERVICE_ROLE_KEY=<service role, never NEXT_PUBLIC_>
```

## Wire it up

`npx lantern init` generates everything below automatically. This section documents
what it writes, for reference or manual setup.

### 1. API route

`src/app/api/analytics/route.ts` (or `app/api/analytics/route.ts`):

```ts
import { createAnalyticsHandler } from 'lantern/server';

export const { POST } = createAnalyticsHandler({
  supabaseUrl: process.env.ANALYTICS_SUPABASE_URL!,
  supabaseServiceRoleKey: process.env.ANALYTICS_SUPABASE_SERVICE_ROLE_KEY!,
  project: 'your-project-name', // tags every row
  replay: true,                 // opt-in
  heatmaps: true,               // opt-in
  anonymizeIp: true,            // opt-in: truncate stored IPs (see Privacy)
});
```

`project` must be unique per site. The dashboard filters on this field.

### 2. Provider

Root `layout.tsx`:

```tsx
import { AnalyticsProvider, AnalyticsPageTracker } from 'lantern';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AnalyticsProvider options={{ replay: true, heatmaps: true }}>
          <AnalyticsPageTracker />
          {children}
        </AnalyticsProvider>
      </body>
    </html>
  );
}
```

Both sides must agree: `replay` / `heatmaps` on the provider **and** on `createAnalyticsHandler`. If the server flag is off, those POSTs return 403.

### 3. Custom events

```tsx
'use client';
import { useAnalytics } from 'lantern';

export function SignupButton() {
  const analytics = useAnalytics();
  return (
    <button onClick={() => analytics?.trackEvent('signup.click', { plan: 'pro' })}>
      Sign up
    </button>
  );
}
```

## Event types

| Event | When | Table |
|---|---|---|
| `pageview` | Route change | `analytics_visits` insert |
| `duration` | Tab hidden / unload / navigate away | `analytics_visits` update + session duration |
| `event` | `trackEvent()` | `analytics_custom_events` |
| `replay` | rrweb flush (if enabled) | `analytics_replay_chunks` |
| `heatmap` | click / scroll-depth flush (if enabled) | `analytics_heatmap_events` |

Sessions are upserted on pageview / duration / event.

## Dashboard

`lantern dashboard` starts a local, read-only viewer bound to `127.0.0.1`. It reads
the same tables your route writes to and never exposes any key to the browser — the
Node process queries Supabase and serves plain HTML/JSON to localhost.

Tabs: **Overview** (pageviews, unique sessions, avg duration, top pages/referrers),
**Audience** (country / device / browser / OS / screen breakdowns),
**Sessions** (device / browser / geo / referrer), **Events** (counts + recent),
**Heatmap** (click overlay + scroll depth per page), and **Replay** (rrweb player).

It picks credentials from `.env.local` / `.env` (or the process env), preferring a
read-only key (`ANALYTICS_SUPABASE_ANON_KEY`) and falling back to the service-role key
for local use.

The read-only key is scoped, not a full mirror of what the service-role key can see:
it can read pageview/session/event/heatmap aggregates, but never `ip_address` or
`user_id` (both can identify a real visitor), and it **cannot see Replay at all** —
session recordings always require the service-role key. `lantern doctor` verifies this
scoped access is actually wired up, separately from the full service-role checks.

### Deploying the dashboard (optional)

The dashboard is localhost-first and, by default, binds only to `127.0.0.1` with no auth.
It has a built-in login gate so you can deploy it without relying on an external one:

- Set `LANTERN_DASHBOARD_PASSWORD` to require login. This gates the page **and** every
  `/api/*` route (a signed, HttpOnly session cookie; wrong/absent cookie gets a redirect
  or `401`). Optionally set `LANTERN_DASHBOARD_SECRET` to keep cookies valid across restarts.
- Only then can you bind publicly: `lantern dashboard --host 0.0.0.0`. Binding to a
  non-loopback host **without** a password is refused.
- Use a **read-only** Supabase key (`ANALYTICS_SUPABASE_ANON_KEY`), not the service-role
  key. The service-role key must never be reachable from a public deployment or the browser.
  With the read-only key, Replay is unavailable (by design) and the userId filter is disabled.
- Serve it over HTTPS (the session cookie is marked `Secure` when it sees
  `x-forwarded-proto: https`).
- Keep ingest (`/api/analytics`) and the dashboard as separate concerns — collection must
  keep working whether or not the dashboard is deployed.

```bash
# public, gated deployment
export LANTERN_DASHBOARD_PASSWORD='a-long-random-string'
export LANTERN_DASHBOARD_SECRET='another-long-random-string'
export ANALYTICS_SUPABASE_URL=... ANALYTICS_SUPABASE_ANON_KEY=...
npx lantern dashboard --host 0.0.0.0 --port 4321
```

## Architecture

```
src/
  index.ts     → lantern        (tracker, React, replay, heatmaps)
  server.ts    → lantern/server (createAnalyticsHandler)
  tracker.ts
  react.tsx
  replay.ts
  heatmap.ts
  types.ts
  cli/         → lantern CLI     (init, migrate, doctor, dashboard) — bin: `lantern`
  dashboard/   → local read-only dashboard server + UI
sql/
  schema.sql   → full current schema
```

| Import / bin | Includes | Needs Supabase? |
|---|---|---|
| `lantern` | Tracker + React + replay/heatmap clients | No |
| `lantern/server` | `createAnalyticsHandler()` | Yes (service role) |
| `lantern` (CLI) | `init`, `migrate`, `doctor`, `dashboard` | Only `migrate` / `dashboard` |

## Privacy

- **Cookieless + Do Not Track:** the tracker, replay recorder, and heatmap client use `sessionStorage` (no cookies) and skip entirely when the browser sends Do Not Track.
- **IP handling:** the only place an IP is stored is `analytics_sessions.ip_address`. Geo (country/region/city) is derived from your host's edge headers (`x-vercel-ip-country`, `cf-ipcountry`, …), *not* from the stored IP — so anonymizing or dropping the IP never affects geo reporting.
- **`anonymizeIp: true`** (opt-in) truncates every stored IP: IPv4 zeroes the last octet (`203.0.113.45` → `203.0.113.0`), IPv6 keeps the first `/48`.
- **EU/EEA/UK visitors:** their IP is **never stored**, regardless of `anonymizeIp`. Pageviews, events, replay, and heatmaps are still recorded — only the IP is dropped. Detection uses the country from edge headers, so it works with no extra config on Vercel/Cloudflare.

## What this package does not include

- A hosted/multi-tenant service. This is bring-your-own-Supabase; you own the data and the deployment.
- Accounts, billing, or auth for the dashboard — put your own auth in front if you deploy it.
