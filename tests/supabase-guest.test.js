import test from 'node:test';
import assert from 'node:assert/strict';
import { isSupabaseConfigured, supabase } from '../src/supabaseClient.js';

test('guest auth is inert when deployment credentials are absent', async () => {
  // Node sees no Vite env here, which is the same situation as a bare static
  // deployment without Supabase secrets.
  assert.equal(isSupabaseConfigured, false);

  const session = await supabase.auth.getSession();
  assert.equal(session.error, null);
  assert.equal(session.data.session, null);

  let callbackCalls = 0;
  const { data, error } = supabase.auth.onAuthStateChange(() => { callbackCalls += 1; });
  assert.equal(error, null);
  assert.equal(typeof data.subscription.unsubscribe, 'function');
  data.subscription.unsubscribe();
  assert.equal(callbackCalls, 0);

  await assert.rejects(
    () => supabase.auth.signInWithOAuth({ provider: 'google' }),
    /VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY/
  );
  const signOut = await supabase.auth.signOut();
  assert.equal(signOut.error, null);

  assert.throws(
    () => supabase.from('practice_records'),
    /not configured/
  );
});
