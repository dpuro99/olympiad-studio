# System Architecture

## Application Flow

`src/App.jsx` is the React island hydrated on every generated Astro page. It manages:

- theme state and synchronization to `document.documentElement[data-theme]`, using `useSyncExternalStore` server snapshots so prerendered HTML hydrates before the saved browser preference is adopted;
- Supabase session initialization and auth-state subscriptions, with `sessionPending` shown only inside a genuinely gated `AuthRequired` view — the app shell never waits for `getSession()`;
- the serializable `route` prop from Astro (`landing`, `dashboard`, `all-tools`, `module`, `compiler`, `general`, `not-found`); it never owns navigation state;
- a browser-local **profile** (`{ displayName, level, starredEventIds }`) that decides which events appear on the Dashboard;
- a one-client-tick `clientToolsReady` gate so lazy tool components hydrate the same tree the server rendered.

Astro generates one HTML document per registry route; every link is an ordinary generated anchor. `ClientRouter` swaps same-origin pages with a short fade, while deep links, refresh and browser history still work as real documents. `transition:persist` and `transition:persist-props` are deliberately absent: each swap must receive the incoming page's `route` prop. There is no SPA router, global app sidebar, lobby, field guide or separate multi-event page. The only sidebar is All Tools' local filter rail.

1. **Dashboard** (`/dashboard/`) — a two-column body with starred events' tool sections (`buildJourney(event)` order) in the left main column and the read-only "Study progress" tracker in a right rail. Below 1040 px the rail stacks after the tools. The compiler is not promoted to a dashboard card; it stays a normal tool inside study-event sections.
2. **All Tools** (`/all-tools/`) — every registered event and every tool, grouped the same way, whether or not the event is starred. A 300 px sticky white filter rail (`Filter Tools`: live event/tool count, `Reset`, stacked search / division-scope / tool-type controls, bottom `Clear all filters`) sits beside a warm off-white feed holding only the title, subtitle and back link. Below 1024 px the rail becomes a slide-over drawer behind a `Filters` button with focus managed into and back out of it.

Tool pages are generated documents (`/events/:eventId/:moduleId`, `/compiler/:eventId`, `/general/:toolId`), not overlays in React state. Event selection is not navigation state — it is the profile's star list.

## App Shell

- `src/components/general/AppNav.jsx` is the one persistent sticky top bar with the same controls on every generated page: a hover-free brand home link, `Workspace pages` links (Dashboard / All Tools), a breadcrumb/back crumb **only while a tool page is open**, a standalone season chip, one 36px control row, and the only theme toggle. Guests get one solid primary `Sign in` button; the `Profile: …` popover (`NavPopover.jsx`) mounts only when `currentUser` exists and holds profile fields + `Log out`. The landing page links are ordinary generated anchors, so a guest reaches the workspace by navigating to `/dashboard/` or `/all-tools/`. There is deliberately no event picker in the nav; `NavPopover.jsx` also backs the in-page `EventPicker.jsx`.
- The nav is a normal-flow `position: sticky` `<header className="app-nav">`, not `position: fixed`, so document scrolling is untouched and the print sheet (`.reference-print-area`) can never be clipped by it. `@media print` hides only `.app-nav` and `.skip-link`.
- `App.jsx` renders the nav outside `AnimatePresence`, then either `LandingHome` or one `.dashboard-shell` containing a single `<main id="main-content" className="dashboard-content">`. A skip link precedes the nav. `Dashboard.jsx`, `AllTools.jsx` and `CompilerTool.jsx` render content only — they never create their own shell.
- `dashboard/EventPicker.jsx` lives in the Dashboard hero. Its `Choose events (n)` panel lists `My Events` and `All events` with `Star`/`Unstar` buttons; `AllTools.jsx` repeats the same toggle on each event section. Starring adds an event to the profile and copies its tools onto the Dashboard; unstarring removes them there but never from All Tools. The profile persists through `profileStore.js`.
- The Reference & Study Compiler is one full-screen tool (`dashboard/CompilerTool.jsx`): an event `<select>` over the six study-event configs, with the shared compiler rendered for the chosen event. No study data is copied or moved between events.
- `src/components/general/dashboard/DashboardTracker.jsx` embeds the read-only objective rollup in the Dashboard. It reads the saved compiler sheets for starred study events through `objectiveTrackerUtils.js`/`objectiveTrackerSources.js` and opens the owning compiler; it owns no storage. It is account-aware only through `trackerAccountUtils.js` (`pickSheetCopy`, `composeSheetCopies`), a pure merge that reads the signed-in account copy with `practiceStore.loadPracticeRecord` and reuses the compiler's `planLocalLoad` rule: a device with no saved sheet adopts the account copy, a newer account copy on a linked browser is announced as a pending choice (the compiler is where the student decides), a browser copy owned by another account is never replaced, and a guest never reaches the network. The panel announces an unreachable account backup and any pending choices; it never writes, uploads or clears.
- At ≤720 px the tool breadcrumb collapses to a single back-crumb and the dashboard cards/result panels stack; the nav keeps one theme control, one auth control and the two page buttons without horizontal overflow or wrapping (the profile trigger appears only when signed in). The in-page picker opens left-aligned so it stays on-screen.

