import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
	ENVELOPE_SCHEMA_VERSION,
	emptyEnvelope,
	markDraft,
	markOwned,
	markSynced,
	readEnvelope,
	writeEnvelope
} from '../src/data/recordEnvelope.js';
import {
	SYNC_ACTIONS,
	chooseConflictResolution,
	mergePracticeData,
	mergePreferences,
	planSyncLoad
} from '../src/data/syncPlanner.js';

const OWNER = 'acct-owner-a';
const OTHER = 'acct-owner-b';
const local = (overrides = {}) => ({
	present: true,
	envelope: { ownerToken: OWNER, baseRevision: 3, unsynced: true, pendingClear: false },
	data: [{ id: 'run-1' }],
	...overrides
});
const remote = (revision = 3) => ({ revision, data: [{ id: 'remote-1' }], clientUpdatedAt: '2026-12-01T00:00:00Z' });

test('an envelope round-trips the server revision and the draft flags', () => {
	const envelope = markDraft(markSynced(emptyEnvelope(OWNER), 4, '2026-12-01T00:00:00Z'), '2026-12-02T00:00:00Z');
	assert.deepEqual(readEnvelope(writeEnvelope(envelope)), {
		schemaVersion: ENVELOPE_SCHEMA_VERSION,
		ownerToken: OWNER,
		baseRevision: 4,
		unsynced: true,
		pendingClear: false,
		savedAt: '2026-12-02T00:00:00Z'
	});
});

test('a version 1 sidecar becomes an unsynced draft at revision 0', () => {
	const envelope = readEnvelope(JSON.stringify({ clientUpdatedAt: '2026-11-01T00:00:00Z', ownerToken: OWNER }));
	assert.deepEqual(envelope, {
		schemaVersion: ENVELOPE_SCHEMA_VERSION,
		ownerToken: OWNER,
		baseRevision: 0,
		unsynced: true,
		pendingClear: false,
		savedAt: '2026-11-01T00:00:00Z'
	});
});

test('corrupt sidecars are never trusted state', () => {
	for (const raw of [null, '', 'not json', '{}', '[]', '{"clientUpdatedAt":"never"}', '{"schemaVersion":2,"baseRevision":-4}']) {
		const envelope = readEnvelope(raw);
		if (raw === '{"schemaVersion":2,"baseRevision":-4}') {
			assert.equal(envelope.baseRevision, 0);
			assert.equal(envelope.unsynced, false);
		} else {
			assert.equal(envelope, null, `expected null for ${raw}`);
		}
	}
});

test('marking a draft, a clear and a sync keeps one authoritative revision', () => {
	const synced = markSynced(emptyEnvelope(OWNER), 5, '2026-12-01T00:00:00Z');
	assert.equal(synced.baseRevision, 5);
	assert.equal(synced.unsynced, false);

	const draft = markDraft(synced, '2026-12-02T00:00:00Z');
	assert.equal(draft.baseRevision, 5);
	assert.equal(draft.unsynced, true);
	assert.equal(draft.pendingClear, false);

	const cleared = markDraft(synced, '2026-12-03T00:00:00Z', { clear: true });
	assert.equal(cleared.pendingClear, true);
	assert.equal(cleared.unsynced, true);

	const owned = markOwned(draft, OTHER);
	assert.equal(owned.ownerToken, OTHER);
	assert.equal(owned.baseRevision, 5);
});

test('an empty browser and an empty account agree there is nothing to do', () => {
	assert.deepEqual(
		planSyncLoad({ local: { present: false }, remote: null, currentOwnerToken: OWNER }),
		{ action: SYNC_ACTIONS.EMPTY }
	);
});

test('an account copy is adopted when this browser has nothing', () => {
	const row = remote();
	assert.deepEqual(
		planSyncLoad({ local: { present: false }, remote: row, currentOwnerToken: OWNER }),
		{ action: SYNC_ACTIONS.ADOPT_REMOTE, remote: row }
	);
});

test('a browser copy with no account row becomes the first backup', () => {
	const record = local({ envelope: { ownerToken: null, baseRevision: 0, unsynced: true, pendingClear: false } });
	assert.deepEqual(
		planSyncLoad({ local: record, remote: null, currentOwnerToken: OWNER }),
		{ action: SYNC_ACTIONS.FIRST_BACKUP, local: record }
	);
});

