import { EVENT_STORAGE_CODES } from '../seasons/storageKeys.js';

function practiceCode(eventId) {
	const code = EVENT_STORAGE_CODES[eventId];
	if (!code) throw new Error(`Unknown event for account sync: ${eventId}`);
	return code;
}

/** Stable cross-device identity for one tool under one manual. */
export function practiceKey(eventId, moduleId, season) {
	return `${practiceCode(eventId)}:${season.year}:${moduleId}`;
}

/** The three indexed columns that identify a tool record inside a season. */
export function practiceScope(eventId, moduleId, season) {
	return {
		event_id: practiceCode(eventId),
		kind: moduleId,
		season_year: season.year
	};
}

/**
 * Read the payload, the display timestamp and the server revision back out of a
 * Supabase row. `revision` is the only ordering authority for sync decisions;
 * `clientUpdatedAt` is shown to the student and never compared.
 */
export function fromRow(row) {
	if (!row || typeof row !== 'object') return null;
	const revision = Number(row.revision);
	return {
		data: row.data ?? null,
		clientUpdatedAt: row.client_updated_at ?? null,
		revision: Number.isInteger(revision) && revision >= 0 ? revision : 0
	};
}

/** Metadata lives beside the payload so existing localStorage shapes stay intact. */
export function syncMetaKey(storageKey) {
	return `${storageKey}.sync`;
}

/**
 * An opaque, non-reversible marker for the browser's sync owner. The Supabase
 * user UUID is never written to localStorage; an account switch is detected by
 * comparing this token instead.
 */
export function syncOwnerToken(userId) {
	if (!userId || typeof userId !== 'string') return null;
	let hash = 0xcbf29ce484222325n;
	for (let index = 0; index < userId.length; index += 1) {
		hash ^= BigInt(userId.charCodeAt(index));
		hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
	}
	return `acct-${hash.toString(16).padStart(16, '0')}`;
}

/**
 * Build a row object for the practice_records table (used by tests).
 * The actual save uses RPC with individual parameters, but this mirrors the shape.
 */
export function toRow(userId, eventId, moduleId, season, data, clientUpdatedAt) {
	if (!userId) throw new Error('signed-in user required');
	const eventCode = practiceCode(eventId);
	return {
		user_id: userId,
		event_id: eventCode,
		kind: moduleId,
		season_year: season.year,
		data,
		client_updated_at: clientUpdatedAt ?? new Date().toISOString(),
		revision: 1
	};
}
