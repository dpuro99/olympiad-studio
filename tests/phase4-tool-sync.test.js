import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadOutcome, planLocalLoad, saveOutcome, SYNC_MESSAGES } from '../src/data/practiceSyncUtils.js';
import { syncOwnerToken } from '../src/data/practiceUtils.js';
import { safeParseRuns } from '../src/components/events/electricvehicle/scoreUtils.js';
import { safeParseEntries } from '../src/components/events/boomilever/buildLogUtils.js';

const readSource = (relativePath) => readFileSync(new URL(relativePath, import.meta.url), 'utf8');
const appSource = readSource('../src/App.jsx');
const hookSource = readSource('../src/data/usePracticeSync.js');
const evSource = readSource('../src/components/events/electricvehicle/RunLogger.jsx');
const boomSource = readSource('../src/components/events/boomilever/BoomileverBuildLog.jsx');

test('a signed-in save reports success, local-only fallback, or a retryable failure', () => {
	const messages = {
		localSaved: 'Run saved in this browser.',
		accountSaved: 'Run saved in this browser and to your account.',
		accountFailed: 'Run saved in this browser. Account sync unavailable; your local copy is safe.'
	};

	assert.deepEqual(saveOutcome({ ok: true }, messages), {
		message: messages.accountSaved,
		tone: 'success',
		pending: false
	});
	assert.deepEqual(saveOutcome({ ok: false, reason: 'unauthenticated' }, messages), {
		message: messages.localSaved,
		tone: 'status',
		pending: false
	});
	assert.deepEqual(saveOutcome({ ok: false, reason: 'offline' }, messages), {
		message: messages.accountFailed,
		tone: 'error',
		pending: true
	});
	assert.deepEqual(saveOutcome({ ok: false, reason: 'db-error' }, messages), {
		message: messages.accountFailed,
		tone: 'error',
		pending: true
	});
	// The first backup of existing browser work must not claim a new save.
	assert.deepEqual(saveOutcome({ ok: true }, { ...messages, accountSaved: null }), {
		message: null,
		tone: 'success',
		pending: false
	});
});

test('a first-time account load backs up local work instead of inventing history', () => {
	const local = { data: ['measured here'], clientUpdatedAt: '2026-11-29T09:00:00Z' };
	assert.deepEqual(loadOutcome(local, null), { kind: 'empty', record: local });
	assert.match(hookSource, /outcome\.kind === 'empty'/);
	assert.match(hookSource, /syncToAccount\(localRecord\.data/);
});

test('a newer account copy is an explicit conflict, never a silent overwrite', () => {
	const local = { data: ['browser'], clientUpdatedAt: '2026-11-29T09:00:00Z' };
	const remote = { data: ['account'], clientUpdatedAt: '2026-11-29T10:00:00Z' };
	assert.deepEqual(loadOutcome(local, remote), { kind: 'conflict', localRecord: local, remoteRecord: remote });
	assert.match(hookSource, /choice === 'keep-account'/);
	assert.match(hookSource, /SYNC_MESSAGES\.keptLocal/);
	assert.match(hookSource, /SYNC_MESSAGES\.keptAccount/);
});

test('unexpected account payloads are rejected before becoming visible history', () => {
	assert.ok(safeParseRuns(JSON.stringify({ runs: [] })).error);
	assert.ok(safeParseEntries('{broken').error);
	assert.match(hookSource, /SYNC_MESSAGES\.remoteInvalid/g);
	assert.equal(hookSource.match(/SYNC_MESSAGES\.remoteInvalid/g)?.length, 2);
	assert.equal(SYNC_MESSAGES.remoteInvalid, 'The account backup has an unexpected format. Your browser copy is unchanged.');
});

test('a retry that succeeds without a new message clears the stale failure status', () => {
	assert.deepEqual(saveOutcome({ ok: true }, { accountSaved: null }), {
		message: null,
		tone: 'success',
		pending: false
	});
	assert.match(hookSource, /if \(outcome\.message !== null\)/);
	assert.match(hookSource, /else if \(outcome\.tone === 'success'\)/);
});

test('browser records cannot be auto-backed up under a different account', () => {
	const currentOwnerToken = syncOwnerToken('user-a');
	const localRecord = {
		data: ['measured before sign-in'],
		clientUpdatedAt: '2026-11-29T09:00:00Z',
		ownerToken: null
	};
	assert.deepEqual(
		planLocalLoad({ localRecord, remoteRecord: null, currentOwnerToken }),
		{ kind: 'ownership-conflict', localRecord, remoteRecord: null, canKeepLocal: true }
	);
	assert.match(hookSource, /currentUserId \? syncOwnerToken\(currentUserId\) : null/);
	assert.match(hookSource, /planLocalLoad\(\{ localRecord, remoteRecord: result\.data, currentOwnerToken \}\)/);
	assert.match(hookSource, /SYNC_MESSAGES\.foreignConflict/);
});

test('clears keep a stamped tombstone and account writes are serialized', () => {
	assert.match(hookSource, /writeLocal\(\[\], clientUpdatedAt\)/);
	assert.match(hookSource, /hasLocalRef\.current/);
	assert.match(hookSource, /createWriteQueue\(/);
	assert.match(hookSource, /!latest \|\| generation !== generationRef\.current/);
	assert.match(hookSource, /const clientUpdatedAt = new Date\(\)\.toISOString\(\);/);
	assert.match(appSource, /key=\{currentUser\?\.id \?\? 'guest'\}/);
});

test('both migrated logs keep guest anchors and the shared signed-in states', () => {
	assert.match(appSource, /currentUser=\{currentUser\}/);
	assert.match(hookSource, /saveOutcome\(result, \{/);
	assert.match(hookSource, /planLocalLoad\(\{ localRecord, remoteRecord: result\.data, currentOwnerToken \}\)/);

	for (const [name, source, expectations] of [
		['EV run logger', evSource, [/usePracticeSync\(/, /eventId: 'electricvehicle'/, /moduleId: 'practice-runs'/, /parsePayload: safeParseRuns/, /localSavedMessage: 'Run saved in this browser\.'/, /Choose which run history to keep/, /Retry account sync/]],
		['Boomilever build log', boomSource, [/usePracticeSync\(/, /eventId: 'boomilever'/, /moduleId: 'build-log'/, /parsePayload: safeParseEntries/, /localSavedMessage: 'Build saved in this browser\.'/, /Choose which build log to keep/, /Retry account sync/]]
	]) {
		for (const expected of expectations) {
			assert.match(source, expected, `${name} must keep ${expected}`);
		}
		assert.doesNotMatch(source, /practiceStore|supabase\.from/, `${name} must only sync through usePracticeSync`);
		assert.match(source, /conflict\.canKeepLocal/, `${name} must hide Keep this browser for foreign records`);
		assert.match(source, /disabled=\{busy\}/, `${name} must gate destructive and conflict controls while syncing`);
	}

	assert.match(evSource, /No runs saved in this browser yet\./);
	assert.match(boomSource, /No builds saved in this browser yet\./);
});
