import { expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ACTIVE_SEASON } from '../../src/seasons/manifest.js';
import { fileStem, storageKey } from '../../src/seasons/storageKeys.js';

export const BASE_PATH = '/olympiad-studio/';
export const PROFILE_KEY = 'olympiad-studio.profile';
export const SCREENSHOT_DIR = 'test-results/screenshots';
// First paint after a source edit races Astro's dependency optimization on the
// OneDrive mount: the app shell can take >20 s even though the bundle is tiny.
// This budget covers that dev-server stall, not slow application code.
export const SHELL_READY_TIMEOUT = 40_000;

export const SEASON_YEAR = ACTIVE_SEASON.year;

// Reference-compiler keys/stems come from the season layer, so a season bump
// updates the harness instead of leaving stale literals behind.
const COMPILER_MODULES = {
  anatomy: 'reference-sheet',
  designergenes: 'reference-sheet',
  chemlab: 'reference-sheet',
  circuitlab: 'reference-binder',
  dynamicplanet: 'reference-binder',
  rocksandminerals: 'reference-binder'
};

export const COMPILER_STORAGE_KEYS = Object.fromEntries(
  Object.entries(COMPILER_MODULES).map(([event, moduleId]) => [event, storageKey(event, moduleId)])
);

export const COMPILER_FILE_STEMS = Object.fromEntries(
  Object.entries(COMPILER_MODULES).map(([event, moduleId]) => [event, fileStem(event, moduleId)])
);

/**
 * Astro serves real routes: there is no session navigation payload to seed.
 * Browser-local profile state is seeded before the first document load.
 * Seeding is an initial state, not a reset on every reload: an edited profile
 * must survive navigation.
 */
export function seedBrowserState(page, { profile, rawProfile } = {}) {
  const seededProfile = profile
    ? {
      displayName: profile.displayName ?? 'Guest',
      level: profile.level ?? 'regional',
      starredEventIds: [...new Set(profile.starredEventIds || [])]
    }
    : null;
  return page.addInitScript((payload) => {
    if (payload.rawProfile !== undefined) {
      localStorage.setItem(payload.profileKey, payload.rawProfile);
    } else if (payload.profile && !localStorage.getItem(payload.profileKey)) {
      localStorage.setItem(payload.profileKey, JSON.stringify(payload.profile));
    }
  }, {
    profileKey: PROFILE_KEY,
    profile: seededProfile,
    rawProfile
  });
}

/**
 * Route builders for the Astro static pages. Routes are relative to BASE_PATH
 * so the configured baseURL stays the single source of truth for the host.
 */
export function modulePath(eventId, moduleId) {
  if (moduleId.endsWith('-reference-compiler')) return `compiler/${eventId}`;
  return `events/${eventId}/${moduleId}`;
}

export function generalToolPath(toolId) {
  return `general/${toolId}`;
}

export function fullUrl(route = '') {
  return `${BASE_PATH}${route.replace(/^\/+/, '')}`;
}

/**
 * Full document navigation with the same ready guard for every route. The
 * module/app shell must show its persistent header; the 404 page only needs
 * a rendered body because its layout can legitimately omit app chrome.
 */
export async function visit(page, route = '') {
  const url = fullUrl(route);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  // The generated shell paints before React attaches handlers. Waiting for the
  // app's hydration marker keeps click flows from racing that gap on a cold
  // dev server, where the shell is visible but the picker button is inert.
  await page.waitForSelector('html[data-app-hydrated="true"]', { timeout: SHELL_READY_TIMEOUT });
  await page.evaluate(() => window.scrollTo(0, 0));
  return url;
}

async function openRoute(page, route, options = {}) {
  const errors = trackConsoleIssues(page);
  if (options.profile || options.rawProfile) {
    await seedBrowserState(page, options);
  }
  await visit(page, route, options);
  return errors;
}

export function openLanding(page, options = {}) {
  return openRoute(page, '', options);
}

export function openDashboard(page, options = {}) {
  return openRoute(page, 'dashboard', options);
}

export function openAllTools(page, options = {}) {
  return openRoute(page, 'all-tools', options);
}

export function openCompiler(page, { eventId, ...options } = {}) {
  return openRoute(page, `compiler/${eventId}`, options);
}

