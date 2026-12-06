import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
	composeSheetCopies,
	pickSheetCopy
} from '../src/components/general/dashboard/trackerAccountUtils.js';
import { syncMetaJson, syncOwnerToken } from '../src/data/practiceUtils.js';

const USER = { id: 'user-1' };
const OLDER = '2026-11-01T10:00:00.000Z';
const NEWER = '2026-11-02T10:00:00.000Z';
const LOCAL_SHEET = JSON.stringify({ season: 2027, blocks: [{ id: 'a' }] });
const ACCOUNT_SHEET = { season: 2027, blocks: [{ id: 'b' }] };

function localMeta(clock, ownerToken = null) {
	return syncMetaJson(clock, ownerToken);
}

test('a guest sees only this browser’s copy and never touches the account', () => {
	const copy = pickSheetCopy({
		localRaw: LOCAL_SHEET,
		localMetaRaw: localMeta(OLDER),
		remoteRecord: { data: ACCOUNT_SHEET, clientUpdatedAt: NEWER },
		currentUser: null
	});
	assert.equal(copy.source, 'local');
	assert.equal(copy.raw, LOCAL_SHEET);
	assert.equal(copy.pending, false);
});

test('a device with no saved sheet adopts the account backup', () => {
	const copy = pickSheetCopy({
		remoteRecord: { data: ACCOUNT_SHEET, clientUpdatedAt: NEWER },
		currentUser: USER
	});
	assert.equal(copy.source, 'account');
	assert.equal(copy.pending, false);
	assert.deepEqual(JSON.parse(copy.raw), ACCOUNT_SHEET);
});

test('a newer browser copy is kept over an older account copy', () => {
	const copy = pickSheetCopy({
		localRaw: LOCAL_SHEET,
		localMetaRaw: localMeta(NEWER, syncOwnerToken(USER.id)),
		remoteRecord: { data: ACCOUNT_SHEET, clientUpdatedAt: OLDER },
		currentUser: USER
	});
	assert.equal(copy.source, 'local');
	assert.equal(copy.raw, LOCAL_SHEET);
	assert.equal(copy.pending, false);
});

test('a newer account copy on a linked browser is reported, not silently shown', () => {
	const copy = pickSheetCopy({
		localRaw: LOCAL_SHEET,
		localMetaRaw: localMeta(OLDER, syncOwnerToken(USER.id)),
		remoteRecord: { data: ACCOUNT_SHEET, clientUpdatedAt: NEWER },
		currentUser: USER
	});
	// The compiler asks before overwriting, so the tracker shows the same local
	// copy and says a choice is waiting instead of disagreeing with the tool.
	assert.equal(copy.source, 'local');
	assert.equal(copy.pending, true);
});

test('ownerless browser work is never hidden behind the account copy', () => {
	const copy = pickSheetCopy({
		localRaw: LOCAL_SHEET,
		localMetaRaw: localMeta(OLDER),
		remoteRecord: { data: ACCOUNT_SHEET, clientUpdatedAt: NEWER },
		currentUser: USER
	});
	assert.equal(copy.source, 'local');
	assert.equal(copy.pending, true);
});

test('another account’s browser copy is never replaced by this account’s sheet', () => {
	const copy = pickSheetCopy({
		localRaw: LOCAL_SHEET,
		localMetaRaw: localMeta(OLDER, syncOwnerToken('someone-else')),
		remoteRecord: { data: ACCOUNT_SHEET, clientUpdatedAt: NEWER },
		currentUser: USER
	});
	assert.equal(copy.source, 'local');
	assert.equal(copy.raw, LOCAL_SHEET);
	assert.equal(copy.pending, true);
});

test('a corrupt browser stamp is treated as unstamped rather than trusted', () => {
	const copy = pickSheetCopy({
		localRaw: LOCAL_SHEET,
		localMetaRaw: 'not json',
		remoteRecord: { data: ACCOUNT_SHEET, clientUpdatedAt: NEWER },
		currentUser: USER
	});
	assert.equal(copy.pending, true);
	assert.equal(copy.raw, LOCAL_SHEET);
});

test('compose omits not-started sheets and counts pending choices', () => {
	const sources = [
		{ eventId: 'anatomy', config: { storageKey: 'k-anatomy' } },
		{ eventId: 'chemlab', config: { storageKey: 'k-chemlab' } },
		{ eventId: 'circuitlab', config: { storageKey: 'k-circuitlab' } }
	];
	const composed = composeSheetCopies({
		sources,
		localReads: {
			anatomy: { raw: LOCAL_SHEET, meta: localMeta(NEWER, syncOwnerToken(USER.id)) },
			circuitlab: { raw: LOCAL_SHEET, meta: localMeta(OLDER, syncOwnerToken(USER.id)) }
		},
		remoteRecords: {
			circuitlab: { data: ACCOUNT_SHEET, clientUpdatedAt: NEWER }
		},
		currentUser: USER
	});
	assert.deepEqual(Object.keys(composed.stored).sort(), ['anatomy', 'circuitlab']);
	assert.equal(composed.stored.anatomy, LOCAL_SHEET);
	assert.equal(composed.stored.circuitlab, LOCAL_SHEET);
	assert.equal(composed.pendingChoices, 1);
});

test('the tracker reads the account through practiceStore and never writes', () => {
	const tracker = readFileSync(
		new URL('../src/components/general/dashboard/DashboardTracker.jsx', import.meta.url),
		'utf8'
	);
	assert.match(tracker, /practiceStore\.loadPracticeRecord\(/);
	assert.match(tracker, /composeSheetCopies\(/);
	assert.match(tracker, /if \(currentUserId\) \{/);
	assert.doesNotMatch(tracker, /supabase\.from|practiceStore\.savePracticeRecord|persist\(|clearLocal\(/);
});
