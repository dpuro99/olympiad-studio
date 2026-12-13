#!/usr/bin/env node
// Point this clone's git hooks at the tracked scripts/githooks directory so
// hooks survive across machines and are reviewable in the repo. Runs from
// `npm run hooks:install` and automatically from `prepare`; it is a no-op
// outside a git working tree and never fails an install.

import { execFileSync } from 'node:child_process';
import { chmodSync, readdirSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOOKS_DIR = 'scripts/githooks';

const run = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

try {
  run(['rev-parse', '--git-dir']);
} catch {
  console.log('hooks:install: not a git working tree — skipped.');
  process.exit(0);
}

const hooksPath = path.join(ROOT, HOOKS_DIR);
for (const name of readdirSync(hooksPath)) {
  if (name.endsWith('.md')) continue;
  try {
    // Git only runs hooks it considers executable. A no-op on mounts that
    // ignore the mode bit (Windows checkouts emulate it).
    chmodSync(path.join(hooksPath, name), 0o755);
  } catch {
    // Keep going: the file is still picked up by core.hooksPath on Windows.
  }
}

try {
  run(['config', '--local', 'core.hooksPath', HOOKS_DIR]);
  console.log(`hooks:install: core.hooksPath -> ${HOOKS_DIR} (pre-push deploys on pushes to main).`);
} catch (error) {
  const detail = String(error.stderr || error.message).trim();
  console.log(`hooks:install: could not set core.hooksPath — skipped. ${detail}`);
}
