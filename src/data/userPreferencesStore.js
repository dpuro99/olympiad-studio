import { supabase } from '../supabaseClient.js';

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
	const payload = row.payload && typeof row.payload === 'object' ? row.payload : row;
	const revision = Number(row.revision ?? payload.revision);
	return {
		displayName: payload.display_name ?? 'Guest',
		level: payload.level ?? 'regional',
		starredEventIds: Array.isArray(payload.starred_event_ids) ? payload.starred_event_ids : [],
		toolPreferences: payload.tool_preferences && typeof payload.tool_preferences === 'object' ? payload.tool_preferences : {},
		preferences: payload.preferences && typeof payload.preferences === 'object' ? payload.preferences : {},
		revision: Number.isInteger(revision) && revision >= 0 ? revision : 0
	};
}

/**
 * Is there anything in this browser profile worth backing up? A brand-new
 * signed-in visitor should not create an account row whose only content is the
 * defaults, because that row would then win over real work on other devices.
 */
export function hasPreferenceContent(prefs) {
	if (!prefs || typeof prefs !== 'object') return false;
	const name = typeof prefs.displayName === 'string' ? prefs.displayName.trim() : '';
	if (name && name !== 'Guest') return true;
	if (Array.isArray(prefs.starredEventIds) && prefs.starredEventIds.length > 0) return true;
	const hasKeys = (value) => Boolean(value) && typeof value === 'object' && Object.keys(value).length > 0;
	return hasKeys(prefs.toolPreferences) || hasKeys(prefs.preferences);
}

/**
 * Decide what a signed-in preferences load does. Preferences are settings, so
 * the account copy is authoritative whenever it exists — a starred event
 * removed while signed out comes back, which is what a signed-in student
 * expects. Only when the account has no copy does browser work become the first
 * backup, and only when that work belongs to this account (or to no account
 * yet). Another account's profile is cleared rather than inherited on a shared
 * device.
 */
export function planPreferencesLoad({ remotePrefs, localPrefs, localOwnerToken, currentOwnerToken }) {
	if (remotePrefs) return { kind: 'adopt' };
	const foreign = Boolean(localOwnerToken) && localOwnerToken !== currentOwnerToken;
	if (foreign) return { kind: 'clear-foreign' };
	if (hasPreferenceContent(localPrefs)) return { kind: 'backup' };
	return { kind: 'none' };
}

/**
 * The only module that talks to `user_preferences`. Callers get a small result
 * object instead of a raw Supabase error, and guests never reach the network.
 *
 * Writes go through `save_user_preferences`, which compares the revision this
 * browser last saw and returns `conflict` instead of overwriting another
 * * device's newer copy. The client clock is never used to decide a winner.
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

	async function loadPreferences() {
		const userId = await currentUserId();
		if (!userId) return { ok: false, reason: 'unauthenticated' };

		try {
			const query = table();
			if (!query) return { ok: false, reason: 'offline' };
			const { data, error } = await query
				.select('user_id, display_name, level, starred_event_ids, tool_preferences, preferences, client_updated_at, revision')
				.eq('user_id', userId)
				.maybeSingle();
			if (error) return { ok: false, reason: 'db-error' };
			return { ok: true, data: fromPreferenceRow(data) };
		} catch {
			return { ok: false, reason: 'offline' };
		}
	}

	async function savePreferences(prefs, clientUpdatedAt, baseRevision = 0) {
		const userId = await currentUserId();
		if (!userId) return { ok: false, reason: 'unauthenticated' };
		if (typeof client.rpc !== 'function') return { ok: false, reason: 'offline' };

		try {
			const { data: rows, error } = await client.rpc('save_user_preferences', {
				p_display_name: prefs.displayName ?? 'Guest',
				p_level: prefs.level ?? 'regional',
				p_starred_event_ids: prefs.starredEventIds ?? [],
				p_tool_preferences: prefs.toolPreferences ?? {},
				p_preferences: prefs.preferences ?? {},
				p_client_updated_at: clientUpdatedAt ?? new Date().toISOString(),
				p_base_revision: Number.isInteger(baseRevision) && baseRevision >= 0 ? baseRevision : 0
			});
			if (error) return { ok: false, reason: 'db-error' };
			const row = Array.isArray(rows) ? rows[0] : rows;
			if (!row || typeof row !== 'object') return { ok: false, reason: 'db-error' };
			if (row.status === 'conflict') {
				return { ok: false, reason: 'conflict', remote: fromPreferenceRow(row) };
			}
			const revision = Number(row.revision);
			return {
				ok: true,
				data: prefs,
				revision: Number.isInteger(revision) && revision >= 0 ? revision : 0
			};
		} catch {
			return { ok: false, reason: 'offline' };
		}
	}

	function table() {
		if (typeof client.from === 'function') return client.from('user_preferences');
		return client.from || null;
	}

	return { loadPreferences, savePreferences };
}

export const userPreferencesStore = createUserPreferencesStore(supabase);
