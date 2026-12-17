import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { ACTIVE_SEASON } from '../../../src/seasons/manifest.js';
import { storageKey } from '../../../src/seasons/storageKeys.js';
import { syncOwnerToken } from '../../../src/data/practiceUtils.js';
import { BASE_PATH, SHELL_READY_TIMEOUT } from '../helpers.js';

const STORAGE_KEY = storageKey('electricvehicle', 'practice-runs');
const META_KEY = `${STORAGE_KEY}.sync`;
const USER_ID = 'user-a';
const OLD_STAMP = '2026-11-29T09:00:00Z';
const OLDER_REMOTE_STAMP = '2026-11-29T08:00:00Z';
const NEWER_REMOTE_STAMP = '2026-11-29T10:00:00Z';
const RUN = { label: 'browser run', score: { totalScore: 91 } };
const COMPILER_STORAGE_KEY = storageKey('anatomy', 'reference-sheet');
const COMPILER_META_KEY = `${COMPILER_STORAGE_KEY}.sync`;
const SHEET = {
	objectiveStatus: { 'resp-anatomy': 'confident' },
	blocks: [{ id: 'b1', objectiveId: 'resp-anatomy', title: 'Browser block', body: 'Authored here.' }],
	density: 'standard',
	season: ACTIVE_SEASON.year
};
const EMPTY_SHEET = { objectiveStatus: {}, blocks: [], density: 'standard', season: ACTIVE_SEASON.year };
const HARNESS_PATH = fileURLToPath(new URL('../fixtures/practice-sync-harness.jsx', import.meta.url));
const HARNESS_URL = `/@fs/${encodeURI(HARNESS_PATH.replace(/\\/g, '/').replace(/^\/+/, ''))}`;