test('another account\'s copy is quarantined, never uploaded', () => {
	const foreign = local({ envelope: { ownerToken: OTHER, baseRevision: 2, unsynced: true, pendingClear: false } });
	const decision = planSyncLoad({ local: foreign, remote: null, currentOwnerToken: OWNER });
	assert.equal(decision.action, SYNC_ACTIONS.FOREIGN_LOCAL);
	assert.equal(decision.canKeepLocal, false);

	const withRemote = planSyncLoad({ local: foreign, remote: remote(), currentOwnerToken: OWNER });
	assert.equal(withRemote.action, SYNC_ACTIONS.FOREIGN_LOCAL);
	assert.equal(withRemote.canKeepLocal, false);
});

test('a synced browser copy always takes the account copy', () => {
	const synced = local({ envelope: { ownerToken: OWNER, baseRevision: 2, unsynced: false, pendingClear: false } });
	assert.deepEqual(
		planSyncLoad({ local: synced, remote: remote(9), currentOwnerToken: OWNER }),
		{ action: SYNC_ACTIONS.ADOPT_REMOTE, remote: remote(9) }
	);
});

test('a draft based on the current revision is pushed', () => {
	const decision = planSyncLoad({ local: local(), remote: remote(3), currentOwnerToken: OWNER });
	assert.equal(decision.action, SYNC_ACTIONS.PUSH_DRAFT);
});

test('a draft based on an older revision is a conflict, never last-write-wins', () => {
	const decision = planSyncLoad({ local: local(), remote: remote(7), currentOwnerToken: OWNER });
	assert.equal(decision.action, SYNC_ACTIONS.CONFLICT);
	assert.equal(decision.reason, 'stale-draft');
	assert.equal(decision.canKeepLocal, true);
	assert.equal(decision.canMerge, true);
});

test('ownerless work facing an account copy stays a two-sided choice', () => {
	const ownerless = local({ envelope: { ownerToken: null, baseRevision: 0, unsynced: true, pendingClear: false } });
	const decision = planSyncLoad({ local: ownerless, remote: remote(), currentOwnerToken: OWNER });
	assert.equal(decision.action, SYNC_ACTIONS.CONFLICT);
	assert.equal(decision.reason, 'ownerless');
	assert.equal(decision.canKeepLocal, true);
});

test('a pending clear completes, pushes, or conflicts on its base revision', () => {
	const clear = local({ envelope: { ownerToken: OWNER, baseRevision: 4, unsynced: true, pendingClear: true }, data: [] });
	assert.deepEqual(
		planSyncLoad({ local: clear, remote: null, currentOwnerToken: OWNER }),
		{ action: SYNC_ACTIONS.CLEAR_COMPLETE, local: clear }
	);
	assert.equal(
		planSyncLoad({ local: clear, remote: remote(4), currentOwnerToken: OWNER }).action,
		SYNC_ACTIONS.PUSH_CLEAR
	);
	const stale = planSyncLoad({ local: clear, remote: remote(6), currentOwnerToken: OWNER });
	assert.equal(stale.action, SYNC_ACTIONS.CONFLICT);
	assert.equal(stale.reason, 'clear-stale');
	assert.equal(stale.canMerge, false);
});

test('the client clock cannot change a decision', () => {
	const synced = local({ envelope: { ownerToken: OWNER, baseRevision: 2, unsynced: false, pendingClear: false } });
	const older = planSyncLoad({ local: synced, remote: { ...remote(2), clientUpdatedAt: '1999-01-01T00:00:00Z' }, currentOwnerToken: OWNER });
	const newer = planSyncLoad({ local: synced, remote: { ...remote(2), clientUpdatedAt: '2099-01-01T00:00:00Z' }, currentOwnerToken: OWNER });
	assert.deepEqual(older.action, newer.action);

	const draft = local({ envelope: { ownerToken: OWNER, baseRevision: 2, unsynced: true, pendingClear: false } });
	const clockAhead = planSyncLoad({ local: draft, remote: { ...remote(2), clientUpdatedAt: '1999-01-01T00:00:00Z' }, currentOwnerToken: OWNER });
	const clockBehind = planSyncLoad({ local: draft, remote: { ...remote(2), clientUpdatedAt: '2099-01-01T00:00:00Z' }, currentOwnerToken: OWNER });
	assert.deepEqual(clockAhead.action, clockBehind.action);
});

test('log entries union by id with the account winning an identical id', () => {
	const merged = mergePracticeData(
		[{ id: 'run-1', label: 'browser edit' }, { id: 'run-2', label: 'browser only' }],
		[{ id: 'run-1', label: 'account edit' }, { id: 'run-3', label: 'account only' }]
	);
	assert.deepEqual(merged, [
		{ id: 'run-1', label: 'account edit' },
		{ id: 'run-3', label: 'account only' },
		{ id: 'run-2', label: 'browser only' }
	]);
});

