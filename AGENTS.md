# AGENTS.md

Olympiad Studio: Astro static site with React 19 islands for rule-grounded Science Olympiad prep tools. Real URLs are generated at build time; navigation uses ordinary anchors to generated pages, with Astro `ClientRouter` swapping them smoothly and no SPA route state.

Generic best practices (commit policy, cross-session memory habits, a11y/security, working style) live in the global `~/.config/opencode/AGENTS.md` and apply here too. This file holds repo-specific rules only.

## Commands

- `npm run dev` — Astro dev server (base path `/olympiad-studio/`). It is idempotent: it reports the running server (and Astro's lockfile) instead of starting a second one. `npm run dev:stop`, `dev:restart`, `dev:status` control it; `dev:raw` is the bare `astro dev` that Playwright's `webServer` must keep using, because Playwright has to own and kill its own server.
- `npm test` — Node's built-in test runner over `tests/`; run one file with `npm test -- tests/electricvehicle-score.test.js`
- `npm run lint`, `npm run build`
- `npm run deploy` — build + `gh-pages -d dist`
- `npm run deploy:watch` — republish after each source change so the live site follows the working tree (~1–2 min behind GitHub Pages). Debounced, serialized, single instance; `npm run dev` stays the instant local view.
- Pushing `main` also deploys: the tracked `pre-push` hook (`scripts/githooks/`, installed via `core.hooksPath`) runs `npm run deploy` and aborts the push if it fails. It reports uncommitted changes but no longer blocks them, because `deploy:watch` publishes the working tree by design. `DEPLOY_SKIP=1 git push` skips the deploy; other branches never deploy. Never bypass this with `--no-verify` unless the deploy is genuinely unwanted.

`node` is not on this shell's PATH (Windows Node is invoked through npm). Always run scripts via npm, e.g. `npm test`, not `node --test`.

## Start here

- `memory_bank/` (`projectBrief.md`, `systemArchitecture.md`, `decisions.md`, `progress.md`) is the curated project context — read it first and treat its explicit uncertainty notes as unresolved requirements.
- Building or extending an event tool: follow `.opencode/skill/build-event-tool/SKILL.md`.

## Architecture

- `src/components/events/registry.js` is the single source of truth for events/modules. Register new tools there with `id, ti, label, cat, live, requiresAuth, component, desc` plus `eventName, manualReference, eventUrl, rulesUrl`; never hardcode into `App.jsx`/`Home.jsx`. Wire components as `lazy()` imports at the top (see the build-event-tool skill). Unfinished tools use `live: false`; backend tools set `requiresAuth: true` (App gates guests via `AuthRequired`).
- `src/components/events/<event>/` owns that event's formulas, parsing, constants, and UI. Keep event logic out of global files.
- `src/routing/siteRoutes.js` is the single source of truth for static URLs. Astro's `src/pages/**` generates one HTML document per route from that manifest and passes a serializable `route` prop into the React island; module/compiler/general URLs must never be hand-listed in `App.jsx` or Astro pages. Compiler modules use the canonical `/compiler/:eventId` URL.
- `src/App.jsx` hydrates the route: it owns auth/session, profile, and rendering, but never navigation state. The Dashboard shows starred events' tools grouped by event with the Objective Tracker; All Tools shows every event's tools. Event picking/starring lives in the Dashboard's `Choose events` dropdown, not in the nav. Navigation uses generated anchors and Astro's `ClientRouter`; do not reintroduce SPA route state or `sessionStorage` navigation. Do not use `transition:persist` or `transition:persist-props` on App islands — the generated `route` prop must change with each page.
- `src/components/general/` = shared landing/dashboard views.
- `src/supabaseClient.js` is the singleton Supabase client, reading `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` lazily so Astro builds do not need deployment secrets. When they are absent, auth reads are inert for guests and sign-in returns a clear error instead of crashing the app. Supabase is Google OAuth only; practice tools still persist to browser `localStorage`. The Phase 4 `public.practice_records` schema and RLS policies are applied in Supabase (`supabase/`), but no tool code uses them yet. Backend sync must stay local-first, scope by authenticated user + event with RLS, and never rely on client-side filters.

## Project conventions

- The site uses a fixed light palette via CSS custom properties in `src/index.css`; do not add theme switching or dark-mode variants.
- Use Tabler Icons through the `ti-*` CDN class convention (Tabler pinned at 3.49.0 in `src/layouts/BaseLayout.astro`); avoid hand-rolled SVGs for ordinary icons (tool-internal visualizations may use SVG).
- Flexbox/grid with wrapping; tool panels must stack cleanly on narrow screens. Technical values/units use monospace.
- Match controls to semantics (buttons act, links navigate, checkboxes toggle). Keep hover/focus styling in CSS, not JS mouse handlers.

## Interactivity

Interactive is the Studio's default tool idiom — tools should be live, not a form that only produces text after a button press.

- **Live derivation:** compute displayed values from state during render so they update as the student types or manipulates. Reserve explicit action buttons for side effects (save, export, print, grade, generate), never for recomputing values already in state. References: `boomilever/BoomileverEstimator.jsx`, `electricvehicle/ScoreCalc.jsx`.
- **Direct manipulation when the domain is spatial/graphical** (geometry, circuits, networks, graphs, spectra, time series): render an interactive visual surface, not only numeric readouts. Reference: `circuitlab/CircuitCanvas.jsx` (SVG overlay + positioned DOM; pointer-drag *and* a keyboard/click-to-connect fallback). Hand-rolled SVG is allowed for tool-internal visualizations.
- **Accessibility:** every interactive affordance needs a keyboard path and an accessible name; keep hover/focus styling in CSS.
- **Persistence:** persist meaningful tool state to `localStorage` with corrupt/unavailable handling.
- **Before building or keeping a non-interactive tool, ask:** (a) would a live/interactive version make sense? (b) if not, is the module itself a good idea, or would a different tool be better? Keep a non-interactive tool only when it is genuinely good as-is, and record a one-line justification in its `tool-ideas.md`. Never force interactivity onto a tool where it doesn't fit, and never keep a poor tool just because it's simple. Intrinsically authoring tools (Reference & Study Compiler, run/build logs, note journals) keep explicit Save but must show live derived feedback (e.g. the budget bar / score preview).

## Repo gotchas

- Events follow an `info.md` + `tool-ideas.md` spec pattern (`## Tool:` blocks) — use these as the source spec when building tools.
- Tests load source files with `readFileSync` and regex-match exact strings (e.g. manual citations in `registry.js`). Editing registry copy can break tests.
- `rules/*.pdf` (official manuals) and `.env` are gitignored — never commit or deploy them.
- Update `memory_bank/progress.md` (and append to `decisions.md`) when scope, architecture, behavior, known bugs, or uncertainties change.

## Domain rules

- Never invent Science Olympiad rules or scoring formulas. Cite the manual page/section beside rule-specific summaries and calculators; label assumptions and provisional formulas clearly.
- Current preference: Regional/Invitational scope only unless asked; prefer student-authored data tools over hardcoded quiz/answer banks.
- After domain/UI changes run `npm test`, `npm run lint`, `npm run build`.