export function openUnknownRoute(page, route = 'this-route-does-not-exist') {
  return openRoute(page, route);
}

/** Both landing CTAs are real anchors after the Astro migration. */
export function guestEntryLinks(page) {
  return page.getByRole('link', { name: /Continue as guest|Enter the studio without signing in/ });
}

export function guestEntryLink(page) {
  return guestEntryLinks(page).first();
}

const TELEMETRY_RE = /supabase|auth-js|AuthRetryableFetchError|SessionMissingError|analytics|react-ga|google|gapi|favicon|google-analytics|googletagmanager/i;

export function trackConsoleIssues(page) {
  const issues = [];
  page.on('pageerror', (error) => {
    issues.push(`pageerror: ${error.message}`);
  });
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    const locationUrl = typeof msg.location === 'function' ? msg.location()?.url || '' : '';
    // Benign noise expected in guest/mock analytics mode. The URL matters here:
    // Chromium often omits it from the message text for a failed subresource.
    if (TELEMETRY_RE.test(`${text} ${locationUrl}`)) return;
    // A stalled telemetry beacon or a WSL/Windows network flap can surface as a
    // bare network-status message. Only ignore it when it is not coming from a
    // built app-resource URL; a failed app bundle is a real error and will also
    // break rendering assertions.
    if (/ERR_NETWORK_(IO_SUSPENDED|CHANGED)/i.test(text) && !/\/olympiad-studio\//.test(locationUrl)) return;
    issues.push(`console.error: ${text}`);
  });
  page.on('requestfailed', (request) => {
    const url = request.url();
    if (/\.(png|jpg|jpeg|svg|webp|woff2?|gif|ico|css)/i.test(url)) return;
    // Third-party telemetry can fail with transient network errors under the
    // Windows interop browser; the console handler already ignores it.
    if (/google-analytics|googletagmanager|google|gapi|analytics/i.test(url)) return;
    const failure = request.failure()?.errorText || '';
    // The dev server serves the unbundled module graph from /src/. A network
    // adapter change during a long sweep fails those HMR module fetches with
    // ERR_NETWORK_CHANGED even though the page rendered; built assets under the
    // base path are still asserted below, so a real bundle failure cannot hide.
    if (/ERR_NETWORK_CHANGED/i.test(failure) && !new URL(url).pathname.startsWith(BASE_PATH)) return;
    // Astro's ClientRouter can cancel a duplicate page fetch when a navigation
    // supersedes a prefetch. The rendering assertions prove the route loaded;
    // a cancelled asset still fails above, so it cannot hide a broken bundle.
    if (request.method() === 'GET' && /ERR_ABORTED/i.test(failure)) {
      const pathname = new URL(url).pathname;
      const lastSegment = pathname.split('/').filter(Boolean).pop() || '';
      if (pathname.startsWith(BASE_PATH) && !pathname.includes('/_astro/') && !/\.[a-z0-9]+$/i.test(lastSegment)) return;
    }
    issues.push(`requestfailed: ${request.method()} ${url} ${failure}`);
  });
  return issues;
}

export async function expectStarConfirmation(page, eventName, action = 'add') {
  const title = action === 'add'
    ? `Add ${eventName} to My Events?`
    : `Remove ${eventName} from My Events?`;
  const dialog = page.getByRole('dialog', { name: title });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  return dialog;
}

export async function confirmStar(page, action = 'add') {
  const label = action === 'add' ? 'Add to My Events' : 'Remove from My Events';
  await page.getByRole('dialog').getByRole('button', { name: label }).click();
}

export async function captureSnapshot(page, testInfo, name) {
  const safeName = name.replace(/[^a-z0-9_-]+/gi, '_');
  const shotPath = path.join(SCREENSHOT_DIR, `${safeName}.png`);
  const domPath = path.join(SCREENSHOT_DIR, `${safeName}.txt`);
  mkdirSync(path.dirname(shotPath), { recursive: true });
  // Long sweeps can stall on a font request; screenshots are audit evidence,
  // not a 15-second performance assertion.
  await page.screenshot({ path: shotPath, fullPage: true, timeout: 30_000 });
  const text = await page.locator('body').innerText();
  writeFileSync(domPath, text);
  return { shotPath, domPath };
}

