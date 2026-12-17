/**
 * Pure decisions for account sync. No React, no storage, no network: the hooks
 * hand in the browser envelope + payload and the account row, and get one
 * action back. Keeping this pure is what lets the whole decision matrix and the
 * merge policy be unit-tested without a browser.
 *
 * The account `revision` is the only ordering authority. `savedAt` is shown to
 * the student but never compared here.
 */

export const SYNC_ACTIONS = Object.freeze({
	EMPTY: 'empty',
	ADOPT_REMOTE: 'adopt-remote',
	FIRST_BACKUP: 'first-backup',
	PUSH_DRAFT: 'push-draft',
	PUSH_CLEAR: 'push-clear',
	CLEAR_COMPLETE: 'clear-complete',
	FOREIGN_LOCAL: 'foreign-local',
	CONFLICT: 'conflict'
});

const DRAFT_ENVELOPE = Object.freeze({
	ownerToken: null,
	baseRevision: 0,
	unsynced: true,
	pendingClear: false
});

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * Decide what a signed-in load does with one record.
 *
 * `local` is `{ present, envelope, data }` (`present` means the payload key
 * exists, including a cleared/tombstone payload). `remote` is
 * `{ revision, data, clientUpdatedAt }` or null.
 */
export function planSyncLoad({ local, remote, currentOwnerToken }) {
	if (!local || !local.present) {
		return remote
			? { action: SYNC_ACTIONS.ADOPT_REMOTE, remote }
			: { action: SYNC_ACTIONS.EMPTY };
	}

	const envelope = { ...DRAFT_ENVELOPE, ...(local.envelope ?? {}) };
	const localOwner = envelope.ownerToken ?? null;

	// Another account's work is never uploaded, never replaced and never merged.
	if (localOwner && localOwner !== currentOwnerToken) {
		return {
			action: SYNC_ACTIONS.FOREIGN_LOCAL,
			local,
			canKeepLocal: false
		};
	}

	if (envelope.pendingClear) {
		if (!remote) return { action: SYNC_ACTIONS.CLEAR_COMPLETE, local };
		if (envelope.baseRevision === remote.revision) {
			return { action: SYNC_ACTIONS.PUSH_CLEAR, local, remote };
		}
		return {
			action: SYNC_ACTIONS.CONFLICT,
			reason: 'clear-stale',
			local,
			remote,
			canKeepLocal: true,
			canMerge: false
		};
	}

	if (!remote) {
		// Work saved before signing in has no account copy to protect, so it is
		// the first backup rather than a question with one sensible answer.
		return { action: SYNC_ACTIONS.FIRST_BACKUP, local };
	}

	// No unsynced edit: the browser already matches what the account accepted,
	// so any newer account copy (another device) simply becomes the local copy.
	if (!envelope.unsynced) {
		return { action: SYNC_ACTIONS.ADOPT_REMOTE, remote };
	}

	if (!localOwner) {
		return {
			action: SYNC_ACTIONS.CONFLICT,
			reason: 'ownerless',
			local,
			remote,
			canKeepLocal: true,
			canMerge: true
		};
	}

	if (envelope.baseRevision === remote.revision) {
		return { action: SYNC_ACTIONS.PUSH_DRAFT, local, remote };
	}

	// A draft was made from an older revision: another device saved in between.
	return {
		action: SYNC_ACTIONS.CONFLICT,
		reason: 'stale-draft',
		local,
		remote,
		canKeepLocal: true,
		canMerge: true
	};
}

/**
 * Is this payload a log/card collection whose copies can be unioned without
 * losing an entry? Unknown shapes return null so a caller prompts instead of
 * guessing.
 */
