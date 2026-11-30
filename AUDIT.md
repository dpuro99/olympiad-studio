# Olympiad Studio — Browser Audit Report

**Date:** 2026-11-30 (Phase 4 compiler-sheet account sync)
**Scope:** Full sweep (`CI=1 npm run test:e2e -- --reporter=line`), all registered routes and tools plus the injected signed-in sync harness.
**Audited state:** working tree on commit `8388af0` with the Phase 4 compiler-sync changes still uncommitted. This extends the already committed `15b3cdf` sync boundary to all six Reference & Study Compiler sheets through `usePracticeSync`: object payload support, signed-in clear tombstones, conflict normalization, restored compiler notices, account-keyed compiler remounts, and unchanged guest mode. The committed Astro static-site/navigation foundation remains in place: real generated URLs, route-driven shell, real anchors, `ClientRouter` swaps with a short fade, and a tool-only skeleton for delayed chunks. This run used the plain full-suite runner, so the baseline file remains `8fb8441`; it was not restamped.
**Tooling:** Playwright + headless Chromium, driven by the repo's `tests/e2e/` harness; guest mode for app flows and an injected fake `practiceStore` for signed-in sync behavior. No OAuth credentials or real Supabase writes were used.

## Current-run scope note

This sweep verifies the Phase 4 compiler extension in the same browser that runs the app. `src/data/usePracticeSync.js` stores a non-reversible owner token beside the payload in `<payload-key>.sync`, never the Supabase user UUID, and now carries object payloads for compiler sheets as well as arrays for logs. Ownerless or foreign browser work is not silently backed up to a different account: it surfaces an explicit ownership conflict. A clear writes a stamped empty tombstone (an empty object for sheets) so a failed account clear cannot resurrect old data on reload. Account upserts are serialized, stale results cannot overwrite newer status, and conflict/retry/clear controls are disabled while a write is busy. Sheet adapters still receive the saved shape before normalization, so prior-manual and local-load notices remain visible while both stores are written in the active shape. `App.jsx` passes `currentUser` to active tools and keys them by user id so a signed-in identity change cannot reuse another account's hook state. `tests/e2e/specs/phase4-sync.spec.js` mounts the real hook with an injected store to drive those states; the existing guest-mode flows prove that no tool was gated and every localStorage anchor stayed exact.

## Summary

| Gate | Result |
| --- | --- |
| Playwright E2E — full sweep | **170 / 170 passed** (1 worker, 8.6m) |
| Playwright E2E — focused re-runs | phase4-sync + resilience 22/22 after fixes; previously flaky anatomy respiratory flow passed in isolation |
| Unit tests (`npm test`) | **332 / 332 passed** |
| Lint (`npm run lint`) | clean |
| Build (`npm run build`) | success — 38 static pages built |
| `git diff --check` | clean |
| Console / page errors / failed requests during E2E | none beyond filtered telemetry noise and the expected document-404 message |
| Baseline | unchanged at `8fb8441` (plain full-suite run, not the baseline-stamping runner) |

Every registered event workspace and module was opened, visually captured (screenshot/DOM artifacts in `test-results/screenshots/`), and checked for console errors. Interactive tools were exercised with real input, not just rendered.

### Coverage

