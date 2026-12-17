import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { saveOutcome, SYNC_MESSAGES } from '../src/data/practiceSyncUtils.js';
import { syncOwnerToken } from '../src/data/practiceUtils.js';
import { safeParseRuns } from '../src/components/events/electricvehicle/scoreUtils.js';
import { safeParseEntries } from '../src/components/events/boomilever/buildLogUtils.js';
import { SYNC_ACTIONS, planSyncLoad } from '../src/data/syncPlanner.js';
import { ACTIVE_SEASON } from '../src/seasons/manifest.js';
import { anatomyReferenceCompilerConfig } from '../src/components/events/anatomy/referenceCompilerConfig.js';
import { chemistryLabReferenceCompilerConfig } from '../src/components/events/chemlab/referenceCompilerConfig.js';
import { circuitLabReferenceCompilerConfig } from '../src/components/events/circuitlab/referenceCompilerConfig.js';
import { designerGenesReferenceCompilerConfig } from '../src/components/events/designergenes/referenceCompilerConfig.js';
import { dynamicPlanetReferenceCompilerConfig } from '../src/components/events/dynamicplanet/referenceCompilerConfig.js';
import { rocksAndMineralsReferenceCompilerConfig } from '../src/components/events/rocksandminerals/referenceCompilerConfig.js';

const readSource = (relativePath) => readFileSync(new URL(relativePath, import.meta.url), 'utf8');
const appSource = readSource('../src/App.jsx');
const hookSource = readSource('../src/data/usePracticeSync.js');
const evSource = readSource('../src/components/events/electricvehicle/RunLogger.jsx');
const boomSource = readSource('../src/components/events/boomilever/BoomileverBuildLog.jsx');
const compilerSource = readSource('../src/components/general/ReferenceCompiler.jsx');
const compilerToolSource = readSource('../src/components/general/dashboard/CompilerTool.jsx');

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
	const localData = [{ id: 'measured' }];
	const decision = planSyncLoad({
		local: { present: true, envelope: { ownerToken: null, baseRevision: 0, unsynced: true }, data: localData },
		remote: null,
		currentOwnerToken: syncOwnerToken('user-a')
	});
	assert.equal(decision.action, SYNC_ACTIONS.FIRST_BACKUP);
	assert.match(hookSource, /case SYNC_ACTIONS\.FIRST_BACKUP:/);
	assert.match(hookSource, /syncToAccount\(/);
});

test('a newer account copy is an explicit conflict, never a silent overwrite', () => {
	const localData = [{ id: 'browser' }];
	const remoteData = [{ id: 'account' }];
	const decision = planSyncLoad({
		local: { present: true, envelope: { ownerToken: syncOwnerToken('user-a'), baseRevision: 0, unsynced: true }, data: localData },
		remote: { revision: 1, data: remoteData, clientUpdatedAt: '2026-11-29T10:00:00Z' },
		currentOwnerToken: syncOwnerToken('user-a')
	});
	assert.equal(decision.action, SYNC_ACTIONS.CONFLICT);
	assert.equal(decision.reason, 'stale-draft');
	assert.match(hookSource, /choice === 'keep-account'/);
	assert.match(hookSource, /SYNC_MESSAGES\.keptLocal/);
	assert.match(hookSource, /SYNC_MESSAGES\.keptAccount/);
});