export function mergePracticeData(localData, remoteData) {
	if (Array.isArray(localData) && Array.isArray(remoteData)) {
		return unionById(localData, remoteData);
	}
	if (isSheet(localData) && isSheet(remoteData)) {
		return mergeSheets(localData, remoteData);
	}
	if (isPlainObject(localData) && isPlainObject(remoteData)
		&& isObjectMap(localData) && isObjectMap(remoteData)) {
		// A card map (`mineralId -> properties`) unions by key; the account wins
		// a key both sides recorded. Shallow documents like a course scenario are
		// deliberately not merged: their fields interact, so the student prompts.
		return { ...localData, ...remoteData };
	}
	return null;
}

function isObjectMap(value) {
	const keys = Object.keys(value);
	return keys.every((key) => isPlainObject(value[key]));
}

function isSheet(value) {
	return isPlainObject(value) && Array.isArray(value.blocks) && isPlainObject(value.objectiveStatus);
}

function unionById(localItems, remoteItems) {
	const usable = (item) => isPlainObject(item) && typeof item.id === 'string' && item.id;
	if (!localItems.every(usable) || !remoteItems.every(usable)) return null;
	const seen = new Set(remoteItems.map((item) => item.id));
	// The account copy wins on an identical id; local-only entries are kept.
	return [...remoteItems, ...localItems.filter((item) => !seen.has(item.id))];
}

function mergeSheets(localSheet, remoteSheet) {
	const blocks = unionById(localSheet.blocks, remoteSheet.blocks);
	if (!blocks) return null;
	return {
		...remoteSheet,
		// The account wins a status it already recorded; a browser-only status is
		// still real study progress, so it is kept.
		objectiveStatus: { ...localSheet.objectiveStatus, ...remoteSheet.objectiveStatus },
		blocks,
		density: remoteSheet.density ?? localSheet.density,
		season: remoteSheet.season ?? localSheet.season
	};
}

/**
 * Preferences are settings, so the account wins scalars. Stars are a set and
 * are unioned (a star is never silently lost), while the browser's own tool
 * settings win their conflicting keys because they describe this device.
 */
export function mergePreferences(localPrefs, accountPrefs) {
	const local = isPlainObject(localPrefs) ? localPrefs : {};
	const account = isPlainObject(accountPrefs) ? accountPrefs : {};
	const stars = [];
	const seen = new Set();
	for (const id of [...(account.starredEventIds ?? []), ...(local.starredEventIds ?? [])]) {
		if (typeof id === 'string' && !seen.has(id)) {
			seen.add(id);
			stars.push(id);
		}
	}
	return {
		displayName: account.displayName ?? local.displayName ?? 'Guest',
		level: account.level ?? local.level ?? 'regional',
		starredEventIds: stars,
		toolPreferences: {
			...(isPlainObject(account.toolPreferences) ? account.toolPreferences : {}),
			...(isPlainObject(local.toolPreferences) ? local.toolPreferences : {})
		},
		preferences: {
			...(isPlainObject(local.preferences) ? local.preferences : {}),
			...(isPlainObject(account.preferences) ? account.preferences : {})
		}
	};
}

/** Turn one explicit choice into the follow-up action a hook performs. */
export function chooseConflictResolution(decision, choice) {
	const remote = decision?.remote ?? null;
	const local = decision?.local ?? null;
	if (!local) return null;

	if (choice === 'keep-account' && remote) {
		return { action: SYNC_ACTIONS.ADOPT_REMOTE, remote };
	}
	if (choice === 'keep-local' && decision.canKeepLocal !== false) {
		return {
			action: decision.reason === 'clear-stale' ? SYNC_ACTIONS.PUSH_CLEAR : SYNC_ACTIONS.PUSH_DRAFT,
			local,
			remote,
			// Keeping this browser's copy overwrites the account copy, so the new
			// base revision is whatever the account currently holds.
			baseRevision: remote?.revision ?? 0
		};
	}
	if (choice === 'merge' && decision.canMerge) {
		const merged = mergePracticeData(local.data, remote?.data ?? null);
		if (merged === null) return null;
		return {
			action: SYNC_ACTIONS.PUSH_DRAFT,
			local: { ...local, data: merged },
			remote,
			baseRevision: remote?.revision ?? 0,
			merged: true
		};
	}
	return null;
}
