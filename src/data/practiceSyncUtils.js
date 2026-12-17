export const SYNC_MESSAGES = Object.freeze({
	localSaved: 'Saved in this browser.',
	savingToAccount: 'Saving to your account…',
	accountSaved: 'Saved in this browser and to your account.',
	accountFailed: 'Saved in this browser — account sync unavailable. Your local copy is safe.',
	localCleared: 'Cleared in this browser.',
	accountCleared: 'Cleared in this browser and in your account.',
	loadFailed: 'Account backup unavailable — showing this browser’s saved work.',
	conflict: 'This browser and your account have different copies. Choose which one to keep; the chosen copy is written to both.',
	ownershipConflict: 'This browser’s saved practice is not linked to an account. Choose whether to back it up here or use the account copy.',
	foreignConflict: 'This browser’s saved practice is linked to a different account. Sign in as that account to sync it, or keep the account copy here.',
	keptLocal: 'Kept your browser copy and updated the account backup.',
	keptAccount: 'Kept the account copy and updated this browser.',
	merged: 'Merged both copies and updated your account.',
	draftSynced: 'Pending changes from this browser were saved to your account.',
	foreignPreferencesCleared: 'Preferences saved by a different account were cleared from this browser.',
	remoteInvalid: 'The account backup has an unexpected format. Your browser copy is unchanged.',
	retry: 'Retry account sync'
});

/**
 * Map a save result to the one status a tool should show. A failed account
 * write stays retryable; a guest or an unauthenticated session is never told
 * that the local save failed.
 */
export function saveOutcome(result, messages = {}) {
	const message = (key, fallback) => Object.hasOwn(messages, key) ? messages[key] : fallback;
	if (result.ok) {
		return { message: message('accountSaved', SYNC_MESSAGES.accountSaved), tone: 'success', pending: false };
	}
	if (result.reason === 'unauthenticated') {
		return { message: message('localSaved', SYNC_MESSAGES.localSaved), tone: 'status', pending: false };
	}
	return { message: message('accountFailed', SYNC_MESSAGES.accountFailed), tone: 'error', pending: true };
}

/**
 * Serialize account writes and label each result with whether it is the newest
 * queued write. A stale result must never overwrite newer status or retry state.
 */
export function createWriteQueue(write) {
	let tail = Promise.resolve();
	let generation = 0;
	return {
		enqueue(input) {
			const id = (generation += 1);
			const run = tail.then(() => write(input)).catch(() => ({ ok: false, reason: 'offline' }));
			tail = run;
			return run.then((result) => ({ result, latest: id === generation }));
		}
	};
}
