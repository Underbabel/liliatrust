// ---------- audit journal (Supabase table audit_log) ----------
// Incident, ticket, firm, payment and file events are written by database triggers; this function only
// reports browser-side events (login, logout, search, password change).
window.log = function(a) {
  if (!window.supabaseClient || !window.currentUser) return Promise.resolve();
  return window.supabaseClient.from('audit_log').insert({ action: a })
    .then(({ error }) => { if (error) console.warn('Audit insert failed:', error.message); })
    .catch(e => console.warn('Audit insert failed:', e));
};
