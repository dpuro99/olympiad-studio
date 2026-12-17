import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { SYNC_MESSAGES } from '../src/data/practiceSyncUtils.js';

const read = (relativePath) => readFileSync(new URL(relativePath, import.meta.url), 'utf8');

const appSource = read('../src/App.jsx');
const dialogSource = read('../src/components/general/ui/ConfirmDialog.jsx');
const practiceHook = read('../src/data/usePracticeSync.js');
const prefsHook = read('../src/data/useUserPreferences.js');

// --- Logging out asks first -------------------------------------------------

test('logout goes through the shared confirmation dialog, not straight to sign-out', () => {
  assert.match(appSource, /const \[logoutRequest, setLogoutRequest\] = useState\(false\);/);
  assert.match(appSource, /const requestLogout = \(\) => \{[\s\S]*?setLogoutRequest\(true\);/);
  assert.match(appSource, /onLogout=\{requestLogout\}/);
  assert.match(appSource, /const confirmLogout = async \(\) => \{/);
  assert.match(appSource, /onConfirm=\{confirmLogout\}/);
  assert.match(appSource, /icon="ti-logout"/);
  assert.equal(appSource.includes('handleLogout'), false);
  // The session-ending call lives only in the confirmed handler.
  assert.equal(appSource.match(/signOut\(\{ scope: 'local' \}\)/g)?.length, 1);
  assert.ok(
    appSource.indexOf('signOut({ scope: \'local\' })') > appSource.indexOf('const confirmLogout'),
    'sign-out must sit inside confirmLogout'
  );
});

test('the confirmation dialog takes an icon and keeps the star as its default', () => {
  assert.match(dialogSource, /icon = 'ti-star',/);
  assert.match(dialogSource, /<i className=\{`ti \$\{icon\}`\} \/>/);
});

// --- A signed-in save is reported by the account write ----------------------

test('a signed-in save announces the account write instead of only the browser copy', () => {
  assert.equal(SYNC_MESSAGES.savingToAccount, 'Saving to your account…');

  for (const [name, source] of [['practice sync', practiceHook], ['preferences sync', prefsHook]]) {
    // The browser copy is still written first: it is the durability floor.
    assert.ok(
      source.indexOf('writeLocal(') < source.indexOf('SYNC_MESSAGES.savingToAccount'),
      `${name} must write the browser copy before talking about the account`
    );
    // One account status, and it is only reached when a user is signed in.
    assert.equal(
      (source.match(/SYNC_MESSAGES\.savingToAccount/g) ?? []).length,
      1,
      `${name} must have exactly one saving-to-account status`
    );
    assert.match(
      source,
      /if \(!currentUserId\) \{[\s\S]*?return true;[\s\S]*?\}[\s\S]*?SYNC_MESSAGES\.savingToAccount/,
      `${name} must keep the guest path local-only`
    );
  }
});

test('a failed account write keeps the browser copy and stays retryable', () => {
  // saveOutcome already owns this: success is the account message, a failure is
  // the browser fallback with a retry, and a guest is never told sync failed.
  assert.match(practiceHook, /saveOutcome\(result, \{/);
  assert.match(practiceHook, /setPendingSave.*failureMessage/);
  assert.match(practiceHook, /localAccountFailedMessage/);
  assert.match(SYNC_MESSAGES.accountFailed, /browser/i);
  assert.equal(SYNC_MESSAGES.accountFailed.includes('Retry'), false);
});

test('a debounced account write is flushed when the page is hidden or unloaded', () => {
  assert.match(practiceHook, /const pendingSyncRef = useRef\(null\);/);
  assert.match(practiceHook, /pendingSyncRef\.current = runSync;/);
  assert.match(practiceHook, /window\.addEventListener\('pagehide', flushPendingSync\)/);
  assert.match(practiceHook, /document\.addEventListener\('visibilitychange', onVisibilityChange\)/);
  assert.match(practiceHook, /if \(document\.visibilityState === 'hidden'\) flushPendingSync\(\);/);
});