- **Core / navigation:** landing → guest entry, full-screen workspace, Dashboard / All Tools page buttons, in-page `Choose events` dropdown (whole-row buttons, filled star, in-app confirmation for both add and remove), breadcrumb/back from an open tool, theme toggle + persistence, persistent top nav, skip link. The nav contains **no event picker** — starring happens in the Dashboard dropdown or in an All Tools section. The nav bar is identical on landing, both workspace pages and tool pages, with one solid `Sign in` button for guests and no hover/underline treatment on the brand. A delayed `ScoreCalc` chunk shows the named tool skeleton while the full-screen loader stays absent, then the real tool replaces it.
- **Dashboard / All Tools:** starred events' tools sit in the left column and the Objective Tracker in a right rail at desktop width (asserted by bounding boxes); below 1040 px they stack with tools first. All Tools has a sticky left filter rail beside the event feed: its desktop geometry, live count, Reset / Clear all filters, search / scope / tool-type filtering, pastel stage badges, responsive card grid and phone-width drawer flow are all asserted. The drawer declares dialog semantics, moves focus to `Close filters`, traps Tab, covers the nav, and returns focus to `Filters` on Escape; a whitespace-only query leaves Reset/Clear disabled. All Tools still lists every registered event and tool. Starring and unstarring were exercised in both directions, including cancellation.
- **Objective Tracker:** read-only right-rail panel over the six Reference & Study Compilers; verified not-started totals, live Status/search filters, a saved sheet's status/notes rollup, corrupt and other-manual sheet notices, denied-`localStorage` announcement, opening the owning compiler from its rows, and 375 px fit.
- **All 9 events, all registered modules** rendered and matched expected content, including manual-verified event summaries and tools in journey order.
- **General tools:** top-level inventory covers the Generic Event Timer's render and 375 px fit; interactive flows drive the WIDI writing → building phase strip, EV and Boomilever cited presets, invalid custom-duration validation, and countdown → pause → reset → completion.
- **Responsive:** every module at **375 px** with a horizontal-overflow assertion, plus the **720 px** breakpoint test and a full-viewport dashboard-shell check at desktop and phone widths.
- **Theme actually applies:** computed `body` background differs between light and dark.
- **A11y:** every visible heading has a unique accessible name; interactive affordances have keyboard paths.
- **Print/PDF:** print stylesheet exercised with `emulateMedia({ media: 'print' })`; compilers emit a real PDF via `page.pdf()` whose extracted text must contain the authored block.
- **Resilience:** disabled and corrupt `localStorage` per tool, generated-route deep links/reload/history and `/404`, cancelling Clear/Delete confirmations, JSON import/rehydration, and cross-manual sheet notices.
- **Phase 4 signed-in sync (injected store):** ownerless browser work waits for an explicit first backup and never uploads silently; a record owned by another account cannot be copied into the current account; conflict resolution re-stamps both stores; a failed clear keeps a stamped empty tombstone that survives reload. Compiler-sheet coverage adds account adoption that preserves the object payload, an ownerless sheet that waits for explicit backup, a failed sheet clear whose empty-object tombstone survives reload, and a browser sheet from an older manual that is normalized to the active season in both stores. Queued writes and stale results are covered by unit tests. The exact guest anchors (`Run saved in this browser.`, `Build saved in this browser.`, `Saved reference sheet loaded from this browser.`, saved-run/build counts) still pass in guest mode, and `requiresAuth`/registry inventory were not changed.
- **Interactive flows driven:** EV score and run logger, course geometry and compliance; Boomilever estimator, build log and structure compliance; Circuit Lab calculators, logic workbench/canvas, LED calculator and hands-on simulator; Chemistry gas laws, kinetics and stoichiometry; Anatomy respiratory data, diagram and process drills; Dynamic Planet freshwater, toolbox and map/hydrograph cases; Designer Genes sequence, genetics and karyotype drills; R&M ID key and specimen drill; WIDI timed relay; all six Reference & Study Compilers.

## Findings

No new functional defects found in the final green sweep. All 170 tests passed, including the regression guards for previously fixed issues and the generated-page, canonical-metadata, deep-link, history, `/404`, no-loading-flash, delayed-tool-skeleton, Suspense-hydration and sync-boundary coverage:

- **HIGH (fixed earlier, still guarded)** — blank printed page from `#root { display: none }` in print CSS; `expectPrintSheetRenders()` + real `page.pdf()` text assertion prevent recurrence.
- **MEDIUM (fixed earlier, still guarded)** — ~11 px mobile sidebar overflow at 375 px; `expectNoHorizontalOverflow(page, 375)` runs on every module.
- **LOW (fixed earlier, still guarded)** — duplicate accessible heading names; `expectUniqueHeadingNames(page)` runs on every module.
- **LOW (fixed earlier, still guarded)** — EV run-logger native validation shadowing its custom message; e2e drives the incomplete-run path.
- **LOW (fixed earlier, still guarded)** — the tracker's `sr-only` table-header span leaked into root scroll width at 375 px; the header now uses `aria-label` on `<th>`.
- **LOW (fixed earlier, still guarded)** — hidden mobile breadcrumb text won a page-wide locator; `expectModuleRendered` scopes `expectText` to `#main-content`.
- **MEDIUM (fixed in the prior build, still guarded)** — without Supabase secrets the auth getter threw during session init and blanked the shell; guest-auth reads are inert and `tests/supabase-guest.test.js` covers the exact error.
- **MEDIUM (fixed in the prior sweep, still guarded)** — Astro dev toolbar injected extra `<h1>` elements and intercepted a mobile drawer click; it is disabled in `astro.config.mjs`.
- **MEDIUM (fixed in the prior build, still guarded)** — a full-screen `Loading Olympiad Studio…` flash on ordinary ClientRouter navigation; the generated route renders immediately and auth loading is confined to `AuthRequired`.
- **MEDIUM (fixed in the prior build, still guarded)** — Suspense hydration errors after a ClientRouter swap; lazy tools are held one client tick and `transition:persist` remains absent.
- **LOW (fixed in the prior build, still guarded)** — a delayed lazy chunk used a generic spinner; the tool-shaped skeleton is asserted in the browser.
- **MEDIUM (fixed in this sweep, still guarded)** — localStorage metadata must never contain a Supabase UUID. `syncOwnerToken(userId)` stores an opaque FNV-1a token, and the new browser harness asserts the owner token, not the raw id, after conflict resolution.
- **MEDIUM (fixed in this sweep, still guarded)** — ownerless and foreign browser records were previously eligible for silent upload to a newly signed-in account. `planLocalLoad` now requires explicit `Keep this browser` for ownerless work and forbids uploading another account's work; both paths are driven in `phase4-sync.spec.js`.
- **MEDIUM (fixed in this sweep, still guarded)** — deleting local data after a failed account clear could resurrect the old account row on reload. `clearLocal` now writes a stamped empty tombstone, and a browser test reloads and asserts no conflict or save attempt.
- **MEDIUM (fixed in this sweep, still guarded)** — overlapping account writes could let a stale result overwrite newer status/retry state. `createWriteQueue` serializes writes and `generationRef` rejects stale results; the queue unit test uses explicit start gates and the hook clears stale "sync unavailable" text on a later first-backup success.
- **LOW (fixed in this sweep, still guarded)** — conflict/retry/clear controls remained actionable while a sync was in flight, and signed-in tool state could survive an account switch. Controls are `disabled={busy}` and active tools are keyed by `currentUser?.id ?? 'guest'`.
- **MEDIUM (fixed in this sweep, still guarded)** — compiler-sheet adapters were receiving only the normalized active-season payload, so a saved sheet's prior-manual and local-load notices disappeared. `usePracticeSync` now keeps its writable ref normalized but passes the raw saved payload to the adapter, and the browser flows assert the exact compiler notices alongside sync status.
- **MEDIUM (fixed in this sweep, still guarded)** — the injected sheet harness recreated its normalize callback on every render, restarting the load effect, overwriting account/failed-clear status, and preventing the first-backup call from settling. The callback is now memoized; account adoption, ownerless backup, failed clear, and older-manual normalization each have a focused browser assertion.
- **INFO — audit hygiene:** full sweeps are trusted only against a fresh dev server; this repo's OneDrive mount has previously served stale modules/CSS from long-lived Vite processes. No Chrome processes were touched. One long run exposed a screenshot wait stalling on a font request, so `captureSnapshot` now allows 30 s for audit screenshots; the same anatomy flow passed in isolation and the final full sweep was green.
- **INFO — plain runner does not stamp the baseline.** The baseline remains `8fb8441`; use `npm run test:e2e:changed -- full` when a stamped baseline is required.

### INFO — No error boundary around lazy tool modules

`App.jsx` renders lazy modules in `<Suspense>` but without an error boundary. A thrown render error in any tool would blank the whole app rather than degrade to one panel. Not observed in this audit; the resilience suite confirms malformed *stored data* is handled, but a render-time throw is still unguarded. Robustness gap, not a defect found.

### INFO — Print pagination beyond content presence

The harness proves the sheet renders under print media and that `page.pdf()` output contains authored content. Exact pagination (page-break placement, physical margins) in a real print dialog remains unverified; a manual print preview is worthwhile before relying on printed sheets.

### INFO — Single-run final score requires marking Run 2 failed

`calculateFinalScore` needs two completed run scores; a team with one successful run must mark Run 2 as failed to see a final score. This matches the manual and is documented in `ScoreCalc.jsx`, but is worth confirming as acceptable UX.

## Not verified / limitations

Each item was either reproduced in the harness or is genuinely external; "headless" is not treated as a reason to skip an observable behavior.

- **Google OAuth sign-in / real Supabase network writes** — signed-in sync behavior is driven through an injected fake store; OAuth and the real `practice_records` round trip require a human-owned session. The live upsert-identity check in `supabase/RLS_VERIFICATION.md` remains pending.
- **`requiresAuth` gating** — no module currently requires auth, so guest mode covers all registered modules.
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
