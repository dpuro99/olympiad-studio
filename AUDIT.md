# Olympiad Studio — Browser Audit Report

**Date:** 2026-11-29 (Phase 3.6 static-site migration + smooth navigation + tool skeleton sweep)
**Scope:** Full sweep (all 15 spec files, 163 tests), `CI=1 npm run test:e2e -- --reporter=line`.
**Audited state:** `HEAD` = `5b79c03` (`Add generic event timer with cited presets`, committed locally, nothing pushed), plus the uncommitted Phase 3.6 migration, navigation smoothing and delayed tool skeleton: Astro static output + React islands, real generated URLs for landing, Dashboard, All Tools, every event module, canonical compiler pages, general tools and `/404`; route-driven React shell; real anchors throughout; Astro `ClientRouter` swaps pages with a short fade; inert guest auth when Supabase secrets are absent. This run used the plain full-suite runner, so the baseline file remains `8fb8441`; it was not restamped.
**Tooling:** Playwright + headless Chromium, driven by the repo's `tests/e2e/` harness; guest mode only (no OAuth or deployment secrets required).

## Current-run scope note

This sweep covers the navigation foundation change and the follow-up that removed the full-screen loading flash. `src/routing/siteRoutes.js` generates every URL from the registries, Astro emits one HTML document per route, and `App.jsx` hydrates from a serializable `route` prop instead of `sessionStorage` navigation state. The harness now visits real URLs and asserts generated titles/descriptions/canonical URLs, deep links, reload, browser back/forward, compiler-event navigation and the generated `/404`. The shell renders without waiting on Supabase, hydrates profile/theme from server snapshots with `useSyncExternalStore`, reapplies the saved theme after `astro:after-swap`, and holds lazy tool components for one client tick so a ClientRouter swap does not emit a Suspense hydration warning. `transition:persist` is intentionally absent so the generated `route` prop updates with each page. A delayed lazy tool chunk now renders a compact, tool-shaped shimmer skeleton inside a labelled `role="status"` container (`aria-busy`, polite live region); ordinary navigation shows no loader at all, and auth loading remains confined to a genuine `AuthRequired` gate. The Dashboard/All Tools, Objective Tracker, star-confirmation and General Event Timer flows from the previous sweep remain covered. No registered module, rule citation, storage key or season data changed.

## Summary

| Gate | Result |
| --- | --- |
| Playwright E2E — full sweep | **163 / 163 passed** (1 worker) |
| Playwright E2E — focused re-runs | landing + module deep link 2/2; drawer/corrupt-storage/404 fixes 8/8; event-home Summary + WIDI Summary + no-loading-flash 3/3; delayed tool skeleton 1/1 |
| Unit tests (`npm test`) | 306 / 306 passed |
| Lint (`npm run lint`) | clean |
| Build (`npm run build`) | success — 38 static pages built in 6.29s |
| Console / page errors / failed requests during E2E | none beyond filtered telemetry noise and the expected document-404 message |
| Baseline | unchanged at `8fb8441` (plain full-suite run, not the baseline-stamping runner) |

Every registered event workspace and module was opened, visually captured (screenshot/DOM artifacts in `test-results/screenshots/`), and checked for console errors. Interactive tools were exercised with real input, not just rendered.

### Coverage

