import { supabase } from '../supabaseClient.js';
import { EVENT_STORAGE_CODES } from '../seasons/storageKeys.js';
import { fromRow } from './practiceUtils.js';

const PRACTICE_COLUMNS = 'data, client_updated_at, revision';

/**
 * The only module that talks to `practice_records`. Callers get a small result
 * object instead of a raw Supabase error, and guests never reach the network.
 *
 * Writes go through `save_practice_record`, which compares the revision this
 * browser last saw and returns `conflict` instead of overwriting another
 * device's newer copy. The client clock is never used to decide a winner.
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

	function remoteFromRow(row) {
		if (!row || typeof row !== 'object') return null;
		const revision = Number(row.revision);
		return {
			data: row.payload ?? null,
			clientUpdatedAt: row.client_updated_at ?? null,
			revision: Number.isInteger(revision) && revision >= 0 ? revision : 0
		};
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
				.select(PRACTICE_COLUMNS)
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
				.select('event_id, kind, season_year, data, client_updated_at, updated_at, revision')
				.eq('user_id', userId)
				.eq('season_year', season.year)
				.order('updated_at', { ascending: false });
			if (error) return { ok: false, reason: 'db-error' };
			return { ok: true, data: (data ?? []).map((row) => fromRow(row)) };
		} catch {
			return { ok: false, reason: 'offline' };
		}
	}

	async function savePracticeRecord(eventId, moduleId, season, data, clientUpdatedAt, baseRevision = 0) {
		const userId = await currentUserId();
		if (!userId) return { ok: false, reason: 'unauthenticated' };
		const eventCode = EVENT_STORAGE_CODES[eventId];
		if (!eventCode) return { ok: false, reason: 'db-error' };
		if (typeof client.rpc !== 'function') return { ok: false, reason: 'offline' };

		try {
			const { data: rows, error } = await client.rpc('save_practice_record', {
				p_event_id: eventCode,
				p_kind: moduleId,
				p_season_year: season.year,
				p_data: data,
				p_client_updated_at: clientUpdatedAt ?? new Date().toISOString(),
				p_base_revision: Number.isInteger(baseRevision) && baseRevision >= 0 ? baseRevision : 0
			});
			if (error) return { ok: false, reason: 'db-error' };
			const row = Array.isArray(rows) ? rows[0] : rows;
			if (!row || typeof row !== 'object') return { ok: false, reason: 'db-error' };
			if (row.status === 'conflict') {
				return { ok: false, reason: 'conflict', remote: remoteFromRow(row) };
			}
			const revision = Number(row.revision);
			return {
				ok: true,
				data: row.payload ?? data,
				revision: Number.isInteger(revision) && revision >= 0 ? revision : 0
			};
		} catch {
			return { ok: false, reason: 'offline' };
		}
	}

	return { loadPracticeRecord, savePracticeRecord, listPracticeRecords };
}

export const practiceStore = createPracticeStore(supabase);
