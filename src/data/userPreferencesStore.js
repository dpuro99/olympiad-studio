import { supabase } from '../supabaseClient.js';

const PREFERENCES_CONFLICT = 'user_id';
const PREFERENCES_COLUMNS = 'display_name, level, starred_event_ids, tool_preferences, preferences';

/**
 * Browser profile → `user_preferences` row. The table uses snake_case columns,
 * so sending the camelCase profile straight to `upsert` failed with
 * "column displayName does not exist" and no account copy was ever written.
 * Only known columns are emitted; `theme` is deliberately absent because the
 * site is fixed-light and that column is no longer read or written.
 */
export function toPreferenceRow(prefs, userId, clientUpdatedAt) {
	const source = prefs && typeof prefs === 'object' ? prefs : {};
	const name = typeof source.displayName === 'string' ? source.displayName.trim() : '';
	return {
		user_id: userId,
		display_name: name || 'Guest',
		level: source.level ?? 'regional',
		starred_event_ids: Array.isArray(source.starredEventIds) ? source.starredEventIds : [],
		tool_preferences: source.toolPreferences ?? {},
		preferences: source.preferences ?? {},
		client_updated_at: clientUpdatedAt ?? new Date().toISOString()
	};
}

/** `user_preferences` row → the profile shape the app already understands. */
export function fromPreferenceRow(row) {
	if (!row || typeof row !== 'object') return null;
	return {
		displayName: row.display_name ?? 'Guest',
		level: row.level ?? 'regional',
		starredEventIds: Array.isArray(row.starred_event_ids) ? row.starred_event_ids : [],
		toolPreferences: row.tool_preferences && typeof row.tool_preferences === 'object' ? row.tool_preferences : {},
		preferences: row.preferences && typeof row.preferences === 'object' ? row.preferences : {}
	};
}

/**
 * The only module that talks to `user_preferences`. Callers get a small result
 * object instead of a raw Supabase error, and guests never reach the network.
 */
export function createUserPreferencesStore(client) {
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
		if (typeof client.from === 'function') return client.from('user_preferences');
		return client.from || null;
	}

	async function loadPreferences() {
		const userId = await currentUserId();
		if (!userId) return { ok: false, reason: 'unauthenticated' };

		try {
			const query = table();
			if (!query) return { ok: false, reason: 'offline' };
			const { data, error } = await query
				.select(PREFERENCES_COLUMNS)
				.eq('user_id', userId)
				.maybeSingle();
			if (error) return { ok: false, reason: 'db-error' };
			return { ok: true, data: fromPreferenceRow(data) };
		} catch {
			return { ok: false, reason: 'offline' };
		}
	}

	async function savePreferences(prefs, clientUpdatedAt) {
		const userId = await currentUserId();
		if (!userId) return { ok: false, reason: 'unauthenticated' };

		try {
			const query = table();
			if (!query) return { ok: false, reason: 'offline' };
			const { error } = await query.upsert(
				toPreferenceRow(prefs, userId, clientUpdatedAt),
				{ onConflict: PREFERENCES_CONFLICT }
			);
			if (error) return { ok: false, reason: 'db-error' };
			return { ok: true, data: prefs };
		} catch {
			return { ok: false, reason: 'offline' };
		}
	}

	return { loadPreferences, savePreferences };
}

export const userPreferencesStore = createUserPreferencesStore(supabase);
