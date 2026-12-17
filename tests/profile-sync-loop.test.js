import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { normalizeProfile } from '../src/components/general/dashboard/profileUtils.js';
import { createUserPreferencesStore, fromPreferenceRow, hasPreferenceContent, planPreferencesLoad, toPreferenceRow } from '../src/data/userPreferencesStore.js';
import { syncOwnerToken } from '../src/data/practiceUtils.js';

const IDS = ['anatomy', 'ev', 'rocksandminerals'];

const hookSource = readFileSync(new URL('../src/data/useUserPreferences.js', import.meta.url), 'utf8');
const appSource = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');

// The runaway-tab regression: a default parameter that allocates a function, or
// an inline callback prop, makes every effect that depends on it re-run after
// every render. These guards keep the load effects single-shot.
test('preference payload defaults are module-scope, not per-render allocations', () => {
  assert.match(hookSource, /parsePayload = parseJsonPayload/);
  assert.match(hookSource, /normalizePayload = identity/);
  assert.equal(/parsePayload = \(raw\) =>/.test(hookSource), false);
  assert.equal(/normalizePayload = \(value\) => value/.test(hookSource), false);
});

test('no effect or callback depends on the caller-supplied callback prop', () => {
  const dependencyArrays = [...hookSource.matchAll(/\}, \[([^\]]*)\]\)/g)]
    .map((match) => match[1].split(/[\s,]+/).filter(Boolean));
  assert.ok(dependencyArrays.length > 0);
  const offenders = dependencyArrays.filter((deps) => deps.includes('setPreferences'));
  assert.deepEqual(offenders, []);
  assert.match(hookSource, /const notifyPreferences = useCallback\(\(value\) => \{[\s\S]*?\}, \[\]\);/);
});

test('a missing local payload never overwrites the caller\'s profile with defaults', () => {
  assert.equal(hookSource.includes('notifyPreferences(DEFAULT_PREFS)'), false);
  assert.equal(hookSource.includes('setPreferences(DEFAULT_PREFS)'), false);
});

test('App hands the hook a memoized callback instead of an inline arrow', () => {
  assert.match(appSource, /setPreferences: applyPreferences/);
  assert.match(appSource, /const applyPreferences = useCallback\(\(prefs\) => \{[\s\S]*?\}, \[\]\);/);
  assert.equal(/setPreferences: \(prefs\) =>/.test(appSource), false);
});

test('App surfaces profile sync failures and conflicts', () => {
  assert.match(appSource, /<SyncConflictCard/);
  assert.match(appSource, /preferencesStatus\.tone === 'error'/);
  assert.match(appSource, /onClick=\{retryPreferences\}/);
});

test('cached auth identity cannot start account sync before session verification', () => {
  assert.match(appSource, /const verifiedUser = sessionPending \? null : currentUser;/);
  assert.match(appSource, /currentUser: verifiedUser/);
  assert.match(appSource, /currentUser=\{verifiedUser\}/);
});

