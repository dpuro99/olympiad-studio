import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readStorageWithLegacy } from '../seasons/storageKeys.js';
import { practiceStore } from './practiceStore.js';
import { syncMetaKey, syncOwnerToken } from './practiceUtils.js';
import { emptyEnvelope, markDraft, markOwned, markSynced, readEnvelope, writeEnvelope } from './recordEnvelope.js';
import { SYNC_ACTIONS, chooseConflictResolution, mergePracticeData, planSyncLoad } from './syncPlanner.js';
import { createWriteQueue, saveOutcome, SYNC_MESSAGES } from './practiceSyncUtils.js';

/**
 * Shared sync engine for whole-payload practice records.
 * localStorage is the guest store and offline cache; a signed-in account row
 * is authoritative when available and never gates a guest.
 *
 * The account's `revision` decides whether a local draft may be uploaded. A
 * client clock is only a display timestamp and never settles a conflict.
 */
export function usePracticeSync({
	storageKey,
	legacyKey = null,
	eventId,
	moduleId,
	season,
	currentUser,
	setEntries,
	parsePayload,
	normalizePayload = null,
	store = practiceStore,
	localSavedMessage = 'Saved in this browser.',
	localClearedMessage = 'Cleared in this browser.',
	localLoadedMessage = null,
	localUnavailableMessage = 'Local storage unavailable; you can still use this tool without saving.',
	emptyPayload = []
}) {
	const localAccountSavedMessage = `${localSavedMessage.replace(/\.$/, '')} and to your account.`;
	const localAccountFailedMessage = `${localSavedMessage} Account sync unavailable; your local copy is safe.`;
	const localAccountClearedMessage = `${localClearedMessage.replace(/\.$/, '')} and in your account.`;
	const localAccountClearFailedMessage = `${localClearedMessage} Account sync unavailable; the clear is still pending.`;
	const [error, setError] = useState('');
	const [status, setStatus] = useState({ message: '', tone: 'status' });
	const [loaded, setLoaded] = useState(false);
	const [busy, setBusy] = useState(false);
	const [pendingSave, setPendingSave] = useState(null);
	const [conflict, setConflict] = useState(null);
	const entriesRef = useRef([]);
	const envelopeRef = useRef(null);
	const hasLocalRef = useRef(false);
	const mountedRef = useRef(true);
	const generationRef = useRef(0);
	const syncTimerRef = useRef(null);
	// A debounced account write that has not fired yet. It is flushed on
	// `pagehide`/hidden so closing the tab cannot leave the account behind the
	// browser copy that was already written.
	const pendingSyncRef = useRef(null);
	const currentUserId = currentUser?.id ?? null;
	const currentOwnerToken = currentUserId ? syncOwnerToken(currentUserId) : null;
	const normalize = useCallback((value) => (
		typeof normalizePayload === 'function' ? normalizePayload(value) : value
	), [normalizePayload]);
	const emptyRecord = useCallback(() => (
		typeof emptyPayload === 'function' ? emptyPayload() : emptyPayload
	), [emptyPayload]);

	// The revision is resolved at execution time, not when the write is queued:
	// two quick saves otherwise both carry the same stale base revision and the
	// second would conflict with the first save's own successful bump.
	const writeQueue = useMemo(() => createWriteQueue((payload) => store.savePracticeRecord(
		eventId, moduleId, season, payload.data, payload.clientUpdatedAt,
		payload.baseRevision ?? 0
	)), [eventId, moduleId, season, store]);

	const currentEnvelope = useCallback(() => {
		if (envelopeRef.current) return envelopeRef.current;
		// Old data predates the sidecar. Treat it as a draft at revision 0: it
		// can be backed up when no account row exists, but it can never silently
		// overwrite one.
		if (hasLocalRef.current) return { ...emptyEnvelope(null), unsynced: true };
		return emptyEnvelope(currentOwnerToken);
	}, [currentOwnerToken]);

	const writeSidecar = useCallback((envelope) => {
		envelopeRef.current = envelope;
		try {
			window.localStorage.setItem(syncMetaKey(storageKey), writeEnvelope(envelope));
			return true;
		} catch {
			// The payload is still durable; losing the sidecar only means the
			// next load treats a local copy as a legacy draft.
			return false;
		}
	}, [storageKey]);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
			pendingSyncRef.current = null;
			if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
		};
	}, []);

	// A silent, auto-persisting tool can be closed inside its debounce window.
	// Flush the pending account write when the page is hidden or unloaded.
	useEffect(() => {
		const flushPendingSync = () => {
			const run = pendingSyncRef.current;
			if (!run) return;
			pendingSyncRef.current = null;
			if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
			syncTimerRef.current = null;
			run();
		};
		const onVisibilityChange = () => {
			if (document.visibilityState === 'hidden') flushPendingSync();
		};
		window.addEventListener('pagehide', flushPendingSync);
		document.addEventListener('visibilitychange', onVisibilityChange);
		return () => {
			window.removeEventListener('pagehide', flushPendingSync);
			document.removeEventListener('visibilitychange', onVisibilityChange);
		};
	}, []);

	useEffect(() => {
		const timer = window.setTimeout(() => {
			try {
				const raw = readStorageWithLegacy(storageKey, legacyKey);
				let usableLocal = false;
				if (raw) {
					const parsed = parsePayload(raw);
					if (parsed.error) {
						if (mountedRef.current) setError(parsed.error);
					} else if (mountedRef.current) {
						usableLocal = true;
						entriesRef.current = normalize(parsed.value);
						setError('');
						// The adapter receives the saved shape so it can explain a
						// prior-manual sheet; the ref holds the active shape we write.
						setEntries(parsed.value);
						if (localLoadedMessage) setStatus({ message: localLoadedMessage, tone: 'status' });
					}
				}
				hasLocalRef.current = usableLocal;
				envelopeRef.current = usableLocal
					? readEnvelope(window.localStorage.getItem(syncMetaKey(storageKey)))
					: null;
			} catch {
				hasLocalRef.current = false;
				envelopeRef.current = null;
				if (mountedRef.current) setError(localUnavailableMessage);
			} finally {
				if (mountedRef.current) setLoaded(true);
			}
		}, 0);
		return () => window.clearTimeout(timer);
	}, [storageKey, legacyKey, setEntries, parsePayload, normalize, localLoadedMessage, localUnavailableMessage]);

	const writeLocal = useCallback((data, envelope) => {
		const value = normalize(data);
		const next = envelope ?? markDraft(currentEnvelope(), new Date().toISOString());
		try {
			window.localStorage.setItem(storageKey, JSON.stringify(value));
			writeSidecar(next);
			hasLocalRef.current = true;
			entriesRef.current = value;
			setError('');
			// Keep the adapter on the incoming shape so it can announce a sheet
			// authored under an older manual before we persist the active shape.
			setEntries(data);
			return true;
		} catch {
			if (mountedRef.current) {
				setStatus({ message: 'This browser could not save the record. Check local storage availability.', tone: 'error' });
			}
			return false;
		}
	}, [storageKey, setEntries, normalize, currentEnvelope, writeSidecar]);

	function conflictView(decision) {
		if (decision.action === SYNC_ACTIONS.FOREIGN_LOCAL) {
			return { reason: 'ownership-conflict', canKeepLocal: false, canMerge: false, decision };
		}
		const ownerless = decision.action === SYNC_ACTIONS.CONFLICT && decision.reason === 'ownerless';
		return {
			reason: ownerless ? 'ownership-conflict' : 'divergent',
			canKeepLocal: decision.canKeepLocal !== false,
			canMerge: Boolean(decision.canMerge),
			decision
		};
	}

	const syncToAccount = useCallback(async ({
		data, clientUpdatedAt, baseRevision = null,
		successMessage, failureMessage = localAccountFailedMessage, localMessage = localSavedMessage
	}) => {
		if (!currentUserId) return;
		const generation = (generationRef.current += 1);
		setBusy(true);
		setPendingSave({ data, clientUpdatedAt, baseRevision, successMessage, failureMessage, localMessage });
		const { result, latest } = await writeQueue.enqueue({
			data, clientUpdatedAt, baseRevision
		});
		if (!mountedRef.current || !latest || generation !== generationRef.current) return;
		if (result.ok) {
			writeSidecar(markSynced(currentEnvelope(), result.revision, clientUpdatedAt));
			const outcome = saveOutcome(result, {
				localSaved: localMessage,
				accountSaved: successMessage,
				accountFailed: failureMessage
			});
			if (outcome.message !== null) {
				setStatus({ message: outcome.message, tone: outcome.tone });
			} else if (outcome.tone === 'success') {
				// A first backup intentionally has no new-save message, but it must
				// still clear a stale "sync unavailable" error left by an earlier try.
				setStatus({ message: '', tone: 'status' });
			}
			setPendingSave(null);
			setConflict(null);
		} else if (result.reason === 'conflict') {
			const local = {
				present: true,
				envelope: currentEnvelope(),
				data: entriesRef.current
			};
			const decision = {
				action: SYNC_ACTIONS.CONFLICT,
				reason: 'stale-draft',
				local,
				remote: result.remote,
				canKeepLocal: true,
				canMerge: mergePracticeData(local.data, result.remote?.data) !== null
			};
			setConflict(conflictView(decision));
			setStatus({ message: SYNC_MESSAGES.conflict, tone: 'error' });
			setPendingSave(null);
		} else {
			const outcome = saveOutcome(result, {
				localSaved: localMessage,
				accountSaved: successMessage,
				accountFailed: failureMessage
			});
			if (outcome.message !== null) setStatus({ message: outcome.message, tone: outcome.tone });
			setPendingSave(outcome.pending ? { data, clientUpdatedAt, baseRevision, successMessage, failureMessage, localMessage } : null);
		}
		setBusy(false);
	}, [currentUserId, localSavedMessage, localAccountFailedMessage, writeQueue, writeSidecar, currentEnvelope]);

	const adoptRemote = useCallback((remote) => {
		const parsed = parsePayload(JSON.stringify(remote.data));
		if (parsed.error) {
			setStatus({ message: SYNC_MESSAGES.remoteInvalid, tone: 'error' });
			return false;
		}
		const envelope = markSynced(
			markOwned(currentEnvelope(), currentOwnerToken),
			remote.revision ?? 0,
			remote.clientUpdatedAt
		);
		if (!writeLocal(parsed.value, envelope)) return false;
		setStatus({ message: 'Account backup loaded into this browser.', tone: 'status' });
		return true;
	}, [parsePayload, currentEnvelope, currentOwnerToken, writeLocal]);

	useEffect(() => {
		if (!currentUserId || !loaded) return undefined;
		let cancelled = false;
		(async () => {
			const result = await store.loadPracticeRecord(eventId, moduleId, season);
			if (cancelled || !mountedRef.current) return;
			if (!result.ok) {
				if (result.reason !== 'unauthenticated') {
					setStatus({ message: SYNC_MESSAGES.loadFailed, tone: 'error' });
				}
				return;
			}
			const decision = planSyncLoad({
				local: {
					present: hasLocalRef.current,
					envelope: currentEnvelope(),
					data: entriesRef.current
				},
				remote: result.data,
				currentOwnerToken
			});
			switch (decision.action) {
			case SYNC_ACTIONS.EMPTY:
				return;
			case SYNC_ACTIONS.ADOPT_REMOTE:
				adoptRemote(decision.remote);
				return;
			case SYNC_ACTIONS.FIRST_BACKUP: {
				const stamp = currentEnvelope().savedAt ?? new Date().toISOString();
				const value = normalize(decision.local.data);
				const envelope = markDraft(markOwned(currentEnvelope(), currentOwnerToken), stamp);
				if (!writeLocal(value, envelope)) return;
				void syncToAccount({
					data: value, clientUpdatedAt: stamp, successMessage: null,
					failureMessage: localAccountFailedMessage
				});
				return;
			}
			case SYNC_ACTIONS.PUSH_DRAFT:
				void syncToAccount({
					data: normalize(entriesRef.current),
					clientUpdatedAt: currentEnvelope().savedAt ?? new Date().toISOString(),
					successMessage: SYNC_MESSAGES.draftSynced,
					failureMessage: localAccountFailedMessage
				});
				return;
			case SYNC_ACTIONS.PUSH_CLEAR:
				// A clear is destructive: it stays pending for an explicit retry
				// rather than being replayed on every page load.
				setPendingSave({
					data: normalize(emptyRecord()),
					clientUpdatedAt: currentEnvelope().savedAt ?? new Date().toISOString(),
					baseRevision: currentEnvelope().baseRevision,
					successMessage: localAccountClearedMessage,
					failureMessage: localAccountClearFailedMessage
				});
				return;
			case SYNC_ACTIONS.CLEAR_COMPLETE:
				writeSidecar(markSynced(currentEnvelope(), 0));
				return;
			default:
				setConflict(conflictView(decision));
				setStatus({
					message: decision.action === SYNC_ACTIONS.FOREIGN_LOCAL
						? SYNC_MESSAGES.foreignConflict
						: (decision.reason === 'ownerless' ? SYNC_MESSAGES.ownershipConflict : SYNC_MESSAGES.conflict),
					tone: 'error'
				});
			}
		})();
		return () => { cancelled = true; };
	}, [currentUserId, currentOwnerToken, loaded, eventId, moduleId, season, store,
		currentEnvelope, adoptRemote, normalize, emptyRecord, writeLocal, writeSidecar,
		syncToAccount, localAccountFailedMessage, localAccountClearedMessage, localAccountClearFailedMessage]);

	/**
	 * `quiet` keeps an auto-persisting tool from announcing every keystroke;
	 * `debounceMs` delays only the account write (localStorage is always
	 * written synchronously so a reload can never lose the last edit).
	 */
	const persist = useCallback((data, options = {}) => {
		const quiet = options.quiet === true;
		const debounceMs = Number(options.debounceMs) > 0 ? Number(options.debounceMs) : 0;
		const clientUpdatedAt = new Date().toISOString();
		const value = normalize(data);
		// The browser copy is written first and synchronously because it is the
		// durability floor: a closed tab or a failed request must never lose the
		// edit. A signed-in save is reported by what happened to the account copy.
		const envelope = markDraft(markOwned(currentEnvelope(), currentOwnerToken), clientUpdatedAt);
		if (!writeLocal(value, envelope)) return false;
		setConflict(null);
		if (!currentUserId) {
			if (!quiet) setStatus({ message: localSavedMessage, tone: 'status' });
			return true;
		}
		if (!quiet) setStatus({ message: SYNC_MESSAGES.savingToAccount, tone: 'status' });
		const runSync = () => {
			pendingSyncRef.current = null;
			void syncToAccount({
				data: value, clientUpdatedAt,
				successMessage: quiet ? '' : localAccountSavedMessage,
				failureMessage: localAccountFailedMessage,
				localMessage: quiet ? '' : localSavedMessage
			});
		};
		if (debounceMs) {
			pendingSyncRef.current = runSync;
			if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
			syncTimerRef.current = window.setTimeout(runSync, debounceMs);
		} else {
			pendingSyncRef.current = null;
			runSync();
		}
		return true;
	}, [writeLocal, syncToAccount, normalize, localSavedMessage, localAccountSavedMessage,
		localAccountFailedMessage, currentUserId, currentOwnerToken, currentEnvelope]);

	const clearLocal = useCallback(() => {
		const clientUpdatedAt = new Date().toISOString();
		const cleared = normalize(emptyRecord());
		if (currentUserId) {
			// Keep a stamped empty tombstone: deleting the keys would let a failed
			// account clear resurrect the old row on the next load.
			const envelope = markDraft(
				markOwned(currentEnvelope(), currentOwnerToken), clientUpdatedAt, { clear: true }
			);
			if (!writeLocal(cleared, envelope)) return false;
		} else {
			// Guests have no account row to resurrect, so a clear removes the
			// browser record entirely — the original guest-facing contract.
			try {
				window.localStorage.removeItem(storageKey);
				window.localStorage.removeItem(syncMetaKey(storageKey));
			} catch {
				// Ignore: the in-memory editor still resets below.
			}
			hasLocalRef.current = false;
			envelopeRef.current = null;
			entriesRef.current = cleared;
			setError('');
			setEntries(cleared);
		}
		setConflict(null);
		setStatus({ message: localClearedMessage, tone: 'status' });
		if (currentUserId) {
			void syncToAccount({
				data: cleared, clientUpdatedAt,
				successMessage: localAccountClearedMessage,
				failureMessage: localAccountClearFailedMessage
			});
		}
		return true;
	}, [writeLocal, syncToAccount, localClearedMessage, localAccountClearedMessage,
		localAccountClearFailedMessage, emptyRecord, normalize, storageKey, setEntries,
		currentUserId, currentOwnerToken, currentEnvelope]);

	const resolveConflict = useCallback((choice) => {
		if (!conflict || busy) return;
		const decision = conflict.decision;
		const resolution = chooseConflictResolution(decision, choice);
		if (choice === 'keep-account' && !decision.remote) {
			// A foreign local record with no account row: discard it locally and
			// make the account's empty first row explicit rather than uploading it.
			const value = normalize(emptyRecord());
			const stamp = new Date().toISOString();
			if (!writeLocal(value, markDraft(markOwned(currentEnvelope(), currentOwnerToken), stamp))) return;
			setConflict(null);
			void syncToAccount({
				data: value, clientUpdatedAt: stamp, successMessage: SYNC_MESSAGES.keptAccount
			});
			return;
		}
		if (!resolution) return;
		if (resolution.action === SYNC_ACTIONS.ADOPT_REMOTE) {
			if (adoptRemote(resolution.remote)) setConflict(null);
			return;
		}
		const value = normalize(resolution.local.data);
		const stamp = new Date().toISOString();
		const envelope = markDraft(
			markOwned(currentEnvelope(), currentOwnerToken), stamp,
			{ clear: decision.reason === 'clear-stale' }
		);
		if (!writeLocal(value, envelope)) return;
		setConflict(null);
		void syncToAccount({
			data: value, clientUpdatedAt: stamp,
			baseRevision: resolution.baseRevision,
			successMessage: choice === 'merge' ? SYNC_MESSAGES.merged : SYNC_MESSAGES.keptLocal,
			failureMessage: localAccountFailedMessage
		});
	}, [conflict, busy, normalize, emptyRecord, writeLocal, currentEnvelope, currentOwnerToken,
		syncToAccount, adoptRemote, localAccountFailedMessage]);

	const retry = useCallback(() => {
		if (!pendingSave || busy) return;
		void syncToAccount(pendingSave);
	}, [pendingSave, busy, syncToAccount]);

	const clearStatus = useCallback(() => {
		setStatus({ message: '', tone: 'status' });
	}, []);

	const announce = useCallback((message, tone = 'status') => {
		setStatus({ message, tone });
	}, []);

	return {
		error,
		setError,
		status,
		loaded,
		busy,
		conflict,
		retry,
		canRetry: Boolean(pendingSave),
		clearStatus,
		announce,
		persist,
		clearLocal,
		resolveConflict
	};
}
