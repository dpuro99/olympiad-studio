#!/usr/bin/env node
// `npm run dev` entry point that starts the Astro dev server only when one is
// not already serving, so re-running it never leaves two servers fighting over
// the same port (the stale-server trap recorded in memory_bank).
//
//   npm run dev            start, or report the server already running
//   npm run dev:stop       stop Astro's tracked server, cleaning its lockfile
//   npm run dev:restart    stop, then start
//   npm run dev:status     report Astro's tracked server
//
// Playwright deliberately does NOT use this wrapper: it must own and kill the
// server itself, so playwright.config.js runs `npm run dev:raw`.

import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  BASE_PATH,
  devUrl,
  isPortListening,
  parseListeningPids,
  parsePortArgs,
} from './devServerUtils.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASTRO_BIN = path.join(ROOT, 'node_modules', 'astro', 'bin', 'astro.mjs');
// Astro tracks its own server here (`astro dev stop|status` read the same
// file). It is per project, not per port: a tracked server on another port
// still blocks `astro dev`.
const LOCK_FILE = path.join(ROOT, '.astro', 'dev.json');
const OUR_FLAGS = new Set(['--stop', '--restart', '--status', '--help', '-h']);

function usage() {
  console.log(`Usage: npm run dev [-- <astro dev args>]

Starts the Astro dev server unless one is already running.
  --stop      stop the tracked dev server
  --restart   stop it, then start a fresh one
  --status    report the tracked dev server
  --port <n>  use another port (default 4321)`);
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

/** Read Astro's lockfile, ignoring a dead PID (Astro clears stale locks). */
function readLiveLock() {
  if (!existsSync(LOCK_FILE)) return null;
  try {
    const lock = JSON.parse(readFileSync(LOCK_FILE, 'utf8'));
    if (!isProcessAlive(Number(lock?.pid))) return null;
    return lock;
  } catch {
    return null;
  }
}

/**
 * Confirm the listener is this app rather than an unrelated process. A port
 * that answers with this app's base path is "ours"; one that cannot be
 * identified is treated as ours too (it may still be booting), so the wrapper
 * never starts a competing server.
 */
async function identify(port) {
  try {
    const response = await fetch(devUrl(port), {
      signal: AbortSignal.timeout(4000),
      redirect: 'manual',
    });
    const body = await response.text();
    return body.includes(BASE_PATH.replace(/^\//, '')) ? 'ours' : 'other';
  } catch {
    return 'unknown';
  }
}

function findListeningPids(port) {
  const run = (command, args) =>
    execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

  if (process.platform === 'win32') {
    return parseListeningPids(run('netstat', ['-ano']), port, 'win32');
  }
  try {
    return parseListeningPids(run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t']), port, 'lsof');
  } catch {
    try {
      return parseListeningPids(run('ss', ['-ltnp']), port, 'ss');
    } catch {
      return [];
    }
  }
}

function runAstro(args) {
  return execFileSync(process.execPath, [ASTRO_BIN, ...args], { cwd: ROOT, stdio: 'inherit' });
}

/**
 * Stop Astro's tracked server (any port, foreground or background) so its
 * lockfile is cleaned up. Anything left listening on `port` is an untracked
 * process (`--ignore-lock`, another clone), which is killed by PID.
 */
async function stopServer(port) {
  const lock = readLiveLock();
  if (!lock && !(await isPortListening(port))) {
    console.log(`No dev server is running (port ${port}).`);
    return;
  }

  try {
    runAstro(['dev', 'stop']);
  } catch {
    console.log('astro dev stop did not complete; falling back to the port.');
  }

  if (!(await isPortListening(port))) return;

  const pids = findListeningPids(port).filter((pid) => pid > 0 && pid !== process.pid);
  if (pids.length === 0) {
    console.error(`Port ${port} is still in use but its process could not be identified.`);
    process.exitCode = 1;
    return;
  }
  for (const pid of pids) {
    try {
      if (process.platform === 'win32') {
        execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'inherit' });
      } else {
        process.kill(pid, 'SIGTERM');
      }
      console.log(`Stopped untracked listener (pid ${pid}) on port ${port}.`);
    } catch (error) {
      console.error(`Could not stop pid ${pid} on port ${port}: ${error.message}`);
      process.exitCode = 1;
    }
  }
}

function startServer(port, forwardArgs) {
  if (!existsSync(ASTRO_BIN)) {
    console.error('Astro is not installed — run `npm install` first.');
    process.exit(1);
  }

  console.log(`Starting dev server at ${devUrl(port)}`);
  console.log('Stop it with `npm run dev:stop`.');

  const child = spawn(process.execPath, [ASTRO_BIN, 'dev', ...forwardArgs], {
    cwd: ROOT,
    stdio: 'inherit',
  });

  const forward = (signal) => {
    if (!child.killed) child.kill(signal);
  };
  process.on('SIGINT', () => forward('SIGINT'));
  process.on('SIGTERM', () => forward('SIGTERM'));

  child.on('error', (error) => {
    console.error(`Could not start the dev server: ${error.message}`);
    process.exit(1);
  });
  child.on('exit', async (code, signal) => {
    if (code === 0 || signal) {
      process.exit(code ?? 0);
      return;
    }
    // Astro exits non-zero when `astro dev stop` (or a restart) terminates it,
    // so only report a failure if something is still holding the port.
    const lockAfterExit = readLiveLock();
    const stillRunning = Boolean(lockAfterExit) || (await isPortListening(port));
    if (!stillRunning) {
      console.log('Dev server stopped.');
      process.exit(0);
      return;
    }
    console.error(`Dev server exited with code ${code}. If port ${port} is taken, run \`npm run dev:stop\`.`);
    process.exit(code ?? 1);
  });
}

async function main() {
  const argv = process.argv.slice(2);
  const flags = new Set(argv.filter((arg) => OUR_FLAGS.has(arg)));
  const forwardArgs = argv.filter((arg) => !OUR_FLAGS.has(arg));

  if (flags.has('--help') || flags.has('-h')) {
    usage();
    return;
  }

  let port;
  try {
    port = parsePortArgs(forwardArgs);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }

  if (flags.has('--status')) {
    runAstro(['dev', 'status']);
    return;
  }

  if (flags.has('--stop')) {
    await stopServer(port);
    return;
  }

  if (flags.has('--restart')) {
    await stopServer(port);
    startServer(port, forwardArgs);
    return;
  }

  const lock = readLiveLock();
  if (lock) {
    if (Number(lock.port) === port) {
      console.log(`Dev server already running at ${lock.url ?? devUrl(port)} (pid ${lock.pid}) — nothing to start.`);
      return;
    }
    console.error(
      `Astro already tracks a dev server for this project on port ${lock.port} (pid ${lock.pid}).`,
    );
    console.error(`Start that one, or stop it first: npm run dev:stop (then npm run dev -- --port ${port}).`);
    process.exit(1);
  }

  if (await isPortListening(port)) {
    const owner = await identify(port);
    if (owner === 'other') {
      console.error(`Port ${port} is in use by something that is not Olympiad Studio.`);
      console.error('Stop it, or pick another port: npm run dev -- --port 4322');
      process.exit(1);
    }
    const suffix = owner === 'unknown' ? ' (could not confirm it is this app)' : '';
    console.log(`Dev server already running at ${devUrl(port)}${suffix} — nothing to start.`);
    return;
  }

  startServer(port, forwardArgs);
}

await main();
