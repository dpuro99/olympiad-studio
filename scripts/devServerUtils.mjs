// Pure helpers for scripts/dev-ensure.mjs. Kept separate from the process
// plumbing so the parsing that can silently pick the wrong port or PID is
// covered by unit tests (tests/workflow-scripts.test.js).

import { createConnection } from 'node:net';

export const DEFAULT_DEV_PORT = 4321;

// Mirrors astro.config.mjs `base`; unit-tested so the two cannot drift.
export const BASE_PATH = '/olympiad-studio';

export function devUrl(port = DEFAULT_DEV_PORT) {
  const path = BASE_PATH.endsWith('/') ? BASE_PATH : `${BASE_PATH}/`;
  return `http://localhost:${port}${path}`;
}

function isPortOpen(host, port) {
  return new Promise((resolve) => {
    const socket = createConnection({ host, port });
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(1000);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

/**
 * Astro binds `localhost`, which on Windows can resolve to an IPv6-only
 * listener (`[::1]:4321`). Probing only 127.0.0.1 reported such a live server
 * as down, so the wrapper started a second one and Astro exited on its lock.
 * Probe both families.
 */
export async function isPortListening(port) {
  const [ipv4, ipv6] = await Promise.all([isPortOpen('127.0.0.1', port), isPortOpen('::1', port)]);
  return ipv4 || ipv6;
}

/**
 * Read `--port <n>`, `--port=<n>` or `-p <n>` out of the args npm forwards
 * after `--`. Anything else is left for `astro dev`.
 */
export function parsePortArgs(args = [], fallback = DEFAULT_DEV_PORT) {
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    let raw;
    if (arg === '--port' || arg === '-p') raw = args[index + 1];
    else if (arg.startsWith('--port=')) raw = arg.slice('--port='.length);
    else continue;

    const port = Number.parseInt(raw ?? '', 10);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(`Invalid --port value: ${raw === undefined ? '(missing)' : JSON.stringify(raw)}`);
    }
    return port;
  }
  return fallback;
}

/**
 * Pull listener PIDs out of `netstat -ano` (win32), `lsof -t` or `ss -ltnp`.
 * `format` is explicit because the caller knows which command produced the
 * output and guessing from the text would mis-read a busy table.
 */
export function parseListeningPids(output, port, format) {
  const pids = new Set();
  for (const line of String(output ?? '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (format === 'lsof') {
      if (/^\d+$/.test(trimmed)) pids.add(Number(trimmed));
      continue;
    }

    if (format === 'ss') {
      // LISTEN 0 511 127.0.0.1:4321 0.0.0.0:* users:(("node",pid=1234,fd=20))
      const cols = trimmed.split(/\s+/);
      if (!/\bLISTEN\b/i.test(trimmed)) continue;
      if (!cols[3]?.endsWith(`:${port}`)) continue;
      for (const match of trimmed.matchAll(/pid=(\d+)/g)) pids.add(Number(match[1]));
      continue;
    }

    // netstat -ano: Proto  Local Address  Foreign Address  State  PID
    const cols = trimmed.split(/\s+/);
    if (!/\bLISTENING\b/i.test(trimmed)) continue;
    if (!cols[1]?.endsWith(`:${port}`)) continue;
    const pid = Number(cols[cols.length - 1]);
    if (Number.isInteger(pid) && pid > 0) pids.add(pid);
  }
  return [...pids];
}
