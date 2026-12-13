import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BASE_PATH,
  devUrl,
  isPortListening,
  parseListeningPids,
  parsePortArgs,
} from '../scripts/devServerUtils.mjs';
import {
  DEFAULT_DEPLOY_DELAY_MS,
  describeChanges,
  isWatchedPath,
  parseDeployDelay,
} from '../scripts/deployWatchUtils.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => readFileSync(path.join(root, relative), 'utf8');

test('npm run dev is idempotent and Playwright keeps the raw server it can kill', () => {
  const scripts = JSON.parse(read('package.json')).scripts;
  assert.match(scripts.dev, /scripts\/dev-ensure\.mjs/);
  assert.equal(scripts['dev:raw'], 'astro dev');
  assert.match(scripts['dev:stop'], /scripts\/dev-ensure\.mjs --stop/);
  assert.match(scripts['dev:restart'], /scripts\/dev-ensure\.mjs --restart/);

  // The wrapper exits 0 when a server is already listening, so a webServer
  // pointed at it could report ready while running stale code.
  const config = read('playwright.config.js');
  assert.match(config, /command:\s*'npm run dev:raw -- --port 5173 --strictPort'/);
});

test('npm run deploy still publishes .nojekyll and is what the hook runs', () => {
  const scripts = JSON.parse(read('package.json')).scripts;
  assert.match(scripts.deploy, /gh-pages -d dist --dotfiles/);

  const hook = read('scripts/githooks/pre-push');
  assert.match(hook, /^#!\/bin\/sh/);
  assert.match(hook, /npm run deploy/);
});

test('the pre-push hook deploys only pushes that update main', () => {
  const hook = read('scripts/githooks/pre-push');
  assert.match(hook, /remote_ref" = "refs\/heads\/main/);
  assert.match(hook, /DEPLOY_SKIP/);
  // A failed deploy must abort the push instead of publishing silently.
  assert.match(hook, /if ! npm run deploy; then[\s\S]*exit 1/);
});

test('the hook reports a dirty tree but no longer blocks, because deploy:watch publishes it', () => {
  const hook = read('scripts/githooks/pre-push');
  // The watcher publishes the working tree continuously, so a dirty push is the
  // normal case now; the hook must not abort it.
  assert.match(hook, /git status --porcelain/);
  assert.doesNotMatch(hook, /DEPLOY_ALLOW_DIRTY/);
  const guard = hook.indexOf('git status --porcelain');
  const deploy = hook.indexOf('npm run deploy (build + gh-pages)');
  assert.ok(guard > 0 && deploy > guard, 'the report must precede the deploy');
});

test('deploy:watch publishes the working tree on a debounced source change', () => {
  const scripts = JSON.parse(read('package.json')).scripts;
  assert.match(scripts['deploy:watch'], /scripts\/deploy-watch\.mjs/);

  const watcher = read('scripts/deploy-watch.mjs');
  // One definition of "publish", one publish at a time.
  assert.match(watcher, /npm run deploy/);
  assert.match(watcher, /if \(deploying\) return/);
  // Two watchers would race the gh-pages cache.
  assert.match(watcher, /deploy-watch\.json/);
});

test('watched paths are the build inputs, never generated output', () => {
  assert.equal(isWatchedPath('src/App.jsx'), true);
  assert.equal(isWatchedPath('src/components/events/ev/ScoreCalc.jsx'), true);
  assert.equal(isWatchedPath('public/favicon.png'), true);
  assert.equal(isWatchedPath('astro.config.mjs'), true);
  assert.equal(isWatchedPath('.env'), true);
  assert.equal(isWatchedPath('package.json'), true);

  assert.equal(isWatchedPath('dist/index.html'), false);
  assert.equal(isWatchedPath('node_modules/astro/package.json'), false);
  assert.equal(isWatchedPath('.astro/dev.json'), false);
  assert.equal(isWatchedPath('.git/index'), false);
  assert.equal(isWatchedPath('rules/2027-c.pdf'), false);
  assert.equal(isWatchedPath('memory_bank/progress.md'), false);
  assert.equal(isWatchedPath('tests/foo.test.js'), false);
  assert.equal(isWatchedPath('src/App.jsx~'), false);
  assert.equal(isWatchedPath('src/.App.jsx.swp'), false);
  assert.equal(isWatchedPath(''), false);
});

test('the deploy delay defaults to a debounce and accepts an override', () => {
  assert.equal(DEFAULT_DEPLOY_DELAY_MS, 4000);
  assert.ok(DEFAULT_DEPLOY_DELAY_MS > 0, 'a zero delay would publish mid-save');
  assert.equal(parseDeployDelay([]), DEFAULT_DEPLOY_DELAY_MS);
  assert.equal(parseDeployDelay(['--delay', '8000']), 8000);
  assert.equal(parseDeployDelay(['--delay=1500']), 1500);
  assert.equal(parseDeployDelay(['--no-initial']), DEFAULT_DEPLOY_DELAY_MS);
  assert.throws(() => parseDeployDelay(['--delay', 'soon']), /Invalid --delay value/);
});

test('change summaries stay short enough for a status line', () => {
  assert.equal(describeChanges(['src/App.jsx']), 'src/App.jsx');
  assert.equal(describeChanges(['src/b.jsx', 'src/a.jsx']), '2 files: src/a.jsx, src/b.jsx');
  assert.match(describeChanges(['a', 'b', 'c', 'd', 'e']), /5 files: .*\+1 more/);
});

test('hooks are installed from the tracked directory, with LF endings', () => {
  const scripts = JSON.parse(read('package.json')).scripts;
  assert.match(scripts['hooks:install'], /scripts\/install-hooks\.mjs/);
  assert.match(scripts.prepare, /scripts\/install-hooks\.mjs/);
  assert.match(read('scripts/install-hooks.mjs'), /core\.hooksPath', HOOKS_DIR/);
  assert.match(read('.gitattributes'), /^scripts\/githooks\/\* text eol=lf$/m);
});

test('parsePortArgs reads the forms npm forwards after --', () => {
  assert.equal(parsePortArgs([]), 4321);
  assert.equal(parsePortArgs(['--port', '5173']), 5173);
  assert.equal(parsePortArgs(['--port=5173']), 5173);
  assert.equal(parsePortArgs(['-p', '4322']), 4322);
  assert.equal(parsePortArgs(['--host', '0.0.0.0', '--port', '6000']), 6000);
  assert.equal(parsePortArgs(['--host']), 4321);
  assert.throws(() => parsePortArgs(['--port', 'abc']), /Invalid --port value/);
  assert.throws(() => parsePortArgs(['--port']), /Invalid --port value/);
  assert.throws(() => parsePortArgs(['--port', '70000']), /Invalid --port value/);
});

test('parseListeningPids picks only listeners on the requested port', () => {
  const netstat = [
    '',
    'Active Connections',
    '',
    '  Proto  Local Address          Foreign Address        State           PID',
    '  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       1680',
    '  TCP    127.0.0.1:4321         0.0.0.0:0              LISTENING       9021',
    '  TCP    [::]:4321              [::]:0                 LISTENING       9021',
    '  TCP    127.0.0.1:43210        0.0.0.0:0              LISTENING       777',
    '  TCP    127.0.0.1:4321         127.0.0.1:52134        ESTABLISHED     444',
  ].join('\r\n');
  assert.deepEqual(parseListeningPids(netstat, 4321, 'win32'), [9021]);

  assert.deepEqual(parseListeningPids('1234\n5678\n\n', 4321, 'lsof'), [1234, 5678]);

  const ss = [
    'State  Recv-Q Send-Q Local Address:Port Peer Address:Port Process',
    'LISTEN 0      511    127.0.0.1:4321     0.0.0.0:*     users:(("node",pid=4242,fd=21))',
    'LISTEN 0      511    127.0.0.1:5173     0.0.0.0:*     users:(("node",pid=5151,fd=21))',
    'ESTAB  0      0      127.0.0.1:4321     127.0.0.1:5200',
  ].join('\n');
  assert.deepEqual(parseListeningPids(ss, 4321, 'ss'), [4242]);
  assert.deepEqual(parseListeningPids('', 4321, 'win32'), []);
});

test('the identity check probes the same base path Astro serves', () => {
  assert.equal(BASE_PATH, '/olympiad-studio');
  assert.equal(devUrl(4321), 'http://localhost:4321/olympiad-studio/');
  assert.match(read('astro.config.mjs'), /base: '\/olympiad-studio'/);
  assert.match(read('scripts/dev-ensure.mjs'), /BASE_PATH/);
});

test('an IPv6-only listener counts as active, because Astro can bind only ::1', async (t) => {
  const server = createServer();
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '::1', resolve);
    });
  } catch {
    t.skip('IPv6 loopback is unavailable on this machine');
    return;
  }

  const { port } = server.address();
  try {
    assert.equal(await isPortListening(port), true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  assert.equal(await isPortListening(port), false);
});
