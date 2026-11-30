import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ACTIVE_SEASON } from '../../../src/seasons/manifest.js';
import { safeParseRuns } from '../../../src/components/events/electricvehicle/scoreUtils.js';
import { createEmptyState, safeParseState } from '../../../src/components/general/referenceCompilerUtils.js';
import { usePracticeSync } from '../../../src/data/usePracticeSync.js';

/**
 * Browser-only mount for usePracticeSync. The fake store, account id and
 * payload shape come from window state seeded by the spec, so signed-in paths
 * can be driven without OAuth or real Supabase credentials.
 */
export function PracticeSyncHarness() {
	const config = window.__practiceSyncHarness;
	const isSheet = config.payloadKind === 'sheet';
	const seasonYear = config.seasonYear ?? ACTIVE_SEASON.year;
	const [entries, setEntries] = useState(() => (
		isSheet ? createEmptyState(seasonYear) : []
	));
	const normalizeSheet = useCallback((value) => (
		value && typeof value === 'object' && !Array.isArray(value)
			? { ...value, season: seasonYear }
			: createEmptyState(seasonYear)
	), [seasonYear]);
	const sync = usePracticeSync({
		storageKey: config.storageKey,
		eventId: config.eventId ?? 'electricvehicle',
		moduleId: config.moduleId ?? 'practice-runs',
		season: ACTIVE_SEASON,
		currentUser: { id: config.userId },
		setEntries,
		parsePayload: isSheet ? safeParseState : safeParseRuns,
		normalizePayload: isSheet ? normalizeSheet : undefined,
		store: config.store,
		emptyPayload: isSheet ? createEmptyState(seasonYear) : [],
		localLoadedMessage: isSheet ? 'Saved reference sheet loaded from this browser.' : null,
		localSavedMessage: isSheet ? 'Reference sheet saved in this browser.' : 'Run saved in this browser.',
		localClearedMessage: isSheet ? 'Reference sheet cleared.' : 'Run cleared in this browser.'
	});

	useEffect(() => {
		window.__practiceSyncState = { ...sync, entries };
	});

	return <div id="practice-sync-status">{sync.status.message || 'idle'}</div>;
}

const container = document.getElementById('practice-sync-harness');
if (container) createRoot(container).render(<PracticeSyncHarness />);
