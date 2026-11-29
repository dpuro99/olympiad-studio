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

/** Build the Supabase row shape from the same tokens as localStorage keys. */
export function toRow(userId, eventId, moduleId, season, data, clientUpdatedAt) {
	if (!userId) throw new Error('Account sync requires a signed-in user id.');
	return {
		user_id: userId,
		...practiceScope(eventId, moduleId, season),
		data,
		client_updated_at: clientUpdatedAt
	};
}

/** Read the payload and client clock back out of a Supabase row. */
export function fromRow(row) {
	if (!row || typeof row !== 'object') return null;
	return {
		data: row.data ?? null,
		clientUpdatedAt: row.client_updated_at ?? null
	};
}

function timestamp(value) {
	const millis = typeof value === 'number' ? value : Date.parse(value || '');
	return Number.isFinite(millis) ? millis : null;
}

/** Compare client clocks; a missing or invalid clock always loses. */
export function compareClientTimes(first, second) {
	const firstTime = timestamp(first?.clientUpdatedAt);
	const secondTime = timestamp(second?.clientUpdatedAt);
	if (firstTime === null && secondTime === null) return 0;
	if (firstTime === null) return -1;
	if (secondTime === null) return 1;
	return Math.sign(firstTime - secondTime);
}

/** Last-write-wins by client clock; a tie or a missing clock keeps local data. */
export function newestWins(localRecord, remoteRecord) {
	const local = localRecord && typeof localRecord === 'object' ? localRecord : null;
	const remote = remoteRecord && typeof remoteRecord === 'object' ? remoteRecord : null;
	if (!remote) return local;
	if (!local) return remote;
	return compareClientTimes(local, remote) >= 0 ? local : remote;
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

export function syncMetaJson(clientUpdatedAt, ownerToken = null) {
	const token = typeof ownerToken === 'string' && ownerToken ? ownerToken : null;
	return JSON.stringify(token ? { clientUpdatedAt, ownerToken: token } : { clientUpdatedAt });
}

/** Corrupt or unavailable metadata is treated as an unstamped local record. */
export function readSyncMeta(raw) {
	if (!raw) return null;
	try {
		const parsed = JSON.parse(raw);
		if (parsed && typeof parsed.clientUpdatedAt === 'string' && timestamp(parsed.clientUpdatedAt) !== null) {
			const ownerToken = typeof parsed.ownerToken === 'string' && parsed.ownerToken ? parsed.ownerToken : null;
			return { clientUpdatedAt: parsed.clientUpdatedAt, ownerToken };
		}
	} catch {
		// An unreadable stamp never blocks local practice.
	}
	return null;
}
