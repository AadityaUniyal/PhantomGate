# PhantomGate web

The public site (DESIGN.md F9, read-only MVP): a landing page with live counts, the live threat feed, the phantom registry and package report pages. Next.js 16 (App Router) with Tailwind CSS 4, reading Supabase with the **publishable** key, so it can only show what row-level security lets any visitor see.

Live: **https://phantomgate.vercel.app**

| Route | What it shows | Data |
|---|---|---|
| `/` | Problem, measured numbers, how it works, latest alerts, CLI and Action usage | `rpc/public_stats`, `alerts` |
| `/feed` | Every alert, filterable, updated live over Supabase Realtime | `alerts` + Realtime |
| `/phantoms` | Invented names that have since been **registered**, plus aggregate counts | `phantom_names` (RLS: registered only), `rpc/public_stats` |
| `/p/[ecosystem]/[...name]` | Verdict, risk meter, reasons, evidence, timeline, versions | `packages` with verdicts, signals, versions |

A package PhantomGate has not analysed gets a live existence check against PyPI or npm (no verdict) and the CLI command for a full check. The site never says whether an unregistered name is on the watchlist; the database does not let it know.

## Run

```bash
cd web
npm ci
npm run dev        # http://localhost:3000
npm test           # name parsing and WCAG contrast of the colour tokens
npm run typecheck
npm run build && npm start
```

`NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` override the project defaults in `lib/config.ts`. No secret is needed or used.

## Deploy

The site runs on Vercel (project `phantomgate`, root directory `web`, Node 22). The repository root has a `.vercelignore` that uploads only `web/`, so harvester output and the other components never reach the build machine.

Every push to `main` deploys to production automatically, and every other branch or pull request gets a preview deployment (previews need a Vercel login; production is public). To deploy by hand instead, from the repository root:

```bash
vercel deploy --prod
```

No environment variable is required; the publishable Supabase key in `lib/config.ts` is public by design.

## Design

Tokens, type and motion follow DESIGN.md §13: dark by default with a light theme, Geist Sans and Mono (every package name in mono), Instrument Serif for kickers, verdicts always shown with an icon and label as well as colour, and `prefers-reduced-motion` respected. `tests/contrast.test.mjs` checks that every text colour reaches 4.5:1 on the background and both surfaces in both themes; it caught one light-theme colour from the design doc (4.47:1) that is now corrected.

Pages are rendered on the server and cached for 30–60 seconds; the feed then updates in the browser over Realtime.

## Not built yet

`/check` with an in-browser verdict, the command palette, the animated terminal hero, `/benchmark` (no measured benchmark yet), `/docs`, and accounts (v1).
