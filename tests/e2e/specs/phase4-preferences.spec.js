import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { BASE_PATH, SHELL_READY_TIMEOUT } from '../helpers.js';
import { syncOwnerToken } from '../../../src/data/practiceUtils.js';

const STORAGE_KEY = 'olympiad-studio.user-preferences';
const USER_ID = 'user-a';
const PROFILE = {
	displayName: 'Ada',
	level: 'state',
	starredEventIds: ['ev', 'anatomy'],
	toolPreferences: { 'ev-score': { units: 'metric' } },
	preferences: { reducedMotion: true }
};
const ACCOUNT_PREFS = {
	displayName: 'Account Ada',
	level: 'national',
	starredEventIds: ['circuitlab'],
	toolPreferences: {},
	preferences: {}
};
const HARNESS_PATH = fileURLToPath(new URL('../fixtures/preferences-sync-harness.jsx', import.meta.url));
const HARNESS_URL = `/@fs/${encodeURI(HARNESS_PATH.replace(/\\/g, '/').replace(/^\/+/, ''))}`;

async function seedAndOpen(page, { localProfile = null, remotePrefs = null, loadResult = null, localOwnerToken = null } = {}) {
	await page.addInitScript((config) => {
		window.__preferencesSyncCalls = [];
		window.__preferencesSyncLoadCalls = 0;
		window.__remotePrefs = config.remotePrefs;
		window.__preferencesSyncHarness = {
			userId: config.userId,
			storageKey: config.storageKey,
			localProfile: config.localProfile,
			localOwnerToken: config.localOwnerToken,
			store: {
				async loadPreferences() {
					window.__preferencesSyncLoadCalls += 1;
					if (config.loadResult && config.loadResult.ok === false) return config.loadResult;
					return { ok: true, data: window.__remotePrefs };
				},
				async savePreferences(prefs, clientUpdatedAt, baseRevision) {
					const args = [prefs, clientUpdatedAt, baseRevision];
					window.__preferencesSyncCalls.push(args);
					const remote = window.__remotePrefs;
					const revision = remote?.revision ?? 0;
					if (remote && revision !== baseRevision) {
						return { ok: false, reason: 'conflict', remote };
					}
					const saved = { ...prefs, revision: revision + 1 };
					window.__remotePrefs = saved;
					return { ok: true, data: saved, revision: saved.revision };
				}
			}
		};
	}, {
		userId: USER_ID,
		storageKey: STORAGE_KEY,
		localProfile,
		remotePrefs,
		loadResult,
		localOwnerToken
	});
	await page.goto(BASE_PATH, { waitUntil: 'domcontentloaded' });
	await page.waitForSelector('header', { timeout: SHELL_READY_TIMEOUT });
	await page.evaluate(() => {
		let container = document.getElementById('preferences-sync-harness');
		if (!container) {
			container = document.createElement('div');
			container.id = 'preferences-sync-harness';
			document.body.appendChild(container);
		}
	});
	await page.evaluate(async (url) => { await import(url); }, HARNESS_URL);
	await page.waitForFunction(() => window.__preferencesSyncState?.loaded === true);
	await page.waitForFunction(() => Boolean(window.__preferencesSyncActions));
}

const stateOf = (page) => page.evaluate(() => window.__preferencesSyncState);
const callCount = (page) => page.evaluate(() => window.__preferencesSyncCalls.length);

test('a browser profile is uploaded as the first backup when the account has no copy', async ({ page }) => {
	await seedAndOpen(page, { localProfile: PROFILE, remotePrefs: null });

	await page.waitForFunction(() => window.__preferencesSyncCalls.length === 1);
	const [saved, stamp] = await page.evaluate(() => window.__preferencesSyncCalls[0]);
	expect(saved).toMatchObject({
		displayName: 'Ada',
		starredEventIds: ['ev', 'anatomy'],
		preferences: { reducedMotion: true }
	});
	expect(Number.isNaN(Date.parse(stamp))).toBe(false);

	await page.waitForFunction(
		() => window.__preferencesSyncState?.status?.message === 'This browser’s preferences are now backed up to your account.'
	);
	const state = await stateOf(page);
	expect(state.prefs.displayName).toBe('Ada');
	expect(state.busy).toBe(false);
	// The profile is mirrored under the preferences key as well.
	expect(JSON.parse(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).displayName).toBe('Ada');
	expect(await callCount(page)).toBe(1);
});

