import { supabase } from '../supabaseClient.js';
import { EVENT_STORAGE_CODES } from '../seasons/storageKeys.js';
import { fromRow, toRow } from './practiceUtils.js';

const CONFLICT_COLUMNS = 'user_id,event_id,kind,season_year';

/**
 * The only module that talks to `practice_records`. Callers get a small result
 * object instead of a raw Supabase error, and guests never reach the network.
 */
export function createPracticeStore(client) {
	async function currentUserId() {
		try {
			const { data, error } = await client.auth.getSession();
			if (error || !data?.session?.user?.id) return null;
			return data.session.user.id;
		} catch {
			return null;
		}
	}

	function table() {
		if (typeof client.from === 'function') return client.from('practice_records');
		return client.from || null;
	}

	async function loadPracticeRecord(eventId, moduleId, season) {
		const userId = await currentUserId();
		if (!userId) return { ok: false, reason: 'unauthenticated' };
		const eventCode = EVENT_STORAGE_CODES[eventId];
		if (!eventCode) return { ok: false, reason: 'db-error' };

		try {
			const query = table();
			if (!query) return { ok: false, reason: 'offline' };
			const { data, error } = await query
				.select('data, client_updated_at')
				.eq('user_id', userId)
				.eq('event_id', eventCode)
				.eq('kind', moduleId)
				.eq('season_year', season.year)
				.maybeSingle();
			if (error) return { ok: false, reason: 'db-error' };
			return { ok: true, data: fromRow(data) };
		} catch {
			return { ok: false, reason: 'offline' };
		}
	}

	async function listPracticeRecords(season) {
		const userId = await currentUserId();
		if (!userId) return { ok: false, reason: 'unauthenticated' };

		try {
			const query = table();
			if (!query) return { ok: false, reason: 'offline' };
			const { data, error } = await query
				.select('event_id, kind, season_year, data, client_updated_at, updated_at')
				.eq('user_id', userId)
				.eq('season_year', season.year)
				.order('updated_at', { ascending: false });
			if (error) return { ok: false, reason: 'db-error' };
			return { ok: true, data: (data ?? []).map((row) => fromRow(row)) };
		} catch {
			return { ok: false, reason: 'offline' };
		}
	}

	async function savePracticeRecord(eventId, moduleId, season, data, clientUpdatedAt) {
		const userId = await currentUserId();
		if (!userId) return { ok: false, reason: 'unauthenticated' };
		if (!EVENT_STORAGE_CODES[eventId]) return { ok: false, reason: 'db-error' };

		try {
			const query = table();
			if (!query) return { ok: false, reason: 'offline' };
			const { error } = await query.upsert(
				toRow(userId, eventId, moduleId, season, data, clientUpdatedAt),
				{ onConflict: CONFLICT_COLUMNS }
			);
			if (error) return { ok: false, reason: 'db-error' };
			return { ok: true, data };
		} catch {
			return { ok: false, reason: 'offline' };
		}
	}

	return { loadPracticeRecord, savePracticeRecord, listPracticeRecords };
}

export const practiceStore = createPracticeStore(supabase);