## Season Boundary

The app separates three layers so an annual manual change has one place to land:

1. **Season-invariant engines** — pure logic (`booleanLogic.js`, `stoichiometry.js` core, `gasLaws.js`, `kinetics.js`, `freshwaterCalculators.js`, `freshwaterToolboxUtils.js`, `mapPracticeUtils.js`, `specimenCardsUtils.js`, `specimenDrillUtils.js`, `circuitUtils.js`, chart/UI primitives, `referenceCompilerUtils.js`, `ReferenceCompiler.jsx`) and the app shell. They contain no year literals and receive rule-derived values as data. `specimenCardsUtils.js` holds the invariant mineral property vocabulary and matching rules; `specimenDrillUtils.js` holds deck building, generated choices, grading and session scoring. The official list they operate on arrives from season data.
2. **Season data** — `src/seasons/manifest.js` (`ACTIVE_SEASON`), `src/seasons/<year>/<event>.js` (rule constants, level tables, objective/resource copy, citations), `src/seasons/active.js` (`ACTIVE_DATA`), and `src/seasons/storageKeys.js` (`storageKey(event, module)`, `fileStem(event, module)`, legacy-key migration).
3. **Active wiring** — `registry.js` derives `year`/`rulesUrl`/labels from `ACTIVE_SEASON`; components read constants from `ACTIVE_DATA` instead of duplicating them.

Reference-compiler configs declare `season: ACTIVE_SEASON`; saved state is stamped with that year so a sheet authored under an older manual is announced rather than silently losing blocks whose objectives no longer exist. `tests/season-boundary.test.js` enforces the rule that no season-year literal appears outside `src/seasons/`.

## Data and Authentication

- `src/supabaseClient.js` owns the singleton browser Supabase client. Client creation is deferred so Astro builds need no secrets; guests get inert auth reads.
- Authentication uses Google OAuth through Supabase Auth. `App.jsx` calls `getSession()` during startup and subscribes to `onAuthStateChange`; the app shell never waits on the session.
- Today Supabase is authentication only: every practice tool persists to browser `localStorage`. Phase 4 adds an optional account layer without changing that local-first contract.
- `requiresAuth` / `AuthRequired` remain capability gates for future modules that genuinely cannot work without a backend. Migrating a tool to account sync does **not** set `requiresAuth: true` — guests keep every tool.
- Database failures must be distinguishable from an empty result. Demo/fallback records must never appear as real user history without an explicit demo state.

### Phase 4 backend design (approved 2026-11-29)

**One table, one row per tool/season.** `public.practice_records` is the only new table:

| column | type | rule |
| --- | --- | --- |
| `id` | `uuid` | primary key, `gen_random_uuid()` |
| `user_id` | `uuid` | `not null references auth.users(id) on delete cascade` |
| `event_id` | `text` | `not null`; the season storage code from `EVENT_STORAGE_CODES` (e.g. `electricvehicle-c`, `writeitdoit-b`), so divisions stay distinct |
| `kind` | `text` | `not null`; the storage module id (`practice-runs`, `build-log`, `notebook`, `gases`, `kinetics`, `reference-sheet`, `reference-binder`, `specimen-cards`, `logic-canvas`, `course-geometry`) |
| `season_year` | `integer` | `not null`; `ACTIVE_SEASON.year`, so a new manual never mixes with the old one |
| `data` | `jsonb` | `not null`; the exact localStorage payload (array for logs, object for documents) |
| `client_updated_at` | `timestamptz` | `not null`; client clock, the last-write-wins input |
| `updated_at` | `timestamptz` | `not null default now()`; server receipt time for audit |

