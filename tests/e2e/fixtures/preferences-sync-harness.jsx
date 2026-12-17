import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useUserPreferences } from '../../../src/data/useUserPreferences.js';

/**
 * Browser-only mount for useUserPreferences. The fake account store and the
 * caller's own profile come from window state seeded by the spec, so the
 * signed-in first-backup path can be driven without OAuth or real Supabase
 * credentials.
 */
export function PreferencesSyncHarness() {
	const config = window.__preferencesSyncHarness;
	const [prefs, setPrefs] = useState(config.localProfile ?? null);
	const [currentUser, setCurrentUser] = useState({ id: config.userId });
	const sync = useUserPreferences({
		currentUser,
		setPreferences: setPrefs,
		// Fresh getters on every render are deliberate: the hook must hold them
		// in refs rather than re-running its load effects.
		getLocalPreferences: config.localProfile ? () => config.localProfile : null,
		getLocalOwnerToken: () => config.localOwnerToken ?? null,
		storageKey: config.storageKey,
		store: config.store
	});

	useEffect(() => {
		window.__preferencesSyncState = { ...sync, prefs, currentUserId: currentUser?.id ?? null };
		window.__preferencesSyncActions = {
			signIn: () => setCurrentUser({ id: config.userId }),
			signOut: () => setCurrentUser(null),
			setStarredEventIds: (starredEventIds) => {
				const next = { ...prefs, starredEventIds };
				setPrefs(next);
				sync.persist(next);
			}
		};
	}, [config.userId, currentUser, prefs, sync]);

	return <div id="preferences-sync-status">{sync.status.message || 'idle'}</div>;
}

// Vite can evaluate this fixture twice for a single import (the /@fs alias and
// the resolved module path are two URLs). Mounting a second React root into the
// same container would double every save, so the root is created once.
const container = document.getElementById('preferences-sync-harness');
if (container && !container.__preferencesSyncRoot) {
	container.__preferencesSyncRoot = createRoot(container);
	container.__preferencesSyncRoot.render(<PreferencesSyncHarness />);
}
