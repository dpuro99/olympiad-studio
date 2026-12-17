import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVE_SEASON } from '../src/seasons/manifest.js';
import {
	fromRow,
	practiceKey,
	practiceScope,
	syncMetaKey,
	syncOwnerToken,
	toRow
} from '../src/data/practiceUtils.js';
import { createWriteQueue } from '../src/data/practiceSyncUtils.js';
import { createPracticeStore } from '../src/data/practiceStore.js';
import { emptyEnvelope, markDraft, markOwned, readEnvelope, writeEnvelope } from '../src/data/recordEnvelope.js';
import { SYNC_ACTIONS, planSyncLoad } from '../src/data/syncPlanner.js';

function fakeClient({ userId = 'user-a', result = { data: null, error: null }, rpcResult = { data: { status: 'saved', revision: 1, payload: [] }, error: null }, throwOnQuery = false } = {}) {
	const calls = [];
	const builder = {
		select(fields) {
			calls.push({ method: 'select', fields });
			return this;
		},
		eq(column, value) {
			calls.push({ method: 'eq', column, value });
			return this;
		},
		order(column, options) {
			calls.push({ method: 'order', column, options });
			return this;
		},
		async maybeSingle() {
			calls.push({ method: 'maybeSingle' });
			if (throwOnQuery) throw new Error('network down');
			return result;
		},
		async upsert(row, options) {
			calls.push({ method: 'upsert', row, options });
			if (throwOnQuery) throw new Error('network down');
			return result;
		}
	};
	return {
		calls,
		client: {
			auth: {
				async getSession() {
					return { data: { session: userId ? { user: { id: userId } } : null }, error: null };
				}
			},
			from(table) {
				calls.push({ method: 'from', table });
				return builder;
			},
			async rpc(fn, args) {
				calls.push({ method: 'rpc', fn, args });
				if (throwOnQuery) throw new Error('network down');
				return rpcResult;
			}
		}
	};
}

test('practice identity uses the season storage code and stays season-bound', () => {
	assert.equal(practiceKey('electricvehicle', 'practice-runs', ACTIVE_SEASON), `electricvehicle-c:${ACTIVE_SEASON.year}:practice-runs`);
	assert.deepEqual(practiceScope('boomilever', 'build-log', ACTIVE_SEASON), {
		event_id: 'boomilever-c',
		kind: 'build-log',
		season_year: ACTIVE_SEASON.year
	});
	assert.throws(() => practiceKey('unknown-event', 'x', ACTIVE_SEASON), /Unknown event/);
});

test('row conversion preserves the exact localStorage payload and client clock', () => {
	const payload = [{ label: 'run', score: { totalScore: 91.5 } }];
	const row = toRow('user-a', 'electricvehicle', 'practice-runs', ACTIVE_SEASON, payload, '2026-11-29T10:00:00Z');
	assert.equal(row.user_id, 'user-a');
	assert.equal(row.event_id, 'electricvehicle-c');
	assert.equal(row.kind, 'practice-runs');
	assert.equal(row.season_year, ACTIVE_SEASON.year);
	assert.deepEqual(row.data, payload);
	assert.deepEqual(fromRow(row), { data: payload, clientUpdatedAt: '2026-11-29T10:00:00Z', revision: 1 });
	assert.equal(fromRow(null), null);
	assert.throws(() => toRow('', 'electricvehicle', 'practice-runs', ACTIVE_SEASON, [], 'now'), /signed-in/);
});

test('sync metadata envelope stays beside the payload and never writes the raw user UUID', () => {
	const key = syncMetaKey('olympiad-studio.ev-c.2027-practice-runs');
	const userId = '11111111-2222-4333-8444-555555555555';
	const owner = syncOwnerToken(userId);
	assert.equal(key, 'olympiad-studio.ev-c.2027-practice-runs.sync');
	assert.match(owner, /^acct-[0-9a-f]{16}$/);
	assert.notEqual(owner, userId);
	const envelope = writeEnvelope(markDraft(markOwned(emptyEnvelope(null), owner), '2026-11-29T10:00:00Z'));
	assert.doesNotMatch(envelope, /11111111-2222/);
	const read = readEnvelope(envelope);
	assert.deepEqual(read, {
		schemaVersion: 2,
		ownerToken: owner,
		baseRevision: 0,
		unsynced: true,
		pendingClear: false,
		savedAt: '2026-11-29T10:00:00Z'
	});
	assert.deepEqual(readEnvelope(writeEnvelope(emptyEnvelope(owner))), {
		schemaVersion: 2,
		ownerToken: owner,
		baseRevision: 0,
		unsynced: false,
		pendingClear: false,
		savedAt: null
	});
	assert.equal(readEnvelope('{broken'), null);
	// Invalid date strings return null (corrupt sidecar), not a parsed envelope
	assert.equal(readEnvelope(JSON.stringify({ clientUpdatedAt: 'not a date' })), null);
	assert.equal(readEnvelope(null), null);
});

