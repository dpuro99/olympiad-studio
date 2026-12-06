import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => readFileSync(path.join(root, relative), 'utf8');

test('deploy publishes the .nojekyll file so GitHub Pages serves _astro assets', () => {
  const scripts = JSON.parse(read('package.json')).scripts;
  assert.match(scripts.deploy, /gh-pages -d dist --dotfiles/);
});

test('VITE_ env vars reach the client bundle so deployed auth is not silently inert', () => {
  // Astro exposes only PUBLIC_ to the browser unless vite.envPrefix names the
  // prefixes we actually read (src/supabaseClient.js, src/analytics.js).
  const config = read('astro.config.mjs');
  assert.match(config, /envPrefix:\s*\[[^\]]*'VITE_'/);
  assert.match(read('src/supabaseClient.js'), /env\.VITE_SUPABASE_URL/);
});

test('base-aware asset URLs come from the single route manifest', () => {
  const layout = read('src/layouts/BaseLayout.astro');
  assert.match(layout, /import \{ BASE_PATH \} from '\.\.\/routing\/siteRoutes\.js'/);
  assert.match(layout, /href=\{`\$\{BASE_PATH\}favicon\.png`\}/);
  assert.doesNotMatch(layout, /import\.meta\.env\.BASE_URL\}favicon\.png/);

  const app = read('src/App.jsx');
  assert.match(app, /import \{ BASE_PATH,/);
  assert.match(app, /window\.location\.origin \+ BASE_PATH/);
  assert.doesNotMatch(app, /window\.location\.origin \+ import\.meta\.env\.BASE_URL/);
});
