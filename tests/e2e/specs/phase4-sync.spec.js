import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { storageKey } from '../../../src/seasons/storageKeys.js';
import { syncOwnerToken } from '../../../src/data/practiceUtils.js';
import { BASE_PATH, SHELL_READY_TIMEOUT } from '../helpers.js';

const STORAGE_KEY = storageKey('electricvehicle', 'practice-runs');
const META_KEY = `${STORAGE_KEY}.sync`;
const USER_ID = 'user-a';
const OLD_STAMP = '2026-11-29T09:00:00Z';
const OLDER_REMOTE_STAMP = '2026-11-29T08:00:00Z';
const RUN = { label: 'browser run', score: { totalScore: 91 } };
const HARNESS_PATH = fileURLToPath(new URL('../fixtures/practice-sync-harness.jsx', import.meta.url));
const HARNESS_URL = `/@fs/${encodeURI(HARNESS_PATH.replace(/\\/g, '/').replace(/^\/+/, ''))}`;

async function seedAndOpen(page, { seedPayload, seedMeta, remoteRecord, saveResult }) {
	await page.addInitScript((config) => {
		if (config.seedPayload && localStorage.getItem(config.storageKey) === null) {
			localStorage.setItem(config.storageKey, JSON.stringify(config.seedPayload));
		}
		if (config.seedMeta && localStorage.getItem(config.metaKey) === null) {
			localStorage.setItem(config.metaKey, JSON.stringify(config.seedMeta));
		}
		window.__practiceSyncCalls = [];
		window.__practiceSyncLoadCalls = 0;
		window.__remoteRecord = config.remoteRecord;
		window.__saveResult = config.saveResult;
		window.__practiceSyncHarness = {
			storageKey: config.storageKey,
			userId: config.userId,
			store: {
				async loadPracticeRecord() {
					window.__practiceSyncLoadCalls += 1;
					return { ok: true, data: window.__remoteRecord };
				},
				async savePracticeRecord(...args) {
					window.__practiceSyncCalls.push(args);
					return window.__saveResult;
				}
			}
		};
	}, {
		storageKey: STORAGE_KEY,
		metaKey: META_KEY,
		userId: USER_ID,
		seedPayload,
		seedMeta,
		remoteRecord,
		saveResult
	});
	await page.goto(BASE_PATH, { waitUntil: 'domcontentloaded' });
	await page.waitForSelector('header', { timeout: SHELL_READY_TIMEOUT });
	await mountHarness(page);
}

async function mountHarness(page) {
	await page.evaluate(() => {
		let container = document.getElementById('practice-sync-harness');
		if (!container) {
			container = document.createElement('div');
			container.id = 'practice-sync-harness';
			document.body.appendChild(container);
		}
	});
	await page.evaluate(async (url) => { await import(url); }, HARNESS_URL);
	await page.waitForFunction(() => window.__practiceSyncState?.loaded === true);
}

const stateOf = (page) => page.evaluate(() => window.__practiceSyncState);
const callCount = (page) => page.evaluate(() => window.__practiceSyncCalls.length);
const storedJson = (page, key) => page.evaluate((storageKeyName) => localStorage.getItem(storageKeyName), key);

test('ownerless browser practice waits for an explicit first backup', async ({ page }) => {
	await seedAndOpen(page, {
		seedPayload: [RUN],
		seedMeta: { clientUpdatedAt: OLD_STAMP },
		remoteRecord: null,
		saveResult: { ok: true, data: [RUN] }
	});

	await page.waitForFunction(() => window.__practiceSyncState?.conflict?.reason === 'ownership-conflict');
	expect(await callCount(page)).toBe(0);

	await page.evaluate(() => window.__practiceSyncState.resolveConflict('keep-local'));
	await page.waitForFunction(() => window.__practiceSyncCalls.length === 1);
	await page.waitForFunction(() => window.__practiceSyncState?.status?.message === 'Kept your browser copy and updated the account backup.');

	const state = await stateOf(page);
	expect(state.conflict).toBeNull();
	expect(state.entries).toEqual([RUN]);
	const meta = JSON.parse(await storedJson(page, META_KEY));
	expect(meta.ownerToken).toBe(syncOwnerToken(USER_ID));
	expect(meta.clientUpdatedAt).not.toBe(OLD_STAMP);
});

test('practice owned by another account cannot be backed up silently', async ({ page }) => {
	await seedAndOpen(page, {
		seedPayload: [RUN],
		seedMeta: { clientUpdatedAt: OLD_STAMP, ownerToken: syncOwnerToken('user-b') },
		remoteRecord: null,
		saveResult: { ok: true, data: [] }
	});

	await page.waitForFunction(() => window.__practiceSyncState?.conflict?.reason === 'ownership-conflict');
	const conflict = (await stateOf(page)).conflict;
	expect(conflict.canKeepLocal).toBe(false);

	await page.evaluate(() => window.__practiceSyncState.resolveConflict('keep-local'));
	await expect.poll(() => callCount(page)).toBe(0);

	await page.evaluate(() => window.__practiceSyncState.resolveConflict('keep-account'));
	await page.waitForFunction(() => window.__practiceSyncCalls.length === 1);
	expect((await page.evaluate(() => window.__practiceSyncCalls[0]))[3]).toEqual([]);
});

test('a failed clear keeps a stamped tombstone that survives reload', async ({ page }) => {
	await seedAndOpen(page, {
		seedPayload: [RUN],
		seedMeta: { clientUpdatedAt: OLD_STAMP, ownerToken: syncOwnerToken(USER_ID) },
		remoteRecord: { data: [RUN], clientUpdatedAt: OLDER_REMOTE_STAMP },
		saveResult: { ok: false, reason: 'offline' }
	});

	await page.waitForFunction(() => window.__practiceSyncLoadCalls >= 1 && window.__practiceSyncState?.loaded === true);
	expect((await stateOf(page)).conflict).toBeNull();
	await page.evaluate(() => window.__practiceSyncState.clearLocal());
	await page.waitForFunction(() => window.__practiceSyncCalls.length === 1 && window.__practiceSyncState?.canRetry === true);

	expect(JSON.parse(await storedJson(page, STORAGE_KEY))).toEqual([]);
	const meta = JSON.parse(await storedJson(page, META_KEY));
	expect(meta.ownerToken).toBe(syncOwnerToken(USER_ID));
	expect(Date.parse(meta.clientUpdatedAt)).toBeGreaterThan(Date.parse(OLD_STAMP));

	await page.reload({ waitUntil: 'domcontentloaded' });
	await mountHarness(page);
	await page.waitForFunction(() => window.__practiceSyncLoadCalls >= 1 && window.__practiceSyncState?.loaded === true);
	const state = await stateOf(page);
	expect(state.entries).toEqual([]);
	expect(state.conflict).toBeNull();
	expect(await callCount(page)).toBe(0);
});
