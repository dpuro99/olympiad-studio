import { Fragment } from 'react';
import Logo from './Logo';
import GoogleMark from './nav/GoogleMark.jsx';
import ProfileMenu from './nav/ProfileMenu.jsx';
import { ACTIVE_SEASON } from '../../seasons/manifest.js';
import { homeHref } from '../../routing/siteRoutes.js';

const PAGE_LABELS = { dashboard: 'Dashboard', 'all-tools': 'All Tools' };
const HOME_HREF = homeHref();

/**
 * The one persistent chrome band. Every generated page gets the same controls
 * in the same order; only the breadcrumb appears while a tool is open. All
 * navigation here is a real anchor, so back/forward and refresh are browser
 * behaviour rather than component state.
 */
export default function AppNav({
  currentUser,
  authLoading,
  page,
  activeToolLabel,
  dashboardHref,
  allToolsHref,
  onLogin,
  onLogout,
}) {
  const pageLabel = PAGE_LABELS[page] || PAGE_LABELS.dashboard;
  const showTrail = Boolean(activeToolLabel);

  return (
    <header className="app-nav">
      <div className="app-nav-inner">
        <a
          className="app-nav-brand"
          href={HOME_HREF}
          aria-label="Olympiad Studio home"
        >
          <Logo compact />
        </a>

        {showTrail && (
          <nav className="app-nav-trail" aria-label="Breadcrumb">
            {[
              { key: 'page', label: pageLabel, href: dashboardHref },
              { key: 'tool', label: activeToolLabel, current: true }
            ].map((crumb, index) => (
              <Fragment key={crumb.key}>
                {index > 0 && <span className="app-nav-sep" aria-hidden="true">/</span>}
                {crumb.href ? (
                  <a className="app-nav-crumb app-nav-crumb-back" href={crumb.href}>
                    {crumb.label}
                  </a>
                ) : (
                  <span className="app-nav-current" aria-current={crumb.current ? 'page' : undefined}>
                    {crumb.label}
                  </span>
                )}
              </Fragment>
            ))}
          </nav>
        )}

        <div className="app-nav-actions">
          <nav className="app-nav-pages" aria-label="Workspace pages">
            <a
              className="app-nav-page"
              href={dashboardHref}
              aria-current={!activeToolLabel && page === 'dashboard' ? 'page' : undefined}
            >
              Dashboard
            </a>
            <a
              className="app-nav-page"
              href={allToolsHref}
              aria-current={!activeToolLabel && page === 'all-tools' ? 'page' : undefined}
            >
              All Tools
            </a>
          </nav>
          <span className="app-nav-season" title={ACTIVE_SEASON.manualLabel}>
            {ACTIVE_SEASON.year}
          </span>
          {currentUser === undefined ? (
            <span
              className="app-nav-auth-placeholder"
              aria-label="Checking sign-in status"
              role="status"
            />
          ) : currentUser ? (
            <ProfileMenu
              currentUser={currentUser}
              onLogout={onLogout}
            />
          ) : (
            <button
              type="button"
              className="app-nav-btn app-nav-btn-primary"
              aria-label="Sign in"
              onClick={onLogin}
              disabled={authLoading}
            >
              <GoogleMark />
              <span className="app-nav-signin-text">
                {authLoading ? 'Connecting…' : 'Sign in'}
              </span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