test('unexpected account payloads are rejected before becoming visible history', () => {
	assert.ok(safeParseRuns(JSON.stringify({ runs: [] })).error);
	assert.ok(safeParseEntries('{broken').error);
	assert.match(hookSource, /SYNC_MESSAGES\.remoteInvalid/);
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

test('browser records are backed up to their own account but never to another one', () => {
	const currentOwnerToken = syncOwnerToken('user-a');
	const localData = ['measured before sign-in'];
	// No account copy exists yet, so the browser work is its first backup.
	assert.deepEqual(
		planSyncLoad({
			local: { present: true, envelope: { ownerToken: null, baseRevision: 0, unsynced: true }, data: localData },
			remote: null,
			currentOwnerToken
		}),
		{ action: SYNC_ACTIONS.FIRST_BACKUP, local: { present: true, envelope: { ownerToken: null, baseRevision: 0, unsynced: true }, data: localData } }
	);
	// An existing account copy turns the same record into a real choice.
	assert.equal(
		planSyncLoad({
			local: { present: true, envelope: { ownerToken: null, baseRevision: 0, unsynced: true }, data: localData },
			remote: { data: ['account'], revision: 1, clientUpdatedAt: '2026-11-29T10:00:00Z' },
			currentOwnerToken
		}).action,
		SYNC_ACTIONS.CONFLICT
	);
	// Another account's record is never uploaded.
	const foreignData = ['measured before sign-in'];
	assert.deepEqual(
		planSyncLoad({ local: { present: true, envelope: { ownerToken: syncOwnerToken('user-b'), baseRevision: 0, unsynced: true }, data: foreignData }, remote: null, currentOwnerToken }),
		{ action: SYNC_ACTIONS.FOREIGN_LOCAL, local: { present: true, envelope: { ownerToken: syncOwnerToken('user-b'), baseRevision: 0, unsynced: true }, data: foreignData }, canKeepLocal: false }
	);
	assert.match(hookSource, /currentUserId \? syncOwnerToken\(currentUserId\) : null/);
	assert.match(hookSource, /planSyncLoad\(/);
	assert.match(hookSource, /SYNC_MESSAGES\.foreignConflict/);
	assert.match(hookSource, /case SYNC_ACTIONS\.FIRST_BACKUP:/);
});

test('clears keep a stamped tombstone for account users and remove the guest record', () => {
	assert.match(hookSource, /emptyPayload = \[\]/);
	assert.match(hookSource, /normalizePayload = null/);
	assert.match(hookSource, /const cleared = normalize\(emptyRecord\(\)\)/);
	assert.match(hookSource, /localAccountClearFailedMessage/);
	assert.match(hookSource, /setPendingSave\(\{ data, clientUpdatedAt, baseRevision, successMessage, failureMessage/);
	assert.match(hookSource, /syncToAccount\(pendingSave\)/);
	assert.match(hookSource, /if \(currentUserId\) \{[\s\S]*writeLocal\(cleared, envelope\)/);
	assert.match(hookSource, /window\.localStorage\.removeItem\(storageKey\)/);
	assert.match(hookSource, /hasLocalRef\.current/);
	assert.match(hookSource, /createWriteQueue\(/);
	assert.match(hookSource, /!latest \|\| generation !== generationRef\.current/);
	assert.match(hookSource, /const clientUpdatedAt = new Date\(\)\.toISOString\(\);/);
	assert.match(appSource, /key=\{verifiedUser\?\.id \?\? 'guest'\}/);
});

test('both migrated logs keep guest anchors and the shared signed-in states', () => {
	assert.match(appSource, /currentUser=\{currentUser\}/);
	assert.match(hookSource, /saveOutcome\(result, \{/);
	assert.match(hookSource, /planSyncLoad\(/);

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

test('gas-law notebook uses the shared sync boundary with its own account row', () => {
	const gasSource = readSource('../src/components/events/chemlab/GasLawPractice.jsx');
	const registrySource = readSource('../src/components/events/registry.js');
	for (const expectation of [
		/usePracticeSync\(\{/,
		/storageKey: GAS_NOTEBOOK_STORAGE_KEY/,
		/legacyKey: LEGACY_STORAGE_KEYS\.chemlabGases/,
		/eventId: 'chemlab'/,
		/moduleId: 'gases'/,
		/parsePayload: parseGasNotebook/,
		/currentUser,/,
		/localSavedMessage: 'Gas-law notebook saved in this browser\.'/,
		/localClearedMessage: 'Gas-law notebook cleared\.'/,
		/Choose which gas-law notebook to keep/,
		/Retry account sync/,
		/disabled=\{busy\}/
	]) {
		assert.match(gasSource, expectation, `gas-law notebook must keep ${expectation}`);
	}
	assert.doesNotMatch(gasSource, /window\.localStorage|practiceStore|supabase\.from/);
	assert.doesNotMatch(gasSource, /setMessage|messageIsError/);
	assert.match(registrySource, /practiceModule: 'gases'/);
});

test('circuit canvas auto-persists through the shared boundary without announcing every edit', () => {
	const canvasSource = readSource('../src/components/events/circuitlab/CircuitCanvas.jsx');
	const registrySource = readSource('../src/components/events/registry.js');
	for (const expectation of [
		/usePracticeSync\(\{/,
		/storageKey: STORAGE_KEY/,
		/eventId: 'circuitlab'/,
		/moduleId: 'logic-canvas'/,
		/currentUser,/,
		/parsePayload: parseCircuit/,
		/persist\(\{ nodes, wires, assignment \}, \{ quiet: true, debounceMs: \d+ \}\)/,
		/dirtyRef\.current/,
		/Choose which circuit canvas to keep/,
		/Retry account sync/,
		/Saved circuit could not be read from this browser; starting from a fresh circuit\./
	]) {
		assert.match(canvasSource, expectation, `circuit canvas must keep ${expectation}`);
	}
	assert.doesNotMatch(canvasSource, /window\.localStorage|practiceStore|supabase\.from/);
	assert.match(registrySource, /practiceModule: 'logic-canvas'/);
});

test('course geometry auto-persists its scenario through the shared boundary', () => {
	const courseSource = readSource('../src/components/events/electricvehicle/CourseGeometry.jsx');
	const registrySource = readSource('../src/components/events/registry.js');
	for (const expectation of [
		/usePracticeSync\(\{/,
		/storageKey: STORAGE_KEY/,
		/eventId: 'electricvehicle'/,
		/moduleId: 'course-geometry'/,
		/currentUser,/,
		/parsePayload: parseScenario/,
		/persist\(scenario, \{ quiet: true, debounceMs: \d+ \}\)/,
		/dirtyRef\.current/,
		/Choose which course scenario to keep/,
		/Retry account sync/,
		/A saved scenario could not be read, so a fresh one is shown\./
	]) {
		assert.match(courseSource, expectation, `course geometry must keep ${expectation}`);
	}
	assert.doesNotMatch(courseSource, /window\.localStorage|practiceStore|supabase\.from/);
	assert.match(registrySource, /practiceModule: 'course-geometry'/);
});

test('both R&M tools share one specimen-cards account row', () => {
	const idKeySource = readSource('../src/components/events/rocksandminerals/MineralIdKey.jsx');
	const drillSource = readSource('../src/components/events/rocksandminerals/SpecimenPractice.jsx');
	const registrySource = readSource('../src/components/events/registry.js');
	for (const [name, source] of [['Mineral ID Key', idKeySource], ['Specimen Practice', drillSource]]) {
		for (const expectation of [
			/usePracticeSync\(\{/,
			/storageKey: SPECIMEN_STORAGE_KEY/,
			/eventId: 'rocksandminerals'/,
			/moduleId: 'specimen-cards'/,
			/currentUser,/,
			/parsePayload: safeParseAuthored/,
			/quiet: true/,
			/Choose which mineral records to keep/,
			/Retry account sync/,
			/Properties saved for \$\{editingCard\.name\}\./
		]) {
			assert.match(source, expectation, `${name} must keep ${expectation}`);
		}
		assert.doesNotMatch(source, /window\.localStorage|practiceStore|supabase\.from/, `${name} must only sync through usePracticeSync`);
	}
	assert.match(idKeySource, /Imported properties for \$\{result\.applied\.length\}/);
	assert.match(idKeySource, /Recorded mineral properties cleared\./);
	assert.match(idKeySource, /clearLocal\(\)/);
	// One shared row for both tools, exactly as they share one localStorage key.
	assert.equal(registrySource.match(/practiceModule: 'specimen-cards'/g)?.length, 2);
});

test('compiler configs name the sync module stored in account rows', () => {
	const configs = [
		['anatomy', anatomyReferenceCompilerConfig],
		['chemlab', chemistryLabReferenceCompilerConfig],
		['circuitlab', circuitLabReferenceCompilerConfig],
		['designergenes', designerGenesReferenceCompilerConfig],
		['dynamicplanet', dynamicPlanetReferenceCompilerConfig],
		['rocksandminerals', rocksAndMineralsReferenceCompilerConfig]
	];
	const expectedModules = {
		anatomy: 'reference-sheet',
		chemlab: 'reference-sheet',
		circuitlab: 'reference-binder',
		designergenes: 'reference-sheet',
		dynamicplanet: 'reference-binder',
		rocksandminerals: 'reference-binder'
	};
	assert.equal(configs.length, 6);
	for (const [eventId, config] of configs) {
		assert.equal(config.season.year, ACTIVE_SEASON.year);
		assert.equal(config.practiceModule, expectedModules[eventId], `${eventId} must use its mode-specific account row`);
		assert.ok(config.storageKey.endsWith(`-${config.practiceModule}`));
		assert.ok(config.fileStem.endsWith(`-${config.practiceModule}`));
	}
});

test('compiler sheets use the shared sync boundary with object payloads', () => {
	for (const expectation of [
		/export default function ReferenceCompiler\(\{ config, currentUser, store \}\)/,
		/usePracticeSync\(\{/,
		/storageKey: config\.storageKey/,
		/eventId: config\.eventId/,
		/moduleId: config\.practiceModule/,
		/season: config\.season/,
		/currentUser,/,
		/store,/,
		/setEntries: applySheet/,
		/parsePayload: safeParseState/,
		/normalizePayload: normalizeSheet/,
		/emptyPayload: emptySheet/,
		/setSyncError\(''\)/,
		/localLoadedMessage: 'Saved reference sheet loaded from this browser\.'/,
		/localSavedMessage: 'Reference sheet saved in this browser\.'/,
		/localUnavailableMessage: 'Local storage unavailable; you can still print or export a JSON backup\.'/,
		/setRestoreNotice\(seasonNotice\(config, value\)\)/,
		/Clear the saved reference sheet and all authored blocks in this browser and in your account\?/,
		/setForm\(\{ editingId: null, objectiveId: firstObjectiveId, title: '', body: '' \}\)/,
		/Retry account sync/,
		/Choose which reference sheet to keep/,
		/conflict\.canKeepLocal/,
		/disabled=\{busy\}/
	]) {
		assert.match(compilerSource, expectation, `compiler must keep ${expectation}`);
	}
	assert.doesNotMatch(compilerSource, /window\.localStorage|practiceStore|supabase\.from/);
	assert.match(compilerToolSource, /currentUser=\{currentUser\}/);
	assert.match(appSource, /<CompilerTool[\s\S]*key=\{verifiedUser\?\.id \?\? 'guest'\}/);

	for (const wrapperPath of [
		'../src/components/events/anatomy/AnatomyReferenceCompiler.jsx',
		'../src/components/events/chemlab/ChemistryLabReferenceCompiler.jsx',
		'../src/components/events/circuitlab/CircuitLabReferenceCompiler.jsx',
		'../src/components/events/designergenes/DesignerGenesReferenceCompiler.jsx',
		'../src/components/events/dynamicplanet/DynamicPlanetReferenceCompiler.jsx',
		'../src/components/events/rocksandminerals/RocksAndMineralsReferenceCompiler.jsx'
	]) {
		assert.match(readSource(wrapperPath), /currentUser=\{currentUser\}/, `${wrapperPath} must forward the account`);
	}
});
