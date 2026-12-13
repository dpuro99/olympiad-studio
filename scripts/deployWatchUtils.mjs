// Pure helpers for scripts/deploy-watch.mjs. Kept separate from the watcher
// plumbing so the path rules that decide whether a save triggers a publish are
// covered by unit tests (tests/workflow-scripts.test.js).

import path from 'node:path';

/** GitHub Pages updates ~1 min after each publish, so batch rapid saves. */
export const DEFAULT_DEPLOY_DELAY_MS = 4000;

/** Only the paths that feed the static build; docs/tests do not republish. */
export const WATCHED_DIRS = ['src', 'public'];
export const WATCHED_ROOT_FILES = [
  'astro.config.mjs',
  'vite.config.js',
  'package.json',
  'tsconfig.json',
  '.env',
  '.env.local',
];

const IGNORED_SEGMENTS = new Set([
  'node_modules',
  'dist',
  'dist-ssr',
  '.git',
  '.astro',
  'test-results',
  'playwright-report',
  'coverage',
]);

// Editor temp files, not real edits.
const IGNORED_SUFFIXES = ['.swp', '.swo', '.tmp', '~'];
const IGNORED_PREFIXES = ['.#', '4913', '.goutputstream'];

/** Forward-slash path relative to the repo root, as the rules expect. */
export function toRelative(root, filename) {
  return path.relative(root, filename).split(path.sep).join('/');
}

export function isIgnoredPath(relativePath) {
  if (!relativePath) return true;
  const segments = relativePath.split('/');
  if (segments.some((segment) => IGNORED_SEGMENTS.has(segment))) return true;
  const base = segments[segments.length - 1];
  return (
    IGNORED_PREFIXES.some((prefix) => base.startsWith(prefix)) ||
    IGNORED_SUFFIXES.some((suffix) => base.endsWith(suffix))
  );
}

/** True when a change to this file can change the built site. */
export function isWatchedPath(relativePath) {
  if (isIgnoredPath(relativePath)) return false;
  const [first, ...rest] = relativePath.split('/');
  if (WATCHED_DIRS.includes(first)) return true;
  return rest.length === 0 && WATCHED_ROOT_FILES.includes(first);
}

/** "3 files: a.js, b.js, c.js" — short enough for a status line. */
export function describeChanges(paths, limit = 4) {
  const unique = [...new Set(paths)].sort();
  if (unique.length === 0) return 'no source changes';
  if (unique.length === 1) return unique[0];
  const shown = unique.slice(0, limit).join(', ');
  const extra = unique.length - limit;
  return `${unique.length} files: ${shown}${extra > 0 ? `, +${extra} more` : ''}`;
}

/** `--delay 6000` / `--delay=6000`, defaulting to DEFAULT_DEPLOY_DELAY_MS. */
export function parseDeployDelay(args) {
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const value = arg === '--delay' ? args[index + 1] : arg.startsWith('--delay=') ? arg.slice(8) : null;
    if (value == null) continue;
    const ms = Number(value);
    if (!Number.isFinite(ms) || ms < 0) {
      throw new Error(`Invalid --delay value: ${value}`);
    }
    return ms;
  }
  return DEFAULT_DEPLOY_DELAY_MS;
}