- **Core / navigation:** landing → guest entry, full-screen workspace, Dashboard / All Tools page buttons, in-page `Choose events` dropdown (whole-row buttons, filled star, in-app confirmation for both add and remove), breadcrumb/back from an open tool, theme toggle + persistence, persistent top nav, skip link. The nav contains **no event picker** — starring happens in the Dashboard dropdown or in an All Tools section. The nav bar is identical on landing, both workspace pages and tool overlays, with one solid `Sign in` button for guests and no hover/underline treatment on the brand. A new flow delays the `ScoreCalc` chunk, asserts the named tool skeleton is visible while the full-screen loader is absent, then asserts the real tool replaces the skeleton.
- **Dashboard / All Tools:** starred events' tools sit in the left column and the Objective Tracker in a right rail at desktop width (asserted by bounding boxes); below 1040 px they stack with tools first. All Tools has a sticky left filter rail beside the event feed: its desktop geometry, live count, Reset / Clear all filters, search / scope / tool-type filtering, pastel stage badges, responsive card grid and phone-width drawer flow are all asserted. The drawer declares dialog semantics, moves focus to `Close filters`, traps Tab, covers the nav, and returns focus to `Filters` on Escape; a whitespace-only query leaves Reset/Clear disabled. All Tools still lists every registered event and tool. Starring and unstarring were exercised in both directions (including the add-confirmation cancel path); the full-screen compiler returns to the launching page and has no dedicated dashboard card or `Open compiler` shortcut.
- **Objective Tracker:** a read-only right-rail panel over the six Reference & Study Compilers, using the same visual language as other tool panels; verified not-started totals, live Status/search filters, a saved sheet's status/notes rollup, corrupt and other-manual sheet notices, denied-`localStorage` announcement, opening the owning compiler from its rows, and 375 px fit.
- **Choose events dropdown:** the hero no longer clips the absolutely positioned dialog; an `elementFromPoint` probe below the hero boundary confirms the panel is hit-testable; whole-row hover, filled star for starred events, in-app confirmation on both add and remove (including cancel on remove), and keyboard flows all pass.
- **All 9 events, all registered modules** rendered and matched expected content, including the event sections' manual-verified rule summaries and tools in journey order.
- **General tools:** the top-level `generalTools` inventory covers the Generic Event Timer's render and 375 px fit. Interactive flows drive the WIDI 25:00 writing → 20:00 building phase strip with its citation, the EV 8:00 and Boomilever 6:00 presets, invalid custom-duration validation, and countdown → pause → reset → completion. General tools appear as a star-free section on both workspace pages, count as tools (not events) in the catalog, and stay out of division scopes.
- **Responsive:** every module at **375 px** with a horizontal-overflow assertion, plus the **720 px** breakpoint test (`row` at 721 px, `column` at 720 px) and a full-viewport dashboard-shell check at desktop and phone widths.
- **Theme actually applies:** computed `body` background differs between light and dark (not just the `data-theme` attribute).
- **A11y:** every visible heading has a unique accessible name (duplicate-name guard on every module render).
- **Print/PDF:** print stylesheet exercised with `emulateMedia({ media: 'print' })` (visibility + non-zero box); compilers emit a real PDF via `page.pdf()` whose extracted text must contain the authored block.
- **Resilience:** disabled and corrupt `localStorage` per tool, generated-route deep links/reload/history and `/404`, cancelling Clear/Delete confirmations, JSON import/rehydration, and cross-manual sheet notices.
- **Interactive flows driven:** EV score (manual examples 118.17 / 109.79), EV run logger, EV course geometry, EV kit/program compliance checklist (live `n of m` self-check summary, kit-clause switch, per-clause notes and confirm-gated reset), boomilever estimator + build log + structure compliance worksheet (live 40–45 cm / 2.5 cm geometry checks, contact-depth Tier 2 consequence, 15 kg bonus gate and section-cited build rules), circuit lab hands-on simulator (seeded 42 cases: probe the mystery resistor with a focusable SVG node and check the derived value, light a 3-way SPDT lamp then hand control between switches, and locate an open/short by probing voltages), gas laws / kinetics / stoichiometry, anatomy respiratory data practice (reading a generated flow-volume loop and a shifted O₂–Hb curve, then grading both), anatomy system diagram drill (labelling SVG targets, the keyboard path, check/reveal and a system switch), anatomy digestive/immune process practice (ordering the alimentary canal, sorting innate/adaptive terms and revealing the cited key, with the level gate), circuit practice + PN-junction/LED calculator (live resistor/power readouts, orientation and forward-drop checks) + digital logic workbench + drag canvas (wire deletion, tidy-up, persistence, corrupt recovery), freshwater tools + toolbox + map/hydrograph cases, designer genes molecular sequence workbench + genetics workbench (live Punnett squares, Hardy–Weinberg, gated two-/three-point mapping and heritability) + karyotype/meiosis drill (seed-fixed stage classification, nondisjunction gamete/zygote derivation, direct-manipulation karyotype rows and the level-gated somatic-recombination note), mineral ID key + specimen practice, WIDI timed relay (writer description with a live drawing-reference check, target hidden during the build phase, per-piece recording and the practice-only rubric reveal), and all 6 Reference & Study Compilers.