test('a load chooses the correct sync action based on revision', () => {
	const localData = [{ id: 'local' }];
	const remoteData = [{ id: 'remote' }];
	const owner = syncOwnerToken('user-a');

	// No local, has remote -> adopt
	assert.deepEqual(planSyncLoad({ local: null, remote: { revision: 1, data: remoteData, clientUpdatedAt: '2026-11-29T10:00:00Z' }, currentOwnerToken: owner }),
		{ action: SYNC_ACTIONS.ADOPT_REMOTE, remote: { revision: 1, data: remoteData, clientUpdatedAt: '2026-11-29T10:00:00Z' } });

	// Has local, no remote -> first backup
	assert.deepEqual(planSyncLoad({ local: { present: true, envelope: { ownerToken: owner, baseRevision: 0, unsynced: true }, data: localData }, remote: null, currentOwnerToken: owner }),
		{ action: SYNC_ACTIONS.FIRST_BACKUP, local: { present: true, envelope: { ownerToken: owner, baseRevision: 0, unsynced: true }, data: localData } });

	// Foreign local -> ownership conflict
	assert.deepEqual(planSyncLoad({ local: { present: true, envelope: { ownerToken: syncOwnerToken('user-b'), baseRevision: 0, unsynced: true }, data: localData }, remote: null, currentOwnerToken: owner }),
		{ action: SYNC_ACTIONS.FOREIGN_LOCAL, local: { present: true, envelope: { ownerToken: syncOwnerToken('user-b'), baseRevision: 0, unsynced: true }, data: localData }, canKeepLocal: false });

	// Same base revision -> push draft
	assert.deepEqual(planSyncLoad({ local: { present: true, envelope: { ownerToken: owner, baseRevision: 1, unsynced: true }, data: localData }, remote: { revision: 1, data: remoteData, clientUpdatedAt: '2026-11-29T10:00:00Z' }, currentOwnerToken: owner }),
		{ action: SYNC_ACTIONS.PUSH_DRAFT, local: { present: true, envelope: { ownerToken: owner, baseRevision: 1, unsynced: true }, data: localData }, remote: { revision: 1, data: remoteData, clientUpdatedAt: '2026-11-29T10:00:00Z' } });

	// Stale base revision -> conflict
	assert.deepEqual(planSyncLoad({ local: { present: true, envelope: { ownerToken: owner, baseRevision: 0, unsynced: true }, data: localData }, remote: { revision: 1, data: remoteData, clientUpdatedAt: '2026-11-29T10:00:00Z' }, currentOwnerToken: owner }),
		{ action: SYNC_ACTIONS.CONFLICT, reason: 'stale-draft', local: { present: true, envelope: { ownerToken: owner, baseRevision: 0, unsynced: true }, data: localData }, remote: { revision: 1, data: remoteData, clientUpdatedAt: '2026-11-29T10:00:00Z' }, canKeepLocal: true, canMerge: true });
});

test('ownerless browser work becomes the first backup only when the account has no copy', () => {
	const ownerA = syncOwnerToken('user-a');
	const ownerB = syncOwnerToken('user-b');
	const localData = [{ id: 'measured' }];
	const remoteData = [{ id: 'account' }];

	// This account has no copy yet, so the browser record is uploaded as its
	// first backup instead of asking a question with one sensible answer.
	assert.deepEqual(planSyncLoad({ local: { present: true, envelope: { ownerToken: ownerA, baseRevision: 0, unsynced: true }, data: localData }, remote: null, currentOwnerToken: ownerA }),
		{ action: SYNC_ACTIONS.FIRST_BACKUP, local: { present: true, envelope: { ownerToken: ownerA, baseRevision: 0, unsynced: true }, data: localData } });
	assert.deepEqual(planSyncLoad({ local: { present: true, envelope: { ownerToken: null, baseRevision: 0, unsynced: true }, data: localData }, remote: null, currentOwnerToken: ownerA }),
		{ action: SYNC_ACTIONS.FIRST_BACKUP, local: { present: true, envelope: { ownerToken: null, baseRevision: 0, unsynced: true }, data: localData } });
	// Another account's work is never uploaded or replaced.
	assert.deepEqual(planSyncLoad({ local: { present: true, envelope: { ownerToken: ownerB, baseRevision: 0, unsynced: true }, data: localData }, remote: null, currentOwnerToken: ownerA }),
		{ action: SYNC_ACTIONS.FOREIGN_LOCAL, local: { present: true, envelope: { ownerToken: ownerB, baseRevision: 0, unsynced: true }, data: localData }, canKeepLocal: false });
	// Ownerless work facing an existing account copy is a real two-sided choice.
	assert.deepEqual(planSyncLoad({ local: { present: true, envelope: { ownerToken: null, baseRevision: 0, unsynced: true }, data: localData }, remote: { revision: 1, data: remoteData, clientUpdatedAt: '2026-11-29T10:00:00Z' }, currentOwnerToken: ownerA }),
		{ action: SYNC_ACTIONS.CONFLICT, reason: 'ownerless', local: { present: true, envelope: { ownerToken: null, baseRevision: 0, unsynced: true }, data: localData }, remote: { revision: 1, data: remoteData, clientUpdatedAt: '2026-11-29T10:00:00Z' }, canKeepLocal: true, canMerge: true });
	assert.deepEqual(planSyncLoad({ local: { present: true, envelope: { ownerToken: ownerA, baseRevision: 0, unsynced: true }, data: localData }, remote: { revision: 1, data: remoteData, clientUpdatedAt: '2026-11-29T10:00:00Z' }, currentOwnerToken: ownerA }),
		{ action: SYNC_ACTIONS.CONFLICT, reason: 'stale-draft', local: { present: true, envelope: { ownerToken: ownerA, baseRevision: 0, unsynced: true }, data: localData }, remote: { revision: 1, data: remoteData, clientUpdatedAt: '2026-11-29T10:00:00Z' }, canKeepLocal: true, canMerge: true });
});