test('an existing account copy is adopted, never overwritten by the browser profile', async ({ page }) => {
	await seedAndOpen(page, { localProfile: PROFILE, remotePrefs: ACCOUNT_PREFS });

	await page.waitForFunction(() => window.__preferencesSyncState?.prefs?.displayName === 'Account Ada');
	const state = await stateOf(page);
	expect(state.prefs.starredEventIds).toEqual(['circuitlab']);
	expect(state.status.message).toBe('Account preferences loaded.');
	expect(await callCount(page)).toBe(0);
});

test('a profile owned by another account is cleared, never inherited', async ({ page }) => {
	await seedAndOpen(page, {
		localProfile: PROFILE,
		localOwnerToken: syncOwnerToken('user-b'),
		remotePrefs: null
	});

	await page.waitForFunction(
		() => window.__preferencesSyncState?.status?.message === 'Preferences saved by a different account were cleared from this browser.'
	);
	const state = await stateOf(page);
	expect(state.prefs.displayName).toBe('Guest');
	expect(state.prefs.starredEventIds).toEqual([]);
	expect(await callCount(page)).toBe(0);
	// The preferences key itself no longer carries the other account's profile.
	expect(JSON.parse(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).starredEventIds).toEqual([]);
});

test('a defaults-only visitor creates no account row', async ({ page }) => {
	await seedAndOpen(page, {
		localProfile: { displayName: 'Guest', level: 'regional', starredEventIds: [], toolPreferences: {}, preferences: {} },
		remotePrefs: null
	});
	await page.waitForFunction(
		() => window.__preferencesSyncLoadCalls >= 1 && window.__preferencesSyncState?.loaded === true
	);
	await page.waitForTimeout(300);
	expect(await callCount(page)).toBe(0);
});

test('an unreachable account copy never triggers an upload', async ({ page }) => {
	await seedAndOpen(page, {
		localProfile: PROFILE,
		remotePrefs: null,
		loadResult: { ok: false, reason: 'db-error' }
	});
	await page.waitForFunction(
		() => window.__preferencesSyncLoadCalls >= 1 && window.__preferencesSyncState?.loaded === true
	);
	await page.waitForTimeout(300);
	expect(await callCount(page)).toBe(0);
	const state = await stateOf(page);
	expect(state.status).toEqual({
		message: 'Account preferences unavailable — using local copy.',
		tone: 'error'
	});
});

test('an account event survives a signed-out browser removal and is restored on sign-in', async ({ page }) => {
	await seedAndOpen(page, {
		localProfile: { ...PROFILE, starredEventIds: [] },
		remotePrefs: { ...ACCOUNT_PREFS, starredEventIds: [], revision: 3 }
	});

	await page.waitForFunction(() => window.__preferencesSyncState?.status?.message === 'Account preferences loaded.');
	await page.evaluate(() => window.__preferencesSyncActions.setStarredEventIds(['ev']));
	await page.waitForFunction(() => window.__remotePrefs?.starredEventIds?.includes('ev'));
	expect(await page.evaluate(() => window.__preferencesSyncCalls[0][2])).toBe(3);
	await page.evaluate(() => window.__preferencesSyncActions.setStarredEventIds(['ev', 'anatomy']));
	await page.waitForFunction(() => window.__remotePrefs?.revision === 5);
	expect(await page.evaluate(() => window.__preferencesSyncCalls[1][2])).toBe(4);

	await page.evaluate(() => window.__preferencesSyncActions.signOut());
	await page.waitForFunction(() => window.__preferencesSyncState?.currentUserId === null);
	await page.evaluate(() => window.__preferencesSyncActions.setStarredEventIds([]));
	expect(await page.evaluate(() => window.__remotePrefs.starredEventIds)).toEqual(['ev', 'anatomy']);
	expect(await callCount(page)).toBe(2);

	await page.evaluate(() => window.__preferencesSyncActions.signIn());
	await page.waitForFunction(
		() => window.__preferencesSyncState?.currentUserId === 'user-a'
			&& window.__preferencesSyncState?.status?.message === 'Account preferences loaded.'
			&& window.__preferencesSyncState?.prefs?.starredEventIds?.includes('ev')
	);
	expect((await stateOf(page)).prefs.starredEventIds).toEqual(['ev', 'anatomy']);
});
