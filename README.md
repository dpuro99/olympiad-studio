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

- `npm run dev` — Astro dev server (base path `/olympiad-studio/`); starts one only if it is not already running
- `npm run dev:stop` / `npm run dev:restart` / `npm run dev:status` — control that server (`dev:raw` is the bare `astro dev`)
- `npm test` — Node's built-in test runner over `tests/`; single file: `npm test -- tests/electricvehicle-score.test.js`
- `npm run lint` — ESLint
- `npm run build` — production build to `dist/`
- `npm run deploy` — build then publish `dist/` with `gh-pages`
- `npm run hooks:install` — point this clone's git hooks at `scripts/githooks` (also runs on `npm install`)

Publishing is automatic in two ways, and both publish the **working tree**:

- `npm run deploy:watch` rebuilds and republishes a few seconds after any change under `src/`, `public/` or a build config file (`-- --delay <ms>` changes the wait, `-- --no-initial` skips the publish on start). Saves are debounced, publishes never overlap, and only one watcher can run at a time. GitHub Pages then takes roughly a minute, so expect the live site ~1–2 min behind a save; `npm run dev` remains the instant local view.
- Pushing `main` also deploys: the tracked `pre-push` hook runs `npm run deploy` and aborts the push if the build fails. `DEPLOY_SKIP=1 git push` skips it, and pushes to other branches never deploy. Because the watcher already publishes the tree, the hook reports uncommitted changes but no longer blocks them.

Node is invoked through npm; there is no standalone `node` on the shell PATH.

## Contributing

See `AGENTS.md` for commands, conventions, and gotchas, and `.opencode/skill/build-event-tool/SKILL.md` for the event-tool workflow. `memory_bank/` holds project context. New tools must be registered in `registry.js`; `src/routing/siteRoutes.js` then generates their URL and Astro page automatically. Event-specific logic stays inside its event folder. Never commit the official rule manuals in `rules/` or `.env`.
