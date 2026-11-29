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
	store = practiceStore,
	localSavedMessage = 'Saved in this browser.',
	localClearedMessage = 'Cleared in this browser.',
	localLoadedMessage = null
}) {
	const localAccountSavedMessage = `${localSavedMessage.replace(/\.$/, '')} and to your account.`;
	const localAccountFailedMessage = `${localSavedMessage} Account sync unavailable; your local copy is safe.`;
	const localAccountClearedMessage = `${localClearedMessage.replace(/\.$/, '')} and in your account.`;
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
	const currentUserId = currentUser?.id ?? null;
	const currentOwnerToken = currentUserId ? syncOwnerToken(currentUserId) : null;
	const writeQueue = useMemo(() => createWriteQueue((payload) => store.savePracticeRecord(
		eventId, moduleId, season, payload.data, payload.clientUpdatedAt
	)), [eventId, moduleId, season, store]);

	useEffect(() => {
		mountedRef.current = true;
		return () => { mountedRef.current = false; };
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
						entriesRef.current = parsed.value;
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
					setError('Local storage unavailable; you can still use this tool without saving.');
				}
			} finally {
				if (mountedRef.current) setLoaded(true);
			}
		}, 0);
		return () => window.clearTimeout(timer);
	}, [storageKey, legacyKey, setEntries, parsePayload, localLoadedMessage]);

	const writeLocal = useCallback((data, clientUpdatedAt) => {
		const ownerToken = currentUserId ? syncOwnerToken(currentUserId) : null;
		try {
			window.localStorage.setItem(storageKey, JSON.stringify(data));
			try {
				window.localStorage.setItem(syncMetaKey(storageKey), syncMetaJson(clientUpdatedAt, ownerToken));
				metaRef.current = { clientUpdatedAt, ownerToken };
			} catch {
				metaRef.current = null;
			}
			hasLocalRef.current = true;
			entriesRef.current = data;
			setEntries(data);
			return true;
		} catch {
			if (mountedRef.current) {
				setStatus({ message: 'This browser could not save the record. Check local storage availability.', tone: 'error' });
			}
			return false;
		}
	}, [storageKey, setEntries, currentUserId]);

	const syncToAccount = useCallback(async (data, clientUpdatedAt, successMessage = SYNC_MESSAGES.accountSaved) => {
		if (!currentUserId) return;
		const generation = (generationRef.current += 1);
		setBusy(true);
		setPendingSave({ data, clientUpdatedAt, successMessage });
		const { result, latest } = await writeQueue.enqueue({ data, clientUpdatedAt });
		if (!mountedRef.current || !latest || generation !== generationRef.current) return;
		const outcome = saveOutcome(result, {
			localSaved: localSavedMessage,
			accountSaved: successMessage,
			accountFailed: localAccountFailedMessage
		});
		if (outcome.message !== null) {
			setStatus({ message: outcome.message, tone: outcome.tone });
		} else if (outcome.tone === 'success') {
			// A first backup intentionally has no new-save message, but it must
			// still clear a stale "sync unavailable" error left by an earlier try.
			setStatus({ message: '', tone: 'status' });
		}
		setPendingSave(outcome.pending ? { data, clientUpdatedAt, successMessage } : null);
		setBusy(false);
	}, [currentUserId, localAccountFailedMessage, localSavedMessage, writeQueue]);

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

	const persist = useCallback((data) => {
		const clientUpdatedAt = new Date().toISOString();
		if (!writeLocal(data, clientUpdatedAt)) return false;
		setConflict(null);
		setStatus({ message: localSavedMessage, tone: 'status' });
		void syncToAccount(data, clientUpdatedAt, localAccountSavedMessage);
		return true;
	}, [writeLocal, syncToAccount, localSavedMessage, localAccountSavedMessage]);

	const clearLocal = useCallback(() => {
		const clientUpdatedAt = new Date().toISOString();
		// Keep a stamped empty tombstone: deleting the keys would let a failed
		// account clear resurrect the old row on the next load.
		if (!writeLocal([], clientUpdatedAt)) return false;
		setConflict(null);
		setStatus({ message: localClearedMessage, tone: 'status' });
		void syncToAccount([], clientUpdatedAt, localAccountClearedMessage);
		return true;
	}, [writeLocal, syncToAccount, localClearedMessage, localAccountClearedMessage]);

	const resolveConflict = useCallback((choice) => {
		if (!conflict || busy) return;
		const clientUpdatedAt = new Date().toISOString();
		if (choice === 'keep-account') {
			const parsed = conflict.remoteRecord
				? parsePayload(JSON.stringify(conflict.remoteRecord.data))
				: { value: [] };
			if (parsed.error) {
				setStatus({ message: SYNC_MESSAGES.remoteInvalid, tone: 'error' });
				return;
			}
			if (!writeLocal(parsed.value, clientUpdatedAt)) return;
			void syncToAccount(parsed.value, clientUpdatedAt, SYNC_MESSAGES.keptAccount);
		} else if (choice === 'keep-local' && conflict.canKeepLocal !== false) {
			if (!writeLocal(entriesRef.current, clientUpdatedAt)) return;
			void syncToAccount(entriesRef.current, clientUpdatedAt, SYNC_MESSAGES.keptLocal);
		} else {
			return;
		}
		setConflict(null);
	}, [conflict, busy, parsePayload, writeLocal, syncToAccount]);

	const retry = useCallback(() => {
		if (!pendingSave || busy) return;
		void syncToAccount(pendingSave.data, pendingSave.clientUpdatedAt, pendingSave.successMessage);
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