test('unidentified entries are not silently merged', () => {
	assert.equal(mergePracticeData([{ label: 'no id' }], [{ id: 'run-1' }]), null);
});

test('keyed collections union with account values winning', () => {
	assert.deepEqual(
		mergePracticeData(
			{ zircon: { hardnessMin: 6 }, quartz: { hardnessMin: 7 } },
			{ zircon: { hardnessMin: 7.5 }, corundum: { hardnessMin: 9 } }
		),
		{ zircon: { hardnessMin: 7.5 }, quartz: { hardnessMin: 7 }, corundum: { hardnessMin: 9 } }
	);
});

test('compiler sheets union blocks and keep account study status', () => {
	const merged = mergePracticeData(
		{
			blocks: [{ id: 'b1', objectiveId: 'o1', title: 'browser' }, { id: 'b2', objectiveId: 'o2', title: 'browser only' }],
			objectiveStatus: { o1: 'studying', o2: 'studying' },
			density: 'compact',
			season: 2027
		},
		{
			blocks: [{ id: 'b1', objectiveId: 'o1', title: 'account' }],
			objectiveStatus: { o1: 'confident' },
			density: 'standard',
			season: 2027
		}
	);
	assert.deepEqual(merged.blocks, [
		{ id: 'b1', objectiveId: 'o1', title: 'account' },
		{ id: 'b2', objectiveId: 'o2', title: 'browser only' }
	]);
	assert.deepEqual(merged.objectiveStatus, { o1: 'confident', o2: 'studying' });
	assert.equal(merged.density, 'standard');
});

test('unlike payload shapes refuse to merge', () => {
	assert.equal(mergePracticeData([{ id: 'run-1' }], { blocks: [], objectiveStatus: {} }), null);
	assert.equal(mergePracticeData('text', 'text'), null);
});

test('preferences merge unions stars and keeps the account scalars', () => {
	assert.deepEqual(
		mergePreferences(
			{
				displayName: 'Browser Ada',
				level: 'regional',
				starredEventIds: ['ev', 'anatomy'],
				toolPreferences: { 'ev-score': { units: 'metric' }, timer: { sound: true } },
				preferences: { reducedMotion: true }
			},
			{
				displayName: 'Account Ada',
				level: 'national',
				starredEventIds: ['circuitlab'],
				toolPreferences: { 'ev-score': { units: 'imperial' } },
				preferences: { reducedMotion: false, density: 'compact' }
			}
		),
		{
			displayName: 'Account Ada',
			level: 'national',
			starredEventIds: ['circuitlab', 'ev', 'anatomy'],
			toolPreferences: { 'ev-score': { units: 'metric' }, timer: { sound: true } },
			preferences: { reducedMotion: false, density: 'compact' }
		}
	);
});

test('a conflict choice becomes one explicit follow-up action', () => {
	const decision = planSyncLoad({ local: local(), remote: remote(7), currentOwnerToken: OWNER });

	const keepAccount = chooseConflictResolution(decision, 'keep-account');
	assert.equal(keepAccount.action, SYNC_ACTIONS.ADOPT_REMOTE);

	const keepLocal = chooseConflictResolution(decision, 'keep-local');
	assert.equal(keepLocal.action, SYNC_ACTIONS.PUSH_DRAFT);
	assert.equal(keepLocal.baseRevision, 7);

	const merged = chooseConflictResolution(decision, 'merge');
	assert.equal(merged.action, SYNC_ACTIONS.PUSH_DRAFT);
	assert.equal(merged.merged, true);
	assert.equal(merged.baseRevision, 7);

	const foreign = planSyncLoad({
		local: local({ envelope: { ownerToken: OTHER, baseRevision: 2, unsynced: true, pendingClear: false } }),
		remote: remote(),
		currentOwnerToken: OWNER
	});
	assert.equal(chooseConflictResolution(foreign, 'keep-local'), null);
	assert.equal(chooseConflictResolution(foreign, 'merge'), null);
});

test('the planner and envelope carry no client-clock comparison', () => {
	const planner = readFileSync(new URL('../src/data/syncPlanner.js', import.meta.url), 'utf8');
	const envelope = readFileSync(new URL('../src/data/recordEnvelope.js', import.meta.url), 'utf8');
	for (const source of [planner, envelope]) {
		assert.equal(source.includes('compareClientTimes'), false);
		assert.equal(source.includes('newestWins'), false);
		assert.equal(source.includes('Date.now'), false);
	}
});
