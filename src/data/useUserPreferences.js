import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { userPreferencesStore } from './userPreferencesStore.js';
import { createWriteQueue, SYNC_MESSAGES } from './practiceSyncUtils.js';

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
 * Shared local-first sync for user preferences.
 * localStorage stays the source of truth for the open app; Supabase is an
 * opt-in backup for signed-in users and never gates a guest.
 */
export function useUserPreferences({
	storageKey = 'olympiad-studio.user-preferences',
	currentUser,
	setPreferences,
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
	const [loaded, setLoaded] = useState(false);
	const [busy, setBusy] = useState(false);
	const [pendingSave, setPendingSave] = useState(null);
	const prefsRef = useRef(DEFAULT_PREFS);
	const mountedRef = useRef(true);
	const generationRef = useRef(0);
	const currentUserId = currentUser?.id ?? null;
	const writeQueue = useMemo(() => createWriteQueue((payload) => store.savePreferences(
		payload.data, payload.clientUpdatedAt
	)), [store]);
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
		setStatus((current) => (
			current.message === next.message && current.tone === next.tone ? current : next
		));
	}, []);

	useEffect(() => {
		mountedRef.current = true;
		return () => { mountedRef.current = false; };
	}, []);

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
			// result.data is already a JS object from the store's row mapping; the
			// caller's normalizeProfile handles the remaining shape rules.
			if (result.data) {
				prefsRef.current = result.data;
				notifyPreferences(result.data);
				setStatusIfChanged({ message: 'Account preferences loaded.', tone: 'status' });
			}
		})();
		return () => { cancelled = true; };
	}, [currentUserId, loaded, store, notifyPreferences, setStatusIfChanged]);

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

	const syncToAccount = useCallback(async (data, clientUpdatedAt, successMessage = 'Saved to account.', failureMessage = localAccountFailedMessage) => {
		if (!currentUserId) return;
		const generation = (generationRef.current += 1);
		setBusy(true);
		setPendingSave({ data, clientUpdatedAt, successMessage, failureMessage });
		const { result, latest } = await writeQueue.enqueue({ data, clientUpdatedAt });
		if (!mountedRef.current || !latest || generation !== generationRef.current) return;
		if (result.ok) {
			setStatusIfChanged({ message: successMessage, tone: 'success' });
		} else if (result.reason === 'unauthenticated') {
			setStatusIfChanged({ message: localSavedMessage, tone: 'status' });
		} else {
			setStatusIfChanged({ message: failureMessage, tone: 'error' });
		}
		setPendingSave(result.ok ? null : { data, clientUpdatedAt, successMessage, failureMessage });
		setBusy(false);
	}, [currentUserId, writeQueue, localSavedMessage, localAccountFailedMessage, setStatusIfChanged]);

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
		if (!pendingSave || busy) return;
		void syncToAccount(pendingSave.data, pendingSave.clientUpdatedAt, pendingSave.successMessage, pendingSave.failureMessage);
	}, [pendingSave, busy, syncToAccount]);

	const clearStatus = useCallback(() => {
		setStatusIfChanged({ message: '', tone: 'status' });
	}, [setStatusIfChanged]);

	const announce = useCallback((message, tone = 'status') => {
		setStatusIfChanged({ message, tone });
	}, [setStatusIfChanged]);

	return {
		error,
		setError,
		status,
		loaded,
		busy,
		retry,
		canRetry: Boolean(pendingSave),
		clearStatus,
		announce,
		persist,
		clearLocal
	};
}
