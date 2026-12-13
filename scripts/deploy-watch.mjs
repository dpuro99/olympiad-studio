#!/usr/bin/env node
// `npm run deploy:watch` — republish the GitHub Pages site after each source
// change, so the public site follows the working tree while you edit.
//
//   npm run deploy:watch                    publish now, then on every change
//   npm run deploy:watch -- --no-initial    publish only after the first change
//   npm run deploy:watch -- --delay 8000    wait longer before publishing
//
// A full build plus a gh-pages push takes tens of seconds and GitHub Pages
// needs roughly another minute, so this is not instant feedback — `npm run dev`
// is. Saves are debounced (default 4 s), publishes never overlap, and changes
// made during a publish are folded into one follow-up publish.

import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, watch, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_DEPLOY_DELAY_MS,
  WATCHED_DIRS,
  describeChanges,
  isWatchedPath,
  parseDeployDelay,
  toRelative,
} from './deployWatchUtils.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCK_FILE = path.join(ROOT, '.astro', 'deploy-watch.json');
const ASTRO_BIN = path.join(ROOT, 'node_modules', 'astro');

let delay = DEFAULT_DEPLOY_DELAY_MS;
let child = null;
let deploying = false;
let pendingPaths = [];
let timer = null;
let stopping = false;
const watchers = [];

function usage() {
  console.log(`Usage: npm run deploy:watch [-- --delay <ms>] [--no-initial]

Republishes the site with \`npm run deploy\` after source changes.
  --delay <ms>   quiet period before publishing (default ${DEFAULT_DEPLOY_DELAY_MS})
  --no-initial   skip the publish that otherwise runs on start`);
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Two watchers would race the gh-pages cache and publish out of order. */
function claimLock() {
  mkdirSync(path.dirname(LOCK_FILE), { recursive: true });
  if (existsSync(LOCK_FILE)) {
    try {
      const existing = JSON.parse(readFileSync(LOCK_FILE, 'utf8'));
      if (isProcessAlive(Number(existing?.pid))) {
        console.error(`A deploy watcher is already running (pid ${existing.pid}).`);
        console.error('Stop it first, or reuse that terminal.');
        process.exit(1);
      }
    } catch {
      // Unreadable marker: treat it as stale.
    }
  }
  writeFileSync(
    LOCK_FILE,
    `${JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }, null, 2)}\n`,
  );
}

function releaseLock() {
  try {
    rmSync(LOCK_FILE, { force: true });
  } catch {
    // Nothing useful to do while exiting.
  }
}

function killChild() {
  if (!child) return;
  if (process.platform === 'win32') {
    try {
      // `shell: true` means the direct child is cmd.exe; kill the tree so the
      // build or the gh-pages push cannot keep running headless.
      execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch {
      child.kill();
    }
  } else {
    child.kill();
  }
  child = null;
}

function publish(changes) {
  return new Promise((resolve) => {
    deploying = true;
    const label = changes.length > 0 ? describeChanges(changes) : 'initial publish';
    console.log(`\n[deploy-watch] publishing (${label})…`);
    const startedAt = Date.now();

    child = spawn('npm run deploy', { cwd: ROOT, stdio: 'inherit', shell: true });

    child.on('error', (error) => {
      console.error(`[deploy-watch] could not run npm run deploy: ${error.message}`);
      child = null;
      deploying = false;
      resolve(false);
    });
    child.on('exit', (code) => {
      child = null;
      deploying = false;
      const seconds = Math.round((Date.now() - startedAt) / 1000);
      if (code === 0) {
        console.log(`[deploy-watch] published in ${seconds}s — GitHub Pages updates shortly.`);
      } else {
        console.error(`[deploy-watch] publish failed (exit ${code}); the site is unchanged.`);
        console.error('[deploy-watch] fix the error and save again to retry.');
      }
      resolve(code === 0);
    });
  });
}

async function drain() {
  if (deploying || stopping) return;
  const pending = pendingPaths;
  pendingPaths = [];
  const ok = await publish(pending);
  // A failed publish keeps waiting for the next save instead of retrying in a
  // loop; edits made during a publish go out together in one follow-up.
  if (ok && pendingPaths.length > 0) {
    schedule();
  }
}

function schedule() {
  if (stopping) return;
  const alreadyScheduled = Boolean(timer);
  if (timer) clearTimeout(timer);
  if (!alreadyScheduled) {
    console.log(`[deploy-watch] change detected — publishing after ${delay} ms of quiet`);
  }
  timer = setTimeout(() => {
    timer = null;
    if (deploying) return; // drain() reschedules when the publish finishes
    void drain();
  }, delay);
}

function watchPath(target, recursive) {
  if (!existsSync(target)) return;
  try {
    watchers.push(
      watch(target, { recursive }, (_event, filename) => {
        if (!filename || stopping) return;
        const relative = toRelative(ROOT, path.join(target, filename.toString()));
        if (!isWatchedPath(relative)) return;
        pendingPaths.push(relative);
        schedule();
      }),
    );
  } catch (error) {
    console.warn(`[deploy-watch] cannot watch ${toRelative(ROOT, target)}: ${error.message}`);
  }
}

function shutdown(reason) {
  if (stopping) return;
  stopping = true;
  if (timer) clearTimeout(timer);
  for (const watcher of watchers) {
    try {
      watcher.close();
    } catch {
      // Already closed.
    }
  }
  killChild();
  releaseLock();
  console.log(`\n[deploy-watch] stopped (${reason}).`);
  process.exit(0);
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    usage();
    return;
  }

  try {
    delay = parseDeployDelay(argv);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }

  if (!existsSync(ASTRO_BIN)) {
    console.error('Astro is not installed — run `npm install` first.');
    process.exit(1);
  }

  claimLock();
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  console.log(`[deploy-watch] watching ${WATCHED_DIRS.join(', ')} and build config for changes`);
  console.log(`[deploy-watch] publishes ${delay} ms after the last save; Ctrl+C to stop.`);

  for (const dir of WATCHED_DIRS) watchPath(path.join(ROOT, dir), true);
  watchPath(ROOT, false); // root config files only, filtered by isWatchedPath

  if (!argv.includes('--no-initial')) {
    const ok = await publish([]);
    if (!ok) console.warn('[deploy-watch] initial publish failed; waiting for changes.');
  }
  if (!stopping) console.log('[deploy-watch] waiting for changes…');
}

await main();
