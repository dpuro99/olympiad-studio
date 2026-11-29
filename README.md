# Olympiad Studio

Astro static website of React 19 islands for rule-grounded Science Olympiad preparation tools. Astro generates a real HTML page for every event tool, compiler, general tool, and workspace view; React hydrates each page and keeps its live behavior. Navigation is ordinary `<a href>` links with real URLs, deep links, refresh, and browser history.

## Setup

```bash
npm install
cp .env.example .env   # fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev
```

`src/supabaseClient.js` defers client creation, so a static build and guest mode do not need Supabase secrets. With no secrets configured, auth reads are inert and sign-in reports a clear error; the vars are required only for Google sign-in. Supabase currently provides OAuth only; practice tools persist explicitly to browser `localStorage`.

## Scripts

- `npm run dev` — Astro dev server (base path `/olympiad-studio/`)
- `npm test` — Node's built-in test runner over `tests/`; single file: `npm test -- tests/electricvehicle-score.test.js`
- `npm run lint` — ESLint
- `npm run build` — production build to `dist/`
- `npm run deploy` — build then publish `dist/` with `gh-pages`

Node is invoked through npm; there is no standalone `node` on the shell PATH.

## Contributing

See `AGENTS.md` for commands, conventions, and gotchas, and `.opencode/skill/build-event-tool/SKILL.md` for the event-tool workflow. `memory_bank/` holds project context. New tools must be registered in `registry.js`; `src/routing/siteRoutes.js` then generates their URL and Astro page automatically. Event-specific logic stays inside its event folder. Never commit the official rule manuals in `rules/` or `.env`.
