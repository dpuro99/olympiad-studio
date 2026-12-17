// Browser profile cache boundary. Guests get a working profile immediately;
// signed-in preferences are reconciled with Supabase by useUserPreferences.

import { DEFAULT_PROFILE, PROFILE_KEY, PREFERENCES_KEY, normalizeProfile } from './profileUtils.js';

// The profile payload stays in its own key so existing students keep their
// stars. Ownership lives beside it, exactly like a practice record's sidecar, so
// a school-device profile authored by one account is never inherited by another.
export const PROFILE_META_KEY = 'olympiad-studio.profile.sync';

/** The account token this browser profile belongs to, or null for guest work. */
export function loadProfileOwner() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PROFILE_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return typeof parsed?.ownerToken === 'string' && parsed.ownerToken ? parsed.ownerToken : null;
  } catch {
    return null;
  }
}

/** Stamp (or, with null, release) the account token for the browser profile. */
export function saveProfileOwner(ownerToken) {
  if (typeof window === 'undefined') return false;
  try {
    if (ownerToken) {
      window.localStorage.setItem(PROFILE_META_KEY, JSON.stringify({ ownerToken }));
    } else {
      window.localStorage.removeItem(PROFILE_META_KEY);
    }
    return true;
  } catch {
    return false;
  }
}

export function loadProfile(validIds = []) {
  // Astro prerenders the React island, so the first client render must match the
  // server's empty profile exactly. Browser state is read after hydration.
  // Priority: PROFILE_KEY (what seedBrowserState writes) first, then PREFERENCES_KEY for backward compat.
  if (typeof window === 'undefined') {
    return { profile: normalizeProfile(null, validIds), error: null, ownerToken: null };
  }
  const ownerToken = loadProfileOwner();
  try {
    // First try the old profile key (what seedBrowserState writes on reload)
    let raw = window.localStorage.getItem(PROFILE_KEY);
    if (raw !== null) {
      return { profile: normalizeProfile(JSON.parse(raw), validIds), error: null, ownerToken };
    }
    // Fall back to the new preferences key for backward compatibility
    raw = window.localStorage.getItem(PREFERENCES_KEY);
    if (raw !== null) {
      return { profile: normalizeProfile(JSON.parse(raw), validIds), error: null, ownerToken };
    }
    // No profile data found
    return { profile: normalizeProfile(null, validIds), error: null, ownerToken };
  } catch {
    return { profile: { ...DEFAULT_PROFILE, starredEventIds: [] }, error: 'unreadable', ownerToken };
  }
}

// Save profile to localStorage (old behavior, single key)
export function saveProfile(profile) {
  try {
    window.localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    return true;
  } catch {
    return false;
  }
}

export function loadPreferences() {
  if (typeof window === 'undefined') {
    return { preferences: null, error: null };
  }
  try {
    const raw = window.localStorage.getItem(PREFERENCES_KEY);
    if (raw === null) return { preferences: null, error: null };
    return { preferences: JSON.parse(raw), error: null };
  } catch {
    return { preferences: null, error: 'unreadable' };
  }
}

export function savePreferences(prefs) {
  try {
    window.localStorage.setItem(PREFERENCES_KEY, JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}
