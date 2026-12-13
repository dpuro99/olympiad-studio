import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  captureSnapshot,
  confirmStar,
  expectModuleRendered,
  expectNoHorizontalOverflow,
  guestEntryLink,
  guestEntryLinks,
  openDashboard,
  openGeneralTool,
  openLanding,
  openModule,
  SEASON_YEAR,
  SHELL_READY_TIMEOUT,
  visit
} from '../helpers.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const rawAppMap = JSON.parse(readFileSync(path.join(here, '../app-map.json'), 'utf8'));
const withSeason = (text) => text.replaceAll('{year}', String(SEASON_YEAR));
const appMap = {
  ...rawAppMap,
  events: rawAppMap.events.map((event) => ({
    ...event,
    modules: event.modules.map((module) => ({
      ...module,
      label: withSeason(module.label),
      expectText: withSeason(module.expectText)
    }))
  })),
  generalTools: rawAppMap.generalTools.map((tool) => ({
    ...tool,
    label: withSeason(tool.label),
    expectText: withSeason(tool.expectText)
  }))
};

test('landing page loads and a guest can enter from the landing view', async ({ page }, testInfo) => {
  const errors = await openLanding(page);
  await expect(page.getByText('Olympiad Studio').first()).toBeVisible({ timeout: SHELL_READY_TIMEOUT });
  await expect(guestEntryLinks(page)).toHaveCount(2);
  await guestEntryLink(page).click();
  await expect(page).toHaveURL(/\/olympiad-studio\/dashboard\/?$/);
  await page.waitForSelector('.dashboard-shell', { timeout: SHELL_READY_TIMEOUT });
  await captureSnapshot(page, testInfo, 'landing_guest_entry');
  expect(errors).toEqual([]);
});

test('guest can star an event on the dashboard and open one of its tools', async ({ page }, testInfo) => {
  const errors = await openDashboard(page);
  // The empty profile offers the Choose events dropdown on the Dashboard.
  await page.getByRole('button', { name: /^Choose events/ }).click();
  const picker = page.getByRole('dialog', { name: 'Choose events' });
  await picker.getByRole('button', { name: 'Star Electric Vehicle' }).click();
  await confirmStar(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'Open Score Calculator' })).toBeVisible();
  await page.getByRole('link', { name: 'Open Score Calculator' }).click();
  await expect(page).toHaveURL(/\/olympiad-studio\/events\/ev\/score\/?$/);
  await expect(page.getByRole('heading', { name: 'Score Calculator', level: 1 }))
    .toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Electric Vehicle score calculator')).toBeVisible();
  await captureSnapshot(page, testInfo, 'clickthrough_ev_score');
  expect(errors).toEqual([]);
});

test('legacy dark preferences and system dark mode cannot change the site appearance', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('olympiad-studio-theme', 'dark');
    localStorage.setItem('olympiad-studio.profile', JSON.stringify({ theme: 'dark' }));
  });
  await visit(page, 'dashboard');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('.app-nav-icon')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Switch to .* mode/ })).toHaveCount(0);
  const lightBackground = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(lightBackground).toBe('rgb(255, 248, 241)');
  await page.getByRole('link', { name: 'All Tools', exact: true }).first().click();
  await expect(page).toHaveURL(/\/olympiad-studio\/all-tools\/?$/);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(lightBackground);
});

for (const event of appMap.events) {
  for (const module of event.modules) {
    test(`${event.code}/${module.id} renders ("${module.label}")`, async ({ page }, testInfo) => {
      const errors = await openModule(page, testInfo, { eventId: event.code, moduleId: module.id });
      await expectModuleRendered(page, {
        label: module.label,
        expectText: module.expectText
      });
      await captureSnapshot(page, testInfo, `module_${event.code}_${module.id}`);
      expect(errors).toEqual([]);
    });
  }
}

for (const event of appMap.events) {
  for (const module of event.modules) {
    test(`${event.code}/${module.id} fits a 375px phone viewport`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
      const page = await context.newPage();
      const errors = await openModule(page, null, { eventId: event.code, moduleId: module.id });
      await expectModuleRendered(page, { label: module.label, expectText: module.expectText });
      await expectNoHorizontalOverflow(page, 375);
      await page.screenshot({ path: `test-results/screenshots/mobile_${event.code}_${module.id}.png`, fullPage: true });
      expect(errors).toEqual([]);
      await context.close();
    });
  }
}

for (const tool of appMap.generalTools) {
  test(`general/${tool.id} renders ("${tool.label}")`, async ({ page }, testInfo) => {
    const errors = await openGeneralTool(page, { toolId: tool.id });
    await expectModuleRendered(page, {
      label: tool.label,
      expectText: tool.expectText,
      requiresAuth: tool.requiresAuth
    });
    await captureSnapshot(page, testInfo, `general_${tool.id}`);
    expect(errors).toEqual([]);
  });

  test(`general/${tool.id} fits a 375px phone viewport`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const page = await context.newPage();
    const errors = await openGeneralTool(page, { toolId: tool.id });
    await expectModuleRendered(page, {
      label: tool.label,
      expectText: tool.expectText,
      requiresAuth: tool.requiresAuth
    });
    await expectNoHorizontalOverflow(page, 375);
    await page.screenshot({ path: `test-results/screenshots/mobile_general_${tool.id}.png`, fullPage: true });
    expect(errors).toEqual([]);
    await context.close();
  });
}

test('dashboard shell spans the full viewport at desktop and phone widths', async ({ browser }) => {
  for (const width of [721, 720, 375]) {
    const context = await browser.newContext({ viewport: { width, height: 812 } });
    const page = await context.newPage();
    await openDashboard(page);
    await page.waitForSelector('.dashboard-shell', { timeout: SHELL_READY_TIMEOUT });
    const shellWidth = await page.locator('.dashboard-shell').evaluate((el) => el.getBoundingClientRect().width);
    expect(shellWidth, `dashboard shell is full width at ${width}px`).toBeGreaterThanOrEqual(width - 1);
    await expectNoHorizontalOverflow(page, width);
    await context.close();
  }
});

test('EV score calculator stays usable on a narrow phone viewport', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const page = await context.newPage();
  const errors = await openModule(page, null, { eventId: 'ev', moduleId: 'score' });
  await expect(page.getByText('Electric Vehicle score calculator')).toBeVisible();
  const { scrollWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth
  }));
  expect(scrollWidth).toBeLessThanOrEqual(400);
  await page.screenshot({ path: 'test-results/screenshots/mobile_ev_score.png' });
  await context.close();
  expect(errors).toEqual([]);
});