test('identical status updates stop re-rendering the shell', () => {
  assert.match(hookSource, /const setStatusIfChanged = useCallback\(/);
  assert.equal(/setStatus\(\{/.test(hookSource), false);
});

// The account row is snake_case, so a camelCase upsert failed outright and no
// account copy existed to load back.
test('the account row is built from the table\'s own snake_case columns', () => {
  const row = toPreferenceRow(
    {
      displayName: 'Ada',
      level: 'state',
      starredEventIds: ['ev'],
      toolPreferences: { 'ev-score': { units: 'metric' } },
      preferences: { reducedMotion: true },
      theme: 'dark'
    },
    'user-1',
    '2026-01-01T00:00:00.000Z'
  );
  assert.deepEqual(row, {
    user_id: 'user-1',
    display_name: 'Ada',
    level: 'state',
    starred_event_ids: ['ev'],
    tool_preferences: { 'ev-score': { units: 'metric' } },
    preferences: { reducedMotion: true },
    client_updated_at: '2026-01-01T00:00:00.000Z'
  });
  assert.equal(Object.hasOwn(row, 'displayName'), false);
  assert.equal(Object.hasOwn(row, 'starredEventIds'), false);
  assert.equal(Object.hasOwn(row, 'theme'), false);
});

test('a stored account row round-trips into the profile shape', () => {
  const prefs = fromPreferenceRow({
    display_name: 'Ada',
    level: 'national',
    starred_event_ids: ['ev', 'anatomy'],
    tool_preferences: { x: 1 },
    preferences: { y: 2 },
    revision: 6
  });
  assert.deepEqual(prefs, {
    displayName: 'Ada',
    level: 'national',
    starredEventIds: ['ev', 'anatomy'],
    toolPreferences: { x: 1 },
    preferences: { y: 2 },
    revision: 6
  });
  assert.equal(fromPreferenceRow(null), null);
  assert.equal(fromPreferenceRow(undefined), null);
});

test('preference RPC conflicts return the account payload and its revision', async () => {
  let rpcCall;
  const store = createUserPreferencesStore({
    auth: {
      async getSession() {
        return { data: { session: { user: { id: 'user-1' } } }, error: null };
      }
    },
    async rpc(name, args) {
      rpcCall = { name, args };
      return {
        data: [{
          status: 'conflict',
          revision: 8,
          payload: {
            display_name: 'Account Ada',
            level: 'national',
            starred_event_ids: ['ev'],
            tool_preferences: {},
            preferences: {},
            revision: 8
          }
        }],
        error: null
      };
    }
  });

  const result = await store.savePreferences(
    { displayName: 'Browser Ada', starredEventIds: ['anatomy'] },
    '2026-12-15T00:00:00.000Z',
    7
  );
  assert.equal(rpcCall.name, 'save_user_preferences');
  assert.equal(rpcCall.args.p_base_revision, 7);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'conflict');
  assert.deepEqual(result.remote, {
    displayName: 'Account Ada',
    level: 'national',
    starredEventIds: ['ev'],
    toolPreferences: {},
    preferences: {},
    revision: 8
  });
});

test('normalizeProfile accepts a snake_case account row', () => {
  const profile = normalizeProfile({ display_name: 'Ada', starred_event_ids: ['ev', 'anatomy'] }, IDS);
  assert.equal(profile.displayName, 'Ada');
  assert.deepEqual(profile.starredEventIds, ['ev', 'anatomy']);
  const filtered = normalizeProfile({ starred_event_ids: ['retired-event', 'ev'] }, IDS);
  assert.deepEqual(filtered.starredEventIds, ['ev']);
});

const DEFAULTS = { displayName: 'Guest', level: 'regional', starredEventIds: [], toolPreferences: {}, preferences: {} };
const OWNER_A = syncOwnerToken('user-a');
const OWNER_B = syncOwnerToken('user-b');

test('only real content is worth a first account backup', () => {
  assert.equal(hasPreferenceContent(DEFAULTS), false);
  assert.equal(hasPreferenceContent(null), false);
  assert.equal(hasPreferenceContent({ displayName: 'Guest', starredEventIds: [] }), false);
  assert.equal(hasPreferenceContent({ ...DEFAULTS, displayName: 'Ada' }), true);
  assert.equal(hasPreferenceContent({ ...DEFAULTS, starredEventIds: ['ev'] }), true);
  assert.equal(hasPreferenceContent({ ...DEFAULTS, toolPreferences: { 'ev-score': { units: 'metric' } } }), true);
  assert.equal(hasPreferenceContent({ ...DEFAULTS, preferences: { reducedMotion: true } }), true);
});

test('the account copy is authoritative whenever it exists', () => {
  assert.deepEqual(
    planPreferencesLoad({
      remotePrefs: { displayName: 'Account Ada' },
      localPrefs: { displayName: 'Browser Ada' },
      localOwnerToken: OWNER_A,
      currentOwnerToken: OWNER_A
    }),
    { kind: 'adopt' }
  );
});

test('a browser profile becomes the first backup only for its own account', () => {
  assert.deepEqual(
    planPreferencesLoad({ remotePrefs: null, localPrefs: { ...DEFAULTS, displayName: 'Ada' }, localOwnerToken: null, currentOwnerToken: OWNER_A }),
    { kind: 'backup' }
  );
  assert.deepEqual(
    planPreferencesLoad({ remotePrefs: null, localPrefs: { ...DEFAULTS, displayName: 'Ada' }, localOwnerToken: OWNER_A, currentOwnerToken: OWNER_A }),
    { kind: 'backup' }
  );
  // Another account's profile on a shared device is cleared, never uploaded.
  assert.deepEqual(
    planPreferencesLoad({ remotePrefs: null, localPrefs: { ...DEFAULTS, displayName: 'Ada' }, localOwnerToken: OWNER_B, currentOwnerToken: OWNER_A }),
    { kind: 'clear-foreign' }
  );
  // Defaults with no owner create no row and change nothing.
  assert.deepEqual(
    planPreferencesLoad({ remotePrefs: null, localPrefs: DEFAULTS, localOwnerToken: null, currentOwnerToken: OWNER_A }),
    { kind: 'none' }
  );
});
