import { useState, useEffect, useMemo, useRef, useCallback, useSyncExternalStore, Suspense } from 'react';
import { supabase } from './supabaseClient';
import { trackEvent, trackPageView } from './analytics';
import LandingHome from './components/general/LandingHome';
import AppNav from './components/general/AppNav';
import AuthRequired from './components/general/AuthRequired';
import { EVENT_REGISTRY } from './components/events/registry.js';
import { GENERAL_TOOL_REGISTRY } from './components/general/generalToolRegistry.js';
import { OBJECTIVE_TRACKER_SOURCES } from './components/general/dashboard/objectiveTrackerSources.js';
import Dashboard from './components/general/dashboard/Dashboard.jsx';
import AllTools from './components/general/dashboard/AllTools.jsx';
import CompilerTool from './components/general/dashboard/CompilerTool.jsx';
import { loadProfile, saveProfile, saveProfileOwner } from './components/general/dashboard/profileStore.js';
import { normalizeProfile, toggleStar } from './components/general/dashboard/profileUtils.js';
import ConfirmDialog from './components/general/ui/ConfirmDialog.jsx';
import GlobalSearch from './components/general/ui/GlobalSearch.jsx';
import SyncConflictCard from './components/general/ui/SyncConflictCard.jsx';
import { BASE_PATH, homeHref, dashboardHref, allToolsHref, compilerHref, notFoundHref } from './routing/siteRoutes.js';
import { useUserPreferences } from './data/useUserPreferences.js';
import { syncOwnerToken } from './data/practiceUtils.js';

const VALID_EVENT_IDS = Object.keys(EVENT_REGISTRY);
const VALID_GENERAL_TOOL_IDS = Object.keys(GENERAL_TOOL_REGISTRY);
const STUDY_EVENT_IDS = OBJECTIVE_TRACKER_SOURCES.map((source) => source.eventId);

// React hydrates Astro's prerendered HTML, so the first render must use the
// server snapshot. useSyncExternalStore then adopts the browser snapshot after
// hydration without an early-update warning or a hydration mismatch.
const SERVER_PROFILE_SNAPSHOT = JSON.stringify({
  profile: normalizeProfile(null, VALID_EVENT_IDS),
  error: null,
  ownerToken: null
});
let profileSnapshotCache;
const profileListeners = new Set();
const AUTH_USER_CACHE_KEY = 'olympiad-studio.auth-user';
const SERVER_AUTH_SNAPSHOT = '"loading"';
let authSnapshotCache;
const authListeners = new Set();

function subscribeAuth(listener) {
  authListeners.add(listener);
  return () => authListeners.delete(listener);
}

