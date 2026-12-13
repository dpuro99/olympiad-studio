import NavPopover from './NavPopover.jsx';
import { allToolsHref, dashboardHref, generalToolHref } from '../../../routing/siteRoutes.js';

/** The signed-in profile control; guests see the nav's sign-in button instead. */
export default function ProfileMenu({ currentUser, onLogout }) {
  const googleName = currentUser?.user_metadata?.full_name || currentUser?.user_metadata?.name;
  const googleEmail = currentUser?.email;
  const googleAvatar = currentUser?.user_metadata?.avatar_url || currentUser?.user_metadata?.picture;
  const emailName = googleEmail?.split('@')[0] || '';
  const displayUserName = googleName || emailName || 'Your profile';
  const displayInitial = displayUserName.trim().charAt(0).toUpperCase() || 'U';
  const showAvatar = !!googleAvatar;

  return (
    <NavPopover
      label={`Profile: ${displayUserName}`}
      panelLabel="Account menu"
      trigger={
        <>
          {showAvatar ? (
            <img
              src={googleAvatar}
              alt=""
              className="profile-avatar profile-avatar-image"
              aria-hidden="true"
            />
          ) : (
            <span className="profile-avatar" aria-hidden="true">{displayInitial}</span>
          )}
          <span className="profile-name">{displayUserName}</span>
          <i className="ti ti-chevron-down" aria-hidden="true" />
        </>
      }
    >
      {(close) => (
        <div className="profile-panel">
          <div className="profile-menu-account">
            {showAvatar ? (
              <img src={googleAvatar} alt="" className="profile-menu-avatar" aria-hidden="true" />
            ) : (
              <span className="profile-menu-avatar profile-menu-avatar-fallback" aria-hidden="true">{displayInitial}</span>
            )}
            <div className="profile-menu-account-copy">
              <strong>{displayUserName}</strong>
              {googleEmail && <span>{googleEmail}</span>}
            </div>
          </div>

          <nav className="profile-menu-links" aria-label="Profile menu">
            <a href={dashboardHref()} onClick={close}>
              <i className="ti ti-layout-dashboard" aria-hidden="true" />
              <span>Dashboard</span>
              <i className="ti ti-chevron-right profile-menu-chevron" aria-hidden="true" />
            </a>
            <a href={allToolsHref()} onClick={close}>
              <i className="ti ti-layout-grid" aria-hidden="true" />
              <span>All Tools</span>
              <i className="ti ti-chevron-right profile-menu-chevron" aria-hidden="true" />
            </a>
            <a href={generalToolHref('practice-history')} onClick={close}>
              <i className="ti ti-history" aria-hidden="true" />
              <span>Practice History</span>
              <i className="ti ti-chevron-right profile-menu-chevron" aria-hidden="true" />
            </a>
          </nav>

          <button type="button" className="app-nav-btn profile-auth-action" onClick={onLogout}>
            Log out
          </button>
        </div>
      )}
    </NavPopover>
  );
}
