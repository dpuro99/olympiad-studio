import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVE_SEASON } from '../src/seasons/manifest.js';
import {
	compareClientTimes,
	fromRow,
	newestWins,
	practiceKey,
	practiceScope,
	readSyncMeta,
	syncMetaJson,
	syncMetaKey,
	syncOwnerToken,
	toRow
} from '../src/data/practiceUtils.js';
import { createWriteQueue, loadOutcome, planLocalLoad } from '../src/data/practiceSyncUtils.js';
import { createPracticeStore } from '../src/data/practiceStore.js';

function fakeClient({ userId = 'user-a', result = { data: null, error: null }, throwOnQuery = false } = {}) {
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
	assert.deepEqual(fromRow(row), { data: payload, clientUpdatedAt: '2026-11-29T10:00:00Z' });
	assert.equal(fromRow(null), null);
	assert.throws(() => toRow('', 'electricvehicle', 'practice-runs', ACTIVE_SEASON, [], 'now'), /signed-in/);
});

test('newestWins compares client clocks and keeps local on ties or bad remote clocks', () => {
	const older = { data: ['old'], clientUpdatedAt: '2026-11-29T09:00:00Z' };
	const newer = { data: ['new'], clientUpdatedAt: '2026-11-29T10:00:00Z' };
	assert.equal(compareClientTimes(newer, older), 1);
	assert.equal(compareClientTimes(older, newer), -1);
	assert.equal(compareClientTimes(older, older), 0);
	assert.equal(newestWins(older, newer), newer);
	assert.equal(newestWins(newer, older), newer);
	assert.equal(newestWins(older, { ...newer, clientUpdatedAt: null }), older);
	assert.equal(newestWins(null, newer), newer);
	assert.equal(newestWins(older, null), older);
});

test('sync metadata stays beside the payload and never writes the raw user UUID', () => {
	const key = syncMetaKey('olympiad-studio.ev-c.2027-practice-runs');
	const userId = '11111111-2222-4333-8444-555555555555';
	const owner = syncOwnerToken(userId);
	assert.equal(key, 'olympiad-studio.ev-c.2027-practice-runs.sync');
	assert.match(owner, /^acct-[0-9a-f]{16}$/);
	assert.notEqual(owner, userId);
	assert.doesNotMatch(syncMetaJson('2026-11-29T10:00:00Z', owner), /11111111-2222/);
	assert.deepEqual(readSyncMeta(syncMetaJson('2026-11-29T10:00:00Z', owner)), {
		clientUpdatedAt: '2026-11-29T10:00:00Z',
		ownerToken: owner
	});
	assert.deepEqual(readSyncMeta(syncMetaJson('2026-11-29T10:00:00Z')), {
		clientUpdatedAt: '2026-11-29T10:00:00Z',
		ownerToken: null
	});
	assert.equal(readSyncMeta('{broken'), null);
	assert.equal(readSyncMeta(JSON.stringify({ clientUpdatedAt: 'not a date' })), null);
	assert.equal(readSyncMeta(null), null);
});

test('a load chooses the newer copy without inventing an account history', () => {
	const local = { data: ['local'], clientUpdatedAt: '2026-11-29T09:00:00Z' };
	const remote = { data: ['remote'], clientUpdatedAt: '2026-11-29T10:00:00Z' };
	assert.deepEqual(loadOutcome(local, null), { kind: 'empty', record: local });
	assert.deepEqual(loadOutcome(null, remote), { kind: 'adopt-remote', record: remote });
	assert.deepEqual(loadOutcome(local, remote), { kind: 'conflict', localRecord: local, remoteRecord: remote });
	assert.deepEqual(loadOutcome(remote, local), { kind: 'keep-local', record: remote });
});

test('ownerless and foreign browser records are never auto-backed up to another account', () => {
	const ownerA = syncOwnerToken('user-a');
	const ownerB = syncOwnerToken('user-b');
	const local = { data: ['measured here'], clientUpdatedAt: '2026-11-29T09:00:00Z' };
	const remote = { data: ['account'], clientUpdatedAt: '2026-11-29T10:00:00Z' };

	assert.deepEqual(
		planLocalLoad({ localRecord: { ...local, ownerToken: ownerA }, remoteRecord: null, currentOwnerToken: ownerA }),
		{ kind: 'empty', record: { ...local, ownerToken: ownerA } }
	);
	assert.deepEqual(
		planLocalLoad({ localRecord: { ...local, ownerToken: null }, remoteRecord: null, currentOwnerToken: ownerA }),
		{ kind: 'ownership-conflict', localRecord: { ...local, ownerToken: null }, remoteRecord: null, canKeepLocal: true }
	);
	assert.deepEqual(
		planLocalLoad({ localRecord: { ...local, ownerToken: ownerB }, remoteRecord: null, currentOwnerToken: ownerA }),
		{ kind: 'ownership-conflict', localRecord: { ...local, ownerToken: ownerB }, remoteRecord: null, canKeepLocal: false }
	);
	assert.equal(
		planLocalLoad({ localRecord: { ...local, ownerToken: ownerB }, remoteRecord: remote, currentOwnerToken: ownerA }).canKeepLocal,
		false
	);
	assert.deepEqual(
		planLocalLoad({ localRecord: { ...local, ownerToken: ownerA }, remoteRecord: remote, currentOwnerToken: ownerA }),
		{ kind: 'conflict', localRecord: { ...local, ownerToken: ownerA }, remoteRecord: remote }
	);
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

test('save upserts one idempotent row and never throws a raw error', async () => {
	const payload = [{ label: 'run' }];
	const { client, calls } = fakeClient();
	const store = createPracticeStore(client);
	const result = await store.savePracticeRecord('boomilever', 'build-log', ACTIVE_SEASON, payload, '2026-11-29T11:00:00Z');
	assert.deepEqual(result, { ok: true, data: payload });
	const upsert = calls.find((call) => call.method === 'upsert');
	assert.equal(upsert.row.user_id, 'user-a');
	assert.equal(upsert.row.event_id, 'boomilever-c');
	assert.equal(upsert.options.onConflict, 'user_id,event_id,kind,season_year');

	const offline = createPracticeStore(fakeClient({ throwOnQuery: true }).client);
	assert.deepEqual(await offline.savePracticeRecord('boomilever', 'build-log', ACTIVE_SEASON, payload, 'now'), { ok: false, reason: 'offline' });
});