## Findings

No new functional defects found in the final green sweep. All 163 tests passed, including the regression guards for previously fixed issues and the generated-page, canonical-metadata, deep-link, history, `/404`, no-loading-flash, delayed-tool-skeleton and Suspense-hydration coverage:

- **HIGH (fixed earlier, still guarded)** — blank printed page from `#root { display: none }` in print CSS; `expectPrintSheetRenders()` + real `page.pdf()` text assertion prevent recurrence.
- **MEDIUM (fixed earlier, still guarded)** — ~11 px mobile sidebar overflow at 375 px; `expectNoHorizontalOverflow(page, 375)` runs on every module.
- **LOW (fixed earlier, still guarded)** — duplicate accessible heading names; `expectUniqueHeadingNames(page)` runs on every module.
- **LOW (fixed earlier, still guarded)** — EV run-logger native validation shadowing its custom message; e2e drives the incomplete-run path.
- **LOW (fixed in the previous sweep, still guarded)** — the tracker's `sr-only` table-header span leaked into `document.documentElement.scrollWidth` at 375 px; the header now uses `aria-label` on `<th>`. Its 375 px fit is asserted on the embedded tracker too.
- **LOW (fixed in this build, still guarded)** — the hidden 375 px nav breadcrumb won `expectModuleRendered`'s page-wide text match; the guard now scopes `expectText` to `#main-content`. Analytics `requestfailed` noise is filtered from both console and request handlers.
- **MEDIUM (fixed in this sweep, still guarded)** — without Supabase secrets the auth getter threw during session init and blanked the React shell. `src/supabaseClient.js` now exposes inert guest auth reads and a clear sign-in error; `tests/supabase-guest.test.js` and the guest e2e flows cover it.
- **MEDIUM (fixed in this sweep, still guarded)** — Astro's dev toolbar injected four extra `<h1>` elements and its overlay intercepted a mobile drawer click. `astro.config.mjs` now sets `devToolbar: { enabled: false }`; the corrupt-storage guard scopes to `#main-content h1` and the drawer flow passes.
- **MEDIUM (fixed in this build, still guarded)** — `.dashboard-hero { overflow: hidden }` clipped the `Choose events` dialog at the card border. The hero is now overflow-visible (with its accent stripe rounded instead of clipped), the hero sits above the right rail in the stacking order, and `elementFromPoint` must hit the dialog below the hero boundary.
- **LOW (fixed during catalog verification, still guarded)** — the desktop geometry guard assumed the feed header touched `.catalog-main`'s outer edge; the container has a 28 px content inset, so the assertion now checks a 16–32 px inset against that box. The mobile drawer's `Close filters` button was not focused while CSS `visibility` was still transitioning; visibility now flips instantly on open (delayed only on close) and focus is deferred to the next animation frame. Both paths are asserted in `nav.spec.js`.
- **LOW (fixed during catalog review, still guarded)** — Reset / `Clear all filters` treated a whitespace-only query as dirty although the pure filter trims it; `hasFilters` now uses `query.trim()`. The drawer had a dimming backdrop and Tab trap but exposed no dialog semantics, and the sticky nav painted above it and stayed clickable; the open drawer now declares `role="dialog"`/`aria-modal`, raises above the nav and pointer-disables it, with e2e assertions for the semantics and an `elementFromPoint` hit over the old nav strip.
- **LOW (fixed in this sweep, still guarded)** — `nav.spec.js` hard-coded the catalog total as `9 events · 33 tools`; adding the timer made it 34 and failed the full sweep. The assertion now derives the tool count from the rendered cards (`allToolCount`), so registering a general tool no longer stales the guard.
- **MEDIUM (fixed in this build, still guarded)** — normal page switches flashed a full-screen `Loading Olympiad Studio…` while `supabase.auth.getSession()` resolved. `App.jsx` no longer gates the shell on auth; it renders the generated route immediately and keeps a local `sessionPending` state for the rare `AuthRequired` gate. The navigation spec asserts that the full-screen loader never appears during ordinary anchor/ClientRouter navigation.
- **LOW (refined in this sweep, still guarded)** — a genuinely delayed lazy chunk used to show a generic spinner. `DelayedToolLoader` now waits 160 ms, then shows a tool-shaped shimmer skeleton in an accessible `role="status"`/`aria-busy` container; the new delayed-`ScoreCalc` flow proves the skeleton is scoped to the tool and disappears when the module renders. The existing reduced-motion rule disables the shimmer.
- **MEDIUM (fixed in this build, still guarded)** — two near-final runs failed with `pageerror: The server could not finish this Suspense boundary… Switched to client rendering` when a lazy tool chunk was hydrated after a ClientRouter swap. Lazy module/general components are held for one client tick (`clientToolsReady`) so the hydrated tree matches the prerendered tree, and the `event-home` and WIDI Summary regressions are asserted in the browser. `transition:persist` was tried on the App islands but removed because it kept stale route/state and caused these hydration errors; `transition:persist-props` is deliberately not used because each page's generated `route` prop must update.
- **INFO — audit hygiene:** a stale project Vite/Astro server on `5173`/`5174` served the landing document for generated module deep links, so the browser saw the wrong page even though `dist/` contained the correct titles and `<astro-island>` route props. Only project-owned Node processes were stopped, and `.astro/` plus `node_modules/.vite` were cleared before the final sweep. One earlier near-final run failed when `<vite-error-overlay>` intercepted a click after a dev-server `transport was disconnected` error; the isolated case passed and the clean-cache rerun was 161/161. The final navigation-smoothing sweep was rerun from a fresh server and passed 162/162; the later tool-skeleton sweep was also rerun from a fresh Astro server after stopping stale dev servers and passed 163/163. No Chrome processes were touched.