function getCachedAuthUser() {
  try {
    const raw = window.localStorage.getItem(AUTH_USER_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function getAuthSnapshot() {
  if (authSnapshotCache === undefined) {
    if (typeof window === 'undefined') {
      authSnapshotCache = SERVER_AUTH_SNAPSHOT;
    } else {
      const cachedUser = getCachedAuthUser();
      authSnapshotCache = cachedUser ? JSON.stringify(cachedUser) : SERVER_AUTH_SNAPSHOT;
    }
  }
  return authSnapshotCache;
}

function getServerAuthSnapshot() {
  return SERVER_AUTH_SNAPSHOT;
}

function commitAuth(user) {
  const snapshotUser = user
    ? {
        id: user.id,
        email: user.email,
        user_metadata: user.user_metadata || {}
      }
    : null;
  authSnapshotCache = JSON.stringify(snapshotUser);
  try {
    if (snapshotUser) {
      window.localStorage.setItem(AUTH_USER_CACHE_KEY, JSON.stringify(snapshotUser));
    } else {
      window.localStorage.removeItem(AUTH_USER_CACHE_KEY);
    }
  } catch {
    // Auth can still work for this tab when local storage is blocked.
  }
  authListeners.forEach((listener) => listener());
}

function subscribeProfile(listener) {
  profileListeners.add(listener);
  return () => profileListeners.delete(listener);
}

function getProfileSnapshot() {
  if (profileSnapshotCache === undefined) {
    profileSnapshotCache = typeof window === 'undefined'
      ? SERVER_PROFILE_SNAPSHOT
      : JSON.stringify(loadProfile(VALID_EVENT_IDS));
  }
  return profileSnapshotCache;
}

function getServerProfileSnapshot() {
  return SERVER_PROFILE_SNAPSHOT;
}

function commitProfile(next) {
  const snapshot = {
    profile: next.profile,
    error: next.error ?? null,
    ownerToken: next.ownerToken ?? null
  };
  profileSnapshotCache = JSON.stringify(snapshot);
  saveProfile(snapshot.profile);
  saveProfileOwner(snapshot.ownerToken);
  profileListeners.forEach((listener) => listener());
}

function findModule(eventId, moduleId) {
  return EVENT_REGISTRY[eventId]?.modules.find((item) => item.id === moduleId) || null;
}

// A generic silhouette of a tool panel. It reserves the main content area so a
// slow lazy chunk does not collapse the page into a spinner before the real
// tool arrives.
function ToolSkeleton() {
  return (
    <div className="tool-skeleton" aria-hidden="true">
      <div className="tool-skeleton-heading" />
      <div className="tool-skeleton-layout">
        <div className="tool-skeleton-panel tool-skeleton-panel-main">
          <span className="tool-skeleton-line tool-skeleton-line-wide" />
          <span className="tool-skeleton-line" />
          <span className="tool-skeleton-line tool-skeleton-line-short" />
          <div className="tool-skeleton-graph" />
        </div>
        <div className="tool-skeleton-panel tool-skeleton-panel-side">
          <span className="tool-skeleton-line tool-skeleton-line-medium" />
          <span className="tool-skeleton-line" />
          <span className="tool-skeleton-line tool-skeleton-line-short" />
          <span className="tool-skeleton-line" />
        </div>
      </div>
    </div>
  );
}

// Lazy tool chunks usually resolve from cache. Delay the fallback briefly so a
// normal page switch does not flash loading UI for a chunk that is already
// available.
function DelayedToolLoader() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), 160);
    return () => window.clearTimeout(timer);
  }, []);

  if (!visible) return null;

  return (
    <div className="tool-loading" role="status" aria-live="polite" aria-busy="true" aria-label="Loading tool">
      <ToolSkeleton />
      <span className="sr-only">Loading tool…</span>
    </div>
  );
}

/**
 * Astro passes one serializable route per generated HTML page. Validation lives
 * here so a stale or edited URL still renders an honest message instead of a
 * blank shell; navigation itself always uses generated anchor URLs.
 */
function normalizeRoute(raw) {
  const route = raw && typeof raw === 'object' ? raw : { kind: 'landing', path: homeHref() };

  if (route.kind === 'compiler') {
    const eventId = STUDY_EVENT_IDS.includes(route.eventId) ? route.eventId : STUDY_EVENT_IDS[0];
    return { kind: 'compiler', eventId, path: route.path || compilerHref(eventId) };
  }
  if (route.kind === 'module') {
    const module = findModule(route.eventId, route.moduleId);
    return module
      ? route
      : { kind: 'missing', label: route.moduleId || 'tool', path: route.path || dashboardHref() };
  }
  if (route.kind === 'general') {
    return VALID_GENERAL_TOOL_IDS.includes(route.toolId)
      ? route
      : { kind: 'missing', label: route.toolId || 'tool', path: route.path || dashboardHref() };
  }
  if (['landing', 'dashboard', 'all-tools', 'not-found'].includes(route.kind)) return route;
  return { kind: 'not-found', path: notFoundHref() };
}