export function openModule(page, testInfo, { eventId, moduleId, ...options }) {
  return openRoute(page, modulePath(eventId, moduleId), options);
}

export function openGeneralTool(page, { toolId, ...options }) {
  return openRoute(page, generalToolPath(toolId), options);
}

/**
 * A `requiresAuth` tool never mounts for a guest: App renders the shared
 * AuthRequired view instead. The guard therefore asserts what a guest really
 * gets, rather than a tool body that is deliberately unreachable.
 */
export async function expectModuleRendered(page, { label, expectText, requiresAuth = false }) {
  const h1 = page.locator('h1').filter({ hasText: label });
  await expect(h1).toBeVisible({ timeout: 20_000 });
  const main = page.locator('#main-content');
  if (requiresAuth) {
    await expect(main.getByRole('heading', { name: `Sign in to use ${label}`, level: 2 })).toBeVisible();
    await expect(main.getByRole('button', { name: 'Sign in with Google to unlock this tool' })).toBeVisible();
  } else if (expectText) {
    // Scope to main content: the nav breadcrumb repeats the tool label but is
    // hidden at 375px, so a page-wide getByText().first() would match it first.
    await expect(main.getByText(new RegExp(escapeRegExp(expectText))).first())
      .toBeVisible({ timeout: 20_000 });
  }
  await expectUniqueHeadingNames(page);
}

export function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function extractPdfText(buffer) {
  // Lazy import: pdf-parse pulls in pdfjs-dist (heavy); only PDF checks pay for it.
  const { PDFParse } = await import('pdf-parse');
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    return result.text || '';
  } finally {
    await parser.destroy();
  }
}

/**
 * Render the current page as a real PDF (print CSS media, like a human's
 * print preview) and assert the sheet's content actually made it onto paper.
 * This is the regression guard for the blank-printout bug.
 */
export async function captureSheetPdf(page, expectedText) {
  const buffer = await page.pdf({ format: 'A4', printBackground: true });
  expect(buffer.length, 'PDF must not be empty').toBeGreaterThan(1000);
  const text = await extractPdfText(buffer);
  expect(text.toLowerCase(), 'printed sheet must contain its content').toContain(expectedText.toLowerCase());
  return { bytes: buffer.length, textLength: text.length };
}

/**
 * Assert no horizontal page overflow at a given viewport width.
 */
export async function expectNoHorizontalOverflow(page, viewportWidth) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth
  }));
  expect(scrollWidth, `no horizontal overflow at ${viewportWidth}px`).toBeLessThanOrEqual(Math.max(viewportWidth, clientWidth) + 1);
}

/**
 * A11y guard: every visible heading on a page must have a unique accessible
 * name (case/whitespace-insensitive) so heading navigation is unambiguous.
 * aria-hidden subtrees (e.g. the print area) are excluded by role queries.
 */
export async function expectUniqueHeadingNames(page) {
  const headings = await page.getByRole('heading').all();
  const seen = new Map();
  for (const heading of headings) {
    const name = (await heading.textContent() || '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (!name) continue;
    if (seen.has(name)) {
      const level = await heading.evaluate((node) => Number(node.tagName.replace('H', '')));
      throw new Error(`Duplicate visible heading name "${name}" (also a <h${seen.get(name)}>, this is <h${level}>)`);
    }
    seen.set(name, await heading.evaluate((node) => Number(node.tagName.replace('H', ''))));
  }
}

/**
 * Press Tab repeatedly and assert each expected control ends up focused.
 */
export async function expectTabReaches(page, labels, limit = 60) {
  const reached = new Set();
  await page.evaluate(() => window.scrollTo(0, 0));
  for (let i = 0; i < limit; i += 1) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement;
      return el ? (el.getAttribute('aria-label') || el.textContent || '').trim() : '';
    });
    if (info) reached.add(info);
    if (reached.size >= labels.length && [...labels].every((l) => [...reached].some((r) => r.toLowerCase().includes(l.toLowerCase())))) break;
  }
  for (const label of labels) {
    expect([...reached].some((r) => r.toLowerCase().includes(label.toLowerCase())),
      `Tab navigation should reach a control with "${label}"`).toBeTruthy();
  }
}

