import { useState, useEffect, useMemo, useRef, useSyncExternalStore, Suspense } from 'react';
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
import { loadProfile, saveProfile } from './components/general/dashboard/profileStore.js';
import { normalizeProfile, setDisplayName, setLevel, toggleStar } from './components/general/dashboard/profileUtils.js';
import ConfirmDialog from './components/general/ui/ConfirmDialog.jsx';
import GlobalSearch from './components/general/ui/GlobalSearch.jsx';
import { BASE_PATH, homeHref, dashboardHref, allToolsHref, compilerHref, notFoundHref } from './routing/siteRoutes.js';

const THEME_KEY = 'olympiad-studio-theme';
const VALID_EVENT_IDS = Object.keys(EVENT_REGISTRY);
const VALID_GENERAL_TOOL_IDS = Object.keys(GENERAL_TOOL_REGISTRY);
const STUDY_EVENT_IDS = OBJECTIVE_TRACKER_SOURCES.map((source) => source.eventId);

// React hydrates Astro's prerendered HTML, so the first render must use the
// server snapshot. useSyncExternalStore then adopts the browser snapshot after
// hydration without an early-update warning or a hydration mismatch.
const SERVER_PROFILE_SNAPSHOT = JSON.stringify({
  profile: normalizeProfile(null, VALID_EVENT_IDS),
  error: null
});
let profileSnapshotCache;
const profileListeners = new Set();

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
  profileSnapshotCache = JSON.stringify(next);
  saveProfile(next.profile);
  profileListeners.forEach((listener) => listener());
}

let themeSnapshotCache;
const themeListeners = new Set();

function subscribeTheme(listener) {
  themeListeners.add(listener);
  return () => themeListeners.delete(listener);
}

function getThemeSnapshot() {
  if (themeSnapshotCache === undefined) {
    try {
      themeSnapshotCache = typeof window === 'undefined'
        ? 'light'
        : window.localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
    } catch {
      themeSnapshotCache = 'light';
    }
  }
  return themeSnapshotCache;
}

function getServerThemeSnapshot() {
  return 'light';
}

function commitTheme(next) {
  themeSnapshotCache = next;
  try {
    window.localStorage.setItem(THEME_KEY, next);
  } catch {
    // A blocked store only loses the preference; the toggle still works.
  }
  themeListeners.forEach((listener) => listener());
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

  // Profile and theme stay browser-local; a denied or corrupt store is reported
  // rather than silently presented as "no work saved".
  const profileSnapshot = useSyncExternalStore(
    subscribeProfile,
    getProfileSnapshot,
    getServerProfileSnapshot
  );
  const profileState = useMemo(() => JSON.parse(profileSnapshot), [profileSnapshot]);
  const profile = profileState.profile;
  const theme = useSyncExternalStore(subscribeTheme, getThemeSnapshot, getServerThemeSnapshot);
  const [currentUser, setCurrentUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [sessionPending, setSessionPending] = useState(true);
  // Lazy tools resolve on the client but only render a fallback on the server.
  // Hold them back for one tick so hydration sees the same tree the server sent.
  const [clientToolsReady, setClientToolsReady] = useState(false);
  const [starRequest, setStarRequest] = useState(null);
  const starOpenerRef = useRef(null);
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
      setCurrentUser(session?.user || null);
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
      setCurrentUser(session?.user || null);
      if (session?.user && event === 'SIGNED_IN') trackEvent('login_success', { method: 'google' });
      if (event === 'SIGNED_OUT') trackEvent('logout');
      setSessionPending(false);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const toggleTheme = () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    trackEvent('theme_toggle', { theme: nextTheme });
    commitTheme(nextTheme);
    document.documentElement.setAttribute('data-theme', nextTheme);
  };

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

  const handleLogout = async () => {
    await supabase.auth.signOut();
    window.location.assign(homeHref());
  };

  const updateProfile = (updater) => {
    commitProfile({
      ...profileState,
      profile: typeof updater === 'function' ? updater(profileState.profile) : updater
    });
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
    updateProfile((prev) => toggleStar(prev, starRequest.eventId, VALID_EVENT_IDS));
    trackEvent('event_starred', { event_id: starRequest.eventId });
    setStarRequest(null);
  };

  const handleProfileChange = (patch) => {
    updateProfile((prev) => {
      let next = prev;
      if ('displayName' in patch) next = setDisplayName(next, patch.displayName);
      if ('level' in patch) next = setLevel(next, patch.level);
      return next;
    });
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
    } else if (!currentUser && activeGeneralTool.requiresAuth) {
      RenderComponent = renderAuthGate(activeGeneralTool);
    } else {
      const Component = activeGeneralTool.component;
      RenderComponent = <Component mod={activeGeneralTool} />;
    }
  } else if (route.kind === 'compiler') {
    RenderComponent = (
      <CompilerTool
        key={currentUser?.id ?? 'guest'}
        eventId={route.eventId}
        currentUser={currentUser}
        onCompilerChange={handleCompilerChange}
      />
    );
  } else if (activeModule) {
    if (!clientToolsReady) {
      RenderComponent = null;
    } else if (!currentUser && activeModule.requiresAuth) {
      RenderComponent = renderAuthGate(activeModule);
    } else {
      const Component = activeModule.component;
      // A signed-in identity change remounts the tool, so an in-flight local
      // sync can never finish under a different account in the same tree.
      RenderComponent = <Component key={currentUser?.id ?? 'guest'} mod={activeModule} currentUser={currentUser} />;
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
      <Dashboard profile={profile} profileError={profileState.error} sources={OBJECTIVE_TRACKER_SOURCES} onStar={handleStar} currentUser={currentUser} />
    );
  }

  const dashboardContent = (
    <div className="dashboard-shell">
      <main id="main-content" className={`dashboard-content${page === 'all-tools' && !activeTool ? ' all-tools-content' : ''}`}>
        {!showLanding && activeToolLabel && (
          <h1 className="dashboard-title dashboard-tool-title" style={{ marginBottom: 18 }}>{activeToolLabel}</h1>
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
        theme={theme}
        toggleTheme={toggleTheme}
        page={page}
        profile={profile}
        activeToolLabel={activeToolLabel}
        dashboardHref={dashboardHref()}
        allToolsHref={allToolsHref()}
        onProfileChange={handleProfileChange}
        onLogin={handleGoogleLogin}
        onLogout={handleLogout}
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
