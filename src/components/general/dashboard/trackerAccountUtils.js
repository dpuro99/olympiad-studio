// Read-only account merge for the Dashboard study-progress rollup.
// It chooses which saved copy to display from the same last-write-wins rule the
// compiler uses, but it never writes, uploads, clears, or shows one account's
// backups to a different account.

import { readEnvelope } from '../../../data/recordEnvelope.js';
import { syncOwnerToken } from '../../../data/practiceUtils.js';
import { planSyncLoad, SYNC_ACTIONS } from '../../../data/syncPlanner.js';

const LOCAL = 'local';
const ACCOUNT = 'account';
const NONE = 'none';

function readBrowserCopy(raw, metaRaw) {
  if (typeof raw !== 'string' || !raw) return null;
  let envelope = null;
  if (typeof metaRaw === 'string') {
    envelope = readEnvelope(metaRaw);
  } else if (metaRaw && typeof metaRaw === 'object') {
    envelope = metaRaw;
  }
  return {
    raw,
    envelope,
    clientUpdatedAt: envelope?.savedAt ?? null,
    ownerToken: envelope?.ownerToken ?? null
  };
}

/**
 * Decide which copy of one saved compiler sheet the tracker reports.
 * A device with no saved sheet adopts the account backup (the point of syncing);
 * a newer account copy on a browser that owns the sheet is reported as pending,
 * because the compiler asks the student to choose before overwriting anything.
 * A browser-only sheet with no account copy needs no prompt: the compiler
 * uploads it as the first backup, so the tracker simply reports it.
 */
export function pickSheetCopy({ localRaw = null, localMetaRaw = null, remoteRecord = null, currentUser = null }) {
  const local = readBrowserCopy(localRaw, localMetaRaw);
  const remote = remoteRecord && remoteRecord.data != null ? remoteRecord : null;
  const localOnly = local
    ? { raw: local.raw, source: LOCAL, pending: false }
    : { raw: null, source: NONE, pending: false };

  if (!currentUser || !remote) return localOnly;

  const decision = planSyncLoad({
    local: local ? { present: true, envelope: local.envelope, data: JSON.parse(local.raw) } : null,
    remote: { revision: remote.revision ?? 0, data: remote.data, clientUpdatedAt: remote.clientUpdatedAt },
    currentOwnerToken: syncOwnerToken(currentUser.id)
  });

  if (decision.action === SYNC_ACTIONS.ADOPT_REMOTE) {
    return { raw: JSON.stringify(decision.remote.data), source: ACCOUNT, pending: false };
  }
  if (decision.action === SYNC_ACTIONS.CONFLICT || decision.action === SYNC_ACTIONS.FOREIGN_LOCAL) {
    return { ...localOnly, pending: true };
  }
  return localOnly;
}

/**
 * Compose the `{ eventId: serializedSheet }` map `buildObjectiveTracker` reads.
 * A sheet with no copy in either place is omitted so it stays "not started".
 */
export function composeSheetCopies({ sources, localReads = {}, remoteRecords = {}, currentUser = null }) {
  const stored = {};
  let pendingChoices = 0;
  for (const source of sources) {
    const read = localReads[source.eventId] ?? {};
    const copy = pickSheetCopy({
      localRaw: read.raw ?? null,
      localMetaRaw: read.meta ?? null,
      remoteRecord: remoteRecords[source.eventId] ?? null,
      currentUser
    });
    if (copy.raw) stored[source.eventId] = copy.raw;
    if (copy.pending) pendingChoices += 1;
  }
  return { stored, pendingChoices };
}
