import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readStorageWithLegacy } from '../seasons/storageKeys.js';
import { practiceStore } from './practiceStore.js';
import { readSyncMeta, syncMetaJson, syncMetaKey, syncOwnerToken } from './practiceUtils.js';
import { createWriteQueue, planLocalLoad, saveOutcome, SYNC_MESSAGES } from './practiceSyncUtils.js';

/**
 * Shared local-first sync engine for whole-payload practice records.
 * localStorage stays the source of truth for the open tool; Supabase is an
 * opt-in backup for signed-in users and never gates a guest.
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
	const metaRef = useRef(null);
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
	const writeQueue = useMemo(() => createWriteQueue((payload) => store.savePracticeRecord(
		eventId, moduleId, season, payload.data, payload.clientUpdatedAt
	)), [eventId, moduleId, season, store]);
	const emptyRecord = useCallback(() => (
		typeof emptyPayload === 'function' ? emptyPayload() : emptyPayload
	), [emptyPayload]);
	const normalize = useCallback((value) => (
		typeof normalizePayload === 'function' ? normalizePayload(value) : value
	), [normalizePayload]);

	useEffect(() => {
		mountedRef.current = true;
		return () => {
			mountedRef.current = false;
			pendingSyncRef.current = null;
			if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
		};
	}, []);

	// A silent, auto-persisting tool can be closed inside its debounce window.
	// Flush the pending account write when the page is hidden or unloaded so the
	// account copy keeps up with the browser copy.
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
				metaRef.current = usableLocal ? readSyncMeta(window.localStorage.getItem(syncMetaKey(storageKey))) : null;
			} catch {
				hasLocalRef.current = false;
				metaRef.current = null;
				if (mountedRef.current) {
					setError(localUnavailableMessage);
				}
			} finally {
				if (mountedRef.current) setLoaded(true);
			}
		}, 0);
		return () => window.clearTimeout(timer);
	}, [storageKey, legacyKey, setEntries, parsePayload, normalize, localLoadedMessage, localUnavailableMessage]);

	const writeLocal = useCallback((data, clientUpdatedAt) => {
		const ownerToken = currentUserId ? syncOwnerToken(currentUserId) : null;
		const value = normalize(data);
		try {
			window.localStorage.setItem(storageKey, JSON.stringify(value));
			try {
				window.localStorage.setItem(syncMetaKey(storageKey), syncMetaJson(clientUpdatedAt, ownerToken));
				metaRef.current = { clientUpdatedAt, ownerToken };
			} catch {
				metaRef.current = null;
			}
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
	}, [storageKey, setEntries, currentUserId, normalize]);

	const syncToAccount = useCallback(async (data, clientUpdatedAt, successMessage = SYNC_MESSAGES.accountSaved, failureMessage = localAccountFailedMessage, localMessage = localSavedMessage) => {
		if (!currentUserId) return;
		const generation = (generationRef.current += 1);
		setBusy(true);
		setPendingSave({ data, clientUpdatedAt, successMessage, failureMessage });
		const { result, latest } = await writeQueue.enqueue({ data, clientUpdatedAt });
		if (!mountedRef.current || !latest || generation !== generationRef.current) return;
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
		setPendingSave(outcome.pending ? { data, clientUpdatedAt, successMessage, failureMessage } : null);
		setBusy(false);
	}, [currentUserId, localSavedMessage, localAccountFailedMessage, writeQueue]);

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
			const localRecord = hasLocalRef.current
				? {
						data: entriesRef.current,
						clientUpdatedAt: metaRef.current?.clientUpdatedAt ?? null,
						ownerToken: metaRef.current?.ownerToken ?? null
					}
				: null;
			const outcome = planLocalLoad({ localRecord, remoteRecord: result.data, currentOwnerToken });
			if (outcome.kind === 'empty') {
				// A signed-in browser with existing local practice owned by this
				// account becomes its first backup, without inventing history.
				if (localRecord) {
					const backupStamp = localRecord.clientUpdatedAt ?? new Date().toISOString();
					// An unstamped browser record gets a clock in localStorage too, so
					// later comparisons use the same timestamp that reached the account.
					if (!localRecord.clientUpdatedAt) writeLocal(localRecord.data, backupStamp);
					void syncToAccount(localRecord.data, backupStamp, null);
				}
				return;
			}
			if (outcome.kind === 'keep-local') return;
			if (outcome.kind === 'adopt-remote') {
				const parsed = parsePayload(JSON.stringify(outcome.record.data));
				if (parsed.error) {
					setStatus({ message: SYNC_MESSAGES.remoteInvalid, tone: 'error' });
					return;
				}
				if (writeLocal(parsed.value, outcome.record.clientUpdatedAt ?? new Date().toISOString())) {
					setStatus({ message: 'Account backup loaded into this browser.', tone: 'status' });
				}
				return;
			}
			setConflict({
				reason: outcome.kind,
				canKeepLocal: outcome.canKeepLocal !== false,
				localRecord: outcome.localRecord,
				remoteRecord: outcome.remoteRecord
			});
			setStatus({
				message: outcome.kind === 'ownership-conflict'
					? (outcome.canKeepLocal ? SYNC_MESSAGES.ownershipConflict : SYNC_MESSAGES.foreignConflict)
					: SYNC_MESSAGES.conflict,
				tone: 'error'
			});
		})();
		return () => { cancelled = true; };
	}, [currentUserId, currentOwnerToken, loaded, eventId, moduleId, season, parsePayload, writeLocal, syncToAccount, store]);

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
		// edit. It is not the store the student is told about, though — a
		// signed-in save is reported by what happened to the account copy, and a
		// failed account write falls back to this browser copy with a retry.
		if (!writeLocal(value, clientUpdatedAt)) return false;
		setConflict(null);
		if (!currentUserId) {
			if (!quiet) setStatus({ message: localSavedMessage, tone: 'status' });
			return true;
		}
		if (!quiet) setStatus({ message: SYNC_MESSAGES.savingToAccount, tone: 'status' });
		const runSync = () => {
			pendingSyncRef.current = null;
			void syncToAccount(
				value,
				clientUpdatedAt,
				quiet ? '' : localAccountSavedMessage,
				localAccountFailedMessage,
				quiet ? '' : localSavedMessage
			);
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
	}, [writeLocal, syncToAccount, normalize, localSavedMessage, localAccountSavedMessage, localAccountFailedMessage, currentUserId]);

	const clearLocal = useCallback(() => {
		const clientUpdatedAt = new Date().toISOString();
		const cleared = normalize(emptyRecord());
		if (currentUserId) {
			// Keep a stamped empty tombstone: deleting the keys would let a failed
			// account clear resurrect the old row on the next load.
			if (!writeLocal(cleared, clientUpdatedAt)) return false;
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
			metaRef.current = null;
			entriesRef.current = cleared;
			setError('');
			setEntries(cleared);
		}
		setConflict(null);
		setStatus({ message: localClearedMessage, tone: 'status' });
		void syncToAccount(cleared, clientUpdatedAt, localAccountClearedMessage, localAccountClearFailedMessage);
		return true;
	}, [writeLocal, syncToAccount, localClearedMessage, localAccountClearedMessage, localAccountClearFailedMessage, emptyRecord, normalize, storageKey, setEntries, currentUserId]);

	const resolveConflict = useCallback((choice) => {
		if (!conflict || busy) return;
		const clientUpdatedAt = new Date().toISOString();
		if (choice === 'keep-account') {
			const parsed = conflict.remoteRecord
				? parsePayload(JSON.stringify(conflict.remoteRecord.data))
				: { value: emptyRecord() };
			if (parsed.error) {
				setStatus({ message: SYNC_MESSAGES.remoteInvalid, tone: 'error' });
				return;
			}
			const value = normalize(parsed.value);
			if (!writeLocal(value, clientUpdatedAt)) return;
			void syncToAccount(value, clientUpdatedAt, SYNC_MESSAGES.keptAccount);
		} else if (choice === 'keep-local' && conflict.canKeepLocal !== false) {
			const value = normalize(entriesRef.current);
			if (!writeLocal(value, clientUpdatedAt)) return;
			void syncToAccount(value, clientUpdatedAt, SYNC_MESSAGES.keptLocal);
		} else {
			return;
		}
		setConflict(null);
	}, [conflict, busy, parsePayload, normalize, writeLocal, syncToAccount, emptyRecord]);

	const retry = useCallback(() => {
		if (!pendingSave || busy) return;
		void syncToAccount(pendingSave.data, pendingSave.clientUpdatedAt, pendingSave.successMessage, pendingSave.failureMessage);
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
