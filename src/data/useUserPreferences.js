import { useCallback, useEffect, useRef, useState } from 'react';
import { planPreferencesLoad, userPreferencesStore } from './userPreferencesStore.js';
import { SYNC_MESSAGES } from './practiceSyncUtils.js';
import { syncOwnerToken } from './practiceUtils.js';

const DEFAULT_PREFS = Object.freeze({
	displayName: 'Guest',
	level: 'regional',
	starredEventIds: [],
	toolPreferences: {},
	preferences: {}
});

// These defaults must live at module scope. A default parameter that allocates
// a function (an inline arrow) is a new identity on every render, so any effect
// that lists it as a dependency re-runs after every render — the loop that
// pinned a browser tab at gigabytes of memory. Stable identities here are what
// let the load effects run once.
function parseJsonPayload(raw) {
	try {
		const parsed = JSON.parse(raw);
		return { value: parsed, error: null };
	} catch {
		return { value: null, error: 'Could not parse preferences.' };
	}
}

const identity = (value) => value;

/**
 * Shared preference sync. localStorage is the guest store and an offline
 * durability cache; a signed-in account copy is authoritative when available.
 *
 * The account `revision` decides whether a local draft may be uploaded. A
 * client clock is only a display timestamp and never settles a conflict.
 */
export function useUserPreferences({
	storageKey = 'olympiad-studio.user-preferences',
	currentUser,
	setPreferences,
	// Returns the caller's current profile. The app keeps its profile in one
	// place, which can predate the preferences key, so the first-backup decision
	// must read that authoritative copy rather than only this hook's key.
	getLocalPreferences = null,
	// Returns the account token that browser profile belongs to, if any. It is a
	// getter for the same reason as `getLocalPreferences`: a plain value could
	// change identity mid-load and re-run the effect.
	getLocalOwnerToken = null,
	parsePayload = parseJsonPayload,
	normalizePayload = identity,
	store = userPreferencesStore,
	localSavedMessage = 'Preferences saved in this browser.',
	localClearedMessage = 'Preferences cleared in this browser.',
	localLoadedMessage = 'Saved preferences loaded from this browser.',
	localUnavailableMessage = 'Local storage unavailable; preferences kept for this session.',
	emptyPayload = DEFAULT_PREFS
}) {
	const localAccountSavedMessage = `${localSavedMessage.replace(/\.$/, '')} and to your account.`;
	const localAccountFailedMessage = `${localSavedMessage} Account sync unavailable; your local copy is safe.`;
	const [error, setError] = useState('');
	const [status, setStatus] = useState({ message: '', tone: 'status' });
	const [statusOwnerId, setStatusOwnerId] = useState(null);
	const [loaded, setLoaded] = useState(false);
	const [busy, setBusy] = useState(false);
	const [pendingSave, setPendingSave] = useState(null);
	const [conflict, setConflict] = useState(null);
	const currentUserId = currentUser?.id ?? null;
	const prefsRef = useRef(DEFAULT_PREFS);
	const accountRevisionRef = useRef(0);
	const accountUserIdRef = useRef(currentUserId);
	const mountedRef = useRef(true);
	const generationRef = useRef(0);
	const writeTailRef = useRef(Promise.resolve());
	const emptyRecord = useCallback(() => (
		typeof emptyPayload === 'function' ? emptyPayload() : emptyPayload
	), [emptyPayload]);
	const normalize = useCallback((value) => (
		typeof normalizePayload === 'function' ? normalizePayload(value) : value
	), [normalizePayload]);
	// The caller usually passes an inline arrow, so hold the latest callback in a
	// ref and expose one stable notifier. Effects then depend on a value that
	// never changes identity, instead of re-running on every parent render.
	const setPreferencesRef = useRef(setPreferences);
	useEffect(() => {
		setPreferencesRef.current = setPreferences;
	});
	const notifyPreferences = useCallback((value) => {
		setPreferencesRef.current?.(value);
	}, []);

	// Status is an object, so re-setting an identical status would still render.
	// Keeping the previous object when nothing changed stops a notification that
	// carries no new information from starting a render cycle of its own.
	const setStatusIfChanged = useCallback((next) => {
		setStatusOwnerId(accountUserIdRef.current);
		setStatus((current) => (
			current.message === next.message && current.tone === next.tone ? current : next
		));
	}, []);

	// The caller may pass an inline getter, so it is held in a ref for the same
	// reason as `setPreferences`: a changing identity would re-run the load.
	const getLocalPreferencesRef = useRef(getLocalPreferences);
	const getLocalOwnerTokenRef = useRef(getLocalOwnerToken);
	useEffect(() => {
		getLocalPreferencesRef.current = getLocalPreferences;
		getLocalOwnerTokenRef.current = getLocalOwnerToken;
	});

	useEffect(() => {
		mountedRef.current = true;
		return () => { mountedRef.current = false; };
	}, []);

	useEffect(() => {
		generationRef.current += 1;
		accountUserIdRef.current = currentUserId;
		accountRevisionRef.current = 0;
	}, [currentUserId]);

	// Load from localStorage on mount
	useEffect(() => {
		const timer = window.setTimeout(() => {
			try {
				const raw = window.localStorage.getItem(storageKey);
				if (raw) {
					const parsed = parsePayload(raw);
					if (parsed.error) {
						if (mountedRef.current) setError(parsed.error);
					} else if (mountedRef.current) {
						prefsRef.current = normalize(parsed.value);
						setError('');
						notifyPreferences(parsed.value);
						if (localLoadedMessage) setStatusIfChanged({ message: localLoadedMessage, tone: 'status' });
					}
				}
				// No stored payload: leave the caller's own defaults in place. Emitting
				// DEFAULT_PREFS here would overwrite a profile the caller already loaded
				// from its primary key, which is how a signed-in profile fell back to
				// "Guest". A signed-in account copy, if any, is adopted below.
			} catch {
				if (mountedRef.current) setError(localUnavailableMessage);
			} finally {
				if (mountedRef.current) setLoaded(true);
			}
		}, 0);
		return () => window.clearTimeout(timer);
	}, [storageKey, notifyPreferences, parsePayload, normalize, localLoadedMessage, localUnavailableMessage, setStatusIfChanged]);

	const writeLocal = useCallback((data) => {
		const value = normalize(data);
		try {
			window.localStorage.setItem(storageKey, JSON.stringify(value));
			prefsRef.current = value;
			setError('');
			notifyPreferences(data);
			return true;
		} catch {
			if (mountedRef.current) {
				setStatusIfChanged({ message: 'This browser could not save the preferences.', tone: 'error' });
			}
			return false;
		}
	}, [storageKey, notifyPreferences, normalize, setStatusIfChanged]);

	// The revision is resolved at execution time, not when the write is queued:
	// two quick saves otherwise both carry the same stale base revision and the
	// second would conflict with the first save's own successful bump.
	const syncToAccount = useCallback(async (data, clientUpdatedAt, successMessage = 'Saved to account.', failureMessage = localAccountFailedMessage, baseRevision) => {
		if (!currentUserId) return;
		const generation = (generationRef.current += 1);
		setBusy(true);
		setPendingSave({ data, clientUpdatedAt, successMessage, failureMessage, baseRevision, userId: currentUserId });
		const write = async () => {
			if (currentUserId !== accountUserIdRef.current) {
				return { ok: false, reason: 'unauthenticated' };
			}
			const revision = baseRevision ?? accountRevisionRef.current;
			const result = await store.savePreferences(data, clientUpdatedAt, revision);
			if (currentUserId === accountUserIdRef.current) {
				if (result.ok) accountRevisionRef.current = result.revision ?? (revision + 1);
				else if (result.reason === 'conflict' && result.remote?.revision !== undefined) {
					accountRevisionRef.current = result.remote.revision;
				}
			}
			return result;
		};
		const writePromise = writeTailRef.current.then(write);
		writeTailRef.current = writePromise.then(() => undefined, () => undefined);
		const result = await writePromise.catch(() => ({ ok: false, reason: 'offline' }));
		if (!mountedRef.current || generation !== generationRef.current || currentUserId !== accountUserIdRef.current) return;
		if (result.ok) {
			accountRevisionRef.current = result.revision ?? accountRevisionRef.current;
			setConflict(null);
			setPendingSave(null);
			setStatusIfChanged({ message: successMessage, tone: 'success' });
		} else if (result.reason === 'conflict') {
			accountRevisionRef.current = result.remote?.revision ?? accountRevisionRef.current;
			setConflict({
				reason: 'divergent',
				canKeepLocal: true,
				canMerge: false,
				userId: currentUserId,
				decision: { action: 'conflict', remote: result.remote, local: data }
			});
			setStatusIfChanged({ message: SYNC_MESSAGES.conflict, tone: 'error' });
			setPendingSave({
				data,
				clientUpdatedAt,
				successMessage,
				failureMessage,
				baseRevision: result.remote?.revision,
				userId: currentUserId
			});
		} else {
			setStatusIfChanged({ message: failureMessage, tone: 'error' });
			setPendingSave({ data, clientUpdatedAt, successMessage, failureMessage, baseRevision, userId: currentUserId });
		}
		setBusy(false);
	}, [currentUserId, store, localAccountFailedMessage, setStatusIfChanged]);

	// Sync with Supabase when signed in. `loaded` only flips false→true and
	// `currentUserId` is a string, so this runs once per account rather than on
	// every render.
	useEffect(() => {
		if (!currentUserId || !loaded) return undefined;
		let cancelled = false;
		(async () => {
			const result = await store.loadPreferences();
			if (cancelled || !mountedRef.current) return;
			if (!result.ok) {
				if (result.reason !== 'unauthenticated') {
					setStatusIfChanged({ message: 'Account preferences unavailable — using local copy.', tone: 'error' });
				}
				return;
			}
			// A preferences row is settings, so the account copy is authoritative:
			// a star removed while signed out comes back, which is what a
			// signed-in student expects. With no account copy, this browser's
			// profile becomes the first backup — but only if it belongs to this
			// account (or to no account yet). Another account's profile on a shared
			// device is cleared instead of inherited.
			const localPrefs = normalize(getLocalPreferencesRef.current?.() ?? prefsRef.current);
			const plan = planPreferencesLoad({
				remotePrefs: result.data,
				localPrefs,
				localOwnerToken: getLocalOwnerTokenRef.current?.() ?? null,
				currentOwnerToken: syncOwnerToken(currentUserId)
			});
			accountRevisionRef.current = result.data?.revision ?? 0;
			if (plan.kind === 'adopt') {
				prefsRef.current = result.data;
				writeLocal(result.data);
				setConflict(null);
				setPendingSave(null);
				setStatusIfChanged({ message: 'Account preferences loaded.', tone: 'status' });
				return;
			}
			if (plan.kind === 'clear-foreign') {
				writeLocal(normalize(emptyRecord()));
				setStatusIfChanged({ message: SYNC_MESSAGES.foreignPreferencesCleared, tone: 'status' });
				return;
			}
			if (plan.kind === 'backup') {
				// Mirror the profile under the preferences key as well, so the other
				// browsing context that reads that key sees the same copy.
				writeLocal(localPrefs);
				void syncToAccount(
					localPrefs,
					new Date().toISOString(),
					'This browser’s preferences are now backed up to your account.'
				);
			}
		})();
		return () => { cancelled = true; };
	}, [currentUserId, loaded, store, syncToAccount, writeLocal, normalize, notifyPreferences, emptyRecord, setStatusIfChanged]);

	const persist = useCallback((data, options = {}) => {
		const quiet = options.quiet === true;
		const clientUpdatedAt = new Date().toISOString();
		const value = normalize(data);
		// The browser copy is the durability floor and is written first, but a
		// signed-in save is reported by the account write: success says so, and a
		// failure falls back to this browser copy with a retry.
		if (!writeLocal(value, clientUpdatedAt)) return false;
		if (!currentUserId) {
			if (!quiet) setStatusIfChanged({ message: localSavedMessage, tone: 'status' });
			return true;
		}
		if (!quiet) setStatusIfChanged({ message: SYNC_MESSAGES.savingToAccount, tone: 'status' });
		void syncToAccount(
			value,
			clientUpdatedAt,
			quiet ? '' : localAccountSavedMessage,
			localAccountFailedMessage
		);
		return true;
	}, [writeLocal, syncToAccount, normalize, currentUserId, localSavedMessage, localAccountSavedMessage, localAccountFailedMessage, setStatusIfChanged]);

	const clearLocal = useCallback(() => {
		const cleared = normalize(emptyRecord());
		try {
			window.localStorage.removeItem(storageKey);
		} catch {
			// Ignore
		}
		prefsRef.current = cleared;
		notifyPreferences(cleared);
		setStatusIfChanged({ message: localClearedMessage, tone: 'status' });
		// Note: we don't sync the clear to account - preferences stay in account
		return true;
	}, [storageKey, notifyPreferences, normalize, emptyRecord, localClearedMessage, setStatusIfChanged]);

	const retry = useCallback(() => {
		if (!pendingSave || pendingSave.userId !== currentUserId || busy) return;
		void syncToAccount(pendingSave.data, pendingSave.clientUpdatedAt, pendingSave.successMessage, pendingSave.failureMessage, pendingSave.baseRevision);
	}, [pendingSave, currentUserId, busy, syncToAccount]);

	const resolveConflict = useCallback((choice) => {
		if (!conflict || busy) return;
		const decision = conflict.decision;
		if (choice === 'keep-local') {
			void syncToAccount(
				decision.local,
				new Date().toISOString(),
				localAccountSavedMessage,
				localAccountFailedMessage,
				decision.remote?.revision ?? accountRevisionRef.current
			);
		} else if (choice === 'keep-account') {
			// Adopt remote
			const parsed = parsePayload(JSON.stringify(decision.remote));
			if (!parsed.error) {
				accountRevisionRef.current = parsed.value.revision ?? accountRevisionRef.current;
				writeLocal(parsed.value);
				setStatusIfChanged({ message: 'Account preferences loaded.', tone: 'status' });
			}
			setConflict(null);
		} else if (choice === 'merge' && conflict.canMerge) {
			// Preferences merge: union stars, account wins name/level, local wins conflicting tool-preference keys
			const merged = {
				...decision.remote,
				displayName: decision.remote.displayName,
				level: decision.remote.level,
				starredEventIds: Array.from(new Set([...(decision.remote.starredEventIds || []), ...(decision.local.starredEventIds || [])])),
				toolPreferences: { ...decision.local.toolPreferences, ...decision.remote.toolPreferences },
				preferences: { ...decision.local.preferences, ...decision.remote.preferences }
			};
			prefsRef.current = normalize(merged);
			notifyPreferences(merged);
			void syncToAccount(merged, new Date().toISOString(), localAccountSavedMessage, localAccountFailedMessage, decision.remote.revision ?? 0);
			setConflict(null);
		}
	}, [conflict, busy, syncToAccount, localAccountSavedMessage, localAccountFailedMessage, parsePayload, normalize, notifyPreferences, writeLocal, setStatusIfChanged]);

	const clearStatus = useCallback(() => {
		setStatusIfChanged({ message: '', tone: 'status' });
	}, [setStatusIfChanged]);

	const announce = useCallback((message, tone = 'status') => {
		setStatusIfChanged({ message, tone });
	}, [setStatusIfChanged]);

	return {
		error,
		setError,
		status: statusOwnerId === currentUserId ? status : { message: '', tone: 'status' },
		loaded,
		busy,
		retry,
		canRetry: Boolean(pendingSave && pendingSave.userId === currentUserId),
		conflict: conflict?.userId === currentUserId ? conflict : null,
		resolveConflict,
		clearStatus,
		announce,
		persist,
		clearLocal
	};
}