test('account writes are serialized and stale results cannot win', async () => {
	const order = [];
	const gates = [];
	const started = new Map();
	const queue = createWriteQueue((payload) => new Promise((resolve) => {
		order.push(payload.label);
		started.get(payload.label)();
		gates.push(resolve);
	}));
	const waitForStart = (label) => new Promise((resolve) => started.set(label, resolve));

	const firstStarted = waitForStart('first');
	const secondStarted = waitForStart('second');
	const first = queue.enqueue({ label: 'first' });
	const second = queue.enqueue({ label: 'second' });
	await firstStarted;
	assert.deepEqual(order, ['first']);
	gates[0]({ ok: true });
	await secondStarted;
	assert.deepEqual(order, ['first', 'second']);
	gates[1]({ ok: true });
	const [firstResult, secondResult] = await Promise.all([first, second]);
	assert.equal(firstResult.latest, false);
	assert.equal(secondResult.latest, true);

	const failing = createWriteQueue(() => { throw new Error('network down'); });
	assert.deepEqual(await failing.enqueue({ label: 'fails' }), {
		result: { ok: false, reason: 'offline' },
		latest: true
	});
});

test('load returns an honest empty result when the account has no row', async () => {
	const { client, calls } = fakeClient();
	const store = createPracticeStore(client);
	assert.deepEqual(await store.loadPracticeRecord('electricvehicle', 'practice-runs', ACTIVE_SEASON), { ok: true, data: null });
	assert.ok(calls.some((call) => call.method === 'from' && call.table === 'practice_records'));
	assert.ok(calls.some((call) => call.method === 'eq' && call.column === 'user_id' && call.value === 'user-a'));
});

test('load distinguishes unauthenticated, DB error, and offline', async () => {
	const guest = createPracticeStore(fakeClient({ userId: null }).client);
	assert.deepEqual(await guest.loadPracticeRecord('electricvehicle', 'practice-runs', ACTIVE_SEASON), { ok: false, reason: 'unauthenticated' });

	const dbError = createPracticeStore(fakeClient({ result: { data: null, error: { message: 'boom' } } }).client);
	assert.deepEqual(await dbError.loadPracticeRecord('electricvehicle', 'practice-runs', ACTIVE_SEASON), { ok: false, reason: 'db-error' });

	const offline = createPracticeStore(fakeClient({ throwOnQuery: true }).client);
	assert.deepEqual(await offline.loadPracticeRecord('electricvehicle', 'practice-runs', ACTIVE_SEASON), { ok: false, reason: 'offline' });
});

test('save calls the RPC with revision and handles conflict', async () => {
	const payload = [{ label: 'run' }];
	const { client, calls } = fakeClient({ rpcResult: { data: { status: 'saved', revision: 2, payload }, error: null } });
	const store = createPracticeStore(client);
	const result = await store.savePracticeRecord('boomilever', 'build-log', ACTIVE_SEASON, payload, '2026-11-29T11:00:00Z', 1);
	assert.deepEqual(result, { ok: true, data: payload, revision: 2 });
	const rpc = calls.find((call) => call.method === 'rpc');
	assert.equal(rpc.fn, 'save_practice_record');
	assert.equal(rpc.args.p_event_id, 'boomilever-c');
	assert.equal(rpc.args.p_kind, 'build-log');
	assert.equal(rpc.args.p_season_year, ACTIVE_SEASON.year);
	assert.equal(rpc.args.p_base_revision, 1);

	// Conflict case
	const { client: client2 } = fakeClient({ rpcResult: { data: { status: 'conflict', revision: 2, payload: remoteData, client_updated_at: '2026-11-29T10:00:00Z' }, error: null } });
	const store2 = createPracticeStore(client2);
	const result2 = await store2.savePracticeRecord('boomilever', 'build-log', ACTIVE_SEASON, payload, '2026-11-29T11:00:00Z', 1);
	assert.deepEqual(result2, { ok: false, reason: 'conflict', remote: { data: remoteData, clientUpdatedAt: '2026-11-29T10:00:00Z', revision: 2 } });

	const offline = createPracticeStore(fakeClient({ throwOnQuery: true }).client);
	assert.deepEqual(await offline.savePracticeRecord('boomilever', 'build-log', ACTIVE_SEASON, payload, 'now'), { ok: false, reason: 'offline' });
});

const remoteData = [{ label: 'remote' }];
