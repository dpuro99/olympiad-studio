import { createClient } from '@supabase/supabase-js';

const env = import.meta.env || {};
export const isSupabaseConfigured = Boolean(env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY);

let client = null;

function getClient() {
  if (client) return client;
  if (!isSupabaseConfigured) {
    throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY environment variable.');
  }
  client = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY);
  return client;
}

// Guest mode must work without deployment secrets: session reads are inert and
// sign-in reports a clear error instead of crashing the React shell.
const guestAuth = {
  async getSession() {
    return { data: { session: null }, error: null };
  },
  onAuthStateChange() {
    return { data: { subscription: { unsubscribe() {} } }, error: null };
  },
  async signInWithOAuth() {
    throw new Error('Google sign-in is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env, then restart the dev server.');
  },
  async signOut() {
    return { error: null };
  }
};

// Astro evaluates imported modules while generating static pages. Defer client
// creation until a browser actually calls auth so a build never depends on
// deployment-only secrets, and keep guests usable when those secrets are absent.
export const supabase = {
  get auth() {
    return isSupabaseConfigured ? getClient().auth : guestAuth;
  },
  from(table, options) {
    if (!isSupabaseConfigured) {
      throw new Error('Supabase data access is not configured for this deployment.');
    }
    return getClient().from(table, options);
  },
  rpc(name, params, options) {
    if (!isSupabaseConfigured) {
      throw new Error('Supabase data access is not configured for this deployment.');
    }
    return getClient().rpc(name, params, options);
  }
};