export default function App({ route: rawRoute }) {
  const route = normalizeRoute(rawRoute);
  const showLanding = route.kind === 'landing';
  const showNotFound = route.kind === 'not-found';
  const page = route.kind === 'all-tools' ? 'all-tools' : 'dashboard';

  // The browser snapshot hydrates immediately; signed-in preferences are
  // reconciled with the account copy by useUserPreferences below.
  const profileSnapshot = useSyncExternalStore(
    subscribeProfile,
    getProfileSnapshot,
    getServerProfileSnapshot
  );
  const profileState = useMemo(() => JSON.parse(profileSnapshot), [profileSnapshot]);
  const profile = profileState.profile;
  const authSnapshot = useSyncExternalStore(subscribeAuth, getAuthSnapshot, getServerAuthSnapshot);
  const currentUser = authSnapshot === SERVER_AUTH_SNAPSHOT
    ? undefined
    : authSnapshot === 'null'
      ? null
      : JSON.parse(authSnapshot);
  const [authLoading, setAuthLoading] = useState(false);
  const [sessionPending, setSessionPending] = useState(true);
  // The cached identity may render the navbar immediately, but it is not proof
  // of a live Supabase session. Keep account reads/writes idle until verified.
  const verifiedUser = sessionPending ? null : currentUser;
  // Lazy tools resolve on the client but only render a fallback on the server.
  // Hold them back for one tick so hydration sees the same tree the server sent.
  const [clientToolsReady, setClientToolsReady] = useState(false);
  const [starRequest, setStarRequest] = useState(null);
  const starOpenerRef = useRef(null);
  const [logoutRequest, setLogoutRequest] = useState(false);
  const logoutOpenerRef = useRef(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const searchOpenerRef = useRef(null);

  const activeModule = route.kind === 'module' ? findModule(route.eventId, route.moduleId) : null;
  const activeGeneralTool = route.kind === 'general' ? GENERAL_TOOL_REGISTRY[route.toolId] : null;
  const activeToolLabel = route.kind === 'compiler'
    ? 'Reference & Study Compiler'
    : route.kind === 'missing'
      ? 'Tool unavailable'
      : activeGeneralTool?.label || activeModule?.label || null;
  const activeTool = Boolean(activeModule || activeGeneralTool || activeToolLabel);

  const analyticsPage = route.path || homeHref();
  const analyticsPageTitle = activeToolLabel || (page === 'all-tools' ? 'All Tools' : 'Dashboard');

  // Global search (Cmd/Ctrl+K)
  useEffect(() => {
    const handleKeyDown = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'k') {
        event.preventDefault();
        if (showLanding) return; // Don't open on landing
        setSearchOpen(true);
        searchOpenerRef.current = document.activeElement;
        trackEvent('global_search_opened', {});
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [showLanding]);

  const closeSearch = () => {
    setSearchOpen(false);
    searchOpenerRef.current?.focus();
  };

  const handleSearchNavigate = (href) => {
    window.location.assign(href);
  };

  useEffect(() => {
    trackPageView(analyticsPage, analyticsPageTitle);
  }, [analyticsPage, analyticsPageTitle]);

  // Scroll depth on the document: every page is its own document now, so the
  // milestones reset on each generated route.
  useEffect(() => {
    if (showLanding || showNotFound) return undefined;
    const milestones = new Set();
    const handleScroll = () => {
      const scrollable = document.documentElement.scrollHeight - window.innerHeight;
      if (scrollable <= 0) return;
      const percentScrolled = Math.round((window.scrollY / scrollable) * 100);
      [25, 50, 75, 100].forEach((milestone) => {
        if (percentScrolled >= milestone && !milestones.has(milestone)) {
          milestones.add(milestone);
          trackEvent('scroll_depth', { percent_scrolled: milestone, page_path: analyticsPage });
        }
      });
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener('scroll', handleScroll);
  }, [analyticsPage, showLanding, showNotFound]);

  useEffect(() => {
    // Astro's generated shell is visible before React attaches handlers. The
    // browser harness waits for this marker so a click cannot be swallowed by
    // the gap between document paint and hydration.
    document.documentElement.dataset.appHydrated = 'true';
    const timer = window.setTimeout(() => setClientToolsReady(true), 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    let isMounted = true;

    const finishInit = (session) => {
      if (!isMounted) return;
      commitAuth(session?.user || null);
      setSessionPending(false);
    };

    supabase.auth.getSession()
      .then(({ data: { session } }) => finishInit(session))
      .catch((error) => {
        console.error('Session initialization failed:', error);
        finishInit(null);
      });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!isMounted) return;
      commitAuth(session?.user || null);
      if (session?.user && event === 'SIGNED_IN') trackEvent('login_success', { method: 'google' });
      if (event === 'SIGNED_OUT') trackEvent('logout');
      setSessionPending(false);
      // When the user signs in or out, reset the profile snapshot cache so the
      // profile read re-reads from localStorage/Supabase instead of using the
      // stale cached value.
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
        profileSnapshotCache = undefined;
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // The preferences hook calls back with whatever it loaded or saved. Hold the
  // latest profile state in a ref so this callback can be stable — an inline
  // arrow here gives the hook a new dependency on every render, which used to
  // re-run its load effects forever — without committing a stale snapshot.
  const profileStateRef = useRef(profileState);
  useEffect(() => {
    profileStateRef.current = profileState;
  });
  // The signed-in id is read by stable callbacks, so it is mirrored in a ref
  // rather than captured (which would make them change identity every render).
  const currentUserIdRef = useRef(verifiedUser?.id ?? null);
  useEffect(() => {
    currentUserIdRef.current = verifiedUser?.id ?? null;
  });

  const applyPreferences = useCallback((prefs) => {
    const current = profileStateRef.current;
    // A signed-in write belongs to this account. A guest edit keeps the token
    // already on the profile, so a shared device cannot later hand this copy to
    // whichever account signs in next.
    const ownerToken = currentUserIdRef.current
      ? syncOwnerToken(currentUserIdRef.current)
      : current.ownerToken ?? null;
    commitProfile({
      ...current,
      ownerToken,
      profile: normalizeProfile(prefs, VALID_EVENT_IDS)
    });
  }, []);

  // A profile authored before signing in may live only under the profile key,
  // so the first account backup reads the shell's own loaded profile rather
  // than assuming the preferences key was ever written.
  const getLocalPreferences = useCallback(() => profileStateRef.current.profile, []);
  const getLocalOwnerToken = useCallback(() => profileStateRef.current.ownerToken ?? null, []);

  // User preferences hook - handles localStorage + Supabase sync
  const {
    persist: persistPrefs,
    status: preferencesStatus,
    busy: preferencesBusy,
    retry: retryPreferences,
    canRetry: canRetryPreferences,
    conflict: preferencesConflict,
    resolveConflict: resolvePreferencesConflict
  } = useUserPreferences({
    currentUser: verifiedUser,
    setPreferences: applyPreferences,
    getLocalPreferences,
    getLocalOwnerToken
  });

  const handleGoogleLogin = async () => {
    try {
      setAuthLoading(true);
      trackEvent('login_attempt', { method: 'google' });
      const redirectBase = window.location.origin + BASE_PATH;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: redirectBase,
          queryParams: { prompt: 'select_account' }
        }
      });
      if (error) throw error;
    } catch (err) {
      trackEvent('login_error', { method: 'google', error_type: err?.name || 'unknown' });
      alert(err.message || 'An error occurred during Google sign in.');
    } finally {
      setAuthLoading(false);
    }
  };

  // Logging out is a session-ending action, so it asks first. The real sign-out
  // runs only from the confirmation dialog.
  const requestLogout = () => {
    logoutOpenerRef.current = document.activeElement;
    setLogoutRequest(true);
  };

  const closeLogoutRequest = () => setLogoutRequest(false);

  const confirmLogout = async () => {
    setLogoutRequest(false);
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) throw error;
      commitAuth(null);
      window.location.assign(homeHref());
    } catch (error) {
      alert(error?.message || 'Could not log out. Please try again.');
    }
  };

  const closeStarRequest = () => setStarRequest(null);

  const handleStar = (eventId) => {
    starOpenerRef.current = document.activeElement;
    setStarRequest({
      eventId,
      isStarred: profile.starredEventIds.includes(eventId)
    });
  };

  const confirmStar = () => {
    if (!starRequest) return;
    const nextProfile = toggleStar(profile, starRequest.eventId, VALID_EVENT_IDS);
    const ownerToken = verifiedUser?.id
      ? syncOwnerToken(verifiedUser.id)
      : profileState.ownerToken ?? null;
    commitProfile({
      ...profileState,
      ownerToken,
      profile: nextProfile
    });
    persistPrefs(nextProfile);
    trackEvent('event_starred', { event_id: starRequest.eventId });
    setStarRequest(null);
  };

  // The compiler's event switch is a navigation action: each compiler event has
  // its own generated URL, so changing it must produce browser history.
  const handleCompilerChange = (eventId) => {
    const resolved = STUDY_EVENT_IDS.includes(eventId) ? eventId : STUDY_EVENT_IDS[0];
    trackEvent('module_opened', {
      event_id: resolved,
      module_id: `${resolved}-reference-compiler`,
      module_name: 'Reference & Study Compiler',
      from: 'compiler'
    });
    window.location.assign(compilerHref(resolved));
  };

  const renderAuthGate = (mod) => sessionPending
    ? (
      <div className="dashboard-empty" role="status">
        <i className="ti ti-loader" aria-hidden="true" style={{ fontSize: 22, color: 'var(--color-text-warning)' }} />
        <span>Checking your session…</span>
      </div>
    )
    : <AuthRequired mod={mod} onLogin={handleGoogleLogin} />;

  let RenderComponent;
  if (showNotFound) {
    RenderComponent = (
      <section className="dashboard-empty dashboard-onboard" aria-labelledby="not-found-heading">
        <span className="onboard-icon" aria-hidden="true"><i className="ti ti-map-pin-off" /></span>
        <h2 id="not-found-heading">Page not found</h2>
        <p>That URL isn't part of Olympiad Studio. Head back to your dashboard to pick a tool.</p>
        <a className="dashboard-hero-link" href={dashboardHref()}>
          Go to Dashboard
          <i className="ti ti-arrow-right" aria-hidden="true" />
        </a>
      </section>
    );
  } else if (activeGeneralTool) {
    if (!clientToolsReady) {
      RenderComponent = null;
    } else if (!verifiedUser && activeGeneralTool.requiresAuth) {
      RenderComponent = renderAuthGate(activeGeneralTool);
    } else {
      const Component = activeGeneralTool.component;
      RenderComponent = <Component mod={activeGeneralTool} />;
    }
  } else if (route.kind === 'compiler') {
    RenderComponent = (
      <CompilerTool
        key={verifiedUser?.id ?? 'guest'}
        eventId={route.eventId}
        currentUser={verifiedUser}
        onCompilerChange={handleCompilerChange}
      />
    );
  } else if (activeModule) {
    if (!clientToolsReady) {
      RenderComponent = null;
    } else if (!verifiedUser && activeModule.requiresAuth) {
      RenderComponent = renderAuthGate(activeModule);
    } else {
      const Component = activeModule.component;
      // A signed-in identity change remounts the tool, so an in-flight local
      // sync can never finish under a different account in the same tree.
      RenderComponent = <Component key={verifiedUser?.id ?? 'guest'} mod={activeModule} currentUser={verifiedUser} />;
    }
  } else if (route.kind === 'missing') {
    RenderComponent = (
      <div className="dashboard-empty" role="alert">
        <i className="ti ti-alert-circle" aria-hidden="true" style={{ fontSize: 22, color: 'var(--color-text-warning)' }} />
        <strong>That tool isn't available.</strong>
        <span>The tool "{route.label || 'requested'}" is no longer registered. Choose another from your dashboard.</span>
        <a className="breadcrumb-link dashboard-inline-action" href={dashboardHref()}>Back to your page</a>
      </div>
    );
  } else if (page === 'all-tools') {
    RenderComponent = <AllTools profile={profile} onStar={handleStar} />;
  } else {
    RenderComponent = (
      <Dashboard profile={profile} profileError={profileState.error} sources={OBJECTIVE_TRACKER_SOURCES} onStar={handleStar} currentUser={verifiedUser} />
    );
  }

  const dashboardContent = (
    <div className="dashboard-shell">
      <main id="main-content" className={`dashboard-content${page === 'all-tools' && !activeTool ? ' all-tools-content' : ''}`}>
        {!showLanding && activeToolLabel && (
          <h1 className="dashboard-title dashboard-tool-title" style={{ marginBottom: 18 }}>{activeToolLabel}</h1>
        )}
        {verifiedUser && preferencesConflict && (
          <SyncConflictCard
            conflict={preferencesConflict}
            busy={preferencesBusy}
            onResolve={resolvePreferencesConflict}
            title="Your profile changed in another session"
            keepLocalLabel="Keep this browser"
            keepAccountLabel="Keep account"
          />
        )}
        {verifiedUser && !preferencesConflict && preferencesStatus.tone === 'error' && (
          <div
            role="alert"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12,
              marginBottom: 16,
              padding: '12px 16px',
              border: '1px solid var(--color-border-danger)',
              borderRadius: 'var(--radius-md)',
              color: 'var(--color-text-danger)',
              background: 'var(--color-background-secondary)'
            }}
          >
            <span>{preferencesStatus.message}</span>
            {canRetryPreferences && (
              <button
                type="button"
                onClick={retryPreferences}
                disabled={preferencesBusy}
                style={{
                  border: '1px solid var(--color-border-danger)',
                  borderRadius: 'var(--radius-md)',
                  padding: '7px 11px',
                  color: 'var(--color-text-danger)',
                  background: 'transparent',
                  cursor: preferencesBusy ? 'wait' : 'pointer'
                }}
              >
                Retry account sync
              </button>
            )}
          </div>
        )}
        <Suspense fallback={<DelayedToolLoader />}>
          {RenderComponent}
        </Suspense>
      </main>
    </div>
  );

  return (
    <>
      {!showLanding && <a className="skip-link" href="#main-content">Skip to main content</a>}
      <AppNav
        currentUser={currentUser}
        authLoading={authLoading}
        page={page}
        activeToolLabel={activeToolLabel}
        dashboardHref={dashboardHref()}
        allToolsHref={allToolsHref()}
        onLogin={handleGoogleLogin}
        onLogout={requestLogout}
      />
      {showLanding
        ? <LandingHome currentUser={currentUser} />
        : dashboardContent}
      {starRequest && (
        <ConfirmDialog
          title={starRequest.isStarred
            ? `Remove ${EVENT_REGISTRY[starRequest.eventId]?.name ?? 'this event'} from My Events?`
            : `Add ${EVENT_REGISTRY[starRequest.eventId]?.name ?? 'this event'} to My Events?`}
          description={starRequest.isStarred
            ? 'Its tools will leave your Dashboard. They stay available on All Tools.'
            : 'Its tools will appear on your Dashboard. You can remove it any time; the tools stay available on All Tools.'}
          confirmLabel={starRequest.isStarred ? 'Remove from My Events' : 'Add to My Events'}
          onConfirm={confirmStar}
          onCancel={closeStarRequest}
          openerRef={starOpenerRef}
        />
      )}
      {logoutRequest && (
        <ConfirmDialog
          icon="ti-logout"
          title="Log out of Olympiad Studio?"
          description="Practice you have saved stays saved: account backups are still there when you sign back in, and anything saved only in this browser stays on this device."
          confirmLabel="Log out"
          onConfirm={confirmLogout}
          onCancel={closeLogoutRequest}
          openerRef={logoutOpenerRef}
        />
      )}
      {searchOpen && (
        <GlobalSearch
          isOpen={searchOpen}
          onClose={closeSearch}
          onNavigate={handleSearchNavigate}
        />
      )}
    </>
  );
}