### INFO — No error boundary around lazy tool modules

`App.jsx` renders lazy modules in `<Suspense>` but without an error boundary. A thrown render error in any tool would blank the whole app rather than degrade to one panel. Not observed in this audit; the resilience suite confirms malformed *stored data* is handled, but a render-time throw is still unguarded. Robustness gap, not a defect found.

### INFO — Print pagination beyond content presence

The harness proves the sheet renders under print media and that `page.pdf()` output contains authored content. Exact pagination (page-break placement, physical margins) in a real print dialog remains unverified; a manual print preview is worthwhile before relying on printed sheets.

### INFO — Single-run final score requires marking Run 2 failed

`calculateFinalScore` needs two completed run scores; a team with one successful run must mark Run 2 as failed to see a final score. This matches the manual and is documented in `ScoreCalc.jsx`, but is worth confirming as acceptable UX.

## Not verified / limitations

Each item was either reproduced in the harness or is genuinely external; "headless" is not treated as a reason to skip an observable behavior.

- **Google OAuth sign-in** and `requiresAuth` gating — no module currently requires auth, so guest mode covers all registered modules.
- **Real Supabase network behavior** beyond session init; no backend reads/writes exist.
- **Cross-browser:** Chromium only.
- **Real print dialog / OS-level pagination** (content presence and print-media visibility *are* covered).

## How to run

```bash
npm run test:e2e                    # full sweep
npm run test:e2e:changed            # only what changed since the last audit (baseline-aware)
npm run test:e2e:changed -- full    # force a full sweep and stamp the baseline
npm run audit                       # alias for the changed-only run
npx playwright show-report          # open the HTML report (playwright-report/)
```

Artifacts: full-page screenshots + DOM text snapshots in `test-results/screenshots/`, HTML report in `playwright-report/`, traces on failure in `test-results/`.
