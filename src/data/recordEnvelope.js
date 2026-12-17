/**
 * The sidecar record that lives beside every local-first payload
 * (`<payloadKey>.sync`). It never replaces the payload key, so existing
 * students keep their data and every tool keeps its own storage contract.
 *
 * `baseRevision` is the server revision this browser last saved or loaded, and
 * `unsynced` marks an edit the account has not accepted yet. `savedAt` is shown
 * to the student and is deliberately never compared — a client clock cannot
 * decide who wins; only the account `revision` can.
 *
 * Version 1 recorded `{ clientUpdatedAt, ownerToken }`. It is read as an
 * unsynced draft at revision 0 because nothing ties it to a server revision.
 */
export const ENVELOPE_SCHEMA_VERSION = 2;

function toToken(value) {
	return typeof value === 'string' && value ? value : null;
}

function toRevision(value) {
	return Number.isInteger(value) && value >= 0 ? value : 0;
}

function toStamp(value) {
	return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;
}

/** A sidecar with no edits and no accounts; the baseline for a fresh browser. */
export function emptyEnvelope(ownerToken = null) {
	return {
		schemaVersion: ENVELOPE_SCHEMA_VERSION,
		ownerToken: toToken(ownerToken),
		baseRevision: 0,
		unsynced: false,
		pendingClear: false,
		savedAt: null
	};
}

/** Corrupt or unreadable sidecars read as `null`, never as trusted state. */
export function readEnvelope(raw) {
	if (!raw) return null;
	let parsed;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return null;
	}
	if (!parsed || typeof parsed !== 'object') return null;

	if (parsed.schemaVersion === ENVELOPE_SCHEMA_VERSION) {
		return {
			schemaVersion: ENVELOPE_SCHEMA_VERSION,
			ownerToken: toToken(parsed.ownerToken),
			baseRevision: toRevision(parsed.baseRevision),
			unsynced: parsed.unsynced === true,
			pendingClear: parsed.pendingClear === true,
			savedAt: toStamp(parsed.savedAt)
		};
	}

	const legacyStamp = toStamp(parsed.clientUpdatedAt);
	if (legacyStamp) {
		return {
			schemaVersion: ENVELOPE_SCHEMA_VERSION,
			ownerToken: toToken(parsed.ownerToken),
			baseRevision: 0,
			unsynced: true,
			pendingClear: false,
			savedAt: legacyStamp
		};
	}
	return null;
}

export function writeEnvelope(envelope) {
	const safe = envelope && typeof envelope === 'object' ? envelope : {};
	return JSON.stringify({
		schemaVersion: ENVELOPE_SCHEMA_VERSION,
		ownerToken: toToken(safe.ownerToken),
		baseRevision: toRevision(safe.baseRevision),
		unsynced: safe.unsynced === true,
		pendingClear: safe.pendingClear === true,
		savedAt: toStamp(safe.savedAt)
	});
}

/** A local edit (or a clear, with `clear: true`) that the account has not seen. */
export function markDraft(envelope, savedAt, { clear = false } = {}) {
	return {
		...emptyEnvelope(envelope?.ownerToken),
		...envelope,
		unsynced: true,
		pendingClear: clear === true,
		savedAt: toStamp(savedAt) ?? envelope?.savedAt ?? null
	};
}

/** The account accepted this payload at `revision`; the browser is in sync. */
export function markSynced(envelope, revision, savedAt = null) {
	return {
		...emptyEnvelope(envelope?.ownerToken),
		...envelope,
		baseRevision: toRevision(revision),
		unsynced: false,
		pendingClear: false,
		savedAt: toStamp(savedAt) ?? envelope?.savedAt ?? null
	};
}

/** Claim (or release, with null) a browser record for one account. */
export function markOwned(envelope, ownerToken) {
	return {
		...emptyEnvelope(ownerToken),
		...envelope,
		ownerToken: toToken(ownerToken)
	};
}