`unique (user_id, event_id, kind, season_year)` makes an upsert idempotent; index `(user_id, event_id, season_year)` serves history views. Reason for one table: the tools already store whole payloads under one key each, so this preserves their shapes and needs one policy set instead of one per domain. Rejected: per-domain tables (schema churn for every new tool, duplicated policies) and one row per log entry (breaks parity with localStorage export/import and scatters a single tool's state).

**RLS is the only guard.** Enable RLS; `select`/`insert`/`update`/`delete` policies all require `auth.uid() = user_id` (`with check` on writes). Revoke table grants from `anon`, grant to `authenticated`. No service-role key or privileged Supabase client in the browser. No team/coach policies in this schema; team views, if ever approved, get their own membership tables and policies rather than a retrofit.

**One storage boundary, no tool-level Supabase calls.** Add `src/data/practiceUtils.js` (pure) for `practiceKey(eventId, moduleId, season)` derived from the same season tokens as `storageKey`, `toRow`/`fromRow` and `newestWins`; add `src/data/practiceStore.js` as the only module that calls `supabase.from('practice_records')`. It returns `{ ok: true, data }` or `{ ok: false, reason }` with `reason` one of `unauthenticated`, `offline`, `db-error`, `conflict`; it never throws a raw Supabase error into a tool. `supabaseClient.js` gains a lazy `from` getter built on the existing deferred `getClient()`, so builds stay secret-free. Guests short-circuit to localStorage without a network call.

**Local-first writes and failure semantics.** A save always writes localStorage first, then (when signed in) upserts the same payload; success reads "Saved to account", failure reads "Saved locally — account sync unavailable" with retry, never "Saved to account". A load reads localStorage immediately, then fetches the row; `error` is a DB failure, an empty `data` is genuinely no account record, and neither is shown as demo history. If the remote `client_updated_at` is newer, show a stated last-write-wins conflict with "Keep mine / Keep account" and copy the chosen payload to both stores. Import from an existing localStorage/JSON export goes through the same utils; CSV remains a local export only.

**Sequence.** The DDL in `supabase/migrations/20261129090000_practice_records.sql` was applied in the Supabase project on 2026-11-29; `supabase/RLS_VERIFICATION.md` is the apply-time checklist. Core RLS checks passed (RLS on, four policies, owner insert/read, anon denied, other-user denied; test rows rolled back), while the upsert-identity check remains pending. Implement the rest in the roadmap's order: EV RunLogger and Boomilever BuildLog, compiler sheets, notebooks, failure/conflict UI, history views. `requiresAuth` stays unchanged throughout; account sync is opt-in for signed-in users.

## Registry Contract

`src/components/events/registry.js` is the single source of truth for event workspaces and modules. An event entry contains `name`, `code`, `division`, `description`, `categories`, `journey`, and `modules`. A module contains:

```js
{
	id,
	ti,
	label,
	cat,
	live,
	requiresAuth,
	component,
	desc,
	// tool-card metadata (additive)
	stage,          // 'learn' | 'prepare' | 'practice' | 'record' | 'reference'
	gain,           // "input → output" one-liner shown on the tool card
	signal          // name of the saved-work probe in eventProgress.js
}
```

`stage` and `gain` are present on every module and `signal` only on modules that keep saved work; an event's `journey` is an ordered array of module ids that may reorder the tool cards but never drop a module. `overview({...})` accepts `journey` and passes it through; the EV entry (not built by `overview`) declares its own.

Shared views consume registry data. New tools must be registered rather than hardcoded into `Dashboard.jsx` or `App.jsx`. Unfinished tools use `live: false`.

`requiresAuth: true` identifies modules that need an authenticated Supabase user or another backend capability. `App.jsx` gates those modules for guests with the shared `AuthRequired` view before the module component mounts. Backend-dependent tools should declare this capability in the registry instead of implementing guest checks themselves.

## Dashboard Event Sections & Study Progress

The old field guide (`EventHome.jsx`) and standalone overview tool are gone; the manual-verified summary is event-level registry data rendered in each event section:

- `src/components/general/dashboard/EventToolSection.jsx` renders a shared section for both pages: division/code/year eyebrow, event name, description, event + rules links, `manualReference`, a collapsed `Event rules at a glance` summary from event-level `ruleSummary`, and tool cards in `buildJourney(event)` order. An overview-only event would show just the summary.
- `src/components/general/dashboard/Dashboard.jsx` renders only sections for `scopedEventIds(profile, registryIds)`; `AllTools.jsx` renders one section for every registered event. Both use the same component, so the two pages cannot disagree about an event's tools.
- `src/components/general/dashboard/catalogUtils.js` is the pure All Tools filter engine over registry data: search (an event-name match keeps that event's tools, a tool-name match keeps that tool), division/starred scope and tool type compose, and the live event/tool counts come from the same filtered result. `EventToolSection.jsx` takes optional `steps`/`catalog` props so All Tools renders filtered journeys with pastel stage badges and a 1/2/3-column card grid while Dashboard stays untouched; the drawer only changes where the same controls render.
- `src/components/general/stages.js` owns the five-stage vocabulary `learn → prepare → practice → record → reference` with `STAGE_META`, `stageIndex`, `normalizeStage`, and `stageMeta`. A module with no stage falls back to `practice`.
- `src/components/general/journeyUtils.js` is pure: `buildJourney(event)` appends any module the `journey` override forgets in stage order, so adding a module always shows it on both pages.
- `src/components/general/dashboard/profileUtils.js` is pure: star/name/level transitions and registry-ordered `scopedEventIds`. `profileStore.js` is the only `localStorage` boundary for the profile and reports corrupt/unavailable reads.
- `src/components/general/dashboard/objectiveTrackerUtils.js` is the read-only tracker engine over the six saved compiler sheets: `collectProgress`, `summarize`, `pickFocus`, `filterRows` and `scopeSources`. `objectiveTrackerSources.js` holds the six config imports. Absent = not started, corrupt = unreadable, other-year = season mismatch, denied read = announced alert; the tracker opens the owning compiler and never writes storage.

Both pages are workbenches, not gates: every tool is a plain button, nothing is locked, and choosing a tool is one click from the section it belongs to.

## Module Boundaries

- `src/components/general/` contains the public landing page and dashboard shell views.
- `src/components/events/[event-name]/` contains event-specific UI and domain logic.
- EV geometry belongs in `electricvehicle/CourseGeometry.jsx` with its pure logic in `courseUtils.js`; the manual-verified event overview is event-level registry data rendered in the event section, not a separate tool component.
- EV scoring belongs in `electricvehicle/ScoreCalc.jsx` or a nearby EV utility module.
- EV practice persistence belongs in `electricvehicle/RunLogger.jsx` and currently writes only to browser `localStorage`.
- R&M mineral property storage and candidate ranking live in `rocksandminerals/specimenCardsUtils.js`; the official mineral list, its classes/levels and the key's citations belong in season data. One `specimen-cards` store is shared by every R&M practice tool, so a second tool must extend the engine rather than open its own key.
- R&M card authoring has exactly one editor: `rocksandminerals/PropertyForm.jsx` (`PropertyForm` plus the `TagChecks` fieldset) owns the draft and the hardness-order check, while each tool keeps its own persistence and status messages. The Mineral ID Key and Specimen Practice both render it, so a property added to the vocabulary shows up in both.
- `rocksandminerals/SpecimenPractice.jsx` is a drill, not a second store: it derives its deck from the shared cards, generates choices at runtime (`buildChoices`, whose distractors exclude any mineral with an identical recorded-property signature) and keeps the session scoreboard/missed list in component state — session-only, never persisted. The drill round is remounted on a deck-membership key (`ids joined`), so the draw order is rebuilt without a state-syncing effect and never reshuffles when a card's properties are edited.
- Global files should provide composition and shared infrastructure, not event-specific formulas.

## Implementation Invariants

- Use semantic buttons or links for interactive controls.
- Keep hover styling in CSS rather than JavaScript mouse handlers.
- Use theme variables instead of scattered hardcoded UI colors.
- Keep side effects in event handlers or effects, never during render.
- Declare helpers before their use when doing so improves readability and avoids dependency/order errors.
- Mutations need pending, success, and failure states that prevent accidental duplicate submissions.
- Destructive actions require an explicit confirmation step.
- Preserve responsive behavior: tool panels should stack cleanly on narrow screens.
- Treat formula and rule changes as domain changes requiring verification and focused tests.