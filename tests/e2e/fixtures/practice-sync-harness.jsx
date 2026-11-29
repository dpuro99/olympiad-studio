import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ACTIVE_SEASON } from '../../../src/seasons/manifest.js';
import { safeParseRuns } from '../../../src/components/events/electricvehicle/scoreUtils.js';
import { usePracticeSync } from '../../../src/data/usePracticeSync.js';

/**
 * Browser-only mount for usePracticeSync. The fake store and signed-in id come
 * from window state seeded by the spec, so signed-in behavior can be driven
 * without OAuth or real Supabase credentials.
 */
export function PracticeSyncHarness() {
	const [entries, setEntries] = useState([]);
	const config = window.__practiceSyncHarness;
	const sync = usePracticeSync({
		storageKey: config.storageKey,
		eventId: 'electricvehicle',
		moduleId: 'practice-runs',
		season: ACTIVE_SEASON,
		currentUser: { id: config.userId },
		setEntries,
		parsePayload: safeParseRuns,
		store: config.store,
		localSavedMessage: 'Run saved in this browser.'
	});

	useEffect(() => {
		window.__practiceSyncState = { ...sync, entries };
	});

	return <div id="practice-sync-status">{sync.status.message || 'idle'}</div>;
}

const container = document.getElementById('practice-sync-harness');
if (container) createRoot(container).render(<PracticeSyncHarness />);
