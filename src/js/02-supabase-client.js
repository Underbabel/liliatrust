// ---------- Supabase client ("Rester connecté" decides where the session is stored) ----------
const SUPABASE_URL = 'https://rxdyxjqayfjrazoywecd.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_Fr4u9B108FM5koejcp-AeA_hN1XWun6';
window.REMEMBER_KEY = 'liliatrust_remember';
window.getRemember = () => { try { return localStorage.getItem(window.REMEMBER_KEY) === '1'; } catch (e) { return false; } };
window.setRemember = v => { try { localStorage.setItem(window.REMEMBER_KEY, v ? '1' : '0'); } catch (e) {} };
window.purgeSessions = storage => { try { Object.keys(storage).filter(k => /^sb-.*-auth-token/.test(k)).forEach(k => storage.removeItem(k)); } catch (e) {} };
window.supabaseClient = null;
window.makeClient = function(remember) {
  try {
    if (window.supabaseClient && window.supabaseClient.auth && window.supabaseClient.auth.stopAutoRefresh) {
      try { window.supabaseClient.auth.stopAutoRefresh(); } catch (e) {}
    }
    window.supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { storage: remember ? window.localStorage : window.sessionStorage, persistSession: true, autoRefreshToken: true }
    });
    window._clientRemember = !!remember;
  } catch (e) { console.warn('Supabase offline mode active', e); window.supabaseClient = null; }
  return window.supabaseClient;
};
window.makeClient(window.getRemember());