async function seedAndOpen(page, {
	seedPayload,
	seedMeta,
	remoteRecord,
	saveResult,
	storageKey: key = STORAGE_KEY,
	metaKey = META_KEY,
	payloadKind = 'runs',
	eventId = 'electricvehicle',
	moduleId = 'practice-runs'
}) {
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
			payloadKind: config.payloadKind,
			eventId: config.eventId,
			moduleId: config.moduleId,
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
		storageKey: key,
		metaKey,
		payloadKind,
		eventId,
		moduleId,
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

test('ownerless browser practice is uploaded as the first backup when the account has no copy', async ({ page }) => {
	await seedAndOpen(page, {
		seedPayload: [RUN],
		seedMeta: { clientUpdatedAt: OLD_STAMP },
		remoteRecord: null,
		saveResult: { ok: true, data: [RUN] }
	});

	await page.waitForFunction(() => window.__practiceSyncCalls.length === 1);
	const call = await page.evaluate(() => window.__practiceSyncCalls[0]);
	expect(call[0]).toBe('electricvehicle');
	expect(call[1]).toBe('practice-runs');
	expect(call[3]).toEqual([RUN]);
	expect(call[4]).toBe(OLD_STAMP);

	const state = await stateOf(page);
	expect(state.conflict).toBeNull();
	expect(state.entries).toEqual([RUN]);
	// The browser record is claimed by this account too, so a later load sees one
	// owner instead of asking which copy to keep.
	const meta = JSON.parse(await storedJson(page, META_KEY));
	expect(meta.ownerToken).toBe(syncOwnerToken(USER_ID));
	expect(meta.clientUpdatedAt).toBe(OLD_STAMP);
});

test('ownerless browser practice never overwrites an existing account copy without a choice', async ({ page }) => {
	await seedAndOpen(page, {
		seedPayload: [RUN],
		seedMeta: { clientUpdatedAt: OLD_STAMP },
		remoteRecord: { data: [{ label: 'account run' }], clientUpdatedAt: NEWER_REMOTE_STAMP },
		saveResult: { ok: true, data: [RUN] }
	});

	await page.waitForFunction(() => window.__practiceSyncState?.conflict?.reason === 'ownership-conflict');
	expect((await stateOf(page)).conflict.canKeepLocal).toBe(true);
	expect(await callCount(page)).toBe(0);

	await page.evaluate(() => window.__practiceSyncState.resolveConflict('keep-local'));
	await page.waitForFunction(() => window.__practiceSyncCalls.length === 1);
	expect((await page.evaluate(() => window.__practiceSyncCalls[0]))[3]).toEqual([RUN]);
	expect((await stateOf(page)).conflict).toBeNull();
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
	expect((await stateOf(page)).status.message).toBe('Run cleared in this browser. Account sync unavailable; the clear is still pending.');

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

test('a compiler sheet adopted from the account keeps its object payload', async ({ page }) => {
	await seedAndOpen(page, {
		seedPayload: null,
		seedMeta: null,
		remoteRecord: { data: SHEET, clientUpdatedAt: OLD_STAMP },
		saveResult: { ok: true, data: SHEET },
		storageKey: COMPILER_STORAGE_KEY,
		metaKey: COMPILER_META_KEY,
		payloadKind: 'sheet',
		eventId: 'anatomy',
		moduleId: 'reference-sheet'
	});

	await page.waitForFunction(() => window.__practiceSyncState?.entries?.blocks?.length === 1);
	const state = await stateOf(page);
	expect(state.entries).toEqual(SHEET);
	expect(state.conflict).toBeNull();
	expect(state.status.message).toBe('Account backup loaded into this browser.');
	expect(JSON.parse(await storedJson(page, COMPILER_STORAGE_KEY))).toEqual(SHEET);
	expect(await callCount(page)).toBe(0);
});

test('an ownerless compiler sheet is uploaded as the first backup when the account has no copy', async ({ page }) => {
	await seedAndOpen(page, {
		seedPayload: SHEET,
		seedMeta: { clientUpdatedAt: OLD_STAMP },
		remoteRecord: null,
		saveResult: { ok: true, data: SHEET },
		storageKey: COMPILER_STORAGE_KEY,
		metaKey: COMPILER_META_KEY,
		payloadKind: 'sheet',
		eventId: 'anatomy',
		moduleId: 'reference-sheet'
	});

	await page.waitForFunction(() => window.__practiceSyncCalls.length === 1);
	const call = await page.evaluate(() => window.__practiceSyncCalls[0]);
	expect(call[0]).toBe('anatomy');
	expect(call[1]).toBe('reference-sheet');
	expect(call[3]).toEqual(SHEET);
	const state = await stateOf(page);
	expect(state.conflict).toBeNull();
	expect(state.entries).toEqual(SHEET);
	const meta = JSON.parse(await storedJson(page, COMPILER_META_KEY));
	expect(meta.ownerToken).toBe(syncOwnerToken(USER_ID));
});

test('a failed compiler clear keeps an object tombstone that survives reload', async ({ page }) => {
	await seedAndOpen(page, {
		seedPayload: SHEET,
		seedMeta: { clientUpdatedAt: OLD_STAMP, ownerToken: syncOwnerToken(USER_ID) },
		remoteRecord: { data: SHEET, clientUpdatedAt: OLDER_REMOTE_STAMP },
		saveResult: { ok: false, reason: 'offline' },
		storageKey: COMPILER_STORAGE_KEY,
		metaKey: COMPILER_META_KEY,
		payloadKind: 'sheet',
		eventId: 'anatomy',
		moduleId: 'reference-sheet'
	});

	await page.waitForFunction(() => window.__practiceSyncLoadCalls >= 1 && window.__practiceSyncState?.loaded === true);
	expect((await stateOf(page)).conflict).toBeNull();
	await page.evaluate(() => window.__practiceSyncState.clearLocal());
	await page.waitForFunction(() => window.__practiceSyncCalls.length === 1 && window.__practiceSyncState?.canRetry === true);
	expect((await stateOf(page)).status.message).toBe('Reference sheet cleared. Account sync unavailable; the clear is still pending.');

	expect(JSON.parse(await storedJson(page, COMPILER_STORAGE_KEY))).toEqual(EMPTY_SHEET);
	expect((await page.evaluate(() => window.__practiceSyncCalls[0]))[3]).toEqual(EMPTY_SHEET);
	const meta = JSON.parse(await storedJson(page, COMPILER_META_KEY));
	expect(meta.ownerToken).toBe(syncOwnerToken(USER_ID));
	expect(Date.parse(meta.clientUpdatedAt)).toBeGreaterThan(Date.parse(OLD_STAMP));

	await page.reload({ waitUntil: 'domcontentloaded' });
	await mountHarness(page);
	await page.waitForFunction(() => window.__practiceSyncLoadCalls >= 1 && window.__practiceSyncState?.loaded === true);
	const state = await stateOf(page);
	expect(state.entries).toEqual(EMPTY_SHEET);
	expect(state.conflict).toBeNull();
	expect(await callCount(page)).toBe(0);
});

test('keeping a browser sheet from an older manual writes the active season back to both stores', async ({ page }) => {
	const olderSheet = { ...SHEET, season: ACTIVE_SEASON.year - 1 };
	await seedAndOpen(page, {
		seedPayload: olderSheet,
		seedMeta: { clientUpdatedAt: OLD_STAMP, ownerToken: syncOwnerToken(USER_ID) },
		remoteRecord: { data: SHEET, clientUpdatedAt: NEWER_REMOTE_STAMP },
		saveResult: { ok: true, data: SHEET },
		storageKey: COMPILER_STORAGE_KEY,
		metaKey: COMPILER_META_KEY,
		payloadKind: 'sheet',
		eventId: 'anatomy',
		moduleId: 'reference-sheet'
	});

	await page.waitForFunction(() => window.__practiceSyncState?.conflict?.reason === 'conflict');
	await page.evaluate(() => window.__practiceSyncState.resolveConflict('keep-local'));
	await page.waitForFunction(() => window.__practiceSyncCalls.length === 1);

	const call = await page.evaluate(() => window.__practiceSyncCalls[0]);
	expect(call[3].season).toBe(ACTIVE_SEASON.year);
	expect(JSON.parse(await storedJson(page, COMPILER_STORAGE_KEY))).toEqual(SHEET);
	expect((await stateOf(page)).entries).toEqual(SHEET);
});
