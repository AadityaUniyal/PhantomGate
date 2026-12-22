# PhantomGate web

The public web app (DESIGN.md F9, read-only): a landing page with live counts, a dashboard, a package checker, the live alert feed, registered phantoms, analysed packages, package reports and docs. Next.js 16 (App Router) with Tailwind CSS 4, reading Supabase with the **publishable** key, so it can only show what row-level security lets any visitor see.

Live: **https://phantomgate.vercel.app**

Two layouts, as route groups: `app/(site)` is the marketing site (header and footer) and `app/(app)` is the app (sidebar on wide screens, a bottom tab bar on phones). Every navigation list lives in `lib/nav.ts`.

| Route | What it shows | Data |
|---|---|---|
| `/` | The story in four chapters: an animated hero (an AI suggests an invented package, the check flags it), the slip (measured rates, with a per-model chart), the trap and the gate (a scroll-driven attack chain with the PhantomGate stage that breaks each link), the proof (live counts and alerts), your move (a tabbed product tour) | `rpc/public_stats`, `alerts` |
| `/dashboard` | Overview: live counts, a heartbeat of watcher runs over 24 hours (gaps show missed runs), registry and claim splits, latest alerts | `rpc/public_stats`, `rpc/public_watch_history`, `alerts` |
| `/check` | Paste a requirements.txt, package.json, install commands or `pypi:`/`npm:` names; every package gets its verdict or a live existence check | `POST /api/check` |
| `/feed` | Every alert, filterable, updated live over Supabase Realtime | `alerts` + Realtime |
| `/packages` | Every package the static analyzer has read, most severe first, filterable by verdict, registry and name | `packages` with current verdicts |
| `/phantoms` | Invented names that have since been **registered**, plus aggregate counts | `phantom_names` (RLS: registered only), `rpc/public_stats` |
| `/p/[ecosystem]/[...name]` | Verdict, risk meter, reasons with the file, line and matching code, live registry facts (version, downloads, licence, source), timeline, versions | `packages` with verdicts, signals, versions; PyPI and npm APIs |
| `/research` | Method, per-model rates, which invented names are squattable, analyzer false positives, limits | fixed study figures, `rpc/public_stats` |
| `/docs` | Install, CLI commands and flags, verdicts, the private lookup, what `scan` reads, the GitHub Action, the check API | static |

`POST /api/check` takes `{ packages: [{ ecosystem, name }] }` (at most 50 packages and 32 KB) and returns, per package, the stored verdict or `exists` / `missing` / `error` from the registry. It stores nothing. It is rate-limited to 20 checks a minute per IP address and 300 a minute per server instance, answering `429` with `Retry-After` and `RateLimit-*` headers (`lib/rate-limit.ts`, tested in `tests/rate-limit.test.mjs`). Those counters live in each instance's memory, so they are a per-instance guard, not a global quota. The parser behind it (`lib/manifest.ts`) is covered by `tests/manifest.test.mjs`.

A package PhantomGate has not analysed gets a live existence check against PyPI or npm (no verdict) and the CLI command for a full check. The site never says whether an unregistered name is on the watchlist; the database does not let it know.

## Run

```bash
cd web
npm ci
npm run dev        # http://localhost:3000
npm test           # name and manifest parsing, WCAG contrast of the colour tokens
npm run typecheck
npm run build && npm start
```

`NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` override the project defaults in `lib/config.ts`. No secret is needed or used.

## Deploy

The site runs on Vercel (project `phantomgate`, root directory `web`). The repository root has a `.vercelignore` that uploads only `web/`, so harvester output and the other components never reach the build machine.

Every push to `main` deploys to production automatically, and every other branch or pull request gets a preview deployment (previews need a Vercel login; production is public). To deploy by hand instead, from the repository root:

```bash
vercel deploy --prod
```

No environment variable is required; the publishable Supabase key in `lib/config.ts` is public by design.

## Design

Tokens, type and motion follow DESIGN.md §13, the "checkpoint" system: paper and ink with hazard yellow as the only signal colour, dark by default with a light ("paper") theme the visitor can choose, condensed Archivo for display, IBM Plex Sans and Mono (every package name in mono), verdicts shown as ruled labels or ink stamps that always carry an icon or label as well as colour, and `prefers-reduced-motion` respected. `tests/contrast.test.mjs` checks that every text colour reaches 4.5:1 on the background and both surfaces in both themes; it caught one light-theme colour from the design doc (4.47:1) that is now corrected.

Pages are rendered on the server and cached for 30–60 seconds; the feed then updates in the browser over Realtime.

## Not built yet

The command palette, `/benchmark` (no measured malware benchmark yet), and accounts (v1). `/check` checks existence and stored verdicts only; metadata scoring stays in the CLI.