/**
 * Assert the print stylesheet actually reveals the reference sheet under
 * print media. Guards against the regression where ancestor `display:none`
 * blanked the printed page: `emulateMedia` applies `@media print` without
 * needing a real print dialog.
 */
export async function expectPrintSheetRenders(page, expectedText) {
  await page.emulateMedia({ media: 'print' });
  try {
    const area = page.locator('.reference-print-area');
    await expect(area).toBeVisible();
    const box = await area.boundingBox();
    expect(box && box.width > 0 && box.height > 0).toBeTruthy();
    if (expectedText) await expect(area).toContainText(expectedText);
  } finally {
    await page.emulateMedia({ media: 'screen' });
  }
}

/**
 * Full user flow for the shared Reference & Study Compiler:
 * mark an objective confident, author a block, watch the budget, prune,
 * save to localStorage, export JSON, and clear with confirmation.
 */
export async function flowReferenceCompiler(page, testInfo, { eventId, pdfText } = {}) {
  const errors = await openModule(page, testInfo, { eventId, moduleId: `${eventId}-reference-compiler` });
  const storageKey = COMPILER_STORAGE_KEYS[eventId];
  const fileStem = COMPILER_FILE_STEMS[eventId];

  await expect(page.getByRole('heading', { name: 'Reference & Study Compiler', level: 1 })).toBeVisible();
  await expect(page.getByText(/Allowed resource:/)).toBeVisible();

  // 1. Study progress: mark the first objective Confident.
  await expect(page.getByText(/confident/).first()).toBeVisible();
  const statusGroup = page.locator('[role="group"][aria-label^="Status for"]').first();
  await statusGroup.getByRole('button', { name: 'Confident' }).click();
  await expect(page.getByText(/1\/[\d]+ confident/)).toBeVisible();

  // 2. Author a reference block attached to the first objective.
  await page.getByPlaceholder('e.g. Respiratory volumes').fill('Audit block title');
  await page.getByPlaceholder('Write the facts, diagram notes, or values you want on the sheet.').fill('Facts verified by the audit harness.');
  await page.getByRole('button', { name: 'Add block' }).click();
  await expect(page.getByRole('status').last()).toContainText('Reference block added.');
  await expect(page.getByText('Audit block title').first()).toBeVisible();

  // 2b. The sheet must be printable: the print stylesheet has to reveal the
  //     print area (regression guard for a blank printed page).
  await expectPrintSheetRenders(page, 'Audit block title');

  // 2c. Click the real Print button (headless no-op, but must not error) and,
  //     where requested, capture an actual PDF and verify its text content.
  await page.getByRole('button', { name: 'Print sheet' }).click();
  expect(errors).toEqual([]);
  if (pdfText) await captureSheetPdf(page, pdfText);

  // 3. Prune confident objectives from the sheet preview.
  await page.getByText('Sheet preview hides Confident objectives').click();
  await expect(page.locator('.reference-print-area')).toContainText('confident objectives hidden');

  // 4. Change text density preset and watch the budget update.
  const densitySelect = page.locator('label').filter({ hasText: 'Text density' }).locator('select');
  await densitySelect.selectOption('compact');

  // 5. Save locally and verify persistence in localStorage.
  await page.getByRole('button', { name: 'Save in this browser' }).click();
  await expect(page.getByRole('status').last()).toContainText('Reference sheet saved in this browser.');
  const stored = await page.evaluate((key) => window.localStorage.getItem(key), storageKey);
  expect(stored).toBeTruthy();
  expect(stored).toContain('Audit block title');

  // 6. Export the JSON backup (download).
  const downloadPromise = page.waitForEvent('download', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Export JSON backup' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe(`${fileStem}.json`);

  // 7. Clear the sheet with confirmation and confirm localStorage is empty.
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Clear sheet' }).click();
  await expect(page.getByRole('status').last()).toContainText('Reference sheet cleared.');
  const afterClear = await page.evaluate((key) => window.localStorage.getItem(key), storageKey);
  expect(afterClear).toBeNull();
  await expect(page.getByText('Compiled blocks (0)')).toBeVisible();
  await captureSnapshot(page, testInfo, `compiler_${eventId}`);
  expect(errors).toEqual([]);
}