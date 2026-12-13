// The only localStorage boundary for the profile. Guests get a working profile
// immediately; a denied or corrupt store is reported rather than reported as
// "no events chosen", which would be a lie to the user.

import { DEFAULT_PROFILE, PROFILE_KEY, PREFERENCES_KEY, normalizeProfile } from './profileUtils.js';

export function loadProfile(validIds = []) {
  // Astro prerenders the React island, so the first client render must match the
  // server's empty profile exactly. Browser state is read after hydration.
  // Priority: PROFILE_KEY (what seedBrowserState writes) first, then PREFERENCES_KEY for backward compat.
  if (typeof window === 'undefined') {
    return { profile: normalizeProfile(null, validIds), error: null };
  }
  try {
    // First try the old profile key (what seedBrowserState writes on reload)
    let raw = window.localStorage.getItem(PROFILE_KEY);
    if (raw !== null) {
      return { profile: normalizeProfile(JSON.parse(raw), validIds), error: null };
    }
    // Fall back to the new preferences key for backward compatibility
    raw = window.localStorage.getItem(PREFERENCES_KEY);
    if (raw !== null) {
      return { profile: normalizeProfile(JSON.parse(raw), validIds), error: null };
    }
    // No profile data found
    return { profile: normalizeProfile(null, validIds), error: null };
  } catch {
    return { profile: { ...DEFAULT_PROFILE, starredEventIds: [] }, error: 'unreadable' };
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
